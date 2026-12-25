-- Additive, repeatable migration; no changes to existing player data.
BEGIN;
SET LOCAL search_path TO grinch_game, public;
CREATE TABLE IF NOT EXISTS grinch_game.user_sessions (
    id UUID PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES grinch_game.users(id) ON DELETE CASCADE,
    refresh_token_hash TEXT NOT NULL CHECK (refresh_token_hash ~ '^[0-9a-f]{64}$'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON grinch_game.user_sessions (user_id);
CREATE INDEX IF NOT EXISTS user_sessions_expiry_idx ON grinch_game.user_sessions (expires_at);
COMMIT;
