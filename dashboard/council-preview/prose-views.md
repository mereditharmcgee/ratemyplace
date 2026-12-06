# Prose sources for the council-scope views

The new pages built by `build_views.py`: the ward map (`ward-map.html`), complaint types by district
(`complaint-types.html`), heat complaints by month (`heat-by-month.html`) and the one-pager for each district
(`<n>/one-pager.html`, printed to `<n>/one-pager.pdf`). Every sentence on those pages that is not a table cell, a
heading or a short label is a block below, or a block of `prose-districts.md` reused unchanged.

Format: as `prose-districts.md` (a `###` line with the block id, a `Source:` line, a `Kind:` line, and the text as
`>` lines joined with single spaces). Text in `{braces}` is filled from `data/views.json`, `data/districts.json` or
`data/trash-wards.json` when the page is built.

Kinds:

- **draft**: new wording, written for these views on 2026-12-04, for the owner to edit. The `Source:` line says
  "coordinator draft for the owner to edit, 2026-12-04" and names what the sentence rests on. No em or en dashes
  (the build refuses a draft that holds one).
- **owner**: the owner's own approved words, word for word, from her answers of 2026-12-05 to the five T16
  decisions (docs/coordination/2026-12-05-council-scope-answers.md in the main checkout). The build pins them and refuses a page whose text
  differs from her sentence.

Blocks reused from `prose-districts.md`, unchanged (the build reads them from there and refuses any of them that is
a draft or holds a dash): `label-rest` (approved), `headline-1` and the headline's middle sentence for the district
(approved), `headline-3` (approved), `label-main-start` (approved), `points-heading` (approved), `points-label`
(owner), `points-district` (owner), `source-1` to `source-7`, `source-9`, `source-10` and `source-11` (copied and owner), and `hwc-link` (the link text
"How we counted", T15 draft already on the published pages).

## Ward map

### wm-intro
Source: coordinator draft for the owner to edit, 2026-12-04. Says what the page shows. Fix round of 2026-12-04 (F7): the two sentences on using the buttons and the map moved to block wm-use, which only the script shows, so the page reads true with scripts off; the words are unchanged.
Kind: draft

> This map shows Boston's 22 wards, with the nine council district boundaries drawn over them as thick lines. Every ward is also listed in the table below the map.

### wm-use
Source: coordinator draft for the owner to edit, 2026-12-04. How to use the buttons and the map: the two middle sentences of block wm-intro, unchanged, moved here in the fix round (F7). Shown by the script only; with scripts off there are no buttons and the map colors show complaints, as its key says.
Kind: draft

> Use the buttons to choose what the colors show. Hover over a ward, tap it, or move to it with the Tab key to see its numbers.

### wm-desc-complaints
Source: coordinator draft for the owner to edit, 2026-12-04. The main count's ward figures, the same as the district pages' ward tables (data/districts.json counts[0].wards).
Kind: draft

> Living-conditions complaints made to 311 in 2025, for every 1,000 rental units. Rental units are the main count, the same one the district pages start on.

### wm-desc-citations
Source: coordinator draft for the owner to edit, 2026-12-04. The run's P4.C1.D1.O1.G2.Y2025.Q0 rows; by district they equal the district pages' inspector citations (citations_2025), checked by export_views.py.
Kind: draft

> Housing violation citations written by city inspectors in 2025, for every 1,000 rental units, using the same main count of rental units. Added up by district, these are the citations on the district pages.

### wm-desc-trash
Source: coordinator draft for the owner to edit, 2026-12-04. Fill-ins: the lookback dates in data/trash-wards.json. "Who was billed, not who caused it": the owner's brief of 2026-12-04, item 1 framing; counts not dollars: her decision "show ticket counts by district and ward, not dollars".
Kind: draft

> Trash and snow tickets written from {start} to {end}, counted by ward. These are numbers of tickets, not rates and not dollars. A ticket shows who was billed, not who caused the problem.

### wm-key
Source: coordinator draft for the owner to edit, 2026-12-04. Explains the key; no ranking words.
Kind: draft

> The key shows the range each color stands for. Darker colors stand for larger numbers.

### wm-few
Source: coordinator draft for the owner to edit, 2026-12-04. The owner's rule for the new views (brief of 2026-12-04): small numbers are shown with a "based on few cases" flag, under 20.
Kind: draft

> Hatched wards and rows marked "based on few cases" have fewer than 20 complaints, citations or tickets. Their numbers are shown, but a small number can change a lot from one year to the next.

### wm-split
Source: coordinator draft for the owner to edit, 2026-12-04. Fill-in: the number of split wards in data/districts.json. The district pages show split wards as pieces and hide a piece's rate under 20 complaints (wards-under-20); the new views show it with the flag (the owner's brief of 2026-12-04). Fix round of 2026-12-04 (F9): a ward is split by where its rental buildings are, so the first sentence says that ("cross a council district line" was not exactly true: Ward 1 also touches District 3 through the harbor islands, which have no rental units).
Kind: draft

> {split} wards have rental buildings in more than one council district. The map colors each of them by its whole-ward number. The district pages show these wards as pieces, one in each district, and so does the table below. On the district pages a piece with fewer than 20 complaints shows its count but not its rate. Here the rate is shown, with the few-cases flag.

### wm-trash-pieces
Source: coordinator draft for the owner to edit, 2026-12-04. data/trash-wards.json holds whole wards only.
Kind: draft

> Ticket counts are for whole wards only. They are not split into ward pieces.

### wm-unmatched
Source: coordinator draft for the owner to edit, 2026-12-04. Fill-in: unmatched_tickets in data/trash-wards.json.
Kind: draft

> {n} tickets could not be placed in a ward, so they are not on the map or in the table.

### wm-islands
Source: coordinator draft for the owner to edit, 2026-12-04. export_views.CLIP_EAST: the map is cropped at longitude -70.965.
Kind: draft

> The outer harbor islands, part of Ward 1 and District 3, are off the right edge of the map.

### wm-boundaries
Source: coordinator draft for the owner to edit, 2026-12-04. Ward layer: the run's ward_layer_manifest_sha256 (supplement pulled 2026-11-18); district layer: the snapshot of 2026-11-17 (data/wards-geo.json provenance).
Kind: draft

> The ward and council district boundaries are the city's, the same files behind the district pages. The outlines are simplified so the page loads quickly.

### wm-hint
Source: coordinator draft for the owner to edit, 2026-12-04. The panel's text before a ward is chosen; screen only.
Kind: draft

> Choose a ward on the map to see its numbers here.

### wm-cap-complaints
Source: coordinator draft for the owner to edit, 2026-12-04. Names the table.
Kind: draft

> Every ward in ward order, with the pieces of split wards: complaints in 2025, rental units, and complaints per 1,000 rental units (main count).

### wm-cap-citations
Source: coordinator draft for the owner to edit, 2026-12-04. Names the table.
Kind: draft

> Every ward in ward order, with the pieces of split wards: inspector citations in 2025, rental units, and citations per 1,000 rental units (main count).

### wm-cap-trash
Source: coordinator draft for the owner to edit, 2026-12-04. Names the table. Fill-ins: the lookback dates.
Kind: draft

> Every ward in ward order: trash and snow tickets written from {start} to {end}.

### wm-fixture
Source: coordinator draft, 2026-12-04, for test builds only: shown when the page is built from the test fixture in place of data/trash-wards.json. Never in a real build.
Kind: draft

> TEST BUILD: the trash and snow numbers on this page are made up.

## Complaint types by district

### ct-intro
Source: coordinator draft for the owner to edit, 2026-12-04. The engine's complaint types (pipeline rules.living_bucket, the `bucket` column the engine counts), the baseline year 2025 and the main count.
Kind: draft

> What kinds of living-conditions complaints were made in 2025, in each council district and across Boston. Each type is shown as a share of all the area's complaints and as a rate for every 1,000 rental units, using the main count of rental units, the same one the district pages start on.

### ct-types
Source: coordinator draft for the owner to edit, 2026-12-04. engine.complaint_rows(): rodent, rat bite and pigeon requests are left out of every count (the pipeline's `rodent` flag).
Kind: draft

> The types are the ones our analysis uses to sort 311 living-conditions complaints. Complaints about rats and pigeons are left out, as in every count on the district pages.

### ct-few
Source: coordinator draft for the owner to edit, 2026-12-04. The owner's rule for the new views (brief of 2026-12-04).
Kind: draft

> "Based on few cases" marks a type with fewer than 20 complaints in the area. The number is shown, but a small number can change a lot from one year to the next.

### ct-chart-caption
Source: coordinator draft for the owner to edit, 2026-12-04. Names the chart. Fill-in: the district.
Kind: draft

> {district} and Boston: complaints in 2025 for every 1,000 rental units, by type. {district} is solid and Boston is hatched, on one scale starting at zero. The numbers are in the table below.

### ct-table-caption
Source: coordinator draft for the owner to edit, 2026-12-04. Names the table. Fill-in: the district.
Kind: draft

> {district} and Boston, 2025: complaints by type, each type's share of all complaints, and complaints per 1,000 rental units (main count).

### ct-rounding
Source: coordinator draft for the owner to edit, 2026-12-04. Shares are rounded half up to one decimal (export_districts.share_half_up).
Kind: draft

> Shares are rounded, so they may not add up to exactly 100%.

### ct-def-heat
Source: coordinator draft for the owner to edit, 2026-12-04. rules.living_bucket: types starting "Heat" (311 type "Heat - Excessive Insufficient").
Kind: draft

> Too little or too much heat.

### ct-def-pests
Source: coordinator draft for the owner to edit, 2026-12-04. rules.living_bucket "pests_interior": pest infestation, mice infestation and bed bugs (pigeon infestation is left out by the rodent flag).
Kind: draft

> Insects, mice and bed bugs inside the home.

### ct-def-utilities
Source: coordinator draft for the owner to edit, 2026-12-04. rules.living_bucket "utilities": no water, electricity or gas; unsatisfactory electrical or plumbing; cross metering; sewage or septic backup.
Kind: draft

> No water, electricity or gas, poor electrical or plumbing service, shared meters, and sewage backups.

### ct-def-mold
Source: coordinator draft for the owner to edit, 2026-12-04. rules.living_bucket "mold_ventilation": chronic dampness or mold, poor ventilation.
Kind: draft

> Chronic dampness, mold and poor ventilation.

### ct-def-living
Source: coordinator draft for the owner to edit, 2026-12-04. rules.living_bucket "living_conditions"; the same group as the how-we-counted page's block hwc-p3.
Kind: draft

> Unsatisfactory or squalid conditions, or a unit's condition at move-in.

### ct-def-maintenance
Source: coordinator draft for the owner to edit, 2026-12-04. rules.living_bucket "maintenance": the 311 type "Maintenance Complaint - Residential".
Kind: draft

> Requests for repairs and upkeep in a home.

### ct-def-unsafe
Source: coordinator draft for the owner to edit, 2026-12-04. rules.living_bucket "unsafe_dangerous": the 311 type "Unsafe Dangerous Conditions".
Kind: draft

> Conditions reported as unsafe or dangerous.

### ct-def-other
Source: coordinator draft for the owner to edit, 2026-12-04. rules.living_bucket "other_living": lead, carbon monoxide, Breathe Easy and other housing requests.
Kind: draft

> Lead, carbon monoxide and other housing requests.

## Heat complaints by month

### hm-intro
Source: coordinator draft for the owner to edit, 2026-12-04. Fill-ins: the first and last months in data/views.json (heat.months) and the snapshot date.
Kind: draft

> Heat complaints each month from {first} through {last}, for Boston and for each council district. {last} is the last full month before the data snapshot of {snapshot}, so 2026 is the year so far.

### hm-what
Source: coordinator draft for the owner to edit, 2026-12-04. engine.complaint_rows(BASELINE) at lots in the main count, type "heat" (rules.living_bucket); the 2023, 2024 and 2025 totals equal the run's heat counts for those years (checked in compute_views.py).
Kind: draft

> A heat complaint is a 311 living-conditions complaint about too little or too much heat, counted the same way as the district pages' main count.

### hm-why-rates
Source: coordinator draft for the owner to edit, 2026-12-04. The choice of rates: one main count of rental units divides every month, as the one-change rows for 2023 and 2024 on the district pages do.
Kind: draft

> Why rates. Boston has many times as many rental units as any one district, so on one chart its counts would dwarf a district's. The chart shows heat complaints for every 1,000 rental units instead. Every month is divided by the same main count of rental units, the one the district pages also use for 2023 and 2024, so each line rises and falls exactly as its counts do. The tables give the counts too.

### hm-few
Source: coordinator draft for the owner to edit, 2026-12-04. The owner's rule for the new views (brief of 2026-12-04).
Kind: draft

> An open circle, and "based on few cases" in the table, mark a month with fewer than 20 heat complaints in the area. Its number is shown, but a small number can change a lot from one month to the next.

### hm-district-few
Source: coordinator draft for the owner to edit, 2026-12-04. Fill-ins: the count of the district's months under 20, the number of months, the district.
Kind: draft

> In {district}, {under} of the {months} months have fewer than 20 heat complaints, so the yearly totals are steadier than any one month.

### hm-summary
Source: coordinator draft for the owner to edit, 2026-12-04. Fill-ins worked out from data/views.json: the area's total over all months, and the part made in October through March.
Kind: draft

> {area} had {total} heat complaints from {first} through {last}. Of these, {cold} ({pct}%) were made in the months from October through March.

### hm-chart-caption
Source: coordinator draft for the owner to edit, 2026-12-04. Names the chart. Fill-in: the area or areas.
Kind: draft

> {areas}: heat complaints per 1,000 rental units, by month. The numbers are in the table below.

### hm-table-caption
Source: coordinator draft for the owner to edit, 2026-12-04. Names the table. Fill-in: the area or areas.
Kind: draft

> {areas}: heat complaints by month, and per 1,000 rental units (main count).

### hm-years-caption
Source: coordinator draft for the owner to edit, 2026-12-04. Names the table. Fill-in: the area or areas and the last month.
Kind: draft

> {areas}: heat complaints by year. 2026 runs through {last} only.

## One-pager

### op-rate-caption
Source: coordinator draft for the owner to edit, 2026-12-04. Names the table; the figures are the district page's rate table, main count.
Kind: draft

> {district} and Boston, main count: complaints in 2025, rental units and rate per 1,000 rental units.

### op-key-caption
Source: coordinator draft for the owner to edit, 2026-12-04. Names the table; every figure is on the district page (citations_2025 and age_before_1920 in data/districts.json).
Kind: draft

> {district} and Boston. Each of these figures is also on the district page.

### op-fines
Source: the owner's approved wording of 2026-12-05, word for word (her answers to the five T16 decisions, item 2; docs/coordination/2026-12-05-council-scope-answers.md in the main checkout). The one-pager's fines line, in place of the two method lines (blocks points-district-caption and points-district-fines) under the district sentence. Fill-ins: owners with points from unpaid fines over $1,000, added up per owner, with every Public Works ticket ({every}) and without the trash and snow tickets ({without}), from ordinance_points.point_sources in data/districts.json and checked against owners in data/trash.json. The build refuses any figures but her 247 and 70. Her "most" is a share of the fine points, not a ranking; the ranking check lets this one sentence through.
Kind: owner

> Citywide, most fine points come from trash and snow tickets: {every} owners have points from unpaid fines over $1,000, and only {without} still do once those come out.

### op-isd-ask
Source: the owner's approved wording of 2026-12-05, word for word (her answers to the five T16 decisions, item 5: "this is the approved wording, from my emails to all 13 councilors"; docs/coordination/2026-12-05-council-scope-answers.md in the main checkout). It replaces the coordinator's draft of 2026-12-04 and its Draft marking.
Kind: owner

> Public data can't show exactly who the list would catch: ISD works from fuller records, and some kinds of points, like unregistered units, can't be checked publicly at all. Before a vote, ISD should run the rule against its own records and show who it would list, and for what.

### op-more
Source: coordinator draft for the owner to edit, 2026-12-04. Points the reader to the full page; names only parts that are on it.
Kind: draft

> The full page adds wards, every way we counted, rental buildings, housing age and inspector citations.

## Labels

Every visible string on the new pages that is not a number, a date or the text of a block (here or in
`prose-districts.md`) is a label below or a label of `prose-districts.md`. `{n}` stands for a number. Format: a `- `
line, the label in backticks, then its source in brackets. All are coordinator drafts for the owner to edit,
2026-12-04, unless a source says otherwise.

- `Ward map` [page heading]
- `Ward map | RateMyPlace` [page title]
- `ratemyplace.org/districts/ward-map` [page link]
- `Complaint types by district` [page heading]
- `Complaint types by district | RateMyPlace` [page title]
- `ratemyplace.org/districts/complaint-types` [page link]
- `Heat complaints by month` [page heading]
- `Heat complaints by month | RateMyPlace` [page title]
- `ratemyplace.org/districts/heat-by-month` [page link]
- `District {n}: one-page summary | RateMyPlace` [one-pager title]
- `One-page summary` [one-pager eyebrow]
- `Show` [the switch's and the pickers' label]
- `Complaints per 1,000 rental units` [ward map switch, panel and column header]
- `Inspector citations per 1,000 rental units` [ward map switch and panel]
- `Trash and snow tickets` [ward map switch, panel and column]
- `Key` [ward map key heading]
- `{n} to {n}` [key bin: the range of shown values the color stands for, from 0 (T16 integration: replaces "under {n}", which read like the few-cases rule)]
- `{n} and over` [key bin]
- `based on few cases` [the owner's flag words, brief of 2026-12-04]
- `Hatched: based on few cases` [key entry for the flag]
- `Open circle: based on few cases` [chart key entry for the flag]
- `Complaint types chart, District {n} and Boston` [chart title]
- `Heat complaints chart` [chart title]
- `Ward {n}` [panel heading]
- `Ward {n} (whole ward)` [table row; the district pages' wording]
- `Ward {n} (piece)` [table row; the district pages' wording]
- `Split` [district column for a split ward]
- `District` [column header]
- `Tickets` [column header]
- `Citations per 1,000 rental units` [column header]
- `Skip the map` [skip link to the table]
- `District {n} is outlined on the map.` [T17 draft: ward map, shown before the link back when reached from a district page]
- `Split across Districts {n}` [panel]
- `Split across Districts {n} and {n}` [panel]
- `Split across Districts {n}, {n} and {n}` [panel]
- `Split across Districts {n}, {n}, {n} and {n}` [panel]
- `D{n}` [district label on the map]
- `Type` [column header]
- `Share of complaints` [column header]
- `What each type includes` [heading]
- `Heat` [type]
- `Pests` [type]
- `Water, power, gas and sewage` [type]
- `Mold and dampness` [type]
- `General living conditions` [type; how-we-counted's "general living conditions group"]
- `Maintenance` [type]
- `Unsafe or dangerous conditions` [type]
- `Other` [type]
- `All living-conditions complaints` [total row]
- `Month` [column header]
- `Year` [column header]
- `Boston heat complaints` [column header]
- `Boston per 1,000 rental units` [column header]
- `District {n} heat complaints` [column header]
- `District {n} per 1,000 rental units` [column header]
- `2026 so far` [year row]
- `Heat complaints by year` [heading]
- `Why rates.` [bold lead-in of block hm-why-rates, read with the rest of the block]
- `per 1,000` [chart axis title]
- `Jan {n}` [chart axis tick]
- `Jul {n}` [chart axis tick]
- `January {n}` [month]
- `February {n}` [month]
- `March {n}` [month]
- `April {n}` [month]
- `May {n}` [month]
- `June {n}` [month]
- `July {n}` [month]
- `August {n}` [month]
- `September {n}` [month]
- `October {n}` [month]
- `November {n}` [month]
- `December {n}` [month]
- `Main rate` [one-pager heading]
- `Key numbers` [one-pager heading]
- `Figure` [one-pager column header]
- `Buildings with a citation per 1,000 rental units` [one-pager row; the district page's two column headers read together]
- `Ask for ISD` [one-pager heading]
- `How we counted:` [one-pager line lead]
- `ratemyplace.org/districts/how-we-counted` [one-pager line; the page's own link label]
- `Download one-pager` [screen link on the one-pager's own screen view]
