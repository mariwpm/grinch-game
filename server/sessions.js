'use strict';

const crypto = require('crypto');
const db = require('./db');
const auth = require('./middleware/auth');
const { HttpError } = require('./middleware/errors');

function hashToken(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}
function sameHash(a, b) {
  return typeof a === 'string' && typeof b === 'string' &&
    /^[a-f0-9]{64}$/.test(a) && /^[a-f0-9]{64}$/.test(b) &&
    crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}
function pair(user, sid, expiresAt) {
  return {
    access: auth.signAccessToken(user, sid, expiresAt),
    refresh: auth.signRefreshToken(user.id, sid, expiresAt),
    expiresAt,
  };
}
async function createSession(user, client = db) {
  const sid = crypto.randomUUID();
  const expiresAt = new Date(Math.floor(Date.now() / 1000) * 1000 + auth.refreshDays() * 86400000);
  const tokens = pair(user, sid, expiresAt);
  await client.query(
    'INSERT INTO user_sessions (id, user_id, refresh_token_hash, expires_at) VALUES ($1, $2, $3, $4)',
    [sid, user.id, hashToken(tokens.refresh), expiresAt]
  );
  return tokens;
}
function invalidSession(code = 'REFRESH_INVALID') {
  return new HttpError(401, 'Сессия завершена. Войдите в аккаунт снова.', code);
}
async function rotateSession(rawToken) {
  const payload = auth.verifySessionToken(rawToken, 'refresh');
  if (!payload) throw invalidSession();
  const result = await db.withTransaction(async client => {
    const found = await client.query(
      `SELECT s.id, s.user_id, s.refresh_token_hash, s.expires_at, s.revoked_at,
              (s.expires_at > NOW()) AS active
       FROM user_sessions s WHERE s.id = $1 AND s.user_id = $2 FOR UPDATE`,
      [payload.sid, Number(payload.sub)]
    );
    const row = found.rows[0];
    if (!row || row.revoked_at || !row.active) return { error: 'SESSION_INACTIVE' };
    // A correctly signed but already rotated token is evidence of replay.
    // Commit revocation before returning the error; throwing inside the transaction would roll it back.
    if (!sameHash(row.refresh_token_hash, hashToken(rawToken))) {
      await client.query('UPDATE user_sessions SET revoked_at = NOW(), updated_at = NOW() WHERE id = $1', [row.id]);
      return { error: 'REFRESH_REUSED' };
    }
    const tokens = pair({ id: row.user_id }, row.id, row.expires_at);
    await client.query('UPDATE user_sessions SET refresh_token_hash = $2, updated_at = NOW() WHERE id = $1',
      [row.id, hashToken(tokens.refresh)]);
    return { tokens };
  });
  if (result.error) throw invalidSession(result.error);
  return result.tokens;
}
async function revokeSession(req, client = db) {
  const refresh = auth.verifySessionToken(auth.readRefresh(req), 'refresh', true);
  const access = auth.verifySessionToken(auth.readToken(req), 'access', true);
  // Only signed session IDs are accepted; expiration is irrelevant to revocation.
  const claims = [refresh, access].filter(Boolean);
  for (const p of claims.filter((p, i) => claims.findIndex(q => q.sid === p.sid) === i)) {
    await client.query(
      'UPDATE user_sessions SET revoked_at = NOW(), updated_at = NOW() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL',
      [p.sid, Number(p.sub)]
    );
  }
}
module.exports = { hashToken, sameHash, createSession, rotateSession, revokeSession };
