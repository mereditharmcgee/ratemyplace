# Council preview

A small static page: the district complaint-rate results for council staff, in preview. It is
separate from the dashboard app in `dashboard/web` and shares no code or data with it.

**Nothing here deploys.** No workflow, scheduled job, wrangler or Pages configuration refers to
this folder. The page is built by hand into `dist/`, which git ignores.

## The two steps

Use any Python 3.10 or later; standard library only. Run from this folder.

```
# 1. Counts from the verified main-run output folder (read-only)
python -I -B export_counts.py --run-dir RUN_DIR --out data/counts.json \
    --snapshot-date 2026-11-17 --run-date 2026-11-18

# 2. The page
python -I -B build.py            # writes dist/index.html (warns if opening.md is missing)

# Tests (made-up data in a temporary folder only)
python -I -B -m unittest discover -s tests -v
```

The run's output files carry no snapshot date and no run date, so the export takes both as
arguments and writes them into `counts.json` as given. The values above are the ones stated in
the results summary's provenance (snapshot of 2026-11-17; runs on 2026-11-18, UTC).

### What `export_counts.py` reads and refuses

- It reads only the four files pinned in `PINNED`: `results.csv`, `verdicts.json`,
  `descriptive.json`, `run_info.json`. A name outside `PINNED`, or outside the ceiling of five
  (`results.csv`, `verdicts.json`, `funnels.json`, `descriptive.json`, `run_info.json`), is
  refused before anything is opened. `funnels.json` is not needed and is not pinned.
- Each file's SHA-256 is checked against its pinned value (equal to the run's checksum list)
  before it is parsed; a mismatch, a missing file or a link is refused.
- It refuses a run that is not a full run, has open decisions, failed its baseline pre-flight,
  or whose files disagree on the snapshot manifest, ward-layer manifest, engine commit or scope.
- It refuses any area that is not district 1 to 9, ward 1 to 22, `citywide` or a
  `ward|district` piece on the run's own split-ward list; any class outside the vocabulary; and
  any suppression flag that disagrees with the 20-complaint minimum.
- It will not write its output inside the run folder.
- It computes nothing new: every number is copied from the outputs at full precision. The page
  rounds for display only (rates, limits and widths to two decimals; shares as percentages).

### What `build.py` reads

Only `data/counts.json`, `prose-sources.md` and, when it is there, `opening.md`, all in this
folder. It writes `dist/index.html`. The page has no script, loads no font, image or style from anywhere (a
content security policy in the page forbids it), carries `noindex, nofollow` and shows
"Preview. Not yet published." Two builds from the same `counts.json` are identical byte for
byte.

All prose on the page comes from the blocks in `prose-sources.md`, which lists each with its
source, and from `opening.md`. A build fails if a block is unused.

### The opening (`opening.md`)

The page's opening paragraphs, shown directly under the header, come from `opening.md` in this
folder. It holds plain paragraphs separated by blank lines. The build shows each paragraph
unchanged and in order; it escapes HTML and does no other markdown processing (a `#` or `*` is
shown as typed). An `opening.md` with no text stops the build.

`opening.md` is committed: it holds the owner's opening text. **Without it, the page shows "Opening text to come." in a
dashed, amber placeholder box, and the build prints a warning to stderr: the page must not be
deployed without the opening.** The build still exits 0, so check its output.

### Page order

Header (preview line, dates); the opening; Table 1, the nine districts, with its note; Wards
(Table 2, wards and pieces; Table 3, wards by council district); "How we tested this" (Table 4,
District 7 one change at a time, with its note; the result, the chart, what the test asks, at
95% only, how wards are assigned and split, cautions and limits, rental units against the
hearing figure); footer (the two dates, the engine commit, and the nine "Data sources" lines in
the owner's wording of 2026-11-20, blocks `source-1` to `source-9` in `prose-sources.md`).

## `data/counts.json`

| Key | Contents |
|---|---|
| `provenance` | `engine_commit`, `snapshot_date`, `run_date`, `snapshot_manifest_sha256`, `ward_layer_manifest_sha256`, `input_files_sha256` (one per file read) |
| `boston` | `complaints`, `rental_units`, `rate` (baseline, citywide) |
| `districts` | nine entries: `district`, `complaints`, `rental_units`, `rate`, `lower_95`, `upper_95`, `class_95`, `lower_99_8`, `upper_99_8`, `class_99_8`, `bar_share`, `full_grid_share`, `full_grid_cells` |
| `district_7_variants` | 22 entries in the results summary's Table 2 order: `variant`, `district_7`, `boston`, `upper_95`, `upper_99_8`, `width_99_8` (the last three absent when District 7 is under the minimum) |
| `wards` | 22 entries, ward 1 to 22: `ward`, `complaints`, `rental_units`, `rate`, `pieces`, and `district` on an unsplit ward only; each piece: `district`, `complaints`, `rental_units`, `rate`. A ward is split when `pieces` is not empty. `rate` is absent on a ward or piece with fewer than 20 complaints; `complaints` and `rental_units` are always whole numbers |

`full_grid_cells` is the number of full-grid cells behind `full_grid_share` (cells where the
district has 20 or more complaints), as in the results summary's "100% of 2,452".

**`district` on an unsplit ward is derived by the export**, because the run's files do not state
it. The rule (`place_unsplit_wards`): assign each unsplit ward to one council district such that,
for every district, the baseline complaints and the baseline rental units of its ward pieces plus
its whole wards both equal the district's baseline totals exactly. There must be exactly one such
assignment; if there is none, or more than one, the export stops with an error. Pieces with no
district count towards no district.

Baseline is calendar 2025, rate per 1,000 rental units. A district or variant with fewer than
20 complaints carries `"under the minimum"` in place of its complaint count and rate (a
district keeps its rental units). A ward or piece with fewer than 20 complaints keeps its
complaint count and rental units and has no `rate` key; the page shows the count and the rental
units and, in the rate cell, "not shown (fewer than 20 complaints)". The export keeps its check
that the run's suppression flag agrees with the 20-complaint minimum, and the build refuses a
ward or piece whose rate does not follow that minimum. Wards carry no class, limit, verdict or
rank.

The page shows the district of an unsplit ward in Table 2 and Table 3, each time with the
sentence that it is worked out from the totals, not read from a source file.

### Fixed vocabulary

Every text value outside `provenance` is one of:

- classes: `within`, `above`, `below`
- markers: `under the minimum` (districts and District 7 variants only), `no district` (a piece
  of a ward whose lots have no district)
- variant labels: `Baseline`, `One per issue per building per 7 days`, `Share of buildings with
  a complaint (%)`, `Per 100 rental buildings`, `Adding lots without a usable unit count`,
  `Private owners only`, `Private owners, lots added`, `Private, not subsidized or nonprofit`,
  `Same, lots added`, `1 to 3 units`, `4 to 6 units`, `7 to 49 units`, `50 or more units`,
  `Emergencies only`, `Without general living conditions`, `Inspector citations only`,
  `Complaint followed by a citation within 60 days`, `Older address matching`, `Without old
  records still open`, `Without invalid or no-violation closures`, `2023`, `2024`

`provenance` values are dates (`YYYY-MM-DD`) and hexadecimal hashes only. The tests check both
lists against the committed file.

## Tests

`tests/test_council_preview.py`: the export on a made-up run (closed key list, vocabulary,
suppression, piece order, ward placement (a case that resolves, one with no assignment and one
with two, both of which stop the export), refusals for a changed file, an off-list name, an unexpected area, a
bad class, a wrong suppression flag, an output inside the run folder, and the command line's
pinned hashes); files opened by each script; byte-identical builds; page safeguards; table
captions and header scopes; the minimum count (wards and pieces under 20 show the count and
no rate; the build refuses a rate that disagrees); no class, limit or verdict in the ward section;
District 7 marked by shape and text; limits in every row with a class; every prose block used
once; page order, the "On this page" list and table numbering; the opening shown unchanged
when present and the placeholder and warning when absent; the placement sentence beside every
unsplit ward's district; one font weight for whole-ward rows; the footer's nine data sources;
and a scan of the page and every file here for excluded terms, held as SHA-256 digests so that
this folder never spells them out.
