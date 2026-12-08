-- scripts/sql/sitemap-lastmod/building_owners.sql
-- READ-ONLY input for scripts/sitemap-lastmod-sql.ts (privacy round 1, piece 7). One SELECT; it changes nothing.
-- Every owner of record row. NAMES PEOPLE.
-- Save the output only to a private folder outside the repo:
--   npx wrangler d1 execute ratemyplace-db --remote --json --command "$(sed '/^--/d' scripts/sql/sitemap-lastmod/building_owners.sql)" > <private dir>/building_owners.json
-- (--command, never --file: --remote --file returns only a summary row.)
SELECT building_id, fiscal_year, parcel_id, owner, owner_key, is_entity, residential FROM building_owners;
