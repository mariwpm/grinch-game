'use strict';

const express = require('express');
const db = require('../db');
const { asyncHandler } = require('../middleware/errors');

const router = express.Router();

// GET /api/leaderboard?limit=50 — таблица рекордов
router.get(
  '/leaderboard',
  asyncHandler(async (req, res) => {
    let limit = Number(req.query.limit || 50);
    if (!Number.isFinite(limit)) limit = 50;
    limit = Math.max(1, Math.min(100, Math.floor(limit)));

    const found = await db.query(
      `SELECT ROW_NUMBER() OVER (
                ORDER BY best_score DESC, gifts_stolen DESC, first_completed_at ASC NULLS LAST, user_id ASC
              )::int AS place,
              user_id,
              username,
              best_score,
              gifts_stolen,
              levels_passed
         FROM leaderboard_view
        WHERE best_score > 0 OR levels_completed_total > 0
        ORDER BY best_score DESC, gifts_stolen DESC, first_completed_at ASC NULLS LAST, user_id ASC
        LIMIT $1`,
      [limit]
    );

    res.json({
      leaderboard: found.rows,
      current_user_id: req.user ? req.user.id : null,
    });
  })
);

// GET /api/health — состояние сервера и базы данных
router.get('/health', async (req, res) => {
  try {
    await db.ping();
    res.json({ ok: true, db: 'ok', time: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({
      ok: false,
      db: 'unavailable',
      error: 'База данных недоступна',
      details: process.env.NODE_ENV === 'production' ? undefined : err.message,
      time: new Date().toISOString(),
    });
  }
});

module.exports = router;
