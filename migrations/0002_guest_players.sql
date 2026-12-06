ALTER TABLE game_users ADD COLUMN display_name TEXT;
ALTER TABLE game_users ADD COLUMN is_guest INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS game_users_guest_idx ON game_users(is_guest);
