'use strict';

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { HttpError, asyncHandler } = require('./errors');
const db = require('../db');

const COOKIE_NAME = 'grinch_access';
const REFRESH_COOKIE = 'grinch_refresh';
const LEGACY_COOKIE = 'grinch_token';

let ephemeralSecret = null;

function secret() {
  const configured = process.env.JWT_SECRET;
  if (configured && configured.length >= 32 && !configured.startsWith('change-me')) return configured;
  if (process.env.NODE_ENV === 'production') throw Error('Для production нужен JWT_SECRET длиной не менее 32 символов, не шаблон.');

  if (!ephemeralSecret) {
    ephemeralSecret = crypto.randomBytes(32).toString('hex');
    console.warn('[auth] JWT_SECRET не задан в .env — используется случайный ключ процесса.');
    console.warn('       После перезапуска сервера все сессии станут недействительны. Укажите JWT_SECRET в .env.');
  }
  return ephemeralSecret;
}

function boundedInt(value, fallback, max) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= max ? n : fallback;
}
function accessSeconds() {
  return boundedInt(process.env.JWT_ACCESS_SECONDS, 900, 3600);
}
function refreshDays() {
  return boundedInt(process.env.JWT_REFRESH_DAYS || process.env.JWT_EXPIRES_DAYS, 7, 90);
}
function signAccessToken(user, sessionId, expiration) {
  const remaining = Math.max(1, Math.floor(new Date(expiration).getTime() / 1000) - Math.floor(Date.now() / 1000));
  return jwt.sign({ sub: String(user.id), sid: sessionId, typ: 'access' }, secret(), {
    algorithm: 'HS256', expiresIn: Math.min(accessSeconds(), remaining), jwtid: crypto.randomUUID(),
  });
}
function signRefreshToken(userId, sessionId, expiration) {
  return jwt.sign({ sub: String(userId), sid: sessionId, typ: 'refresh',
    exp: Math.floor(new Date(expiration).getTime() / 1000) }, secret(), {
    algorithm: 'HS256', jwtid: crypto.randomUUID(),
  });
}
function verifySessionToken(token, type, ignoreExpiration = false) {
  if (typeof token !== 'string' || token.length > 4096) return null;
  try {
    const p = jwt.verify(token, secret(), { algorithms: ['HS256'], ignoreExpiration });
    if (p.typ !== type || typeof p.sid !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.sid) ||
      !/^[1-9]\d*$/.test(p.sub) || !Number.isSafeInteger(Number(p.sub)) ||
      Number(p.sub) > 2147483647 || !Number.isInteger(p.exp)) return null;
    return p;
  } catch (_) { return null; }
}

/** Подписывает одноразовый токен начала забега — по нему сервер считает время. */
function signRunToken(userId, levelId) {
  const nonce = crypto.randomBytes(12).toString('hex');
  const token = jwt.sign({ sub: userId, lid: levelId, typ: 'run', nonce }, secret(), { expiresIn: '45m' });
  return { token, nonce, issuedAt: Math.floor(Date.now() / 1000) };
}

/** Проверяет run-токен и возвращает его полезную нагрузку или бросает HttpError(400). */
function verifyRunToken(token, userId, levelId) {
  let payload;
  try {
    payload = jwt.verify(token, secret(), { algorithms: ['HS256'] });
  } catch (err) {
    if (err && err.name === 'TokenExpiredError') {
      throw new HttpError(400, 'Время забега истекло — начните уровень заново', 'RUN_EXPIRED');
    }
    throw new HttpError(400, 'Недействительный токен забега — начните уровень заново', 'RUN_INVALID');
  }
  if (!payload || payload.typ !== 'run' || !payload.nonce) {
    throw new HttpError(400, 'Недействительный токен забега', 'RUN_INVALID');
  }
  if (Number(payload.sub) !== Number(userId) || Number(payload.lid) !== Number(levelId)) {
    throw new HttpError(400, 'Токен забега не соответствует игроку или уровню', 'RUN_MISMATCH');
  }
  return payload;
}

function cookieOptions(req, path) {
  return {
    httpOnly: true, sameSite: 'lax',
    secure: String(process.env.COOKIE_SECURE || '').toLowerCase() === 'true' || Boolean(req.secure),
    path,
  };
}
function setSessionCookies(req, res, pair) {
  const remaining = Math.max(0, new Date(pair.expiresAt).getTime() - Date.now());
  res.cookie(COOKIE_NAME, pair.access, { ...cookieOptions(req, '/api'), maxAge: Math.min(accessSeconds() * 1000, remaining) });
  res.cookie(REFRESH_COOKIE, pair.refresh, { ...cookieOptions(req, '/api'), maxAge: remaining });
  res.clearCookie(LEGACY_COOKIE, cookieOptions(req, '/'));
}
function clearAuthCookies(req, res) {
  res.clearCookie(COOKIE_NAME, cookieOptions(req, '/api'));
  res.clearCookie(REFRESH_COOKIE, cookieOptions(req, '/api'));
  res.clearCookie(LEGACY_COOKIE, cookieOptions(req, '/'));
}
function readToken(req) {
  const header = req.headers && req.headers.authorization;
  if (header && /^Bearer\s+/i.test(header)) return header.replace(/^Bearer\s+/i, '').trim();
  return req.cookies && req.cookies[COOKIE_NAME];
}
function readRefresh(req) {
  return req.cookies && req.cookies[REFRESH_COOKIE];
}

// Login, refresh and logout must work even when the access token has expired.
const bypass = new Set(['/auth/register', '/auth/login', '/auth/refresh', '/auth/logout', '/health']);
const optionalAuth = asyncHandler(async (req, res, next) => {
  if (bypass.has(req.path.toLowerCase().replace(/\/$/, ''))) return next();
  const payload = verifySessionToken(readToken(req), 'access');
  if (payload) {
    const found = await db.query(
      `SELECT u.id, u.username FROM user_sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = $1 AND s.user_id = $2 AND s.revoked_at IS NULL AND s.expires_at > NOW()`,
      [payload.sid, Number(payload.sub)]
    );
    if (found.rowCount) {
      req.user = found.rows[0];
      req.sessionId = payload.sid;
      return next();
    }
  }
  // Reject before the route executes; client may refresh, then retry exactly once.
  if (readRefresh(req)) return next(new HttpError(401, 'Обновите сессию', 'ACCESS_REQUIRED'));
  return next();
});
function requireAuth(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'Нужно войти в аккаунт', 'NO_AUTH'));
  return next();
}
module.exports = {
  COOKIE_NAME, REFRESH_COOKIE, accessSeconds, refreshDays, assertConfiguration: secret,
  signAccessToken, signRefreshToken, verifySessionToken, signRunToken, verifyRunToken,
  setSessionCookies, clearAuthCookies, readToken, readRefresh, optionalAuth, requireAuth,
};
