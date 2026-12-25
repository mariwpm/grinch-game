'use strict';

const express = require('express');
const db = require('../db');
const rules = require('../gameRules');
const { ensureProgress, formatProgress } = require('../progress');
const { HttpError, asyncHandler } = require('../middleware/errors');
const { rateLimit } = require('../middleware/rateLimit');
const auth = require('../middleware/auth');

const router = express.Router();

const resultLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: 'Слишком часто отправляются результаты. Подождите минуту.',
});

/**
 * Одноразовые run-токены: nonce → { userId, levelId, at, response }.
 * Повторная отправка того же токена с тем же результатом в течение 3 минут
 * (например, при обрыве сети) возвращает уже сохранённый ответ.
 */
const usedNonces = new Map();
const NONCE_TTL_MS = 3 * 60 * 1000;

const nonceTimer = setInterval(() => {
  const now = Date.now();
  for (const [nonce, entry] of usedNonces) {
    if (now - entry.at > NONCE_TTL_MS) usedNonces.delete(nonce);
  }
}, 60 * 1000);
if (typeof nonceTimer.unref === 'function') nonceTimer.unref();

async function loadLevelRow(levelId) {
  const found = await db.query(
    'SELECT id, name, difficulty, gifts_required, time_limit FROM levels WHERE id = $1',
    [levelId]
  );
  return found.rows[0] || null;
}

function parseLevelId(body) {
  const id = Number(body && body.level_id);
  if (!Number.isInteger(id) || !rules.LEVEL_RULES[id]) {
    throw new HttpError(400, 'Неизвестный уровень', 'BAD_LEVEL');
  }
  return id;
}

// POST /api/results/start — начать забег: сервер выдаёт подписанный run-токен и фиксирует время старта
router.post(
  '/results/start',
  auth.requireAuth,
  asyncHandler(async (req, res) => {
    const levelId = parseLevelId(req.body);
    const level = await loadLevelRow(levelId);
    if (!level) throw new HttpError(404, 'Уровень не найден в базе данных', 'LEVEL_NOT_FOUND');

    const progress = await ensureProgress(req.user.id);
    if (levelId > progress.unlocked_level) {
      throw new HttpError(403, `Уровень «${level.name}» ещё закрыт. Пройдите предыдущие уровни.`, 'LEVEL_LOCKED');
    }

    const { token, nonce, issuedAt } = auth.signRunToken(req.user.id, levelId);
    res.status(201).json({
      run_token: token,
      nonce,
      level_id: levelId,
      started_at: new Date(issuedAt * 1000).toISOString(),
      time_limit: level.time_limit,
    });
  })
);

// POST /api/results — сохранить результат прохождения (сервер пересчитывает очки сам)
router.post(
  '/results',
  resultLimiter,
  auth.requireAuth,
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const levelId = parseLevelId(body);

    if (typeof body.run_token !== 'string' || body.run_token.length < 10) {
      throw new HttpError(400, 'Отсутствует токен забега — начните уровень заново', 'RUN_REQUIRED');
    }

    const payload = auth.verifyRunToken(body.run_token, req.user.id, levelId);
    const serverElapsed = Math.max(0, Math.floor(Date.now() / 1000) - Number(payload.iat || 0));

    const already = usedNonces.get(payload.nonce);
    if (already) {
      if (already.userId === req.user.id && already.levelId === levelId && Date.now() - already.at <= NONCE_TTL_MS) {
        return res.json({ ...already.response, duplicate: true });
      }
      throw new HttpError(409, 'Этот забег уже был сохранён', 'RUN_ALREADY_USED');
    }

    const level = await loadLevelRow(levelId);
    if (!level) throw new HttpError(404, 'Уровень не найден в базе данных', 'LEVEL_NOT_FOUND');

    const checked = rules.validateResult(levelId, body, serverElapsed);
    if (!checked.ok) throw new HttpError(400, checked.error, 'INVALID_RESULT');
    const data = checked.data;

    let saved;
    try {
      saved = await db.withTransaction(async (client) => {
        // Прогресс блокируем на время транзакции, чтобы параллельные запросы не потеряли очки
        const progRes = await client.query(
          'SELECT unlocked_level, total_score FROM player_progress WHERE user_id = $1 FOR UPDATE',
          [req.user.id]
        );
        let progressRow = progRes.rows[0];
        if (!progressRow) {
          const created = await client.query(
            `INSERT INTO player_progress (user_id, unlocked_level, total_score)
             VALUES ($1, 1, 0)
             ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id
             RETURNING unlocked_level, total_score`,
            [req.user.id]
          );
          progressRow = created.rows[0];
        }
        const prevUnlocked = progressRow.unlocked_level;

        if (levelId > prevUnlocked) {
          throw new HttpError(403, `Уровень «${level.name}» ещё закрыт. Пройдите предыдущие уровни.`, 'LEVEL_LOCKED');
        }

        const inserted = await client.query(
          `INSERT INTO game_results
             (user_id, level_id, score, gifts_collected, completion_time, completed, detections, captures)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id, level_id, score, gifts_collected, completion_time, completed, detections, captures, created_at`,
          [
            req.user.id,
            levelId,
            data.score,
            data.gifts,
            data.time,
            data.completed,
            data.detections,
            data.captures,
          ]
        );

        const nextUnlocked = data.completed ? Math.min(levelId + 1, rules.TOTAL_LEVELS) : 1;
        const updated = await client.query(
          `UPDATE player_progress
              SET unlocked_level = GREATEST(unlocked_level, $2),
                  total_score = total_score + $3,
                  updated_at = NOW()
            WHERE user_id = $1
            RETURNING unlocked_level, total_score, updated_at`,
          [req.user.id, nextUnlocked, data.score]
        );

        return {
          result: inserted.rows[0],
          progress: updated.rows[0],
          newlyUnlockedLevel: updated.rows[0].unlocked_level > prevUnlocked ? updated.rows[0].unlocked_level : null,
        };
      });
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw err;
    }

    const response = {
      result: {
        id: saved.result.id,
        level_id: saved.result.level_id,
        score: saved.result.score,
        gifts_collected: saved.result.gifts_collected,
        completion_time: saved.result.completion_time,
        completed: saved.result.completed,
        detections: saved.result.detections,
        captures: saved.result.captures,
        created_at: saved.result.created_at,
      },
      breakdown: {
        common: data.common,
        gold: data.gold,
        rare: data.rare,
        no_detection_bonus: data.completed && data.detections === 0 ? rules.NO_DETECTION_BONUS : 0,
        capture_penalty: data.captures * rules.CAPTURE_PENALTY,
      },
      progress: formatProgress(saved.progress),
      newly_unlocked_level: saved.newlyUnlockedLevel,
    };

    usedNonces.set(payload.nonce, {
      userId: req.user.id,
      levelId,
      at: Date.now(),
      response,
    });

    res.status(201).json(response);
  })
);

// GET /api/stats — личная статистика игрока
router.get(
  '/stats',
  auth.requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.user.id;

    const [userRes, progressRow, totalsRes, byLevelRes, recentRes] = await Promise.all([
      db.query('SELECT id, username, created_at FROM users WHERE id = $1', [userId]),
      ensureProgress(userId),
      db.query(
        `SELECT COUNT(*)::int AS games_played,
                COUNT(*) FILTER (WHERE completed)::int AS games_completed,
                COALESCE(MAX(score), 0)::int AS best_score,
                COALESCE(SUM(score), 0)::int AS total_score,
                COALESCE(SUM(gifts_collected), 0)::int AS total_gifts,
                COALESCE(SUM(gifts_collected) FILTER (WHERE completed), 0)::int AS stolen_gifts,
                COALESCE(SUM(detections), 0)::int AS total_detections,
                COALESCE(SUM(captures), 0)::int AS total_captures,
                COALESCE(SUM(completion_time) FILTER (WHERE completed), 0)::int AS total_time,
                COALESCE(MIN(completion_time) FILTER (WHERE completed), 0)::int AS fastest_time
           FROM game_results
          WHERE user_id = $1`,
        [userId]
      ),
      db.query(
        `SELECT gr.level_id,
                l.name,
                MAX(gr.score)::int AS best_score,
                MIN(gr.completion_time) FILTER (WHERE gr.completed)::int AS best_time,
                BOOL_OR(gr.completed) AS completed,
                COUNT(*)::int AS attempts
           FROM game_results gr
           JOIN levels l ON l.id = gr.level_id
          WHERE gr.user_id = $1
          GROUP BY gr.level_id, l.name
          ORDER BY gr.level_id`,
        [userId]
      ),
      db.query(
        `SELECT gr.id, gr.level_id, l.name AS level_name, gr.score, gr.gifts_collected,
                gr.completion_time, gr.completed, gr.detections, gr.captures, gr.created_at
           FROM game_results gr
           JOIN levels l ON l.id = gr.level_id
          WHERE gr.user_id = $1
          ORDER BY gr.created_at DESC, gr.id DESC
          LIMIT 12`,
        [userId]
      ),
    ]);

    const totals = totalsRes.rows[0];
    res.json({
      user: userRes.rows[0] || { id: userId, username: req.user.username },
      progress: formatProgress(progressRow),
      totals: {
        games_played: totals.games_played,
        games_completed: totals.games_completed,
        best_score: totals.best_score,
        total_score: totals.total_score,
        total_gifts: totals.total_gifts,
        stolen_gifts: totals.stolen_gifts,
        total_detections: totals.total_detections,
        total_captures: totals.total_captures,
        total_time: totals.total_time,
        fastest_time: totals.fastest_time,
      },
      levels: byLevelRes.rows,
      recent: recentRes.rows,
    });
  })
);

module.exports = router;
