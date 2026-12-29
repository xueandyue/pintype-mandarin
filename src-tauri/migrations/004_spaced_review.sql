-- Reference only: db.rs checks review_due existence and runs this migration once.
BEGIN;
ALTER TABLE mistakes ADD COLUMN review_due TEXT NOT NULL DEFAULT '';
ALTER TABLE mistakes ADD COLUMN review_last TEXT NOT NULL DEFAULT '';
ALTER TABLE mistakes ADD COLUMN review_checks INTEGER NOT NULL DEFAULT 0;
ALTER TABLE mistakes ADD COLUMN review_correct INTEGER NOT NULL DEFAULT 0;
UPDATE mistakes SET correct_streak=0, review_due=date('now','localtime');
COMMIT;
