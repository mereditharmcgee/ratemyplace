-- scripts/sql/sitemap-lastmod/buildings.sql
-- READ-ONLY input for scripts/sitemap-lastmod-sql.ts (privacy round 1, piece 7). One SELECT; it changes nothing.
-- Every building: id, slug, parcel and landlord link. No names.
-- Save the output only to a private folder outside the repo:
--   npx wrangler d1 execute ratemyplace-db --remote --json --command "$(sed '/^--/d' scripts/sql/sitemap-lastmod/buildings.sql)" > <private dir>/buildings.json
-- (--command, never --file: --remote --file returns only a summary row.)
SELECT id, slug, parcel_id, landlord_id FROM buildings;
