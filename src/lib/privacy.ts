import type { MoveInGiven } from './types';

/**
 * Converts a calendar month (1-12) to a season string.
 * December uses the user-provided year (e.g., December 2025 = Winter 2025, not Winter 2026).
 *   spring = March-May (3-5)
 *   summer = June-August (6-8)
 *   fall   = September-November (9-11)
 *   winter = December-February (12, 1, 2)
 */
export function getSeasonFromMonth(month: number): string {
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'fall';
  return 'winter'; // 12, 1, 2
}

const seasonLabels: Record<string, string> = {
  winter: 'Winter',
  spring: 'Spring',
  summer: 'Summer',
  fall: 'Fall'
};

export function formatFuzzyDate(year: number, season: string): string {
  const seasonLabel = seasonLabels[season] || season;
  return `${seasonLabel} ${year}`;
}

/** The lowest move-out choice on the review form, stored as a token rather than a year. */
const MOVE_OUT_2020_OR_EARLIER = '2020_or_earlier';

/**
 * A move-out in words: "Current", "2020 or earlier", a year such as "2025", or "Fall 2024"
 * when a season was stored with the year. Null when no move-out was given. Reviews written
 * since January 2026 store no move-out season, so most past tenants show the year alone.
 */
export function formatMoveOut(input: {
  moveOutSeason?: string | null;
  moveOutYear?: number | string | null;
  isCurrentTenant?: boolean;
}): string | null {
  const { moveOutSeason, moveOutYear } = input;
  if (input.isCurrentTenant === true || moveOutYear === 'current') return 'Current';
  if (moveOutYear === MOVE_OUT_2020_OR_EARLIER) return '2020 or earlier';
  if (moveOutYear === null || moveOutYear === undefined || moveOutYear === '') return null;
  const year = Number(moveOutYear);
  return moveOutSeason && Number.isFinite(year)
    ? formatFuzzyDate(year, moveOutSeason.toLowerCase())
    : String(moveOutYear);
}

/**
 * The fuzzy tenancy range on a review card's season chip: "Summer 2024 · 2025",
 * "Fall 2025 · Current", "2024 · Current" when the reviewer gave a move-in year but no month,
 * or one end alone. Only seasons and years, never a month or day. A move-in season without
 * a year is not a date, so it is left out.
 *
 * Callers pass only the move-in parts the reviewer gave (`givenMoveIn`). Reviews written
 * before `move_in_given` existed (migration 0035) say nothing about that: when the move-in
 * was skipped, the submit route stored winter of the current year (the columns are NOT
 * NULL), so a stored move-in can fall after the move-out year. A range that runs backwards
 * is impossible, so the move-in is left out and only the move-out shows. A placeholder
 * move-in on an old review whose range runs forward is still shown; it can't be told apart
 * from a real December-February move-in, and those reviews stay as stored.
 */
export function formatTenancyRange(input: {
  moveInSeason?: string | null;
  moveInYear?: number | string | null;
  moveOutSeason?: string | null;
  moveOutYear?: number | string | null;
  isCurrentTenant?: boolean;
}): string | null {
  const { moveInSeason, moveInYear, moveOutSeason, moveOutYear } = input;
  const isCurrent = input.isCurrentTenant === true || moveOutYear === 'current';

  const inYear = moveInYear ? Number(moveInYear) : NaN;
  let moveIn = Number.isFinite(inYear)
    ? (moveInSeason ? formatFuzzyDate(inYear, moveInSeason.toLowerCase()) : String(inYear))
    : null;

  const moveOut = formatMoveOut({ moveOutSeason, moveOutYear, isCurrentTenant: isCurrent });
  // The latest year the move-out could be, to check that the range runs forward.
  let latestMoveOutYear: number | null = null;
  if (moveOut !== null && !isCurrent) {
    const year = moveOutYear === MOVE_OUT_2020_OR_EARLIER ? 2020 : Number(moveOutYear);
    if (Number.isFinite(year)) latestMoveOutYear = year;
  }

  if (moveIn && latestMoveOutYear !== null && inYear > latestMoveOutYear) {
    moveIn = null;
  }

  if (moveIn && moveOut) return `${moveIn} · ${moveOut}`;
  return moveIn ?? moveOut ?? null;
}

/** The stored move-in columns, plus the record of which of them the reviewer gave. */
export interface StoredMoveInFields {
  move_in_season?: string | null;
  move_in_year?: number | string | null;
  move_in_given?: MoveInGiven | null;
}

/** The review columns a review card's season chip reads. */
export interface ReviewTenancyFields extends StoredMoveInFields {
  move_out_year_new?: string | null;
  is_current_tenant?: number | null;
}

/**
 * The move-in parts a reviewer gave, with skipped parts as null. `move_in_season` and
 * `move_in_year` are NOT NULL, so a skipped part holds a placeholder that is never shown.
 * A review written before `move_in_given` existed (NULL) is shown as stored.
 */
export function givenMoveIn(review: StoredMoveInFields): {
  season: string | null;
  year: number | string | null;
} {
  const season = review.move_in_season ?? null;
  const year = review.move_in_year ?? null;
  if (review.move_in_given === 'none') return { season: null, year: null };
  if (review.move_in_given === 'year_only') return { season: null, year };
  return { season, year };
}

/** Shown on the reviewer's edit page and the admin queue when the move-in was skipped. */
export const MOVE_IN_NOT_GIVEN = 'Not given';

/**
 * The reviewer's move-in in words, "Fall 2023" or "2023", or null when it was skipped.
 * For the reviewer's own edit page and the admin queue; public cards use the season chip.
 */
export function formatMoveIn(review: StoredMoveInFields): string | null {
  const { season, year } = givenMoveIn(review);
  const inYear = year ? Number(year) : NaN;
  if (!Number.isFinite(inYear)) return null;
  return season ? formatFuzzyDate(inYear, season.toLowerCase()) : String(inYear);
}

/**
 * Where the move-out select on the reviewer's edit page starts: the stored answer, so saving
 * without touching it writes back what was there. A past tenant with no stored move-out
 * starts blank; starting at "I still live here" would save them as a current tenant.
 */
export function moveOutEditValue(review: {
  move_out_year_new?: string | null;
  is_current_tenant?: boolean | number | null;
}): string {
  if (review.is_current_tenant === true || review.is_current_tenant === 1) return 'current';
  return review.move_out_year_new || '';
}

/** The edit page's blank move-out choice, for a past tenant with no stored move-out. */
const MOVE_OUT_NOT_GIVEN_CHOICE = 'Select...';

/**
 * The move-out choices on the reviewer's edit page: the form's list, plus the stored answer
 * when the list does not hold it (a blank move-out, or a year the list no longer offers), so
 * the select shows what is stored instead of falling back to its first choice.
 */
export function moveOutEditChoices(
  options: ReadonlyArray<{ value: string; label: string }>,
  stored: string,
): Array<{ value: string; label: string }> {
  if (options.some((opt) => opt.value === stored)) return [...options];
  const label = formatMoveOut({ moveOutYear: stored }) ?? MOVE_OUT_NOT_GIVEN_CHOICE;
  return [{ value: stored, label }, ...options];
}

/** How a card is displayed: `smallBuilding` is `isSmallBuilding` (reviewPrivacy.ts) for its building. */
export interface ReviewDisplayOptions {
  smallBuilding?: boolean;
}

/**
 * What a review card hands its season chip. One spelling, so the dispute route's date match
 * (`reviewTenancyLabel`) reads exactly the range the card shows.
 *
 * On a small building (privacy round 1) the chip shows years only and never "Current": no
 * move-in season, and a current tenant's open end is left off, so "2023" reads the same for a
 * current tenant and for a past tenant who gave no move-out.
 */
export function reviewSeasonChipProps(review: ReviewTenancyFields, options: ReviewDisplayOptions = {}): {
  moveInSeason: string | null | undefined;
  moveInYear: number | string | null | undefined;
  moveOutYear: string | null | undefined;
  isCurrentTenant: boolean;
} {
  const moveIn = givenMoveIn(review);
  const isCurrentTenant = review.is_current_tenant === 1 || review.move_out_year_new === 'current';
  if (options.smallBuilding) {
    return {
      moveInSeason: null,
      moveInYear: moveIn.year,
      moveOutYear: isCurrentTenant ? null : review.move_out_year_new,
      isCurrentTenant: false,
    };
  }
  return {
    moveInSeason: moveIn.season,
    moveInYear: moveIn.year,
    moveOutYear: review.move_out_year_new,
    isCurrentTenant,
  };
}

/** The dates a review card shows in its season chip, or null when it shows none. */
export function reviewTenancyLabel(review: ReviewTenancyFields, options: ReviewDisplayOptions = {}): string | null {
  return formatTenancyRange(reviewSeasonChipProps(review, options));
}

export function getCurrentSeason(): string {
  const month = new Date().getMonth();
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  if (month >= 8 && month <= 10) return 'fall';
  return 'winter';
}

export function getCurrentYear(): number {
  return new Date().getFullYear();
}

/**
 * Returns a human-readable recency label based on how long ago someone lived there.
 * For current tenants, returns "Current tenant".
 * Otherwise, calculates years since move-out.
 */
export function formatRecency(review: {
  is_current_tenant?: number;
  move_out_year_new?: string;
}): string {
  if (review.is_current_tenant === 1) {
    return 'Current tenant';
  }

  // Determine move-out year from the canonical move_out_year_new column
  let moveOutYear: number | null = null;
  if (review.move_out_year_new && review.move_out_year_new !== 'current') {
    const parsed = parseInt(review.move_out_year_new);
    if (!isNaN(parsed)) moveOutYear = parsed;
  }

  if (!moveOutYear) return 'Past tenant';

  const yearsAgo = getCurrentYear() - moveOutYear;

  if (yearsAgo <= 0) return 'Within the last year';
  if (yearsAgo <= 1) return 'About 1 year ago';
  if (yearsAgo <= 3) return '1–3 years ago';
  if (yearsAgo <= 5) return '3–5 years ago';
  if (yearsAgo <= 10) return '5–10 years ago';
  return '10+ years ago';
}
