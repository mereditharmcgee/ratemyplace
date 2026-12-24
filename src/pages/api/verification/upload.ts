import type { APIContext } from 'astro';
import { getDB } from '../../../lib/db';
import { getEnv } from '../../../lib/runtime';
import { uploadVerificationImage } from '../../../lib/storage';
import { checkRateLimit, buildRateLimitHeaders, rateLimitSecret } from '../../../lib/rateLimit';
import { generateIdFromEntropySize } from 'lucia';
import { queueOwnerNotice } from '../../../lib/ownerNotify';

export async function POST(context: APIContext): Promise<Response> {
  // Require authentication
  if (!context.locals.user) {
    return new Response(JSON.stringify({ error: 'Authentication required' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  try {
    const db = getDB(context);

    // Rate limit BEFORE parsing the (up to 10 MB) upload. Keyed on user id since
    // the endpoint is authenticated. The "one pending per review" guard below
    // stops re-uploads only while a request is pending — once one is rejected it
    // no longer blocks, so without this a user could loop large uploads and fill
    // the R2 bucket. 10 / hour is well above any honest verification flow.
    const rateLimit = await checkRateLimit(db, context.locals.user.id, 'verification-upload', 10, 3600, rateLimitSecret(getEnv(context)));
    if (!rateLimit.allowed) {
      const status = rateLimit.error ? 503 : 429;
      const message = rateLimit.error
        ? 'Service temporarily unavailable. Please try again in a few minutes.'
        : 'Too many verification uploads. Please try again later.';
      return new Response(JSON.stringify({ error: message }), {
        status,
        headers: { 'Content-Type': 'application/json', ...buildRateLimitHeaders(rateLimit, 10) }
      });
    }

    const formData = await context.request.formData();
    const reviewId = formData.get('review_id') as string;
    const file = formData.get('file') as File;

    if (!reviewId) {
      return new Response(JSON.stringify({ error: 'Review ID is required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (!file || !(file instanceof File)) {
      return new Response(JSON.stringify({ error: 'File is required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Verify user owns this review
    const review = await db.prepare('SELECT user_id, is_verified, building_id FROM reviews WHERE id = ?')
      .bind(reviewId)
      .first<{ user_id: string; is_verified: number; building_id: string }>();

    if (!review) {
      return new Response(JSON.stringify({ error: 'Review not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (review.user_id !== context.locals.user.id) {
      return new Response(JSON.stringify({ error: 'Not authorized to verify this review' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (review.is_verified === 1) {
      return new Response(JSON.stringify({ error: 'Review is already verified' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Check if there's already a pending verification
    const existingVerification = await db.prepare(`
      SELECT id FROM verification_images
      WHERE review_id = ? AND status = 'pending'
    `).bind(reviewId).first();

    if (existingVerification) {
      return new Response(JSON.stringify({
        error: 'A verification request is already pending for this review'
      }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Get R2 bucket
    const bucket = getEnv(context).VERIFICATION_BUCKET;
    if (!bucket) {
      console.error('VERIFICATION_BUCKET not configured');
      return new Response(JSON.stringify({ error: 'Storage not configured' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Upload to R2
    const uploadResult = await uploadVerificationImage(
      bucket,
      context.locals.user.id,
      reviewId,
      file
    );

    if (!uploadResult.success) {
      return new Response(JSON.stringify({ error: uploadResult.error }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Create database record
    const verificationId = generateIdFromEntropySize(10);
    await db.prepare(`
      INSERT INTO verification_images (
        id, review_id, user_id, r2_key, filename, content_type, size_bytes
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(
      verificationId,
      reviewId,
      context.locals.user.id,
      uploadResult.key,
      uploadResult.filename,
      uploadResult.contentType,
      uploadResult.sizeBytes
    ).run();

    queueOwnerNotice(context, { kind: 'verification_upload', buildingId: review.building_id });

    return new Response(JSON.stringify({
      success: true,
      message: 'Verification submitted. Our moderation team will review your document shortly.',
      verificationId
    }), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('Verification upload error:', error);
    return new Response(JSON.stringify({ error: 'Failed to upload verification' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
