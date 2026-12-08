-- scripts/sql/flagged-owner-names.sql
-- READ-ONLY (privacy round 1): every owner name the site hides by the owner-occupant flag, for
-- the privacy scan. One SELECT; it changes nothing. It returns one column, `owner`: the
-- spellings building_owners holds for a flagged key or a spelling variant of one (single-letter
-- tokens dropped, as ownerPrivacy.ts looseOwnerKey does), plus the flagged keys parcel_privacy
-- holds for flagged parcels the site has no owner row for.
--
-- The output NAMES PEOPLE. Write it only to a private file outside the repo, for example:
--   npx wrangler d1 execute ratemyplace-db --remote --json --file scripts/sql/flagged-owner-names.sql > <private path>/flagged-names.json
-- and pass that file to scripts/privacy-scan.ts --names-file as it is. Never paste it anywhere.
--
-- The long expressions are ownerPrivacy.ts looseOwnerKeySql, written out; a test holds them to it.
WITH flagged_keys(owner_key) AS (
  SELECT owner_key FROM parcel_privacy WHERE owner_hidden = 1 AND owner_key IS NOT NULL
  UNION
  SELECT f.owner_key FROM building_owners f JOIN parcel_privacy p ON p.parcel_id = f.parcel_id WHERE p.owner_hidden = 1
),
flagged_loose(loose) AS (
  SELECT trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(' ' || owner_key || ' ', ' A ', ' '), ' A ', ' '), ' B ', ' '), ' B ', ' '), ' C ', ' '), ' C ', ' '), ' D ', ' '), ' D ', ' '), ' E ', ' '), ' E ', ' '), ' F ', ' '), ' F ', ' '), ' G ', ' '), ' G ', ' '), ' H ', ' '), ' H ', ' '), ' I ', ' '), ' I ', ' '), ' J ', ' '), ' J ', ' '), ' K ', ' '), ' K ', ' '), ' L ', ' '), ' L ', ' '), ' M ', ' '), ' M ', ' '), ' N ', ' '), ' N ', ' '), ' O ', ' '), ' O ', ' '), ' P ', ' '), ' P ', ' '), ' Q ', ' '), ' Q ', ' '), ' R ', ' '), ' R ', ' '), ' S ', ' '), ' S ', ' '), ' T ', ' '), ' T ', ' '), ' U ', ' '), ' U ', ' '), ' V ', ' '), ' V ', ' '), ' W ', ' '), ' W ', ' '), ' X ', ' '), ' X ', ' '), ' Y ', ' '), ' Y ', ' '), ' Z ', ' '), ' Z ', ' '), ' ') FROM flagged_keys
)
SELECT DISTINCT owner FROM (
  SELECT owner_key AS owner FROM flagged_keys
  UNION
  SELECT bo.owner FROM building_owners bo WHERE bo.owner_key IN (SELECT owner_key FROM flagged_keys)
  UNION
  SELECT bo.owner FROM building_owners bo
  WHERE trim(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(' ' || bo.owner_key || ' ', ' A ', ' '), ' A ', ' '), ' B ', ' '), ' B ', ' '), ' C ', ' '), ' C ', ' '), ' D ', ' '), ' D ', ' '), ' E ', ' '), ' E ', ' '), ' F ', ' '), ' F ', ' '), ' G ', ' '), ' G ', ' '), ' H ', ' '), ' H ', ' '), ' I ', ' '), ' I ', ' '), ' J ', ' '), ' J ', ' '), ' K ', ' '), ' K ', ' '), ' L ', ' '), ' L ', ' '), ' M ', ' '), ' M ', ' '), ' N ', ' '), ' N ', ' '), ' O ', ' '), ' O ', ' '), ' P ', ' '), ' P ', ' '), ' Q ', ' '), ' Q ', ' '), ' R ', ' '), ' R ', ' '), ' S ', ' '), ' S ', ' '), ' T ', ' '), ' T ', ' '), ' U ', ' '), ' U ', ' '), ' V ', ' '), ' V ', ' '), ' W ', ' '), ' W ', ' '), ' X ', ' '), ' X ', ' '), ' Y ', ' '), ' Y ', ' '), ' Z ', ' '), ' Z ', ' '), ' ') IN (SELECT loose FROM flagged_loose WHERE loose <> '')
)
WHERE owner IS NOT NULL AND trim(owner) <> ''
ORDER BY owner;
