-- migrations/0043_review_redactions_and_revisions.sql
-- Two private tables for the moderator tools (privacy round 1, piece 5). Neither is ever read
-- by a public page except through src/lib/redaction.ts, which only ever removes text.
--
-- review_redactions: what an admin removed from the public version of a review. The reviews
-- row is never changed; public pages apply the active rows at render time. The removed text is
-- kept here, privately, so a redaction can be undone and re-found after the author edits.
--   kind 'span'   part of a free-text field (title, review text, comments): original_text is
--                 the removed snippet, span_start/span_end where it sat when it was redacted
--   kind 'field'  a whole field: original_text is the value as it was, as text
--   field_hash    SHA-256 (hex) of the whole field's value when it was redacted, so the admin
--                 view can tell an unchanged field from one the author has since edited
--   undone_at     set by an undo; an undone row is kept, never deleted, and applies no more
--
-- review_revisions: the author's previous version, kept each time they edit a review. Before
-- this, an edit overwrote the title, text and comments with no copy kept and no log. The
-- author is not an admin, so the edit cannot go in audit_logs (admin_user_id and admin_ip are
-- NOT NULL); this row is its log. `previous` is a JSON object of every column the edit route
-- writes, as stored just before the edit (src/lib/reviewRevisions.ts). Admin-only.
--
-- PRODUCTION NOTE: additive and FULLY IDEMPOTENT, like 0032 to 0034 and 0040. CREATE TABLE IF
-- NOT EXISTS and CREATE INDEX IF NOT EXISTS only: no ALTER TABLE, no table rebuild, nothing on
-- `buildings` (so no sitemap lastmod moves). No live code reads either table, so it can be
-- applied before the code that uses it. Apply it with `wrangler d1 execute --remote --file`,
-- never `migrations apply --remote` (see migrations/AGENTS.md). The new code needs it: public
-- pages withhold every redactable answer when they cannot read review_redactions, and an
-- author's edit fails when it cannot write review_revisions, so apply it before deploying.

CREATE TABLE IF NOT EXISTS review_redactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id TEXT NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  -- MAINTENANCE: the same list as REDACTION_FIELDS in src/lib/redactionFields.ts.
  field TEXT NOT NULL CHECK (field IN (
    'review_title', 'review_text', 'comments',
    'rent_amount', 'unit_type', 'bathrooms', 'square_footage', 'tenancy_dates',
    'accepts_housing_vouchers', 'pet_types', 'amenities', 'utilities_included', 'laundry',
    'parking_type', 'pest_types_experienced', 'landlord_name', 'property_manager_name'
  )),
  kind TEXT NOT NULL CHECK (kind IN ('span', 'field')),
  original_text TEXT NOT NULL,
  span_start INTEGER,
  span_end INTEGER,
  field_hash TEXT NOT NULL,
  note TEXT,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  undone_at INTEGER,
  undone_by TEXT,
  undo_note TEXT,
  CHECK (kind = 'field' OR (span_start IS NOT NULL AND span_end IS NOT NULL AND span_end > span_start))
);

CREATE INDEX IF NOT EXISTS idx_review_redactions_review ON review_redactions(review_id, undone_at);

CREATE TABLE IF NOT EXISTS review_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id TEXT NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  -- The author who saved the edit. Kept as text, not a foreign key, so the history outlives
  -- nothing it should not: the row goes with its review.
  user_id TEXT,
  previous_status TEXT,
  previous TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_review_revisions_review ON review_revisions(review_id, created_at);
