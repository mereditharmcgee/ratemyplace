import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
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
import type { SendBackReason } from '../sendBackReasons';
import { validateDisplayName } from '../userSettings';

/**
 * The privacy page makes claims about what the code stores. Each test pairs a claim with the
 * code that makes it true, so a change to one side fails here until the other side follows.
 *
 * The keyed-hash claim is true only once rate limit keys are stored as a digest
 * (`rateLimitKeys.test.ts` covers that side), so this page ships with or after that change.
 *
 * A few sentences depend on the owner's wording slots (`ownerSlots.ts`) and render only while
 * true (`privacyPageSlots.ts`). The source holds both forms of each; the last describe block
 * renders the page with the slots empty, written, and as they are now.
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
    for (const route of [
      'src/pages/api/auth/signin.ts',
      'src/pages/api/auth/signup.ts',
      'src/pages/api/auth/forgot-password.ts',
      'src/pages/api/auth/reset-password.ts',
      'src/pages/api/contact.ts',
      'src/pages/api/disputes.ts',
      'src/pages/api/bug-reports.ts',
      'src/pages/api/records/corrections.ts',
      'src/pages/api/records/request.ts',
      'src/pages/api/search/autocomplete.ts',
    ]) {
      expect(read(route), route).toContain('checkRateLimit(');
    }
    expect(read('src/pages/search.astro')).not.toContain('checkRateLimit');
    expect(page).toContain('Our rate limits protect sign-in, search suggestions and most of the other forms you can use without an account from floods.');
    expect(page).toContain('They also cover a few signed-in actions, such as submitting a review.');
    expect(page).not.toContain('public forms');
  });

  it('names the audit log as the one place a full IP address is kept', () => {
    expect(read('src/lib/audit.ts')).toContain('admin_ip');
    expect(page).toContain('The one place we keep a full IP address is our admin audit log');
    expect(page).toContain('the IP address of the moderation team member who made each change');
  });

  it('names who else sees an IP address, and where Turnstile runs', () => {
    const reviews = read('src/pages/api/reviews.ts');
    expect(reviews).toContain('verifyTurnstile(');
    expect(reviews).toContain('getClientIP(context)');
    for (const route of ['src/pages/api/auth/signin.ts', 'src/pages/api/auth/signup.ts', 'src/pages/api/contact.ts', 'src/pages/api/disputes.ts', 'src/pages/api/bug-reports.ts', 'src/pages/api/records/corrections.ts', 'src/pages/api/records/request.ts']) {
      expect(read(route), route).toContain('verifyTurnstile(');
    }
    // "Most": the reset-password form is used without an account and has no Turnstile.
    expect(read('src/pages/api/auth/reset-password.ts')).not.toContain('verifyTurnstile(');
    // The script loads with the records panel, before any form there is used.
    expect(read('src/components/BuildingRecords.astro')).toContain('<script is:inline src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>');
    expect(read('src/components/layout/BaseLayout.astro')).toContain('fonts.googleapis.com');
    expect(page).toContain('Cloudflare, which runs the site, sees your IP address on every visit.');
    expect(page).toContain('Its bot check, Turnstile, also sees it on sign-in and most other forms you can use without an account, on the form for writing a review, and on building pages that show city records.');
    expect(page).toContain('Its bot check, Turnstile, runs on sign-in and most other forms you can use without an account, on the form for writing a review, and on building pages that show city records. Turnstile sees your IP address.');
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

  it('lists sign-in sessions among what is stored, and says signed in', () => {
    const schema = read('migrations/0001_initial.sql');
    expect(schema).toContain('CREATE TABLE IF NOT EXISTS sessions');
    expect(schema).toContain('expires_at INTEGER NOT NULL');
    expect(page).toContain('Here are the main things we store so the site can work.');
    expect(page).not.toContain('We keep what the site needs to work.');
    expect(page).toContain('<strong>Signing in:</strong> A session record with your account and when it expires, so you stay signed in.');
    expect(page).toContain('We use essential cookies to keep you signed in and maintain your session.');
    expect(page).not.toMatch(/logged in/i);
  });

  it('names the Google account ID among what Google shares', () => {
    expect(read('src/pages/api/auth/google/callback.ts')).toContain('googleUser.sub');
    expect(page).toContain('Google shares your email address, name, profile photo link and Google account ID with us.');
  });

  it('says Google sign-in links an existing account with the same email address and confirms it', () => {
    const callback = read('src/pages/api/auth/google/callback.ts');
    expect(callback).toContain("'SELECT id, email, google_id FROM users WHERE email = ?'");
    expect(callback).toContain('UPDATE users SET google_id = ?, name = COALESCE(name, ?), avatar_url = COALESCE(avatar_url, ?), email_verified = 1 WHERE id = ?');
    expect(page).toContain('If you already have an account with that email address, we link the two and mark your email address as confirmed. A name you already set is kept.');
  });

  it('says a Google-linked account must contact us to change its email address, and settings and the API agree', () => {
    const googleText = 'You signed in with Google, so your email address cannot be changed here. Contact us to change it.';
    const api = read('src/pages/api/user/email.ts');
    expect(api).toContain('dbUser.google_id !== null');
    expect(api).toContain(`'${googleText}'`);
    // The callback never writes a changed Google email back, so changing it at Google does nothing here.
    expect(read('src/pages/api/auth/google/callback.ts')).not.toMatch(/UPDATE users SET[^']*\bemail\s*=/);
    const settings = read('src/components/profile/SettingsTab.tsx').replace(/\s+/g, ' ');
    expect(settings).toContain(
      `You signed in with Google, so your email address cannot be changed here.{' '} <a href="/contact" className="text-teal-700 underline hover:text-teal-800">Contact us</a> to change it.`,
    );
    expect(page).toContain('You can change your email address there too. If you have signed in with Google, contact us to change it.');
  });

  it('says Google users can ask us to change or remove the photo link, which settings cannot change', () => {
    expect(read('src/pages/api/auth/google/callback.ts')).toContain('googleUser.picture');
    expect(read('src/components/profile/SettingsTab.tsx')).not.toMatch(/avatar/i);
    expect(read('src/pages/api/user/profile.ts')).not.toMatch(/avatar/i);
    expect(page).toContain('You can also contact us to change or remove the profile photo link we got from Google.');
  });

  it('calls the account name "your name" everywhere settings uses it', () => {
    const settings = read('src/components/profile/SettingsTab.tsx');
    expect(settings).toContain('Your name (never shown on your reviews)');
    expect(settings).toContain('Your reviews stay anonymous either way. You can leave this blank.');
    expect(settings).toContain("'Name saved.'");
    expect(settings).toContain("'Your name could not be saved.'");
    expect(settings).not.toMatch(/display name/i);
    expect(settings).not.toContain('Leave blank to remain anonymous');
    expect(validateDisplayName('a'.repeat(51)).error).toBe('Your name must be 50 characters or fewer');
    expect(page).toContain('and your name, if you add one.');
    expect(page).not.toMatch(/display name/i);
  });

  it('writes every settings heading, label and button in sentence case', () => {
    const settings = read('src/components/profile/SettingsTab.tsx');
    for (const text of ['Notification preferences', 'Change password', 'Set password', 'Current password', 'New password', 'Email address', 'New email address', 'Save name', 'Save preferences', 'Change email address']) {
      expect(settings, text).toContain(text);
    }
    expect(settings).not.toMatch(/'(Save Name|Save Preferences|Change Password|Set Password|New Password|Change Email)'|Notification Preferences<|Email Address<|Current Password\r?\n|New Email Address\r?\n/);
    // Failure messages read as what could not be done, and the email address is called that.
    expect(settings).not.toMatch(/'Failed to /);
    expect(settings).toContain("'Your preferences could not be saved.'");
    expect(settings).toContain("'Your password could not be changed.'");
    expect(settings).toContain("'Email address changed.'");
    expect(settings).toContain("'Your email address could not be changed.'");
    expect(read('src/pages/api/user/email.ts')).toContain("message: 'Email address changed. To confirm it, reload this page and choose Send Verification Email.'");
    expect(read('src/components/profile/PostSubmitVerification.tsx')).not.toContain('Verify Now');
  });

  it('says the account name and email never appear publicly, and who on the team sees the author', () => {
    expect(read('src/pages/api/admin/reviews/index.ts')).toContain('u.email as user_email');
    const pending = read('src/pages/api/admin/pending-verifications.ts');
    expect(pending).toContain('u.email as user_email');
    expect(pending).toContain('JOIN users u ON vi.user_id = u.id');
    expect(page).toContain('Your name and email address are never shown publicly with your reviews.');
    expect(page).toContain('Our moderation team can see which account wrote each review and who uploaded each proof-of-tenancy document.');
    expect(page).toContain('What you write can still point to you, so leave out the details the review form lists.');
    expect(page).not.toContain('identity are never displayed');
  });

  it('calls account emails email-address emails, not street-address ones', () => {
    expect(page).toContain('When we email you a link to confirm your email address or reset your password');
    expect(page).toContain('That includes account emails, such as the ones to confirm your email address or reset your password.');
    expect(page).not.toContain('confirm your address');
    expect(page).not.toContain('confirming your');
  });

  it('replaces the secure-storage promise with what the code does', () => {
    expect(read('src/lib/password.ts')).toContain('PBKDF2');
    expect(page).not.toContain('stored securely');
    expect(page).toContain(
      'We take steps to protect your data. For example, we store passwords only as hashes, and on the site we show your private details only to you and our moderation team. No online service can promise perfect security.',
    );
  });
});

describe('privacy page: what a review stores and shows', () => {
  it('says the landlord or manager name a reviewer types is not on the review, but can link a public profile', () => {
    const card = read('src/components/reviews/ReviewCard.astro');
    expect(card).not.toContain('landlord_name');
    expect(card).not.toContain('property_manager_name');
    expect(read('src/components/reviews/form-steps/AdditionalStep.tsx')).toContain("It won't be shown publicly on your review.");
    const panel = read('src/components/admin/LandlordLinkPanel.tsx');
    expect(panel).toContain('/** What the tenant typed. */');
    expect(panel).toContain('Tenant named landlord');
    expect(page).toContain('The landlord or manager name you type is not shown on your review.');
    expect(panel).toContain("useState<'select' | 'create'>('select')");
    expect(page).toContain('Our moderation team can use it to link the building to a public landlord or manager profile, or to create one under that name.');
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
    // One checkbox and one column cover both eviction threats and retaliation.
    expect(read('src/components/reviews/form-steps/AdditionalStep.tsx')).toContain('Eviction threats or retaliation');
    expect(page).toContain('whether you faced eviction threats or retaliation');
    expect(page).toContain(
      'Reviews show all of these except the answer about eviction threats or retaliation, which only you and our moderation team see. On small buildings, reviews leave out the voucher answer too.',
    );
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

  it('says a review that is not approved keeps its moderator notes, shown on the profile and in the email', () => {
    const route = read('src/pages/api/admin/reviews/[id].ts');
    // Notes are optional on the decision, so the page says "if a moderator adds notes".
    expect(route).toContain('if (moderation_notes !== undefined) {');
    expect(route).toContain("updates.push('moderation_notes = ?');");
    expect(route).toContain('moderation_notes ?? null');
    expect(functionBody(read('src/lib/email.ts'), 'sendReviewRejectedEmail')).toContain('${escapeHtml(rejectionReason)}');
    expect(read('src/components/profile/ReviewListItem.tsx')).toContain("{review.moderation_notes || 'No reason provided'}");
    expect(page).toContain(
      '<strong>Reviews that are not approved:</strong> If a moderator adds notes when they do not approve a review, we store them with it. We show them to you on your profile, and include them in our email about it unless you have turned off "Email me when my review status changes".',
    );
  });

  it('says saving a building asks for its records and keeps it on the refresh, and adding one makes a public page', () => {
    const save = read('src/pages/api/buildings/[id]/save.ts');
    expect(save).toContain("if ((await recordsRequestState(db, buildingId)) === 'never_pulled') {");
    expect(save).toContain("await enqueue(db, { buildingId, reason: 'follower'");
    expect(read('src/lib/records/queue.ts')).toContain("'UNION SELECT building_id FROM saved_buildings ' +");
    const create = read('src/pages/api/buildings.ts');
    const insert = create.slice(create.indexOf('INSERT INTO buildings ('), create.indexOf(') VALUES', create.indexOf('INSERT INTO buildings (')));
    expect(insert).not.toMatch(/user|creat/i);
    expect(page).toContain('Saving a building in Boston can also ask the city for its records, if no one has asked for them yet, and keeps it on our regular records refresh.');
    expect(page).toContain('If you add a building that is not listed yet, we create a public page for that address. The page is not linked to you.');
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

  it('says a redaction hides words or a whole answer, keeps the review as written, and keeps a private copy', () => {
    const create = functionBody(moderation, 'createRedaction');
    expect(create).toContain('INSERT INTO review_redactions');
    expect(create).toContain('original_text');
    expect(create).not.toContain('UPDATE reviews');
    expect(read('src/components/reviews/ReviewCard.astro')).toContain('const review = ensureRedacted(Astro.props.review);');
    expect(functionBody(moderation, 'undoRedaction')).toContain('UPDATE review_redactions SET undone_at = unixepoch()');
    const fields = read('src/lib/redactionFields.ts');
    expect(fields).toContain("'rent_amount',");
    expect(fields).toContain("'tenancy_dates',");
    expect(fields).toContain('The scores, issue flags, recommend answer and lighting answer are not redactable');
    const migration = read('migrations/0043_review_redactions_and_revisions.sql');
    const redactions = migration.slice(migration.indexOf('CREATE TABLE IF NOT EXISTS review_redactions'), migration.indexOf('CREATE TABLE IF NOT EXISTS review_revisions'));
    expect(redactions).toContain('review_id TEXT NOT NULL REFERENCES reviews(id) ON DELETE CASCADE');
    expect(redactions).toContain('original_text TEXT NOT NULL');
    expect(page).toContain('a moderator can hide those words, or a whole answer such as your rent or move-in dates, from the public version. Readers see a marker in its place.');
    expect(page).toContain('Ratings and some yes or no answers, such as those about pests, heat, water, deposits and lighting, cannot be hidden.');
    expect(page).toContain('The review stays stored as you wrote it, so the change can be undone.');
    expect(page).toContain("We also keep a private copy of the hidden words, with the moderator's note, until the review is deleted. Only our moderation team can see it.");
  });

  it('says the redaction entry holds the note but no hidden words, and what a deleted review leaves', () => {
    const create = functionBody(moderation, 'createRedaction');
    expect(create).toContain("actionType: 'review_redacted'");
    expect(create).toContain('newValue: { redactionId: row.id, field: request.field, kind: request.kind, start, end, length: original.length }');
    expect(create).toContain('notes: note ?? undefined');
    expect(read('src/lib/redactionFields.ts')).toContain("export const REDACTION_TEXT_FIELDS = ['review_title', 'review_text', 'comments'] as const;");
    expect(read('src/pages/api/admin/reviews/[id].ts')).toContain(
      'oldValue: { status: review.status, userId: review.user_id, buildingId: review.building_id, title: review.review_title, score: review.overall_score }',
    );
    expect(read('src/pages/api/admin/buildings/[id].ts')).toContain('oldValue: { address: building.address, reviewsDeleted: reviewCount?.count || 0 }');
    expect(page).toContain("When part of a review is hidden, the log entry for that change records which part and the moderator's note, but not the hidden words.");
    expect(page).toContain(
      'When we delete a single review with our admin tools, the log keeps its score, its status, its building, the account it came from and its title as you wrote it, including any words a moderator had hidden from the title.',
    );
    expect(page).toContain('When we delete a whole building, the log keeps its address and how many reviews went with it. Earlier log entries about those reviews also stay.');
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
    expect(page).toContain('When someone on our moderation team approves, does not approve or sends back a review, hides part of a review');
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
    const item = read('src/components/profile/ReviewListItem.tsx');
    expect(item).toContain('{review.sent_back_note}');
    // The reason shows only as its owner-written description, so the page says so only once it is written.
    expect(item).toContain('SEND_BACK_REASON_DESCRIPTIONS[review.sent_back_reason]');
    expect(page).toContain('A moderator can send a review back to you to edit, with a reason and sometimes a note. The review comes off the site.');
    expect(page).toContain('If you edit it and send it again, it goes back on the site once a moderator approves it.');
    // The three forms render by slot state; the last describe block renders each.
    expect(page).toContain(
      "{slots.sendBackReasonInNotifications ? 'We store the reason and any note, and show them to you on your profile and in your Notifications tab. A copy stays in your notifications and in our audit log, even after you send the review again.' : slots.sendBackReasonOnProfile ? 'We store the reason and any note, and show them to you on your profile. We keep a copy of both with the notification we add for you, and in our audit log, even after you send the review again.' : 'We store the reason and any note, and show you the note on your profile. We keep a copy of both with the notification we add for you, and in our audit log, even after you send the review again.'}",
    );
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

  it('says the review-status emails go only when the setting is on, and names the send-back email only once it is written', () => {
    expect(read('src/pages/api/admin/reviews/[id].ts')).toContain("status === 'rejected' && wantsReviewStatusEmail(");
    expect(read('src/pages/api/admin/verification/[id].ts')).toContain('sendVerificationRejectedEmail(');
    expect(read('src/pages/api/admin/verification/[id].ts')).toContain('wantsReviewStatusEmail(');
    const sendBack = read('src/pages/api/admin/reviews/[id]/send-back.ts');
    expect(sendBack).toContain('if (author.email && wantsReviewStatusEmail(author.notificationOptIn)) {');
    expect(sendBack).toContain('if (sendBackEmailWritten()) {');
    expect(sendBack).toContain('sendReviewSentBackEmail(');
    expect(page).toContain(
      "{slots.sendBackEmail ? 'It also includes an email if your review is not approved or is sent back to you to edit, and one if we cannot verify your tenancy with the document you sent.' : 'It also includes an email if your review is not approved, and one if we cannot verify your tenancy with the document you sent.'}",
    );
    expect(page).toContain('We send those emails only if you have not turned off "Email me when my review status changes".');
  });

  it('describes the contact form alert as it is sent', () => {
    expect(read('src/pages/api/contact.ts')).toContain('message.length > 200 ? message.slice(0, 200)');
    const contactAlert = functionBody(read('src/lib/email.ts'), 'sendContactNotificationEmail');
    for (const label of ['<strong>Name:</strong>', '<strong>Email:</strong>', '<strong>Category:</strong>']) expect(contactAlert).toContain(label);
    expect(page).toContain('When you use the contact form, we also email ourselves your name, email address, topic and the first 200 characters of your message.');
  });

  it('lists the team alert emails, when an edit sends one, the caps, and what they carry', () => {
    const alerts: Array<[string, string]> = [
      ['src/pages/api/reviews.ts', "kind: 'review_submitted'"],
      ['src/pages/api/reviews/[id].ts', "kind: 'review_edited'"],
      ['src/pages/api/disputes.ts', "kind: 'dispute'"],
      ['src/pages/api/verification/upload.ts', "kind: 'verification_upload'"],
      ['src/pages/api/records/corrections.ts', "kind: 'record_correction'"],
      ['src/pages/api/bug-reports.ts', "kind: 'bug_report', buildingId: null"],
    ];
    for (const [route, kind] of alerts) expect(read(route)).toContain(`queueOwnerNotice(context, { ${kind}`);
    // An edit alerts only when the review was not already waiting for moderation.
    expect(read('src/pages/api/reviews/[id].ts').replace(/\s+/g, ' ')).toContain("if (existing.status !== 'pending') { queueOwnerNotice(context, { kind: 'review_edited'");
    const notify = read('src/lib/ownerNotify.ts');
    expect(notify).toContain("endpoint: 'owner-notice-hour', max: OWNER_NOTICE_PER_KIND_HOURLY, windowSeconds: 3600");
    expect(notify).toContain("endpoint: 'owner-notice-day', max: OWNER_NOTICE_PER_KIND_DAILY, windowSeconds: 86400");
    const notice = functionBody(read('src/lib/email.ts'), 'sendOwnerNoticeEmail');
    expect(notice).toContain('Building: ');
    expect(notice).toContain('Received: ${received}');
    expect(page).toContain(
      'A new review, an edit to a review we had already moderated, a dispute, a proof-of-tenancy upload, a record error report and a bug report also send our moderation team an email alert, up to hourly and daily limits.',
    );
    expect(page).toContain("The alert gives the building's address, when there is one, and the time it arrived.");
    expect(page).toContain('the contact form alerts and the team alert emails are kept with Google.');
  });

  it('describes the failed-email code as a short code anyone with the address could match, and logged', () => {
    expect(read('src/lib/runtime.ts')).toContain('return encodeHexLowerCase(bytes).slice(0, 8);');
    // Unkeyed: the same address always gives the same code.
    expect(recipientHash('someone@example.com')).toHaveLength(8);
    expect(recipientHash('Someone@Example.com')).toBe(recipientHash('someone@example.com'));
    expect(read('src/lib/emailHealth.ts')).toContain('recipient_hash: record.recipientHash,');
    expect(page).toContain('we keep a short code made from the email address instead of the address itself, so we can spot repeated failures.');
    expect(page).toContain('Someone who already knows an address could match it to the code. We also write the code to our server logs.');
    expect(page).not.toContain('scrambled code');
  });

  it('says where mail to our addresses goes, without the Cloudflare forwarding claim', () => {
    expect(read('src/lib/email.ts')).toContain('Google Workspace');
    expect(page).toContain('Email sent to an @ratemyplace.org address goes to our team inbox. That inbox is Gmail');
    expect(page).not.toContain('which forwards it to our inbox');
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

  it('says a failed delete can leave the file, and the review or building delete retries at best', () => {
    const route = read('src/pages/api/admin/verification/[id].ts');
    expect(route).toContain('const deleted = await deleteVerificationImage(bucket, verification.r2_key);');
    expect(route).toContain("logError('verification_document_delete_failed', {");
    expect(read('src/pages/api/admin/reviews/[id].ts')).toContain('await removeVerificationFiles(');
    expect(read('src/pages/api/admin/buildings/[id].ts')).toContain('await removeVerificationFiles(');
    expect(read('src/pages/api/admin/buildings/[id].ts')).toContain('A failed file delete is');
    // The retry runs only in the admin review and building deletes, never for a hand account delete.
    const callers = ['src/pages', 'src/lib', 'workers', 'scripts'].flatMap(sourceFiles).filter((file) => read(file).includes('removeVerificationFiles(')).sort();
    expect(callers).toEqual(['src/lib/verificationFiles.ts', 'src/pages/api/admin/buildings/[id].ts', 'src/pages/api/admin/reviews/[id].ts']);
    const retry = 'If that delete fails, the file can stay in private storage. We try to delete it again if we delete the review or its building with our admin tools, but that can fail too.';
    expect(page).toContain(`We delete the file once they do. ${retry}`);
    expect(page).toContain(`<li>Proof-of-tenancy files are deleted after the moderator's decision. ${retry}</li>`);
    expect(page).not.toContain('until the review is deleted.</li>');
  });

  it('lists what the decision record keeps', () => {
    const schema = read('migrations/0007_verification_and_admin.sql');
    for (const column of ['content_type TEXT NOT NULL', 'size_bytes INTEGER NOT NULL', 'uploaded_at INTEGER', 'reviewed_at INTEGER', 'reviewed_by TEXT', 'rejection_reason TEXT']) {
      expect(schema).toContain(column);
    }
    const route = read('src/pages/api/admin/verification/[id].ts');
    expect(route).toContain("SET status = 'approved', reviewed_at = ?, reviewed_by = ?, filename = ''");
    expect(route).toContain("SET status = 'rejected', reviewed_at = ?, reviewed_by = ?, rejection_reason = ?, filename = ''");
    expect(route).toContain('notes: reason ?? undefined,');
    expect(read('src/pages/api/reviews/user.ts')).toContain("CASE WHEN latest_vi.status = 'rejected' THEN latest_vi.rejection_reason END as verification_rejection_reason");
    expect(read('src/components/profile/ReviewListItem.tsx')).toContain('{verification.reason}');
    expect(page).toContain(
      "We keep a record of the decision, linked to your review and account: the file's type and size, when you sent it and when we decided, who decided, and any reason we gave for not accepting it. The record does not include the file's name or the file itself.",
    );
    expect(page).toContain('We show you that reason on your profile, and it is also kept in our audit log.');
  });

  it('says an accepted document puts the "Residency verified" badge on the review', () => {
    expect(read('src/pages/api/admin/verification/[id].ts')).toContain('SET is_verified = 1, verified_at = ?, verified_by = ?');
    expect(read('src/components/reviews/ReviewCard.astro')).toContain('{review.is_verified === 1 && <VerifiedBadge size="sm" />}');
    const badge = read('src/components/ui/VerifiedBadge.astro');
    expect(badge).toContain("const { size = 'md', showText = true } = Astro.props;");
    expect(badge).toContain('Residency verified</span>');
    expect(page).toContain('If we accept the document, your review shows a "Residency verified" badge to readers.');
    expect(page).not.toContain('a Verified badge');
  });

  it('calls the badge "Residency verified" on the tenant screens, notification and email too', () => {
    expect(EVENT_MESSAGES.verification_approved('X')).toContain('Your review now has a Residency verified badge.');
    expect(functionBody(read('src/lib/email.ts'), 'sendVerificationRejectedEmail')).toContain('It just does not have the Residency verified badge yet.');
    expect(read('src/components/profile/PostSubmitVerification.tsx')).toContain('Verified reviews show a Residency verified badge.');
    expect(read('src/lib/verificationNotice.ts')).toContain("prompt: 'Verify your tenancy to add a Residency verified badge to this review',");
    expect(read('src/components/profile/VerificationModal.tsx')).toContain('to get a Residency verified badge on your review.');
    for (const file of ['src/lib/notifications.ts', 'src/lib/email.ts', 'src/components/profile/PostSubmitVerification.tsx', 'src/lib/verificationNotice.ts', 'src/components/profile/VerificationModal.tsx']) {
      expect(read(file), file).not.toMatch(/trust badge|the Verified badge|a Verified badge|a verified badge/);
    }
  });

  it('says every view on the site is logged first, and the document does not open without it', () => {
    const route = read('src/pages/api/admin/verification/[id].ts');
    expect(route).toContain("actionType: 'verification_viewed'");
    expect(route).toContain('const logged = await tryCreateAuditLog(db, {');
    expect(route).toContain('if (!logged) {');
    expect(page).toContain('Each time someone on our moderation team opens the file on the site, our audit log records who opened it and when. If that record cannot be written, the file does not open.');
    expect(page).toContain('The log also records each time someone on our moderation team opens a proof-of-tenancy document on the site.');
  });

  it('confirms an upload in plain words, naming the moderation team', () => {
    const confirmation = 'Verification submitted. Our moderation team will review your document shortly.';
    const prompt = read('src/components/profile/PostSubmitVerification.tsx');
    expect(prompt).toContain(confirmation);
    expect(prompt).not.toContain('Verification submitted!');
    expect(read('src/pages/api/verification/upload.ts')).toContain(`message: '${confirmation}'`);
  });
});

describe('privacy page: other stored items', () => {
  it('says a signed-in bug report shows the team the account email', () => {
    const list = read('src/pages/api/admin/bug-reports/index.ts');
    expect(list).toContain('u.email as user_email');
    expect(list).toContain('LEFT JOIN users u ON b.user_id = u.id');
    expect(page).toContain("If you are signed in, the report is linked to your account, and our moderation team can see your account's email address with it.");
  });

  it('says the map asks for location when it opens, sends only the visible area, and the result can be cached', () => {
    const map = read('src/components/BuildingMap.tsx');
    expect(map).toContain('navigator.geolocation.getCurrentPosition(');
    expect(map).toContain('north: String(ne.lat())');
    const api = read('src/pages/api/buildings/map.ts');
    expect(api).not.toMatch(/INSERT|UPDATE/);
    expect(api).toContain("'Cache-Control': 'public, max-age=300'");
    expect(page).toContain('When the map opens, it asks your browser for your location.');
    expect(page).toContain('Our site sends the edges of the area on screen to our server to find the buildings in it.');
    expect(page).toContain('We do not store your location or the area you looked at in our database. Your browser, and services between you and our site, can keep a copy of the result for an area. They can reuse it for up to five minutes.');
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

  it('describes the owner-occupant rule, close matches, where it applies, the missing-parcel fallback and condominiums', () => {
    const flags = read('dashboard/pipeline/privacy_flags.py');
    expect(flags).toContain('return r.OWN_OCC.eq("Y") & small_building(r)');
    expect(INDIVIDUAL_OWNER_LABEL).toBe('Individual owner');
    expect(ownerNameHidden('DOE JANE', { hiddenParcels: 1, unknownParcels: 0 })).toBe(true);
    expect(looseOwnerKey('DOE JANE M')).toBe(looseOwnerKey('DOE-JANE'));
    // The fallback is a parcel with no row in the export, not a blank city field.
    expect(UNKNOWN_PARCELS_SQL).toBe('COUNT(CASE WHEN p.parcel_id IS NULL THEN 1 END)');
    expect(ownerNameHidden('DOE JANE', { hiddenParcels: 0, unknownParcels: 1 })).toBe(true);
    expect(ownerNameHidden('EXAMPLE REALTY LLC', { hiddenParcels: 0, unknownParcels: 1 })).toBe(false);
    // The three places this site shows owners of record all go through the rule.
    expect(read('src/components/records/FactsStrip.astro')).toContain('{!ownerHidden && showMailingAddress(current.owner) && (');
    expect(read('src/components/BuildingRecords.astro')).toContain('ownerHidden={owner.hidden}');
    expect(read('src/lib/records/ownerList.ts')).toContain('ownerNameHidden');
    expect(read('src/pages/owner-of-record.astro')).toContain("import { loadOwnerList } from '../lib/records/ownerList';");
    expect(read('src/pages/search.astro')).toContain("import { searchOwnerNames, type OwnerNameMatch } from '../lib/records/ownerList';");
    expect(CONDOMINIUM_COPY).toContain('No single owner of record is shown.');
    expect(page).toContain('<strong>Owner of record:</strong> Shown as the city publishes it, with the exceptions below.');
    expect(page).toContain(`we show "${INDIVIDUAL_OWNER_LABEL}" instead of the name, with no mailing address.`);
    expect(page).toContain('We then hide that name, and names that closely match it, wherever our building pages, owner-of-record lists and search results show owners of record.');
    expect(page).toContain('Some parcels are missing from the city data we use for this rule. For those, we hide any owner name that does not read as a business.');
    expect(page).toContain('A condominium building shows no single owner.');
    expect(page).not.toContain('everywhere on the site');
    expect(page).not.toContain('wherever the site shows owners of record');
  });

  it('says the data dashboard is a separate site with its own rules', () => {
    for (const layout of ['src/components/layout/Header.astro', 'src/components/layout/Footer.astro']) {
      expect(read(layout), layout).toContain('href="https://data.ratemyplace.org"');
    }
    expect(page).toContain("<strong>Boston housing records:</strong> Our data dashboard, linked in the site's header and footer, is a separate site. It shows owner-of-record names under its own rules.");
  });

  it('describes the mailing address and addressee-line rules, and the street-line gap', () => {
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
    // Only the addressee line is checked; a name inside the street line prints as the city wrote it.
    const nameInStreet = { ...withPersonAddressee, mailAddressee: null, mailStreet: '1 EXAMPLE ST C/O DOE JANE' } as unknown as AssessmentPayload;
    expect(mailingAddressLine(nameInStreet)).toContain('C/O DOE JANE');
    expect(page).toContain("When the owner's name reads as a person's, we do not show the tax mailing address.");
    expect(page).toContain('We do show it for a business or a trust, including a family trust, unless the owner-occupant rule above hides the owner.');
    expect(page).toContain('When the addressee line of a mailing address does not read as a business name, such as a care-of line naming a person, we leave that line out and show the street, city, state and ZIP.');
    expect(page).toContain('A name the city wrote into the street line itself can still show.');
  });
});

describe('privacy page: retention and rights', () => {
  it('says how long things are kept, with the exceptions before the catch-all', () => {
    expect(read('migrations/0013_audit_logs.sql')).toContain('Immutable: INSERT-only, no UPDATE/DELETE');
    const deletesAudit = ['src', 'workers', 'scripts'].flatMap(sourceFiles).filter((file) => /DELETE FROM audit_logs/.test(read(file)));
    expect(deletesAudit).toEqual([]);
    expect(read('migrations/AGENTS.md')).toContain('npx wrangler d1 export ratemyplace-db --remote --table audit_logs');
    const retention = page.slice(page.indexOf('How long we keep things'), page.indexOf('Your rights'));
    const items = [...retention.matchAll(/<li>(.*?)<\/li>/g)].map((match) => match[1]);
    expect(items).toHaveLength(5);
    expect(items[0]).toBe('Rate-limit entries made from your IP address or account expire within an hour.');
    expect(items[1]).toMatch(/^Proof-of-tenancy files are deleted after the moderator's decision\./);
    expect(items[2]).toBe('Our admin audit log is kept permanently.');
    expect(items[3]).toBe('Our database backups can hold deleted data for a limited time.');
    expect(items[4]).toBe(
      'Everything else stays until we delete it, for example when you ask us to delete your account. Signing out deletes your session, and the one-time code in an email link is deleted once you use it. Deleting your account removes your reviews, notifications and saved buildings. It does not by itself remove bug reports, contact messages, disputes you filed, record error reports, any proof-of-tenancy file left in storage, or emails already sent. Ask us if you want those deleted too.',
    );
  });

  it('ties the account-deletion line to what cascades and what does not', () => {
    const cascade = 'REFERENCES users(id) ON DELETE CASCADE';
    const initial = read('migrations/0001_initial.sql');
    expect(initial.slice(initial.indexOf('CREATE TABLE IF NOT EXISTS reviews'))).toContain(cascade);
    expect(read('migrations/0023_saved_buildings.sql')).toContain(cascade);
    expect(read('migrations/0042_notifications_review_sent_back.sql')).toContain(`user_id TEXT NOT NULL ${cascade}`);
    expect(read('migrations/0020_contact_messages.sql')).not.toContain('user_id');
    const disputes = read('migrations/0012_disputes.sql');
    expect(disputes).toContain('landlord_email TEXT NOT NULL');
    expect(disputes).not.toMatch(/filed_by|user_id/);
    expect(read('migrations/0029_building_records.sql')).toContain('contact_email TEXT');
    // A signed-in bug report points at the account with no ON DELETE action, so a plain
    // account delete does not remove it.
    expect(read('migrations/0018_bug_reports.sql')).toMatch(/FOREIGN KEY \(user_id\) REFERENCES users\(id\)\s*$/m);
    expect(read('migrations/0018_bug_reports.sql')).not.toMatch(/ON DELETE/);
  });

  it('says signing out deletes the session and a used email-link code is deleted', () => {
    expect(read('src/pages/api/auth/signout.ts')).toContain('await lucia.invalidateSession(context.locals.session.id);');
    expect(read('src/pages/api/auth/verify-email.ts')).toContain("db.prepare('DELETE FROM verification_tokens WHERE user_id = ?').bind(result.userId)");
    expect(read('src/pages/api/auth/reset-password.ts')).toContain("'DELETE FROM password_reset_tokens WHERE token = ? AND expires_at > ?'");
    expect(page).toContain('Signing out deletes your session, and the one-time code in an email link is deleted once you use it.');
  });

  it('says account deletion is done by hand and the audit log keeps a short record of an admin-tool delete', () => {
    // No route deletes an account; it is a hand job on request.
    const deletesUsers = ['src', 'workers', 'scripts'].flatMap(sourceFiles).filter((file) => /DELETE FROM users/.test(read(file)));
    expect(deletesUsers).toEqual([]);
    expect(page).toContain('You can ask us to delete your account and your reviews at any time by <a href="/contact" class={linkClass}>contacting us</a>. We do this by hand.');
    expect(page).toContain('We do this by hand. Our audit log can keep a short record of each review we delete, as described above.');
    expect(page).not.toContain('removes what is linked to it');
    expect(page).toContain('You can also ask us for a copy of the data we hold about you.');
  });

  it('links the contact page and the privacy address', () => {
    expect(read('src/pages/contact.astro')).toContain('<BaseLayout');
    expect(page).toContain('<a href="mailto:privacy@ratemyplace.org" class={linkClass}>privacy@ratemyplace.org</a>');
    expect(rawPage).toContain("const linkClass = 'text-teal-700 underline hover:text-teal-800';");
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

  it('calls the team "our moderation team", on this page and the dispute and upload screens', () => {
    // "Our team inbox" is the shared mailbox, not a group of people.
    expect(page).not.toMatch(/\bour team\b(?! inbox)|admin team|\bAn admin\b/i);
    for (const file of ['src/components/disputes/DisputeForm.tsx', 'src/pages/dispute.astro', 'src/components/profile/PostSubmitVerification.tsx']) {
      const source = read(file);
      expect(source, file).not.toMatch(/admin team|\bAn admin will\b/);
      expect(source, file).toContain('Our moderation team will');
    }
  });
});

// Each test re-imports and renders the whole page after a module reset, which can pass
// five seconds on a loaded full run.
describe('privacy page: sentences that wait on the owner wording', { timeout: 30_000 }, () => {
  type Slots = typeof import('../ownerSlots');
  // The slots' own types are their literal values, so the overrides are typed as plain text.
  interface SlotValues {
    SEND_BACK_EMAIL_SUBJECT?: string;
    SEND_BACK_EMAIL_BODY?: string;
    SEND_BACK_NOTIFICATION?: string;
    SEND_BACK_REASON_DESCRIPTIONS?: Record<SendBackReason, string>;
  }
  const EMPTY: SlotValues = {
    SEND_BACK_EMAIL_SUBJECT: '',
    SEND_BACK_EMAIL_BODY: '',
    SEND_BACK_NOTIFICATION: '[SLOT]',
    SEND_BACK_REASON_DESCRIPTIONS: { names_person: '[SLOT]', health_other: '[SLOT]', identifies_you: '[SLOT]', slurs: '[SLOT]', accusation: '[SLOT]' },
  };
  // Fictional test copy, standing in for whatever the owner writes.
  const WRITTEN: SlotValues = {
    SEND_BACK_EMAIL_SUBJECT: 'Test subject',
    SEND_BACK_EMAIL_BODY: 'Test body about {address}.',
    SEND_BACK_NOTIFICATION: 'Test notice for {address}. {reason} {note}',
    SEND_BACK_REASON_DESCRIPTIONS: { names_person: 'Test one.', health_other: 'Test two.', identifies_you: 'Test three.', slurs: 'Test four.', accusation: 'Test five.' },
  };

  const SENT_BACK_EMAIL = 'It also includes an email if your review is not approved or is sent back to you to edit, and one if we cannot verify your tenancy with the document you sent.';
  const NO_SENT_BACK_EMAIL = 'It also includes an email if your review is not approved, and one if we cannot verify your tenancy with the document you sent.';
  // The three forms of the sent-back sentences, from everything written to nothing written.
  const SHOWN_EVERYWHERE = 'We store the reason and any note, and show them to you on your profile and in your Notifications tab. A copy stays in your notifications and in our audit log, even after you send the review again.';
  const SHOWN_ON_PROFILE = 'We store the reason and any note, and show them to you on your profile. We keep a copy of both with the notification we add for you, and in our audit log, even after you send the review again.';
  const NOTE_ONLY = 'We store the reason and any note, and show you the note on your profile. We keep a copy of both with the notification we add for you, and in our audit log, even after you send the review again.';

  /** The page's visible text, rendered with the slots as given (or the real ones for null). */
  async function render(slots: SlotValues | null): Promise<{ text: string; state: import('../privacyPageSlots').PrivacyPageSlots }> {
    vi.resetModules();
    if (slots) {
      vi.doMock('../ownerSlots', async (importOriginal) => ({ ...(await importOriginal<Slots>()), ...slots }));
    } else {
      vi.doUnmock('../ownerSlots');
    }
    const { experimental_AstroContainer: AstroContainer } = await import('astro/container');
    const { default: Page } = await import('../../pages/privacy.astro');
    const { privacyPageSlots } = await import('../privacyPageSlots');
    const container = await AstroContainer.create();
    const html = await container.renderToString(Page, {
      locals: { user: null, session: null } as unknown as App.Locals,
      request: new Request('https://ratemyplace.org/privacy'),
    });
    const main = document.createElement('div');
    main.innerHTML = html.match(/<main[^>]*>([\s\S]*?)<\/main>/)?.[1] ?? html;
    return { text: (main.textContent ?? '').replace(/\s+/g, ' '), state: privacyPageSlots() };
  }

  afterAll(() => {
    vi.doUnmock('../ownerSlots');
    vi.resetModules();
  });

  it('with the slots empty, says only what happens today', async () => {
    const { text, state } = await render(EMPTY);
    expect(state).toEqual({ sendBackEmail: false, sendBackReasonOnProfile: false, sendBackReasonInNotifications: false });
    expect(text).toContain(NO_SENT_BACK_EMAIL);
    expect(text).not.toContain(SENT_BACK_EMAIL);
    expect(text).toContain(NOTE_ONLY);
    expect(text).not.toContain(SHOWN_ON_PROFILE);
    expect(text).not.toContain(SHOWN_EVERYWHERE);
    expect(text).not.toContain('[SLOT');
  });

  it('with the slots written, names the send-back email and the reason on the profile and in notifications', async () => {
    const { text, state } = await render(WRITTEN);
    expect(state).toEqual({ sendBackEmail: true, sendBackReasonOnProfile: true, sendBackReasonInNotifications: true });
    expect(text).toContain(SENT_BACK_EMAIL);
    expect(text).not.toContain(NO_SENT_BACK_EMAIL);
    expect(text).toContain(SHOWN_EVERYWHERE);
    expect(text).not.toContain(SHOWN_ON_PROFILE);
    expect(text).not.toContain(NOTE_ONLY);
  });

  it('with one reason unwritten or a notification without the reason, says only what shows', async () => {
    const partial = await render({
      ...WRITTEN,
      SEND_BACK_REASON_DESCRIPTIONS: { ...(WRITTEN.SEND_BACK_REASON_DESCRIPTIONS as Record<SendBackReason, string>), slurs: '[SLOT]' },
    });
    expect(partial.state).toEqual({ sendBackEmail: true, sendBackReasonOnProfile: false, sendBackReasonInNotifications: false });
    expect(partial.text).toContain(SENT_BACK_EMAIL);
    expect(partial.text).toContain(NOTE_ONLY);
    const noReason = await render({ ...WRITTEN, SEND_BACK_NOTIFICATION: 'Test notice for {address}.' });
    expect(noReason.state).toEqual({ sendBackEmail: true, sendBackReasonOnProfile: true, sendBackReasonInNotifications: false });
    expect(noReason.text).toContain(SHOWN_ON_PROFILE);
    expect(noReason.text).not.toContain(SHOWN_EVERYWHERE);
  });

  it('with the real slots, renders the form that matches them', async () => {
    const { text, state } = await render(null);
    const { sendBackEmailWritten } = await import('../email');
    expect(state.sendBackEmail).toBe(sendBackEmailWritten());
    expect(text.includes(SENT_BACK_EMAIL)).toBe(state.sendBackEmail);
    expect(text.includes(NO_SENT_BACK_EMAIL)).toBe(!state.sendBackEmail);
    expect(text.includes(SHOWN_EVERYWHERE)).toBe(state.sendBackReasonInNotifications);
    expect(text.includes(SHOWN_ON_PROFILE)).toBe(state.sendBackReasonOnProfile && !state.sendBackReasonInNotifications);
    expect(text.includes(NOTE_ONLY)).toBe(!state.sendBackReasonOnProfile);
    expect(text).not.toContain('[SLOT');
    expect(text).not.toMatch(/\u2014|!/);
  });
});
