-- scripts/sql/sitemap-lastmod/parcel_privacy.sql
-- READ-ONLY input for scripts/sitemap-lastmod-sql.ts (privacy round 1, piece 7). One SELECT; it changes nothing.
-- The owner-occupant and small-building flags, with flagged owner keys. NAMES PEOPLE.
-- Save the output only to a private folder outside the repo:
--   npx wrangler d1 execute ratemyplace-db --remote --json --command "$(sed '/^--/d' scripts/sql/sitemap-lastmod/parcel_privacy.sql)" > <private dir>/parcel_privacy.json
-- (--command, never --file: --remote --file returns only a summary row.) Ordered by its key, so a
-- large result can be saved in LIMIT/OFFSET parts (parcel_privacy.1.json, parcel_privacy.2.json, ...) without
-- skipping or repeating a row; scripts/sitemap-lastmod-sql.ts shows the pattern.
SELECT parcel_id, owner_hidden, small_building, owner_key, snapshot FROM parcel_privacy ORDER BY parcel_id;
