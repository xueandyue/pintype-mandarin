CREATE TABLE IF NOT EXISTS typing_runs (
    id TEXT PRIMARY KEY,
    article_id INTEGER NOT NULL,
    finished INTEGER NOT NULL,
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_active_typing_article
    ON typing_runs(article_id) WHERE finished = 0;
