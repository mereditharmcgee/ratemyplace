import { Resend } from 'resend';
import type { CreateEmailOptions } from 'resend';
import { formatEasternDateTime } from './format';
import { SEND_BACK_EMAIL_BODY, SEND_BACK_EMAIL_SUBJECT, SEND_BACK_REASON_DESCRIPTIONS, slotIsEmpty } from './ownerSlots';
import type { SendBackReason } from './sendBackReasons';

/**
 * Why a send did not go out, in a form the email tracker can store and the admin dashboard
 * can label. `not_configured`: no RESEND_API_KEY. `provider_error`: Resend answered with an
 * error. `exception`: the call threw before Resend answered (network, runtime).
 */
export type EmailFailureReason = 'not_configured' | 'provider_error' | 'exception';

export interface EmailResult {
  success: boolean;
  /** Human-readable detail. For a provider error it is Resend's message, which can echo the recipient: never store or log it. */
  error?: string;
  messageId?: string;
  /** Set on every failure built by `deliver`. */
  reason?: EmailFailureReason;
  /** provider_error: Resend's error name (an enum). exception: the thrown error's class name. */
  code?: string;
  /** provider_error: Resend's HTTP status, or null when it gave none. */
  httpStatus?: number | null;
}

/**
 * The inbox that owner notices and the contact-form notification go to. A real Google
 * Workspace mailbox; there is deliberately no env var for it.
 */
export const OWNER_NOTIFY_EMAIL = 'meredith@ratemyplace.org';

/**
 * The one Resend call in this module. Every send builds its message and hands it here, so a
 * missing key, a Resend error and a thrown call each come back as a typed failure instead of
 * a console line. Nothing is logged here: callers wrap the send in `trackEmail` /
 * `trackSend` (`emailHealth.ts`, `trackSend.ts`), which log without the address and record
 * the failure for /admin.
 */
async function deliver(apiKey: string, message: CreateEmailOptions): Promise<EmailResult> {
  if (!apiKey) {
    return { success: false, error: 'Email service not configured', reason: 'not_configured' };
  }

  try {
    const resend = new Resend(apiKey);
    const { data, error } = await resend.emails.send(message);

    if (error) {
      return {
        success: false,
        error: error.message,
        reason: 'provider_error',
        code: error.name,
        httpStatus: error.statusCode ?? null,
      };
    }

    return { success: true, messageId: data?.id };
  } catch (err) {
    return {
      success: false,
      error: 'Failed to send email',
      reason: 'exception',
      code: err instanceof Error ? err.name : typeof err,
    };
  }
}

/**
 * Escape HTML metacharacters before interpolating user-controlled values into
 * email HTML. These emails are DKIM-signed and sent from our own domain, so an
 * unescaped `<a>`/`<img>` in a dispute reason or contact message turns us into a
 * phishing relay. String() coerces non-string inputs (defends against JSON
 * type-confusion, e.g. an array/number arriving in a "reason" field).
 *
 * Do NOT apply to trusted constants (copy strings) or system-generated URLs —
 * escaping a URL's query `&` would corrupt the link.
 */
function escapeHtml(value: unknown): string {
  if (value == null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Send verification email to user
 *
 * @param apiKey - Resend API key from environment
 * @param siteUrl - Base URL for verification link
 * @param toEmail - User's email address
 * @param token - Verification token
 */
export async function sendVerificationEmail(
  apiKey: string,
  siteUrl: string,
  toEmail: string,
  token: string
): Promise<EmailResult> {
  const verificationUrl = `${siteUrl}/api/auth/verify-email?token=${token}`;

  return deliver(apiKey, {
    from: 'RateMyPlace Boston <noreply@ratemyplace.org>',
    to: toEmail,
    subject: 'Verify your email',
    html: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h2 style="color: #0d9488;">Verify your email</h2>

  <p>Confirm your email so you can post reviews. The next tenant is reading.</p>

  <p style="margin: 30px 0;">
    <a href="${verificationUrl}"
       style="background-color: #0f766e; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block;">
      Verify email
    </a>
  </p>

  <p style="color: #666; font-size: 14px;">
    Or copy and paste this link into your browser:<br>
    <a href="${verificationUrl}" style="color: #0f766e; word-break: break-all;">${verificationUrl}</a>
  </p>

  <p style="color: #666; font-size: 14px;">This link will expire in 24 hours.</p>

  <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;">

  <p style="color: #6b7280; font-size: 12px;">
    If you didn't create an account on RateMyPlace Boston, you can safely ignore this email.
  </p>
</body>
</html>
      `,
  });
}

/**
 * Send password reset email to user
 *
 * @param apiKey - Resend API key from environment
 * @param siteUrl - Base URL for reset link
 * @param toEmail - User's email address
 * @param token - Password reset token
 */
export async function sendPasswordResetEmail(
  apiKey: string,
  siteUrl: string,
  toEmail: string,
  token: string
): Promise<EmailResult> {
  const resetUrl = `${siteUrl}/auth/reset-password?token=${token}`;

  return deliver(apiKey, {
    from: 'RateMyPlace Boston <noreply@ratemyplace.org>',
    to: toEmail,
    subject: 'Reset your password',
    html: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h2 style="color: #0d9488;">Reset Your Password</h2>

  <p>We received a request to reset your password for your RateMyPlace Boston account.</p>

  <p style="margin: 30px 0;">
    <a href="${resetUrl}"
       style="background-color: #0f766e; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block;">
      Reset Password
    </a>
  </p>

  <p style="color: #666; font-size: 14px;">
    Or copy and paste this link into your browser:<br>
    <a href="${resetUrl}" style="color: #0f766e; word-break: break-all;">${resetUrl}</a>
  </p>

  <p style="color: #dc2626; font-size: 14px; font-weight: 500;">This link will expire in 1 hour.</p>

  <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;">

  <p style="color: #6b7280; font-size: 12px;">
    If you didn't request a password reset, you can safely ignore this email. Your password will not be changed.
  </p>
</body>
</html>
      `,
  });
}

/**
 * Send dispute confirmation email to landlord
 *
 * @param apiKey - Resend API key from environment
 * @param siteUrl - Base URL for site reference
 * @param toEmail - Landlord's email address
 * @param disputeDetails - Details about the dispute
 */
export async function sendDisputeConfirmationEmail(
  apiKey: string,
  siteUrl: string,
  toEmail: string,
  disputeDetails: {
    landlordName: string;
    buildingAddress: string;
    disputeReasons: string[];
    disputeExplanation?: string;
  }
): Promise<EmailResult> {
  const reasonsList = disputeDetails.disputeReasons
    .map(reason => `<li>${escapeHtml(reason)}</li>`)
    .join('');

  return deliver(apiKey, {
    // Sent from meredith@ so landlord replies (questions, supplementary
    // evidence, follow-ups) land in the Workspace inbox.
    from: 'RateMyPlace Boston <meredith@ratemyplace.org>',
    to: toEmail,
    subject: 'We received your dispute',
    html: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h2 style="color: #0d9488;">We received your dispute</h2>

  <p>Hi ${escapeHtml(disputeDetails.landlordName)},</p>

  <p>Your dispute about the review at <strong>${escapeHtml(disputeDetails.buildingAddress)}</strong> is in our queue.</p>

  <div style="background-color: #f9fafb; border-left: 4px solid #0d9488; padding: 16px; margin: 20px 0;">
    <p style="margin: 0 0 10px 0;"><strong>Reasons cited:</strong></p>
    <ul style="margin: 0; padding-left: 20px;">
      ${reasonsList}
    </ul>
    ${disputeDetails.disputeExplanation ? `
    <p style="margin: 16px 0 0 0;"><strong>Your explanation:</strong></p>
    <p style="margin: 8px 0 0 0; color: #666;">${escapeHtml(disputeDetails.disputeExplanation)}</p>
    ` : ''}
  </div>

  <p>We'll review and follow up by email with the outcome, whether we uphold, partially uphold, or dismiss the dispute.</p>

  <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;">

  <p style="color: #6b7280; font-size: 12px;">
    Sent automatically. Reach us via <a href="https://ratemyplace.org/contact" style="color: #0f766e;">ratemyplace.org/contact</a> for follow-ups.
  </p>
</body>
</html>
      `,
  });
}

/**
 * Send contact form confirmation email to submitter
 *
 * @param apiKey - Resend API key from environment
 * @param toEmail - Submitter's email address
 * @param toName - Submitter's name
 * @param category - Contact category (general, privacy, support, landlord)
 */
export async function sendContactConfirmationEmail(
  apiKey: string,
  toEmail: string,
  toName: string,
  category: string
): Promise<EmailResult> {
  const categoryLabels: Record<string, string> = {
    general: 'general inquiry',
    privacy: 'privacy concern',
    support: 'support request',
    landlord: 'landlord/property manager inquiry',
  };
  const categoryLabel = categoryLabels[category] || 'inquiry';

  return deliver(apiKey, {
    // Sent from meredith@ (Google Workspace inbox) so replies land in a real
    // person's inbox. This makes the "reply or use the form" footer below honest.
    from: 'RateMyPlace Boston <meredith@ratemyplace.org>',
    to: toEmail,
    replyTo: 'meredith@ratemyplace.org',
    subject: 'We received your message',
    html: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h2 style="color: #0d9488;">We received your message</h2>

  <p>Hi ${escapeHtml(toName)},</p>

  <p>We've got your ${categoryLabel} and will reply within 2-3 business days.</p>

  <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;">

  <p style="color: #6b7280; font-size: 12px;">
    Sent automatically. Reply to this email or use <a href="https://ratemyplace.org/contact" style="color: #0f766e;">ratemyplace.org/contact</a>. Both reach us.
  </p>
</body>
</html>
      `,
  });
}

/**
 * Send contact form notification email to admin
 *
 * @param apiKey - Resend API key from environment
 * @param submitterName - Name of the person who submitted
 * @param submitterEmail - Email of the person who submitted
 * @param category - Contact category
 * @param messagePreview - First 200 chars of the message
 */
export async function sendContactNotificationEmail(
  apiKey: string,
  submitterName: string,
  submitterEmail: string,
  category: string,
  messagePreview: string
): Promise<EmailResult> {
  return deliver(apiKey, {
    // System-to-admin alert: keep noreply@ as sender (avoids meredith@→meredith@
    // self-email pattern that Gmail sometimes filters as noise). Recipient is
    // meredith@ (Workspace inbox).
    from: 'RateMyPlace Boston <noreply@ratemyplace.org>',
    to: OWNER_NOTIFY_EMAIL,
    subject: `New contact: ${category} from ${submitterName}`,
    html: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h2 style="color: #0d9488;">New Contact Form Submission</h2>

  <div style="background-color: #f9fafb; border-left: 4px solid #0d9488; padding: 16px; margin: 20px 0;">
    <p style="margin: 0 0 8px 0;"><strong>Name:</strong> ${escapeHtml(submitterName)}</p>
    <p style="margin: 0 0 8px 0;"><strong>Email:</strong> <a href="mailto:${encodeURIComponent(submitterEmail)}" style="color: #0f766e;">${escapeHtml(submitterEmail)}</a></p>
    <p style="margin: 0 0 8px 0;"><strong>Category:</strong> ${escapeHtml(category)}</p>
    <p style="margin: 16px 0 4px 0;"><strong>Message preview:</strong></p>
    <p style="margin: 0; color: #666;">${escapeHtml(messagePreview)}</p>
  </div>

  <p style="color: #666; font-size: 14px;">
    View all submissions at <a href="https://ratemyplace.org/admin/contact" style="color: #0f766e;">ratemyplace.org/admin/contact</a>
  </p>

  <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;">

  <p style="color: #6b7280; font-size: 12px;">This is an automated admin notification from RateMyPlace Boston.</p>
</body>
</html>
      `,
  });
}

/**
 * Send dispute resolution email to landlord. Handles all three resolution
 * outcomes (upheld, dismissed, partially upheld) so a landlord always hears
 * back, regardless of which way the dispute lands.
 *
 * @param apiKey - Resend API key from environment
 * @param toEmail - Landlord's email address
 * @param landlordName - Landlord's name
 * @param outcome - Resolution outcome ('uphold' | 'dismiss' | 'partially_valid')
 * @param resolutionNotes - Admin's resolution notes (shown verbatim)
 */
export type DisputeResolutionOutcome = 'uphold' | 'dismiss' | 'partially_valid';

interface DisputeOutcomeCopy {
  subject: string;
  heading: string;
  lede: string;
}

// Resolving a dispute changes nothing on the review by itself: an admin who acts on a
// review does it separately (for example by rejecting it), and says so in the notes. So
// each lede states the decision and points at the notes, never claims an action was taken.
const DISPUTE_OUTCOME_COPY: Record<DisputeResolutionOutcome, DisputeOutcomeCopy> = {
  uphold: {
    subject: 'We upheld your dispute',
    heading: 'We upheld your dispute',
    lede: 'We reviewed your dispute against our <a href="https://ratemyplace.org/guidelines" style="color: #0f766e;">content guidelines</a> and decided to uphold it. Any action we took on the review is described in the notes below.',
  },
  dismiss: {
    subject: 'We did not uphold your dispute',
    heading: 'We did not uphold your dispute',
    lede: 'We reviewed your dispute and decided not to uphold it. The review stands. Reviews can be valid even when a landlord disagrees, so long as they meet our <a href="https://ratemyplace.org/guidelines" style="color: #0f766e;">content guidelines</a>. Our reasons are in the notes below.',
  },
  partially_valid: {
    subject: 'We partially upheld your dispute',
    heading: 'We partially upheld your dispute',
    lede: 'We reviewed your dispute and found some of your concerns valid, but not all of them. Any action we took on the review is described in the notes below.',
  },
};

export async function sendDisputeResolutionEmail(
  apiKey: string,
  toEmail: string,
  landlordName: string,
  outcome: DisputeResolutionOutcome,
  resolutionNotes: string
): Promise<EmailResult> {
  const copy = DISPUTE_OUTCOME_COPY[outcome];

  return deliver(apiKey, {
    // Sent from meredith@ so landlord replies (questions about the outcome,
    // appeals, follow-ups) land in the Workspace inbox.
    from: 'RateMyPlace Boston <meredith@ratemyplace.org>',
    to: toEmail,
    subject: copy.subject,
    html: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h2 style="color: #0d9488;">${copy.heading}</h2>

  <p>Hi ${escapeHtml(landlordName)},</p>

  <p>${copy.lede}</p>

  <div style="background-color: #f9fafb; border-left: 4px solid #0d9488; padding: 16px; margin: 20px 0;">
    <p style="margin: 0 0 10px 0;"><strong>Resolution notes:</strong></p>
    <p style="margin: 0; color: #666;">${escapeHtml(resolutionNotes)}</p>
  </div>

  <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;">

  <p style="color: #6b7280; font-size: 12px;">
    Sent automatically. Reach us via <a href="https://ratemyplace.org/contact" style="color: #0f766e;">ratemyplace.org/contact</a>.
  </p>
</body>
</html>
      `,
  });
}


/**
 * Send review-rejected email to the reviewer. Sent in addition to the in-app
 * notification — a tenant who put real time into a review and gets it rejected
 * may not log back in to find out, so the email surface is the load-bearing
 * channel for telling them what happened and what to do next.
 *
 * @param apiKey - Resend API key from environment
 * @param siteUrl - Base URL for profile/edit links
 * @param toEmail - Reviewer's email address
 * @param buildingAddress - Address of the reviewed building (for context)
 * @param rejectionReason - Moderator's notes on why the review was rejected
 *                          (may be null/empty if moderator didn't supply one)
 */
export async function sendReviewRejectedEmail(
  apiKey: string,
  siteUrl: string,
  toEmail: string,
  buildingAddress: string,
  rejectionReason: string | null
): Promise<EmailResult> {
  const profileUrl = `${siteUrl}/profile`;
  const guidelinesUrl = `${siteUrl}/guidelines`;

  // The reason block only renders when the moderator supplied notes. If they
  // didn't, the email still ships — silence on rejection is worse than a
  // generic "see guidelines" pointer.
  const reasonBlock = rejectionReason && rejectionReason.trim()
    ? `
  <div style="background-color: #f9fafb; border-left: 4px solid #0d9488; padding: 16px; margin: 20px 0;">
    <p style="margin: 0 0 10px 0;"><strong>What we noted:</strong></p>
    <p style="margin: 0; color: #666;">${escapeHtml(rejectionReason)}</p>
  </div>
`
    : '';

  return deliver(apiKey, {
    // Sent from meredith@ so reviewers can reply with questions about why their
    // review was rejected (the most relationship-sensitive email surface). Replies
    // land in the Workspace inbox.
    from: 'RateMyPlace Boston <meredith@ratemyplace.org>',
    to: toEmail,
    subject: 'Your review wasn\'t published',
    html: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h2 style="color: #0d9488;">Your review wasn't published</h2>

  <p>We didn't publish your review of <strong>${escapeHtml(buildingAddress)}</strong>. It didn't meet our <a href="${guidelinesUrl}" style="color: #0f766e;">content guidelines</a>.</p>
${reasonBlock}
  <p>You can edit and resubmit from your <a href="${profileUrl}" style="color: #0f766e;">profile</a>. Most rejections are about specific fixes (removing names, dates, or other identifying details), not the substance of what you experienced.</p>

  <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;">

  <p style="color: #6b7280; font-size: 12px;">
    Sent automatically. Reach us via <a href="https://ratemyplace.org/contact" style="color: #0f766e;">ratemyplace.org/contact</a> if you think this was a mistake.
  </p>
</body>
</html>
      `,
  });
}


/** The subject (and heading) of the email that says a tenancy document was not accepted. */
export const VERIFICATION_REJECTED_SUBJECT = 'We could not verify your tenancy';

/**
 * Tell a reviewer that the proof-of-address document they sent was not accepted, why (when
 * the moderator said), and how to send a different one. Sent alongside the in-app notice, and
 * only when the author has not turned off "Email me when my review status changes"
 * (`wantsReviewStatusEmail`). An approval sends no email: the badge and the in-app notice
 * cover it. Never names the document: its filename is the tenant's own and often names their
 * address or unit, and the decision blanks it.
 *
 * @param apiKey - Resend API key from environment
 * @param siteUrl - Base URL for the profile link
 * @param toEmail - The review author's email address
 * @param buildingAddress - Address of the reviewed building (for context)
 * @param rejectionReason - The moderator's reason, or null/blank when they gave none
 */
export async function sendVerificationRejectedEmail(
  apiKey: string,
  siteUrl: string,
  toEmail: string,
  buildingAddress: string,
  rejectionReason: string | null
): Promise<EmailResult> {
  const profileUrl = `${siteUrl}/profile`;

  const reasonBlock = rejectionReason && rejectionReason.trim()
    ? `
  <div style="background-color: #f9fafb; border-left: 4px solid #0d9488; padding: 16px; margin: 20px 0;">
    <p style="margin: 0 0 10px 0;"><strong>What we noted:</strong></p>
    <p style="margin: 0; color: #666;">${escapeHtml(rejectionReason)}</p>
  </div>
`
    : '';

  return deliver(apiKey, {
    // From meredith@, like the review-not-published email, so a reply with a question lands
    // in the Workspace inbox.
    from: 'RateMyPlace Boston <meredith@ratemyplace.org>',
    to: toEmail,
    subject: VERIFICATION_REJECTED_SUBJECT,
    html: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h2 style="color: #0d9488;">${VERIFICATION_REJECTED_SUBJECT}</h2>

  <p>Thank you for sending a document to verify your review of <strong>${escapeHtml(buildingAddress)}</strong>. We could not use it to confirm that you lived there.</p>
${reasonBlock}
  <p>Your review has not changed. It just does not have the Residency verified badge yet.</p>

  <p>To try again, open My Reviews on your <a href="${profileUrl}" style="color: #0f766e;">profile</a> and choose Send a different document. A lease, a utility bill, a rent receipt or a piece of mail with your name and this address all work. You can cover account numbers and other private details first.</p>

  <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;">

  <p style="color: #6b7280; font-size: 12px;">
    Sent automatically. Reach us via <a href="https://ratemyplace.org/contact" style="color: #0f766e;">ratemyplace.org/contact</a> if you think this was a mistake.
  </p>
</body>
</html>
      `,
  });
}

/**
 * Whether the owner has written the send-back email (privacy round 1, piece 5): both its
 * subject and body slots in `ownerSlots.ts` hold wording. Until then the send-back route skips
 * the email and logs that it did; the send-back itself and the in-app notification still happen.
 */
export function sendBackEmailWritten(): boolean {
  return !slotIsEmpty(SEND_BACK_EMAIL_SUBJECT) && !slotIsEmpty(SEND_BACK_EMAIL_BODY);
}

/**
 * Send-back email to a review's author. Every sentence in it is the owner's: the subject and
 * opening text are slots, the reason's description is a slot, and the note is the admin's
 * own. The address and note are escaped; the profile link is the bare URL. Callers check
 * `sendBackEmailWritten()` first; called with the slots empty it refuses as `not_configured`
 * rather than send an empty email.
 */
export async function sendReviewSentBackEmail(
  apiKey: string,
  siteUrl: string,
  toEmail: string,
  buildingAddress: string,
  reason: SendBackReason,
  note: string | null
): Promise<EmailResult> {
  if (!sendBackEmailWritten()) {
    return { success: false, error: 'Send-back email not written yet', reason: 'not_configured' };
  }
  const profileUrl = `${siteUrl}/profile`;
  const fill = (text: string) => escapeHtml(text).split('{address}').join(`<strong>${escapeHtml(buildingAddress)}</strong>`);
  const paragraphs = SEND_BACK_EMAIL_BODY.split(/\r?\n\s*\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '')
    .map((paragraph) => `  <p>${fill(paragraph)}</p>`)
    .join('\n');
  const reasonText = SEND_BACK_REASON_DESCRIPTIONS[reason];
  const reasonBlock = slotIsEmpty(reasonText) ? '' : `  <p>${fill(reasonText)}</p>
`;
  const noteBlock = note && note.trim()
    ? `
  <div style="background-color: #f9fafb; border-left: 4px solid #0d9488; padding: 16px; margin: 20px 0;">
    <p style="margin: 0; color: #666;">${escapeHtml(note)}</p>
  </div>
`
    : '';

  return deliver(apiKey, {
    // From meredith@, like the rejection email, so a reviewer can reply with a question.
    from: 'RateMyPlace Boston <meredith@ratemyplace.org>',
    to: toEmail,
    subject: SEND_BACK_EMAIL_SUBJECT.split('{address}').join(buildingAddress),
    html: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
${paragraphs}
${reasonBlock}${noteBlock}
  <p><a href="${profileUrl}" style="color: #0f766e;">${profileUrl}</a></p>
</body>
</html>
      `,
  });
}

/**
 * Outcome of an admin's resolution of a public-record correction report.
 * Mirrors `CorrectionResolution` in `lib/records/corrections.ts` — kept as its
 * own type here so `email.ts` stays free of records-module imports.
 */
export type RecordCorrectionOutcome = 'repulled_unchanged' | 'repulled_updated' | 'source_mismatch_noted';

/**
 * Trusted copy constants — interpolated raw, never through escapeHtml (see the
 * escapeHtml doc comment). Deliberately says nothing about *what* the filer
 * claimed and names no admin: the person who filed the report is anonymous to
 * us beyond an optional email, and the report itself is not public.
 */
const RECORD_CORRECTION_OUTCOME_COPY: Record<
  RecordCorrectionOutcome,
  { subject: string; heading: string; lede: string }
> = {
  repulled_unchanged: {
    subject: 'We re-checked the public record you reported',
    heading: 'We re-checked the public record you reported',
    lede: "We pulled the record again from the city's primary source. It still shows what our page shows, so nothing changed.",
  },
  repulled_updated: {
    subject: 'The public record you reported has been updated',
    heading: 'The public record you reported has been updated',
    lede: "We pulled the record again from the city's primary source. The source had changed, and the page now reflects it.",
  },
  source_mismatch_noted: {
    subject: 'We noted a mismatch in the public record you reported',
    heading: 'We noted a mismatch in the public record you reported',
    lede: "We pulled the record again. The city's own data still disagrees with what you told us, so we have added a dated note to that section rather than editing the record by hand.",
  },
};

/**
 * Tell someone who reported a wrong public record what came of it.
 *
 * @param apiKey - Resend API key from environment
 * @param toEmail - Filer's contact email (optional on the report; caller skips the send when absent)
 * @param buildingAddress - Address of the building whose record was reported (user-controlled → escaped)
 * @param buildingUrl - System-generated link to the building page's records section (NOT escaped)
 * @param outcome - How the admin resolved the report
 */
export async function sendRecordCorrectionOutcomeEmail(
  apiKey: string,
  toEmail: string,
  buildingAddress: string,
  buildingUrl: string,
  outcome: RecordCorrectionOutcome
): Promise<EmailResult> {
  const copy = RECORD_CORRECTION_OUTCOME_COPY[outcome];

  return deliver(apiKey, {
    from: 'RateMyPlace Boston <noreply@ratemyplace.org>',
    to: toEmail,
    subject: copy.subject,
    html: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h2 style="color: #0d9488;">${copy.heading}</h2>

  <p>You reported a public record for <strong>${escapeHtml(buildingAddress)}</strong>.</p>

  <p>${copy.lede}</p>

  <p><a href="${buildingUrl}" style="color: #0f766e;">View the building page</a></p>

  <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;">

  <p style="color: #6b7280; font-size: 12px;">
    Sent automatically. Reach us via <a href="https://ratemyplace.org/contact" style="color: #0f766e;">ratemyplace.org/contact</a>.
  </p>
</body>
</html>
      `,
  });
}

/**
 * The records scheduler's first email: the city-wide fill just paused itself, either because
 * the records fixture failed or because a source is erroring past its threshold.
 *
 * Plain text, not HTML. This goes to the maintainer, not to a member of the public, and its
 * body is a diagnostic report — failed check labels, per-source row counts, error rates —
 * that reads better monospaced in a terminal-shaped inbox than dressed up in a template.
 * Nothing in it is user-supplied, so there is nothing here for escapeHtml to protect.
 *
 * @param apiKey - Resend API key
 * @param toEmail - Maintainer address (the Worker binding, not a user record)
 * @param subject - Subject line, composed by the scheduler
 * @param body - Plain-text body, composed by the scheduler
 */
export async function sendRecordsBreakerEmail(
  apiKey: string,
  toEmail: string,
  subject: string,
  body: string
): Promise<EmailResult> {
  return sendRecordsSchedulerEmail(apiKey, toEmail, subject, body);
}

/**
 * The records scheduler's second email: the daily planner lifted a pause the breaker had put
 * on because the records fixture failed, now that the fixture passes again. Same plain-text
 * shape and same recipient as the pause email, so the two read as a pair in the inbox.
 *
 * @param apiKey - Resend API key
 * @param toEmail - Maintainer address (the Worker binding, not a user record)
 * @param subject - Subject line, composed by the scheduler
 * @param body - Plain-text body, composed by the scheduler
 */
export async function sendRecordsResumedEmail(
  apiKey: string,
  toEmail: string,
  subject: string,
  body: string
): Promise<EmailResult> {
  return sendRecordsSchedulerEmail(apiKey, toEmail, subject, body);
}

/** The one plain-text send both scheduler emails share. */
async function sendRecordsSchedulerEmail(
  apiKey: string,
  toEmail: string,
  subject: string,
  body: string
): Promise<EmailResult> {
  return deliver(apiKey, {
    from: 'RateMyPlace Boston <noreply@ratemyplace.org>',
    to: toEmail,
    subject,
    text: body,
  });
}

/** Every intake that needs the owner's action and gets a notice. */
export const OWNER_NOTICE_KINDS = [
  'review_submitted',
  'review_edited',
  'bug_report',
  'record_correction',
  'dispute',
  'verification_upload',
] as const;

export type OwnerNoticeKind = (typeof OWNER_NOTICE_KINDS)[number];

/** A building address longer than this is cut, so one odd row cannot balloon a notice. */
export const OWNER_NOTICE_MAX_ADDRESS = 200;

/** Trusted copy constants — interpolated raw, never through escapeHtml. */
const OWNER_NOTICE_COPY: Record<OwnerNoticeKind, { subject: string; lede: string; cta: string }> = {
  review_submitted: {
    subject: 'New review to moderate',
    lede: 'A new review is waiting in the moderation queue. It stays hidden until you approve it.',
    cta: 'Open pending reviews',
  },
  review_edited: {
    subject: 'Edited review to re-moderate',
    lede: 'A reviewer edited a review you had already moderated. Editing sends it back to pending, so it is hidden until you approve it again.',
    cta: 'Open pending reviews',
  },
  bug_report: {
    subject: 'New bug report',
    lede: 'Someone filed a bug report.',
    cta: 'Open bug reports',
  },
  record_correction: {
    subject: 'New public record correction',
    lede: "Someone reported an error in a building's public records.",
    cta: 'Open record corrections',
  },
  dispute: {
    subject: 'New landlord dispute',
    lede: 'A landlord filed a dispute about a review.',
    cta: 'Open disputes',
  },
  verification_upload: {
    subject: 'New tenancy document to verify',
    lede: 'A reviewer uploaded a document to verify their tenancy.',
    cta: 'Open verification requests',
  },
};

function truncateAddress(address: string): string {
  return address.length > OWNER_NOTICE_MAX_ADDRESS ? `${address.slice(0, OWNER_NOTICE_MAX_ADDRESS)}\u2026` : address;
}

/**
 * Tell the owner that an intake is waiting on them.
 *
 * Carries no PII by construction: a kind, a building address (public on the building page
 * anyway), the time it arrived, and a link to the admin queue. No review text, no names, no
 * tenant or landlord email — the admin page holds those behind sign-in.
 *
 * The subject is system text plus an Eastern time suffix (no user input, so no header
 * injection); the suffix also stops Gmail threading every notice into one conversation.
 *
 * @param apiKey - Resend API key
 * @param toEmail - The owner inbox (OWNER_NOTIFY_EMAIL)
 * @param notice.adminUrl - System-generated admin link (NOT escaped)
 */
export async function sendOwnerNoticeEmail(
  apiKey: string,
  toEmail: string,
  notice: { kind: OwnerNoticeKind; buildingAddress: string | null; receivedAt: number; adminUrl: string }
): Promise<EmailResult> {
  const copy = OWNER_NOTICE_COPY[notice.kind];
  const received = formatEasternDateTime(notice.receivedAt);
  const buildingLine = notice.buildingAddress
    ? `
    <p style="margin: 0 0 8px 0;">Building: ${escapeHtml(truncateAddress(notice.buildingAddress))}</p>`
    : '';

  return deliver(apiKey, {
    from: 'RateMyPlace Boston <noreply@ratemyplace.org>',
    to: toEmail,
    subject: `${copy.subject} (${received})`,
    html: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h2 style="color: #0d9488;">${copy.subject}</h2>

  <p>${copy.lede}</p>

  <div style="background-color: #f9fafb; border-left: 4px solid #0d9488; padding: 16px; margin: 20px 0;">${buildingLine}
    <p style="margin: 0;">Received: ${received}</p>
  </div>

  <p style="margin: 30px 0;">
    <a href="${notice.adminUrl}"
       style="background-color: #0f766e; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block;">
      ${copy.cta}
    </a>
  </p>

  <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;">

  <p style="color: #6b7280; font-size: 12px;">This is an automated admin notification from RateMyPlace Boston.</p>
</body>
</html>
      `,
  });
}
