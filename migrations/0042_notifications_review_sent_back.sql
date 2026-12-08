-- migrations/0042_notifications_review_sent_back.sql
-- Add the notification event a send-back writes (privacy round 1, piece 5):
--   review_sent_back  an admin returned the review to its author to edit and resubmit
-- SQLite cannot ALTER a CHECK constraint, so the table is rebuilt the way 0037 did: create
-- notifications_v3, copy every row with its id, drop, rename, recreate the two indexes.
--
-- The starting point is 0037's definition, which lives on feat/tenant-protections and is
-- already on production: everything except the CHECK list is 0021's, column for column, and
-- the list keeps 0037's verification_approved and verification_rejected. Leaving those out
-- would lose every proof-of-address decision notice. moderationMigrations.test.ts holds 0037's
-- list as a fixture and fails if this list stops being a superset of it.
--
-- This file does not need 0037 to have run first: the columns are 0021's either way, so the
-- copy works from 0021's table (this branch's test schema) or 0037's (production).
--
-- No PRAGMA, as in 0037. Nothing references notifications, so the DROP cascades nothing, and
-- the copy keeps every row's user_id and review_id, which already satisfy the same two
-- foreign keys. D1 also ignores `PRAGMA foreign_keys = OFF` inside its transaction.
--
-- A re-run is harmless only while this is the newest rebuild of the table. Once a later
-- migration rebuilds it, re-running this file would put this CHECK list back.
--
-- If a run stops after the INSERT and before the DROP, the original table is untouched and a
-- re-run fails at the INSERT on a duplicate id. Drop the copy table
-- (DROP TABLE notifications_v3) and run the file again. If a run stops between the DROP and
-- the RENAME, a re-run stops at the INSERT and changes nothing; finish by hand with the RENAME
-- and the two CREATE INDEX statements below.
--
-- PRODUCTION NOTE: apply with `wrangler d1 execute --remote --file`, never
-- `migrations apply --remote`, before the branch that writes review_sent_back is pushed or its
-- preview is used. The live code writes no new event, so applying it first is safe.

CREATE TABLE IF NOT EXISTS notifications_v3 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'review_approved', 'review_rejected', 'review_disputed', 'dispute_resolved',
    -- proof-of-address decisions (migration 0037)
    'verification_approved', 'verification_rejected',
    -- moderator send-back (migration 0042)
    'review_sent_back'
  )),
  -- MAINTENANCE: extend this list in the same change that adds a NotificationEventType in
  -- src/lib/notifications.ts. A missing value fails the INSERT, and createNotification is
  -- best-effort, so the notice is lost with only a log line.
  review_id TEXT REFERENCES reviews(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  read_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

INSERT INTO notifications_v3 (id, user_id, event_type, review_id, message, read_at, created_at)
SELECT id, user_id, event_type, review_id, message, read_at, created_at
FROM notifications;

DROP TABLE notifications;

ALTER TABLE notifications_v3 RENAME TO notifications;

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(user_id, read_at) WHERE read_at IS NULL;
