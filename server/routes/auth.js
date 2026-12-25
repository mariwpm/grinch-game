'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { ensureProgress, formatProgress } = require('../progress');
const { HttpError, asyncHandler } = require('../middleware/errors');
const { rateLimit } = require('../middleware/rateLimit');
const auth = require('../middleware/auth');
const sessions = require('../sessions');

const router = express.Router();

const USERNAME_RE = /^[\p{L}\p{N}_-]{3,24}$/u;
const BCRYPT_ROUNDS = 10;

const loginLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 80,
  message: 'Слишком много попыток входа. Подождите несколько минут и попробуйте снова.',
});
const registerLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 40,
  message: 'Слишком много регистраций с этого адреса. Попробуйте позже.',
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseCredentials(body) {
  const rawName = body && typeof body.username === 'string' ? body.username.trim() : '';
  const password = body && typeof body.password === 'string' ? body.password : '';
  return { rawName, password };
}

function validateUsername(name) {
  if (!USERNAME_RE.test(name)) {
    throw new HttpError(
      400,
      'Имя игрока: от 3 до 24 символов — буквы, цифры, дефис или подчёркивание, без пробелов',
      'BAD_USERNAME'
    );
  }
}

function validatePassword(password) {
  if (password.length < 6 || password.length > 72) {
    throw new HttpError(400, 'Пароль должен содержать от 6 до 72 символов', 'BAD_PASSWORD');
  }
}

function publicUser(row) {
  return { id: row.id, username: row.username, created_at: row.created_at };
}

// POST /api/auth/register — регистрация нового игрока
router.post(
  '/register',
  registerLimiter,
  asyncHandler(async (req, res) => {
    const { rawName, password } = parseCredentials(req.body);
    validateUsername(rawName);
    validatePassword(password);

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    let user;
    let progress;
    let tokens;
    try {
      const result = await db.withTransaction(async (client) => {
        const inserted = await client.query(
          `INSERT INTO users (username, password_hash)
           VALUES ($1, $2)
           RETURNING id, username, created_at`,
          [rawName, passwordHash]
        );
        const created = inserted.rows[0];
        const prog = await ensureProgress(created.id, client);
        await sessions.revokeSession(req, client);
        const tokens = await sessions.createSession(created, client);
        return { created, prog, tokens };
      });
      user = result.created;
      progress = result.prog;
      tokens = result.tokens;
    } catch (err) {
      if (err && err.code === '23505') {
        throw new HttpError(409, 'Это имя уже занято. Придумайте другое или войдите в аккаунт.', 'USERNAME_TAKEN');
      }
      throw err;
    }

    auth.setSessionCookies(req, res, tokens);

    res.status(201).json({ user: publicUser(user), progress: formatProgress(progress) });
  })
);

// POST /api/auth/login — вход по имени и паролю
router.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const { rawName, password } = parseCredentials(req.body);
    if (!rawName || !password) {
      throw new HttpError(400, 'Укажите имя игрока и пароль', 'BAD_CREDENTIALS');
    }

    const found = await db.query(
      `SELECT id, username, password_hash, created_at
       FROM users
       WHERE LOWER(username) = LOWER($1)`,
      [rawName]
    );

    const row = found.rows[0];
    const ok = row ? await bcrypt.compare(password, row.password_hash) : false;
    if (!ok) {
      await sleep(300);
      throw new HttpError(401, 'Неверное имя игрока или пароль', 'INVALID_LOGIN');
    }

    const { progress, tokens } = await db.withTransaction(async client => {
      const progress = await ensureProgress(row.id, client);
      await sessions.revokeSession(req, client);
      const tokens = await sessions.createSession(row, client);
      return { progress, tokens };
    });
    auth.setSessionCookies(req, res, tokens);

    res.json({ user: publicUser(row), progress: formatProgress(progress) });
  })
);

// POST /api/auth/logout — выход из аккаунта
router.post('/logout', asyncHandler(async (req, res) => {
  await sessions.revokeSession(req);
  auth.clearAuthCookies(req, res);
  res.json({ ok: true });
}));

// POST /api/auth/refresh — ротация refresh-токена и выдача новой пары.
router.post('/refresh', rateLimit({ windowMs: 60 * 1000, max: 60, message: 'Слишком много обновлений сессии' }),
  asyncHandler(async (req, res) => {
    try {
      const pair = await sessions.rotateSession(auth.readRefresh(req));
      auth.setSessionCookies(req, res, pair);
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof HttpError && err.status === 401) auth.clearAuthCookies(req, res);
      throw err;
    }
  })
);

// GET /api/auth/me — текущий игрок и прогресс; для гостя возвращает { user: null }
router.get(
  '/me',
  asyncHandler(async (req, res) => {
    if (!req.user) {
      return res.json({ user: null, progress: null });
    }
    const found = await db.query('SELECT id, username, created_at FROM users WHERE id = $1', [req.user.id]);
    if (found.rowCount === 0) {
      auth.clearAuthCookies(req, res);
      return res.json({ user: null, progress: null });
    }
    const progress = await ensureProgress(req.user.id);
    res.json({ user: publicUser(found.rows[0]), progress: formatProgress(progress) });
  })
);

module.exports = router;
