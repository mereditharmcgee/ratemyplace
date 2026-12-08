-- migrations/0044_review_sent_back.sql
-- A send-back (privacy round 1, piece 5) returns a review to its author to edit and resubmit.
-- It is not a new status: reviews.status is a CHECK list and widening it means rebuilding the
-- reviews table. A sent-back review has status 'rejected' (so every public query, which reads
-- only 'approved', drops it at once) plus these four columns, which make it its own state for
-- the admin filters, the author's profile and the notices:
--   sent_back_at      unix seconds of the send-back; NULL on every other review
--   sent_back_reason  one of the canned reasons (SEND_BACK_REASONS in src/lib/sendBackReasons.ts)
--   sent_back_by      the admin's user id (never sent to the author)
--   sent_back_note    an optional note from the admin to the author
-- Any later status change by an admin, and the author's resubmit, clear all four.
--
-- Additive only: four nullable columns with no default, so every existing review reads NULL
-- and nothing it shows changes. Public pages select r.* and ignore them. It does not touch
-- reviews.updated_at or buildings.updated_at.
--
-- Apply by hand, once, BEFORE the code that writes it deploys (see migrations/AGENTS.md):
--   npx wrangler d1 execute ratemyplace-db --remote --file migrations/0044_review_sent_back.sql
-- SQLite has no ADD COLUMN IF NOT EXISTS, so a second run fails at the first statement with
-- "duplicate column name: sent_back_at" and changes nothing. If a run stops partway, check
-- which columns exist first:
--   SELECT name FROM pragma_table_info('reviews') WHERE name LIKE 'sent_back_%'
-- and run by hand only the ALTER statements whose column is missing.
ALTER TABLE reviews ADD COLUMN sent_back_at INTEGER;
ALTER TABLE reviews ADD COLUMN sent_back_reason TEXT CHECK (sent_back_reason IN (
  'names_person', 'health_other', 'identifies_you', 'slurs', 'accusation'
));
ALTER TABLE reviews ADD COLUMN sent_back_by TEXT;
ALTER TABLE reviews ADD COLUMN sent_back_note TEXT;
