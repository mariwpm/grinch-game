'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const db = require('../server/db');
const BASE = process.argv[2] || 'http://localhost:3000';
const A = 'grinch_access', R = 'grinch_refresh';
const jar = new Map();
let userId;
function header(cookies) { return [...cookies].map(([k,v]) => k + '=' + v).join('; '); }
async function call(method, path, body, cookies = jar, update = true, extra = {}) {
  const res = await fetch(BASE + '/api' + path, { method, headers: {
    Accept: 'application/json', 'Content-Type': 'application/json', Cookie: header(cookies), ...extra,
  }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.getSetCookie ? res.headers.getSetCookie() : (res.headers.get('set-cookie') || '').split(/,(?=\s*[\w-]+=)/);
  if (update) for (const full of set) {
    const part = full.trim().split(';')[0], at = part.indexOf('=');
    if (at < 0) continue;
    if (part.slice(at+1)) cookies.set(part.slice(0,at), part.slice(at+1));
    else cookies.delete(part.slice(0,at));
  }
  return { status: res.status, data: await res.json(), set };
}
const sha = v => crypto.createHash('sha256').update(v).digest('hex');
async function main() {
  const username = 'jwt_test_' + crypto.randomBytes(5).toString('hex');
  const password = crypto.randomBytes(12).toString('hex');
  let r = await call('POST', '/auth/register', { username, password });
  assert.equal(r.status, 201); userId = r.data.user.id;
  assert.ok(jar.has(A) && jar.has(R));
  assert.equal(r.set.filter(v => v.startsWith(A+'=') || v.startsWith(R+'=')).length, 2);
  assert.ok(r.set.filter(v => v.startsWith(A+'=') || v.startsWith(R+'=')).every(v => /HttpOnly/i.test(v) && /SameSite=Lax/i.test(v)));
  const old = new Map(jar);
  let rows = await db.query('SELECT * FROM user_sessions WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
  assert.equal(rows.rowCount, 1);
  assert.equal(rows.rows[0].refresh_token_hash, sha(jar.get(R)));
  assert.equal((await call('GET', '/stats')).status, 200);
  jar.delete(A);
  r = await call('GET', '/stats'); assert.equal(r.status, 401); assert.equal(r.data.code, 'ACCESS_REQUIRED');
  r = await call('POST', '/auth/refresh', {}); assert.equal(r.status, 200);
  assert.notEqual(jar.get(R), old.get(R));
  rows = await db.query('SELECT * FROM user_sessions WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
  assert.equal(rows.rows[0].refresh_token_hash, sha(jar.get(R)));
  assert.equal((await call('GET', '/stats')).status, 200);
  r = await call('POST', '/auth/refresh', {}, old, false);
  assert.equal(r.status, 401); assert.equal(r.data.code, 'REFRESH_REUSED');
  assert.equal((await call('GET', '/stats')).status, 401);
  assert.equal((await call('POST', '/auth/refresh', {})).status, 401);
  assert.equal((await call('POST', '/auth/login', { username, password })).status, 200);
  const copied = new Map(jar);
  r = await call('POST', '/auth/logout', {}, jar, true, { Origin: 'https://example.invalid' });
  assert.equal(r.status, 403);
  assert.equal((await call('GET', '/stats')).status, 200);
  jar.delete(A);
  assert.equal((await call('POST', '/auth/logout', {})).status, 200);
  assert.equal((await call('GET', '/auth/me')).data.user, null);
  assert.equal((await call('GET', '/stats', undefined, copied, false)).status, 401);
  assert.equal((await call('POST', '/auth/refresh', {}, copied, false)).status, 401);
  rows = await db.query('SELECT revoked_at FROM user_sessions WHERE user_id = $1', [userId]);
  assert.equal(rows.rowCount, 2); assert.ok(rows.rows.every(v => v.revoked_at));
  console.log('OK: регистрация, обе cookie, хэш, ротация, повтор старого токена, отзыв, CSRF, выход без Access Token.');
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  if (userId) await db.query('DELETE FROM users WHERE id = $1', [userId]);
  await db.close();
});
