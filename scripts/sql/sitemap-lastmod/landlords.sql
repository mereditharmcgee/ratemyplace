-- scripts/sql/sitemap-lastmod/landlords.sql
-- READ-ONLY input for scripts/sitemap-lastmod-sql.ts (privacy round 1, piece 7). One SELECT; it changes nothing.
-- Every landlord profile name. NAMES PEOPLE (reviewer-entered).
-- Save the output only to a private folder outside the repo:
--   npx wrangler d1 execute ratemyplace-db --remote --json --command "$(sed '/^--/d' scripts/sql/sitemap-lastmod/landlords.sql)" > <private dir>/landlords.json
-- (--command, never --file: --remote --file returns only a summary row.)
SELECT id, slug, name FROM landlords;
