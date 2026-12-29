-- Applied once by db.rs, inside a transaction. All older runs used tones.
ALTER TABLE typing_runs ADD COLUMN plain INTEGER NOT NULL DEFAULT 0;
DROP INDEX IF EXISTS idx_active_typing_article;
CREATE UNIQUE INDEX idx_active_typing_mode ON typing_runs(article_id,plain) WHERE finished=0;
CREATE INDEX idx_recent_typing_mode ON typing_runs(plain,finished,updated_at DESC);
