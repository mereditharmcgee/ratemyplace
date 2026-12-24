import { useState, useRef, useEffect } from 'react';
import { DISPUTE_REASONS } from '../../lib/disputes';

interface Props {
  siteUrl: string;
}

export default function DisputeForm({ siteUrl }: Props) {
  // Form fields
  const [reviewUrl, setReviewUrl] = useState('');
  const [reviewDates, setReviewDates] = useState('');
  const [reviewWords, setReviewWords] = useState('');
  const [landlordName, setLandlordName] = useState('');
  const [landlordEmail, setLandlordEmail] = useState('');
  const [landlordPhone, setLandlordPhone] = useState('');
  const [disputeReasons, setDisputeReasons] = useState<string[]>([]);
  const [disputeExplanation, setDisputeExplanation] = useState('');

  // UI state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Turnstile bot verification
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const turnstileRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);

  useEffect(() => {
    const renderWidget = () => {
      if (!turnstileRef.current || !window.turnstile || widgetIdRef.current) return;
      widgetIdRef.current = window.turnstile.render(turnstileRef.current, {
        sitekey: '0x4AAAAAACo4KpkxsacPhM2r',
        theme: 'light',
        callback: (token: string) => {
          setTurnstileToken(token);
          // A solved challenge clears the widget's own failure line — and only that line.
          // Turnstile also hands a token over unasked when it renews an expiring one, and a
          // silent renewal must not wipe a server error the reader still has to read, so the
          // clear is narrowed to the exact sentence the failure callbacks below write.
          setError((prev) => (prev === 'Bot verification failed. Please try again.' ? null : prev));
        },
        'expired-callback': () => setTurnstileToken(null),
        // The widget could not reach Cloudflare, or the challenge ran out before it was
        // solved. Neither callback submits, so there is nothing to undo beyond dropping the
        // token and saying so; the reader presses again and the widget re-challenges.
        'error-callback': () => {
          setTurnstileToken(null);
          setError('Bot verification failed. Please try again.');
        },
        'timeout-callback': () => {
          setTurnstileToken(null);
          setError('Bot verification failed. Please try again.');
        },
      });
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      const interval = setInterval(() => {
        if (window.turnstile) {
          clearInterval(interval);
          renderWidget();
        }
      }, 100);
      return () => clearInterval(interval);
    }

    return () => {
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, []);

  // Handle checkbox toggle
  const handleReasonToggle = (reason: string) => {
    if (disputeReasons.includes(reason)) {
      setDisputeReasons(disputeReasons.filter(r => r !== reason));
    } else {
      setDisputeReasons([...disputeReasons, reason]);
    }
  };

  // Client-side validation
  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};

    if (!reviewUrl.trim()) {
      errors.reviewUrl = 'Building page link is required';
    }

    if (!landlordName.trim()) {
      errors.landlordName = 'Your name is required';
    }

    if (!landlordEmail.trim()) {
      errors.landlordEmail = 'Email is required';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(landlordEmail)) {
      errors.landlordEmail = 'Please enter a valid email address';
    }

    if (!landlordPhone.trim()) {
      errors.landlordPhone = 'Phone number is required';
    }

    if (disputeReasons.length === 0) {
      errors.disputeReasons = 'Please select at least one reason';
    }

    if (disputeExplanation.length > 2000) {
      errors.disputeExplanation = 'Explanation must be 2000 characters or less';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // Handle form submission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    if (!turnstileToken) {
      setError('Please complete the bot verification below before submitting.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/disputes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          reviewUrl,
          reviewDates: reviewDates.trim() || undefined,
          reviewWords: reviewWords.trim() || undefined,
          landlordName,
          landlordEmail,
          landlordPhone,
          disputeReasons,
          disputeExplanation: disputeExplanation || undefined,
          turnstileToken,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error || 'Failed to submit dispute');
        // Turnstile tokens are single-use — reset the widget for a retry.
        if (widgetIdRef.current && window.turnstile) window.turnstile.reset(widgetIdRef.current);
        setTurnstileToken(null);
        setLoading(false);
        return;
      }

      // Success
      setSuccess(true);
      setLoading(false);
    } catch (err) {
      console.error('Submit error:', err);
      setError('An unexpected error occurred. Please try again.');
      if (widgetIdRef.current && window.turnstile) window.turnstile.reset(widgetIdRef.current);
      setTurnstileToken(null);
      setLoading(false);
    }
  };

  // Reset form for another submission
  const handleSubmitAnother = () => {
    setReviewUrl('');
    setReviewDates('');
    setReviewWords('');
    setLandlordName('');
    setLandlordEmail('');
    setLandlordPhone('');
    setDisputeReasons([]);
    setDisputeExplanation('');
    setSuccess(false);
    setError(null);
    setFieldErrors({});
    if (widgetIdRef.current && window.turnstile) window.turnstile.reset(widgetIdRef.current);
    setTurnstileToken(null);
  };

  // Success state
  if (success) {
    return (
      <div className="bg-green-50 border-l-4 border-green-400 p-6 rounded">
        <div className="flex">
          <div className="flex-shrink-0">
            <svg className="h-5 w-5 text-green-400" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
            </svg>
          </div>
          <div className="ml-3">
            <h3 className="text-sm font-medium text-green-800">Dispute submitted successfully</h3>
            <div className="mt-2 text-sm text-green-700">
              <p>A confirmation email has been sent to your email address.</p>
              <p className="mt-2">Our admin team will review your dispute and you will be notified if it is upheld.</p>
            </div>
            <div className="mt-4">
              <button
                onClick={handleSubmitAnother}
                className="text-sm font-medium text-green-800 hover:text-green-900 underline"
              >
                Submit another dispute
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Form rendering
  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <div className="bg-red-50 border-l-4 border-red-400 p-4">
          <div className="flex">
            <div className="flex-shrink-0">
              <svg className="h-5 w-5 text-red-400" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
              </svg>
            </div>
            <div className="ml-3">
              <p className="text-sm text-red-700">{error}</p>
            </div>
          </div>
        </div>
      )}

      {/* Which review: reviews have no link of their own, so the building page link plus the
          dates on the review card name it, and its title or first words when two cards show
          the same dates. The API also still takes a #review-{id} link. */}
      <div className="space-y-4">
        <div>
          <label htmlFor="reviewUrl" className="block text-sm font-medium text-gray-700 mb-2">
            Building page link <span className="text-red-700">*</span>
          </label>
          <input
            type="text"
            id="reviewUrl"
            value={reviewUrl}
            onChange={(e) => setReviewUrl(e.target.value)}
            placeholder={`${siteUrl}/building/...`}
            className={`w-full px-3 py-2 border rounded-[4px] shadow-sm focus:ring-teal-700 focus:border-teal-500 ${
              fieldErrors.reviewUrl ? 'border-red-300' : 'border-gray-300'
            }`}
          />
          {fieldErrors.reviewUrl && (
            <p className="mt-1 text-sm text-red-700">{fieldErrors.reviewUrl}</p>
          )}
          <p className="mt-1 text-sm text-gray-600">
            Copy it from your browser's address bar on the building page.
          </p>
        </div>

        <div>
          <label htmlFor="reviewDates" className="block text-sm font-medium text-gray-700 mb-2">
            Dates shown on the review
          </label>
          {/* SLOT(owner): on a small building the card shows years only and never "Current"
              (lib/reviewPrivacy.ts), and the route matches that ("2023", "2021 · 2024"). The
              placeholder below is still the large-building example; new wording for it, or a
              note under this field, is the owner's call. Renders nothing. */}
          <input
            type="text"
            id="reviewDates"
            value={reviewDates}
            onChange={(e) => setReviewDates(e.target.value)}
            placeholder="Fall 2023 · Current"
            maxLength={100}
            className="w-full px-3 py-2 border border-gray-300 rounded-[4px] shadow-sm focus:ring-teal-700 focus:border-teal-500"
          />
          <p className="mt-1 text-sm text-gray-600">
            Needed if the page has more than one review. Copy them from the review.
          </p>
        </div>

        <div>
          <label htmlFor="reviewWords" className="block text-sm font-medium text-gray-700 mb-2">
            Review title or first words
          </label>
          <input
            type="text"
            id="reviewWords"
            value={reviewWords}
            onChange={(e) => setReviewWords(e.target.value)}
            maxLength={200}
            className="w-full px-3 py-2 border border-gray-300 rounded-[4px] shadow-sm focus:ring-teal-700 focus:border-teal-500"
          />
          <p className="mt-1 text-sm text-gray-600">
            Needed if two reviews show the same dates.
          </p>
        </div>
      </div>

      {/* Landlord Information */}
      <div className="border-t pt-6">
        <h3 className="text-lg font-medium text-gray-900 mb-4">Your Information</h3>

        <div className="space-y-4">
          {/* Name */}
          <div>
            <label htmlFor="landlordName" className="block text-sm font-medium text-gray-700 mb-2">
              Name <span className="text-red-700">*</span>
            </label>
            <input
              type="text"
              id="landlordName"
              value={landlordName}
              onChange={(e) => setLandlordName(e.target.value)}
              placeholder="Your full name"
              className={`w-full px-3 py-2 border rounded-[4px] shadow-sm focus:ring-teal-700 focus:border-teal-500 ${
                fieldErrors.landlordName ? 'border-red-300' : 'border-gray-300'
              }`}
            />
            {fieldErrors.landlordName && (
              <p className="mt-1 text-sm text-red-700">{fieldErrors.landlordName}</p>
            )}
          </div>

          {/* Email */}
          <div>
            <label htmlFor="landlordEmail" className="block text-sm font-medium text-gray-700 mb-2">
              Email <span className="text-red-700">*</span>
            </label>
            <input
              type="email"
              id="landlordEmail"
              value={landlordEmail}
              onChange={(e) => setLandlordEmail(e.target.value)}
              placeholder="your.email@example.com"
              className={`w-full px-3 py-2 border rounded-[4px] shadow-sm focus:ring-teal-700 focus:border-teal-500 ${
                fieldErrors.landlordEmail ? 'border-red-300' : 'border-gray-300'
              }`}
            />
            {fieldErrors.landlordEmail && (
              <p className="mt-1 text-sm text-red-700">{fieldErrors.landlordEmail}</p>
            )}
          </div>

          {/* Phone */}
          <div>
            <label htmlFor="landlordPhone" className="block text-sm font-medium text-gray-700 mb-2">
              Phone <span className="text-red-700">*</span>
            </label>
            <input
              type="tel"
              id="landlordPhone"
              value={landlordPhone}
              onChange={(e) => setLandlordPhone(e.target.value)}
              placeholder="(555) 123-4567"
              className={`w-full px-3 py-2 border rounded-[4px] shadow-sm focus:ring-teal-700 focus:border-teal-500 ${
                fieldErrors.landlordPhone ? 'border-red-300' : 'border-gray-300'
              }`}
            />
            {fieldErrors.landlordPhone && (
              <p className="mt-1 text-sm text-red-700">{fieldErrors.landlordPhone}</p>
            )}
          </div>
        </div>
      </div>

      {/* Dispute Reasons */}
      <div className="border-t pt-6">
        <h3 className="text-lg font-medium text-gray-900 mb-2">
          Why are you disputing this review? <span className="text-red-700">*</span>
        </h3>
        <p className="text-sm text-gray-600 mb-4">Select all that apply</p>

        <div className="space-y-1">
          {DISPUTE_REASONS.map((reason) => (
            <label
              key={reason}
              htmlFor={`reason-${reason}`}
              className="flex items-center gap-2 py-3 cursor-pointer"
            >
              <input
                type="checkbox"
                id={`reason-${reason}`}
                checked={disputeReasons.includes(reason)}
                onChange={() => handleReasonToggle(reason)}
                className="h-5 w-5 accent-teal-700"
              />
              <span className="text-sm text-gray-700">{reason}</span>
            </label>
          ))}
        </div>
        {fieldErrors.disputeReasons && (
          <p className="mt-2 text-sm text-red-700">{fieldErrors.disputeReasons}</p>
        )}
      </div>

      {/* Additional Explanation */}
      <div className="border-t pt-6">
        <label htmlFor="disputeExplanation" className="block text-sm font-medium text-gray-700 mb-2">
          Additional details (optional)
        </label>
        <textarea
          id="disputeExplanation"
          value={disputeExplanation}
          onChange={(e) => setDisputeExplanation(e.target.value)}
          placeholder="Provide any additional context that supports your dispute..."
          rows={6}
          maxLength={2000}
          className={`w-full px-3 py-2 border rounded-[4px] shadow-sm focus:ring-teal-700 focus:border-teal-500 ${
            fieldErrors.disputeExplanation ? 'border-red-300' : 'border-gray-300'
          }`}
        />
        {fieldErrors.disputeExplanation && (
          <p className="mt-1 text-sm text-red-700">{fieldErrors.disputeExplanation}</p>
        )}
        <p className="mt-1 text-sm text-gray-600">
          {disputeExplanation.length}/2000 characters
        </p>
      </div>

      {/* Turnstile bot verification */}
      <div className="border-t pt-6">
        <div ref={turnstileRef} className="flex justify-center"></div>
      </div>

      {/* Submit Button */}
      <div className="border-t pt-6">
        <button
          type="submit"
          disabled={loading || !turnstileToken}
          className="w-full h-11 flex items-center justify-center bg-teal-700 text-white px-6 rounded-[4px] font-semibold hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-700 focus:ring-offset-2 disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors"
        >
          {loading ? 'Submitting...' : 'Submit Dispute'}
        </button>
      </div>
    </form>
  );
}
