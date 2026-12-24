import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EVENT_MESSAGES } from '../notifications';
import { formatTenancyRange, reviewSeasonChipProps } from '../privacy';
import { INDIVIDUAL_OWNER_LABEL, ownerNameHidden } from '../records/ownerPrivacy';
import { REVIEW_CHECKLIST_COPY } from '../reviewChecklistCopy';
import { RENT_BANDS, SQUARE_FOOTAGE_BANDS, rentRangeLabel, squareFootageRangeLabel } from '../reviewDisplay';
import { isSmallBuilding } from '../reviewPrivacy';

/**
 * The privacy page makes claims about what the code stores. Each test pairs a claim with the
 * code that makes it true, so a change to one side fails here until the other side follows.
 *
 * The keyed-hash claim is true only once rate limit keys are stored as a digest
 * (`rateLimitKeys.test.ts` covers that side), so this page ships with or after that change.
 */
const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

// Collapse whitespace so a line wrap in the template cannot break a phrase match.
const page = read('src/pages/privacy.astro').replace(/\s+/g, ' ');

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

describe('privacy page: IP addresses', () => {
  it('says rate limits keep a keyed hash of the IP address, not the address', () => {
    expect(read('src/lib/rateLimit.ts')).toContain("name: 'HMAC'");
    expect(page).toContain('a scrambled form of your IP address (a keyed hash), never the address itself');
    expect(page).not.toContain('keeps your IP address for one hour');
  });

  it('says rate limit entries expire, not that they are deleted on the hour', () => {
    expect(read('src/lib/rateLimit.ts')).toContain('DELETE FROM rate_limits WHERE expires_at < ?');
    expect(page).toContain('Each entry expires within an hour, and we delete expired entries as new requests come in');
    expect(page).not.toContain('delete it after about an hour');
  });

  it('names the audit log as the one place a full IP address is kept', () => {
    expect(read('src/lib/audit.ts')).toContain('admin_ip');
    expect(page).toContain('The one place we keep a full IP address is our admin audit log');
    expect(page).toContain('the IP address of the team member who made each change');
  });
});

describe('privacy page: accounts', () => {
  it('does not call stored passwords salted while unsalted legacy hashes still verify', () => {
    if (read('src/lib/password.ts').includes('legacyHashPassword')) {
      expect(page).not.toMatch(/salted/i);
    }
  });

  it('says a Google-linked account cannot change its email address here', () => {
    expect(read('src/pages/api/user/email.ts')).toContain('dbUser.google_id !== null');
    expect(page).toContain('unless you have signed in with Google');
  });

  it('says the audit log keeps part of a deleted review', () => {
    const route = read('src/pages/api/admin/reviews/[id].ts');
    expect(route).toContain('title: review.review_title');
    expect(route).toContain('score: review.overall_score');
    expect(page).toContain('If a review is deleted, the log keeps its title, its score and the account it came from');
  });
});

describe('privacy page: what a review stores and shows', () => {
  it('says the landlord or manager name a reviewer types is not on the review', () => {
    // The card never reads the reviewer-typed names, and the form tells the reviewer so.
    const card = read('src/components/reviews/ReviewCard.astro');
    expect(card).not.toContain('landlord_name');
    expect(card).not.toContain('property_manager_name');
    expect(read('src/components/reviews/form-steps/AdditionalStep.tsx')).toContain("It won't be shown publicly on your review.");
    expect(page).toContain('The landlord or manager name you type is not shown on your review.');
  });

  it('says rent and size are stored exact and shown as $250 and 250 sq ft ranges', () => {
    expect(RENT_BANDS.width).toBe(250);
    expect(SQUARE_FOOTAGE_BANDS.width).toBe(250);
    expect(rentRangeLabel(2300)).toBe('$2,250 to $2,499/mo');
    expect(squareFootageRangeLabel(800)).toBe('750 to 999 sq ft');
    const card = read('src/components/reviews/ReviewCard.astro');
    expect(card).toContain('rentRangeLabel(review.rent_amount)');
    expect(card).toContain('squareFootageRangeLabel(review.square_footage)');
    expect(read('src/pages/building/[slug].astro')).toContain('rentRangeAcross(');
    expect(page).toContain('We store your rent and unit size as you give them, but reviews show them only as ranges.');
    expect(page).toContain('Reviews show rent in $250 ranges, such as $2,250 to $2,499 a month, and unit size in 250 square foot ranges, such as 750 to 999 square feet.');
    expect(page).toContain("A building's rent summary uses the same ranges.");
    expect(page).toContain('Only you, on your own edit form, and our moderation team see the exact numbers.');
  });

  it('says an edit keeps the earlier version, for the team only, deleted with the review', () => {
    expect(read('src/pages/api/reviews/[id].ts')).toContain('revisionSnapshotStatement(db, id as string, context.locals.user.id)');
    const migration = read('migrations/0043_review_redactions_and_revisions.sql');
    const revisions = migration.slice(migration.indexOf('CREATE TABLE IF NOT EXISTS review_revisions'));
    expect(revisions).toContain('review_id TEXT NOT NULL REFERENCES reviews(id) ON DELETE CASCADE');
    // The only readers of the history are the admin moderation route and the modules it calls.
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
  it('describes the season chip and never shows when a review was written', () => {
    expect(formatTenancyRange({ moveInSeason: 'fall', moveInYear: 2024, moveOutYear: '2025' })).toBe('Fall 2024 · 2025');
    expect(read('src/components/reviews/ReviewCard.astro')).not.toContain('created_at');
    expect(page).toContain('Reviews show the season and year you moved in and the year you moved out, such as "Fall 2024 · 2025".');
    expect(page).toContain('They never show an exact date or the date you wrote the review.');
    expect(page).toContain('On larger buildings, a review also says whether you still live there, or about how long ago you moved out.');
  });

  it('counts a building as small at six or fewer units or with no reliable count', () => {
    const flags = read('dashboard/pipeline/privacy_flags.py');
    expect(flags).toContain('r.units_num <= 6');
    expect(flags).toContain('r.units_num.isna() | r.units_shown.isna()');
    // No parcel, or a parcel the export says nothing about, counts as small.
    expect(isSmallBuilding({ parcelId: null, smallBuildingFlag: null })).toBe(true);
    expect(isSmallBuilding({ parcelId: '0100000000', smallBuildingFlag: null })).toBe(true);
    expect(isSmallBuilding({ parcelId: '0100000000', smallBuildingFlag: 1 })).toBe(true);
    expect(isSmallBuilding({ parcelId: '0100000000', smallBuildingFlag: 0 })).toBe(false);
    expect(page).toContain('On a building with six or fewer units, or one where we do not have a reliable unit count');
    expect(page).toContain("We get unit counts from the City of Boston's property records.");
  });

  it('shows a small building years only, with no current-tenant line and no voucher answer', () => {
    const chip = reviewSeasonChipProps(
      { move_in_season: 'fall', move_in_year: 2024, move_in_given: 'season_and_year', move_out_year_new: 'current', is_current_tenant: 1 },
      { smallBuilding: true },
    );
    expect(chip.moveInSeason).toBeNull();
    expect(chip.isCurrentTenant).toBe(false);
    expect(chip.moveOutYear).toBeNull();
    const card = read('src/components/reviews/ReviewCard.astro');
    expect(card).toContain('const recencyLabel = smallBuilding || datesRedacted ? null : formatRecency(review);');
    expect(card).toContain('const voucherAnswer = smallBuilding ? null : review.accepts_housing_vouchers;');
    expect(page).toContain('reviews show years only, with no season.');
    expect(page).toContain('They do not say whether you still live there or how long ago you moved out, and they leave out your answer about housing vouchers.');
  });
});

describe('privacy page: moderator tools', () => {
  const moderation = read('src/lib/moderation.ts');

  it('says a redaction hides words from the public version and keeps the review as written', () => {
    const create = functionBody(moderation, 'createRedaction');
    expect(create).toContain('INSERT INTO review_redactions');
    expect(create).not.toContain('UPDATE reviews');
    expect(read('src/components/reviews/ReviewCard.astro')).toContain('const review = ensureRedacted(Astro.props.review);');
    expect(read('src/lib/redactionFields.ts')).toContain("export const REDACTION_TEXT_FIELDS = ['review_title', 'review_text', 'comments'] as const;");
    // An undo marks the row undone; the hidden words stay stored, so the change can be reversed.
    expect(functionBody(moderation, 'undoRedaction')).toContain('UPDATE review_redactions SET undone_at = unixepoch()');
    expect(page).toContain('a moderator can hide those words, or a whole answer, from the public version.');
    expect(page).toContain('Readers see a marker in its place. The review stays stored as you wrote it, so the change can be undone.');
  });

  it('says the audit log records which part was hidden, not the hidden words', () => {
    const create = functionBody(moderation, 'createRedaction');
    expect(create).toContain("actionType: 'review_redacted'");
    expect(create).toContain('newValue: { redactionId: row.id, field: request.field, kind: request.kind, start, end, length: original.length }');
    expect(page).toContain('When part of a review is hidden, the log records which part, but not the hidden words.');
  });

  it('says a sent-back review leaves the site, with its reason and note on the profile', () => {
    const sendBack = functionBody(moderation, 'sendBackReview');
    expect(sendBack).toContain("SET status = 'rejected', sent_back_at = unixepoch(), sent_back_reason = ?, sent_back_by = ?");
    expect(sendBack).toContain("actionType: 'review_sent_back'");
    const userRoute = read('src/pages/api/reviews/user.ts');
    expect(userRoute).toContain('r.sent_back_reason');
    expect(userRoute).toContain('r.sent_back_note');
    expect(read('src/components/profile/ReviewListItem.tsx')).toContain('{review.sent_back_note}');
    expect(page).toContain('A moderator can send a review back to you to edit, with a reason and sometimes a note.');
    expect(page).toContain('The review comes off the site until you edit it and send it again.');
    expect(page).toContain('When someone on our team approves, rejects or sends back a review, hides part of a review, resolves a dispute');
  });
});

describe('privacy page: notices and email', () => {
  it('lists every notice the profile gets', () => {
    expect(Object.keys(EVENT_MESSAGES).sort()).toEqual(
      ['dispute_resolved', 'review_approved', 'review_disputed', 'review_rejected', 'verification_approved', 'verification_rejected'].sort(),
    );
    expect(read('src/pages/api/admin/reviews/[id]/send-back.ts')).toContain("eventType: 'review_sent_back'");
    expect(page).toContain('We add one when a review is approved, not published or sent back to you to edit.');
    expect(page).toContain('We also add one when a landlord disputes a review, when the dispute is resolved, and when a moderator decides on a proof-of-address document.');
  });

  it('names the send-back and document emails among what Resend receives', () => {
    const sendBack = read('src/pages/api/admin/reviews/[id]/send-back.ts');
    expect(sendBack).toContain("'review_sent_back',");
    expect(sendBack).toContain('sendReviewSentBackEmail(');
    expect(read('src/pages/api/admin/verification/[id].ts')).toContain('sendVerificationRejectedEmail(');
    expect(page).toContain('a note if your review is not published or is sent back to you to edit, a note if we cannot verify your tenancy with the document you sent');
  });

  it('prints no email address but ours', () => {
    const addresses = page.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]+/g) ?? [];
    expect(addresses.length).toBeGreaterThan(0);
    for (const address of addresses) expect(address).toMatch(/@ratemyplace\.org$/);
  });
});

describe('privacy page: proof of address', () => {
  it('says every view of a document is logged first, and the document does not open without it', () => {
    const route = read('src/pages/api/admin/verification/[id].ts');
    expect(route).toContain("actionType: 'verification_viewed'");
    expect(route).toContain('const logged = await tryCreateAuditLog(db, {');
    expect(route).toContain('if (!logged) {');
    expect(page).toContain('Each time someone on our team opens the file, our audit log records who opened it and when. If that record cannot be written, the file does not open.');
    expect(page).toContain('The log also records each time someone on our team opens a proof-of-address document.');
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

  it('says the two boxes are not sent to us', () => {
    for (const route of ['src/pages/api/reviews.ts', 'src/pages/api/reviews/[id].ts']) {
      expect(read(route)).not.toMatch(/acknowledg/i);
    }
    expect(page).toContain('You tick two boxes before you can submit. The boxes are not sent to us.');
  });
});

describe('privacy page: owner of record', () => {
  it('describes the owner-occupant rule and the fallback for unknown parcels', () => {
    const flags = read('dashboard/pipeline/privacy_flags.py');
    expect(flags).toContain('return r.OWN_OCC.eq("Y") & small_building(r)');
    expect(INDIVIDUAL_OWNER_LABEL).toBe('Individual owner');
    // A flagged parcel hides the name; with nothing known, only a name that reads as a business shows.
    expect(ownerNameHidden('DOE JANE', { hiddenParcels: 1, unknownParcels: 0 })).toBe(true);
    expect(ownerNameHidden('DOE JANE', { hiddenParcels: 0, unknownParcels: 1 })).toBe(true);
    expect(ownerNameHidden('EXAMPLE REALTY LLC', { hiddenParcels: 0, unknownParcels: 1 })).toBe(false);
    expect(read('src/components/records/FactsStrip.astro')).toContain('{!ownerHidden && showMailingAddress(current.owner) && (');
    expect(read('src/lib/records/ownerList.ts')).toContain('ownerNameHidden');
    expect(page).toContain(`we show "${INDIVIDUAL_OWNER_LABEL}" instead of the name, with no mailing address.`);
    expect(page).toContain('When the city\'s records do not tell us, we hide any name that does not read as a business.');
    expect(page).not.toContain('<strong>Owner of record:</strong> shown as the city publishes it.</li>');
  });
});

describe('privacy page: house style', () => {
  it('has no em dashes or exclamation points in its copy', () => {
    const copy = page.replace(/^---.*?---/, '').replace(/<!--.*?-->/g, '');
    expect(copy).not.toContain('\u2014');
    expect(copy).not.toMatch(/![^=]/);
  });
});
