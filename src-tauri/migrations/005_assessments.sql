-- 0.5.0 测评进度和历史报告。启动时由 src/db.rs 自动创建。
CREATE TABLE IF NOT EXISTS assessments (
    id TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
