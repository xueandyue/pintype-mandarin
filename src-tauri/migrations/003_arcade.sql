-- 0.3.0 adds game results and idempotent event keys without changing prior records.
CREATE TABLE IF NOT EXISTS game_events (event_id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS game_runs (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);
