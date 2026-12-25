'use strict';

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || undefined;
  }
}

/** Оборачивает async-обработчик, чтобы ошибки попадали в errorHandler. */
function asyncHandler(fn) {
  return function wrapped(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function apiNotFound(req, res) {
  res.status(404).json({ error: 'Метод API не найден', code: 'NOT_FOUND' });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  const db = require('../db');

  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }

  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Некорректный JSON в теле запроса', code: 'BAD_JSON' });
  }

  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Слишком большой запрос', code: 'TOO_LARGE' });
  }

  if (db.isDbUnavailable(err)) {
    console.error('[api] База данных недоступна:', err.message);
    return res.status(503).json({
      error: 'База данных недоступна. Проверьте, что PostgreSQL запущен, а параметры подключения в .env верны.',
      code: 'DB_UNAVAILABLE',
    });
  }

  if (err && err.code === '23505') {
    return res.status(409).json({ error: 'Такая запись уже существует', code: 'CONFLICT' });
  }

  console.error('[api] Внутренняя ошибка:', err && err.stack ? err.stack : err);
  return res.status(500).json({ error: 'Внутренняя ошибка сервера', code: 'INTERNAL' });
}

module.exports = { HttpError, asyncHandler, apiNotFound, errorHandler };
