// What the tests look for in REVIEW_STATUS_EMAIL_HINT (verificationNotice.ts), shared by
// ownerSlots.test.ts and notificationsTabVerification.test.tsx so the two cannot drift.
//
// - the rejection email: the words "not approved";
// - the document email: the words "verify your tenancy";
// - the sent-back email: "send" or "sent" followed by "back" in the same sentence ("if we send a
//   review back", "is sent back for an edit"). Present exactly while the send-back email's slots
//   are written (sendBackEmailWritten in email.ts), absent while either is empty.
export const HINT_REJECTED = /not approved/;
export const HINT_DOCUMENT = /verify your tenancy/;
export const HINT_SENT_BACK = /\bsen(?:d|t)\b[^.]*\bback\b/i;
