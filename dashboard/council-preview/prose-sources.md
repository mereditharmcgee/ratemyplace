# Prose sources for the council preview

Every sentence on the built page that is not a table cell, a heading or a label is listed
below with its source. `build.py` takes the page's prose from the quoted blocks in this file
and from nowhere else, so a sentence that is not listed here cannot reach the page. The
tests check that every block is used and that no block is used twice.

Sources:

- **RS**: the results summary, `git show robustness-results:docs/analysis/robustness/2026-11-18-results-summary.md`
  (branch tip d456ad1).
- **MA**: the methods appendix, `git show robustness-methods:docs/analysis/robustness/2026-11-18-methods-appendix.md`
  (branch tip a588184).
- **Own**: written for this page. These blocks state no finding: they name what is shown, mark
  the preview, define the limits by quoting RS, carry a sentence whose wording the coordinator
  gave word for word (marked "coordinator's wording"), or name a data source as the analysis
  plan names it. Text in `{braces}` is filled from `data/counts.json` when the page is built.

The page's tables are numbered in page order: Table 1 District 7 one change at a time, Table 2
wards, Table 3 wards by council district, Table 4 the nine districts. (Where a `Source:` line
says "Table 1" or "Table 2" of RS, it means the results summary's own tables.)

The opening paragraphs are not in this file: they come from `opening.md` (see README.md).

Copied blocks are word for word. Markdown emphasis in the source (bold) is not carried over;
no word is changed, added or left out inside a copied sentence. Where a source paragraph held
a sentence naming a file, that whole sentence is left out, and the entry says so.

Format: each block is a `###` line with the block id, a `Source:` line, a `Kind:` line, and
the text as `>` lines (joined with single spaces into one paragraph or list item).

## Header and dates

### preview-line
Source: Own (required by the brief, criterion PB9).
Kind: own, label sentence

> Preview. Not yet published.

## The result

### result-1
Source: RS, section "The result", paragraph 1 (both sentences).
Kind: copied, finding

> In the baseline (calendar 2025, living-conditions complaints per 1,000 rental units), all nine districts are
> "within" Boston's limits, the range a district's rate can reach from chance and the normal spread between
> districts, at both the 99.8% (strict) and 95% (looser) levels. Boston's rate is 26.16 (3,290 complaints over 125,776 units).

### result-2
Source: RS, section "The result", paragraph 2 (all four sentences).
Kind: copied, finding

> The 99.8% limits run from -0.73 to -0.53 up to 52.85 to 53.05, spanning 2.04 to 2.06 times Boston's
> rate. A rate cannot be below zero, so a lower limit below zero means no district can be classed "below" at
> 99.8%. At 95% they run from 9.10 to 9.23 up to 43.09 to 43.21. District 4 is the closest to a limit: 41.57
> against an upper 95% limit of 43.15.

## Chart

### chart-caption
Source: Own. Names the chart; the limits are defined in RS's words, quoted from "The result", paragraph 1.
Kind: own, caption

> Chart 1. Living-conditions complaints per 1,000 rental units by council district, calendar 2025. Each
> district's rate is a dot, its 95% limits are the shaded bar and its 99.8% limits are the thin line with end
> marks; the limits are, in the results summary's words, "the range a district's rate can reach from chance
> and the normal spread between districts". The dashed line is Boston's rate, {boston_rate}. District 7 is
> drawn as a diamond and labelled. The same numbers are in Table 4.

### chart-desc
Source: Own. Text alternative for the chart image; names what it shows.
Kind: own, caption

> Rates, 95% limits and 99.8% limits for council districts 1 to 9, with Boston's rate as a dashed line and
> District 7 marked. The numbers are in Table 4.

## The nine districts (Table 4, under "How we tested this")

### table1-caption
Source: Own. Names the table.
Kind: own, caption

> Table 4. The nine districts at baseline (calendar 2025): complaints, rental units, rate per 1,000 rental
> units, the limits each class was judged against at 95% and 99.8%, the bar share and the full-grid share.
> The diamond marks District 7.

### table1-note
Source: RS, the paragraph directly under Table 1 (all three sentences).
Kind: copied, finding

> "Bar": weighted share of one-at-a-time variants keeping the baseline class at 99.8%. It holds if the share is
> 80% or more; not assessable if hidden variants carry more than 20% of the weight. Full grid: the same
> share over every combination of the analysis choices (3,360 per district), counting only the 2,200 to 2,900
> where the district has 20 or more complaints; District 4 is "above" at 99.8% in 16 cells and District 5 in
> 120, all 136 flagged (see flags below).

## What the test asks

### test-asks
Source: RS, section "What the test asks" (the whole paragraph, all five sentences).
Kind: copied, finding

> It does not ask whether districts differ from one another. They do, far more than chance would give: the
> spread statistic, measuring how far districts scatter around Boston's rate, is 318 against a threshold of
> 8, the number of districts minus one. It asks whether any district stands out beyond that spread;
> conservative rules adopted 2026-11-18 widen the limits for it. "Within" does not mean a rate equals
> Boston's: District 7's is 32.74 (336 complaints over 10,262 units).

## District 7 one change at a time

### table2-caption
Source: Own. Names the table.
Kind: own, caption

> Table 1. District 7 against Boston, one change at a time.

### table2-units
Source: RS, the line directly under the heading of Table 2.
Kind: copied, label

> Per 1,000 rental units unless stated.

### table2-note
Source: RS, the paragraph directly under Table 2 (all three sentences; the summary's closing sentence about District 7).
Kind: copied, finding

> District 7 is higher than Boston in 19 of 21 variants but within the limits, at both levels, in every one
> shown. Lower in 1; under the minimum in 1. Bar 100%, full grid 100% of 2,791 cells, no flags.

## At 95% only

### at95-1
Source: RS, section "At 95% only", paragraph 1.
Kind: copied, finding

> Above at 95% only: District 4 under inspector citations only (no flag); District 5 in buildings of 7 to 49
> units (flagged); District 8 under share of buildings with a complaint (flagged).

### at95-2
Source: RS, section "At 95% only", paragraph 2 (all three sentences).
Kind: copied, finding

> The side check is a second check that widens the limits another way. A flag marks a case where the
> main test says "above" (or "below") and the side check, never tighter than the main test, says "within".
> The main test gives the verdict; the flag is shown beside it.

## Wards

### wards-assign
Source: MA, section "Where", bullet "Wards (G2)" (both sentences).
Kind: copied, method

> A lot takes the ward its main address records agree on; else the most common ward on
> all its records; if tied, the ward whose boundary contains it; else the nearest tied record, or for a lot with no coordinates, the tied record with the lowest address id. Ward
> rates are for the whole ward.

### wards-split-1
Source: MA, section "Where", bullet "Split wards", sentence 1. The bullet's second sentence (the
one that begins "As the owner amended the rule") is left out whole: on a public page "the owner"
reads as a building owner. Shown in one paragraph with the next block.
Kind: copied, method

> A split ward has lots in more than one district.

### wards-split-2
Source: MA, section "Where", bullet "Split wards", sentences 3 and 4. The bullet's fifth sentence
(the split-ward table's shares, ending "(planned change 2)") is left out whole: the page does not
show that table and the sentence ends in a reference to a planned-change number.
Kind: copied, method

> Shown inside districts, a split ward appears as pieces, one per district, each with
> its own events and exposure and the same 20-event rule. The run found 16 of 22 wards split, in 37
> pieces.

### wards-caption
Source: Own. Names the table.
Kind: own, caption

> Table 2. Wards, calendar 2025 baseline only: complaints, rental units and rate per 1,000 rental units for
> each whole ward, followed by the pieces of a split ward by council district.

### wards-no-limits
Source: Own. Part of Table 2's caption, wording given by the coordinator's fix round (G5).
Kind: own, caption

> No limits or classes are shown for wards or pieces.

### wards-under-20
Source: Own, coordinator's wording (round 2, criterion PC4). Part of Table 2's caption.
Kind: own, caption

> Where a ward or a piece has fewer than 20 complaints, the count is shown and the rate is not.

### wards-placement
Source: Own, coordinator's wording (round 2, criterion PC5). Part of Table 2's caption, which shows
the district of each ward that is not split. The same sentence is block index-placement.
Kind: own, caption

> The district shown for a ward that is not split is worked out from the totals, not read from a source file: it is the only placement in which every district's complaints and rental units add up exactly.

### wards-index-caption
Source: Own. Names the table.
Kind: own, caption

> Table 3. Which wards and ward pieces sit in each council district (ward numbers only; the counts are in
> Table 2).

### index-placement
Source: Own, coordinator's wording (round 2, criterion PC5). Part of Table 3's caption. The same
sentence as block wards-placement; it is a second block because a block is used once only.
Kind: own, caption

> The district shown for a ward that is not split is worked out from the totals, not read from a source file: it is the only placement in which every district's complaints and rental units add up exactly.

## Cautions and limits

### caution-1
Source: RS, section "Cautions", bullet 1.
Kind: copied, finding

> Adding lots without a usable unit count subtracts no commercial units (0 of 3,333 lots), so a mixed-use
> building's commercial addresses may be counted as homes.

### caution-2
Source: RS, section "Cautions", bullet 2.
Kind: copied, finding

> Rates on fewer than 20 complaints are hidden: 7,078 of 30,249 district rows (23%), 32,683 of 72,442 ward
> rows (45%) and 49,661 of 81,685 neighbourhood rows (61%) across all specifications (sets of analysis
> choices).

### caution-3
Source: RS, section "Cautions", bullet 3.
Kind: copied, finding

> No row at any level is "below" at 99.8%.

### limit-1
Source: MA, section "Limitations", bullet 1, sentences 1 and 2 (allowed list).
Kind: copied, limitation

> Complaint rates reflect who feels able to call, not only housing conditions.
> Tenants who fear retaliation or displacement, lack time, do not speak English or distrust the city
> may call less.

### limit-2
Source: MA, section "Limitations", bullet 1, last sentence (allowed list).
Kind: copied, limitation

> A low complaint rate is not evidence of good conditions.

### limit-3
Source: MA, section "Limitations", the bullet on unit counts (allowed list).
Kind: copied, limitation

> Unit counts are estimates, some imputed.

### limit-4
Source: MA, section "Limitations", the bullet on matching errors, its second sentence (allowed list).
Kind: copied, limitation

> Complaints not tied to a lot are left out; some may be tied to the wrong one.

## Rental units against the hearing figure

### hearing-1
Source: RS, section "Rental units against the hearing figure", sentences 1 to 7. The eighth
and last sentence (it names a file) is left out whole.
Kind: copied, finding

> Our citywide estimate is 125,776 rental units at baseline and 183,233 with the lots that have no usable unit
> count. The hearing gave 140,291 registered units. Ours is 14,515 fewer (10.3% of the registered figure) at
> baseline and 42,942 more (30.6%) with the added lots. 140,291 / 0.74 = about 189,582, where 0.74 is the
> hearing's 74% figure, is arithmetic on two hearing figures, not a figure said there. Possible causes of the differences were listed and not tested.
> Inspector citations at the baseline's rental buildings were 2,618 (2023), 2,521 (2024) and 3,646 (2025).
> The hearing's 13,030 inspections carry no stated period; no ratio is given.

## Footer: data sources, as named in the analysis plan

Each name is copied from a "Source" column of the analysis plan,
`git show robustness-run:docs/analysis/robustness/2026-11-17-analysis-plan.md` (branch tip 32f8705).
The page lists them under the label "Data sources, as named in the analysis plan" and says nothing
else about them.

### source-1
Source: Own label; analysis plan, robustness-run 32f8705, section 3.1, line 351 (P1).
Kind: own, label

> 311 legacy yearly files; new 311 system

### source-2
Source: Own label; analysis plan, robustness-run 32f8705, section 3.1, line 352 (P2).
Kind: own, label

> ISD's list from the hearing

### source-3
Source: Own label; analysis plan, robustness-run 32f8705, section 3.1, line 354 (P4).
Kind: own, label

> RentSmart

### source-4
Source: Own label; analysis plan, robustness-run 32f8705, section 3.3, line 370 (D1); section 3.4, line 402 (O1).
Kind: own, label

> FY2026 assessment

### source-5
Source: Own label; analysis plan, robustness-run 32f8705, section 3.3, line 370 (D1).
Kind: own, label

> SAM

### source-6
Source: Own label; analysis plan, robustness-run 32f8705, section 3.4, line 404 (O3).
Kind: own, label

> Short-Term Rental Eligibility (income-restricted flags)

### source-7
Source: Own label; analysis plan, robustness-run 32f8705, section 3.5, line 432 (G1).
Kind: own, label

> Council districts GeoJSON

### source-8
Source: Own label; analysis plan, robustness-run 32f8705, section 3.5, line 433 (G2).
Kind: own, label

> ward boundaries

### source-9
Source: Own label; analysis plan, robustness-run 32f8705, section 3.5, line 434 (G3).
Kind: own, label

> BPDA neighborhoods GeoJSON
