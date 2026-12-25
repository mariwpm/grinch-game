'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const vm = require('node:vm');
const fs = require('node:fs');
process.env.JWT_SECRET = 'test-secret-do-not-use-in-production-123456789';
process.env.JWT_ACCESS_SECONDS = '900';
process.env.JWT_REFRESH_DAYS = '7';
const db = require('../server/db');
const auth = require('../server/middleware/auth');
const sessions = require('../server/sessions');

test('access and refresh JWT: distinct types, signatures, lifetime and random IDs', () => {
  const sid = require('crypto').randomUUID();
  const expires = new Date(Date.now() + 7 * 86400000);
  const a = auth.signAccessToken({ id: 7 }, sid, expires);
  const r = auth.signRefreshToken(7, sid, expires);
  const p = auth.verifySessionToken(a, 'access');
  assert.equal(p.sub, '7');
  assert.equal(p.sid, sid);
  assert.equal(p.exp - p.iat, 900);
  assert.equal(auth.verifySessionToken(a, 'refresh'), null);
  assert.equal(auth.verifySessionToken(r, 'access'), null);
  assert.notEqual(r, auth.signRefreshToken(7, sid, expires));
  assert.equal(auth.verifySessionToken(a + 'x', 'access'), null);
  const expired = jwt.sign({ sub: '7', sid, typ: 'access' }, process.env.JWT_SECRET, { expiresIn: -1 });
  assert.equal(auth.verifySessionToken(expired, 'access'), null);
  assert.equal(auth.verifySessionToken(expired, 'access', true).sid, sid);
  assert.equal(auth.verifySessionToken(auth.signRunToken(7, 1).token, 'access'), null);
});

test('session persistence, rotation and replay revocation (mock SQL repository)', async () => {
  let row;
  const originalQuery = db.query, originalTx = db.withTransaction;
  const exec = { query: async (sql, args) => {
    if (sql.startsWith('INSERT INTO user_sessions')) {
      row = { id: args[0], user_id: args[1], refresh_token_hash: args[2], expires_at: args[3], active: true };
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FOR UPDATE')) return { rows: [{ ...row }], rowCount: 1 };
    if (sql.includes('SET refresh_token_hash')) row.refresh_token_hash = args[1];
    if (sql.includes('SET revoked_at')) row.revoked_at = new Date();
    return { rows: [], rowCount: 1 };
  }};
  db.query = exec.query;
  db.withTransaction = async fn => fn(exec);
  try {
    const first = await sessions.createSession({ id: 7 });
    assert.equal(row.refresh_token_hash, sessions.hashToken(first.refresh));
    assert.notEqual(row.refresh_token_hash, first.refresh);
    const second = await sessions.rotateSession(first.refresh);
    assert.notEqual(first.refresh, second.refresh);
    assert.equal(+first.expiresAt, +second.expiresAt);
    assert.equal(row.refresh_token_hash, sessions.hashToken(second.refresh));
    await assert.rejects(sessions.rotateSession(first.refresh), { code: 'REFRESH_REUSED' });
    assert.ok(row.revoked_at);
    await assert.rejects(sessions.rotateSession(second.refresh), { code: 'SESSION_INACTIVE' });
    const third = await sessions.createSession({ id: 7 });
    await sessions.revokeSession({ cookies: { grinch_refresh: third.refresh }, headers: {} });
    assert.ok(row.revoked_at);
  } finally { db.query = originalQuery; db.withTransaction = originalTx; }
});

test('client shares refresh request and retries protected API', async () => {
  let active = false, rotations = 0, calls = 0;
  const response = (status, data) => Promise.resolve({ ok: status < 400, status, text: async () => JSON.stringify(data) });
  const sandbox = { fetch: async path => {
    if (path === '/api/auth/refresh') {
      rotations++;
      await new Promise(resolve => setTimeout(resolve, 10));
      active = true;
      return response(200, { ok: true });
    }
    if (path === '/api/stats') calls++;
    if (!active) return response(401, { code: 'ACCESS_REQUIRED' });
    return response(200, { user: { id: 1 } });
  }};
  vm.runInNewContext(fs.readFileSync(require.resolve('../client/js/api.js'), 'utf8'), sandbox);
  await Promise.all([sandbox.Api.stats(), sandbox.Api.stats(), sandbox.Api.stats()]);
  assert.equal(rotations, 1);
  assert.equal(calls, 6);
});

test('middleware requires a live session and returns ACCESS_REQUIRED before route work', async () => {
  const sid = require('crypto').randomUUID();
  const expires = new Date(Date.now() + 86400000);
  const a = auth.signAccessToken({ id: 7 }, sid, expires);
  const r = auth.signRefreshToken(7, sid, expires);
  const original = db.query;
  function invoke(cookies, path = '/stats') {
    const req = { cookies, headers: {}, path };
    return new Promise(resolve => auth.optionalAuth(req, {}, err => resolve({ req, err })));
  }
  try {
    db.query = async (sql, args) => {
      assert.match(sql, /revoked_at IS NULL AND s.expires_at > NOW/);
      assert.deepEqual(args, [sid, 7]);
      return { rowCount: 1, rows: [{ id: 7, username: 'test' }] };
    };
    let out = await invoke({ grinch_access: a, grinch_refresh: r });
    assert.equal(out.req.user.id, 7);
    db.query = async () => ({ rowCount: 0, rows: [] });
    out = await invoke({ grinch_access: a, grinch_refresh: r });
    assert.equal(out.err.code, 'ACCESS_REQUIRED');
    assert.equal(out.req.user, undefined);
    out = await invoke({ grinch_refresh: r });
    assert.equal(out.err.code, 'ACCESS_REQUIRED');
    out = await invoke({});
    assert.equal(out.err, undefined);
    out = await invoke({ grinch_refresh: r }, '/auth/refresh');
    assert.equal(out.err, undefined);
    db.query = async () => { throw Object.assign(new Error('database offline'), {code:'ECONNREFUSED'}); };
    out = await invoke({ grinch_access: a });
    assert.equal(out.err.code, 'ECONNREFUSED');
  } finally { db.query = original; }
});
