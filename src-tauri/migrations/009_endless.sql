CREATE TABLE IF NOT EXISTS endless_runs (
    id TEXT PRIMARY KEY,
    active INTEGER NOT NULL,
    turn INTEGER NOT NULL,
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_endless_active ON endless_runs(active) WHERE active=1;
