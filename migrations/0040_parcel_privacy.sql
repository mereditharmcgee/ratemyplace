-- migrations/0040_parcel_privacy.sql
-- The data dashboard's owner-occupant flag, per parcel, for the main site (privacy round 1).
-- The rule is computed in dashboard/pipeline/privacy_flags.py and exported, with no names, by
-- dashboard/pipeline/export_parcel_privacy.py; scripts/parcel-privacy-sql.ts turns that CSV into
-- the SQL that fills this table. The site reads it in src/lib/records/ownerPrivacy.ts (owner
-- names) and src/lib/reviewPrivacy.ts (small-building review display).
--
-- PRODUCTION NOTE: additive and FULLY IDEMPOTENT, like 0032 to 0034. One CREATE TABLE IF NOT
-- EXISTS: no ALTER TABLE, no table rebuild, nothing on `buildings` (so no sitemap lastmod moves)
-- and nothing the live code reads, so it can be applied before the code that uses it deploys.
-- Apply it with `wrangler d1 execute --remote --file`, never `migrations apply --remote` (see
-- migrations/AGENTS.md). Numbering: 0037 and 0038 are on feat/tenant-protections (already on
-- production) and 0039 is reserved, so this file is 0040.
--
-- The table starts empty. Until it is loaded, the site treats every parcel as unknown: owner
-- names fall back to the site's own classifier (a person's name is hidden, a business's is
-- shown) and every reviewed building counts as small. Both are the private direction.
CREATE TABLE IF NOT EXISTS parcel_privacy (
  -- Canonical 10-digit parcel id with the leading zero, the form buildings.parcel_id and
  -- building_owners.parcel_id hold. The dashboard's main assessing record PID for the lot.
  parcel_id TEXT PRIMARY KEY,
  -- 1 when the dashboard publishes this parcel's owner as "Individual owner" (export.py `hidden`).
  owner_hidden INTEGER NOT NULL CHECK (owner_hidden IN (0, 1)),
  -- 1 when the parcel has 6 or fewer units or no reliable count (privacy_flags.small_building).
  small_building INTEGER NOT NULL CHECK (small_building IN (0, 1)),
  -- The date of the city pull the flags came from, YYYY-MM-DD.
  snapshot TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
