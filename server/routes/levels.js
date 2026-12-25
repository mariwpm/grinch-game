'use strict';

const express = require('express');
const db = require('../db');
const rules = require('../gameRules');
const { ensureProgress, formatProgress } = require('../progress');
const { asyncHandler } = require('../middleware/errors');
const auth = require('../middleware/auth');

const router = express.Router();

// GET /api/levels — список уровней из PostgreSQL (+ правила и статус открытия для игрока)
router.get(
  '/levels',
  asyncHandler(async (req, res) => {
    const found = await db.query(
      'SELECT id, name, difficulty, gifts_required, time_limit FROM levels ORDER BY id'
    );

    let unlockedLevel = 1;
    if (req.user) {
      const progress = await ensureProgress(req.user.id);
      unlockedLevel = progress.unlocked_level;
    }

    const levels = found.rows.map((row) => {
      const r = rules.LEVEL_RULES[row.id] || null;
      return {
        id: row.id,
        name: row.name,
        difficulty: row.difficulty,
        gifts_required: row.gifts_required,
        time_limit: row.time_limit,
        unlocked: req.user ? row.id <= unlockedLevel : row.id === 1,
        bag_capacity: r ? r.bagCapacity : null,
        gift_counts: r ? r.gifts : null,
        max_score: rules.maxScoreFor(row.id),
        gold_gift: rules.GIFT_VALUES.gold,
        rare_gift: rules.GIFT_VALUES.rare,
        no_detection_bonus: rules.NO_DETECTION_BONUS,
        capture_penalty: rules.CAPTURE_PENALTY,
        max_captures: rules.MAX_CAPTURES,
      };
    });

    res.json({
      levels,
      unlocked_level: unlockedLevel,
      scoring: {
        common: rules.GIFT_VALUES.common,
        gold: rules.GIFT_VALUES.gold,
        rare: rules.GIFT_VALUES.rare,
        no_detection_bonus: rules.NO_DETECTION_BONUS,
        capture_penalty: rules.CAPTURE_PENALTY,
        max_captures: rules.MAX_CAPTURES,
      },
    });
  })
);

// GET /api/progress — прогресс текущего игрока
router.get(
  '/progress',
  auth.requireAuth,
  asyncHandler(async (req, res) => {
    const progress = await ensureProgress(req.user.id);
    res.json({ progress: formatProgress(progress), total_levels: rules.TOTAL_LEVELS });
  })
);

module.exports = router;
