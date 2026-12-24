-- scripts/sql/sitemap-lastmod/building_records.sql
-- READ-ONLY input for scripts/sitemap-lastmod-sql.ts (privacy round 1, piece 7). One SELECT; it changes nothing.
-- Which buildings have an assessment record (a records panel). No record contents.
-- Save the output only to a private folder outside the repo:
--   npx wrangler d1 execute ratemyplace-db --remote --json --command "$(sed '/^--/d' scripts/sql/sitemap-lastmod/building_records.sql)" > <private dir>/building_records.json
-- (--command, never --file: --remote --file returns only a summary row.) Ordered by its key, so a
-- large result can be saved in LIMIT/OFFSET parts (building_records.1.json, building_records.2.json, ...) without
-- skipping or repeating a row; scripts/sitemap-lastmod-sql.ts shows the pattern.
SELECT DISTINCT building_id, kind FROM building_records WHERE kind = 'assessment' ORDER BY building_id;
