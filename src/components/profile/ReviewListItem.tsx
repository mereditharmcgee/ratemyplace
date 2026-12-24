import type { UserReview } from '../../lib/api-types';
import { localityLine } from '../../lib/locality';
import { isSendBackReason, isSentBack } from '../../lib/sendBackReasons';
import { SEND_BACK_PROFILE_LABEL, SEND_BACK_REASON_DESCRIPTIONS } from '../../lib/ownerSlots';
import { VERIFICATION_COPY, verificationPrompt } from '../../lib/verificationNotice';

interface Props {
  review: UserReview;
  /** The button is passed so the dialog it opens can return focus to it. */
  onVerifyClick: (reviewId: string, trigger: HTMLElement) => void;
}

export default function ReviewListItem({ review, onVerifyClick }: Props) {
  const verification = verificationPrompt(review);

  const formatDate = (timestamp: number) => {
    return new Date(timestamp * 1000).toLocaleDateString('en-US', {
      month: 'short',
      year: 'numeric'
    });
  };

  const sentBack = isSentBack(review);
  const sentBackReason = isSendBackReason(review.sent_back_reason) ? SEND_BACK_REASON_DESCRIPTIONS[review.sent_back_reason] : null;

  const getStatusBadge = (review: UserReview) => {
    // Disputed takes priority over underlying status
    if (review.has_open_dispute) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-violet-100 text-violet-700">
          <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
          </svg>
          <span>Disputed</span>
          <span className="text-violet-600">· Under landlord review</span>
        </span>
      );
    }

    // Sent back by an admin (stored as rejected, migration 0044): its own label, never "Rejected".
    if (sentBack) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-amber-100 text-amber-800" data-sent-back-label>
          {SEND_BACK_PROFILE_LABEL}
        </span>
      );
    }

    switch (review.status) {
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-green-100 text-green-700">
            <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
            </svg>
            Approved
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-red-100 text-red-700">
            <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
            </svg>
            Rejected
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-amber-100 text-amber-700">
            <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z" clipRule="evenodd" />
            </svg>
            Pending
          </span>
        );
    }
  };

  return (
    <div className="bg-white border border-gray-200 rounded-[6px] p-4 hover:shadow-md transition-shadow">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-gray-900 truncate">
            {review.building_address}
          </h3>
          <p className="text-sm text-gray-500">
            {localityLine({ address: review.building_address, neighborhood: review.neighborhood, city: review.city })}
          </p>
          {review.review_title && (
            <p className="text-sm text-gray-600 mt-1 italic">"{review.review_title}"</p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 bg-teal-50 px-2 py-1 rounded">
            <svg className="w-4 h-4 text-teal-700" fill="currentColor" viewBox="0 0 20 20">
              <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
            </svg>
            <span className="font-medium text-teal-700">{review.overall_score?.toFixed(1) ?? 'N/A'}</span>
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {getStatusBadge(review)}

        {review.is_verified ? (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-700">
            <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M6.267 3.455a3.066 3.066 0 001.745-.723 3.066 3.066 0 013.976 0 3.066 3.066 0 001.745.723 3.066 3.066 0 012.812 2.812c.051.643.304 1.254.723 1.745a3.066 3.066 0 010 3.976 3.066 3.066 0 00-.723 1.745 3.066 3.066 0 01-2.812 2.812 3.066 3.066 0 00-1.745.723 3.066 3.066 0 01-3.976 0 3.066 3.066 0 00-1.745-.723 3.066 3.066 0 01-2.812-2.812 3.066 3.066 0 00-.723-1.745 3.066 3.066 0 010-3.976 3.066 3.066 0 00.723-1.745 3.066 3.066 0 012.812-2.812zm7.44 5.252a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
            </svg>
            Verified
          </span>
        ) : null}

        <span className="text-xs text-gray-600">
          {formatDate(review.created_at)}
        </span>
      </div>

      {verification.kind === 'verify' && (
        <div className="mt-2 flex items-center gap-2 bg-blue-50 rounded-[6px] px-3 py-2">
          <svg className="w-4 h-4 text-blue-600 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
          </svg>
          <span className="text-xs text-blue-700">{VERIFICATION_COPY.prompt}</span>
          <button
            type="button"
            onClick={(event) => onVerifyClick(review.id, event.currentTarget)}
            className="ml-auto text-xs font-medium text-teal-700 bg-teal-100 px-2 py-1 rounded hover:bg-teal-200 hover:text-teal-800 transition-colors whitespace-nowrap"
          >
            {VERIFICATION_COPY.verifyButton}
          </button>
        </div>
      )}

      {verification.kind === 'pending' && (
        <div className="mt-2 flex items-center gap-2 bg-blue-50 rounded-[6px] px-3 py-2">
          <svg aria-hidden="true" className="w-4 h-4 text-blue-600 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span className="text-xs text-blue-700">{VERIFICATION_COPY.pending}</span>
        </div>
      )}

      {verification.kind === 'rejected' && (
        <div className="mt-2 flex items-start gap-2 bg-blue-50 rounded-[6px] px-3 py-2">
          <svg aria-hidden="true" className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <div className="flex-1 min-w-0 text-xs text-blue-700 space-y-1">
            <p className="font-medium">{VERIFICATION_COPY.rejected}</p>
            {verification.reason && (
              <p className="break-words">
                <span className="font-medium">{VERIFICATION_COPY.reasonLabel}</span> {verification.reason}
              </p>
            )}
            <p>{VERIFICATION_COPY.tryAgain}</p>
            <button
              type="button"
              onClick={(event) => onVerifyClick(review.id, event.currentTarget)}
              className="text-xs font-medium text-teal-700 bg-teal-100 px-2 py-1 rounded hover:bg-teal-200 hover:text-teal-800 transition-colors"
            >
              {VERIFICATION_COPY.tryAgainButton}
            </button>
          </div>
        </div>
      )}

      {sentBack && !review.has_open_dispute && (
        <div className="mt-2 bg-amber-50 border border-amber-200 rounded-[6px] px-3 py-2" data-sent-back>
          {sentBackReason && <p className="text-sm text-amber-900">{sentBackReason}</p>}
          {review.sent_back_note && <p className="mt-1 text-sm text-amber-900 whitespace-pre-line">{review.sent_back_note}</p>}
          <a
            href={`/review/edit/${review.id}`}
            className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-amber-900 underline hover:text-amber-950 transition-colors"
          >
            Edit &amp; Resubmit
          </a>
        </div>
      )}

      {review.status === 'rejected' && !sentBack && !review.has_open_dispute && (
        <div className="mt-2 bg-red-50 border border-red-200 rounded-[6px] px-3 py-2">
          <p className="text-sm text-red-700">
            <span className="font-medium">Rejected:</span>{' '}
            {review.moderation_notes || 'No reason provided'}
          </p>
          <a
            href={`/review/edit/${review.id}`}
            className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-red-700 underline hover:text-red-900 transition-colors"
          >
            Edit &amp; Resubmit
          </a>
        </div>
      )}

      <div className="mt-4 flex gap-2">
        <a
          href={`/review/edit/${review.id}`}
          className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-gray-700 bg-gray-100 rounded-[6px] hover:bg-gray-200 transition-colors"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
          </svg>
          Edit
        </a>
        {review.status === 'approved' && (
          <a
            href={`/building/${review.building_slug}`}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-teal-700 bg-teal-50 rounded-[6px] hover:bg-teal-100 transition-colors"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
            </svg>
            View
          </a>
        )}
      </div>
    </div>
  );
}
