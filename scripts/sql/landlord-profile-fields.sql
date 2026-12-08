-- scripts/sql/landlord-profile-fields.sql
-- READ-ONLY audit (privacy round 1, piece 2): which landlord and property manager profiles still
-- hold a profile field the public pages no longer render. Returns the slug and the NAMES of the
-- non-empty fields only, never their contents. A blank or whitespace-only value counts as empty.
-- Not run by anything in the repo. To run it by hand:
--   npx wrangler d1 execute ratemyplace-db --remote --command "$(sed '/^--/d' scripts/sql/landlord-profile-fields.sql)"
-- (--command, not --file: --remote --file goes through D1's import API and returns only a
-- summary row, never these rows.)
-- One SELECT; it changes nothing.
SELECT 'landlord' AS kind, slug,
       rtrim(
         CASE WHEN trim(coalesce(description, '')) <> '' THEN 'description,' ELSE '' END ||
         CASE WHEN trim(coalesce(website, '')) <> '' THEN 'website,' ELSE '' END ||
         CASE WHEN trim(coalesce(phone, '')) <> '' THEN 'phone,' ELSE '' END ||
         CASE WHEN trim(coalesce(email, '')) <> '' THEN 'email,' ELSE '' END,
         ','
       ) AS filled
FROM landlords
WHERE trim(coalesce(description, '')) <> '' OR trim(coalesce(website, '')) <> ''
   OR trim(coalesce(phone, '')) <> '' OR trim(coalesce(email, '')) <> ''
UNION ALL
SELECT 'property_manager' AS kind, slug,
       rtrim(
         CASE WHEN trim(coalesce(company_name, '')) <> '' THEN 'company_name,' ELSE '' END ||
         CASE WHEN trim(coalesce(description, '')) <> '' THEN 'description,' ELSE '' END ||
         CASE WHEN trim(coalesce(website, '')) <> '' THEN 'website,' ELSE '' END ||
         CASE WHEN trim(coalesce(phone, '')) <> '' THEN 'phone,' ELSE '' END ||
         CASE WHEN trim(coalesce(email, '')) <> '' THEN 'email,' ELSE '' END,
         ','
       ) AS filled
FROM property_managers
WHERE trim(coalesce(company_name, '')) <> '' OR trim(coalesce(description, '')) <> ''
   OR trim(coalesce(website, '')) <> '' OR trim(coalesce(phone, '')) <> '' OR trim(coalesce(email, '')) <> ''
ORDER BY kind, slug;
