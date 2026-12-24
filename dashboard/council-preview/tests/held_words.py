"""Where the district files may hold the three held-back words (the coordinator's closed fix of
2026-11-27, on the owner's brief).

In the district source files, a held-back word may occur only on a line listed here, and every
line listed here must occur, once each per entry. Every listed line is the owner's approved copy
for the ordinance section: its heading, its intro, its three points-table cells, the line under
the table and her last paragraph, her page-1 foot line, the how-to step that names the section
(approved 2026-11-27, T13s), or a test's exact copy of one of them. No other line
qualifies: a code line that needs a word builds it from pieces (HELD_TERMS_RE in
build_districts.py) and the tests plant words in pieces.

Entries are exact lines with leading and trailing spaces removed. {D}, {Y} and {C} stand for the
three words, so that this file holds none of them.
"""

import os
import re

WORDS = {"{D}": "Doc" + "ket", "{Y}": "19" + "58", "{C}": "cou" + "rt"}
# A held-back word in a source line. The year counts only where it is not part of a longer run of
# digits or hex (a hash or a decimal in the data file).
SOURCE_RE = re.compile("doc" + "ket|cou" + "rt|(?<![0-9a-fA-F])19" + "58(?![0-9a-fA-F])", re.I)

SOURCE_FILES = ("build_districts.py", "export_districts.py", "prose-districts.md", "README-districts.md",
                os.path.join("tests", "test_districts.py"), os.path.join("data", "districts.json"),
                os.path.join("tests", "held_words.py"))

ALLOW = {
    "build_districts.py": [
        # P1_FOOT: her page-1 foot line, printed once (the owner's words of 2026-11-27, T13r)
        'P1_FOOT = "Continued on pages 2 and 3, including inspector citations and {D} #{Y}."',
        # POINTS_ROWS: two points-table cells (brief, "Points table")
        '"Partly, through the city\'s housing {C} cases, which undercount"),',
        '("Emergency violation that reaches {C}", "3 per violation", "No, {C} records don\'t say which are emergencies"),',
    ],
    "export_districts.py": [],
    "README-districts.md": [],
    "prose-districts.md": [
        "> {D} #{Y}",                                                  # block points-heading
        "> How {D} #{Y} would work, using public data.",               # block points-intro-title
        # block points-no-cases (T13v; reworded in the owner's words of 2026-12-06)
        "> The counts in this section do not include points for unfixed violations, which public data shows only "
        "through housing {C} cases.",
        # block points-unseen (its second sentence added in the owner's words of 2026-12-06)
        "> What we can't see. Two kinds of points can't be checked with public data: emergency violations "
        "that reach {C}, and unregistered rental units. Points for unfixed violations are left out too: public "
        "data shows them only partly, through housing {C} cases. Across Boston, {count} owners are within two "
        "points of the threshold, so a single unseen violation could put them on the list.",
        # Labels: the three points-table cells
        "- `Partly, through the city's housing {C} cases, which undercount` — brief (\"Points table\")",
        "- `Emergency violation that reaches {C}` — brief (\"Points table\")",
        "- `No, {C} records don't say which are emergencies` — brief (\"Points table\")",
        # Labels: her page-1 foot line (T13r)
        "- `Continued on pages 2 and 3, including inspector citations and {D} #{Y}.` — the owner's words of "
        "2026-11-27 (print only, once, at the foot of page 1 with the page link)",
        # block how-2: the how-to step naming the section (approved by the owner 2026-11-27, T13s)
        "> The headline gives the main result. Scroll down for complaints, rental buildings, housing age, "
        "inspector citations, and {D} #{Y}.",
        # block front-trash: the picker page's trash and snow sentence (the owner's words of 2026-12-06, T17)
        "> Shows unpaid trash and snow tickets in each district and ward, and how much of the fine-point count "
        "under #{Y} they make up.",
    ],
    os.path.join("tests", "test_districts.py"): [
        # the tests' exact copies of the approved blocks
        'POINTS_HEADING = "{D} #{Y}"',
        'line = "Continued on pages 2 and 3, including inspector citations and {D} #{Y}."',
        'HOW_2 = "The headline gives the main result. Scroll down for complaints, rental buildings, housing age, inspector citations, and {D} #{Y}."',
        '"How {D} #{Y} would work, using public data. The proposed ordinance gives owners points for certain problems, "',
        '"Partly, through the city\'s housing {C} cases, which undercount"),',
        '("Emergency violation that reaches {C}", "3 per violation", "No, {C} records don\'t say which are emergencies"),',
        '"only through housing {C} cases."]',
        '"What we can\'t see. Two kinds of points can\'t be checked with public data: emergency violations that reach {C}, "',
        '"partly, through housing {C} cases. Across Boston, fewer than 5 owners are within two points of the "',
    ],
    os.path.join("data", "districts.json"): [],
    os.path.join("tests", "held_words.py"): [],
}


def expand(line):
    for k, v in WORDS.items():
        line = line.replace(k, v)
    return line


def allowed(rel, allow=None):
    allow = ALLOW if allow is None else allow
    return sorted(expand(x) for x in allow[rel])


def held_lines(text):
    """The lines of a file that hold a held-back word, stripped, sorted."""
    return sorted(line.strip() for line in text.splitlines() if SOURCE_RE.search(line))


def check_source(rel, text, allow=None):
    """Refuse a district source file whose held-word lines are not exactly its allow-list."""
    got, want = held_lines(text), allowed(rel, allow)
    if got != want:
        extra = [x for x in got if x not in want]
        missing = [x for x in want if x not in got]
        raise ValueError("%s: held-back words off the allow-list %r; listed but absent %r" % (rel, extra, missing))


def strip_allowed(rel, text):
    """The file's text with each allow-listed line taken out once (for the older preview's test)."""
    lines = text.splitlines()
    for a in allowed(rel):
        for i, line in enumerate(lines):
            if line.strip() == a:
                del lines[i]
                break
    return "\n".join(lines)
