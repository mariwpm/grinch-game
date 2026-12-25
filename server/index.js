'use strict';

const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const db = require('./db');
const auth = require('./middleware/auth');
auth.assertConfiguration();
const { apiNotFound, errorHandler } = require('./middleware/errors');

const authRoutes = require('./routes/auth');
const levelsRoutes = require('./routes/levels');
const resultsRoutes = require('./routes/results');
const leaderboardRoutes = require('./routes/leaderboard');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const CLIENT_DIR = path.join(__dirname, '..', 'client');

if (String(process.env.TRUST_PROXY || '').toLowerCase() === 'true') {
  app.set('trust proxy', 1);
}
app.disable('x-powered-by');

// Базовые заголовки безопасности
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'same-origin');
  res.set('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.set(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "img-src 'self' data: blob:",
      "style-src 'self' 'unsafe-inline'",
      "script-src 'self'",
      "media-src 'self' blob:",
      "connect-src 'self'",
      "font-src 'self' data:",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; ')
  );
  next();
});

// ---------- API -------------------------------------------------------------
const api = express.Router();
api.use(express.json({ limit: '16kb' }));
api.use(cookieParser());
// Cookies are credentials: reject cross-origin unsafe requests before handlers.
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origin = req.get('origin');
    const expected = req.protocol + '://' + req.get('host');
    if (req.get('sec-fetch-site') === 'cross-site' || (origin && origin !== expected)) {
      return res.status(403).json({ error: 'Запрос с другого источника запрещён', code: 'BAD_ORIGIN' });
    }
  }
  next();
});
api.use(auth.optionalAuth);

api.use('/auth', authRoutes);
api.use('/', levelsRoutes); // GET /levels, GET /progress
api.use('/', resultsRoutes); // POST /results/start, POST /results, GET /stats
api.use('/', leaderboardRoutes); // GET /leaderboard, GET /health

api.use(apiNotFound);

app.use('/api', api);
app.use('/api', errorHandler);

// ---------- Статика клиента ---------------------------------------------------
app.use(
  express.static(CLIENT_DIR, {
    index: 'index.html',
    etag: true,
    lastModified: true,
    setHeaders(res, filePath) {
      // Код и разметку не кэшируем, чтобы правки сразу доходили до браузера;
      // картинки и звуки можно кэшировать недолго.
      if (/\.(html|js|css)$/i.test(filePath)) res.set('Cache-Control', 'no-cache');
      else res.set('Cache-Control', 'public, max-age=300');
    },
  })
);

// SPA-fallback: любой GET без расширения отдаёт index.html
app.get('*', (req, res) => {
  if (path.extname(req.path)) {
    return res.status(404).type('text/plain; charset=utf-8').send('404 — файл не найден');
  }
  res.set('Cache-Control', 'no-cache');
  return res.sendFile(path.join(CLIENT_DIR, 'index.html'));
});

// Ошибки вне /api
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[server] Ошибка:', err && err.stack ? err.stack : err);
  if (res.headersSent) return;
  res.status(500).type('text/plain; charset=utf-8').send('Внутренняя ошибка сервера');
});

// ---------- Запуск ------------------------------------------------------------
const server = app.listen(PORT, () => {
  console.log('============================================================');
  console.log('  «Гринч крадёт Новый год» — сервер запущен');
  console.log(`  Приложение:  http://localhost:${PORT}`);
  console.log(`  API:         http://localhost:${PORT}/api/health`);
  console.log(`  PostgreSQL:  ${db.describeTarget()}`);
  console.log('============================================================');
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`[server] Порт ${PORT} уже занят. Измените PORT в файле .env или остановите другой процесс.`);
  } else {
    console.error('[server] Не удалось запустить сервер:', err.message);
  }
  process.exit(1);
});

// Проверяем БД при старте, но не падаем: гостевой режим и статика работают и без неё
db.ping()
  .then(() => console.log('[db] Соединение с PostgreSQL установлено.'))
  .catch((err) => {
    console.error('[db] ВНИМАНИЕ: PostgreSQL недоступен —', err.message);
    console.error('     Запустите PostgreSQL и выполните «npm run db:init». Игра откроется в гостевом режиме,');
    console.error('     вход, рекорды и сохранение результатов будут возвращать ошибку 503, пока база не поднимется.');
  });

async function shutdown(signal) {
  console.log(`\n[server] Получен ${signal}, завершаю работу...`);
  server.close(async () => {
    try {
      await db.close();
    } catch (_) {
      /* ignore */
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = app;
