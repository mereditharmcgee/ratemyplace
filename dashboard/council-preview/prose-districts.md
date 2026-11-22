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

> At the November 16 hearing, ISD said 140,291 rental units are registered, which it described as 74% of all rental units. That would put the total near 190,000. ISD hasn't published those counts by district, so the rates here use our own building-by-building counts: about 126,000 units where city records give a reliable count, or about 183,000 once the rest are added with estimates.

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

## How to use this page

### how-1
Source: the brief, "How to use this page", item 1.
Kind: approved

> Choose your district from the menu at the top. You can also pick a ward inside it.

### how-2
Source: the brief, "How to use this page", item 2.
Kind: approved

> The headline gives the main result. Scroll down for complaints, housing age, inspector citations, language, and the ordinance.

### how-3
Source: the brief, "How to use this page", item 3.
Kind: approved

> The switch under the headline changes between the main count and the wider count. Every number on the page updates.

### how-4
Source: the brief, "How to use this page", item 4.
Kind: approved

> In the ordinance section, the slider shows what would happen if owners had points that public data can't see.

### how-5
Source: the brief, "How to use this page", item 5.
Kind: approved

> To print or save a PDF, click Print or press Ctrl+P. You'll get a clean summary of whatever you're looking at, with the district, the count, and the data date on it.

## Methods and sources

### method-result
Source: copied, prose-sources.md block result-1 (RS, section "The result", paragraph 1).
Kind: copied

> In the baseline (calendar 2025, living-conditions complaints per 1,000 rental units), all nine districts are "within" Boston's limits, the range a district's rate can reach from chance and the normal spread between districts, at both the 99.8% (strict) and 95% (looser) levels. Boston's rate is 26.16 (3,290 complaints over 125,776 units).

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
Source: copied, prose-sources.md block source-9 (the owner's wording, 2026-11-20). Block source-8 (the third geography's boundary layer) is left out: these pages show no figure from it.
Kind: copied

> Rental unit and inspection figures, and the list of emergencies, stated by ISD at the City Council hearing on November 16, 2026

## Header

### preview-line
Source: copied, prose-sources.md block preview-line (own, required by the first brief, PB9; the coordinator's reading, 2026-11-22).
Kind: copied

> Preview. Not yet published.
