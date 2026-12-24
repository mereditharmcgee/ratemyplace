import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// These modules are imported by browser code: React islands and the sign-in and sign-up
// page scripts. A runtime import would pull whatever it imports into every visitor's
// bundle, so a server module (the D1 resolvers, the Places client, records/*) could ship
// to the client by accident. Type-only imports are erased at build time and are fine.
const LEAF_MODULES = [
  'src/lib/authRedirect.ts',
  // Both address searches take their combobox keyboard rules and status wording from it.
  'src/lib/combobox.ts',
  // The email verification step's page script takes its copy and status rule from it.
  'src/lib/contributionCopy.ts',
  'src/lib/homeSearchItems.ts',
  'src/lib/mapCluster.ts',
  // The map names each building pin with it.
  'src/lib/mapMarker.ts',
  // The map checks the reduced-motion preference with it.
  'src/lib/motion.ts',
  // The sign-up page renders the password minimum and its hint from it.
  'src/lib/passwordPolicy.ts',
  // The profile and the admin moderator tools take the reviewer-facing slot copy from it.
  'src/lib/ownerSlots.ts',
  // The review edit form and the admin reviews table format the move-in with it.
  'src/lib/privacy.ts',
  // The admin reviews table labels its moderation signals with it.
  'src/lib/reviewFlags.ts',
  // Both review forms take their pre-submit checklist and box text from it.
  'src/lib/reviewChecklistCopy.ts',
  'src/lib/reviewPaths.ts',
  'src/lib/reviewSubmitOutcome.ts',
  // The admin moderator tools count and preview the places a selection would hide with it.
  'src/lib/redactionMatch.ts',
  // The admin moderator tools list the redactable fields and their labels from it.
  'src/lib/redactionFields.ts',
  // The profile, the admin table and the moderator tools tell a sent-back review apart with it.
  'src/lib/sendBackReasons.ts',
  // The review edit form starts its tenure select with it.
  'src/lib/tenure.ts',
  // The profile's review list and notification list take their proof-of-address copy and
  // display rule from it.
  'src/lib/verificationNotice.ts',
];

describe('client leaf modules have no runtime imports', () => {
  it.each(LEAF_MODULES.map((file) => [file]))('%s', (file) => {
    const source = readFileSync(join(process.cwd(), file), 'utf8');
    expect(source).not.toMatch(/^\s*import\s+(?!type\b)/m);
    // Every re-export shape (`export { a } from`, `export * from`, `export * as ns from`,
    // `export type { T } from`), matched by its shape so that copy saying "from" inside an
    // exported string is not read as one.
    expect(source).not.toMatch(/^\s*export\s+(?:type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s/m);
  });
});
