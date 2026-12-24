-- migrations/0045_sitemap_lastmod_overrides.sql
-- A sitemap last-modified date for a page whose content changed without any row of its own
-- changing (privacy round 1, piece 7). The round hides owner names, trims small-building
-- review display and drops landlord profile fields, and none of that touches the dates the
-- sitemap reads: `buildings.updated_at` means "an admin edited this" (see records/pull.ts) and
-- must not be bulk-bumped, and landlord entries carry no date at all. src/lib/sitemap.ts reads
-- this table: a building's lastmod is the later of its own expression and changed_at here, and
-- a landlord entry carries changed_at when it has a row.
--
-- PRODUCTION NOTE: additive and FULLY IDEMPOTENT. One CREATE TABLE IF NOT EXISTS, no ALTER
-- TABLE, nothing on an existing table, and the sitemap code falls back to its old dates when
-- the table is missing, so it can be applied before or after the code deploys. Apply it with
-- `wrangler d1 execute --remote --file`, never `migrations apply --remote` (see
-- migrations/AGENTS.md). Rows come from scripts/sitemap-lastmod-sql.ts, whose output is a
-- separate file the coordinator applies; nothing here inserts any.
--
-- changed_at is one date for a whole batch (the day the change shipped), never a review date,
-- so the sitemap still tells no one when a tenant posted.
CREATE TABLE IF NOT EXISTS sitemap_lastmod_overrides (
  -- Which sitemap entry: 'building' (keyed by buildings.id) or 'landlord' (landlords.id).
  path_kind TEXT NOT NULL CHECK (path_kind IN ('building', 'landlord')),
  entity_id TEXT NOT NULL,
  -- Unix seconds.
  changed_at INTEGER NOT NULL,
  -- Why the page changed: a short code, or several joined by commas (sitemapChanges.ts).
  reason TEXT NOT NULL,
  PRIMARY KEY (path_kind, entity_id)
);
