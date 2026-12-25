-- ============================================================================
--  «Гринч крадёт Новый год» — схема базы данных PostgreSQL
-- ============================================================================
--  Применение (любой из способов):
--    1) npm run db:init
--       — подключается к базе из .env (по умолчанию postgres), создаёт схему
--         grinch_game и применяет этот файл;
--    2) Вручную в DBeaver: подключитесь к базе postgres (пользователь postgres,
--       пароль postgres), откройте этот файл и выполните его целиком
--       (Alt+X) — или в psql:  psql -U postgres -d postgres -f database/schema.sql
--
--  Все объекты игры создаются в отдельной схеме grinch_game внутри базы postgres,
--  чтобы не смешивать таблицы игры с другими данными этой базы.
--  Скрипт идемпотентен: его можно запускать повторно.
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS grinch_game;
SET search_path TO grinch_game, public;

-- ---------------------------------------------------------------------------
-- 1. Игроки
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id            SERIAL PRIMARY KEY,
    username      VARCHAR(24)  NOT NULL,
    password_hash TEXT         NOT NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT users_username_len_chk CHECK (char_length(username) BETWEEN 3 AND 24)
);

-- Имена игроков уникальны без учёта регистра («Гринч» и «гринч» — один игрок)
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_uidx ON users (LOWER(username));

-- ---------------------------------------------------------------------------
-- 2. Уровни
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS levels (
    id             INTEGER PRIMARY KEY,
    name           VARCHAR(80) NOT NULL,
    difficulty     VARCHAR(20) NOT NULL,
    gifts_required INTEGER     NOT NULL CHECK (gifts_required > 0),
    time_limit     INTEGER     CHECK (time_limit IS NULL OR time_limit > 0)
);

COMMENT ON COLUMN levels.time_limit IS 'Ограничение времени в секундах; NULL — без ограничения';

-- ---------------------------------------------------------------------------
-- 3. Результаты прохождений
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS game_results (
    id              SERIAL PRIMARY KEY,
    user_id         INTEGER     NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
    level_id        INTEGER     NOT NULL REFERENCES levels(id) ON DELETE CASCADE,
    score           INTEGER     NOT NULL CHECK (score >= 0),
    gifts_collected INTEGER     NOT NULL CHECK (gifts_collected >= 0),
    completion_time INTEGER     NOT NULL CHECK (completion_time >= 0),
    completed       BOOLEAN     NOT NULL DEFAULT FALSE,
    detections      INTEGER     NOT NULL DEFAULT 0 CHECK (detections >= 0),
    captures        INTEGER     NOT NULL DEFAULT 0 CHECK (captures >= 0),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON COLUMN game_results.completion_time IS 'Время прохождения в секундах';
COMMENT ON COLUMN game_results.detections      IS 'Сколько раз эльфы переходили в режим погони';
COMMENT ON COLUMN game_results.captures         IS 'Сколько раз эльфам удалось поймать Гринча';

CREATE INDEX IF NOT EXISTS game_results_user_idx       ON game_results (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS game_results_leaderboard_idx ON game_results (score DESC, created_at ASC);
CREATE INDEX IF NOT EXISTS game_results_level_idx      ON game_results (level_id, user_id);

-- ---------------------------------------------------------------------------
-- 4. Прогресс игрока
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS player_progress (
    id             SERIAL PRIMARY KEY,
    user_id        INTEGER     NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    unlocked_level INTEGER     NOT NULL DEFAULT 1 CHECK (unlocked_level BETWEEN 1 AND 3),
    total_score    INTEGER     NOT NULL DEFAULT 0 CHECK (total_score >= 0),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 5. Серверные пользовательские сессии
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_sessions (
    id UUID PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token_hash TEXT NOT NULL CHECK (refresh_token_hash ~ '^[0-9a-f]{64}$'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON user_sessions (user_id);
CREATE INDEX IF NOT EXISTS user_sessions_expiry_idx ON user_sessions (expires_at);

-- ---------------------------------------------------------------------------
-- 6. Начальные данные: три уровня
--    (геометрия уровней хранится на клиенте в client/js/levels.js,
--     а здесь — названия, сложность, норма подарков и лимит времени)
-- ---------------------------------------------------------------------------
INSERT INTO levels (id, name, difficulty, gifts_required, time_limit) VALUES
    (1, 'Тихий городок',          'Лёгкий',  10, NULL),
    (2, 'Рождественская площадь',  'Средний', 20, NULL),
    (3, 'Последний подарок',       'Сложный', 30, 270)
ON CONFLICT (id) DO UPDATE
    SET name           = EXCLUDED.name,
        difficulty     = EXCLUDED.difficulty,
        gifts_required = EXCLUDED.gifts_required,
        time_limit     = EXCLUDED.time_limit;

-- ---------------------------------------------------------------------------
-- 7. Представление для таблицы рекордов
--    (одна строка на игрока: лучший результат, украденные подарки, уровни)
-- ---------------------------------------------------------------------------
DROP VIEW IF EXISTS leaderboard_view;
CREATE VIEW leaderboard_view AS
SELECT
    u.id                                                   AS user_id,
    u.username                                             AS username,
    COALESCE(MAX(gr.score), 0)                             AS best_score,
    COALESCE(SUM(gr.gifts_collected) FILTER (WHERE gr.completed), 0)::int AS gifts_stolen,
    COUNT(DISTINCT gr.level_id) FILTER (WHERE gr.completed)::int AS levels_passed,
    COUNT(gr.id) FILTER (WHERE gr.completed)::int           AS levels_completed_total,
    MIN(gr.created_at) FILTER (WHERE gr.completed)         AS first_completed_at,
    COALESCE(pp.unlocked_level, 1)                         AS unlocked_level
FROM users u
LEFT JOIN game_results gr   ON gr.user_id = u.id
LEFT JOIN player_progress pp ON pp.user_id = u.id
GROUP BY u.id, u.username, pp.unlocked_level;
