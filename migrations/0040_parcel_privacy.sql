-- migrations/0040_parcel_privacy.sql
-- The data dashboard's owner-occupant flag, per parcel, for the main site (privacy round 1).
-- The rule is computed in dashboard/pipeline/privacy_flags.py and exported (with the owner name on
-- flagged parcels only) by dashboard/pipeline/export_parcel_privacy.py; scripts/parcel-privacy-sql.ts
-- turns that CSV into the SQL that fills this table. The site reads it in src/lib/records/ownerPrivacy.ts (owner
-- names) and src/lib/reviewPrivacy.ts (small-building review display).
--
-- PRODUCTION NOTE: additive and FULLY IDEMPOTENT, like 0032 to 0034. One CREATE TABLE IF NOT
-- EXISTS and three CREATE INDEX IF NOT EXISTS (one of them on building_owners, from 0034): no
-- ALTER TABLE, no table rebuild, nothing on `buildings` (so no sitemap lastmod moves) and
-- nothing the live code reads, so it can be applied before the code that uses it deploys.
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
  -- The site's owner key (ownerKey in src/lib/records/ownerOfRecord.ts, the normalization
  -- building_owners.owner_key uses) of the assessor owner, computed by the loader from the name
  -- the export carries for flagged parcels only. NULL on every unflagged parcel, which the CHECK
  -- enforces: no name is stored for a parcel whose owner is not hidden.
  owner_key TEXT CHECK (owner_key IS NULL OR owner_hidden = 1),
  -- The date of the city pull the flags came from, YYYY-MM-DD.
  snapshot TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- The flagged keys, exact and loose (single-letter tokens dropped; ownerPrivacy.ts
-- looseOwnerKeySql spells the expression, and a test holds these indexes to it, because SQLite
-- uses an expression index only when the query writes the expression the same way).
CREATE INDEX IF NOT EXISTS idx_parcel_privacy_owner_key ON parcel_privacy(owner_key) WHERE owner_hidden = 1;
CREATE INDEX IF NOT EXISTS idx_parcel_privacy_owner_loose ON parcel_privacy(trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(' ' || owner_key || ' ', ' A ', ' '), ' A ', ' '), ' B ', ' '), ' B ', ' '), ' C ', ' '), ' C ', ' '), ' D ', ' '), ' D ', ' '), ' E ', ' '), ' E ', ' '), ' F ', ' '), ' F ', ' '), ' G ', ' '), ' G ', ' '), ' H ', ' '), ' H ', ' '), ' I ', ' '), ' I ', ' '), ' J ', ' '), ' J ', ' '), ' K ', ' '), ' K ', ' '), ' L ', ' '), ' L ', ' '), ' M ', ' '), ' M ', ' '), ' N ', ' '), ' N ', ' '), ' O ', ' '), ' O ', ' '), ' P ', ' '), ' P ', ' '), ' Q ', ' '), ' Q ', ' '), ' R ', ' '), ' R ', ' '), ' S ', ' '), ' S ', ' '), ' T ', ' '), ' T ', ' '), ' U ', ' '), ' U ', ' '), ' V ', ' '), ' V ', ' '), ' W ', ' '), ' W ', ' '), ' X ', ' '), ' X ', ' '), ' Y ', ' '), ' Y ', ' '), ' Z ', ' '), ' Z ', ' '), ' ')) WHERE owner_hidden = 1;
CREATE INDEX IF NOT EXISTS idx_building_owners_owner_loose ON building_owners(trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(' ' || owner_key || ' ', ' A ', ' '), ' A ', ' '), ' B ', ' '), ' B ', ' '), ' C ', ' '), ' C ', ' '), ' D ', ' '), ' D ', ' '), ' E ', ' '), ' E ', ' '), ' F ', ' '), ' F ', ' '), ' G ', ' '), ' G ', ' '), ' H ', ' '), ' H ', ' '), ' I ', ' '), ' I ', ' '), ' J ', ' '), ' J ', ' '), ' K ', ' '), ' K ', ' '), ' L ', ' '), ' L ', ' '), ' M ', ' '), ' M ', ' '), ' N ', ' '), ' N ', ' '), ' O ', ' '), ' O ', ' '), ' P ', ' '), ' P ', ' '), ' Q ', ' '), ' Q ', ' '), ' R ', ' '), ' R ', ' '), ' S ', ' '), ' S ', ' '), ' T ', ' '), ' T ', ' '), ' U ', ' '), ' U ', ' '), ' V ', ' '), ' V ', ' '), ' W ', ' '), ' W ', ' '), ' X ', ' '), ' X ', ' '), ' Y ', ' '), ' Y ', ' '), ' Z ', ' '), ' Z ', ' '), ' '));
