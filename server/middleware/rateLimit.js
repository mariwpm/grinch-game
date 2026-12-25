'use strict';

/**
 * Простой ограничитель частоты запросов (fixed window) в памяти процесса.
 * Достаточно для локального приложения и защиты формы входа от перебора.
 */
function rateLimit({ windowMs, max, message }) {
  const hits = new Map();

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, Math.min(windowMs, 60 * 1000));
  if (typeof timer.unref === 'function') timer.unref();

  return function limiter(req, res, next) {
    const key = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({
        error: message || 'Слишком много запросов. Попробуйте немного позже.',
        code: 'RATE_LIMIT',
        retryAfter,
      });
    }
    return next();
  };
}

module.exports = { rateLimit };
