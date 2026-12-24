import { inBostonBox } from '../../bostonBox';
import { fetchAllRows, fetchResourceFields, textOrNull, type FetchAllRowsOptions } from '../ckan';
import { toCanonicalParcel } from '../identity';
import type { FetchLike } from '../types';
import type { SamPoint, SamRow } from './types';

/** Live Street Address Management (SAM) Addresses, CSV datastore resource. Verified 2026-09-09. */
export const SAM_RESOURCE_ID = '6d6cfc99-6f26-4974-bbb3-17b5dbad49a9';
export const SAM_PAGE_URL = 'https://data.boston.gov/dataset/live-street-address-management-sam-addresses';
/**
 * The SAM columns the site reads, under the site's names (the keys of `SamRow`). The city's
 * own spelling is looked up on each fetch (`fetchSamRows`): on Nov 30, 2026 it republished
 * the file with most columns in lowercase (POINT_X and POINT_Y kept their capitals), and
 * CKAN rejects a column named in any other case.
 */
export const SAM_FIELDS = ['SAM_ADDRESS_ID', 'RELATIONSHIP_TYPE', 'PARCEL_ID', 'MAILING_NEIGHBORHOOD', 'ZIP_CODE', 'POINT_X', 'POINT_Y', 'UNIT'] as const;
export type SamField = (typeof SAM_FIELDS)[number];

/**
 * {site's name: city's name} for every SAM_FIELDS column, matched without regard to case.
 * Throws, naming the columns, when one is missing or matches more than one city column,
 * rather than guess which the city meant.
 */
export function matchSamColumns(cityFields: readonly string[]): Record<SamField, string> {
  const missing: string[] = [];
  const ambiguous: string[] = [];
  const columns = {} as Record<SamField, string>;
  for (const field of SAM_FIELDS) {
    const hits = cityFields.filter((name) => name.trim().toLowerCase() === field.toLowerCase());
    if (hits.length === 0) missing.push(field);
    else if (hits.length > 1) ambiguous.push(`${field} matches ${hits.join(' and ')}`);
    else columns[field] = hits[0];
  }
  const problems = [...(missing.length > 0 ? [`missing ${missing.join(', ')}`] : []), ...ambiguous];
  if (problems.length > 0) throw new Error(`SAM columns changed: ${problems.join('; ')}`);
  return columns;
}

export interface FetchSamRowsOptions extends Pick<FetchAllRowsOptions, 'sort' | 'pageSize' | 'onPage' | 'timeoutMs' | 'sleep'> {
  /** Equality filters under the site's column names. */
  filters?: Partial<Record<SamField, string | string[]>>;
}

/**
 * SAM rows under the site's column names, whatever case the city publishes them in: one
 * zero-row request for the city's column names, then the paged download asking by those
 * names. A missing column stops it before any rows are downloaded.
 */
export async function fetchSamRows(fetchImpl: FetchLike, options: FetchSamRowsOptions): Promise<SamRow[]> {
  const { filters, ...paging } = options;
  const columns = matchSamColumns(await fetchResourceFields(SAM_RESOURCE_ID, paging, fetchImpl));
  const cityFilters = filters
    ? Object.fromEntries(Object.entries(filters).map(([field, value]) => [columns[field as SamField], value as string | string[]]))
    : undefined;
  const records = await fetchAllRows<Record<string, unknown>>(
    SAM_RESOURCE_ID,
    { ...paging, fields: SAM_FIELDS.map((field) => columns[field]), filters: cityFilters },
    fetchImpl,
  );
  return records.map((record) => {
    const row = {} as Record<SamField, unknown>;
    for (const field of SAM_FIELDS) row[field] = record[columns[field]] ?? null;
    return row as unknown as SamRow;
  });
}

function num(value: unknown): number | null {
  const text = textOrNull(value);
  if (text === null) return null;
  const n = Number.parseFloat(text);
  return Number.isFinite(n) ? n : null;
}

/**
 * Five-digit ZIP. Both SAM and the assessor hand back ZIPs that lost a leading zero to a
 * numeric column (2135), and SAM sometimes carries a ZIP+4. Anything that is not four or
 * five digits (optionally with a +4 tail) is not a ZIP, so it becomes null instead of a
 * plausible-looking wrong answer. Exported because the assessor's ZIP_CODE needs it too.
 */
export function zip5(value: unknown): string | null {
  const text = textOrNull(value);
  if (text === null) return null;
  const digits = text.replace(/\D/g, '');
  const head = digits.length === 9 ? digits.slice(0, 5) : digits;
  if (head.length < 4 || head.length > 5) return null;
  return head.padStart(5, '0');
}

/**
 * One point per parcel: the building's own address (RELATIONSHIP_TYPE 1) with the lowest
 * SAM id, or, when a parcel only has unit rows, the lowest unit row. Rows without a
 * canonical parcel id, without a coordinate, or with a coordinate outside Boston are
 * skipped — a parcel whose only row is skipped simply ends up without a point.
 */
export function indexSamByParcel(rows: Iterable<SamRow>): Map<string, SamPoint> {
  const best = new Map<string, { primary: boolean; id: number; point: SamPoint }>();
  for (const row of rows) {
    const parcel = toCanonicalParcel(textOrNull(row.PARCEL_ID));
    const samId = textOrNull(row.SAM_ADDRESS_ID);
    const longitude = num(row.POINT_X);
    const latitude = num(row.POINT_Y);
    if (!parcel || !samId || longitude === null || latitude === null) continue;
    // Never-geocoded SAM rows carry 0,0 and a handful sit on the wrong side of the state;
    // both fall outside the Boston box and are dropped rather than pinned to null island.
    if (!inBostonBox(latitude, longitude)) continue;
    const primary = textOrNull(row.RELATIONSHIP_TYPE) === '1';
    // A SAM id that is not a number sorts last rather than winning on arrival order.
    const parsed = Number.parseInt(samId, 10);
    const id = Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
    const current = best.get(parcel);
    const better = !current || (primary && !current.primary) || (primary === current.primary && id < current.id);
    if (!better) continue;
    best.set(parcel, {
      primary,
      id,
      point: { samId, latitude, longitude, neighborhood: textOrNull(row.MAILING_NEIGHBORHOOD), zip: zip5(row.ZIP_CODE) },
    });
  }
  const points = new Map<string, SamPoint>();
  for (const [parcel, entry] of best) points.set(parcel, entry.point);
  return points;
}
