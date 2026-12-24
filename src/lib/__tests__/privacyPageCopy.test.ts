import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EVENT_MESSAGES } from '../notifications';
import { formatTenancyRange, reviewSeasonChipProps } from '../privacy';
import { CONDOMINIUM_COPY, mailingAddressLine, showMailingAddress } from '../records/display';
import { INDIVIDUAL_OWNER_LABEL, UNKNOWN_PARCELS_SQL, looseOwnerKey, ownerNameHidden } from '../records/ownerPrivacy';
import { REQUEST_WINDOW_SECONDS } from '../records/request';
import type { AssessmentPayload } from '../records/types';
import { REVIEW_CHECKLIST_COPY } from '../reviewChecklistCopy';
import { RENT_BANDS, SQUARE_FOOTAGE_BANDS, rentRangeLabel, squareFootageRangeLabel } from '../reviewDisplay';
import { isSmallBuilding } from '../reviewPrivacy';
import { recipientHash } from '../runtime';

/**
 * The privacy page makes claims about what the code stores. Each test pairs a claim with the
 * code that makes it true, so a change to one side fails here until the other side follows.
 *
 * The keyed-hash claim is true only once rate limit keys are stored as a digest
 * (`rateLimitKeys.test.ts` covers that side), so this page ships with or after that change.
 */
const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

const rawPage = read('src/pages/privacy.astro');
// Collapse whitespace so a line wrap in the template cannot break a phrase match.
const page = rawPage.replace(/\s+/g, ' ');

/** Source files under a directory, tests left out, as repo-relative paths with forward slashes. */
function sourceFiles(dir: string): string[] {
  const root = process.cwd();
  const walk = (path: string): string[] =>
    readdirSync(path).flatMap((name) => {
      const full = join(path, name);
      if (statSync(full).isDirectory()) return name === '__tests__' ? [] : walk(full);
      return /\.(astro|ts|tsx)$/.test(name) ? [relative(root, full).replace(/\\/g, '/')] : [];
    });
  return walk(join(root, dir));
}

/** The text of one exported function, from its declaration to the next top-level export. */
function functionBody(source: string, name: string): string {
  const start = source.indexOf(`export async function ${name}(`);
  expect(start, `${name} is declared`).toBeGreaterThanOrEqual(0);
  const next = source.indexOf('\nexport ', start + 1);
  return source.slice(start, next === -1 ? undefined : next);
}

describe('privacy page: IP addresses and rate limits', () => {
  it('says rate limits keep a keyed hash of the IP address, not the address', () => {
    expect(read('src/lib/rateLimit.ts')).toContain("name: 'HMAC'");
    expect(page).toContain('a scrambled form of your IP address (a keyed hash), never the address itself');
    expect(page).not.toContain('keeps your IP address for one hour');
  });

  it('says signed-in limits count a scrambled account ID', () => {
    for (const route of ['src/pages/api/reviews.ts', 'src/pages/api/verification/upload.ts', 'src/pages/api/buildings/[id]/save.ts']) {
      expect(read(route)).toContain('checkRateLimit(db, context.locals.user.id,');
    }
    expect(page).toContain('For signed-in actions, they count a scrambled form of your account ID instead.');
  });

  it('says entries from your IP or account expire within an hour, and only the alert caps last longer', () => {
    // Every limiter keyed on a visitor (IP or account) has a window of an hour or less.
    const call = /checkRateLimit\(\s*(?:db|getDB\(context\)),\s*([^,]+),\s*'[^']+',\s*[^,]+,\s*([^,]+),/g;
    const windows: Array<{ file: string; key: string; window: number }> = [];
    for (const file of sourceFiles('src/pages')) {
      for (const match of read(file).matchAll(call)) {
        const raw = match[2].trim();
        const window = raw === 'REQUEST_WINDOW_SECONDS' ? REQUEST_WINDOW_SECONDS : Number(raw);
        windows.push({ file, key: match[1].trim(), window });
      }
    }
    expect(windows.length).toBeGreaterThanOrEqual(20);
    for (const entry of windows) expect(entry.window, `${entry.file} ${entry.key}`).toBeLessThanOrEqual(3600);
    expect(read('src/lib/rateLimit.ts')).toContain('DELETE FROM rate_limits WHERE expires_at < ?');
    // The day-long caps are on the team's own alert emails, keyed on a notice kind or the site.
    const notify = read('src/lib/ownerNotify.ts');
    expect(notify).toContain("{ identifier: kind, endpoint: 'owner-notice-day', max: OWNER_NOTICE_PER_KIND_DAILY, windowSeconds: 86400 }");
    expect(notify).toContain("{ identifier: 'site', endpoint: 'owner-notice-day', max: OWNER_NOTICE_SITE_DAILY, windowSeconds: 86400 }");
    expect(page).toContain('Each entry made from your IP address or account expires within an hour, and we delete expired entries as new requests come in.');
    expect(page).toContain('The caps on our own team alert emails last a day, but those entries hold nothing about you.');
    expect(page).not.toContain('delete it after about an hour');
  });

  it('says what the limits cover, not that they cover everything', () => {
    for (const route of ['src/pages/api/contact.ts', 'src/pages/api/auth/signin.ts', 'src/pages/api/search/autocomplete.ts']) {
      expect(read(route)).toContain('checkRateLimit(');
    }
    expect(read('src/pages/search.astro')).not.toContain('checkRateLimit');
    expect(page).toContain("Our rate limits protect the site's public forms, sign-in and search suggestions from floods, along with a few signed-in actions, such as submitting a review.");
    expect(page).not.toContain("flooding the site's forms and searches");
  });

  it('names the audit log as the one place a full IP address is kept', () => {
    expect(read('src/lib/audit.ts')).toContain('admin_ip');
    expect(page).toContain('The one place we keep a full IP address is our admin audit log');
    expect(page).toContain('the IP address of the team member who made each change');
  });

  it('names who else sees an IP address, including Turnstile on the review form', () => {
    const reviews = read('src/pages/api/reviews.ts');
    expect(reviews).toContain('verifyTurnstile(');
    expect(reviews).toContain('getClientIP(context)');
    expect(read('src/components/layout/BaseLayout.astro')).toContain('fonts.googleapis.com');
    expect(page).toContain('Cloudflare, which runs the site, sees your IP address on every visit.');
    expect(page).toContain('Its bot check, Turnstile, also sees it on our public forms and on the form for writing a review.');
    expect(page).toContain('Google sees it when your browser loads our map or fonts.');
  });

  it('keeps the record-form limiter lines to the forms used without an account', () => {
    expect(page).not.toContain('as on every public form on the site');
    expect(page.match(/as on the other forms you can use without an account/g)).toHaveLength(2);
  });
});

describe('privacy page: accounts', () => {
  it('does not call stored passwords salted while unsalted legacy hashes still verify', () => {
    if (read('src/lib/password.ts').includes('legacyHashPassword')) {
      expect(page).not.toMatch(/salted/i);
    }
  });

  it('lists sign-in sessions among what is stored', () => {
    const schema = read('migrations/0001_initial.sql');
    expect(schema).toContain('CREATE TABLE IF NOT EXISTS sessions');
    expect(schema).toContain('expires_at INTEGER NOT NULL');
    expect(page).toContain('Here are the main things we store.');
    expect(page).toContain('<strong>Signing in:</strong> A session record with your account and when it expires, so you stay signed in.');
  });

  it('names the Google account ID among what Google shares', () => {
    expect(read('src/pages/api/auth/google/callback.ts')).toContain('googleUser.sub');
    expect(page).toContain('Google shares your email address, name, profile photo link and Google account ID with us.');
  });

  it('says a Google-linked account must contact us to change its email address, and settings agrees', () => {
    expect(read('src/pages/api/user/email.ts')).toContain('dbUser.google_id !== null');
    // The callback never writes a changed Google email back, so changing it at Google does nothing here.
    expect(read('src/pages/api/auth/google/callback.ts')).not.toMatch(/UPDATE users SET[^']*\bemail\s*=/);
    expect(read('src/components/profile/SettingsTab.tsx')).toContain('You signed in with Google, so your email address cannot be changed here. Contact us to change it.');
    expect(page).toContain('You can change your email address there too. If you have signed in with Google, contact us to change it.');
  });

  it('says the account name never appears on reviews, and settings agrees', () => {
    const settings = read('src/components/profile/SettingsTab.tsx');
    expect(settings).toContain('Your name (never shown on your reviews)');
    expect(settings).toContain('Your reviews stay anonymous either way. You can leave this blank.');
    expect(settings).not.toContain('Leave blank to remain anonymous');
    expect(page).toContain('Your name and email address are never shown with your reviews.');
    expect(page).toContain('What you write can still point to you, so leave out the details the review form lists.');
    expect(page).not.toContain('identity are never displayed');
  });

  it('calls account emails email-address emails, not street-address ones', () => {
    expect(page).toContain('When we email you a link to confirm your email address or reset your password');
    expect(page).toContain('such as confirming your email address or resetting your password');
    expect(page).not.toContain('confirm your address');
    expect(page).not.toContain('confirming your address');
  });

  it('replaces the secure-storage promise with what the code does', () => {
    expect(read('src/lib/password.ts')).toContain('PBKDF2');
    expect(page).not.toContain('stored securely');
    expect(page).toContain('We take steps to protect your data. For example, we store passwords only as hashes and limit private details to our moderation team. No online service can promise perfect security.');
  });
});

describe('privacy page: what a review stores and shows', () => {
  it('says the landlord or manager name a reviewer types is not on the review', () => {
    const card = read('src/components/reviews/ReviewCard.astro');
    expect(card).not.toContain('landlord_name');
    expect(card).not.toContain('property_manager_name');
    expect(read('src/components/reviews/form-steps/AdditionalStep.tsx')).toContain("It won't be shown publicly on your review.");
    expect(page).toContain('The landlord or manager name you type is not shown on your review.');
  });

  it('lists the yes or no answers and says which ones readers see', () => {
    const submit = read('src/pages/api/reviews.ts');
    for (const field of ['had_pest_issues', 'had_heat_issues', 'had_water_issues', 'had_security_deposit_issues', 'had_eviction_threats', 'accepts_housing_vouchers', 'safely_lit_at_night', 'pet_types']) {
      expect(submit).toContain(`'${field}'`);
    }
    const card = read('src/components/reviews/ReviewCard.astro');
    for (const shown of ['review.had_pest_issues === 1', 'review.had_heat_issues === 1', 'review.had_water_issues === 1', 'review.had_security_deposit_issues === 1', 'review.safely_lit_at_night', 'Pets allowed:']) {
      expect(card).toContain(shown);
    }
    expect(card).not.toContain('eviction');
    expect(card).toContain('const voucherAnswer = smallBuilding ? null : review.accepts_housing_vouchers;');
    expect(page).toContain('whether you faced eviction threats or retaliation');
    expect(page).toContain('Reviews show all of these except the eviction answer, which only you and our moderation team see. On small buildings, reviews leave out the voucher answer too.');
  });

  it('describes the rent and size ranges as the code draws them', () => {
    expect(RENT_BANDS).toEqual({ width: 250, openBelow: 1000, openFrom: 6000 });
    expect(SQUARE_FOOTAGE_BANDS).toEqual({ width: 250, openBelow: 500, openFrom: 2000 });
    expect(rentRangeLabel(2300)).toBe('$2,250 to $2,499/mo');
    expect(rentRangeLabel(400)).toBe(rentRangeLabel(950));
    expect(rentRangeLabel(6000)).toBe(rentRangeLabel(9000));
    expect(squareFootageRangeLabel(800)).toBe('750 to 999 sq ft');
    const card = read('src/components/reviews/ReviewCard.astro');
    expect(card).toContain('rentRangeLabel(review.rent_amount)');
    expect(card).toContain('squareFootageRangeLabel(review.square_footage)');
    expect(read('src/pages/building/[slug].astro')).toContain('rentRangeAcross(');
    expect(page).toContain('We store your rent and unit size as you give them, but reviews show them only as ranges.');
    expect(page).toContain('Reviews show rent in ranges, such as $2,250 to $2,499 a month. Between $1,000 and $5,999 each range is $250 wide.');
    expect(page).toContain('Every rent under $1,000 shows as one range, and so does every rent of $6,000 or more.');
    expect(page).toContain('in 250 square foot ranges such as 750 to 999 square feet, with one range under 500 square feet and one from 2,000 up.');
    expect(page).toContain("A building's rent summary uses the same ranges.");
    expect(page).toContain('Only you, on your own edit form, and our moderation team see the exact numbers.');
  });

  it('says an edit keeps the earlier version, for the team only, deleted with the review', () => {
    expect(read('src/pages/api/reviews/[id].ts')).toContain('revisionSnapshotStatement(db, id as string, context.locals.user.id)');
    const migration = read('migrations/0043_review_redactions_and_revisions.sql');
    const revisions = migration.slice(migration.indexOf('CREATE TABLE IF NOT EXISTS review_revisions'));
    expect(revisions).toContain('review_id TEXT NOT NULL REFERENCES reviews(id) ON DELETE CASCADE');
    const readers = ['src/pages', 'src/components', 'src/lib']
      .flatMap(sourceFiles)
      .filter((file) => /loadRevisions|loadModeration/.test(read(file)))
      .sort();
    expect(readers).toEqual(['src/lib/moderation.ts', 'src/lib/reviewRevisions.ts', 'src/pages/api/admin/reviews/[id]/moderation.ts']);
    expect(read('src/pages/api/admin/reviews/[id]/moderation.ts')).toContain('adminRefusal(context)');
    expect(page).toContain('Each time you edit a review, we keep a copy of the review as it was before your edit.');
    expect(page).toContain('Only our moderation team can see these copies. They are deleted if the review is deleted.');
  });
});

describe('privacy page: dates and small buildings', () => {
  it('puts the larger-building condition first and never shows when a review was written', () => {
    expect(formatTenancyRange({ moveInSeason: 'fall', moveInYear: 2024, moveOutYear: '2025' })).toBe('Fall 2024 · 2025');
    expect(read('src/components/reviews/ReviewCard.astro')).not.toContain('created_at');
    expect(page).toContain('On larger buildings, reviews show the season and year you moved in and the year you moved out, such as "Fall 2024 · 2025".');
    expect(page).toContain('They also say whether you still live there, or about how long ago you moved out.');
    expect(page).toContain('No review shows an exact date or the date you wrote it.');
  });

  it('counts a building as small at six or fewer units or with no reliable count', () => {
    const flags = read('dashboard/pipeline/privacy_flags.py');
    expect(flags).toContain('r.units_num <= 6');
    expect(flags).toContain('r.units_num.isna() | r.units_shown.isna()');
    expect(isSmallBuilding({ parcelId: null, smallBuildingFlag: null })).toBe(true);
    expect(isSmallBuilding({ parcelId: '0100000000', smallBuildingFlag: null })).toBe(true);
    expect(isSmallBuilding({ parcelId: '0100000000', smallBuildingFlag: 1 })).toBe(true);
    expect(isSmallBuilding({ parcelId: '0100000000', smallBuildingFlag: 0 })).toBe(false);
    expect(page).toContain('On a building with six or fewer units, or one where we do not have a reliable unit count');
    expect(page).toContain("We get unit counts from the City of Boston's property records.");
  });

  it('shows a small building years only, keeps a given move-out year, and drops the tenant label and voucher answer', () => {
    const current = reviewSeasonChipProps(
      { move_in_season: 'fall', move_in_year: 2024, move_in_given: 'season_and_year', move_out_year_new: 'current', is_current_tenant: 1 },
      { smallBuilding: true },
    );
    expect(current.moveInSeason).toBeNull();
    expect(current.isCurrentTenant).toBe(false);
    expect(current.moveOutYear).toBeNull();
    const past = reviewSeasonChipProps(
      { move_in_season: 'fall', move_in_year: 2022, move_in_given: 'season_and_year', move_out_year_new: '2024', is_current_tenant: 0 },
      { smallBuilding: true },
    );
    expect(formatTenancyRange(past)).toBe('2022 · 2024');
    const card = read('src/components/reviews/ReviewCard.astro');
    expect(card).toContain('const recencyLabel = smallBuilding || datesRedacted ? null : formatRecency(review);');
    expect(page).toContain('reviews show years only, with no season.');
    expect(page).toContain('They do not label you a current or past tenant or say how long ago you moved out, but the year you moved out still shows if you gave one.');
    expect(page).toContain('They also leave out your answer about housing vouchers.');
  });
});

describe('privacy page: moderator tools', () => {
  const moderation = read('src/lib/moderation.ts');

  it('says a redaction hides words from the public version and keeps the review as written', () => {
    const create = functionBody(moderation, 'createRedaction');
    expect(create).toContain('INSERT INTO review_redactions');
    expect(create).not.toContain('UPDATE reviews');
    expect(read('src/components/reviews/ReviewCard.astro')).toContain('const review = ensureRedacted(Astro.props.review);');
    expect(functionBody(moderation, 'undoRedaction')).toContain('UPDATE review_redactions SET undone_at = unixepoch()');
    expect(page).toContain('a moderator can hide those words, or a whole answer, from the public version.');
    expect(page).toContain('Readers see a marker in its place. The review stays stored as you wrote it, so the change can be undone.');
  });

  it('says the redaction entry holds no hidden words, but a deleted review keeps its title as written', () => {
    const create = functionBody(moderation, 'createRedaction');
    expect(create).toContain("actionType: 'review_redacted'");
    expect(create).toContain('newValue: { redactionId: row.id, field: request.field, kind: request.kind, start, end, length: original.length }');
    expect(read('src/lib/redactionFields.ts')).toContain("export const REDACTION_TEXT_FIELDS = ['review_title', 'review_text', 'comments'] as const;");
    expect(read('src/pages/api/admin/reviews/[id].ts')).toContain(
      'oldValue: { status: review.status, userId: review.user_id, buildingId: review.building_id, title: review.review_title, score: review.overall_score }',
    );
    expect(page).toContain('When part of a review is hidden, the log entry for that change records which part, but not the hidden words.');
    expect(page).toContain('If a review is deleted, the log keeps its title as written, including any hidden words in it, its score, its building and the account it came from.');
  });

  it('says earlier log entries about a review stay, including moderator notes and name corrections', () => {
    expect(read('src/pages/api/admin/reviews/[id].ts')).toContain('notes: moderation_notes || undefined');
    expect(functionBody(moderation, 'updateLandlordFields')).toContain("actionType: 'review_landlord_updated'");
    // audit_logs has no foreign key, so nothing cascades into it when a review goes.
    expect(read('migrations/0041_audit_moderation_actions.sql')).toContain('No PRAGMA: audit_logs has no foreign keys and nothing references it.');
    expect(page).toContain('Earlier log entries about the review, such as moderator notes and any change a moderator made to the landlord or manager name you typed, also stay.');
  });

  it('does not claim every admin change is logged', () => {
    expect(read('src/pages/api/admin/records/queue/pause.ts')).toMatch(/No audit entry/i);
    expect(page).toContain('resolves a dispute or makes most other admin changes, our audit log records who did it');
    expect(page).toContain('When someone on our team approves, does not approve or sends back a review, hides part of a review');
  });

  it('says a sent-back review comes off the site and returns only once approved again', () => {
    const sendBack = functionBody(moderation, 'sendBackReview');
    expect(sendBack).toContain("SET status = 'rejected', sent_back_at = unixepoch(), sent_back_reason = ?, sent_back_by = ?");
    expect(sendBack).toContain("actionType: 'review_sent_back'");
    expect(sendBack).toContain('notes: trimmed ?? undefined');
    // A resubmit goes back to pending and clears only the review's own send-back columns.
    const edit = read('src/pages/api/reviews/[id].ts');
    expect(edit).toContain("status = 'pending',");
    expect(edit).toContain('${CLEAR_SENT_BACK_SQL},');
    expect(read('src/lib/notifications.ts')).toContain("JSON.stringify({ reason: params.sentBack?.reason ?? null, note: params.sentBack?.note ?? null })");
    const userRoute = read('src/pages/api/reviews/user.ts');
    expect(userRoute).toContain('r.sent_back_reason');
    expect(userRoute).toContain('r.sent_back_note');
    expect(read('src/components/profile/ReviewListItem.tsx')).toContain('{review.sent_back_note}');
    expect(page).toContain('A moderator can send a review back to you to edit, with a reason and sometimes a note. The review comes off the site.');
    expect(page).toContain('If you edit it and send it again, it goes back on the site once a moderator approves it.');
    expect(page).toContain('We keep a copy in your notifications and in our audit log after you send the review again.');
  });
});

describe('privacy page: notifications and email', () => {
  it('lists every notification the profile gets, by the tab name', () => {
    expect(Object.keys(EVENT_MESSAGES).sort()).toEqual(
      ['dispute_resolved', 'review_approved', 'review_disputed', 'review_rejected', 'verification_approved', 'verification_rejected'].sort(),
    );
    expect(EVENT_MESSAGES.review_rejected('X')).toContain('was not approved');
    expect(read('src/pages/api/admin/reviews/[id]/send-back.ts')).toContain("eventType: 'review_sent_back'");
    expect(read('src/components/profile/ProfileDashboard.tsx')).toContain("Notifications {localUnreadCount > 0 ? `(${localUnreadCount})` : ''}");
    expect(page).toContain("<strong>Notifications:</strong> The notifications on your profile's Notifications tab.");
    expect(page).toContain('We add one when a review is approved, when it is not approved, and when it is sent back to you to edit.');
    expect(page).toContain('We also add one when a landlord disputes a review, when the dispute is resolved, and when a moderator decides on a proof-of-tenancy document.');
    expect(page).not.toContain('not published');
  });

  it('says the three review-status emails go only when the setting is on', () => {
    expect(read('src/pages/api/admin/reviews/[id].ts')).toContain("status === 'rejected' && wantsReviewStatusEmail(");
    expect(read('src/pages/api/admin/verification/[id].ts')).toContain('sendVerificationRejectedEmail(');
    expect(read('src/pages/api/admin/verification/[id].ts')).toContain('wantsReviewStatusEmail(');
    const sendBack = read('src/pages/api/admin/reviews/[id]/send-back.ts');
    expect(sendBack).toContain('if (author.email && wantsReviewStatusEmail(author.notificationOptIn)) {');
    expect(sendBack).toContain('sendReviewSentBackEmail(');
    expect(page).toContain('It also includes a note if your review is not approved or is sent back to you to edit, and a note if we cannot verify your tenancy with the document you sent.');
    expect(page).toContain('We send those notes only if you have not turned off "Email me when my review status changes".');
  });

  it('describes the contact form alert as it is sent', () => {
    expect(read('src/pages/api/contact.ts')).toContain('message.length > 200 ? message.slice(0, 200)');
    const contactAlert = functionBody(read('src/lib/email.ts'), 'sendContactNotificationEmail');
    for (const label of ['<strong>Name:</strong>', '<strong>Email:</strong>', '<strong>Category:</strong>']) expect(contactAlert).toContain(label);
    expect(page).toContain('When you use the contact form, we also email ourselves your name, email address, topic and the first 200 characters of your message.');
  });

  it('lists the team alert emails and what they carry', () => {
    const alerts: Array<[string, string]> = [
      ['src/pages/api/reviews.ts', "kind: 'review_submitted'"],
      ['src/pages/api/reviews/[id].ts', "kind: 'review_edited'"],
      ['src/pages/api/disputes.ts', "kind: 'dispute'"],
      ['src/pages/api/verification/upload.ts', "kind: 'verification_upload'"],
      ['src/pages/api/records/corrections.ts', "kind: 'record_correction'"],
      ['src/pages/api/bug-reports.ts', "kind: 'bug_report', buildingId: null"],
    ];
    for (const [route, kind] of alerts) expect(read(route)).toContain(`queueOwnerNotice(context, { ${kind}`);
    const notice = functionBody(read('src/lib/email.ts'), 'sendOwnerNoticeEmail');
    expect(notice).toContain('Building: ');
    expect(notice).toContain('Received: ${received}');
    expect(page).toContain('Each new or edited review, dispute, proof-of-tenancy upload, record error report and bug report also sends our team an email alert.');
    expect(page).toContain("The alert gives the building's address, when there is one, and the time it arrived.");
    expect(page).toContain('the contact form alerts and the team alert emails are kept with Google.');
  });

  it('describes the failed-email code as a short code, not as scrambled', () => {
    expect(read('src/lib/runtime.ts')).toContain('return encodeHexLowerCase(bytes).slice(0, 8);');
    expect(recipientHash('someone@example.com')).toHaveLength(8);
    expect(page).toContain('we keep a short code made from the email address instead of the address itself, so we can spot repeated failures.');
    expect(page).not.toContain('scrambled code');
  });

  it('prints no email address but ours', () => {
    const addresses = page.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]+/g) ?? [];
    expect(addresses.length).toBeGreaterThan(0);
    for (const address of addresses) expect(address).toMatch(/@ratemyplace\.org$/);
  });
});

describe('privacy page: proof of tenancy', () => {
  it('uses the term the upload screens use', () => {
    expect(read('src/components/profile/PostSubmitVerification.tsx')).toContain('Upload proof of tenancy');
    expect(page).toContain('<strong>Proof of tenancy:</strong> If you upload a document to verify your tenancy, such as a lease or utility bill');
    expect(page).not.toMatch(/proof[- ]of[- ]address/i);
  });

  it('says a failed delete leaves the file until the review is deleted', () => {
    const route = read('src/pages/api/admin/verification/[id].ts');
    expect(route).toContain('const deleted = await deleteVerificationImage(bucket, verification.r2_key);');
    expect(route).toContain("logError('verification_document_delete_failed', {");
    expect(read('src/pages/api/admin/reviews/[id].ts')).toContain('await removeVerificationFiles(');
    expect(page).toContain('We delete the file once they do. If that delete fails, the file stays in private storage until the review is deleted.');
  });

  it('says an accepted document puts a Verified badge on the review', () => {
    expect(read('src/pages/api/admin/verification/[id].ts')).toContain('SET is_verified = 1, verified_at = ?, verified_by = ?');
    expect(read('src/components/reviews/ReviewCard.astro')).toContain('{review.is_verified === 1 && <VerifiedBadge size="sm" />}');
    expect(EVENT_MESSAGES.verification_approved('X')).toContain('Verified badge');
    expect(page).toContain('If we accept the document, your review shows a Verified badge to readers.');
  });

  it('says every view on the site is logged first, and the document does not open without it', () => {
    const route = read('src/pages/api/admin/verification/[id].ts');
    expect(route).toContain("actionType: 'verification_viewed'");
    expect(route).toContain('const logged = await tryCreateAuditLog(db, {');
    expect(route).toContain('if (!logged) {');
    expect(page).toContain('Each time someone on our team opens the file on the site, our audit log records who opened it and when. If that record cannot be written, the file does not open.');
    expect(page).toContain('The log also records each time someone on our team opens a proof-of-tenancy document on the site.');
  });

  it('drops the exclamation point from the upload confirmation', () => {
    const prompt = read('src/components/profile/PostSubmitVerification.tsx');
    expect(prompt).toContain('Verification submitted. An admin will review your document shortly.');
    expect(prompt).not.toContain('Verification submitted!');
  });
});

describe('privacy page: other stored items', () => {
  it('says a signed-in bug report shows the team the account email', () => {
    const list = read('src/pages/api/admin/bug-reports/index.ts');
    expect(list).toContain('u.email as user_email');
    expect(list).toContain('LEFT JOIN users u ON b.user_id = u.id');
    expect(page).toContain("If you are signed in, the report is linked to your account, and our team can see your account's email address with it.");
  });

  it('says the map asks for location when it opens and sends only the visible area', () => {
    const map = read('src/components/BuildingMap.tsx');
    expect(map).toContain('navigator.geolocation.getCurrentPosition(');
    expect(map).toContain('north: String(ne.lat())');
    expect(read('src/pages/api/buildings/map.ts')).not.toMatch(/INSERT|UPDATE/);
    expect(page).toContain('When the map opens, it asks your browser for your location.');
    expect(page).toContain('Our site sends the edges of the area on screen to our server to find the buildings in it. We do not store your location or the area you looked at.');
  });

  it('says a resolved record error report can leave a public note', () => {
    expect(read('src/components/records/CorrectionNotes.astro')).toContain('A correction was filed on this record on');
    expect(read('src/lib/records/query.ts')).toContain("resolution = 'source_mismatch_noted'");
    expect(page).toContain('If we resolve a report and the city\'s record has not changed, the building page can show a dated note that a correction was filed, with our note about it.');
  });
});

describe('privacy page: the pre-submit checklist', () => {
  it('names what the checklist asks reviewers to leave out', () => {
    const items = REVIEW_CHECKLIST_COPY.items.join(' ');
    expect(items).toContain('Names of people');
    expect(items).toContain('Unit or apartment numbers');
    expect(items).toContain('Exact dates');
    expect(page).toContain('The review form lists details to leave out, such as names of people, unit numbers and exact dates.');
  });

  it('says the two boxes gate submit and save and are not sent to us', () => {
    expect(REVIEW_CHECKLIST_COPY.submitHint).toBe('Check both boxes above to submit your review.');
    expect(REVIEW_CHECKLIST_COPY.saveHint).toBe('Check both boxes above to save your changes.');
    for (const route of ['src/pages/api/reviews.ts', 'src/pages/api/reviews/[id].ts']) {
      expect(read(route)).not.toMatch(/acknowledg/i);
    }
    expect(page).toContain('You check two boxes before you can submit or save a review. The boxes are not sent to us.');
    expect(page).not.toMatch(/\btick\b/i);
  });
});

describe('privacy page: public records', () => {
  it('says records are shown as recorded, except as described, with the date last checked', () => {
    expect(read('src/components/records/LedgerRow.astro')).toContain('last checked ${formatPullDate(status.retrievedAt)}');
    expect(page).toContain('We show these records as the city recorded them, except as described below, with the date we last checked them and a link to the source dataset.');
  });

  it('describes the owner-occupant rule, close matches, the missing-parcel fallback and condominiums', () => {
    const flags = read('dashboard/pipeline/privacy_flags.py');
    expect(flags).toContain('return r.OWN_OCC.eq("Y") & small_building(r)');
    expect(INDIVIDUAL_OWNER_LABEL).toBe('Individual owner');
    expect(ownerNameHidden('DOE JANE', { hiddenParcels: 1, unknownParcels: 0 })).toBe(true);
    expect(looseOwnerKey('DOE JANE M')).toBe(looseOwnerKey('DOE-JANE'));
    // The fallback is a parcel with no row in the export, not a blank city field.
    expect(UNKNOWN_PARCELS_SQL).toBe('COUNT(CASE WHEN p.parcel_id IS NULL THEN 1 END)');
    expect(ownerNameHidden('DOE JANE', { hiddenParcels: 0, unknownParcels: 1 })).toBe(true);
    expect(ownerNameHidden('EXAMPLE REALTY LLC', { hiddenParcels: 0, unknownParcels: 1 })).toBe(false);
    expect(read('src/components/records/FactsStrip.astro')).toContain('{!ownerHidden && showMailingAddress(current.owner) && (');
    expect(read('src/lib/records/ownerList.ts')).toContain('ownerNameHidden');
    expect(CONDOMINIUM_COPY).toContain('No single owner of record is shown.');
    expect(page).toContain('<strong>Owner of record:</strong> Shown as the city publishes it, with the exceptions below.');
    expect(page).toContain(`we show "${INDIVIDUAL_OWNER_LABEL}" instead of the name, with no mailing address.`);
    expect(page).toContain('We then hide that name, and names that closely match it, wherever the site shows owners of record.');
    expect(page).toContain('Some parcels are missing from the city data we use for this rule. For those, we hide any owner name that does not read as a business.');
    expect(page).toContain('A condominium building shows no single owner.');
    expect(page).not.toContain('everywhere on the site');
  });

  it('describes the mailing address and addressee-line rules', () => {
    expect(showMailingAddress('DOE JANE')).toBe(false);
    expect(showMailingAddress('DOE JOHN TR')).toBe(false);
    expect(showMailingAddress('DOE FAMILY TR')).toBe(true);
    expect(showMailingAddress('EXAMPLE REALTY LLC')).toBe(true);
    const withPersonAddressee = {
      mailAddressee: 'C/O DOE JANE',
      mailStreet: '1 EXAMPLE ST',
      mailCity: 'BOSTON',
      mailState: 'MA',
      mailZip: '02100',
    } as unknown as AssessmentPayload;
    expect(mailingAddressLine(withPersonAddressee)).toBe('1 EXAMPLE ST, BOSTON, MA 02100');
    expect(page).toContain("When the owner's name reads as a person's, we do not show the tax mailing address.");
    expect(page).toContain('We do show it for a business or a trust, including a family trust, unless the owner-occupant rule above hides the owner.');
    expect(page).toContain('When the addressee line of a mailing address does not read as a business name, such as a care-of line naming a person, we leave that line out and show the street, city, state and ZIP.');
  });
});

describe('privacy page: retention and rights', () => {
  it('says how long things are kept', () => {
    expect(read('migrations/0013_audit_logs.sql')).toContain('Immutable: INSERT-only, no UPDATE/DELETE');
    const deletesAudit = ['src', 'workers', 'scripts'].flatMap(sourceFiles).filter((file) => /DELETE FROM audit_logs/.test(read(file)));
    expect(deletesAudit).toEqual([]);
    expect(read('migrations/AGENTS.md')).toContain('npx wrangler d1 export ratemyplace-db --remote --table audit_logs');
    expect(page).toContain('<li>Rate-limit entries made from your IP address or account expire within an hour.</li>');
    expect(page).toContain("<li>Proof-of-tenancy files are deleted after the moderator's decision. If that delete fails, the file stays in private storage until the review is deleted.</li>");
    expect(page).toContain('<li>Everything else stays until it is deleted, or until your account is deleted.</li>');
    expect(page).toContain('<li>Our admin audit log is kept permanently.</li>');
    expect(page).toContain('<li>Our database backups can hold deleted data for a limited time.</li>');
  });

  it('says account deletion is done by hand and the audit log keeps a short record', () => {
    // No route deletes an account; it is a hand job on request.
    const deletesUsers = ['src', 'workers', 'scripts'].flatMap(sourceFiles).filter((file) => /DELETE FROM users/.test(read(file)));
    expect(deletesUsers).toEqual([]);
    expect(page).toContain('You can ask us to delete your account and your reviews at any time by contacting us. We do this by hand, and our audit log keeps a short record of each deleted review, as described above.');
    expect(page).toContain('You can also ask us for a copy of the data we hold about you.');
  });
});

describe('privacy page: house style', () => {
  it('has no em dashes or exclamation points in its copy', () => {
    const copy = page.replace(/^---.*?---/, '').replace(/<!--.*?-->/g, '');
    expect(copy).not.toContain('\u2014');
    expect(copy).not.toMatch(/![^=]/);
  });

  it('writes every heading in sentence case', () => {
    const headings = [...rawPage.matchAll(/<h[12][^>]*>([^<]+)<\/h[12]>/g)].map((match) => match[1].trim());
    expect(headings).toEqual([
      'Privacy policy',
      'Information we collect',
      'How we protect your privacy',
      'How we use your information',
      'IP addresses',
      'Services that receive data',
      'Cookies',
      'Public records',
      'How long we keep things',
      'Your rights',
      'Contact',
    ]);
    expect(page).toContain('covered under Public records below');
  });
});
