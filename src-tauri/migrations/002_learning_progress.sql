-- Version 0.2.0: db.rs checks for each column before applying it to existing databases.
-- This file documents the migration; do not execute it repeatedly by hand.
ALTER TABLE mistakes ADD COLUMN correct_streak INTEGER NOT NULL DEFAULT 0;
ALTER TABLE mistakes ADD COLUMN context TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS article_progress (
    article_key TEXT PRIMARY KEY,
    next_index INTEGER NOT NULL,
    total INTEGER NOT NULL
);
