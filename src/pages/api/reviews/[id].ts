import type { APIContext } from 'astro';
import { getDB } from '../../../lib/db';
import { calculateOverallScore, ALL_SCORE_FIELDS } from '../../../lib/scoring';
import { validateReviewText } from '../../../lib/validation';
import { queueOwnerNotice } from '../../../lib/ownerNotify';
import { moveInFromEdit } from '../../../lib/moveIn';
import { moveOutFromEdit, STORED_EDIT_COLUMNS, withStoredFields } from '../../../lib/reviewEdit';
import type { StoredEditRow } from '../../../lib/reviewEdit';
import { parseTenureMonths } from '../../../lib/tenure';
import type { MoveInGiven } from '../../../lib/types';
import { emailVerificationRequired, hasVerifiedEmail } from '../../../lib/emailVerification';
import { revisionSnapshotStatement } from '../../../lib/reviewRevisions';
import { CLEAR_SENT_BACK_SQL } from '../../../lib/moderation';
import { withoutAdminColumns } from '../../../lib/reviewAuthorView';

export interface ReviewDetail {
  id: string;
  user_id: string;
  building_id: string;
  building_address: string;
  building_slug: string;
  neighborhood: string | null;
  city: string;
  move_in_year: number;
  move_in_season: string;
  /** Which move-in parts the reviewer gave; NULL on reviews written before migration 0035. */
  move_in_given: MoveInGiven | null;
  move_out_season: string | null;
  move_out_year_new: string | null;
  is_current_tenant: boolean;
  unit_type: string;
  unit_number: string | null;
  bedrooms: string | null;
  bathrooms: string | null;
  square_footage: number | null;
  rent_amount: number | null;
  amenities: string | null;
  utilities_included: string | null;
  laundry_type: string | null;
  laundry_cost_per_load: number | null;
  estimated_monthly_utilities: number | null;
  tenure_months: number | null;
  // 27 survey score fields
  unit_structural: number | null;
  unit_plumbing: number | null;
  unit_electrical: number | null;
  unit_climate: number | null;
  unit_ventilation: number | null;
  unit_pests: number | null;
  unit_mold: number | null;
  unit_appliances: number | null;
  unit_layout: number | null;
  unit_accuracy: number | null;
  building_common_areas: number | null;
  building_security: number | null;
  building_exterior: number | null;
  building_noise_neighbors: number | null;
  building_noise_external: number | null;
  building_mail: number | null;
  building_laundry: number | null;
  building_parking: number | null;
  building_trash: number | null;
  landlord_maintenance: number | null;
  landlord_communication: number | null;
  landlord_professionalism: number | null;
  landlord_lease_clarity: number | null;
  landlord_privacy: number | null;
  landlord_deposit: number | null;
  landlord_rent_practices: number | null;
  landlord_non_retaliation: number | null;
  overall_score: number;
  review_title: string | null;
  review_text: string | null;
  comments: string | null;
  had_pest_issues: boolean;
  had_heat_issues: boolean;
  had_water_issues: boolean;
  had_security_deposit_issues: boolean;
  had_eviction_threat: boolean;
  accepts_housing_vouchers: string | null;
  safely_lit_at_night: string | null;
  would_recommend_new: string | null;
  status: string;
  is_verified: boolean;
  created_at: number;
}

export async function GET(context: APIContext): Promise<Response> {
  const { id } = context.params;

  // Require authentication
  if (!context.locals.user) {
    return new Response(JSON.stringify({ error: 'Authentication required' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  try {
    const db = getDB(context);

    const review = await db.prepare(`
      SELECT
        r.*,
        b.address as building_address,
        b.slug as building_slug,
        b.neighborhood,
        b.city
      FROM reviews r
      JOIN buildings b ON r.building_id = b.id
      WHERE r.id = ?
    `).bind(id).first<any>();

    if (!review) {
      return new Response(JSON.stringify({ error: 'Review not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Check ownership
    if (review.user_id !== context.locals.user.id) {
      return new Response(JSON.stringify({ error: 'Not authorized to view this review' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Convert integer booleans to real booleans
    const result: ReviewDetail = {
      ...withoutAdminColumns(review),
      is_current_tenant: review.is_current_tenant === 1,
      had_pest_issues: review.had_pest_issues === 1,
      had_heat_issues: review.had_heat_issues === 1,
      had_water_issues: review.had_water_issues === 1,
      had_security_deposit_issues: review.had_security_deposit_issues === 1,
      had_eviction_threat: review.had_eviction_threat === 1,
      is_verified: review.is_verified === 1
    };

    return new Response(JSON.stringify({ review: result }), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('Error fetching review:', error);
    return new Response(JSON.stringify({ error: 'Failed to fetch review' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}

export async function PATCH(context: APIContext): Promise<Response> {
  const { id } = context.params;

  // Require authentication
  if (!context.locals.user) {
    return new Response(JSON.stringify({ error: 'Authentication required' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  // Order: authentication (401), verified email (403), then ownership and the rest. The gate
  // runs before the ownership read, so it says nothing about whether a review id exists.
  if (!hasVerifiedEmail(context.locals.user)) return emailVerificationRequired();

  try {
    const db = getDB(context);

    // Verify ownership
    const existing = await db.prepare(
      'SELECT user_id, building_id, unit_type, status, move_in_season, move_in_year, move_in_given FROM reviews WHERE id = ?'
    )
      .bind(id)
      .first<{
        user_id: string;
        building_id: string;
        unit_type: string | null;
        status: string;
        move_in_season: string;
        move_in_year: number;
        move_in_given: MoveInGiven | null;
      }>();

    if (!existing) {
      return new Response(JSON.stringify({ error: 'Review not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (existing.user_id !== context.locals.user.id) {
      return new Response(JSON.stringify({ error: 'Not authorized to edit this review' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const sentBody = await context.request.json();

    // Cap free-text field lengths before any DB work (prevents oversized payloads).
    const textErrors = validateReviewText(sentBody);
    if (textErrors.length > 0) {
      return new Response(JSON.stringify({ error: 'Validation failed', details: textErrors }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // A partial body changes only what it sends: each field it leaves out is read back from
    // the stored row and written as it was, and so is the move-out (lib/reviewEdit.ts).
    const storedFields = await db.prepare(
      `SELECT ${STORED_EDIT_COLUMNS.join(', ')} FROM reviews WHERE id = ?`
    ).bind(id).first<StoredEditRow>();
    const body = withStoredFields(sentBody, storedFields);
    const moveOut = moveOutFromEdit(sentBody, storedFields);

    // Collect all 27 survey scores from the request body
    // Only include fields that are present in the body to avoid wiping scores on partial update
    const scores: Record<string, number | null> = {};
    let hasAnyScore = false;
    for (const field of ALL_SCORE_FIELDS) {
      if (body[field] !== undefined) {
        const val = body[field] as number | null;
        if (val !== null && (typeof val !== 'number' || val < 1 || val > 5)) {
          return new Response(JSON.stringify({ error: `Invalid score for ${field}. Must be between 1 and 5.` }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        scores[field] = val;
        hasAnyScore = true;
      }
    }

    // If no scores were provided in the body, fetch existing scores to preserve them
    if (!hasAnyScore) {
      const existingReview = await db.prepare(
        `SELECT ${ALL_SCORE_FIELDS.join(', ')} FROM reviews WHERE id = ?`
      ).bind(id).first<Record<string, number | null>>();
      if (existingReview) {
        for (const field of ALL_SCORE_FIELDS) {
          scores[field] = existingReview[field] ?? null;
        }
      } else {
        for (const field of ALL_SCORE_FIELDS) {
          scores[field] = null;
        }
      }
    } else {
      // Fill in any missing score fields from the existing review
      const missingFields = ALL_SCORE_FIELDS.filter(f => scores[f] === undefined);
      if (missingFields.length > 0) {
        const existingReview = await db.prepare(
          `SELECT ${missingFields.join(', ')} FROM reviews WHERE id = ?`
        ).bind(id).first<Record<string, number | null>>();
        if (existingReview) {
          for (const field of missingFields) {
            scores[field] = existingReview[field] ?? null;
          }
        } else {
          for (const field of missingFields) {
            scores[field] = null;
          }
        }
      }
    }

    // Calculate overall score using the proper weighted scoring. Null means no
    // items were rated — reject rather than persisting 0 (see calculateOverallScore).
    const overallScore = calculateOverallScore(scores);
    if (overallScore === null) {
      return new Response(JSON.stringify({ error: 'Please rate at least one item before saving your review.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Handle would_recommend - canonical text column only
    const wouldRecommendNew = body.would_recommend_new || null;

    // Move-in: what the reviewer gave on the edit form, or the stored values when unchanged.
    // A cleared move-in is stored as skipped, never as an invented date.
    const moveIn = moveInFromEdit(body, existing, new Date()) ?? {
      season: existing.move_in_season,
      year: existing.move_in_year,
      given: existing.move_in_given ?? null,
    };

    // unit_number is stored for moderation only — never displayed on public pages.
    // The edit and a private snapshot of the review as it was (lib/reviewRevisions.ts) go in one
    // batch, snapshot first: an edit used to overwrite the reviewer's words with no copy kept, and
    // now it cannot land without one. A resubmit also ends a send-back (CLEAR_SENT_BACK_SQL).
    await db.batch([
      revisionSnapshotStatement(db, id as string, context.locals.user.id),
      db.prepare(`
      UPDATE reviews SET
        unit_type = ?,
        unit_number = ?,
        bedrooms = ?,
        bathrooms = ?,
        square_footage = ?,
        rent_amount = ?,
        amenities = ?,
        utilities_included = ?,
        laundry_type = ?,
        laundry_cost_per_load = ?,
        estimated_monthly_utilities = ?,
        tenure_months = ?,
        move_in_year = ?,
        move_in_season = ?,
        move_in_given = ?,
        move_out_year_new = ?,
        is_current_tenant = ?,
        move_out_season = ?,
        unit_structural = ?,
        unit_plumbing = ?,
        unit_electrical = ?,
        unit_climate = ?,
        unit_ventilation = ?,
        unit_pests = ?,
        unit_mold = ?,
        unit_appliances = ?,
        unit_layout = ?,
        unit_accuracy = ?,
        building_common_areas = ?,
        building_security = ?,
        building_exterior = ?,
        building_noise_neighbors = ?,
        building_noise_external = ?,
        building_mail = ?,
        building_laundry = ?,
        building_parking = ?,
        building_trash = ?,
        landlord_maintenance = ?,
        landlord_communication = ?,
        landlord_professionalism = ?,
        landlord_lease_clarity = ?,
        landlord_privacy = ?,
        landlord_deposit = ?,
        landlord_rent_practices = ?,
        landlord_non_retaliation = ?,
        overall_score = ?,
        would_recommend_new = ?,
        review_title = ?,
        landlord_name = ?,
        property_manager_name = ?,
        parking_type = ?,
        pet_types = ?,
        pest_types_experienced = ?,
        review_text = ?,
        comments = ?,
        had_pest_issues = ?,
        had_heat_issues = ?,
        had_water_issues = ?,
        had_security_deposit_issues = ?,
        had_eviction_threat = ?,
        accepts_housing_vouchers = ?,
        safely_lit_at_night = ?,
        status = 'pending',
        ${CLEAR_SENT_BACK_SQL},
        updated_at = unixepoch()
      WHERE id = ?
    `).bind(
      // Preserve the existing unit_type when the (partial) body omits it —
      // binding raw undefined throws D1_TYPE_ERROR.
      body.unit_type ?? existing.unit_type ?? null,
      body.unit_number || null,
      body.bedrooms || null,
      body.bathrooms || null,
      body.square_footage ? parseInt(body.square_footage) : null,
      body.rent_amount ? parseInt(body.rent_amount) : null,
      body.amenities || null,
      body.utilities_included || null,
      body.laundry_type || null,
      body.laundry_cost_per_load ? parseFloat(body.laundry_cost_per_load) : null,
      body.estimated_monthly_utilities ? parseInt(body.estimated_monthly_utilities) : null,
      parseTenureMonths(body.tenure_months),
      moveIn.year,
      moveIn.season,
      moveIn.given,
      moveOut.year,
      moveOut.isCurrentTenant,
      moveOut.season,
      // Unit scores (10)
      scores.unit_structural,
      scores.unit_plumbing,
      scores.unit_electrical,
      scores.unit_climate,
      scores.unit_ventilation,
      scores.unit_pests,
      scores.unit_mold,
      scores.unit_appliances,
      scores.unit_layout,
      scores.unit_accuracy,
      // Building scores (9)
      scores.building_common_areas,
      scores.building_security,
      scores.building_exterior,
      scores.building_noise_neighbors,
      scores.building_noise_external,
      scores.building_mail,
      scores.building_laundry,
      scores.building_parking,
      scores.building_trash,
      // Landlord scores (8)
      scores.landlord_maintenance,
      scores.landlord_communication,
      scores.landlord_professionalism,
      scores.landlord_lease_clarity,
      scores.landlord_privacy,
      scores.landlord_deposit,
      scores.landlord_rent_practices,
      scores.landlord_non_retaliation,
      // Overall
      overallScore,
      wouldRecommendNew,
      body.review_title ?? null,
      body.landlord_name ?? null,
      body.property_manager_name ?? null,
      body.parking_type ?? null,
      body.pet_types ?? null,
      body.pest_types_experienced ?? null,
      body.review_text ?? null,
      body.comments ?? null,
      body.had_pest_issues ? 1 : 0,
      body.had_heat_issues ? 1 : 0,
      body.had_water_issues ? 1 : 0,
      body.had_security_deposit_issues ? 1 : 0,
      body.had_eviction_threat ? 1 : 0,
      body.accepts_housing_vouchers || null,
      body.safely_lit_at_night || null,
      id
    ),
    ]);

    // Editing sends a moderated review back to pending, which hides an approved one until it
    // is approved again. Tell the owner — but only on the transition, so repeated edits of a
    // review that is already pending send nothing more.
    if (existing.status !== 'pending') {
      queueOwnerNotice(context, { kind: 'review_edited', buildingId: existing.building_id });
    }

    // Get building slug for redirect
    const building = await db.prepare('SELECT slug FROM buildings WHERE id = ?')
      .bind(existing.building_id)
      .first<{ slug: string }>();

    return new Response(JSON.stringify({
      success: true,
      buildingSlug: building?.slug
    }), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('Error updating review:', error);
    return new Response(JSON.stringify({ error: 'Failed to update review' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
