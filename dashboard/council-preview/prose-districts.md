# Prose sources for the district pages

Every sentence on the district pages (`dist/districts/`) that is not a table cell, a heading or
a short label is listed below with its source. `build_districts.py` takes the pages' prose from
the quoted blocks in this file and from nowhere else. The tests check that every block is used.

Kinds:

- **approved**: the owner's approved copy, word for word from her build brief
  (`docs/coordination/2026-11-22-districts-brief.md` in the main checkout, saved 2026-11-22).
  Text in `{braces}` is a fill-in (the brief's square brackets, or the District 7 example's
  district name and two rates); the tests check that District 7's main-count fill-ins give the
  brief's example exactly.
- **copied**: a block already on the existing preview page's prose list (`prose-sources.md`),
  copied unchanged; the `Source:` line names the block and its own source.
- **coordinator**: a line whose wording the coordinator gave word for word (2026-11-22).
- **owner**: the owner's own words passed word for word by the coordinator after the brief was
  saved (2026-11-22); not in the saved brief.
- **own**: written for these pages. These name what a table shows, explain a display rule, or
  label a link. They state no finding. Text in `{braces}` is filled from `data/districts.json`.

Format: as `prose-sources.md`: a `###` line with the block id, a `Source:` line, a `Kind:` line,
and the text as `>` lines joined with single spaces.

## Headline

### headline-1
Source: the brief, "Headline (District 7 example)", sentence 1. Fill-ins: the district, its rate and Boston's rate (one decimal, as in the example).
Kind: approved

> In 2025, {district} had {rate} living-conditions complaints for every 1,000 rental units, compared with {boston_rate} across Boston.

### headline-higher_all
Source: the brief, "Headline", the rule's first case.
Kind: approved

> It came out higher than Boston every way we counted.

### headline-higher_almost
Source: the brief, "Headline", the rule's second case (also sentence 2 of the District 7 example).
Kind: approved

> It came out higher than Boston almost every way we counted.

### headline-lower_all
Source: the brief, "Headline", the rule's third case.
Kind: approved

> It came out lower than Boston every way we counted.

### headline-lower_almost
Source: the brief, "Headline", the rule's fourth case.
Kind: approved

> It came out lower than Boston almost every way we counted.

### headline-mixed
Source: the brief, "Headline", the rule's last case.
Kind: approved

> Depending on how we counted, it came out higher than Boston in some ways and lower in others.

### headline-3
Source: the brief, "Headline (District 7 example)", sentence 3. Fill-in: "[District N]'s".
Kind: approved

> Boston's districts differ a lot from one another, and {district}'s gap falls within that usual spread.

## Label line and toggle

### label-main-start
Source: the brief, "Label line", sentence 1.
Kind: approved

> Showing the main count.

### label-rest
Source: the brief, "Label line", sentences 2 and 3.
Kind: approved

> Based on public city data as of November 17, 2026. All figures are estimates.

### label-wider-start
Source: the brief, "Label line": "The first words change with the toggle".
Kind: approved

> Showing the wider count, which includes estimates.

### toggle-main
Source: the brief, "Toggle", the first label.
Kind: approved

> Main count

### toggle-wider
Source: the brief, "Toggle", the second label.
Kind: approved

> Wider count, includes estimates.

### context-1
Source: the brief, "Toggle", context line 1.
Kind: approved

> To compare districts fairly, we need to know how many rental units each building has. City records don't give a clear count for some buildings, mostly subsidized housing, public housing, and mixed-use buildings with shops and apartments together. The main count leaves those out: 2,563 complaints in 2025, compared with the 3,290 it includes. The wider count adds most of them back, using estimated unit counts.

### context-2
Source: the brief, "Toggle", context line 2.
Kind: approved

> At the November 16 hearing, ISD said 140,291 rental units are registered, which it described as 74% of all rental units. That would put the total near 190,000. ISD hasn't published those counts by district, so the rates here use our own building-by-building counts: about 126,000 units where city records give a clear count, or about 183,000 once the rest are added with estimates.

### main-only-complaints
Source: the coordinator's wording (2026-11-22) for a part with no wider-count version; shown above the one-change table and its "Why we counted" text under the wider count.
Kind: coordinator

> This part is shown for the main count only.

### main-only-buildings
Source: the coordinator's wording (2026-11-22), as main-only-complaints; shown above the rental buildings tables under the wider count. A second block because a block is used once per page.
Kind: coordinator

> This part is shown for the main count only.

## Complaints

### rate-caption
Source: Own. Names the table.
Kind: own

> {district} and Boston, {count}: complaints in 2025, rental units, rate per 1,000 rental units, and Boston's limits for {district} with the class at 95% and 99.8%.

### why-counted
Source: the brief, "Why we counted more than one way" (the whole quoted paragraph; its first sentence is shown in bold as the paragraph's title).
Kind: approved

> Why we counted more than one way. Any count of complaints involves judgment calls: which complaints count, what you divide by, which year you look at. If a result only shows up under one set of choices, it might just be a quirk of those choices. So we tried the other reasonable options too, like counting only emergencies such as no heat or no water, counting only problems an inspector confirmed, and looking at 2023 and 2024. It's like stepping on several bathroom scales. If they all say about the same thing, you can trust the number.

### one-change-caption
Source: Own. Names the table, says how many rows it has and that one variant was not run (coordinator's reading, 2026-11-22).
Kind: own

> {district}, one change at a time: {rows} rows, the baseline and {others} other ways of counting, in the run's order. One more way of counting was planned and not run, because its source was unavailable.

### one-change-units
Source: copied, prose-sources.md block table2-units (RS, the line directly under the heading of Table 2).
Kind: copied

> Per 1,000 rental units unless stated.

### one-change-hidden
Source: Own. Explains the 20-complaint display rule in the table.
Kind: own

> A row with fewer than 20 complaints shows its complaints and rental units only.

## Wards

### wards-caption
Source: Own. Names the table.
Kind: own

> Wards and ward pieces in {district}, {count}: complaints in 2025, rental units and rate per 1,000 rental units.

### wards-no-limits
Source: copied, prose-sources.md block wards-no-limits (own, the coordinator's fix round G5).
Kind: copied

> No limits or classes are shown for wards or pieces.

### wards-under-20
Source: copied, prose-sources.md block wards-under-20 (own, coordinator's wording, round 2, PC4).
Kind: copied

> Where a ward or a piece has fewer than 20 complaints, the count is shown and the rate is not.

### wards-placement
Source: copied, prose-sources.md block wards-placement (own, coordinator's wording, round 2, PC5).
Kind: copied

> The district shown for a ward that is not split is worked out from the totals, not read from a source file: it is the only placement in which every district's complaints and rental units add up exactly.

## Rental buildings

### buildings-size-caption
Source: Own. Names the table.
Kind: own

> Rental buildings by size (units in the building), {district} and Boston.

### buildings-citations-caption
Source: Own. Names the table; the citation dates counted are those in 2023 and 2024 (coordinator's reading, 2026-11-22).
Kind: own

> Rental buildings by citation history, {district} and Boston: the number of dates in 2023 and 2024 on which the building received a housing violation citation.

### buildings-owner-caption
Source: Own. Names the table.
Kind: own

> Rental buildings by type of owner, {district} and Boston.

### buildings-small
Source: Own. Explains the small-cell rule (the brief's standing rules; coordinator's reading, 2026-11-22).
Kind: own

> "Fewer than 5" stands for 1 to 4 buildings. "Not shown" marks a further cell left out so that a small count cannot be worked out from the totals.

## Housing age

The owner's housing-age text is one paragraph, held here in three blocks so that print can leave
out the sentence about bars (only the table prints). On screen the three are shown in order in
one paragraph, the first in bold as its title.

### age-intro-title
Source: the owner's edited copy of the brief's "Housing age" text, passed word for word by the coordinator on 2026-11-22, sentence 1.
Kind: owner

> When rental buildings were built.

### age-intro-bars
Source: the owner's words of 2026-11-22 (her change of "how many" to "what share"), sentence 2 of the same text. Not printed.
Kind: owner

> Each bar shows what share of the district's rental buildings, or units, went up in each period, with Boston alongside for comparison.

### age-intro-rest
Source: the owner's edited copy of the brief's "Housing age" text, passed word for word by the coordinator on 2026-11-22, sentences 3 and 4.
Kind: owner

> Build years come from city property records, and for very old buildings they're often estimates. This shows age only, not condition.

### age-note
Source: the owner's words of 2026-11-22. Shown once, directly under the chart, when AGE_NOTE_ENABLED is True (True since her answer of 2026-11-22); printed with the table.
Kind: owner

> Across Boston, most buildings in the 1980 to 1999 group are recorded as built in 1999, which likely stands in for an unknown year.

### main-only-age
Source: the coordinator's wording (2026-11-22), as main-only-complaints; shown above the housing-age part under the wider count.
Kind: coordinator

> This part is shown for the main count only.

### age-chart-caption
Source: Own, written for this page (T13f): names the chart, says the bars are shares and why, and that the first period has no start year.
Kind: own

> Share of {district}'s and Boston's {measure} with a recorded build year that went up in each period. The bars show shares, not counts, because Boston's counts are far larger than a district's; both use the same scale, starting at zero. The first period, before 1900, has no start year. The numbers are in the table below.

### age-table-caption
Source: Own, written for this page (T13f). Names the table.
Kind: own

> {district} and Boston: {measure} with a recorded build year by period, and each period's share of them.

### age-no-year
Source: Own, written for this page (T13f), on the coordinator's example. Boston's count only; no district's count of buildings with no year is shown.
Kind: own

> {count} of Boston's {total} rental buildings have no build year on record and are left out.

### age-cmp-caption
Source: her words of 2026-11-27 (T13q): the caption of the nine-district table, replacing the builder's caption (title: her answer of 2026-11-27, listed under Labels). Rows in district order, then Boston; nothing is ranked.
Kind: owner

> All nine council districts and Boston, counting only rental buildings with a recorded build year.

### age-1920-note
Source: her answer of 2026-11-27; figure checked in T13k. Directly under the nine-district table, once per page, on screen and in print.
Kind: owner

> Across Boston, 4,280 rental buildings are recorded as built in exactly 1920. They are not counted as built before 1920.

### age-unplaced-note
Source: the owner's words of 2026-12-01 (T13ae: "Yes, add it. Use the sentence as proposed under the before-1920 comparison"). Directly under the nine-district table, after block age-1920-note and styled as it, once per page, on screen and in print. The figure is checked by the build: Boston's "With a recorded build year" minus the nine districts' in data/districts.json must be 143, or the build refuses.
Kind: owner

> Boston's row includes 143 rental buildings that could not be placed in a council district, so the nine districts add up to less than Boston.

## Inspector citations

After housing age (and its nine-district comparison), before the ordinance points. The owner's
decisions of 2026-11-27 (T13o): totals only, no violation types, nothing by owner; buildings with
a citation first, then citations, each also per 1,000 rental units on the complaints section's
main count, with Boston alongside. Main count only; under the wider count the part shows the
housing-age part's line (`main-only-age`), and its figures do not change.

### citations-intro
Source: her words of 2026-11-27 (T13p): the paragraph with no lead-in (the heading already names the part) and her new last sentence.
Kind: owner

> When a city inspector confirms a violation of the State Sanitary Code, it becomes a citation. This shows how many rental buildings in the district had at least one citation in 2025, and how many citations there were in all, both also per 1,000 rental units, with Boston alongside. City data doesn't say whether an inspection started with a tenant's complaint or a routine visit, so citations partly depend on who calls, too. The rental buildings table above counts citations from 2023 and 2024 instead, so the two won't match.

### citations-caption
Source: her words of 2026-11-27 (T13q), replacing the coordinator's caption. Fill-in: the district ("The district number changes by page"); the same in both views of the count switch and in ward views.
Kind: owner

> {district} and Boston, calendar year 2025. Rates use the main count of rental units, the same one the complaints section starts on.

## Ordinance points

After housing age. The owner's brief (page structure, item 9, and its sections on the ordinance)
with her answers of 2026-11-26, passed word for word by the coordinator: no slider, a shorter
district sentence, her paragraph in place of the slider text, two phrases changed, one line
added under the table, and her label first. The figures come from one pinned file (see
README-districts.md). The section's
heading, its intro, the table's cells, the line under it and her last paragraph hold words that
are allowed there and nowhere else on the pages (`points_fragments` in build_districts.py).

### points-heading
Source: the brief, page structure, item 9 (the section's heading).
Kind: approved

> Docket #1958

### points-label
Source: the owner's standing label, shown first in the section by her words of 2026-11-26.
Kind: owner

> This analysis is an estimate built from partial public data. It is not the list and must never be presented as one.

### points-intro-title
Source: the brief, the ordinance section's intro, sentence 1 (the bold lead-in, as in the other parts).
Kind: approved

> How Docket #1958 would work, using public data.

### points-intro-rest
Source: the brief, the ordinance section's intro, sentences 2 to 7, with sentence 6 changed in the owner's words of 2026-11-26. Sentences 5 and 6 replaced by the owner's words of 2026-12-06, word for word (her follow-up, docs/coordination/2026-12-05-council-scope-answers.md in the main checkout); every other sentence unchanged. Three further edits in the owner's words of 2026-12-06 (her second follow-up, same file): sentence 4 reworded to "The ordinance leaves one thing open: ...", sentence 6 tightened to "the points we can check", and the last sentence ("Two of the six kinds of points ...") deleted. The build no longer checks the data for a statement here.
Kind: owner

> The proposed ordinance gives owners points for certain problems, and owners who pass a threshold go on a public list. We scored every Boston owner we could, using only public data. The ordinance leaves one thing open: whether fines add up per owner or per building. Public data can't show exactly who the list would catch, because ISD works from fuller records. What it can show is what the points we can check would be made of.

### points-table-caption
Source: Own, written for this page (2026-11-26): names the points table. The table's cells are the brief's "Points table", listed under Labels.
Kind: own

> The kinds of points in the proposed ordinance, how many points each gives, and whether public data can check it.

### points-thresholds
Source: the brief, "Points table", the line under it.
Kind: approved

> Owners make the list at 6 points if they own 1 to 50 units, 10 points for 51 to 500, and 14 points for 501 or more.

### points-no-cases
Source: the owner's words of 2026-11-28 (T13v): she chose the coordinator's wording, "in this section" in place of "on this page" (her line of 2026-11-26, the coordinator's line she accepted then), so it cannot be read to cover the complaint, building and citation counts higher up; under the points table. Reworded, word for word, in the owner's words of 2026-12-06 (her third follow-up, docs/coordination/2026-12-05-council-scope-answers.md in the main checkout): it now names the points it leaves out, those for unfixed violations.
Kind: owner

> The counts in this section do not include points for unfixed violations, which public data shows only through housing court cases.

### points-district
Source: the owner's words of 2026-11-26 (the brief's district sentence, shortened). Fill-ins: the district and its count of owners with at least one point.
Kind: owner

> In {district}, {count} owners have at least one point.

### points-district-caption
Source: the coordinator's caption (2026-11-26), a fact of the run; directly under the district sentence.
Kind: coordinator

> An owner with buildings that earn points in more than one district is counted in each of them.

### points-district-fines
Source: the owner's words of 2026-11-28 (T13w), with "rental" added in her words of the same day (T13x), kept because the caption stays at two printed lines. Shown straight after points-district-caption, in the same caption line under the district sentence (one paragraph, the two sentences separated by a space).
Kind: owner

> Fines are added up across all of an owner's rental buildings in Boston.

### points-sources-caption
Source: Own, a builder caption (2026-11-26): says Boston as a whole, owners with points from each source, and that fines are added up per owner.
Kind: own

> Boston as a whole: how many owners have points from each source. Fines are added up per owner.

### same-both-points
Source: the owner's words of 2026-11-28 (T13x): "This part is the same for both counts." under the wider count, placed and styled like the other four (main-only-complaints, main-only-buildings, main-only-age in housing age and in inspector citations); straight after the ordinance section's heading.
Kind: owner

> This part is the same for both counts.

### points-unseen
Source: the owner's words of 2026-11-26, in place of the brief's slider text. Fill-in: the small-count mark for the owners within two points of the threshold across Boston. Its first sentence, "What we can't see.", is shown bold as a lead-in, like the other parts' lead-ins: her words of 2026-11-28 (T13y). The words were unchanged until the owner's words of 2026-12-06 (her third follow-up, same file), which add, word for word, a second sentence on the points for unfixed violations; the rest is unchanged.
Kind: owner

> What we can't see. Two kinds of points can't be checked with public data: emergency violations that reach court, and unregistered rental units. Points for unfixed violations are left out too: public data shows them only partly, through housing court cases. Across Boston, {count} owners are within two points of the threshold, so a single unseen violation could put them on the list.

## How to use this page

### how-1
Source: the brief, "How to use this page", item 1.
Kind: approved

> Choose your district from the menu at the top. You can also pick a ward inside it.

### how-2
Source: the coordinator's wording, approved by the owner on 2026-11-27, in place of the brief's "How to use this page", item 2.
Kind: owner

> The headline gives the main result. Scroll down for complaints, rental buildings, housing age, inspector citations, and Docket #1958.

### how-3
Source: the coordinator's wording, approved by the owner on 2026-11-27, in place of the brief's "How to use this page", item 3.
Kind: owner

> The switch under the headline changes between the main count and the wider count. The headline and the complaints figures update. The other numbers stay the same.

### how-4
Source: the brief, "How to use this page", item 5; shown as step 4 since the owner cut the brief's item 4 on 2026-11-27.
Kind: approved

> To print or save a PDF, click Print or press Ctrl+P. You'll get a clean summary of whatever you're looking at, with the district, the count, and the data date on it.

## Methods and sources

### method-result
Source: copied, prose-sources.md block result-1 (RS, section "The result", paragraph 1).
Kind: copied

> In the baseline (calendar 2025, living-conditions complaints per 1,000 rental units), all nine districts are "within" Boston's limits, the range a district's rate can reach from chance and the normal spread between districts, at both the 99.8% (strict) and 95% (looser) levels. Boston's rate is 26.16 (3,290 complaints over 125,776 units).

### floor-note
Source: the owner's words of 2026-11-28 (T13t). One block shown in two places on each district page: on screen once, in Methods and sources straight after the paragraph on Boston's limits (not printed); in print once, as the last line of page 3 (print only; her words of 2026-11-28, "end of page 3, print only").
Kind: owner

> A lower limit below zero is shown as 0, since a rate can't go below zero. No district's result changes.

### method-lots
Source: copied, prose-sources.md block caution-1 (RS, section "Cautions", bullet 1).
Kind: copied

> Adding lots without a usable unit count subtracts no commercial units (0 of 3,333 lots), so a mixed-use building's commercial addresses may be counted as homes.

### method-wards
Source: copied, prose-sources.md block wards-assign (MA, section "Where", bullet "Wards (G2)").
Kind: copied

> A lot takes the ward its main address records agree on; else the most common ward on all its records; if tied, the ward whose boundary contains it; else the nearest tied record, or for a lot with no coordinates, the tied record with the lowest address id. Ward rates are for the whole ward.

### method-split
Source: copied, prose-sources.md block wards-split-1 (MA, section "Where", bullet "Split wards", sentence 1).
Kind: copied

> A split ward has lots in more than one district.

### limit-1
Source: copied, prose-sources.md block limit-1 (MA, section "Limitations", bullet 1, sentences 1 and 2).
Kind: copied

> Complaint rates reflect who feels able to call, not only housing conditions. Tenants who fear retaliation or displacement, lack time, do not speak English or distrust the city may call less.

### limit-2
Source: copied, prose-sources.md block limit-2 (MA, section "Limitations", bullet 1, last sentence).
Kind: copied

> A low complaint rate is not evidence of good conditions.

### limit-3
Source: copied, prose-sources.md block limit-3 (MA, section "Limitations", the bullet on unit counts).
Kind: copied

> Unit counts are estimates, some imputed.

### limit-4
Source: copied, prose-sources.md block limit-4 (MA, section "Limitations", the bullet on matching errors, sentence 2).
Kind: copied

> Complaints not tied to a lot are left out; some may be tied to the wrong one.

### source-1
Source: copied, prose-sources.md block source-1 (the owner's wording, 2026-11-20).
Kind: copied

> Boston 311 service requests, legacy system and new 311 system (Analyze Boston)

### source-2
Source: copied, prose-sources.md block source-2 (the owner's wording, 2026-11-20).
Kind: copied

> Boston property assessment, fiscal year 2026 (Analyze Boston)

### source-3
Source: copied, prose-sources.md block source-3 (the owner's wording, 2026-11-20).
Kind: copied

> Boston address list, SAM (Analyze Boston)

### source-4
Source: copied, prose-sources.md block source-4 (the owner's wording, 2026-11-20).
Kind: copied

> RentSmart housing violation citations (Analyze Boston)

### source-5
Source: copied, prose-sources.md block source-5 (the owner's wording, 2026-11-20).
Kind: copied

> Short-Term Rental Eligibility, income-restricted flags (Analyze Boston)

### source-6
Source: copied, prose-sources.md block source-6 (the owner's wording, 2026-11-20).
Kind: copied

> City Council district boundaries (Analyze Boston)

### source-7
Source: copied, prose-sources.md block source-7 (the owner's wording, 2026-11-20).
Kind: copied

> Ward boundaries (Analyze Boston)

### source-9
Source: the owner's words of 2026-11-28 (T13u): her approval ("Yes, drop it") of the coordinator's shortened wording of prose-sources.md block source-9 (the owner's wording, 2026-11-20), without "and inspection", since no ISD inspection figure is shown on these pages. District pages only: the older preview keeps her line of 2026-11-20. Block source-8 (the third geography's boundary layer) is left out: these pages show no figure from it.
Kind: owner

> Rental unit figures, and the list of emergencies, stated by ISD at the City Council hearing on November 16, 2026

### source-10
Source: the owner's words of 2026-11-29 (T13ac: "Yes, add both, with this wording"). District pages only: the ninth line of the on-screen Data sources list (not printed on page 1), and the first item of the print-only line "Sources for this part" on page 3 (her words of 2026-11-29: "Print on page 3"). No date (her words: "the 2026-11-17 snapshot line covers them").
Kind: owner

> Public Works Violations (Analyze Boston)

### source-11
Source: the owner's words of 2026-11-29 (T13ac). District pages only: the tenth line of the on-screen Data sources list (not printed on page 1), and the second item of the print-only line "Sources for this part" on page 3. No date and no full stop inside the line (her words of 2026-11-29); without a final full stop, the coordinator's reading, as none of the other lines in the list has one.
Kind: owner

> Problem Properties list: the city task force's public list, and the problem-property flag in the Short-Term Rental Eligibility data (Analyze Boston)

### points-sources-lead
Source: the owner's words of 2026-11-29 (T13ac: "as one run-in line in the same style as page 1", with her lead-in "Sources for this part:"). The lead-in of the print-only line at the end of the ordinance section, straight before her limits note; its colon is added by the style, as page 1's "Data sources:".
Kind: owner

> Sources for this part

### points-close-lead
Source: the owner's words of 2026-11-29 (T13ad: "a bold run-in lead-in, “About the complaints tables on page 1:”, styled like the other lead-ins"). Print only, at the end of page 3 after the "Sources for this part" line, with extra space above; it opens the paragraph of block points-within.
Kind: owner

> About the complaints tables on page 1:

### points-within
Source: the owner's words of 2026-11-29 (T13ad: "the “within” line as you drafted it"): the coordinator's draft, approved by her, lifted from block method-result with its quote and apostrophe characters. Print only, run in after the bold lead-in of block points-close-lead; her limits note follows as its own line, the last of page 3.
Kind: owner

> "Within" means within Boston's limits: the range a district's rate can reach from chance and the normal spread between districts.

## How we counted (T15, a draft page)

The page `how-we-counted.html`, linked from the counting words of each district page's headline.
It opens with block why-counted (approved, unchanged). Every block below is a draft written by the
builder on 2026-12-04 for the owner to rewrite: plain words for a council staffer, no em or en
dashes (the build refuses a draft that holds one). Each says what the code and data do, and the
`Source:` line names where. Item names on the page are the one-change table's approved row names.

### hwc-intro
Source: T15 draft. Says what the page is for.
Kind: draft

> Each district page opens with a headline, and its middle sentence sums up all of these ways of counting at once. This page explains what that sentence means and lists every way of counting behind it.

### hwc-same-row
Source: T15 draft. build_districts.headline_sentence() and export_districts.headline_counts(): a row is above when the district's rate is greater than Boston's rate in the same row, below when it is less; no limits are used.
Kind: draft

> For each way of counting, we compare the district's rate with Boston's rate counted the same way, as in the one-change table on each district page. If the district's rate is above Boston's, that way counts as higher. If it is below, that way counts as lower. Only the two rates are compared.

### hwc-every
Source: T15 draft. sentence_for(): "every way" when all counted rows are on one side (above == counted, or below == counted).
Kind: draft

> "Every way we counted" means the district came out on the same side of Boston in every way of counting we used for it.

### hwc-almost
Source: T15 draft. sentence_for(): "almost every way" when above * 5 >= counted * 4 (or the same for below) but not all; the brief's "80% or more ..., but not all".
Kind: draft

> "Almost every way we counted" means it came out on the same side in at least 4 of every 5 ways (80% or more), but not in all of them.

### hwc-mixed
Source: T15 draft. sentence_for(): every other case.
Kind: draft

> "Depending on how we counted" means neither side reached 4 of every 5 ways, so the district came out higher than Boston in some ways and lower in others.

### hwc-ties
Source: T15 draft. headline_sentence(): a row where the rates are equal is counted but is neither above nor below. The build refuses if any district's rate equals Boston's in any counted row (none does in data/districts.json).
Kind: draft

> A way in which the district's rate exactly equaled Boston's would count toward neither side. That did not happen in any district.

### hwc-hidden
Source: T15 draft. headline_sentence(): a row hidden for a district (fewer than 20 complaints, MIN_COMPLAINTS) is left out of both the count and the total for that district; one-change-hidden says what the row shows.
Kind: draft

> A way of counting in which the district had fewer than 20 complaints is left out of that district's sentence. Its row on the district page shows only the complaints and rental units, as with any row under 20. So the number of ways used can differ a little from one district to another.

### hwc-checked
Source: T15 draft. DEFINITIONS in build_districts.py and export_districts.headline_counts(): run_rows (published), without_part_year, with_baseline, one_choice_only; the build refuses when they give different sentences.
Kind: draft

> We also checked each sentence three other ways: leaving out 2026 so far, adding the baseline, and leaving out the three ways that change two things at once. Every district gets the same sentence each time, and the pages are not built if one ever differs.

### hwc-list-intro
Source: T15 draft. The baseline is P1.C1.D1.O1.G1.Y2025.Q0 (specs.py at engine 447a560); the published sentence counts every other row that was run (run_rows). Fill-in: the number of rows besides the baseline.
Kind: draft

> The baseline is the main count: living-conditions complaints made in 2025, for every 1,000 rental units, in buildings where city records give a clear unit count. Each of the {ways} ways below changes one thing about the baseline, or two where it says so. The baseline itself is not counted in the headline's middle sentence.

### hwc-p2
Source: T15 draft. P2, specs.py and variant_rules.P2_LEGACY_TYPES / P2_NEW_SERVICES (engine 447a560).
Kind: draft

> Counts only emergency complaints: heat, utilities such as water and electricity, sewage backups, and mold.

### hwc-p3
Source: T15 draft. P3, variant_rules.P3_DROP_BUCKET: the living_conditions group (unsatisfactory, squalid, and rental unit delivery conditions).
Kind: draft

> Leaves out the general living conditions group: complaints about unsatisfactory or squalid conditions, or a unit's condition at move-in.

### hwc-p4
Source: T15 draft. P4, specs.py: State Sanitary Code citations (RentSmart Housing Violations).
Kind: draft

> Counts inspector citations for State Sanitary Code violations instead of complaints.

### hwc-p5
Source: T15 draft. P5, engine._followed_by_citation(): a citation at the same lot dated the same day to 60 days later.
Kind: draft

> Counts a complaint only if an inspector cited the same property on the same day or within 60 days after.

### hwc-c2
Source: T15 draft. C2, engine.seven_day_keep(): per lot and issue type, a later complaint counts only 7 or more days after the last one counted.
Kind: draft

> Counts repeat complaints about the same issue at the same building only once in any 7 days.

### hwc-c3
Source: T15 draft. C3 with D2 (decision A1), so choices_changed is 2.
Kind: draft

> Counts buildings instead of complaints: the share of rental buildings with at least one complaint. This changes two things, since a share of buildings is worked out over buildings, not units.

### hwc-d2
Source: T15 draft. D2, specs.py: rental buildings (count), per 100.
Kind: draft

> Divides by the number of rental buildings instead of the number of rental units.

### hwc-d4
Source: T15 draft. D4, denominators.py; it is the wider count (export_districts.WIDER_G1); block context-1's "adds most of them back, using estimated unit counts".
Kind: draft

> Adds back most of the buildings whose unit count city records don't give clearly, using estimated unit counts. This is the wider count on each district page.

### hwc-o2
Source: T15 draft. O2, specs.py: private owners only (public false).
Kind: draft

> Leaves out publicly owned buildings.

### hwc-o3
Source: T15 draft. O3, specs.py: private owners excluding subsidized and nonprofit owners.
Kind: draft

> Leaves out publicly owned buildings and buildings with subsidized or nonprofit owners.

### hwc-o2-d4
Source: T15 draft. O2 with D4, choices_changed 2.
Kind: draft

> Private owners only, with the buildings without a clear unit count added back as in the wider count. This changes two things.

### hwc-o3-d4
Source: T15 draft. O3 with D4, choices_changed 2.
Kind: draft

> Private owners that are not subsidized or nonprofit, with the buildings without a clear unit count added back as in the wider count. This changes two things.

### hwc-o4a
Source: T15 draft. O4a, specs.py: all owners, buildings of 1 to 3 units.
Kind: draft

> Looks only at buildings with 1 to 3 units.

### hwc-o4b
Source: T15 draft. O4b, specs.py: all owners, buildings of 4 to 6 units.
Kind: draft

> Looks only at buildings with 4 to 6 units.

### hwc-o4c
Source: T15 draft. O4c, specs.py: all owners, buildings of 7 to 49 units.
Kind: draft

> Looks only at buildings with 7 to 49 units.

### hwc-o4d
Source: T15 draft. O4d, specs.py: all owners, buildings of 50 or more units.
Kind: draft

> Looks only at buildings with 50 or more units.

### hwc-y2023
Source: T15 draft. Y2023, specs.py: calendar 2023.
Kind: draft

> Uses complaints made in 2023 instead of 2025.

### hwc-y2024
Source: T15 draft. Y2024, specs.py: calendar 2024.
Kind: draft

> Uses complaints made in 2024 instead of 2025.

### hwc-y2026p
Source: T15 draft. Y2026p, specs.py: 2026 to date, partial; part_year in data/districts.json.
Kind: draft

> Uses complaints made so far in 2026, which covers only part of the year.

### hwc-q1
Source: T15 draft. Q1, specs.py and variant_rules.py: the v1 matching rules (a) address ranges, (b) street-name tokens such as Saint and St, (c) the nearest point on any street.
Kind: draft

> Matches complaint addresses to buildings with our earlier rules. They handled address ranges and street names such as Saint and St less well, and could match a complaint to the nearest address on a different street.

### hwc-q2
Source: T15 draft. Q2, specs.py: excluding pre-2023 records still marked open.
Kind: draft

> Leaves out records from before 2023 that are still marked open.

### hwc-q3
Source: T15 draft. The coordinator's wording of 2026-12-04 (round 2 fix, after the verifier's RV3), checked against variant_rules.q3_rules() and closure_code() at engine 447a560. Rule A: closing code Invalid or Case Invalid ("closed as invalid ... by its closing code"). Rule C: no code (the "Case Closed" prefix with no recognised code) and a note matching "invalid", "no violation(s)" (also "no housing", "no code" or "no sanitary code" violation(s)), "no cause" or "unfounded" ("where there is no code, by the closing note", and "closed without a code, when ..."). Rule B: code Noted, Resolved, Case Noted or Case Resolved and a note matching "no violation(s)" (same variants), "no cause" or "unfounded". Matching ignores case. A request closed with another code (Referred, Closed and so on) is kept. A closure without the "Case Closed" prefix is never dropped; the validation gate report (2026-11-17, line 328) finds none in the data.
Kind: draft

> Leaves out complaints the city closed as invalid, either by its closing code or, where there is no code, by the closing note. Also leaves out complaints closed as noted or resolved, or closed without a code, when the closing note says there was no violation, no cause, or that the complaint was unfounded.

### hwc-not-run
Source: T15 draft. D3, specs.NOT_RUN ("not run: source unavailable") and EXCLUSIONS_4_3 item 3 ("the registry is not public"); block context-2's "ISD hasn't published those counts by district".
Kind: draft

> One more way was planned but not run: dividing by the rental units registered with the city. The city has not published those counts by district, so this way could not be counted.

### hwc-link
Source: T15 draft. Round 2 (2026-12-04): her answer "Yes, link the new page from the picker and the how-to page". The link's text, on the picker page under the district buttons and in the how-to file under the four steps; screen only. Since T17 (her brief of 2026-12-06) those two pages reach it through the navigation bar; the three views still show this line under their label line.
Kind: draft

> How we counted

## Picker page: more views (T17: three in the owner's words, four drafts)

### front-trash
Source: the owner's words of 2026-12-06, word for word (her answer after the two-failure stop, at the end of docs/coordination/2026-12-06-navigation-brief.md in the main checkout), in place of the T17 draft. Screen only, on the picker page under the nine district buttons.
Kind: owner

> Shows unpaid trash and snow tickets in each district and ward, and how much of the fine-point count under #1958 they make up.

### front-list
Source: the owner's words of 2026-12-06, word for word (her answer after the two-failure stop, at the end of docs/coordination/2026-12-06-navigation-brief.md in the main checkout), in place of the T17 draft. Screen only, on the picker page under the nine district buttons.
Kind: owner

> Choose which trash and snow tickets count, and whether fines add up per owner or per building, and see how many owners across Boston would get fine points.

### front-ward-map
Source: T17 draft, for the owner to edit (her brief of 2026-12-06, item 2: one plain sentence on what the view shows and who it is useful for). Screen only, on the picker page under the nine district buttons.
Kind: draft

> Shows complaint and inspector citation rates and trash and snow tickets for each of Boston's 22 wards, with the district lines drawn over them, for staff who want to see which parts of a district the numbers come from.

### front-types
Source: T17 draft, for the owner to edit (her brief of 2026-12-06, item 2: one plain sentence on what the view shows and who it is useful for). Screen only, on the picker page under the nine district buttons.
Kind: draft

> Shows the kinds of living-conditions complaints made in 2025, such as heat, pests and mold, in each district and in Boston, for staff who want to know what people are calling the city about.

### front-heat
Source: the owner's words of 2026-12-06, word for word (her answer after the two-failure stop, at the end of docs/coordination/2026-12-06-navigation-brief.md in the main checkout), in place of the T17 draft. Screen only, on the picker page under the nine district buttons.
Kind: owner

> Shows heat complaints month by month in each district and in Boston, so you can see when no-heat problems peak.

### front-hwc
Source: T17 draft, for the owner to edit (her brief of 2026-12-06, item 2: one plain sentence on what the view shows and who it is useful for). Screen only, on the picker page under the nine district buttons.
Kind: draft

> Explains the middle sentence of each district page's headline and lists every way we counted behind it, for staff who are asked how firm a district's result is.

### front-one-pagers
Source: T17 draft, for the owner to edit (her brief of 2026-12-06, item 2: the one-pager downloads). Screen only, on the picker page above the row of nine one-pager links.
Kind: draft

> Each district on one printed page, as a PDF to attach to an email or hand out at a meeting.

## Labels

Every visible string on the pages that is not a number, a date, a commit hash, or the text of a
block above (the page title in the browser tab included) is one of the labels below. The build
fails when a page shows a string that is neither a block's text nor on this list. `{n}` stands
for a number filled in when the page is built. Format: a `- ` line, the label in backticks, ` — `
and its source. Sources: **older page** (the existing council preview, `build.py`, named part),
**run** (the run's own label or class), **brief** (the owner's approved copy), or **T13f**
(label written for this page, T13f).

Header, pickers and page titles:

- `RateMyPlace` — older page, the header wordmark
- `Skip to content` — older page, the skip link
- `Council district` — T13f (picker label and eyebrow)
- `Council districts` — T13f (the picker page's heading)
- `Council districts | RateMyPlace` — T13f (the picker page's title)
- `Housing complaints` — T13f (the picker page's eyebrow)
- `District {n}` — older page, Table 1 row label
- `District {n}: housing complaints | RateMyPlace` — T13f (a district page's title)
- `How to use this page | RateMyPlace` — T13f (the how-to file's title)
- `Wards in District {n}` — T13f (ward picker label and heading)
- `Ward {n} (whole ward)` — older page, Table 3 ("Ward %d (whole ward)")
- `Ward {n} (piece)` — older page, Table 3 ("Ward %d (piece)")
- `· Ward {n} (whole ward), District {n}` — T13f (print only: the picked ward on the printout)
- `· Ward {n} (piece), District {n}` — T13f (print only: the picked ward on the printout)
- `#ward-{n}` — T13f (print only: the picked ward's anchor after the page link)
- `#ward-{n}-piece` — T13f (print only: the picked ward's anchor after the page link)
- `ratemyplace.org/districts/{n}` — T13f (the page link; the brief's "ratemyplace.org/districts/7")
- `ratemyplace.org/districts` — T13f (the how-to file's page link)
- `Page link:` — T13f
- `Print` — T13f (the button the brief's "How to use this page" item 5 names)

Headings:

- `Complaints` — T13f (the brief's page structure, item 4; also a column header, older page Table 1)
- `One change at a time` — T13f (the brief's "one-change-at-a-time table")
- `Rental buildings` — T13f (the brief's page structure, item 5)
- `How to use this page` — brief, the first line of the approved "How to use this page" text
- `Methods and sources` — T13f (the brief's page structure, item 11)
- `Limits` — T13f
- `Data sources` — older page, the footer's label ("Data sources")

Column headers and table labels:

- `Area` — T13f. Approved as is by her words of 2026-11-27 (T13q), as a heading of the before-1920 and citations tables.
- `Rental units` — older page, Table 1 header. Approved as is by her words of 2026-11-27 (T13q), as a heading of the citations table.
- `Rate per 1,000 rental units` — older page, Table 1 header
- `Boston’s limits, 95%` — T13f (the coordinator's "Boston's limits for the district")
- `Boston’s limits, 99.8%` — T13f
- `Class, 95%` — T13f (older page, Table 1's "Class" under "At 95%")
- `Class, 99.8%` — T13f (older page, Table 1's "Class" under "At 99.8%")
- `Boston` — older page, Table 1 row label. Approved as is by her words of 2026-11-27 (T13q), as a row label of the before-1920 and citations tables.
- `Way of counting` — T13f
- `Rate` — T13f
- `Boston’s rate` — T13f (older page, chart legend "Boston’s rate")
- `Ward` — older page, Table 2 header
- `Buildings` — T13f
- `Size` — T13f
- `Citation dates, 2023 and 2024` — T13f (the coordinator's reading: citation dates in 2023 and 2024)
- `Type of owner` — T13f
- `Total` — T13f
- `calendar 2025` — older page, the dates line ("calendar 2025")
- `Data snapshot` — older page, the dates line and footer
- `Analysis run` — older page, the dates line and footer
- `Analysis engine commit` — older page, the footer

One-change row names (run's order):

- `Baseline` — older page, Table 4 (export_counts.VARIANTS, BASE)
- `Emergencies only` — older page, Table 4 (P2)
- `Without general living conditions` — older page, Table 4 (P3)
- `Inspector citations only` — older page, Table 4 (P4)
- `Complaint followed by a citation within 60 days` — older page, Table 4 (P5)
- `One per issue per building per 7 days` — older page, Table 4 (C2)
- `Share of buildings with a complaint (%)` — older page, Table 4 (C3)
- `Per 100 rental buildings` — older page, Table 4 (D2)
- `Adding lots without a usable unit count` — older page, Table 4 (D4)
- `Private owners only` — older page, Table 4 (O2)
- `Private, not subsidized or nonprofit` — older page, Table 4 (O3)
- `Private owners, lots added` — older page, Table 4 (O2-D4)
- `Private, not subsidized or nonprofit, lots added` — T13f (O3-D4; written out in full, accepted by the coordinator 2026-11-22)
- `1 to 3 units` — older page, Table 4 (O4a); also a size band
- `4 to 6 units` — older page, Table 4 (O4b); also a size band
- `7 to 49 units` — older page, Table 4 (O4c); also a size band
- `50 or more units` — older page, Table 4 (O4d); also a size band
- `2023` — older page, Table 4 (Y2023)
- `2024` — older page, Table 4 (Y2024)
- `Older address matching` — older page, Table 4 (Q1)
- `Without old records still open` — older page, Table 4 (Q2)
- `Without invalid or no-violation closures` — older page, Table 4 (Q3)
- `2026 so far (part year)` — T13f (the run's Y2026p row; accepted by the coordinator 2026-11-22)

Building bands:

- `None` — T13f (no citation date)
- `2 or 3` — T13f
- `4 or more` — T13f
- `Company` — T13f (the buildings file's band "company")
- `Individual` — T13f (band "individual")
- `Public` — T13f (band "public")
- `Subsidized or nonprofit` — T13f (band "subsidized or nonprofit")
- `Trust` — T13f (band "trust")

Cell words:

- `within` — run (class)
- `above` — run (class)
- `below` — run (class)
- `fewer than 20 complaints` — older page, the district table's under-minimum words
- `fewer than 5` — T13f (the brief's small-count rule: "show 1 to 4 as 'fewer than 5'")
- `not shown` — T13f (a further cell withheld so a small count cannot be worked out)
- `{n} buildings` — T13f (the count in the two rows that count buildings, not rental units)

Housing age:

- `Housing age` — T13f (the brief's page structure, item 6)
- `Housing age chart, District {n} and Boston, rental buildings` — T13f (the chart's title)
- `Housing age chart, District {n} and Boston, rental units` — T13f (the chart's title)
- `Period` — T13f
- `Share` — T13f. Approved as is by her words of 2026-11-27 (T13q), as a heading of the before-1920 table.
- `Total with a recorded year` — T13f
- `Counts only buildings with a recorded build year` — the owner's words of 2026-11-22 (a caption to the housing-age table, no full stop)
- `Continued on pages 2 and 3, including inspector citations and Docket #1958.` — the owner's words of 2026-11-27 (print only, once, at the foot of page 1 with the page link)
- `before 1900` — T13f (the coordinator's group names, 2026-11-22; the file's band "built <1900")
- `1900 to 1919` — T13f (the coordinator's group names)
- `1920 to 1939` — T13f (the coordinator's group names)
- `1940 to 1959` — T13f (the coordinator's group names)
- `1960 to 1979` — T13f (the coordinator's group names)
- `1980 to 1999` — T13f (the coordinator's group names)
- `2000 or later` — T13f (the coordinator's group names; the file's band "built 2000+")
- `Share of rental buildings built before 1920` — her answer of 2026-11-27 (the nine-district comparison's title)
- `Built before 1920` — her words of 2026-11-27 (T13q: approved as is; T13l column header, the two groups before 1920 added together)
- `With a recorded build year` — her words of 2026-11-27 (T13q: approved as is; T13l column header, as the existing caption "Counts only buildings with a recorded build year")

Inspector citations:

- `Inspector citations` — brief (page structure, item 7: the part's heading)
- `Buildings with a citation` — her words of 2026-11-27 (T13o, column header: the main figure; approved as is, T13q)
- `Per 1,000 rental units` — her words of 2026-11-27 (T13o, column header, twice: each tied to the count before it by header associations; approved as is, T13q)
- `Citations` — her words of 2026-11-27 (T13o, column header; approved as is, T13q)

Ordinance points:

- `Kind of point` — brief ("Points table", column header)
- `Points` — brief ("Points table", column header)
- `Can we check it?` — brief ("Points table", column header)
- `Property is on the city's Problem Properties list` — brief ("Points table")
- `4 per property` — brief ("Points table")
- `Yes` — brief ("Points table")
- `Owner doesn't fix a violation an inspector cited, and the city takes enforcement action` — brief ("Points table")
- `2 per violation` — brief ("Points table")
- `Partly, through the city's housing court cases, which undercount` — brief ("Points table")
- `Emergency violation that reaches court` — brief ("Points table")
- `3 per violation` — brief ("Points table")
- `No, court records don't say which are emergencies` — brief ("Points table")
- `Unregistered rental unit` — brief ("Points table")
- `1 per unit` — brief ("Points table")
- `No, there's no public registry` — brief ("Points table")
- `Unpaid fines over $1,000, up to $10,000` — the owner's words of 2026-11-26 (the brief's "Points table" row, changed)
- `Mostly, from open city tickets` — brief ("Points table")
- `Unpaid fines over $10,000` — brief ("Points table")
- `Where the points come from` — brief ("Your district": the "where the points come from" chart, here a table)
- `Source` — T13f (the sources table's first column)
- `All tickets` — the owner's words of 2026-11-26 (the switch's first position)
- `Without trash and snow tickets` — the owner's words of 2026-11-26 (the switch's second position)
- `Problem Properties list` — the owner's words of 2026-11-26 (a row of the sources table)
- `Unpaid fines over $1,000` — the owner's words of 2026-11-26 (a row of the sources table)
- `{n} owners` — the owner's words of 2026-11-26 (a cell of the sources table)
- `fewer than 5 owners` — the owner's words of 2026-11-26 (a cell of the sources table; the small-count rule)

How we counted (T15, drafts for the owner to rewrite; the item names are the one-change row names above):

- `How we counted` — T15 draft (the page's heading)
- `How we counted | RateMyPlace` — T15 draft (the page's title)
- `ratemyplace.org/districts/how-we-counted` — T15 draft (the page link)
- `What the headline means` — T15 draft (heading)
- `The ways we counted` — T15 draft (heading)
- `Which complaints count` — T15 draft (group heading; the why-counted paragraph's "which complaints count")
- `How complaints are counted` — T15 draft (group heading)
- `What we divide by` — T15 draft (group heading; the why-counted paragraph's "what you divide by")
- `Which owners and building sizes` — T15 draft (group heading)
- `Which year` — T15 draft (group heading; the why-counted paragraph's "which year you look at")
- `How addresses and records are matched` — T15 draft (group heading)
- `Download one-pager` — coordinator draft for the owner to edit, 2026-12-04; district pages, screen-only links line (T16)
- `What the list would count` — T17, her brief of 2026-12-06 (navigation bar item, her words)
- `Ward map` — T17, her brief of 2026-12-06 (navigation bar item, her words)
- `Trash and snow` — T17, her brief of 2026-12-06 (navigation bar item, her words)
- `Complaint types` — T17, her brief of 2026-12-06 (navigation bar item, her words)
- `Heat by month` — T17, her brief of 2026-12-06 (navigation bar item, her words)
- `Menu` — T17 draft (the navigation bar's menu on phones)
- `Back to District {n}` — T17 draft (views and How we counted: the link back to a district page, her item 3)
- `More views` — T17 draft (picker page heading, her item 2)
- `One-page summaries` — T17 draft (picker page heading, her item 2)
