/**
 * API Response Types
 *
 * Centralized type definitions for API responses.
 * Import these in components that consume APIs for type safety.
 */

// Type-only: the import is erased at build time, so this file pulls no lib/records/ code
// into a browser bundle. A runtime import from here would.
import type { QueueReason } from './records/types';
import type { ReviewFlagCode } from './reviewFlags';
import type { VerificationStatus } from './verificationNotice';

// =============================================================================
// Common Types
// =============================================================================

export interface ApiError {
  error: string;
  details?: Record<string, string>;
}

export interface ApiSuccess<T> {
  data?: T;
  success?: boolean;
}

// =============================================================================
// Auth Responses
// =============================================================================

export interface SignInResponse {
  success: boolean;
  redirect?: string;
}

export interface SignUpResponse {
  success: boolean;
  redirect?: string;
}

export interface ResendVerificationResponse {
  success: boolean;
  message?: string;
}

// =============================================================================
// Review Types
// =============================================================================

export interface UserReview {
  id: string;
  building_id: string;
  building_address: string;
  building_slug: string;
  neighborhood: string | null;
  city: string;
  overall_score: number;
  status: 'pending' | 'approved' | 'rejected';
  is_verified: boolean;
  created_at: number;
  updated_at: number | null;
  review_title: string | null;
  moderation_notes: string | null;
  /** Set while an admin has sent the review back (migration 0044); status is then 'rejected'. */
  sent_back_at?: number | null;
  sent_back_reason?: string | null;
  sent_back_note?: string | null;
  has_open_dispute: boolean;
  /** The status of the review's latest proof-of-address document, or null when it has none. */
  verification_status: VerificationStatus | null;
  /** The moderator's reason, sent only when the latest document was rejected and they gave one. */
  verification_rejection_reason: string | null;
}

export interface UserReviewsResponse {
  reviews: UserReview[];
}

export interface AdminReview {
  id: string;
  user_id: string;
  user_email: string;
  building_id: string;
  building_address: string;
  building_city: string;
  review_title: string | null;
  review_text: string | null;
  overall_score: number;
  status: 'pending' | 'approved' | 'rejected';
  is_verified: boolean;
  created_at: number;
  move_in_year: number;
  move_in_season: string;
  unit_type: string;
  rent_amount: number | null;
  /** Advisory signals, computed when the list is read (src/lib/reviewFlags.ts). */
  integrity_flags?: ReviewFlagCode[];
}

export interface AdminReviewsResponse {
  reviews: AdminReview[];
}

export interface ReviewCreateResponse {
  success: boolean;
  reviewId: string;
  buildingSlug: string;
}

// =============================================================================
// Building Types
// =============================================================================

export interface BuildingSearchResult {
  id: string;
  address: string;
  slug: string;
  neighborhood: string | null;
  city: string;
  state: string;
  latitude: number | null;
  longitude: number | null;
}

export interface BuildingSearchResponse {
  buildings: BuildingSearchResult[];
  created?: boolean;
  building?: BuildingSearchResult;
}

/**
 * `GET /api/search/results` — the paginated half of the search page. The row shape differs
 * per `type` (buildings carry an address and a score, landlords a name and a building
 * count), and the island reads them positionally, so `results` is deliberately not narrowed
 * here.
 *
 * `total` is computed only for `offset === 0`. Later pages return 0 on purpose: the client
 * paginates against the total it already has from the SSR props on `search.astro`, and the
 * count is the expensive half of the request over a 38,000-row table. A caller that treats a
 * paged `total` as the real one will read it as an empty result set.
 */
export interface SearchResultsResponse {
  results: unknown[];
  total: number;
}

export interface MapBuilding {
  id: string;
  slug: string;
  address: string;
  neighborhood: string | null;
  latitude: number;
  longitude: number;
  review_count: number;
  avg_overall: number | null;
}

export interface BuildingsMapResponse {
  buildings: MapBuilding[];
}

/** One row of `GET /api/admin/buildings`. */
export interface AdminBuilding {
  id: string;
  address: string;
  slug: string;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  zip_code: string | null;
  latitude: number | null;
  longitude: number | null;
  year_built: number | null;
  unit_count: number | null;
  building_type: string | null;
  landlord_id: string | null;
  landlord_name: string | null;
  property_manager_id: string | null;
  property_manager_name: string | null;
  created_at: number;
  // Admin-only fields; the edit form round-trips them.
  admin_notes: string | null;
  owner_name: string | null;
  owner_entity: string | null;
  owner_website: string | null;
  review_count: number;
  avg_score: number | null;
}

export interface AdminBuildingsStats {
  total_buildings: number;
  with_reviews: number;
  with_landlords: number;
  total_reviews: number;
}

export interface AdminBuildingsResponse {
  buildings: AdminBuilding[];
  /** Count of rows matching the active filters (all rows when none are active). */
  total: number;
  offset: number;
  limit: number;
  /** Whole-table figures, independent of the filters. */
  stats: AdminBuildingsStats;
  /** Present only when `?landlord=` was given; `landlord` is null for an unknown id. */
  filter?: { landlord: { id: string; name: string } | null };
}

/** `GET /api/admin/cleanup`: what the orphan cleanup would delete. */
export interface AdminCleanupPreviewResponse {
  data: {
    count: number;
    sample: Array<{ id: string; address: string; city: string | null; state: string | null; created_at: number }>;
  };
}

// =============================================================================
// Landlord Types
// =============================================================================

export interface AdminLandlord {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  website: string | null;
  phone: string | null;
  email: string | null;
  /** Internal only; never selected by a public route. */
  admin_notes: string | null;
  building_count: number;
  review_count: number;
  avg_score: number | null;
  created_at: number;
  /** Distinct cities of the landlord's buildings, as stored. Empty when it has none. */
  cities: string[];
  /** Distinct upper-cased states of the landlord's buildings. Empty when it has none. */
  states: string[];
}

export interface AdminLandlordsResponse {
  landlords: AdminLandlord[];
}

// =============================================================================
// Property Manager Types
// =============================================================================

export interface AdminManager {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  website: string | null;
  phone: string | null;
  email: string | null;
  building_count: number;
  created_at: number;
}

export interface AdminManagersResponse {
  managers: AdminManager[];
}

// =============================================================================
// User Types
// =============================================================================

export interface AdminUser {
  id: string;
  email: string;
  is_admin: boolean;
  email_verified: boolean;
  review_count: number;
  created_at: number;
}

export interface AdminUsersResponse {
  users: AdminUser[];
}

// =============================================================================
// Dispute Types
// =============================================================================

export type DisputeOutcome = 'uphold' | 'dismiss' | 'partially_valid';

export interface Dispute {
  id: string;
  review_id: string;
  landlord_name: string;
  landlord_email: string;
  landlord_phone: string;
  dispute_reasons: string; // JSON array
  dispute_explanation: string | null;
  status: 'pending' | 'resolved';
  resolution_outcome: DisputeOutcome | null;
  resolution_notes: string | null;
  resolved_by: string | null;
  resolved_at: number | null;
  created_at: number;
  updated_at: number;
  // Joined fields (from GET /api/disputes)
  building_address: string;
  review_text: string | null;
  review_title: string | null;
  review_overall_score: number | null;
}

export interface DisputesResponse {
  disputes: Dispute[];
}

export interface DisputeSubmitResponse {
  success: boolean;
  disputeId: string;
}

// =============================================================================
// Verification Types
// =============================================================================

export interface PendingVerification {
  id: string;
  user_id: string;
  user_email: string;
  review_id: string;
  building_address: string;
  document_type: string;
  document_url: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: number;
}

export interface PendingVerificationsResponse {
  verifications: PendingVerification[];
}

export interface VerificationUploadResponse {
  success: boolean;
  verificationId: string;
}

// =============================================================================
// Audit Log Types
// =============================================================================

export type AuditActionType =
  | 'review_approved'
  | 'review_rejected'
  | 'review_deleted'
  | 'dispute_upheld'
  | 'dispute_dismissed'
  | 'dispute_partially_valid'
  | 'landlord_deleted'
  | 'user_updated'
  | 'records_pulled'
  | 'record_correction_resolved';

export interface AuditLogEntry {
  id: number;
  created_at: number;
  admin_user_id: string;
  admin_email: string | null;
  admin_ip: string;
  action_type: AuditActionType;
  entity_type: 'review' | 'dispute' | 'landlord' | 'user';
  entity_id: string;
  old_value: string | null; // JSON
  new_value: string | null; // JSON
  notes: string | null;
}

export interface AuditFilterOption {
  id: string;
  email: string;
}

export interface AuditLogsResponse {
  logs: AuditLogEntry[];
  total: number;
  page: number;
  pages: number;
  filters: {
    actionTypes: AuditActionType[];
    adminUsers: AuditFilterOption[];
  };
}

// =============================================================================
// Saved Buildings Types
// =============================================================================

export interface SavedBuilding {
  id: number;
  building_id: string;
  building_address: string;
  building_slug: string;
  neighborhood: string | null;
  city: string;
  state: string;
  review_count: number;
  avg_overall: number | null;
  saved_at: number;
}

export interface SavedBuildingsResponse {
  buildings: SavedBuilding[];
}

// =============================================================================
// Cleanup Types
// =============================================================================

export interface CleanupPreviewResponse {
  orphanedBuildings: Array<{
    id: string;
    address: string;
    created_at: number;
  }>;
  count: number;
}

export interface CleanupResponse {
  success: boolean;
  deleted: number;
}

// =============================================================================
// Public Records Types
// =============================================================================

/**
 * One row of GET /api/admin/records/corrections — a `record_corrections` row
 * joined to its building. `record_kind` is null when the report was filed
 * against the whole records panel rather than one record (see
 * `fromStoredKind` in lib/records/corrections.ts).
 */
export interface RecordCorrection {
  id: string;
  building_id: string;
  record_kind: string | null;
  claim: string;
  /** 1 when the filer left an address, so the queue can say whether resolving emails them. The address itself is never sent to the client. */
  has_contact_email: number;
  /** 1 when a re-pull already succeeded (`ok`/`empty`) for this correction, so a reload can re-enable Resolve without a fresh client-side re-pull. */
  has_pull: number;
  status: 'pending' | 'resolved';
  resolution: 'repulled_unchanged' | 'repulled_updated' | 'source_mismatch_noted' | null;
  resolution_notes: string | null;
  resolved_by: string | null;
  resolved_at: number | null;
  created_at: number;
  building_address: string;
  building_slug: string;
}

/**
 * GET /api/admin/records/queue — the pull queue at a glance. Mirrors `QueueStats`
 * in lib/records/queue.ts, which is the server-side source of truth; this copy
 * exists so the admin panel does not run the queue module (and its SQL) in the
 * browser bundle.
 *
 * `pendingByReason` counts claimable rows only — a row that has exhausted its
 * attempts is counted once, under `parked`.
 */
export interface RecordsQueueStats {
  pendingByReason: Record<QueueReason, number>;
  parked: number;
  oldestPendingAgeSeconds: number | null;
  completedLast24h: number;
  fillPaused: boolean;
}

/**
 * Why `POST /api/admin/records/queue/backfill-reviewed` passed over a building: a
 * `RecordsRequestState` other than `never_pulled` (`ineligible` only for a parcel-less
 * building that already has a pull: one with none is queued so the pull can resolve its
 * parcel), or `outside_boston` for a reviewed
 * building in a city with no records jurisdiction, or `already_queued` when a row landed
 * between the state read and the insert. Mirrors the route; the state names are
 * `coverage.ts`'s, copied here so the panel does not import the queue's SQL.
 */
export type RecordsQueueBackfillSkip =
  | 'outside_boston'
  | 'ineligible'
  | 'pulled'
  | 'fill_queued'
  | 'parked'
  | 'requested'
  | 'already_queued';

/** POST /api/admin/records/queue/backfill-reviewed — the `data` of its 202 body. */
export interface RecordsQueueBackfillResult {
  /** Follower rows that landed. */
  enqueued: number;
  /** Examined buildings that got no row; `skippedByState` says why. */
  skipped: number;
  /** Distinct buildings with at least one approved review. */
  examined: number;
  /** Only the reasons that occurred, so an empty object means nothing was skipped. */
  skippedByState: Partial<Record<RecordsQueueBackfillSkip, number>>;
}

/** POST /api/records/request — 202 body. */
export interface RecordsRequestResponse {
  data: { status: 'queued' | 'already_queued' };
}

/**
 * One parked `records_queue` row joined to its building: a pull that failed its
 * way out of the queue and is waiting for an admin to press Retry.
 *
 * `locked_at` is here because "parked" and "still running" overlap: `attempts`
 * counts CLAIMS, so a row hits MAX_ATTEMPTS at the moment of its last claim and
 * looks parked while its pull is still in flight for up to LOCK_TTL_SECONDS. The
 * panel compares this against the clock to decide whether Retry is safe to offer.
 */
export interface RecordsQueueParkedRow {
  id: number;
  reason: QueueReason;
  attempts: number;
  last_error: string | null;
  requested_at: number;
  /** Unix seconds of the lease held by the claim that is (or was) pulling this row. */
  locked_at: number | null;
  address: string;
  slug: string;
}

/**
 * What the daily scheduler stamps into `app_settings.records_fixture_last` — the
 * last circuit-breaker run of the records fixture (lib/records/fixture.ts). Written by `plan`
 * in lib/records/scheduler.ts and read back by GET /api/admin/records/queue; the
 * shape lives here so the writer and the panel cannot drift apart.
 *
 * A stored row that does not match — in ANY field, not only the two the headline reads —
 * is reported as `null` rather than thrown at the panel: a settings row from a newer or
 * older scheduler must not take the counts down with it, and half of one must not be
 * rendered as though it were whole.
 */
export interface RecordsQueueFixtureResult {
  /** Unix seconds of the plan run that wrote this. */
  at: number;
  /** `checksFailed` plus `sourceErrors.length` — the one number that decides pass/fail. */
  failures: number;
  /** Checks that came back not-ok, counted separately from the sources that threw. */
  checksFailed: number;
  /** How many checks ran, so a clean run can say "all 9 checks passed" rather than only "nothing failed". */
  checksTotal: number;
  /** Labels of the checks that came back not-ok. */
  failed: string[];
  /** Sources whose run() threw, by label. */
  sourceErrors: Array<{ label: string; message: string }>;
  /** Row count per source label, for the sources that ran. One that threw is absent, not zero. */
  rowsBySource: Record<string, number>;
  /**
   * Report-only findings (`FixtureNotice` in lib/records/fixture.ts), never counted in
   * `failures`. A row an older scheduler wrote has none, and reads as an empty list.
   */
  notices: Array<{ label: string; detail: string }>;
}
