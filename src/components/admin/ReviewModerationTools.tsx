import { useEffect, useRef, useState } from 'react';
import type { ModerationView, RedactionView } from '../../lib/moderation';
import type { RedactionStatus, TextSegment } from '../../lib/redaction';
import {
  REDACTION_ANSWER_FIELDS,
  REDACTION_FIELD_LABELS,
  REDACTION_TEXT_FIELDS,
  type RedactionField,
  type RedactionTextField,
} from '../../lib/redactionFields';
import { SEND_BACK_REASONS, SEND_BACK_REASON_ADMIN_LABELS, isSendBackReason, type SendBackReason } from '../../lib/sendBackReasons';
import { redactionHits, spanSelectionProblem, type RedactionHit } from '../../lib/redactionMatch';

// The moderator tools on one review in the admin reviews panel (privacy round 1, piece 5).
// They replace the old "Edit review" link, which only opened the author's own edit page and
// so sent an admin away. Everything here is admin-only wording; nothing renders publicly.
//
// Redact: select words in a text field and press "Redact selection", or remove a whole field
// or answer. A selection hides those words, as whole words in any letter case, everywhere in
// the title, text and comments; before it is saved the panel shows how many places that is,
// with a short preview of each (redactionMatch.ts counts them the same way the server does). The review row never changes; public pages hide the redacted parts at render
// time. Undo keeps the row and marks it undone. Every action writes an audit row server-side.

interface Props {
  reviewId: string;
  /** Called after a send-back so the row's status pill and filters update. */
  onSentBack: () => void;
}

const STATUS_LABELS: Record<RedactionStatus, string> = {
  active: 'Hiding it',
  refound: 'Hiding it (author edited the field; found again)',
  changed: 'Hiding the field (author has edited it since)',
  stale: 'Stale: the author edited the field and the words are gone. Undo it or redact again before approving',
  undone: 'Undone',
};

const STATUS_CLASSES: Record<RedactionStatus, string> = {
  active: 'bg-green-100 text-green-800',
  refound: 'bg-green-100 text-green-800',
  changed: 'bg-amber-100 text-amber-800',
  stale: 'bg-orange-100 text-orange-800',
  undone: 'bg-gray-100 text-gray-700',
};

function formatWhen(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function shortValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '(empty)';
  const text = String(value);
  return text.length > 300 ? `${text.slice(0, 300)}...` : text;
}

function fullValue(value: unknown): string {
  return value === null || value === undefined || value === '' ? '(empty)' : String(value);
}

/** [start, end) of the current selection inside `block`, counted in the field's text, or null. */
function selectionOffsets(block: HTMLElement): [number, number] | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!block.contains(range.startContainer) || !block.contains(range.endContainer)) return null;
  const before = document.createRange();
  before.selectNodeContents(block);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length;
  const end = start + range.toString().length;
  return end > start ? [start, end] : null;
}

function Segments({ segments }: { segments: TextSegment[] }) {
  return (
    <>
      {segments.map((segment, i) =>
        segment.redacted ? (
          <mark key={i} className="bg-red-100 text-red-900 line-through decoration-red-700" title="Hidden from the public">
            {segment.text}
          </mark>
        ) : (
          <span key={i}>{segment.text}</span>
        ),
      )}
    </>
  );
}

export default function ReviewModerationTools({ reviewId, onSentBack }: Props) {
  const [view, setView] = useState<ModerationView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [answerField, setAnswerField] = useState<RedactionField | ''>('');
  const [reason, setReason] = useState<SendBackReason | ''>('');
  const [sendBackNote, setSendBackNote] = useState('');
  const [landlordName, setLandlordName] = useState('');
  const [managerName, setManagerName] = useState('');
  const blocks = useRef<Partial<Record<RedactionTextField, HTMLElement | null>>>({});
  /** A selection waiting for the admin to confirm, with every place it would hide. */
  const [pending, setPending] = useState<{ field: RedactionTextField; start: number; end: number; hits: Array<RedactionHit<RedactionTextField>> } | null>(null);

  const load = async () => {
    try {
      const res = await fetch(`/api/admin/reviews/${reviewId}/moderation`);
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || 'Failed to load the moderator tools');
        return;
      }
      const data = body.data as ModerationView;
      setView(data);
      setLandlordName(data.review.landlord_name ?? '');
      setManagerName(data.review.property_manager_name ?? '');
      setError(null);
    } catch {
      setError('Failed to load the moderator tools');
    }
  };

  useEffect(() => {
    load();
  }, [reviewId]);

  const send = async (url: string, method: string, body?: unknown): Promise<boolean> => {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert((data as { error?: string }).error || 'That did not work');
        return false;
      }
      await load();
      return true;
    } catch {
      alert('That did not work');
      return false;
    } finally {
      setBusy(false);
    }
  };

  // Step one: check the selection and show every place it would hide. Nothing is saved yet.
  const previewSelection = (field: RedactionTextField) => {
    const block = blocks.current[field];
    const offsets = block ? selectionOffsets(block) : null;
    const text = view?.review.fields[field] ?? null;
    if (!offsets || text === null) {
      alert(`Select the words to hide inside "${REDACTION_FIELD_LABELS[field]}" first.`);
      return;
    }
    const problem = spanSelectionProblem(text, offsets[0], offsets[1]);
    if (problem) {
      alert(problem);
      return;
    }
    const fields = REDACTION_TEXT_FIELDS.map((f) => [f, view?.review.fields[f] ?? null] as const);
    setPending({ field, start: offsets[0], end: offsets[1], hits: redactionHits(fields, text.slice(offsets[0], offsets[1])) });
  };

  // Step two: save it.
  const confirmSelection = async () => {
    if (!pending) return;
    if (await send(`/api/admin/reviews/${reviewId}/redactions`, 'POST', { field: pending.field, kind: 'span', start: pending.start, end: pending.end, note })) {
      setNote('');
      setPending(null);
      window.getSelection()?.removeAllRanges();
    }
  };

  const redactField = async (field: RedactionField) => {
    if (await send(`/api/admin/reviews/${reviewId}/redactions`, 'POST', { field, kind: 'field', note })) {
      setNote('');
      setAnswerField('');
    }
  };

  const undo = async (redaction: RedactionView) => {
    await send(`/api/admin/reviews/${reviewId}/redactions/${redaction.id}`, 'DELETE');
  };

  const sendBack = async () => {
    if (!isSendBackReason(reason)) {
      alert('Pick a reason first.');
      return;
    }
    if (await send(`/api/admin/reviews/${reviewId}/send-back`, 'POST', { reason, note: sendBackNote })) {
      setReason('');
      setSendBackNote('');
      onSentBack();
    }
  };

  const saveLandlordFields = async () => {
    await send(`/api/admin/reviews/${reviewId}/landlord-fields`, 'PATCH', { landlord_name: landlordName, property_manager_name: managerName });
  };

  if (error) return <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-[6px] text-sm text-red-700">{error}</div>;
  if (!view) return <div className="mb-4 text-sm text-gray-500">Loading moderator tools...</div>;

  const answersWithValues = REDACTION_ANSWER_FIELDS.filter((field) => view.review.fields[field] !== null);
  const sentBack = view.review.status === 'rejected' && view.review.sent_back_at !== null;

  return (
    <div className="mb-4 space-y-4" data-moderation-tools>
      {/* Redact */}
      <section className="p-3 bg-white rounded-[6px] border border-gray-200" aria-labelledby={`redact-${reviewId}`}>
        <h4 id={`redact-${reviewId}`} className="text-sm font-medium text-gray-700 mb-1">Redact</h4>
        <p className="text-xs text-gray-500 mb-3">
          Hidden parts are struck through here. The public sees the marker instead. The stored review is not changed.
        </p>
        <label className="block text-xs font-medium text-gray-600 mb-1" htmlFor={`redact-note-${reviewId}`}>
          Note for the log (optional)
        </label>
        <input
          id={`redact-note-${reviewId}`}
          type="text"
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          className="w-full mb-3 px-3 py-1.5 text-sm border border-gray-300 rounded-[4px]"
        />

        {REDACTION_TEXT_FIELDS.map((field) => {
          const segments = view.review.segments[field];
          if (!segments) return null;
          return (
            <div key={field} className="mb-3" data-redact-field={field}>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">{REDACTION_FIELD_LABELS[field]}</p>
              <div
                ref={(el) => {
                  blocks.current[field] = el;
                }}
                className="text-sm text-gray-800 whitespace-pre-line p-2 bg-gray-50 rounded-[4px] border border-gray-100"
              >
                <Segments segments={segments} />
              </div>
              <div className="mt-1 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => previewSelection(field)}
                  className="px-3 py-1 text-xs font-semibold bg-red-700 text-white rounded-[4px] hover:bg-red-800 disabled:opacity-50"
                >
                  Redact selection
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => redactField(field)}
                  className="px-3 py-1 text-xs font-semibold bg-white text-red-700 border border-red-300 rounded-[4px] hover:bg-red-50 disabled:opacity-50"
                >
                  Redact whole field
                </button>
              </div>
            </div>
          );
        })}

        {pending && (
          <div className="mb-3 p-3 bg-amber-50 border border-amber-200 rounded-[6px]" data-redact-preview>
            <p className="text-sm font-semibold text-amber-900" data-redact-preview-count>
              Hides {pending.hits.length} {pending.hits.length === 1 ? 'place' : 'places'}
            </p>
            <ul className="mt-1 space-y-1 text-xs text-gray-700">
              {pending.hits.slice(0, 5).map((hit, i) => (
                <li key={i} data-redact-preview-hit>
                  <span className="font-medium text-gray-500">{REDACTION_FIELD_LABELS[hit.field]}: </span>
                  {hit.before.length > 0 && '...'}
                  {hit.before}
                  <mark className="bg-red-100 text-red-900">{hit.match}</mark>
                  {hit.after}
                  {hit.after.length > 0 && '...'}
                </li>
              ))}
              {pending.hits.length > 5 && <li>and {pending.hits.length - 5} more</li>}
            </ul>
            <p className="mt-2 text-xs text-amber-900" data-redact-preview-hint>
              Only these exact words are hidden. Other forms of a name, such as a first name alone or a hyphenated name, need their own redaction.
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={confirmSelection}
                className="px-3 py-1 text-xs font-semibold bg-red-700 text-white rounded-[4px] hover:bg-red-800 disabled:opacity-50"
              >
                Confirm redaction
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setPending(null)}
                className="px-3 py-1 text-xs font-semibold bg-white text-gray-700 border border-gray-300 rounded-[4px] hover:bg-gray-50 disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {answersWithValues.length > 0 && (
          <div className="mt-2">
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1" htmlFor={`redact-answer-${reviewId}`}>
              Hide an answer
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <select
                id={`redact-answer-${reviewId}`}
                value={answerField}
                onChange={(e) => setAnswerField(e.target.value as RedactionField | '')}
                className="px-2 py-1.5 text-sm border border-gray-300 rounded-[4px]"
              >
                <option value="">Choose a field</option>
                {answersWithValues.map((field) => (
                  <option key={field} value={field}>
                    {REDACTION_FIELD_LABELS[field]}: {shortValue(view.review.fields[field])}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy || answerField === ''}
                onClick={() => answerField && redactField(answerField)}
                className="px-3 py-1 text-xs font-semibold bg-red-700 text-white rounded-[4px] hover:bg-red-800 disabled:opacity-50"
              >
                Redact answer
              </button>
            </div>
          </div>
        )}

        {view.redactions.length > 0 && (
          <div className="mt-4">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Redactions</p>
            <ul className="space-y-2">
              {view.redactions.map((r) => (
                <li key={r.id} className="text-sm p-2 border border-gray-100 rounded-[4px]" data-redaction-status={r.status}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-gray-800">{REDACTION_FIELD_LABELS[r.field]}</span>
                    <span className="text-xs text-gray-500">{r.kind === 'span' ? 'part' : 'whole field'}</span>
                    <span className={`px-2 py-0.5 text-xs rounded-full ${STATUS_CLASSES[r.status]}`}>{STATUS_LABELS[r.status]}</span>
                    {r.status !== 'undone' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => undo(r)}
                        className="ml-auto px-2 py-0.5 text-xs font-semibold text-gray-700 bg-gray-100 rounded-[4px] hover:bg-gray-200 disabled:opacity-50"
                      >
                        Undo
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-gray-600 break-words">Removed: "{shortValue(r.original_text)}"</p>
                  <p className="text-xs text-gray-500">
                    {formatWhen(r.created_at)}
                    {r.note ? `, note: ${r.note}` : ''}
                    {r.undone_at ? `. Undone ${formatWhen(r.undone_at)}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Send back */}
      <section className="p-3 bg-white rounded-[6px] border border-gray-200" aria-labelledby={`sendback-${reviewId}`}>
        <h4 id={`sendback-${reviewId}`} className="text-sm font-medium text-gray-700 mb-1">Send back to the reviewer</h4>
        {sentBack ? (
          <p className="text-sm text-gray-700" data-sent-back-state>
            Sent back {formatWhen(view.review.sent_back_at as number)}
            {isSendBackReason(view.review.sent_back_reason) ? `: ${SEND_BACK_REASON_ADMIN_LABELS[view.review.sent_back_reason]}` : ''}.
            It is off the public site until the reviewer resubmits it.
          </p>
        ) : (
          <>
            <p className="text-xs text-gray-500 mb-2">
              Takes the review off the public site now and returns it to the reviewer's profile to edit and resubmit.
            </p>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <label className="sr-only" htmlFor={`sendback-reason-${reviewId}`}>Reason</label>
              <select
                id={`sendback-reason-${reviewId}`}
                value={reason}
                onChange={(e) => setReason(e.target.value as SendBackReason | '')}
                className="px-2 py-1.5 text-sm border border-gray-300 rounded-[4px]"
              >
                <option value="">Choose a reason</option>
                {SEND_BACK_REASONS.map((code) => (
                  <option key={code} value={code}>
                    {SEND_BACK_REASON_ADMIN_LABELS[code]}
                  </option>
                ))}
              </select>
            </div>
            <label className="block text-xs font-medium text-gray-600 mb-1" htmlFor={`sendback-note-${reviewId}`}>
              Note to the reviewer (optional, they will see it)
            </label>
            <textarea
              id={`sendback-note-${reviewId}`}
              value={sendBackNote}
              maxLength={1000}
              rows={2}
              onChange={(e) => setSendBackNote(e.target.value)}
              className="w-full mb-2 px-3 py-1.5 text-sm border border-gray-300 rounded-[4px]"
            />
            <button
              type="button"
              disabled={busy || reason === ''}
              onClick={sendBack}
              className="px-3 py-1.5 text-sm font-semibold bg-orange-700 text-white rounded-[4px] hover:bg-orange-800 disabled:opacity-50"
            >
              Send back
            </button>
          </>
        )}
      </section>

      {/* Reviewer-typed landlord fields */}
      <section className="p-3 bg-white rounded-[6px] border border-gray-200" aria-labelledby={`landlordfields-${reviewId}`}>
        <h4 id={`landlordfields-${reviewId}`} className="text-sm font-medium text-gray-700 mb-1">Landlord fields the reviewer typed</h4>
        <p className="text-xs text-gray-500 mb-2">
          Admin-only, never shown publicly. The building's linked landlord is set in the panel above.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
          <label className="text-xs font-medium text-gray-600">
            Landlord name
            <input
              type="text"
              value={landlordName}
              maxLength={200}
              onChange={(e) => setLandlordName(e.target.value)}
              className="mt-1 w-full px-3 py-1.5 text-sm border border-gray-300 rounded-[4px]"
            />
          </label>
          <label className="text-xs font-medium text-gray-600">
            Property manager name
            <input
              type="text"
              value={managerName}
              maxLength={200}
              onChange={(e) => setManagerName(e.target.value)}
              className="mt-1 w-full px-3 py-1.5 text-sm border border-gray-300 rounded-[4px]"
            />
          </label>
        </div>
        <button
          type="button"
          disabled={
            busy ||
            (landlordName.trim() === (view.review.landlord_name ?? '') && managerName.trim() === (view.review.property_manager_name ?? ''))
          }
          onClick={saveLandlordFields}
          className="px-3 py-1.5 text-sm font-semibold bg-teal-700 text-white rounded-[4px] hover:bg-teal-800 disabled:opacity-50"
        >
          Save landlord fields
        </button>
      </section>

      {/* The author's edit history */}
      <section className="p-3 bg-white rounded-[6px] border border-gray-200">
        <details>
          <summary className="text-sm font-medium text-gray-700 cursor-pointer">
            Author's edit history ({view.revisions.length})
          </summary>
          {view.revisions.length === 0 ? (
            <p className="mt-2 text-sm text-gray-500">No edits since this history began.</p>
          ) : (
            <ol className="mt-2 space-y-3">
              {view.revisions.map((revision) => (
                <li key={revision.id} className="text-sm">
                  <p className="text-xs text-gray-500">
                    Edited {formatWhen(revision.createdAt)}
                    {revision.previousStatus ? ` (was ${revision.previousStatus})` : ''}
                  </p>
                  {revision.changes.length === 0 ? (
                    <p className="text-xs text-gray-500">Saved with no changes.</p>
                  ) : (
                    <dl className="mt-1 space-y-1">
                      {revision.changes.map((change) => (
                        <div key={change.field}>
                          <dt className="text-xs font-semibold text-gray-600">{change.field}</dt>
                          <dd className="text-xs text-gray-700 break-words whitespace-pre-line">
                            Before: {fullValue(change.before)}
                            {'\n'}After: {fullValue(change.after)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </li>
              ))}
            </ol>
          )}
        </details>
      </section>
    </div>
  );
}
