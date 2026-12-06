# Prose sources for the trash and snow pages

Every sentence on the two pages that `build_trash.py` writes (`dist/districts/trash-and-snow.html` and
`dist/districts/what-the-list-would-count.html`) that is not a number, a table cell or a short label
is listed below with its source. The build takes the pages' prose from the quoted blocks in this file
and from nowhere else, and refuses a page that shows any other string (see "Labels" at the end).

Kinds, as in `prose-districts.md`:

- **draft**: written for these pages on 2026-12-04 for the owner to edit. Plain words for a council
  staffer, no em or en dashes (the build refuses a draft that holds one). Text in `{braces}` is filled
  from `data/trash.json` when the page is built.
- **owner**: the owner's own words, word for word, from her brief of 2026-12-04
  (`docs/coordination/2026-12-04-council-scope-brief.md` in the main checkout).
- **copied**: a block already on the district pages (`prose-districts.md`), copied unchanged; the
  `Source:` line names the block.

Format: a `###` line with the block id, a `Source:` line, a `Kind:` line, and the text as `>` lines
joined with single spaces.

## Both pages

### label-rest
Source: copied, prose-districts.md block label-rest (the owner's approved label line, sentences 2 and 3).
Kind: copied

> Based on public city data as of November 17, 2026. All figures are estimates.

### source-10
Source: copied, prose-districts.md block source-10 (the owner's words of 2026-11-29).
Kind: copied

> Public Works Violations (Analyze Boston)

### source-2
Source: copied, prose-districts.md block source-2 (the owner's wording, 2026-11-20).
Kind: copied

> Boston property assessment, fiscal year 2026 (Analyze Boston)

### source-3
Source: copied, prose-districts.md block source-3 (the owner's wording, 2026-11-20).
Kind: copied

> Boston address list, SAM (Analyze Boston)

### source-6
Source: copied, prose-districts.md block source-6 (the owner's wording, 2026-11-20).
Kind: copied

> City Council district boundaries (Analyze Boston)

### source-7
Source: copied, prose-districts.md block source-7 (the owner's wording, 2026-11-20).
Kind: copied

> Ward boundaries (Analyze Boston)

### few-rule
Source: coordinator draft for the owner to edit, 2026-12-04. States the brief's new small-numbers rule for the new views ("don't hide small numbers. Show them with a 'based on few cases' flag (use under 20 as the flag threshold)").
Kind: draft

> Every count is shown, however small. A count under 20 carries the words "based on few cases", since a small count can change a lot from one year to the next.

## Trash and snow

### ts-intro
Source: coordinator draft for the owner to edit, 2026-12-04. The brief, item 1, and DECISIONS ALREADY MADE ("Trash and snow" = the 12 codes); the lookback is score.py's (the brief: "Nov 17, 2025 to Nov 17, 2026").
Kind: draft

> This page looks at 12 kinds of city Public Works tickets, for trash and for snow. Under the proposed ordinance, unpaid tickets like these add to an owner's unpaid fines, and unpaid fines over $1,000 give points. The page counts the tickets still unpaid for the year the ordinance looks back over, November 17, 2025 to November 17, 2026, and shows how much they change the number of owners who get those points.

### ts-codes-caption
Source: coordinator draft for the owner to edit, 2026-12-04. Names the codes table (the brief: "each code in plain words, ticket counts citywide"; citywide dollar totals are allowed by DECISIONS ALREADY MADE).
Kind: draft

> Boston as a whole: the 12 trash and snow codes in three groups, the fine for one ticket line, and the unpaid ticket lines from November 17, 2025 to November 17, 2026, with what they add up to.

### ts-dollars
Source: coordinator draft for the owner to edit, 2026-12-04. Fill-in: the citywide unpaid total of the 12 codes. The owner's answer of 2026-12-05 (item 1: "Fine column: leave it. Drop the "dollars by district stay internal" rule. Fines are fixed per code and the counts are public."; docs/coordination/2026-12-05-council-scope-answers.md in the main checkout): the page is left as it is, with no district or ward dollar totals added. The block's second sentence, on where dollar amounts are shown, removed by the owner's words of 2026-12-06 (her follow-up, docs/coordination/2026-12-05-council-scope-answers.md in the main checkout).
Kind: draft

> Across Boston, the unpaid trash and snow ticket lines add up to {dollars}.

### ts-districts-caption
Source: coordinator draft for the owner to edit, 2026-12-04. Names the side-by-side table (DECISIONS ALREADY MADE: "districts side by side, ordered 1 to 9").
Kind: draft

> Unpaid trash and snow ticket lines in each council district, November 17, 2025 to November 17, 2026. Districts are in number order.

### ts-placed
Source: coordinator draft for the owner to edit, 2026-12-04. Fill-ins: the lines placed in a district and a ward, all lines, the share placed (one decimal) and the lines not placed. Placement as on the district pages: ticket to lot through its SAM address record, lot to district by its location, lot to ward by the district pages' ward rule (analyze.py, the verified trash and snow check of 2026-12-04). Fix round of 2026-12-04 (F5): "have no usable address record" was loose; the lines not placed include address ids missing from the address list, address records whose parcel is not in the fiscal year 2026 assessment, and lines with a blank id, so the sentence now says they can't be matched to a property lot in the city's address and assessing records.
Kind: draft

> Each ticket line is placed on a property lot through its city address record, and the lot in a council district and a ward the same way as on the district pages. {placed} of the {all} unpaid lines were placed ({share}%). The other {unplaced} can't be matched to a property lot in the city's address and assessing records; they count in Boston's total only.

### ts-district-caption
Source: coordinator draft for the owner to edit, 2026-12-04. Fill-in: the district. Names a district view's codes table (the brief: "ticket counts ... by district").
Kind: draft

> {district} and Boston: unpaid trash and snow ticket lines by code, November 17, 2025 to November 17, 2026.

### ts-wards-caption
Source: coordinator draft for the owner to edit, 2026-12-04. Fill-in: the district. Names a district view's ward table (the brief: "ward detail if it holds up"). A piece is a ward split between districts, as on the district pages.
Kind: draft

> Unpaid trash and snow ticket lines in each ward of {district}, November 17, 2025 to November 17, 2026. For a ward split between districts (a piece), only its part in {district} is counted.

### ts-owners-intro
Source: coordinator draft for the owner to edit, 2026-12-04. Fill-ins: the 247 and the 70 (the verified check of 2026-12-04, "as written": private owners plus subsidized and nonprofit owners; public owners left out). The ordinance's fines rule: points for unpaid fines over $1,000 (the district pages' points table).
Kind: draft

> Counting every unpaid Public Works ticket from the year, and adding fines up per owner, {base} owners have unpaid fines over $1,000 and get points for them. Without the 12 trash and snow codes, {after} do. These counts cover private owners and subsidized or nonprofit owners; public owners are left out. They are for Boston as a whole and are not shown by district.

### ts-drop-caption
Source: coordinator draft for the owner to edit, 2026-12-04. Fill-in: the 247. Names the breakdown table (the brief: "how many owners drop when each group is removed").
Kind: draft

> Boston as a whole: of the {base} owners, how many no longer have unpaid fines over $1,000 when a group of codes is taken out.

### ts-merged
Source: coordinator draft for the owner to edit, 2026-12-04. Fill-ins: 243, 247 and 70 (the brief: "the merged-duplicates check (243 -> 70)"; round 2 of the verified check, same address, same day, same code merged into one line).
Kind: draft

> A check on duplicates: some lines look like one ticket entered more than once, with the same address, the same day and the same code. Merged into one line each, {merged_base} owners have unpaid fines over $1,000 instead of {base}, and without the 12 codes it is still {merged_after}.

### ts-frame-1
Source: coordinator draft for the owner to edit, 2026-12-04. The brief's required framing: "overfilled barrels (code 3) drive most of the drop, and they can matter to tenants (rats). Don't imply trash tickets have nothing to do with housing." Fill-ins: code 3's drop and the 247.
Kind: draft

> Overfilled barrels and dumpsters (code 3) drive most of the drop: taking out code 3 alone removes {drop3} of the {base} owners. That does not make these tickets unrelated to housing. An overfilled barrel or dumpster can draw rats, and rats are a problem for the tenants who live there.

### ts-frame-2
Source: coordinator draft for the owner to edit, 2026-12-04. The brief's required framing: "Show that the fines rule can't tell a rat problem from a missed pickup day, and that tickets show who was billed, not who caused it."
Kind: draft

> The fines rule only adds up dollars. It can't tell a building with a rat problem from one that missed a pickup day. And a ticket shows who the city billed, not who caused the problem.

### ts-note-unpaid
Source: coordinator draft for the owner to edit, 2026-12-04. The brief's required note: "'unpaid' means status Open, which may include tickets never closed out".
Kind: draft

> "Unpaid" means the ticket line's status in the city's data is Open. That can include tickets that were settled or dropped but never closed out in the records.

### ts-note-lines
Source: coordinator draft for the owner to edit, 2026-12-04. The brief's required note: "counts are ticket lines, not ticket numbers".
Kind: draft

> Counts are ticket lines, not ticket numbers. One ticket can carry several lines, one for each code written on it, so there are fewer tickets than lines.

### ts-note-letters
Source: the owner's words of 2026-12-05, word for word (her answers to the five T16 decisions, item 4, which also drops the draft's claim about what the letters stand for; docs/coordination/2026-12-05-council-scope-answers.md in the main checkout).
Kind: owner

> The letter after a snow code is not a count of repeat offenses.

### ts-note-same
Source: coordinator draft for the owner to edit, 2026-12-04. The brief's required note: "codes 1 and 3 often appear on the same ticket".
Kind: draft

> Codes 1 and 3 often appear on the same ticket: trash stored the wrong way and an overfilled barrel, written up together.

### ts-method
Source: coordinator draft for the owner to edit, 2026-12-04. What the counts are, from score.py and analyze.py (open lines, status date in the lookback inclusive, score.py's removal of exact repeats; fines from all Public Works codes, the over-$1,000 point).
Kind: draft

> Lines counted: Public Works ticket lines with status Open and a status date from November 17, 2025 to November 17, 2026, after removing exact repeats in the city's file. An owner's unpaid fines are the open lines on the owner's rental properties in that year, from every Public Works code.

## What the list would count

### wl-line
Source: the owner's words, the brief, item 2: "A clear, always-visible line", word for word.
Kind: owner

> This shows what public data suggests. It is not ISD's list. ISD works from fuller records, and some kinds of points can't be checked publicly at all.

### points-label
Source: copied, prose-districts.md block points-label (the owner's standing label for the ordinance analysis; the caution the district pages show first in their ordinance section).
Kind: copied

> This analysis is an estimate built from partial public data. It is not the list and must never be presented as one.

### wl-intro
Source: coordinator draft for the owner to edit, 2026-12-04. The brief, item 2 (checkboxes for each code and the three groups, the per owner or per building switch, a live count of owners with fine points above $1,000).
Kind: draft

> Under the proposed ordinance, an owner gets points when unpaid city fines add up to more than $1,000. Choose which trash and snow codes to count, and whether fines are added up per owner or per building, to see how many owners would get those points. Boston as a whole.

### wl-owner
Source: coordinator draft for the owner to edit, 2026-12-04. score.py's "main" specification: fines summed per owner across all of the owner's rental properties (the district pages' block points-district-fines says the same).
Kind: draft

> Per owner: all of an owner's unpaid fines across Boston are added together.

### wl-building
Source: coordinator draft for the owner to edit, 2026-12-04. score.py's "fines_per_property" specification: fines summed per property (per owner and lot), each property over $1,000 giving its owner points.
Kind: draft

> Per building: each property's unpaid fines are added up on their own, and a property over $1,000 gives its owner points.

### wl-other
Source: coordinator draft for the owner to edit, 2026-12-04. Fill-ins: the count with none of the 12 codes, per owner and per building (scenario table, all boxes clear).
Kind: draft

> Unpaid fines from other Public Works codes always count. With every box cleared, {owner_none} owners still have unpaid fines over $1,000 added up per owner, and {building_none} added up per building.

### wl-base
Source: coordinator draft for the owner to edit, 2026-12-04. Fill-ins: the per owner and per building counts with every code counted (247 and 191).
Kind: draft

> Added up per building, fewer owners pass $1,000 to begin with: {building_all} with every code counted, compared with {owner_all} added up per owner.

### wl-presets-caption
Source: coordinator draft for the owner to edit, 2026-12-04. The brief's no-script rule from the coordinator: "a short table of the preset scenarios (all, minus each group, minus all)".
Kind: draft

> Some starting points, Boston as a whole: owners with unpaid fines over $1,000, by which trash and snow codes are counted.

### wl-method
Source: coordinator draft for the owner to edit, 2026-12-04. The brief, item 2: "Precompute the combinations ... nothing owner-level ships to the browser".
Kind: draft

> The count for every combination of boxes, in both ways of adding up fines, was worked out ahead of time. This page holds only those totals: nothing about any owner, building, address or ticket.

## Labels

Every visible string on the two pages that is not a number, a date or the text of a block above (the
page title in the browser tab included) is one of the labels below. `{n}` stands for a number filled in
when the page is built. Format: a `- ` line, the label in backticks, a colon and its source. Sources:
**district pages** (a label already listed in `prose-districts.md`), **ticket file** (the Public Works
Violations file's own description of the code, in plain words), or **draft** (written for these pages
on 2026-12-04, coordinator draft for the owner to edit).

Header and navigation:

- `RateMyPlace`: district pages, the header wordmark
- `Skip to content`: district pages, the skip link
- `Council district`: district pages (picker label and eyebrow)
- `Council districts`: district pages (eyebrow on the how-we-counted page)
- `District {n}`: district pages
- `Citywide`: draft (the picker's first button)
- `How we counted`: district pages (the link to how-we-counted.html; since T17 also the navigation bar's last item)
- `Trash and snow`: district pages (T17, the navigation bar item, her words of 2026-12-06)
- `Ward map`: district pages (T17, the navigation bar item, her words of 2026-12-06)
- `Complaint types`: district pages (T17, the navigation bar item, her words of 2026-12-06)
- `Heat by month`: district pages (T17, the navigation bar item, her words of 2026-12-06)
- `Menu`: district pages (T17 draft, the navigation bar's menu on phones)
- `Back to District {n}`: district pages (T17 draft, the link back to a district page)
- `Page link:`: district pages
- `Print`: district pages (the print button)
- `Data sources`: district pages
- `Data snapshot`: district pages
- `Notes on the numbers`: draft (heading)
- `ratemyplace.org/districts/trash-and-snow`: draft (the page link)
- `ratemyplace.org/districts/what-the-list-would-count`: draft (the page link)

Trash and snow:

- `Trash and snow tickets`: draft (the page's heading)
- `Trash and snow tickets | RateMyPlace`: draft (the page's title)
- `What the tickets are`: the brief, item 1 ("What the tickets are")
- `By district`: draft (heading)
- `Owners with points for unpaid fines`: draft (heading)
- `Wards in District {n}`: district pages (ward heading)
- `Ward {n} (whole ward)`: district pages
- `Ward {n} (piece)`: district pages
- `Code`: draft (column header)
- `{n}a`: ticket file (a code with its letter)
- `{n}b`: ticket file (a code with its letter)
- `{n}c`: ticket file (a code with its letter)
- `{n}d`: ticket file (a code with its letter)
- `Group`: draft (column header)
- `#district-{n}`: draft (print only: the picked district's anchor after the page link)
- `What it means`: draft (column header)
- `Fine per line`: draft (column header)
- `Unpaid lines`: draft (column header)
- `Unpaid amount`: draft (column header)
- `Boston`: district pages
- `Not placed`: draft (column header: lines that can't be matched to a property lot in the city's address and assessing records)
- `Ward`: district pages (column header)
- `All 12 codes`: draft (a total row and a column header)
- `Improper storage (codes 1 and 2)`: the brief, item 1 ("improper storage (1, 2)")
- `Overfilled barrel or dumpster (code 3)`: the brief, item 1 ("overfilled barrel or dumpster (3)")
- `Snow (codes 15, 16 and 17)`: the brief, item 1 ("snow (15, 16, 17)")
- `Improper storage`: the brief, item 1 (column header)
- `Overfilled barrel or dumpster`: the brief, item 1 (column header)
- `Snow`: the brief, item 1 (column header)
- `Trash stored the wrong way, residential property`: ticket file, code 1 ("Improper storage trash: res")
- `Trash stored the wrong way, commercial property`: ticket file, code 2 ("Improper storage trash: com")
- `Barrel or dumpster overfilled`: ticket file, code 3 ("Overfilling of barrel/dumpster")
- `Snow not removed, private property`: ticket file, codes 15a to 15d ("Removal snow private prop", "Removal snow private property")
- `Snow not removed, non-residential property`: ticket file, codes 16a and 16b ("Removal snow non-res property")
- `Sidewalk not cleared of snow`: ticket file, codes 17a to 17c ("Failure clear sidewalk - snow")
- `${n}`: draft (a fine or a Boston-wide dollar amount)
- `Codes taken out`: draft (column header)
- `Owners no longer over $1,000`: draft (column header)
- `Owners still over $1,000`: draft (column header)
- `None (every code counted)`: draft (the breakdown table's first row)
- `Code 1 only`: draft (breakdown row)
- `Code 2 only`: draft (breakdown row)
- `Code 17a only`: draft (breakdown row)
- `Improper storage, codes 1 and 2`: draft (breakdown row)
- `Overfilled barrel or dumpster, code 3`: draft (breakdown row)
- `All trash, codes 1, 2 and 3`: draft (breakdown row)
- `Snow, codes 15, 16 and 17`: draft (breakdown row)
- `All 12 trash and snow codes`: draft (breakdown row)
- `based on few cases`: the brief, DECISIONS ALREADY MADE (the small-numbers flag)

What the list would count:

- `What the list would count`: the brief, item 2 (the page's heading)
- `What the list would count | RateMyPlace`: draft (the page's title)
- `Fines added up`: draft (the switch's label)
- `Per owner`: the brief, item 2 ("per owner"); a switch position and a column header
- `Per building`: the brief, item 2 ("per building"); a switch position and a column header
- `Codes to count`: draft (heading over the checkboxes)
- `All of this group`: draft (each group's own checkbox)
- `Code {n}: Trash stored the wrong way, residential property`: draft, with the ticket file's description
- `Code {n}: Trash stored the wrong way, commercial property`: draft, with the ticket file's description
- `Code {n}: Barrel or dumpster overfilled`: draft, with the ticket file's description
- `Code {n}a: Snow not removed, private property`: draft, with the ticket file's description
- `Code {n}b: Snow not removed, private property`: draft, with the ticket file's description
- `Code {n}c: Snow not removed, private property`: draft, with the ticket file's description
- `Code {n}d: Snow not removed, private property`: draft, with the ticket file's description
- `Code {n}a: Snow not removed, non-residential property`: draft, with the ticket file's description
- `Code {n}b: Snow not removed, non-residential property`: draft, with the ticket file's description
- `Code {n}a: Sidewalk not cleared of snow`: draft, with the ticket file's description
- `Code {n}b: Sidewalk not cleared of snow`: draft, with the ticket file's description
- `Code {n}c: Sidewalk not cleared of snow`: draft, with the ticket file's description
- `owners with unpaid fines over $1,000`: draft (the live count's words, after the number)
- `Fines added up per owner.`: draft (the live count's second line; the script switches it)
- `Fines added up per building.`: draft (the live count's second line; the script switches it)
- `of 12 trash and snow codes counted.`: draft (the live count's second line, after the number of codes)
- `Trash and snow codes counted`: draft (column header)
- `All 12 codes, as written`: draft (preset row)
- `All but improper storage (codes 1 and 2)`: draft (preset row)
- `All but overfilled barrel or dumpster (code 3)`: draft (preset row)
- `All but snow (codes 15, 16 and 17)`: draft (preset row)
- `None of the 12 codes`: draft (preset row)
- `Starting points`: draft (heading)
- `Codes counted:`: draft (print only: the lead-in of the list of checked codes)
- `none`: draft (print only: no code checked)
- `1, 2, 3, 15a, 15b, 15c, 15d, 16a, 16b, 17a, 17b, 17c`: draft (print only: the codes counted, as the page opens)
