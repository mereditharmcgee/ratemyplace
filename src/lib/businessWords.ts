// The one list of words that mark a landlord or property manager name as a business (privacy
// round 1, piece 2). A landlord or property manager page whose name carries none of them may be
// a private person named by a reviewer, so it is served with noindex (meta and X-Robots-Tag)
// and left out of every sitemap. The page itself still renders; only indexing changes.
//
// Matching is whole-word, case-insensitive and punctuation-tolerant: "Inc." and "inc" match INC,
// "L.L.C." at the end of a name matches LLC, "Smith & Co." matches CO, and "Coastal" does not
// match CO. Initials are not entity words: "L. P. Smith", "C O Jones", "Smith L P",
// "Nguyen, P. C." and "Co Lee" are persons (see `nameWords` and `NOT_AS_FIRST_WORD`).
// To change which names are treated as businesses, edit the lists in this file and nothing else.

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
 * Entity abbreviations a name may write with periods ("L.L.C.", "P.C."). Only these, only as
 * the name's last word, and only written as one word with no spaces, are read as the
 * abbreviation. Spaced letters are a person's initials, with or without periods ("L. P. Smith",
 * "Smith L P", "Nguyen P. C.").
 */
export const SPELLED_ENTITY_ABBREVIATIONS: ReadonlySet<string> = new Set(['LLC', 'LLP', 'LP', 'LLLP', 'PC', 'PLLC']);

/**
 * Business words that are also a first name or a pair of initials ("Co Lee", "LP Smith",
 * "PC Nguyen"), so they do not count as the name's first word or as the first word after a
 * comma, where a surname-first name puts its given names ("Lee, Co", "Nguyen, P.C."). They
 * count anywhere else ("Smith & Co", "Smith Co.", "Smith LP").
 */
export const NOT_AS_FIRST_WORD: ReadonlySet<string> = new Set(['CO', 'LP', 'PC']);

interface NameWord {
  word: string;
  /** The name's first word, or the first word after a comma. */
  givenStart: boolean;
}

const DOTTED_LETTERS = /^(?:[A-Z]\.)+[A-Z]?\.?$/;

function nameWordList(name: string): NameWord[] {
  const segments = name
    .toUpperCase()
    .replace(/['’]/g, '')
    .split(',')
    .map((segment) => segment.split(/\s+/).filter(Boolean));
  let lastSegment = segments.length - 1;
  while (lastSegment > 0 && segments[lastSegment].length === 0) lastSegment--;
  const out: NameWord[] = [];
  segments.forEach((chunks, s) => {
    let givenStart = true;
    chunks.forEach((chunk, c) => {
      const clean = chunk.replace(/^[^A-Z0-9]+/, '').replace(/[^A-Z0-9.]+$/, '');
      const letters = clean.replace(/\./g, '');
      const last = s === lastSegment && c === chunks.length - 1;
      const words =
        last && DOTTED_LETTERS.test(clean) && SPELLED_ENTITY_ABBREVIATIONS.has(letters)
          ? [letters]
          : chunk.split(/[^A-Z0-9]+/).filter(Boolean);
      for (const word of words) {
        out.push({ word, givenStart });
        givenStart = false;
      }
    });
  });
  return out;
}

/**
 * The name's words, upper-cased and split on anything that is not a letter or digit (so
 * "Inc." is INC). Apostrophes are dropped inside a word. The name's last word is read as one
 * entity abbreviation when it is written with periods and no spaces ("Smith L.L.C." ends in
 * LLC); spaced single letters stay separate initials ("L. P. Smith", "Smith L P").
 */
export function nameWords(name: string): string[] {
  return nameWordList(name).map((w) => w.word);
}

/** True when the name carries at least one business word. A blank name is not a business. */
export function isBusinessName(name: string | null | undefined): boolean {
  if (!name) return false;
  return nameWordList(name).some(({ word, givenStart }) => BUSINESS_WORDS.has(word) && !(givenStart && NOT_AS_FIRST_WORD.has(word)));
}
