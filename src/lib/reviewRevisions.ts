// The author's previous versions of a review (privacy round 1, piece 5). Added because an
// author's edit (`PATCH /api/reviews/[id]`) overwrote the title, text and comments in place,
// with no copy kept and no log entry.
//
// Each edit writes one `review_revisions` row (migration 0043) in the same D1 batch as the
// UPDATE, so the snapshot is the row exactly as it was before the edit and an edit can never
// land without its snapshot. The snapshot is a JSON object of every column the edit writes,
// built inside SQLite (`json_object`), so nothing is read into the route and written back.
// Admin-only: read by `GET /api/admin/reviews/[id]/moderation`, never by a public page.
import type { RecordsDb } from './records/types';

/**
 * Every column `PATCH /api/reviews/[id]` sets, in its order. `reviewRevisions.test.ts` reads
 * the route's UPDATE and fails if it sets a column this list leaves out.
 */
export const REVISION_COLUMNS = [
  'unit_type', 'unit_number', 'bedrooms', 'bathrooms', 'square_footage', 'rent_amount',
  'amenities', 'utilities_included', 'laundry_type', 'laundry_cost_per_load',
  'estimated_monthly_utilities', 'tenure_months', 'move_in_year', 'move_in_season',
  'move_in_given', 'move_out_year_new', 'is_current_tenant', 'move_out_season',
  'unit_structural', 'unit_plumbing', 'unit_electrical', 'unit_climate', 'unit_ventilation',
  'unit_pests', 'unit_mold', 'unit_appliances', 'unit_layout', 'unit_accuracy',
  'building_common_areas', 'building_security', 'building_exterior', 'building_noise_neighbors',
  'building_noise_external', 'building_mail', 'building_laundry', 'building_parking',
  'building_trash', 'landlord_maintenance', 'landlord_communication', 'landlord_professionalism',
  'landlord_lease_clarity', 'landlord_privacy', 'landlord_deposit', 'landlord_rent_practices',
  'landlord_non_retaliation', 'overall_score', 'would_recommend_new', 'review_title',
  'landlord_name', 'property_manager_name', 'parking_type', 'pet_types', 'pest_types_experienced',
  'review_text', 'comments', 'had_pest_issues', 'had_heat_issues', 'had_water_issues',
  'had_security_deposit_issues', 'had_eviction_threat', 'accepts_housing_vouchers',
  'safely_lit_at_night',
] as const;

export type RevisionColumn = (typeof REVISION_COLUMNS)[number];

/**
 * SQLite caps a function's arguments (127 in older builds), and `json_object` takes two per
 * column, so the snapshot is built in groups and joined with `json_patch`. The groups' keys
 * never overlap; a null in a later group drops its key, which reads back as null all the same.
 */
const GROUP = 25;

function snapshotExpression(): string {
  const groups: string[] = [];
  for (let start = 0; start < REVISION_COLUMNS.length; start += GROUP) {
    const pairs = REVISION_COLUMNS.slice(start, start + GROUP).map((column) => `'${column}', ${column}`);
    groups.push(`json_object(${pairs.join(', ')})`);
  }
  return groups.reduce((joined, next) => `json_patch(${joined}, ${next})`);
}

/** Column names are code constants above, never input, so the statement is built once. */
const SNAPSHOT_SQL = `INSERT INTO review_revisions (review_id, user_id, previous_status, previous)
  SELECT id, ?, status, ${snapshotExpression()} FROM reviews WHERE id = ?`;

/**
 * The snapshot insert, to run in the same batch as (and before) the edit's UPDATE. Generic over
 * the database so the route's D1 statement type comes back for its `db.batch`.
 */
export function revisionSnapshotStatement<S>(db: { prepare(sql: string): { bind(...values: unknown[]): S } }, reviewId: string, authorId: string): S {
  return db.prepare(SNAPSHOT_SQL).bind(authorId, reviewId);
}

export interface RevisionChange {
  field: RevisionColumn;
  before: unknown;
  after: unknown;
}

export interface ReviewRevision {
  id: number;
  createdAt: number;
  previousStatus: string | null;
  /** What this edit changed: the stored value before it and the value it saved. */
  changes: RevisionChange[];
}

interface RevisionRow {
  id: number;
  previous_status: string | null;
  previous: string;
  created_at: number;
}

function parseSnapshot(text: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * The review's edit history, newest first. Each edit's "after" is the next edit's snapshot,
 * or, for the newest edit, the review as stored now.
 */
export async function loadRevisions(db: RecordsDb, reviewId: string, current: Record<string, unknown>): Promise<ReviewRevision[]> {
  const { results } = await db
    .prepare('SELECT id, previous_status, previous, created_at FROM review_revisions WHERE review_id = ? ORDER BY id')
    .bind(reviewId)
    .all<RevisionRow>();
  const rows = results ?? [];
  const snapshots = rows.map((row) => parseSnapshot(row.previous));
  const out: ReviewRevision[] = rows.map((row, i) => {
    const before = snapshots[i];
    const after = i + 1 < snapshots.length ? snapshots[i + 1] : current;
    const changes: RevisionChange[] = [];
    for (const field of REVISION_COLUMNS) {
      if (!same(before[field], after[field])) changes.push({ field, before: before[field] ?? null, after: after[field] ?? null });
    }
    return { id: row.id, createdAt: row.created_at, previousStatus: row.previous_status, changes };
  });
  return out.reverse();
}
