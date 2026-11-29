# District pages (first build)

One page per council district, `dist/districts/<n>/index.html`, and a picker,
`dist/districts/index.html`. Built beside the existing council preview (`README.md`), which is
unchanged and still builds byte for byte as before. **Nothing here deploys**; `dist/` is ignored
by git.

## The two steps

Standard library only. Run from this folder.

```
# 1. Figures from the verified run folders (read-only)
python -I -B export_districts.py --run-dir RUN_DIR --buildings-dir BUILDINGS_DIR --points-dir POINTS_DIR --citations-dir CITATIONS_DIR \
    --out data/districts.json --snapshot-date 2026-11-17 --run-date 2026-11-18

# 2. The pages
python -I -B build_districts.py      # writes dist/districts/

# Tests (both pages; made-up data for the export)
python -I -B -m unittest discover -s tests -v
```

`RUN_DIR` is the main run's output folder (the same four files and pins as `export_counts.py`);
`BUILDINGS_DIR` is the folder of the all-district buildings table; `POINTS_DIR` is the folder
of the ordinance points figures (`for_page_v2.json`, added 2026-11-26); `CITATIONS_DIR` is the
folder of the 2025 inspector-citation counts and rates (`for_page_rates.json`, added 2026-11-27).
Nothing else in any of the four folders is opened.

## What `export_districts.py` reads and refuses

- Only the seven files in `PINNED_RUN`, `PINNED_BUILDINGS`, `PINNED_POINTS` and `PINNED_CITATIONS`, each checked against its SHA-256
  before it is parsed. Any other name, a link or a changed file is refused.
- The one-change rows are the G1 rows of `results.csv` whose label is not `grid`, in the run's
  order; the export refuses any other list or order. The row that was not run (D3) is recorded
  by label only. The two counts are the baseline (`P1.C1.D1.O1.*`) and the wider count
  (`P1.C1.D4.O1.*`); the export refuses if the unsplit wards fall in different districts
  under the two counts, or if the buildings totals differ from the run's.
- **Under 20 complaints**: a district row keeps only `complaints`, `rental_units` and
  `hidden: true`; a ward or piece keeps only its complaints and rental units. No rate, limit or
  class of such a row is written. The export refuses a suppression flag that disagrees with the
  count, and a hidden row that carries a class.
- **Lower limits below zero** are written as `0` (the owner's words of 2026-11-28: "A lower limit
  below zero is shown as 0, since a rate can't go below zero. No district's result changes.") and
  shown as the bare `0`; the build refuses a lower limit below zero. Upper limits, rates and classes
  are the run's, unchanged; no class is worked out again. The raw limits are kept in a private log
  outside the repo. Her note is on screen in Methods and sources, after the paragraph on Boston's
  limits, and in print only as the last line of page 3 (`FLOOR_NOTE_PRINTS` in `build_districts.py`).
- **Small building cells**: a cell of 1 to 4 buildings is written as `{"shown": "fewer than 5"}`
  and the cells in `WITHHELD` as `{"shown": "not shown"}`; neither keeps its buildings or rental
  units. Housing age (the file's fourth dimension) is not read into the output.

### Why each further cell is withheld

The nine pages together publish every district column and the Boston column, so Boston minus
the other districts is a row total across pages; each district's total is a column total. A
withheld number is safe only if some other table that agrees with everything shown gives it a
different value. `unsafe_cells` checks this by moves around rectangles of withheld cells (the
never-shown no-district column counts as withheld): every cell of 1 to 4 buildings must be able
to take each value 1 to 4, and every other withheld number must be able to move. The export
refuses if any cannot, and refuses if the cells of 1 to 4 buildings change (`EXPECTED_SMALL`).

| Small cell | Further cells withheld | Why |
|---|---|---|
| Size 50+ units, District 4 | 7 to 49 units, District 4; 50+ and 7 to 49 units, District 3 | One cell alone follows from District 4's total; and Boston's 50+ row minus the other districts leaves only District 4 (no-district holds none), so a second district in that row must be withheld too, with its own second cell |
| Citation dates 4+, Districts 1, 6, 7, 8, 9 | 2 or 3 dates, the same five districts | Each column needs a second cell; the five 4+ cells and five 2-or-3 cells then trade with one another |
| Owner type public, District 3 and Boston | Subsidized or nonprofit, District 3 and Boston | Boston's public cell is itself small, so the Boston column (on every page) needs a second cell |

## `data/districts.json`

| Key | Contents |
|---|---|
| `provenance` | engine commit, the two dates, both manifest hashes, the buildings code commit, and the SHA-256 of each file read |
| `counts` | `main`, then `wider`: Boston's complaints, rental units and rate; the nine districts (rate, limits and classes at 95% and 99.8%); the 22 wards with their pieces (counts and rates only) |
| `one_change` | `not_run` (labels) and `rows`: label, plain-language name (the existing preview's District 7 names; `null` where none exists), specification, how many choices it changes, part-year flag, what it divides by, Boston's rate, and the nine districts |
| `headline` | for each district the middle sentence's key and the rule's counts under four definitions |
| `buildings` | totals for the nine districts and Boston, and three dimensions of bands |
| `ordinance_points` | a closed list from the points file (2026-11-26): its SHA-256; the three facts the section's intro states; owners with at least one point in each district; Boston's owners within two points of the threshold, as "fewer than 5" only; and two of Boston's point sources (the Problem Properties list and unpaid fines over $1,000) in both positions of the switch. Any count of 1 to 4 is written as "fewer than 5". Nothing else in the file is copied: not its notes, its reading, its placement rule, its citywide totals or its larger-fines line |
| `age_before_1920` | T13l (2026-11-27): for the nine districts in order and then Boston, rental buildings in the two housing-age groups before 1920 (before 1900, 1900 to 1919) added together, rental buildings with a recorded year, and the share as text with one decimal, from the exact fraction rounded half up. Summed from the already-pinned buildings file; buildings only, no units, and no figure for any single year |
| `citations_2025` | T13o (2026-11-27): for the nine districts in order and then Boston, rental buildings with at least one 2025 inspector citation and the number of citations, each per 1,000 rental units (as text, two decimals), and the rental units. From the pinned `for_page_rates.json` (`PINNED_CITATIONS`, read from `--citations-dir`): the export refuses rental units that differ from the complaints section's main count and a rate that is not the exact fraction rounded half up; a count under 20 keeps no rate. Its description strings are not copied; nothing by type, owner, date, ward or wider count |

## `build_districts.py`

Reads only `data/districts.json` and `prose-districts.md`. `WIDER_COUNT_ENABLED` (True) puts the
switch, the wider-count numbers, the wider label line, the two context lines and the "main
count only" lines in the pages; False leaves all of them out. The build refuses when the four
headline definitions disagree, when its own count of the one-change rows differs from the
export's, when a hidden row carries more than its counts, when a building cell of 1 to 4 is
shown, or when a district is not within at both levels (the headline's third sentence).

Every sentence on the pages is in `prose-districts.md` with its source. The one inline script
is pinned in the content security policy by its SHA-256; with scripts off the page shows the
main count and hides the switch and the Print button.

## Printing

The print layout drops the pickers, the switch, the Print button, "How to use this page" and
the longer methods prose; it keeps the label line, the two context lines, the first two limits,
the data dates, the data sources and the page link. Table text is 8pt and running text 9pt.
Page one holds the headline through the one-change table and the short sources block; the
wards table and the rental buildings tables print whole on page two.
`dist/districts/how-to-use.html` holds the owner's "How to use this page" text alone, to attach.

## Brand departures

Brand rules applied: the palette tokens (Ink, Graphite, Slate, Mist, Rule, Paper, White, Signal
Teal and its deep shade); Mist `#64748B` for the borders that carry meaning (column-group
underlines, the line above Boston and Total rows, picker buttons), in place of `#CBD5E1`, which
is not a palette colour; 6px panel and 4px control radius; hairline borders, no shadows; the
uppercase tracked eyebrow; H2 24 to 28px Inter 700; captions 13px / 500; the teal-700 button,
sentence case; no Warm Lamp. The departures that stay, each with its reason:

- **Fonts on screen only.** The pages carry Inter (body text) and Instrument Serif (the title)
  in the `fonts/` folder and load them from there, on screen only. Printouts use the computer's
  own fonts: the system sans-serif list, and Georgia for the title. The system fonts remain the
  fallback if the files do not load. No font is requested from any outside site.
- **The H1 in the serif face.** The guide keeps Instrument Serif for the homepage hero and
  display numbers; the H1 follows the older preview page, whose headings use it.
- **The preview chip's colours** (`#92400E` text, `#FFFBEB` fill, `#FCD34D` border) are copied
  from the older preview page and are not in the palette.
- **The wordmark is plain text** with no logo mark, as on the older preview page.
- **Print type** (8pt tables, 9pt running text, 11pt section headings) sits below the brand's
  screen scale, so that a district prints on two Letter pages.

## Housing age

The export adds `buildings.age` from the same pinned buildings file: the seven year groups
(before 1900 to 2000 or later) for the nine districts and Boston, and Boston's count of
buildings with no build year (`boston_no_year_buildings`); no district's no-year count is
written, and a group of 1 to 4 buildings in a district stops the export. The page shows, after
"Rental buildings", the owner's text, a Buildings / Rental units switch, a bar chart of each
group's share (district solid, Boston hatched, one scale from zero; inline SVG) and the same
counts and shares in a table. In print the chart is left out and the table prints whole.
`AGE_NOTE_ENABLED` (True since the owner's answer of 2026-11-22) puts the owner's note under the chart.
