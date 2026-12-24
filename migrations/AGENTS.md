# `migrations/` — D1 Schema Changes

Cloudflare D1 (SQLite). Migrations `0001` through `0038`, then `0040` to `0045` (`0039` belongs to another branch; see the `0040`, `0041` to `0044` and `0045` notes below).

---

## Read this before running anything against production

**Migrations `0025`–`0028` were applied to production outside wrangler's migration
tracking** — `0025`–`0027` through the Cloudflare dashboard console, and `0028` via
`wrangler d1 execute --remote --file` (deliberately, because `migrations apply --remote`
would have tried to re-run the dashboard-applied ones). Wrangler does not know any of them
ran.

`0027` is a non-idempotent `DROP COLUMN` batch — 15 columns. Re-running it fails, and
running `migrations apply --remote` blindly may attempt exactly that.

**`0029` and `0030` (public building records) are the same kind of hazard.** `0029` adds
`parcel_id` and `sam_id` to `buildings` with `ALTER TABLE ... ADD COLUMN`, which SQLite has
no `IF NOT EXISTS` form for, so re-running it fails with `duplicate column name` and takes
the rest of the file down with it. `0030` rebuilds `audit_logs` to widen its `action_type`
CHECK for `records_pulled` and `record_correction_resolved`, following the 0028 pattern:
create `audit_logs_v4`, copy every row, drop, rename.

Apply both with `wrangler d1 execute --remote --file`, one file at a time, never
`migrations apply --remote`. Back up `audit_logs` before running `0030`, and verify the row
count matches afterwards; the copy is the whole risk in a table rebuild.

**APPLIED TO PRODUCTION 2026-09-07** via `wrangler d1 execute --remote --file`, `0029` then
`0030`, in that order. `audit_logs` held 55 rows (ids 1 to 55) before and after; `parcel_id`
and `sam_id` present; the three records tables and all four `idx_audit_*` indexes exist; no
`audit_logs_v4` left behind. Like `0025` through `0028`, wrangler's migration tracking does
not know these ran. Do not re-run either file.

**`0031` (Boston coverage) is the same kind of hazard.** It adds five columns with
`ALTER TABLE ... ADD COLUMN` — `buildings.source`, `buildings.street_key`,
`buildings.st_num_lo`, `buildings.st_num_hi`, and `record_pulls.trigger_reason` — and
creates two tables, `records_queue` and `app_settings`. Apply it once with
`wrangler d1 execute --remote --file`, never `migrations apply --remote`, and before running
the seed script.

**APPLIED TO PRODUCTION 2026-09-09** via `wrangler d1 execute --remote --file`, in one run
(106 rows written). Verified afterwards: all four `buildings` columns,
`record_pulls.trigger_reason`, `records_queue`, `app_settings`, and the three indexes exist;
the 93 existing buildings read `source = 'user'`; the 22 pull rows are untouched. Wrangler's
migration tracking does not know it ran. Do not re-run the file.

Its statements are ordered idempotent-first as far as they can be, but not entirely:
`idx_buildings_street` indexes `buildings(city, street_key)`, so it has to come after the
`ALTER` that adds `street_key`. Recovering a partial apply is therefore two steps, in this
order: read the live schema, see which of the five columns exist, and **re-run by hand only
the `ALTER`s that did not land**; then **re-run the file's `CREATE INDEX IF NOT EXISTS`
statements**, which are idempotent and no-ops for an index that already exists. Do not
reorder the file to collapse that into one step — the index cannot be created before its
column. Note that `app_settings.updated_at` defaults on insert but does not self-update; a
writer that flips a value must set it.

**The seed that follows.** `npm run records:seed` populates the new `buildings` columns for
Boston from the FY2026 assessor plus SAM. Its modes are `-- --dry-run` (compute and print the
summary, write nothing), `-- --write` (also write the SQL), `-- --apply --local`, and
`-- --apply --remote` (needs `CLOUDFLARE_API_TOKEN`). `--refresh` re-downloads instead of
reusing the day-old cache in `.cache/`. Operational facts worth knowing before you run it:

- It writes SQL batch files of 999 statements each under `.cache/seed/`: a multiple of three,
  so every file holds whole buildings (row, pull, record), and under 1,000 because
  2,000-statement files hang the local D1 for five minutes and then fail with a
  `Body Timeout Error`, rolling the whole file back. Do not raise it.
- `-- --apply --remote --from 12` resumes applying at batch file 12 after a failure; the
  script names the file it is on as it goes. A resume applies the batch files **already on
  disk** and regenerates nothing — the downloads are only cached for a day, and a re-download
  that gains or loses one parcel shifts every later building across a file boundary. It fails
  loudly if `.cache/seed/` holds no files or fewer than the number asked for. A bare `--from`
  with no number is an error, not a silent "start from the beginning".
- `wrangler d1 execute --json` renders a SQL `NULL` as the JSON *string* `"null"`. The script
  folds that back to `null` when it reads existing rows; anything else that shells out to
  wrangler has to do the same.
- The whole apply is idempotent — seeded rows have deterministic ids (`seed-<parcel>`) and are
  upserted — so a remote apply that fails partway is safely re-run from the start.

**RUN AGAINST PRODUCTION 2026-09-09**, after `0031`: 38,208 seeded buildings, each with an
FY2026 assessor pull row and its record. Re-running is an upsert and is safe, but there is no
reason to — check `SELECT COUNT(*) FROM buildings WHERE source = 'seed'` before assuming
otherwise.

**`0032` (records queue indexes) is the exception: it is FULLY IDEMPOTENT.** Three
`CREATE INDEX IF NOT EXISTS` statements and nothing else — no `ALTER TABLE`, no table
rebuild — so it cannot half-apply and re-running it costs nothing. It is the only file since
`0024` with no re-run hazard, and it is safe either way: `wrangler d1 execute --remote --file`
or `migrations apply`. Do not add a non-idempotent statement to it. The three indexes are
`idx_records_queue_building` on `records_queue(building_id)` (the partial unique index from
`0031` only covers pending rows, so the planner's finished-`button` lookup had nothing to
use), `idx_saved_buildings_building` on `saved_buildings(building_id)` (`0023` indexes
`user_id`, and the UNIQUE leads with it), and `idx_record_pulls_retrieved` on
`record_pulls(retrieved_at, source_id, status)` for the circuit breaker's trailing-24-hour
`GROUP BY source_id` — the one scan that gets slower every month the fill runs.

**APPLIED TO PRODUCTION 2026-09-09** by hand, alongside `0031` and the seed. Wrangler's
migration tracking does not know it ran; unlike every other file above, re-running it is
harmless.

**`0033` (records queue reason/requested index) is idempotent too, and was APPLIED TO
PRODUCTION 2026-09-10** by hand, ahead of the Worker deploy. One
`CREATE INDEX IF NOT EXISTS` over `records_queue(reason, requested_at)`, which is the
daily-cap count behind the public records button:
`SELECT COUNT(*), MIN(requested_at) … WHERE reason = 'button' AND requested_at >= ?`. Neither
`0031` nor `0032` covers those two columns, and `button` rows are never purged, so that count
scanned a growing table on every unauthenticated press. Wrangler's migration tracking does
not know it ran; like `0032`, re-running it is harmless. The by-hand command, kept for
reference:

```bash
npx wrangler d1 execute ratemyplace-db --remote --file migrations/0033_records_queue_reason_requested.sql
```

And the check that confirmed it landed — it returned the index name on 2026-09-10:

```bash
npx wrangler d1 execute ratemyplace-db --remote --command \
  "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_records_queue_reason_requested'"
```

**`0034` (owner of record) is idempotent too, and was APPLIED TO PRODUCTION 2026-10-27**
by hand, before the site deploy, with the command below. One `CREATE TABLE IF NOT EXISTS building_owners` and one
`CREATE INDEX IF NOT EXISTS idx_building_owners_key`: no `ALTER TABLE`, nothing on
`buildings`, so it cannot half-apply, re-running it is harmless, and `buildings.updated_at`
(the sitemap's lastmod) does not move. Apply it by hand like `0033`:

```bash
npx wrangler d1 execute ratemyplace-db --remote --file migrations/0034_building_owners.sql
npx wrangler d1 execute ratemyplace-db --remote --command "SELECT name FROM sqlite_master WHERE name IN ('building_owners', 'idx_building_owners_key')"
```

The table starts empty. The site and the records Worker both read and write it defensively,
so either can deploy before the file runs: until it has, the owner of record stays plain
text, landlord search finds no owner names, and a pull writes no owner row and fails nothing.
Rows then come from two places: every records pull (`src/lib/records/owners.ts`, so the
Worker needs `npm run records:worker:deploy`), and a one-time
`npm run records:owners-backfill -- --remote` for buildings pulled before that, which only
reads and writes SQL files under `.cache/owners-backfill/` for a human to apply. The seed
(`records:seed`) writes assessor rows without owner rows: after a re-seed, run the owners
backfill again (it is an upsert and safe to repeat).

**`0035` (review move-in given) was APPLIED TO PRODUCTION 2026-10-27, by hand, before the code that writes it deployed.** It
is one `ALTER TABLE reviews ADD COLUMN move_in_given TEXT CHECK (...)`: nullable, no
default, so every existing review reads NULL and is shown as stored. `move_in_year` and
`move_in_season` stay NOT NULL; a skipped part still gets a placeholder there, and the new
column says which parts the reviewer gave. The review submit and edit routes write the
column and the dispute route selects it, so code deployed before the column exists fails
review submission. Code deployed before `0035` ignores the column, so applying it first is
safe. There is no `ADD COLUMN IF NOT EXISTS`; the file holds that one statement, so a
second run fails with `duplicate column name: move_in_given` and changes nothing. Check
first:

```bash
npx wrangler d1 execute ratemyplace-db --remote --command \
  "SELECT name, type, \"notnull\" FROM pragma_table_info('reviews') WHERE name = 'move_in_given'"
```

No rows means it has not run; then apply it once:

```bash
npx wrangler d1 execute ratemyplace-db --remote --file migrations/0035_review_move_in_given.sql
```

**`0036` (blank decided verification filenames) was APPLIED TO PRODUCTION 2026-11-17, by hand.** It is
one `UPDATE` that sets `verification_images.filename` to `''` on every approved or rejected
row that still has one. The decision route has blanked the filename since November 2026, but
rows decided before that still hold the tenant's original filename, which often names their
address or unit. Pending rows are left alone. It binds nothing and is idempotent: a second
run matches no rows. It blanked 15 approved rows. No row was pending, so no decision could
keep a filename between the apply and the deploy of the code that blanks new decisions. If
it ever has to run again, do it by hand, never through `migrations apply --remote`. First
see how many rows it will touch (read-only):

```bash
npx wrangler d1 execute ratemyplace-db --remote --command \
  "SELECT COUNT(*) FROM verification_images WHERE status <> 'pending' AND filename <> ''"
```

Then apply it, and run the count again. It should be 0:

```bash
npx wrangler d1 execute ratemyplace-db --remote --file migrations/0036_blank_decided_verification_filenames.sql
```

The same pass is a good time to look for proof-of-address files left in R2. List the
objects under `users/*/verifications/` in the `ratemyplace-verification` bucket (the
Cloudflare dashboard lists a bucket's objects) and compare them with
`SELECT r2_key FROM verification_images WHERE status = 'pending'`. Any object that is not
a pending row's key is a leftover. It was rejected before August 26, 2026, when a rejection
began deleting the file. Or its review was deleted before review deletes removed files, its
delete failed at the decision, or its upload never got a row. Remove those by hand.

**`0037` (notification events for proof-of-address decisions) was APPLIED TO PRODUCTION
2026-11-17, by hand, before this branch was pushed.** Previews share the production D1
binding, so a preview runs this code against production. It ran as 6 statements and copied
44 rows. Afterwards the table held 44 rows, ids 1 to 44, with both indexes and no
`notifications_v2` left; its CHECK lists `verification_approved` and
`verification_rejected`, and the next id was 45. Every row matched a backup taken just
before, and the production smoke test passed. It rebuilds
`notifications` to widen its `event_type` CHECK with `verification_approved` and
`verification_rejected`, the 0030 pattern: create `notifications_v2`, copy every row with
its id, drop, rename, recreate `idx_notifications_user` and `idx_notifications_unread`.
Every column, default and foreign key is 0021's, and `notificationsMigration0037.test.ts`
compares the table's shape before and after. There is no PRAGMA: nothing references
`notifications`, so the drop cascades nothing, and D1 ignores `PRAGMA foreign_keys = OFF`
in its transaction anyway. The next id is one above the highest kept id, so an id freed by
a deleted notification can be issued again; nothing refers to notification ids.

Order matters one way only. Code deployed before the file runs, on a preview or on
production, still makes every decision and still sends the rejection email, but each in-app
notice fails the old CHECK and is lost, leaving a `notification_write_failed` log line with
its `eventType`. Applying the file first is safe: the old code writes only the four review
events, which the new CHECK keeps.

A re-run is harmless only while this is the newest rebuild of the table. Once a later
migration rebuilds it, re-running this file would put this CHECK list back, so after
applying it, do not re-run it. If a run stops after the `INSERT` and before the `DROP`, the
original table is untouched and a re-run fails at the `INSERT` on a duplicate id. Drop the
copy table (`DROP TABLE notifications_v2`) and run the file again. If a run stops after the
`DROP` and before the `RENAME`, a re-run stops at the `INSERT` and changes nothing; finish by
hand with the file's `ALTER TABLE ... RENAME` and its two `CREATE INDEX` statements. Never
`migrations apply --remote`.

The runbook below is the one used on 2026-11-17, kept as the record. Its read-only checks
still work: the table's SQL now mentions `verification_approved`, and the row count and id
range can be compared with the figures above. The orphan count was 0 before the apply. It
had to be, because the copy keeps both foreign keys and an orphan row would have failed it:

```bash
npx wrangler d1 execute ratemyplace-db --remote --command   "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'notifications'"
npx wrangler d1 execute ratemyplace-db --remote --command   "SELECT COUNT(*) AS n, MIN(id) AS min_id, MAX(id) AS max_id FROM notifications"
npx wrangler d1 execute ratemyplace-db --remote --command   "SELECT COUNT(*) AS orphans FROM notifications n WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = n.user_id) OR (n.review_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.id = n.review_id))"
```

The table was backed up outside the repo first (its messages name buildings and its rows name
accounts; the backup is deleted once the branch that uses it has merged), then applied:

```bash
npx wrangler d1 export ratemyplace-db --remote --table notifications --output ../notifications-before-0037.sql
npx wrangler d1 execute ratemyplace-db --remote --file migrations/0037_notifications_verification_events.sql
```

Then check: the same count and id range as before, both indexes, and no copy table left:

```bash
npx wrangler d1 execute ratemyplace-db --remote --command   "SELECT COUNT(*) AS n, MIN(id) AS min_id, MAX(id) AS max_id FROM notifications"
npx wrangler d1 execute ratemyplace-db --remote --command   "SELECT name FROM sqlite_master WHERE name IN ('idx_notifications_user', 'idx_notifications_unread', 'notifications_v2')"
```

The second should list the two indexes and not `notifications_v2`.

**`0038` (audit entry for viewing a proof-of-address document) was APPLIED TO PRODUCTION
2026-11-17, by hand, before this branch was pushed.** Previews share the production D1
binding, so a preview runs this code against production. It ran as 8 statements and copied
70 rows. Afterwards the table held 70 rows, ids 1 to 70, with all four `idx_audit_*`
indexes and no `audit_logs_v5` left, and its CHECK lists `verification_viewed`. Every row
matched a backup taken just before, and the production smoke test passed. It
rebuilds `audit_logs` exactly as `0030` did (`audit_logs_v5`, copy every row with its id,
drop, rename, the four `idx_audit_*` indexes) with one more allowed action,
`verification_viewed`. Every other allowed action and every allowed entity type is
unchanged; `verification` was already an entity type. `auditMigration0038.test.ts` compares
the rows, columns, defaults, indexes and both CHECK lists before and after. No PRAGMA:
`audit_logs` has no foreign keys and nothing references it.

Order matters more here than for `0037`. `GET /api/admin/verification/[id]` writes the
entry before it serves a document and **fails closed**: if the write fails, the admin gets a
503 and no document. Code deployed before this file runs, on a preview or on production,
therefore cannot open any proof-of-address document (the queue shows "This document could
not be shown" and every attempt logs `audit_log_write_failed` with `actionType`
`verification_viewed`) until the file is applied. Applying it first is safe: the old code
writes only actions the new CHECK keeps.

A re-run is harmless only while this is the newest rebuild of the table. Once a later
migration rebuilds it, re-running this file would put this CHECK list back, so after
applying it, do not re-run it. If a run stops after the `INSERT` and before the `DROP`, the
original table is untouched and a re-run fails at the `INSERT` on a duplicate id. Drop the
copy table (`DROP TABLE audit_logs_v5`) and run the file again. A run that stops after the
`DROP` and before the `RENAME` is finished by hand with the file's `RENAME` and its four
`CREATE INDEX` statements. Never `migrations apply --remote`.

The runbook below is the one used on 2026-11-17, kept as the record. Its read-only checks
still work: the first command now returns 1, because the table's SQL mentions
`verification_viewed`, and the row count and id range can be compared with the figures above:

```bash
npx wrangler d1 execute ratemyplace-db --remote --command   "SELECT instr(sql, 'verification_viewed') > 0 AS already FROM sqlite_master WHERE type = 'table' AND name = 'audit_logs'"
npx wrangler d1 execute ratemyplace-db --remote --command   "SELECT COUNT(*) AS n, MIN(id) AS min_id, MAX(id) AS max_id FROM audit_logs"
```

The table was backed up outside the repo first (it holds admin IPs; the backup is deleted once
the branch that uses it has merged), then applied:

```bash
npx wrangler d1 export ratemyplace-db --remote --table audit_logs --output ../audit_logs-before-0038.sql
npx wrangler d1 execute ratemyplace-db --remote --file migrations/0038_audit_verification_viewed.sql
```

Then check the same count and id range, all four indexes, and no copy table:

```bash
npx wrangler d1 execute ratemyplace-db --remote --command   "SELECT COUNT(*) AS n, MIN(id) AS min_id, MAX(id) AS max_id FROM audit_logs"
npx wrangler d1 execute ratemyplace-db --remote --command   "SELECT name FROM sqlite_master WHERE name LIKE 'idx_audit_%' OR name = 'audit_logs_v5' ORDER BY name"
```

The second should list `idx_audit_action`, `idx_audit_admin`, `idx_audit_created` and
`idx_audit_entity`, and not `audit_logs_v5`. `0037` and `0038` are independent and can be
applied in either order.

**`0040` (parcel privacy) was applied to production by hand on 2026-12-08, and the table was
loaded the same day.** `0037` and `0038` came from `feat/tenant-protections` (applied to
production 2026-11-17) and `0039` is reserved, so the next number used was `0040`. It is one
`CREATE TABLE IF NOT EXISTS parcel_privacy` and five `CREATE INDEX IF NOT EXISTS` (two of them
expression indexes on `building_owners`): additive and idempotent, so it went in before the
code that uses it. It holds the
data dashboard's owner-occupant flag and small-building flag per parcel, and, on flagged parcels
only, the site's owner key of the flagged owner (a CHECK keeps it NULL everywhere else). The
export CSV and the generated SQL therefore name flagged owners: keep both private. A parcel
with no row, or a failed read, counts as unknown: a person's owner of record name is hidden and
the building is displayed as small. Reload it in three steps, none of which
touch production on their own: run `dashboard/pipeline/export_parcel_privacy.py` (writes a
private CSV outside the repo), then `npx tsx scripts/parcel-privacy-sql.ts --in <csv> --out <sql>`
(writes the SQL, never runs it), then apply the migration and the SQL by hand with
`wrangler d1 execute ratemyplace-db --remote --file`. The load ends with a `DELETE` of rows from
older snapshots, so re-running it with a newer export replaces the table.

**`0041` to `0044` (moderator tools, privacy round 1) were applied to production by hand on
2026-12-08**, one file at a time with `wrangler d1 execute ratemyplace-db --remote --file`,
before the code that uses them was pushed (previews share the production D1 binding). The day's
order was `0040`, `0043`, `0044`, `0045`, `0041`, `0042`. Do not re-run `0041` or `0042` (table
rebuilds) or `0044` (ADD COLUMN).

- `0041` rebuilds `audit_logs` (create `audit_logs_v6`, copy every row with its id, drop, rename,
  recreate the four indexes). Its CHECK list is `0038`'s (from `feat/tenant-protections`,
  `verification_viewed` included) plus `review_redacted`, `review_redaction_undone`,
  `review_sent_back` and `review_landlord_updated`. Production ran it on `0038`'s table.
- `0042` rebuilds `notifications` the same way (`notifications_v3`, two indexes). Its CHECK list
  is `0037`'s plus `review_sent_back`. Production ran it on `0037`'s table.
- `0043` adds `review_redactions` and `review_revisions`: `CREATE ... IF NOT EXISTS` only,
  idempotent.
- `0044` adds four nullable columns to `reviews` (`sent_back_at`, `sent_back_reason` with a
  CHECK of the five reasons, `sent_back_by`, `sent_back_note`). ALTER TABLE ADD COLUMN, so NOT
  re-runnable: check `PRAGMA table_info(reviews)` first.

A later rebuild of either table starts from `0041`'s or `0042`'s list.

**`0045` (sitemap lastmod overrides, privacy round 1 piece 7) was applied to production by hand
on 2026-12-08, and its rows on 2026-12-23 with the deploy.** One
`CREATE TABLE IF NOT EXISTS sitemap_lastmod_overrides`: additive and idempotent, and
`src/lib/sitemap.ts` falls back to its old dates while the table is missing or empty. Its rows come from `scripts/sitemap-lastmod-sql.ts`, which
reads private `--json` exports of read-only SELECTs (`scripts/sql/sitemap-lastmod/`) and writes
an `INSERT OR REPLACE` file outside the repo; it never runs anything. Apply that file by hand
after `0045`. Never bump `buildings.updated_at` for this: it means "an admin edited this".
`src/lib/__tests__/moderationMigrations.test.ts` holds `0037`'s and `0038`'s lists as fixtures
and fails if a rebuilt list stops being a superset of them.

**`app_settings` keys in use.** The table is a key/value store for operator switches; the
records pipeline owns four, defined once in `SETTING_KEYS` in `src/lib/records/settings.ts`:

| Key | Value |
|-----|-------|
| `records_fill_paused` | `'1'` or `'0'`. The city-wide fill brake; the fill was first turned on 2026-09-12. Set by the circuit breaker or by hand from `/admin/records`. A `fixture`-caused breaker pause clears itself at the next 06:00 UTC plan whose fixture passes with no source over the error-rate threshold; any other pause waits for a human to resume it |
| `records_breaker_pause_cause` | `fixture` or `errors`, present only while the breaker owns the pause. Written in the same batch as the pause, deleted by any other write of the flag |
| `records_breaker_last_alert` | Unix seconds of the last breaker email, so a paused fill does not alert again |
| `records_fixture_last` | JSON: what the daily records fixture saw. Rendered by the admin queue panel |

The site owns six more, defined once in `SITE_SETTING_KEYS` in `src/lib/siteSettings.ts` and
created by the code on first use (no migration). None starts with `records_`:

| Key | Value |
|-----|-------|
| `email_last_failure_owner` | JSON `EmailFailureRecord`: the last owner-notice or contact-notification problem |
| `email_last_failure_records` | JSON `EmailFailureRecord`: the last records-scheduler alert problem |
| `email_last_failure_public` | JSON `EmailFailureRecord`: the last problem sending to a member of the public |
| `email_failure_count` | Integer as text: attempted sends that failed |
| `owner_notice_capped_count` | Integer as text: owner notices held back by the cap |
| `owner_notice_last_sent` | JSON `{ at, kind }`: the last owner notice Resend accepted |

An `EmailFailureRecord` is `{ at, kind, reason, code, httpStatus, recipientHash, source }` —
never an address or Resend's message text.

`updated_at` defaults on insert and does not self-update, so every writer sets it explicitly
(`writeSetting` does).

Before touching production schema: check the live schema directly, confirm what has
actually been applied, and apply deliberately. Do not assume wrangler's state is accurate.

```bash
# Local — safe, this is the normal loop
npx wrangler d1 migrations apply ratemyplace-db --local

# Remote — verify current schema first, and know what you are running
npx wrangler d1 migrations apply ratemyplace-db --remote
```

Remote D1 CLI access requires `CLOUDFLARE_API_TOKEN` in the environment. Without it you
get a 7403 error.

A local database migrated on `main` through `0045` before `feat/tenant-protections` merged has
never recorded `0037` or `0038`, so migrating it forward runs them after `0041` and `0042` and
puts their older CHECK lists back. Rebuild such a database with `npm run db:fresh` (or
`npm run db:setup`) instead.

## Writing a migration

Format: `XXXX_description.sql`, zero-padded, incrementing. Check the directory for the
highest number.

Two filenames are misleading: `0021_reserved.sql` actually creates the `notifications`
table despite its name, and `0022_reserved.sql` is a genuine no-op (`SELECT 1;`). Do not
assume either is empty: read before touching. `0037` and then `0042` rebuild `notifications`,
so its current CHECK list is in `0042`, not `0021`. The current `audit_logs` list is in `0041`.

### Rules

- **Timestamps are `unixepoch()`**, never `datetime('now')`:
  ```sql
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
  ```
- Use `CREATE TABLE IF NOT EXISTS` for new tables.
- Add `CHECK` constraints for enumerated values — the schema already does this for
  `status`, `unit_type`, and seasons. Keep it up.
- Foreign keys use `REFERENCES ... ON DELETE CASCADE` where a child row has no meaning
  without its parent.
- A migration is append-only once applied to production. Fix mistakes with a new
  migration, never by editing an applied file.

### Dropping a column safely

The 0025–0027 sequence is the pattern to copy:

1. Stop reading the column in code, ship it, verify in production.
2. Backfill the canonical column if you are consolidating two into one.
3. Only then drop, in a separate migration.

Dropping a column that deployed code still reads takes the site down.

## Schema overview

| Table | Holds |
|-------|-------|
| `users`, `sessions` | Lucia auth, `is_admin`, nullable password (OAuth accounts) |
| `buildings` | Address, geo, `place_id`, slug, landlord and manager links |
| `landlords`, `property_managers` | Separate entities — a building can have both |
| `reviews` | 27 rating columns + tenancy, unit type, rent, free text, status |
| `verification_images`, `verification_tokens` | Proof-of-address pipeline, email tokens |
| `disputes` | Landlord dispute submissions and resolutions |
| `audit_logs` | Destructive admin actions, old value → new value, every admin view of a proof-of-address document (`verification_viewed`, 0038), and the moderator tools' actions (0041) |
| `notifications` | In-app tenant notifications. `event_type` is CHECKed: the four review and dispute events, plus `verification_approved` and `verification_rejected` (0037) and `review_sent_back` (0042) |
| `review_redactions` | Moderator redactions of a review: the hidden text kept privately, its position and hash, who, when, a note, and the undo. Applied at render time; the review row is never changed (0043) |
| `review_revisions` | The previous version of a review, as JSON, saved before each author edit (0043) |
| `saved_buildings` | Bookmarks |
| `record_pulls`, `building_records` | Public building records from city open data. `record_pulls` is insert-only provenance, one row per source run; `building_records` holds the typed JSON payloads, unique on `(building_id, kind, source_key)` |
| `record_corrections` | Public "report a record error" claims and their resolutions. Stores the claim and an optional email, nothing else about the filer |
| `building_owners` | The assessor's owner of record, one row per building (newest fiscal year), with its normalized key and entity/residential flags; read by the owner of record list and landlord search (0034) |
| `parcel_privacy` | The data dashboard's per-parcel `owner_hidden` and `small_building` flags, loaded from its export; decides whether an owner of record name shows and how reviews on small buildings display (0040) |
| `records_queue` | Pending record pulls, one pending row per building, with reason and priority; drained by the records-scheduler Worker (sub-project C) |
| `app_settings` | Operator switches, e.g. `records_fill_paused` |
| `rate_limits` | Fail-closed rate limiting, keyed and windowed |
| `contact_messages`, `bug_reports` | Inbound forms with admin queues |
| `password_reset_tokens` | Reset flow |

The `building_scores`, `landlord_scores`, and `property_manager_scores` cache tables were
dropped in `0025` — do not reintroduce a table-level score cache without a deliberate
decision, the previous one drifted from live data.

`reviews.overall_score` is a different thing and **still exists**: a stored per-review
value that aggregate queries read. See [`src/lib/AGENTS.md`](../src/lib/AGENTS.md) for why
that makes a weight change diverge rather than propagate.

## Adding a survey column

A new rating item is a five-step change spanning this directory and `src/lib/`. See
[`src/lib/AGENTS.md`](../src/lib/AGENTS.md) — the migration is only step one, and a column
added without the other four steps is dead weight.

## Known cosmetic debt

`had_pests` and `had_pest_issues` both exist for the same concept. It works via fallback
logic and is harmless. Consolidating is fine; leaving it is also fine.

## Local development

```bash
npm run db:fresh    # drop and recreate local D1
npm run db:seed     # realistic seed data
npm run db:setup    # both
```

E2E tests (`npm run e2e`) run `db:setup` first. Seed scripts live in `scripts/` — when you
add a column that reviews depend on, update the seed script too or E2E breaks.
