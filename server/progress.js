'use strict';

const db = require('./db');

/** Возвращает запись прогресса игрока, создавая её при необходимости. */
async function ensureProgress(userId, client) {
  const exec = client || db;
  const found = await exec.query(
    'SELECT unlocked_level, total_score, updated_at FROM player_progress WHERE user_id = $1',
    [userId]
  );
  if (found.rowCount > 0) return found.rows[0];

  const created = await exec.query(
    `INSERT INTO player_progress (user_id, unlocked_level, total_score)
     VALUES ($1, 1, 0)
     ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id
     RETURNING unlocked_level, total_score, updated_at`,
    [userId]
  );
  return created.rows[0];
}

function formatProgress(row) {
  return {
    unlocked_level: row.unlocked_level,
    total_score: row.total_score,
    updated_at: row.updated_at,
  };
}

module.exports = { ensureProgress, formatProgress };
