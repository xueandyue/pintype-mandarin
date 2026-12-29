-- A single resumable trip plus lightweight results for completed trips.
CREATE TABLE IF NOT EXISTS survival_runs (
    id TEXT PRIMARY KEY,
    active INTEGER NOT NULL,
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_survival_active
    ON survival_runs(active) WHERE active = 1;
