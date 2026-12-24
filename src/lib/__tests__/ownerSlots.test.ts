// The owner's wording slots (ownerSlots.ts): whatever they hold, written wording stays plain
// and fits where it is shown. Each case holds for any wording the owner picks, including an
// empty slot; only the settings-hint case ties two files together.
import { describe, expect, it } from 'vitest';
import {
  REDACTION_MARKER,
  REVIEW_FORM_NOTE,
  SEND_BACK_EMAIL_BODY,
  SEND_BACK_EMAIL_SUBJECT,
  SEND_BACK_NOTIFICATION,
  SEND_BACK_PROFILE_LABEL,
  SEND_BACK_REASON_DESCRIPTIONS,
  slotIsEmpty,
} from '../ownerSlots';
import { SEND_BACK_REASONS } from '../sendBackReasons';
import { sendBackEmailWritten } from '../email';
import { notificationMessage } from '../notifications';
import { REVIEW_STATUS_EMAIL_HINT } from '../verificationNotice';
import { HINT_SENT_BACK } from './helpers/settingsHint';

const SLOTS: Record<string, string> = {
  REDACTION_MARKER,
  ...Object.fromEntries(SEND_BACK_REASONS.map((code) => [`SEND_BACK_REASON_DESCRIPTIONS.${code}`, SEND_BACK_REASON_DESCRIPTIONS[code]])),
  SEND_BACK_PROFILE_LABEL,
  SEND_BACK_NOTIFICATION,
  SEND_BACK_EMAIL_SUBJECT,
  SEND_BACK_EMAIL_BODY,
  REVIEW_FORM_NOTE,
};
const written = Object.entries(SLOTS).filter(([, value]) => !slotIsEmpty(value));

describe('written slots', () => {
  it.each(written)('%s has no em dash and no exclamation point', (_name, value) => {
    expect(value).not.toMatch(/\u2014|!/);
  });

  it.each(written)('%s uses only the placeholders its place fills', (name, value) => {
    const allowed = name === 'SEND_BACK_NOTIFICATION' ? ['address', 'reason', 'note'] : name.startsWith('SEND_BACK_EMAIL_') ? ['address'] : [];
    for (const [, key] of value.matchAll(/\{([^}]*)\}/g)) expect(allowed, `{${key}} in ${name}`).toContain(key);
    expect(value).not.toMatch(/\[SLOT/);
  });

  it('keeps the marker and the profile label to one short line, since they sit in chips and mid-sentence', () => {
    for (const value of [REDACTION_MARKER, SEND_BACK_PROFILE_LABEL].filter((v) => !slotIsEmpty(v))) {
      expect(value).not.toMatch(/\n/);
      expect(value.length).toBeLessThanOrEqual(30);
    }
  });

  it('ends each written reason with a full stop, so the note that follows reads as its own sentence', () => {
    for (const code of SEND_BACK_REASONS) {
      const value = SEND_BACK_REASON_DESCRIPTIONS[code];
      if (!slotIsEmpty(value)) expect(value, code).toMatch(/[.?]["\u201d]?$/);
    }
  });
});

describe('the send-back email and notification read whole', () => {
  it.runIf(sendBackEmailWritten())('has every reason written while the email is, since the email leaves an unwritten reason out', () => {
    for (const code of SEND_BACK_REASONS) expect(slotIsEmpty(SEND_BACK_REASON_DESCRIPTIONS[code]), code).toBe(false);
  });

  it('reads cleanly with no note: no doubled spaces, no stray placeholder, no space before a full stop', () => {
    if (slotIsEmpty(SEND_BACK_NOTIFICATION)) return;
    for (const code of SEND_BACK_REASONS) {
      const text = notificationMessage({ event_type: 'review_sent_back', message: JSON.stringify({ reason: code, note: null }), building_address: '12 Fictional Way' });
      expect(text).not.toMatch(/ {2}|\{|\[SLOT| \.$|^\s|\s$/);
      if (SEND_BACK_NOTIFICATION.includes('{address}')) expect(text).toContain('12 Fictional Way');
    }
  });
});

describe('the profile setting hint', () => {
  it('names the sent-back email exactly when its slots are written', () => {
    expect(HINT_SENT_BACK.test(REVIEW_STATUS_EMAIL_HINT)).toBe(sendBackEmailWritten());
  });
});
