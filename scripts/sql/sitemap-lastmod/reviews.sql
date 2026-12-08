-- scripts/sql/sitemap-lastmod/reviews.sql
-- READ-ONLY input for scripts/sitemap-lastmod-sql.ts (privacy round 1, piece 7). One SELECT; it changes nothing.
-- Which buildings have an approved review. No review text and no dates.
-- Save the output only to a private folder outside the repo:
--   npx wrangler d1 execute ratemyplace-db --remote --json --command "$(sed '/^--/d' scripts/sql/sitemap-lastmod/reviews.sql)" > <private dir>/reviews.json
-- (--command, never --file: --remote --file returns only a summary row.)
SELECT DISTINCT building_id, status FROM reviews WHERE status = 'approved';
