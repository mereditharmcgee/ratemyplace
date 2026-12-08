// The one list of words that mark a landlord or property manager name as a business (privacy
// round 1, piece 2). A landlord or property manager page whose name carries none of them may be
// a private person named by a reviewer, so it is served with noindex (meta and X-Robots-Tag)
// and left out of every sitemap. The page itself still renders; only indexing changes.
//
// Matching is whole-word, case-insensitive and punctuation-tolerant: "Inc." and "inc" match INC,
// "L.L.C." and "L L C" match LLC, "Smith & Co." matches CO, and "Coastal" does not match CO.
// To change which names are treated as businesses, edit these two lists and nothing else.

/** The words the owner's brief requires. */
export const REQUIRED_BUSINESS_WORDS = [
  'LLC',
  'INC',
  'CORP',
  'CO',
  'LP',
  'LLP',
  'TRUST',
  'MANAGEMENT',
  'REALTY',
  'PROPERTIES',
  'PROPERTY',
  'GROUP',
  'PARTNERS',
  'APARTMENTS',
  'ASSOCIATES',
  'HOLDINGS',
  'COMPANY',
] as const;

/** Clear additions: legal suffixes and trade words no one's personal name is made of. */
export const ADDED_BUSINESS_WORDS = [
  'LTD',
  'LIMITED',
  'PC',
  'PLLC',
  'LLLP',
  'INCORPORATED',
  'CORPORATION',
  'COMPANIES',
  'BUILDERS',
  'HOUSING',
  'DEVELOPMENT',
  'DEVELOPERS',
  'RENTALS',
  'ESTATES',
  'ENTERPRISES',
  'INVESTMENTS',
  'VENTURES',
  'PARTNERSHIP',
  'RESIDENTIAL',
  'COMMUNITIES',
] as const;

export const BUSINESS_WORDS: ReadonlySet<string> = new Set<string>([...REQUIRED_BUSINESS_WORDS, ...ADDED_BUSINESS_WORDS]);

/**
 * The name's words, upper-cased, with periods and apostrophes dropped inside a word (so "L.L.C."
 * is LLC and "Inc." is INC), and every run of single letters also joined (so "L L C" is LLC).
 */
export function nameWords(name: string): string[] {
  const tokens = name
    .toUpperCase()
    .replace(/[.'’]/g, '')
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  const words = [...tokens];
  let run: string[] = [];
  for (const token of [...tokens, '']) {
    if (token.length === 1) {
      run.push(token);
      continue;
    }
    if (run.length > 1) words.push(run.join(''));
    run = [];
  }
  return words;
}

/** True when the name carries at least one business word. A blank name is not a business. */
export function isBusinessName(name: string | null | undefined): boolean {
  if (!name) return false;
  return nameWords(name).some((w) => BUSINESS_WORDS.has(w));
}
