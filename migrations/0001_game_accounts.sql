CREATE TABLE IF NOT EXISTS game_users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0 CHECK(score >= 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS game_users_score_idx ON game_users(score DESC);
CREATE TABLE IF NOT EXISTS game_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES game_users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  last_score_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS game_sessions_token_idx ON game_sessions(token_hash);
CREATE INDEX IF NOT EXISTS game_sessions_expiry_idx ON game_sessions(expires_at);
