# RateMyPlace Boston — Agent Guide

This is the canonical instruction file for AI coding agents working in this repo
(Codex, Claude Code, and anything else that reads `AGENTS.md`). `CLAUDE.md` points here.

Directory-specific rules live in nested `AGENTS.md` files and override this one where they overlap:

| Path | Covers |
|------|--------|
| [`src/lib/AGENTS.md`](src/lib/AGENTS.md) | Scoring, survey items, validation — the load-bearing logic |
| [`src/components/AGENTS.md`](src/components/AGENTS.md) | Astro vs React, brand tokens, islands |
| [`migrations/AGENTS.md`](migrations/AGENTS.md) | Schema changes and the production migration trap |
| [`ops/AGENTS.md`](ops/AGENTS.md) | Non-code work: growth, funding, partnerships, content |

> **Never put an `AGENTS.md` (or any `.md`) inside `src/pages/`.** Astro's file-based
> routing turns Markdown in `src/pages/` into a public page — a guide at
> `src/pages/api/AGENTS.md` ships as `ratemyplace.org/api/AGENTS`, publishing internal
> security notes. API route guidance lives in the "API routes" section below instead.

---

## What this project is

RateMyPlace is **a public record of rental housing, from the people who know it best** —
a tenant housing review platform grounded in public health research. Renters rate their
unit, building, and landlord on a 32-item survey (27 scored + 5 ancillary) adapted from
three validated instruments: OHQS, PHQS, and WHO LARES.

It is not Yelp for apartments. It is closer to a public health department with a comment
section. Housing is a social determinant of health, and rental markets have severe
information asymmetry — landlords pull credit reports and tenant blacklists, tenants get
a walkthrough. The product exists to close that gap.

Live at **ratemyplace.org**. Single maintainer. ~51 reviews in production across Boston
and New Haven.

## Non-negotiables

These are product commitments, not preferences. Do not trade them away for convenience,
and flag it explicitly if a requested change would erode one.

1. **Tenant anonymity is a safety feature.** Retaliation is the risk being designed
   against. Exact timestamps and tenure are collected but **never displayed** — public
   surfaces show fuzzy buckets only (`src/lib/privacy.ts`). Exact rent and square footage
   are stored too, and public surfaces show them only as bands (`rentRangeLabel`,
   `squareFootageRangeLabel` and `rentRangeAcross` in `src/lib/reviewDisplay.ts`). No
   per-user analytics.
   *Accurate scope:* reviewer IPs are never stored. `rate_limits` keys are a keyed hash of
   the client IP, user id or building id, never the raw IP or id (see Rate limiting
   below). Admin IPs **are** kept: `audit_logs.admin_ip` records the acting admin's IP.
   Don't widen that, and don't state "no IPs are stored" in public copy.
2. **Scoring changes are retroactive and require sign-off.** Touching `ITEM_WEIGHTS`,
   `RECENCY_BANDS`, or the aggregation formula silently rewrites every score in the
   database. Never adjust them as a side effect of another change.
3. **The methodology is public and must stay true.** `/methodology` publishes every item,
   weight, and citation. Code and page must not drift apart.
4. **Landlords get due process, not veto power.** Reviews are moderated and disputable.
   A negative review is never removed because someone disagrees with it.
5. **Admin actions are audited.** Every destructive admin action writes an audit log entry.
   So does every admin view of a proof-of-address document (`verification_viewed`), and that
   one fails closed: no entry, no document.

## Stack

| Layer | Choice |
|-------|--------|
| Framework | Astro 5 SSR (`output: 'server'`) + React 18 islands |
| Hosting | Cloudflare Pages — auto-deploys from `main` |
| Database | Cloudflare D1 (SQLite), binding `DB` |
| File storage | Cloudflare R2, binding `VERIFICATION_BUCKET` |
| Auth | Lucia v3 + D1 adapter; password (Oslo crypto) and Google OAuth |
| Styling | Tailwind CSS 4 via Vite plugin |
| Email | Resend |
| Bot defense | Cloudflare Turnstile |
| Types | TypeScript strict mode |
| Tests | Vitest (unit) + Playwright (E2E) |

Runtime env vars are reached through `getEnv(context)` in `src/lib/runtime.ts` — **never**
`(context.locals as any).runtime`. v1.5.0 removed 89 such casts; do not reintroduce them.

## Commands

```bash
npm run dev        # Astro dev server
npm run check      # Astro/TypeScript diagnostics
npm test           # Vitest unit suite
npm test -- scoring   # filter by name
npm run build      # production build
npm run e2e        # fresh local D1 + seed + build + Playwright
npm run db:setup   # db:fresh then db:seed (local D1 only)
npm run ops:metrics   # regenerate ops/METRICS.md from production (read-only)
npm run records:check   # live records fixture check (hits data.boston.gov), run by hand
npm run records:seed -- --dry-run   # Boston bulk seed; --write / --apply --local / --apply --remote
npm run records:suffix-backfill -- --remote   # after a SUFFIX_SPELLINGS change: generates re-key/respell/refresh SQL, applies nothing
npm run records:owners-backfill -- --remote   # one-time fill of building_owners from stored assessor rows: writes SQL, applies nothing
npm run records:worker        # run the records-scheduler Worker locally (stop `npm run dev` first)
npm run records:worker:deploy # deploy the records-scheduler Worker — separate from the site deploy
```

`npm run smoke` has no default target. Supply an explicit `--environment` and
`--base-url`; preview and production also require a 40-character
`--expected-release` SHA. See [`docs/runbooks/release-smoke.md`](docs/runbooks/release-smoke.md).

Run `npm run check`, `npm test`, and `npm run build` before declaring work complete.

## Conventions

- **Business logic lives in `src/lib/`, never in components.** Components render.
- **Every API route handles auth explicitly.** No implicit protection anywhere.
- **Parameterized queries always.** Never string-interpolate user input into SQL.
- **Timestamps are `unixepoch()`**, never `datetime('now')`. Column type
  `INTEGER DEFAULT (unixepoch())`.
- **No new `any` types.** Define interfaces in `src/lib/types.ts`. This is a direction, not
  a finished state — `audit.ts`, `rateLimit.ts`, and several pages still use `any`. Don't
  add more; clean up what you touch.
- **Score colors come from `src/lib/scoring-colors.ts`.** Never hardcode a band color.
- React islands use `client:load`; everything else stays server-rendered.

### Git

Commit prefixes: `feat:` `fix:` `docs:` `chore:` `refactor:`.
`main` is production and auto-deploys — work on feature branches.

## API routes (`src/pages/api/`)

Nothing is protected implicitly — every route handles its own auth,
validation, and rate limiting. A missing check is a live vulnerability, not a style issue.

### Checklist for every new endpoint

- [ ] Auth check if it needs one (`context.locals.user`)
- [ ] Admin check if admin-only (`context.locals.user?.isAdmin`)
- [ ] Verified email if it writes review content or creates a building (`emailVerificationRequired()` right after the 401)
- [ ] Content-type guard if it accepts JSON
- [ ] Rate limiting if it is public
- [ ] Turnstile if it is an unauthenticated public POST
- [ ] Input validation before any processing
- [ ] Parameterized queries — never string interpolation
- [ ] Audit log if it is a destructive admin action

**Narrow exception:** the input-free, read-only `GET`/`HEAD /api/health` endpoint has no
D1-backed application limiter, so cookie-free release monitoring stays independent of D1.
This exception applies to no other public endpoint and does not authorize a custom edge
rate rule; any such edge configuration needs separate approval.

**Documented exception to "parameterized queries always":** Boston's CKAN SQL endpoint
(`datastore_search_sql`) has no parameter binding, so `src/lib/records/` is the one place
in this repo that builds SQL by interpolation. It is scoped to that directory and to
queries sent to `data.boston.gov`, never to D1 at request time. The one D1 use is offline:
the seed and backfills in `src/lib/records/seed/` quote values with the same `sqlLiteral`
(through `lit()`) to write SQL files that a person reviews and applies by hand. The
invariant that keeps it safe: every
interpolated value passes through `sqlLiteral` or `addressLikeClauses` or a digits-only
guard, and every identifier (resource id, column name) is a code constant, never user
input. After touching an adapter, run `npm run records:check` against the records fixture.
This exception does not extend to any other module or any other data source.

### Getting the database

```typescript
import { getDB } from '../../lib/db';

const db = getDB(context);
```

`getDB` takes the `APIContext` itself. It does **not** take `context.locals.runtime`, and
it needs no cast. Older docs showed `getDB((context.locals as any).runtime)` — that is
wrong, does not compile, and reintroduces the `as any` pattern v1.5.0 removed from 89 sites.

### Auth

```typescript
if (!context.locals.user) {
  return new Response(JSON.stringify({ error: 'Authentication required' }), {
    status: 401, headers: { 'Content-Type': 'application/json' }
  });
}

if (!context.locals.user?.isAdmin) {
  return new Response(JSON.stringify({ error: 'Admin access required' }), {
    status: 403, headers: { 'Content-Type': 'application/json' }
  });
}
```

Ownership is a separate check from authentication. A signed-in user editing a review must
be verified as the *author* of that review, not merely logged in.

### Responses

Success `{ data }` / client error `{ error, details }` / server error `{ error }`, all with
`Content-Type: application/json`. Never return a stack trace, file path, SQL fragment, or
internal field name — log detail server-side with `logError` from `lib/logger.ts`.
`details` is an array of `{ field, message }` for validation errors, and an object with a
`reason` (the reason envelope) for 401/403/409/429 outcomes a client acts on, for example
`{ error, details: { reason: 'email_verification_required' } }` (403), `already_reviewed`
(409, with an `editPath`), and `daily_limit` and `submission_pause` (429).

Select columns explicitly on anything public-facing. `admin_notes` leaked through a search
endpoint once because the query used `SELECT *`.

### Rate limiting

```typescript
import { checkRateLimit, getClientIP, buildRateLimitHeaders, rateLimitSecret } from '../../lib/rateLimit';

const clientIP = getClientIP(context);
const rateLimit = await checkRateLimit(db, clientIP, 'dispute', 3, 3600, rateLimitSecret(getEnv(context))); // 3 per hour

if (!rateLimit.allowed) {
  const status = rateLimit.error ? 503 : 429;   // fail closed: limiter error → 503, not open
  return new Response(JSON.stringify({ error: 'Too many requests. Please try again later.' }), {
    status,
    headers: { 'Content-Type': 'application/json', ...buildRateLimitHeaders(rateLimit, 3) }
  });
}
```

Rate limiting is **fail-closed**. If the limiter itself errors, the request is refused, not
allowed through. Preserve that.

The identifier is never stored or logged raw. `checkRateLimit` writes `rate_key` as
`<endpoint>:<digest>`. The digest is an HMAC-SHA256 of the endpoint and the identifier, cut
to 32 hex characters and keyed by `RATE_LIMIT_KEY`, or by `TURNSTILE_SECRET_KEY` when that
is unset. With neither (unit tests, local dev) it is a plain SHA-256. `RATE_LIMIT_KEY` is an
optional Pages secret, typed in `src/env.d.ts`. Setting or changing it resets every counter
once, which is harmless. The sixth argument is required so a new caller cannot leave it
out, and `rateLimitKeys.test.ts` fails on a call that does not pass `rateLimitSecret`. Never
put the client IP in a log line.

### CSRF — read before adding any endpoint

No CSRF token implementation, deliberately. Protection is three layers (audited 2026-04-28,
`.planning/audits/csrf-2026-04.md`):

1. **SameSite=Lax** on the session cookie (`src/middleware.ts`) and the OAuth state cookie
   — cross-site POSTs carry no session, so authenticated endpoints are inherently covered.
2. **Cloudflare Turnstile** on every unauthenticated public POST form.
3. **Astro `security.checkOrigin`** (default `true` for SSR) — rejects cross-origin POSTs
   with form content types.

**The caveat that matters:** `checkOrigin` does **not** cover `application/json` POSTs. An
unauthenticated endpoint accepting JSON gets nothing from layers 1 or 3, so it must wire
all three of: a content-type guard, a rate limit, and Turnstile.

`src/pages/api/disputes.ts` is the reference implementation. Read it before writing a new
public endpoint. Its order matters:

```
content-type guard → rate limit → request.json() → Turnstile → validation → logic
```

The content-type guard must come **before** `request.json()`, which throws a raw
`SyntaxError` on non-JSON input.

Re-audit triggers: Astro major upgrade, replacing Lucia, a new OAuth provider, or a new
non-form content-type endpoint.

### Turnstile and email

`verifyTurnstile(token, getEnv(context).TURNSTILE_SECRET_KEY, clientIP)` — required on
signup, signin, forgot-password, contact, disputes, bug reports, reviews, record
corrections, and the public records request (`/api/records/request`). It cannot be tested on
preview or locally; verify on production.

Email templates live in `lib/email.ts`, never in route handlers, and every interpolated
user value goes through that module's local `escapeHtml`. Every send goes
`trackSend(context, kind, to, sendX(…))` (`lib/trackSend.ts`), which wraps
`fireAndForget` — never a bare `await`, and never a bare `fireAndForget(context, sendX(…))`.
A failed or unconfigured send is recorded in `app_settings` as
`email_last_failure_{owner,records,public}` plus counters, and shows on `/admin` under
"Email delivery"; `emailTrackingContract.test.ts` fails on an untracked send. An intake that
needs the owner's action calls `queueOwnerNotice(context, { kind, buildingId })`
(`lib/ownerNotify.ts`) after its write commits. The owner inbox is `OWNER_NOTIFY_EMAIL` in
`lib/email.ts`; there is no env var for it. An email to a review's author about the
review's status checks `wantsReviewStatusEmail` (`lib/notifications.ts`) first, which reads
the profile's opt-out (`users.notification_opt_in`). The in-app notification is written
either way. Three emails follow that rule: the review-not-published notice, the
tenancy-document-not-accepted notice (`verification_rejected`, from
`POST /api/admin/verification/[id]`) and the sent-back notice (`review_sent_back`, from
`POST /api/admin/reviews/[id]/send-back`, which sends nothing until its owner-written subject
and body exist). Approving a review or a document sends no email.
In-app notification types are `NotificationEventType` in `lib/notifications.ts`: the four
review and dispute events, `verification_approved` and `verification_rejected` for a
proof-of-address decision, and `review_sent_back`. Each must also be in the
`notifications.event_type` CHECK (last rebuilt by `0042`, which kept `0037`'s values). A type the CHECK lacks loses the notice, with only a
`notification_write_failed` log line, so a new type ships with its table-rebuild migration.

## Traps

Things that have already cost time. Read before debugging.

- **The CI audit gate has an allowlist.** `scripts/audit-critical.mjs` fails on any critical
  npm advisory not listed in `audit-allowlist.json`; each entry carries the reason it does
  not apply to this deployment and an expiry date, after which CI fails again. Added
  2026-09-09 for the Astro AVIF advisory (GHSA-26w7-cxv4-gfx2), which needs Astro 7 to
  fix; extended 2026-10-27 to 2027-06-30. Never add an entry without a reason and a date.
  The Astro upgrade is not a version bump: Astro 6+ needs `@astrojs/cloudflare` 13+, which
  dropped Cloudflare Pages, so it means moving the site to a Worker with static assets.
- **There is a second deployable.** `workers/records-scheduler/` is a Cron Worker that runs
  the records queue; Pages has no cron triggers. Pushing `main` deploys the site and nothing
  else, so a change to `src/lib/records/scheduler.ts` or `queue.ts` is live in the admin
  routes but not in the cron until someone runs `npm run records:worker:deploy`. Its secrets
  (`RESEND_API_KEY`, `RECORDS_ALERT_EMAIL`) are Worker secrets, separate from the site's.
  An unset or blank `RECORDS_ALERT_EMAIL` falls back to `OWNER_NOTIFY_EMAIL` and logs
  `records_alert_recipient_default`; a failed alert shows on `/admin` under "Records-fill
  alerts". The alert code is `src/lib/records/schedulerAlert.ts`, so a change there or in
  `email.ts` / `emailHealth.ts` also needs a Worker deploy.
  After a deploy, zero cron invocations for more than fifteen minutes has so far meant a
  Cloudflare Cron Triggers incident rather than a broken Worker — check the status page
  first. See [`docs/runbooks/records-scheduler.md`](docs/runbooks/records-scheduler.md).
- **`app_settings.records_fill_paused` is the brake on the city-wide fill.** `'1'` stops the
  fill; button, follower and refresh pulls keep running. The circuit breaker sets it and
  records why in `records_breaker_pause_cause` (`fixture` or `errors`). A `fixture`
  pause clears itself: the next 06:00 plan whose fixture passes with no source over the
  error threshold flips the flag back and emails "fill resumed". An `errors` pause, a
  hand pause from `/admin/records`, and any pause made before October 2026 (no cause
  recorded) stay until a human resumes them. The fill sat paused for eighteen days in
  September 2026 on one transient fixture failure, which is why. Deploy the Worker with
  the flag set, and never assume a quiet queue means the Worker is broken until you have
  checked it. Resuming by hand means clearing the cause row too (see the runbook).
- **A fixture check can fail because the city's data moved, not because a pull broke.** Any
  failed check pauses the fill, and a fixture pause clears only when the check passes, so a
  check that depends on one parcel's city data re-pauses the fill every morning once the city
  drops that data. A RentSmart reload can drop any parcel's rows, so the RentSmart checks ask
  that the source answers and has recent rows city-wide (see `src/lib/AGENTS.md`). Read what
  `npm run records:check` prints before you change a check. `fixture.ts` runs inside the
  records-scheduler Worker, so a change to it reaches the 06:00 planner only after
  `npm run records:worker:deploy`. City data that a human should hear about but the fill
  should not wait on goes in a fixture **notice**, not a check: notices never pause the fill
  (see `src/lib/AGENTS.md`).
- **"Delete orphan buildings" in `/admin/buildings` deletes exactly what the "Outside
  Boston / New Haven, no reviews" toggle shows.** Both use `orphanBuildingsWhere()` in
  `src/lib/admin/orphanBuildings.ts`: `source = 'user'`, no review of any status, not
  saved by anyone, a non-blank city that is not Boston, a Boston locality, or New Haven.
  The `DELETE` carries the predicate itself plus a hard-coded `source = 'user' AND NOT
  EXISTS (reviews)` clause, and the route refuses with 409 if the predicate ever matches a
  seeded or reviewed row. Before October 2026 the button targeted every zero-review
  building, which after the seed meant all 38,208 parcels — it was never pressed.
- **`GET /api/admin/buildings` filters server-side.** `landlord=<id>`, `q=` (address,
  city, ZIP; LIKE-escaped) and `filter=orphans` narrow the query and `total`; the table
  used to filter only the 100 rows it had loaded, so "View buildings (N)" on a landlord
  showed an unfiltered list. The list SELECT must keep returning `admin_notes` and the
  `owner_*` columns, and the edit form sends only changed fields (`buildingEditPatch`):
  the old full-row PUT nulled whatever the list had not loaded.
- **"Sent" means Resend accepted it, nothing more.** Bounces and spam filtering happen after
  that and are invisible to the app: the `/admin` "Email delivery" card only knows about sends
  Resend refused, sends that threw, sends with no API key, and owner notices held back by the
  cap. Check the Resend dashboard and the inbox (including spam) for the rest. The "Waiting on
  you" card reads the queues directly, so it shows the backlog whether or not a notice arrived.
- **Preview deploys cannot exercise Turnstile or the map.** The Turnstile sitekey is not
  allowlisted for `pages.dev`, and preview has no Maps key. Verify those widgets on
  production only — a failure in preview is expected, not a bug.
- **Production migrations 0025–0027 were applied via the Cloudflare dashboard**, not
  wrangler, so wrangler does not know they ran. `0027` is a non-idempotent `DROP COLUMN`
  batch. Never blindly run `migrations apply --remote`. See `migrations/AGENTS.md`.
- **Migrations `0037` and `0038` were applied to production by hand on 2026-11-17, before the
  branch that uses them was pushed.** Previews share the production D1 binding, so a
  preview runs this code against production. `0037` rebuilds `notifications` to
  allow `verification_approved` and `verification_rejected`; without it the decision and the
  email still go through, but every proof-of-address notice is lost. `0038` rebuilds
  `audit_logs` to allow `verification_viewed`; without it the view audit fails, and the
  fail-closed route refuses every document with a 503, so no admin can open one. Each was
  applied with `wrangler d1 execute --remote --file`, one file at a time, after the read-only
  checks and the table backup in `migrations/AGENTS.md`. Do not re-run either: after a later
  rebuild of the same table, a re-run would put the older CHECK list back.
- **The domain is `ratemyplace.org`.** `ratemyplace.boston` does not resolve.
- **Remote D1 CLI needs `CLOUDFLARE_API_TOKEN`** in the environment, or you get a 7403.
- **The unit tests' node:sqlite is not D1.** D1 caps an expression tree at depth 100 (node:sqlite:
  1000, and a subquery's depth counts into the expression around it), a compound SELECT at 5
  terms, bound parameters at 100 and LIKE patterns at 50 bytes, and refuses some functions
  (`sqlite_version`). A statement over a limit passes every node:sqlite test and fails every
  production request; when its reader catches the error and falls back, nothing looks broken
  but the page. That took down the owner of record list and owner search after PR #107.
  `src/lib/__tests__/helpers/realD1.ts` runs statements on workerd's D1 engine through
  Miniflare. `d1StatementLimits.test.ts` compiles there every statement the modules behind the
  public pages export (owner privacy, owner list, owners, records query, coverage, sitemaps) and
  calls every reader; the records writers are not covered, so give a new module that builds long
  SQL the same check.
- **`bg-coral-*` is not a Tailwind class.** Use `bg-red-*`.
- **Tailwind reads more than `src/`, so a backslash path in Markdown can break the build.**
  Tailwind v4 scans every file git does not ignore for class names, except the paths
  `src/styles/global.css` excludes with `@source not`: `src/lib/__tests__/`, `docs/`,
  `.planning/`, `dashboard/`, `brand.md` and the OG image source. Root Markdown (this
  file included), `ops/`, `e2e/`, `scripts/` and the nested guides are still scanned. A
  Windows path with a `--name` segment followed by a backslash and hex digits, such as a
  Claude scratchpad path ending in its session id, reads as a candidate carrying an
  out-of-range CSS escape, and `npm run build` fails with
  `[@tailwindcss/vite:generate:build] Invalid code point` while nothing in `src/` changed.
  Write paths with forward slashes everywhere. Ten commits on the October 2026
  link-previews branch failed the build this way. The exclusions also keep
  dead rules out of the live CSS: the contrast guard tests and the docs quote retired
  classes, and scanning them shipped those rules. A new non-UI file that quotes class names
  belongs on that list.
- **The repo lives in a Google Drive synced folder.** The Vite watcher ignores
  `.tmp.driveupload/` so dev doesn't reload-loop. Don't remove that config.
- **Google OAuth on production is historically flaky** (Workers bot detection) while fine
  locally. Status unverified since May 2026 — see `GOOGLE_OAUTH_TROUBLESHOOTING.md`.
- **Parcel ids drop their leading zero in some Boston datasets.** `buildings.parcel_id`
  holds the canonical 10-digit form with the zero; the permits resource stores `parcel_id`
  as a number, so the zero is gone. The assessor and RentSmart adapters query both forms;
  the permits adapter uses the numeric form only because its column is numeric; the
  violation feeds have no parcel column and key on street, number, and SAM id.
- **The FY2026 assessor stores ranged addresses as `ST_NUM` plus `ST_NUM2`**, and street
  names arrive mixed-case. An exact `datastore_search` filter therefore misses a ranged
  Brighton address entirely, which is why `src/lib/records/` uses the CKAN SQL endpoint with
  `upper()` and checks both number columns.
- **The violation and code-enforcement feeds drop street directionals** and store ranges
  split across a low and a high column (`violation_stno` / `violation_sthigh`), where the
  high column doubles as the letter of a lettered number. Matching strips the directional,
  so `84 E Newton St` and `84 W Newton St` collide; the zip predicate narrows that and the
  correction workflow is the escape hatch.
- **311 is sixteen yearly resources plus a new-system resource with a different schema.**
  The legacy files keep the address as free text in `location`; the new one splits it into
  `street_number` / `street_name` / `zip_code`. A retired legacy resource id fails every
  pull until someone updates `LEGACY_311_RESOURCES`; it does not clear on its own. An emptied
  one fails no pull: 2011 and 2014 have answered with zero rows since the city's 2026-09-18
  reload. The fixture excuses a file or two emptied like that and fails once three or more
  that held its building's rows are empty at once (see `src/lib/AGENTS.md`).
- **CKAN rejects `ESCAPE '\'`** with `HTTP 409 Query is not a single statement`. LIKE
  clauses against `data.boston.gov` use `ESCAPE '!'` instead. See `src/lib/records/ckan.ts`.
- **Seeded buildings** (`buildings.source = 'seed'`, ids `seed-<parcel>`) come from
  `npm run records:seed`, which is idempotent and applied by hand. Never regenerate slugs
  for them; the slug is the public URL.
- **Public records are never fetched on a public page view.** Pulls are admin-triggered and
  stored in D1; the panel reads only what was stored. Lazy pull-on-view is permanently
  rejected: it is an amplification vector and ties page latency to a third-party API.
- **Two admin paths pull synchronously; everything else is the Worker's.** The admin pull
  button (`src/pages/api/admin/buildings/[id]/records/pull.ts`) and the correction re-pull
  (`src/pages/api/admin/records/corrections/[id]/repull.ts`) call `pullBuildingRecords`
  inside the request and answer with the summary — an admin is waiting on their own click,
  and both are rate-limited and audited. Every `records_queue` row is pulled by the companion
  Cron Worker on a later minute tick instead, never by a request; the admin retry endpoint
  un-parks a row rather than pulling it (it refuses a row whose lease is still live with a
  409); and the reader-facing button (`src/pages/api/records/request.ts`) enqueues a `button`
  row rather than pulling. That includes "Ask for newer records", the same button on a page
  whose records are more than 30 days old: it counts against the same 300-a-day cap, and
  the finished row puts the building on the monthly refresh cycle. Approving a review (`PATCH /api/admin/reviews/[id]`) also only
  **enqueues** — a `follower` row, exactly like a save, and only from `never_pulled`; it never
  pulls, so the building's records appear a minute or so after the approval, not with it. So
  "I clicked it and nothing happened" is expected for up to a minute on anything queued — but
  not on those two admin buttons, which either return a summary or fail in front of you.
- **The owner of record list has its own table, `building_owners` (migration 0034).** The
  owner name otherwise lives only inside assessor JSON payloads, and a name lookup across them
  took 4.5 to 10 seconds on production. Each assessor year's pull batch writes the building's
  owner row (`src/lib/records/owners.ts`, Worker code too); `/owner-of-record?name=`, the
  panel's owner link and landlord search read it (`ownerList.ts`). The person rule (an
  individual, or a family or nominee trust, links only with two or more distinct residential
  parcels here) is applied on the server to a typed name as well, and a refused name gets the
  same 404 as an unknown one. All three readers treat a missing or empty table as "no owner
  names", never as an error.
  `records:seed` writes no owner rows, so run `npm run records:owners-backfill` after a re-seed.
- **Search is not reviewed-only any more, but browse and the map are.**
  `buildingSearchWhere` / `buildingSearchSelect` / `buildingSearchOrder` in
  `src/lib/searchSql.ts` are the only spelling of the query-mode buildings query, shared by
  `src/pages/search.astro` and `src/pages/api/search/results.ts` so a seeded Boston page
  cannot appear on one and not the other. Browse mode (no query), the landlord queries and
  `src/pages/api/buildings/map.ts` keep their `HAVING COUNT(r.id) > 0`.
  `recordsSearchParity.test.ts` fails if either call site stops using the fragments or if
  the browse-mode and landlord counts change. The typed spelling of each term matches
  anywhere in the address; every other spelling of its suffix row matches only as a whole
  word (`ADDRESS_WORDS` in `searchSql.ts`). Neighborhood, "Boston", "MA" and ZIP are taken
  out before matching (`parseSearchQuery` in `searchQuery.ts`) and only rank; the house
  number matches as a number or inside a range. The ORDER BY is built from the query and
  carries binds, so both call sites bind `...where.binds, ...order.binds` in that order.
- **`/sitemap.xml`, `/sitemaps/*.xml`, and `/robots.txt` are D1-backed routes** in
  `src/pages/`, not files in `public/`. The static-page allowlist is `STATIC_SITEMAP_PATHS`
  in `src/lib/sitemap.ts`; a new public page is not in the sitemap until it is added there.
  `/robots.txt` serves `Disallow: /` on any host that is not `SITE_URL`'s, so a preview
  deploy is not asking a crawler to index a second copy of every page — a permissive
  robots.txt on preview is the bug, not the empty one.
- **The social preview image is a committed PNG, mirrored in two places.**
  `public/brand/social/og-default.png` (served) and `brand/social/og-default.png` (the brand
  asset) are byte-identical; both are rendered from `brand/social/og-default.html` by
  `npm run og:render`, which needs network (Google Fonts) and Playwright's Chromium. Platforms
  cache previews by image URL, so a replacement image gets a new filename and
  `DEFAULT_OG_IMAGE.path` in `src/lib/seo.ts` changes with it. Every new page must be
  classified (sitemap page, indexable dynamic route, or `noindex`) in
  `src/lib/__tests__/pageIndexing.test.ts`. Until October 2026 the OG tags were relative and
  pointed at a file that did not exist, so every shared link previewed with no image.
- **Every JSON-LD node goes through `serializeJsonLd`, and `set:html` is used nowhere else.**
  `BaseLayout.astro` writes the page's structured data with `set:html`, which injects text
  unescaped; `serializeJsonLd` (`src/lib/jsonLd.ts`) escapes `<`, `>`, `&` and U+2028/U+2029,
  which is what keeps a landlord or manager named `</script><script>...` from closing the
  data block and injecting markup. `structuredDataSource.test.ts` fails on a second
  `set:html` or a second JSON-LD writer. Named-party ratings never go into structured data
  while `NAMED_PARTY_MIN_REVIEWS` gating exists: no AggregateRating, Review or rating value,
  even for a party above the threshold (deferred by the design spec). Feed the builder
  strings the page already shows, never an entity row.
- **`Window.turnstile` is declared once in `src/env.d.ts`; never add a per-component
  `declare global` for it.** TypeScript merges augmentations project-wide, so three
  components each carrying an identical copy compiled fine and drifted quietly instead.
- **Never call `turnstile.reset()` from a callback that submits.** A reset re-runs the
  challenge, which re-fires the callback, which submits again — an unbounded POST loop
  against your own endpoint. Tokens are single-use, so a stale one has to go somehow: reset
  on the next press instead (`renderWidget` in
  `src/components/records/RecordsRequestButton.tsx`, whose success callback posts), or after
  a failed POST only where the callback merely stores the token —
  `src/components/records/RecordCorrectionForm.tsx` is that shape. Either way, gate a
  submitting callback on a press flag so an auto-solve cannot post on its own.
- **`GET /review/new` never writes a `buildings` row.** The `?placeId=` handoff from the
  homepage resolves read-only through `findExistingBuilding` (`src/lib/buildingResolve.ts`,
  via `resolveReviewHandoff` in `src/lib/reviewHandoff.ts`). It either 302s to the existing
  building (`?building=`, plus `&partOf=1` when the city's parcel spans a different number
  range) or pre-fills the address step, whose Continue POSTs `/api/buildings`. Before
  October 2026 it inserted on page load, with no address tier and no key columns, and 11
  zero-review rows came from it. Island props on that page come only from
  `loadReviewFormBuilding`'s four columns.
- **Sign-in return paths go through `safeRedirectPath` (`src/lib/authRedirect.ts`).** That
  covers `?redirect=` on `/auth/signin` and `/auth/signup`, and the `oauth_return_to`
  cookie the Google flow carries (scoped to `/api/auth/google`, beside an unchanged
  `oauth_state`). Any other reader of a return path must use it, or it is an open redirect.
  A naive "resolve with `new URL` and take the pathname" turns `/.//evil.example` into
  `//evil.example`, which a browser reads as another host.
- **Review pages and review writes need a verified email.** `/review/new`,
  `/review/edit/[id]`, `POST /api/reviews`, `PATCH /api/reviews/[id]` and `POST /api/buildings`
  check `hasVerifiedEmail` (`src/lib/emailVerification.ts`) right after authentication, before
  any statement; the pages render `EmailVerificationGate` in place of the form and the routes
  answer 403 with `details.reason` `email_verification_required`. Lucia re-reads
  `users.email_verified` on every request, so an email change gates the next request; the
  email-change route also deletes outstanding verification links. A resend keeps the previous
  unexpired link (at most two live), and a verification deletes both. Route tests must sign in
  with `emailVerified: true`. Existing reviews by unverified accounts are not hidden or changed.
- **One review per account and building is enforced by the statement that writes it.**
  `POST /api/reviews` inserts with `INSERT ... SELECT ... WHERE ${REVIEW_GUARD_SQL}`
  (`src/lib/reviewLimits.ts`): no review of that building by the account, fewer than
  `REVIEW_DAILY_LIMIT` of its reviews in the rolling 24 hours, none in the last
  `REVIEW_SUBMIT_PAUSE_SECONDS`. It counts `reviews` rows, so existing duplicates stay as
  stored and an admin deletion frees the slot. A zero-change insert is answered 409 or 429 in
  the reason envelope. Any new path that creates a review uses the same guard; never add a
  trigger. A route test that needs two reviews submits the second as another account, and an
  e2e spec that submits, or opens the building-30 form, as the seed account calls
  `resetE2eAccountReviews()` (`e2e/fixtures.ts`), or a review left by another spec refuses it.
- **Both review forms need two boxes ticked, and neither box reaches the server.** The
  new-review form's confirm step and the edit form render the same "Before you submit"
  block, `src/components/reviews/ReviewAcknowledgements.tsx`: a checklist of what to leave
  out, the "may be able to identify me" box, and the Terms box. Submit and Save stay
  disabled until both are ticked. The copy is `REVIEW_CHECKLIST_COPY` in
  `src/lib/reviewChecklistCopy.ts`, and the unit tests and e2e specs read it from there, so a
  copy edit does not break them. An e2e spec that submits or saves a review ticks both with
  `tickAcknowledgements` (`e2e/review-helpers.ts`).
- **Rent and square footage are public only as ranges, and a test lists every file that names
  them.** Review cards use `rentRangeLabel` and `squareFootageRangeLabel` ($250 and 250 sq ft
  bands, open below $1,000 and 500 sq ft and from $6,000 and 2,000 sq ft); a building page's
  per-unit rent line uses `rentRangeAcross`, which bands each rent before comparing, so a
  group of one never shows an exact rent through a min or max. All three are in
  `src/lib/reviewDisplay.ts`, and the band words are `RANGE_COPY` there. Landlord and
  property manager pages get the bands through `ReviewCard`. The admin review detail and the
  reviewer's own edit form show exact values. `rentSizeRanges.test.ts` fails on a new source
  file that names `rent_amount` or `square_footage` until it is added to `RENT_SIZE_READERS`
  there with why it reads them. A public reader must go through the helpers.
- **The sign-up page shows a made-up review through the real `ReviewCard`.**
  `src/components/auth/ExampleReview.astro` renders data and copy from
  `src/lib/exampleReview.ts`: no address, names, unit number or account, and no link to a
  building. The page stays `noindex` with no structured data. `EXAMPLE_REVIEW_COPY.hidden`
  tells people what readers never see, so a change to what a review card shows must update
  that line too.
- **React islands import only leaf modules from `src/lib`.** `reviewPaths`,
  `reviewSubmitOutcome`, `authRedirect` and the copy modules `reviewChecklistCopy` and
  `verificationNotice` have no runtime imports, which
  `clientLeafModules.test.ts` enforces. Importing a server module such as `reviewHandoff`,
  `buildingResolve`, `places` or `records/*` into an island ships its module-level code to
  every browser.
- **A building's sitemap `lastmod` is the later of `buildings.updated_at` and its newest
  records pull.** No sitemap date is read from a review, and landlord entries carry none: a
  date that moved on approval would publish the day a tenant posted. Do not bump
  `updated_at` on a no-op write; a write-through that stamps nothing new would move a page's
  date for every crawler with no content change behind it. `POST /api/buildings` only stamps
  a matched row when it has something to add and the row lacks it. The date can still land
  near a review: a building a reviewer adds is created just before the review, linking a
  landlord during moderation bumps `updated_at`, and approving a review of a building with
  no deeper records queues a pull that the Worker runs about a minute later.
- **Deleting a review deletes its proof-of-address files first.** The review and building
  `DELETE` routes look up the affected `verification_images` keys, delete the files from R2
  (`src/lib/verificationFiles.ts`), then delete the rows, and record `verificationFiles`
  (`removed`, `failed`) on the audit entry. A failed file delete is logged by count only and
  never stops the admin's delete. Any new path that deletes reviews needs the same step, or
  the file stays in R2 with nothing pointing at it. No route deletes a user, so an account
  deleted by hand needs its files removed by hand. Keys and filenames name the tenant, so no
  log line carries either.
- **Opening a proof-of-address document is audited, and fails closed.** Every `GET
  /api/admin/verification/[id]` writes a `verification_viewed` audit entry (admin, admin IP,
  verification id, review id; never the filename or R2 key) before serving the file, and
  answers 503 without the file if the entry cannot be written. The admin queue's thumbnails
  load the file, so opening `/admin/verify` logs one view per pending image; a PDF is logged
  when it is opened. Migration `0038` adds the action to the CHECK. It was applied to production on 2026-11-17,
  before this code was pushed (previews use the production database); without it no document
  can be opened.
- **An `_`-prefixed file under `src/pages/` is not a route.** Astro excludes it from
  file-based routing, which is how `src/pages/api/admin/records/queue/_json.ts` can be a
  shared helper next to the endpoints that import it. The rule cuts the other way for
  Markdown: any `.md` under `src/pages/` **is** routed and served as a public page, which is
  why there is no nested `AGENTS.md` in that tree.

## Pre-deploy QA

Before any production deploy, walk every user-facing flow the change touches. If the
change affects displayed data, check **every** view that data appears in — search results,
property detail, admin panel, user profile — not just the page you edited.

1. **Display & UI** — overflow, leaked snake_case field names, `undefined`/`null`/`NaN`,
   layout at 375 / 768 / 1280px.
2. **Data consistency** — same counts and scores everywhere; spot-check three properties;
   confirm all views update after an add/edit/delete.
3. **Empty & edge states** — no results, empty query, zero-review property, invalid form
   input, very long text.
4. **Security** — exposed keys or internal IDs in HTML/JS, direct-URL access to auth and
   admin routes, parameterized queries, error responses that leak internals.
5. **Search & filter** — expected results, correct narrowing, sorting, pagination,
   accurate counts.

Always run this after changes to database queries, scoring, search, shared components, or
when adding an endpoint.

*(Claude Code has this wired as the `/qa` skill. Other agents: run the checklist manually.)*

## Documentation map

| Doc | Role |
|-----|------|
| [`MASTER.md`](MASTER.md) | **Canonical product spec** — mission, ethics, full rating instrument, privacy model, verification, moderation policy |
| [`brand.md`](brand.md) | Brand handbook v1.5 — voice, color, typography, component fingerprint. Accurate and implemented. A separate brand bible v1.0 outranks it where they disagree |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | Technical architecture reference |
| [`SECURITY.md`](SECURITY.md) | Security policy |
| `.planning/` | Milestone system — `STATE.md`, `ROADMAP.md`, `PROJECT.md`, per-milestone requirements and audits |
| `.planning/audits/csrf-2026-04.md` | The CSRF posture audit. Read before adding any endpoint |
| [`docs/archive/`](docs/archive/README.md) | Retired docs kept for history. Not current |

**Staleness warning:** everything in `docs/archive/` is stale, including
`docs/archive/CLAUDE_CONTEXT.md` and `docs/archive/VERSION.md` (v1.1.0-alpha era, January
2026) and three old handoff notes. `.planning/STATE.md` is accurate only through April 2026.
Trust the code and this file over those. When a doc and the source disagree, **the source
wins** — verify before relying on any line-level specific in a doc.
