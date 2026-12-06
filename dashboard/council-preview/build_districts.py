"""Build the district pages from data/districts.json.

    python -I -B build_districts.py

Reads only data/districts.json, prose-districts.md and the five files in fonts/ (Inter 4.1 and
its licence, Instrument Serif and its licence, each checked against its pinned SHA-256), all inside
this folder, and writes dist/districts/index.html (the picker), dist/districts/<n>/index.html for
districts 1 to 9, dist/districts/how-to-use.html and dist/districts/fonts/ (the three font files and
the two licences, copied unchanged; the pages load them by a same-site relative address).
No network, no clock, no randomness: two builds from the same inputs are identical byte for
byte. Standard library only.

WIDER_COUNT_ENABLED switches the wider count on or off for the whole build. Off, the switch,
the wider-count numbers, the wider-count label line, the "main count only" lines and the two
context lines are not in the pages at all.
"""

import base64
import hashlib
import html
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join("data", "districts.json")
PROSE = "prose-districts.md"
OUT_DIR = os.path.join("dist", "districts")
# Inter 4.1 (the owner's words of 2026-11-28, T13z: "carry Inter", served alongside the pages, with its
# licence). The files in fonts/ are the project's release files, unchanged; see fonts/README.md.
FONT_DIR = "fonts"
FONT_FILES = {
    "InterVariable.woff2": "693b77d4f32ee9b8bfc995589b5fad5e99adf2832738661f5402f9978429a8e3",
    "InterVariable-Italic.woff2": "e564f652916db6c139570fefb9524a77c4d48f30c92928de9db19b6b5c7a262a",
    "LICENSE.txt": "262481e844521b326f5ecd053e59b98c8b2da78c8ee1bdbb6e8174305e54935a",
    # Instrument Serif, the title face, on screen only (her words of 2026-11-29, T13aa: "carry it, on
    # screen only like Inter"), from the font's own repository with its licence; see fonts/README.md
    "InstrumentSerif-Regular.woff2": "ca21b99b0d6b88a0dc34cebfe48104611e5c7f8f92746bed26c37aa470174322",
    "OFL.txt": "129ed7618959716959f2941fdd5b49e0ad6e6c1d78726761786a00253d865521",
}

WIDER_COUNT_ENABLED = True
# The owner's note under the housing-age chart (on since her answer of 2026-11-22).
AGE_NOTE_ENABLED = True
# Her note on lower limits shown as 0 (the owner's words of 2026-11-28): on screen once, in Methods
# and sources straight after the paragraph on Boston's limits (class no-print, so printed page 1 gains
# nothing); in print once, as the last line of page 3 (her words of 2026-11-28: "end of page 3, print
# only"), a print-only copy at the end of the last printed section. False leaves it out of print.
FLOOR_NOTE_PRINTS = True

SITE = "ratemyplace.org"
DISTRICTS = tuple(range(1, 10))
MIN_COMPLAINTS = 20
UNDER_20 = "fewer than 20 complaints"
FEWER_THAN_5 = "fewer than 5"
# The owner's own blocks with fill-ins (her words of 2026-11-26; the citations caption, 2026-11-27).
OWNER_FILL_INS = ("points-district", "points-unseen", "citations-caption")
NOT_SHOWN = "not shown"
SENTENCES = ("higher_all", "higher_almost", "lower_all", "lower_almost", "mixed")
DEFINITIONS = ("run_rows", "without_part_year", "with_baseline", "one_choice_only")
MONTHS = ("January", "February", "March", "April", "May", "June", "July", "August",
          "September", "October", "November", "December")
COUNT_NAMES = {"main": "main count", "wider": "wider count"}

# Plain-language labels for the building bands (size: the existing preview page's vocabulary).
BAND_LABELS = {
    "units <4": "1 to 3 units",
    "units 4-6": "4 to 6 units",
    "units 7-49": "7 to 49 units",
    "units 50+": "50 or more units",
    "citations <1": "None",
    "citations 1-1": "1",
    "citations 2-3": "2 or 3",
    "citations 4+": "4 or more",
    "company": "Company",
    "individual": "Individual",
    "public": "Public",
    "subsidized or nonprofit": "Subsidized or nonprofit",
    "trust": "Trust",
}
BUILDING_TABLES = (
    ("size", "buildings-size-caption", "Size"),
    ("citation_history", "buildings-citations-caption", "Citation dates, 2023 and 2024"),
    ("owner_type", "buildings-owner-caption", "Type of owner"),
)
# Blocks that appear only when the wider count is enabled.
WIDER_ONLY_BLOCKS = ("main-only-age", "label-wider-start", "toggle-main", "toggle-wider", "context-1", "context-2",
                     "main-only-complaints", "main-only-buildings", "same-both-points")
PRINTED_LIMITS = ("limit-1", "limit-2")
# The owner's words of 2026-11-27 (T13r; first line 2026-11-22): printed once at the foot of page 1,
# with the page link; never on screen.
P1_FOOT = "Continued on pages 2 and 3, including inspector citations and Docket #1958."
# District pages only, print only: tighter space between the blocks of printed page 1, so the line above fits
# with room to spare in every view (coordinator's closed fix, 2026-11-22). Spacing only: no font size, line
# height or @page margin changes. Kept out of CSS so the picker and how-to pages stay byte for byte.
PAGE1_PRINT_SPACING = ("@media print{.head-row{padding-bottom:2px}.eyebrow{margin-top:3px}.headline{margin-bottom:1px}"
                       ".label-line{margin-bottom:2px}.count-box{padding-top:2px;padding-bottom:2px;margin:2px 0}"
                       ".context{margin-bottom:1px}.complaints-sec h2{margin-top:2px}"
                       ".complaints-sec .table-scroll{margin-bottom:2px}.methods h2{margin-top:2px}"
                       ".methods .print-block{margin-bottom:2px}}")
SOURCES = ("source-1", "source-2", "source-3", "source-4", "source-5", "source-6", "source-7", "source-9",
           "source-10", "source-11")
# Her two lines of 2026-11-29 (T13ac): on screen in the list, not printed on page 1 (they would not fit);
# printed instead as one run-in line at the end of the ordinance section, straight before her note.
PART_SOURCES = ("source-10", "source-11")


# ---------------------------------------------------------------- inputs

def read_prose(path):
    """Blocks of prose-districts.md: id -> {'source', 'kind', 'text'} (the same format as prose-sources.md)."""
    blocks, cur = {}, None
    with open(path, encoding="utf-8") as f:
        for line in f.read().splitlines():
            if line.startswith("### "):
                cur = line[4:].strip()
                if cur in blocks:
                    raise ValueError("duplicate prose block: " + cur)
                blocks[cur] = {"source": "", "kind": "", "lines": []}
            elif cur is None:
                continue
            elif line.startswith("Source:"):
                blocks[cur]["source"] = line[7:].strip()
            elif line.startswith("Kind:"):
                blocks[cur]["kind"] = line[5:].strip()
            elif line.startswith(">"):
                blocks[cur]["lines"].append(line[1:].strip())
            elif line.startswith("## "):
                cur = None
    for k, b in blocks.items():
        b["text"] = " ".join(x for x in b.pop("lines") if x)
        if not b["text"] or not b["source"] or b["kind"] not in ("approved", "copied", "coordinator", "owner", "own",
                                                                 "draft"):
            raise ValueError("incomplete prose block: " + k)
        # A draft (T15) is the builder's wording waiting for the owner's: no em dash, and no en dash either,
        # since a draft never uses one as a dash.
        if b["kind"] == "draft" and ("—" in b["text"] or "–" in b["text"]):
            raise ValueError("a draft block holds an em or en dash: " + k)
    return blocks


LABEL_LINE_RE = re.compile(r"^- `(.+)` — (.+)$")
NUM = r"-?[0-9][0-9,]*(?:\.[0-9]+)?"
SKIP_RE = re.compile(r"^(?:%s%%?(?: to %s)?|\d{4}-\d\d-\d\d|[0-9a-f]{40}|\W*)$" % (NUM, NUM))


def read_labels(path):
    """The "Labels" part of prose-districts.md: label text -> source."""
    labels, on = {}, False
    with open(path, encoding="utf-8") as f:
        for line in f.read().splitlines():
            if line.startswith("## "):
                on = line.strip() == "## Labels"
                continue
            m = LABEL_LINE_RE.match(line) if on else None
            if m:
                if m.group(1) in labels or not m.group(2).strip():
                    raise ValueError("duplicate or unsourced label: " + m.group(1))
                labels[m.group(1)] = m.group(2).strip()
    if not labels:
        raise ValueError("no labels listed")
    return labels


def label_patterns(labels):
    return [re.compile("^" + re.escape(t).replace(re.escape("{n}"), NUM) + "$") for t in labels]


def check_labels(page, outputs, patterns):
    """Every visible string must be a number, a block's text, or a listed label. Refuse otherwise.
    The bold lead-in "What we can't see." is not a label: it passes only at the start of its own
    paragraph, where it is read together with the rest of the paragraph as that block's text (T13ab);
    anywhere else it is refused like any other unlisted string."""
    body = re.sub(r"<style>.*?</style>|<script>.*?</script>", " ", page, flags=re.S)
    lead = html.escape(UNSEEN_LEAD, quote=False)
    body = body.replace('<p class="points-unseen"><strong>%s</strong>' % lead, '<p class="points-unseen">' + lead)
    # The headline's link to "How we counted" (T15) is read with the sentence around it, as one block's text.
    body = re.sub(re.escape(HWC_LINK_OPEN) + r"([^<]*)</a>", r"\1", body)
    outs = sorted(set(outputs), key=len, reverse=True)
    for node in re.split(r"<[^>]+>", body):
        rest = html.unescape(node).strip()
        if not rest or SKIP_RE.match(rest) or any(p.match(rest) for p in patterns):
            continue
        while rest:  # one or more block texts in a row, or a piece of one (a bold title, say)
            o = next((o for o in outs if rest.startswith(o)), None)
            if o is None:
                if len(rest) >= 30 and any(o.startswith(rest) or o.endswith(rest) for o in outs):
                    break  # the bold title of why-counted, or the text after it
                raise ValueError("a visible label is not listed in prose-districts.md: %r" % rest)
            rest = rest[len(o):].strip()


class Prose:
    """Hands out prose blocks, escaped, and records which were used."""

    def __init__(self, blocks):
        self.blocks = blocks
        self.used = set()
        self.outputs = []

    def __call__(self, block_id, **fill):
        b = self.blocks[block_id]
        self.used.add(block_id)
        text = b["text"]
        if fill:
            if b["kind"] not in ("approved", "own", "draft") and block_id not in OWNER_FILL_INS:
                raise ValueError("only approved fill-ins and own blocks take values: " + block_id)
            text = text.format(**fill)
        elif "{" in text:
            raise ValueError("unfilled value in prose block: " + block_id)
        self.outputs.append(text)
        return html.escape(text, quote=False)


# ---------------------------------------------------------------- formatting

def e(s):
    return html.escape(str(s), quote=True)


def is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def n0(x):
    if not is_num(x) or x != int(x):
        raise ValueError("not a whole number")
    return "{:,}".format(int(x))


def n1(x):
    return "{:.1f}".format(float(x))


def n2(x):
    return "{:.2f}".format(float(x))


def lower(lo):
    """A lower limit: the export writes one below zero as 0 (the owner's words of 2026-11-28), shown
    as the bare 0. The build refuses one below zero."""
    if lo < 0:
        raise ValueError("a lower limit below zero: the export shows it as 0")
    return "0" if lo == 0 else n2(lo)


def limits(lo, hi):
    return "%s to %s" % (lower(lo), n2(hi))


def long_date(iso):
    y, m, d = iso.split("-")
    return "%s %d, %s" % (MONTHS[int(m) - 1], int(d), y)


class View:
    """Writes a value that differs between the counts."""

    def __init__(self, wider):
        self.wider = wider

    def both(self, main, wider, tag="span"):
        if not self.wider:
            return main
        return ('<%s data-view="main">%s</%s><%s data-view="wider" hidden>%s</%s>'
                % (tag, main, tag, tag, wider, tag))

    def only_wider(self, inner, tag="p", cls=""):
        if not self.wider:
            return ""
        c = ' class="%s"' % cls if cls else ""
        return '<%s%s data-view="wider" hidden>%s</%s>' % (tag, c, inner, tag)


# ---------------------------------------------------------------- checks

def sentence_for(above, below, counted):
    if counted <= 0:
        raise ValueError("no one-change row to count")
    if above == counted:
        return "higher_all"
    if above * 5 >= counted * 4:
        return "higher_almost"
    if below == counted:
        return "lower_all"
    if below * 5 >= counted * 4:
        return "lower_almost"
    return "mixed"


def headline_sentence(data, district):
    """The middle sentence's key. Refuses when the four definitions disagree, or when the
    export's counts differ from the one-change rows in the same file."""
    h = next(x for x in data["headline"] if x["district"] == district)
    keys = {h["definitions"][k]["sentence"] for k in DEFINITIONS}
    if len(keys) != 1 or h["sentence"] not in keys:
        raise ValueError("District %d: the headline rule gives different sentences under the four definitions" % district)
    above = below = counted = 0
    for r in data["one_change"]["rows"]:
        if r["label"] == "BASE":
            continue
        d = r["districts"][district - 1]
        if d["district"] != district:
            raise ValueError("one-change districts out of order")
        if d.get("hidden"):
            continue
        counted += 1
        above += d["rate"] > r["boston_rate"]
        below += d["rate"] < r["boston_rate"]
    run = h["definitions"]["run_rows"]
    if (above, below, counted) != (run["above"], run["below"], run["counted"]):
        raise ValueError("District %d: the headline counts disagree with the one-change rows" % district)
    if sentence_for(above, below, counted) != h["sentence"]:
        raise ValueError("District %d: the headline sentence does not follow the rule" % district)
    return h["sentence"]


def check_shown(entry):
    """A row under 20 complaints carries complaints and rental units only; a row at 20 or more
    carries a rate. Refuse anything else."""
    if not is_num(entry.get("complaints")) or not is_num(entry.get("rental_units")):
        raise ValueError("a row without its complaints or rental units")
    under = entry["complaints"] < MIN_COMPLAINTS
    if "hidden" in entry and entry["hidden"] is not under:
        raise ValueError("a hidden flag disagrees with the 20-complaint minimum")
    if under and set(entry) - {"district", "ward", "complaints", "rental_units", "hidden", "pieces", "split"}:
        raise ValueError("a row under 20 complaints carries more than its complaints and rental units")
    if not under and not is_num(entry.get("rate")):
        raise ValueError("a row with 20 or more complaints has no rate")
    return not under


def check_within(data):
    """The headline's third sentence holds only if all nine are within at both levels, in both counts."""
    for c in data["counts"]:
        for d in c["districts"]:
            if (d.get("class_95"), d.get("class_99_8")) != ("within", "within"):
                raise ValueError("a district is not within at both levels: the third sentence does not apply")


# ---------------------------------------------------------------- tables

def table_box(tid, caption, head, body, cls=""):
    return ('<div class="table-scroll%s" role="region" aria-labelledby="%s-cap" tabindex="0">'
            '<table id="%s"><caption id="%s-cap">%s</caption>%s%s</table></div>\n'
            % ((" " + cls) if cls else "", tid, tid, tid, caption, head, body))


def rate_cells(d):
    """Rate, limits and classes of one district in one row, or the under-20 words."""
    if check_shown(d):
        return ('<td class="n">%s</td><td class="n">%s</td><td>%s</td><td class="n">%s</td><td>%s</td>'
                % (n2(d["rate"]), limits(d["lower_95"], d["upper_95"]), e(d["class_95"]),
                   limits(d["lower_99_8"], d["upper_99_8"]), e(d["class_99_8"])))
    return None


def rate_table(data, n, prose, view):
    main, wider = data["counts"][0], data["counts"][1]
    if (main["count"], wider["count"]) != ("main", "wider"):
        raise ValueError("counts out of order")
    name = "District %d" % n

    def row(c):
        d = c["districts"][n - 1]
        if not check_shown(d):
            raise ValueError("a district under the minimum in a count")
        return [n0(d["complaints"]), n0(d["rental_units"]), n2(d["rate"]),
                limits(d["lower_95"], d["upper_95"]), e(d["class_95"]),
                limits(d["lower_99_8"], d["upper_99_8"]), e(d["class_99_8"])]
    dm, dw = row(main), row(wider)
    cls = ["n", "n", "n", "n", "", "n", ""]
    tds = "".join('<td%s>%s</td>' % (' class="%s"' % c if c else "", view.both(a, b)) for a, b, c in zip(dm, dw, cls))
    bm, bw = main["boston"], wider["boston"]
    btds = "".join('<td class="n">%s</td>' % view.both(a, b) for a, b in (
        (n0(bm["complaints"]), n0(bw["complaints"])), (n0(bm["rental_units"]), n0(bw["rental_units"])),
        (n2(bm["rate"]), n2(bw["rate"]))))
    body = ('<tbody><tr><th scope="row">%s</th>%s</tr><tr class="boston"><th scope="row">Boston</th>%s'
            '<td></td><td></td><td></td><td></td></tr></tbody>' % (name, tds, btds))
    head = ('<thead><tr><th scope="col">Area</th><th scope="col" class="n">Complaints</th>'
            '<th scope="col" class="n">Rental units</th><th scope="col" class="n">Rate per 1,000 rental units</th>'
            '<th scope="col" class="n">Boston&#8217;s limits, 95%</th><th scope="col">Class, 95%</th>'
            '<th scope="col" class="n">Boston&#8217;s limits, 99.8%</th><th scope="col">Class, 99.8%</th></tr></thead>')
    cap = view.both(prose("rate-caption", district=name, count=COUNT_NAMES["main"]),
                    prose("rate-caption", district=name, count=COUNT_NAMES["wider"]))
    return table_box("rates", cap, head, body)


def divided_by(row, value):
    return n0(value) + (" buildings" if row["divided_by"] == "buildings" else "")


def complaints_cell(row, value):
    # In the share-of-buildings row the count is of buildings with a complaint.
    return n0(value) + (" buildings" if row["divided_by"] == "buildings" and row["label"] == "C3" else "")


def one_change_table(data, n, prose):
    rows = data["one_change"]["rows"]
    if rows[0]["label"] != "BASE":
        raise ValueError("the one-change table must open with the baseline")
    if len(data["one_change"]["not_run"]) != 1:
        raise ValueError("the caption says one variant was not run")
    out = []
    for r in rows:
        d = r["districts"][n - 1]
        name = e(r["name"] if r["name"] else r["label"])
        cells = rate_cells(d)
        lead = '<td class="n">%s</td><td class="n">%s</td>' % (complaints_cell(r, d["complaints"]), divided_by(r, d["rental_units"]))
        if cells is None:
            tds = lead + '<td colspan="7">%s</td>' % e(UNDER_20)
        else:
            tds = lead + cells[:cells.index("</td>") + 5] + '<td class="n">%s</td>' % n2(r["boston_rate"]) + cells[cells.index("</td>") + 5:]
        cls = ' class="base"' if r["label"] == "BASE" else ""
        out.append('<tr%s><th scope="row">%s</th>%s</tr>' % (cls, name, tds))
    head = ('<thead><tr><th scope="col">Way of counting</th><th scope="col" class="n">Complaints</th>'
            '<th scope="col" class="n">Rental units</th><th scope="col" class="n">Rate</th>'
            '<th scope="col" class="n">Boston&#8217;s rate</th>'
            '<th scope="col" class="n">Boston&#8217;s limits, 95%</th><th scope="col">Class, 95%</th>'
            '<th scope="col" class="n">Boston&#8217;s limits, 99.8%</th><th scope="col">Class, 99.8%</th></tr></thead>')
    cap = (prose("one-change-caption", district="District %d" % n, rows=len(rows), others=len(rows) - 1)
           + ' <span class="cap-note">%s %s</span>' % (prose("one-change-units"), prose("one-change-hidden")))
    return table_box("one-change", cap, head, "<tbody>%s</tbody>" % "".join(out), "wide")


def ward_rows(data, n):
    """This district's whole wards and ward pieces, in ward order: (id, label, main entry, wider entry)."""
    out = []
    for wm, ww in zip(data["counts"][0]["wards"], data["counts"][1]["wards"]):
        if wm["ward"] != ww["ward"] or wm.get("district") != ww.get("district") or wm["split"] != ww["split"]:
            raise ValueError("the wards differ between the counts")
        if wm.get("district") == n:
            out.append(("ward-%d" % wm["ward"], "Ward %d (whole ward)" % wm["ward"], wm, ww))
        pm = [p for p in wm["pieces"] if p["district"] == n]
        pw = [p for p in ww["pieces"] if p["district"] == n]
        if len(pm) != len(pw) or len(pm) > 1:
            raise ValueError("ward pieces differ between the counts")
        if pm:
            out.append(("ward-%d-piece" % wm["ward"], "Ward %d (piece)" % wm["ward"], pm[0], pw[0]))
    if not out:
        raise ValueError("a district with no wards")
    return out


def ward_cells(entry):
    rate = n2(entry["rate"]) if check_shown(entry) else e(UNDER_20)
    return n0(entry["complaints"]), n0(entry["rental_units"]), rate


def ward_table(data, n, prose, view):
    rows = []
    for wid, label, m, w in ward_rows(data, n):
        cm, cw = ward_cells(m), ward_cells(w)
        tds = "".join('<td class="n">%s</td>' % view.both(a, b) for a, b in zip(cm, cw))
        rows.append('<tr id="%s" class="ward-row"><th scope="row">%s</th>%s</tr>' % (wid, e(label), tds))
    head = ('<thead><tr><th scope="col">Ward</th><th scope="col" class="n">Complaints</th>'
            '<th scope="col" class="n">Rental units</th><th scope="col" class="n">Rate per 1,000 rental units</th></tr></thead>')
    name = "District %d" % n
    cap = (view.both(prose("wards-caption", district=name, count=COUNT_NAMES["main"]),
                     prose("wards-caption", district=name, count=COUNT_NAMES["wider"]))
           + " " + prose("wards-no-limits") + " " + prose("wards-under-20")
           + ' <span class="cap-note">%s</span>' % prose("wards-placement"))
    return table_box("wards", cap, head, "<tbody>%s</tbody>" % "".join(rows))


def building_cell(cell):
    if "shown" in cell:
        if cell["shown"] not in (FEWER_THAN_5, NOT_SHOWN) or set(cell) != {"shown"}:
            raise ValueError("a withheld building cell carries a number")
        # two cells, one per column, so neither reads as blank (the coordinator's mark words, 2026-12-01):
        # "fewer than 5" buildings and their rental units "not shown"; or "not shown" in both
        units = NOT_SHOWN
        return '<td class="withheld">%s</td><td class="withheld">%s</td>' % (e(cell["shown"]), e(units))
    if set(cell) != {"buildings", "rental_units"} or 1 <= cell["buildings"] <= 4:
        raise ValueError("a building cell of 1 to 4 buildings is shown")
    return '<td class="n">%s</td><td class="n">%s</td>' % (n0(cell["buildings"]), n0(cell["rental_units"]))


AGE_LABELS = {
    "built <1900": "before 1900",
    "built 1900-1919": "1900 to 1919",
    "built 1920-1939": "1920 to 1939",
    "built 1940-1959": "1940 to 1959",
    "built 1960-1979": "1960 to 1979",
    "built 1980-1999": "1980 to 1999",
    "built 2000+": "2000 or later",
}
AGE_VIEW = {"buildings": "buildings", "rental_units": "units"}
AGE_MEASURES = (("buildings", "Buildings", "rental buildings"), ("rental_units", "Rental units", "rental units"))


def age_shares(data, area, measure):
    """Counts of the seven groups for one area, and each group's share (%) of their sum."""
    bands = data["buildings"]["age"]["bands"]
    if [b["band"] for b in bands] != list(AGE_LABELS):
        raise ValueError("age groups out of order")
    counts = []
    for b in bands:
        v = b["areas"][area][measure]
        if not is_num(v) or v != int(v) or (measure == "buildings" and 1 <= v <= 4):
            raise ValueError("an age group of 1 to 4 buildings, or not a count")
        counts.append(int(v))
    total = sum(counts)
    return counts, [100.0 * c / total for c in counts], total


def age_chart(data, n, key, word):
    """Two bars per group, the district (solid) and Boston (hatched), as shares on one scale from zero."""
    dc, ds, _ = age_shares(data, "district_%d" % n, key)
    bc, bs, _ = age_shares(data, "boston", key)
    top = max(10, -(-max(ds + bs) // 10) * 10)
    W, H, left, right, y0, y1 = 640, 236, 46, 632, 40, 196
    gw = (right - left) / 7.0
    pid = "hatch-%s" % key
    yv = lambda v: round(y1 - (y1 - y0) * v / top, 2)  # noqa: E731
    o = ['<svg viewBox="0 0 %d %d" role="img" aria-labelledby="age-title-%s">' % (W, H, key),
         '<title id="age-title-%s">Housing age chart, District %d and Boston, %s</title>' % (key, n, word),
         '<defs><pattern id="%s" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
         '<rect width="6" height="6" class="bos-fill"/><line x1="0" y1="0" x2="0" y2="6" class="bos-hatch"/></pattern></defs>' % pid,
         '<rect x="%d" y="8" width="14" height="14" class="dis"/><text x="%d" y="20">District %d</text>' % (left, left + 20, n),
         '<rect x="%d" y="8" width="14" height="14" fill="url(#%s)" class="bos"/><text x="%d" y="20">Boston</text>'
         % (left + 120, pid, left + 140)]
    for t in (0, top // 2, top):
        o.append('<text x="%d" y="%s" class="tick" text-anchor="end">%d%%</text>' % (left - 6, yv(t) + 4, t))
        if t:
            o.append('<line x1="%d" y1="%s" x2="%d" y2="%s" class="grid"/>' % (left, yv(t), right, yv(t)))
    for i, lab in enumerate(AGE_LABELS.values()):
        cx = left + gw * i + gw / 2
        for j, (v, cls) in enumerate(((ds[i], "dis"), (bs[i], "bos"))):
            x = round(cx - 27 + j * 28, 2)
            fill = ' fill="url(#%s)"' % pid if cls == "bos" else ""
            o.append('<rect x="%s" y="%s" width="26" height="%s" class="%s"%s/>' % (x, yv(v), round(y1 - yv(v), 2), cls, fill))
        o.append('<text x="%s" y="%d" class="tick" text-anchor="middle">%s</text>' % (round(cx, 2), y1 + 16, e(lab)))
    o.append('<line x1="%d" y1="%d" x2="%d" y2="%d" class="axis"/>' % (left, y1, right, y1))
    o.append("</svg>")
    return "".join(o)


def age_table(data, n, prose, key, col):
    name = "District %d" % n
    dc, ds, dt = age_shares(data, "district_%d" % n, key)
    bc, bs, bt = age_shares(data, "boston", key)
    rows = []
    for i, lab in enumerate(AGE_LABELS.values()):
        rows.append('<tr><th scope="row">%s</th><td class="n">%s</td><td class="n">%s%%</td><td class="n">%s</td>'
                    '<td class="n">%s%%</td></tr>' % (e(lab), n0(dc[i]), n1(ds[i]), n0(bc[i]), n1(bs[i])))
    rows.append('<tr class="total"><th scope="row">Total with a recorded year</th><td class="n">%s</td><td></td>'
                '<td class="n">%s</td><td></td></tr>' % (n0(dt), n0(bt)))
    head = ('<thead><tr><th scope="col" rowspan="2">Period</th><th scope="colgroup" colspan="2" class="grp">%s</th>'
            '<th scope="colgroup" colspan="2" class="grp">Boston</th></tr><tr>'
            '<th scope="col" class="n">%s</th><th scope="col" class="n">Share</th>'
            '<th scope="col" class="n">%s</th><th scope="col" class="n">Share</th></tr></thead>' % (name, col, col))
    return table_box("age-" + key.replace("_", "-"), prose("age-table-caption", district=name, measure=col.lower()),
                     head, "<tbody>%s</tbody>" % "".join(rows))


def age_section(data, n, prose, view, note):
    name = "District %d" % n
    ag = data["buildings"]["age"]
    # The part's own content (kept together in print), then the nine-district comparison.
    out = ['<section class="age-sec" aria-labelledby="age"><div class="age-own"><h2 id="age">Housing age</h2>\n']
    out.append(view.only_wider(prose("main-only-age"), cls="main-only"))
    # The owner's paragraph; the sentence about bars is left out of print (only the table prints).
    out.append('<p class="why"><strong>%s</strong> <span class="age-bars">%s</span> %s</p>\n'
               % (prose("age-intro-title"), prose("age-intro-bars"), prose("age-intro-rest")))
    out.append('<div class="switch-row" id="age-switch-row" hidden><span id="age-lab-b">Buildings</span>'
               '<button type="button" class="switch" id="age-switch" role="switch" aria-checked="false" '
               'aria-labelledby="age-lab-u"><span class="knob"></span></button><span id="age-lab-u">Rental units</span></div>\n')
    for key, col, word in AGE_MEASURES:
        out.append('<figure class="age-chart" data-age="%s"%s>%s<figcaption>%s</figcaption></figure>\n'
                   % (AGE_VIEW[key], "" if key == "buildings" else " hidden", age_chart(data, n, key, word),
                      prose("age-chart-caption", district=name, measure=word)))
    if note:  # directly under the chart, once
        out.append('<p class="age-note">%s</p>\n' % prose("age-note"))
    # The owner's caption to the table (her words, no full stop); once, on screen and in print.
    out.append('<p class="age-caption" id="age-caption">Counts only buildings with a recorded build year</p>\n')
    for key, col, word in AGE_MEASURES:
        out.append('<div class="age-view" data-age="%s"%s>%s</div>\n'
                   % (AGE_VIEW[key], "" if key == "buildings" else " hidden", age_table(data, n, prose, key, col)))
    total = data["buildings"]["totals"]["boston"]["buildings"]
    out.append('<p class="note">%s</p>\n'
               % prose("age-no-year", count=n0(ag["boston_no_year_buildings"]), total=n0(total)))
    out.append('</div>\n' + age_compare(data, n, prose))
    out.append("</section>\n")
    return "".join(out)


# The nine-district comparison (T13l, the owner's answer of 2026-11-27): the share of rental
# buildings built before 1920, District 1 to District 9 in order and then Boston. Not ranked,
# buildings only, the same on every page; the page's own district is marked by style only.
AGE_CMP_TITLE = "Share of rental buildings built before 1920"
SHARE_RE = re.compile(r"^(?:100\.0|[0-9]{1,2}\.[0-9])$")


# Her sentence under the comparison (the owner's words of 2026-12-01, T13ae) names this figure: Boston's
# recorded-year count minus the nine districts'. The build works it out and refuses any other value.
UNPLACED_1920 = 143


def unplaced_check(cmp_, text):
    """Refuse unless Boston's "With a recorded build year" minus the nine districts' is UNPLACED_1920,
    and her sentence names that figure."""
    diff = cmp_["boston"]["recorded_year"] - sum(cmp_["district_%d" % d]["recorded_year"] for d in DISTRICTS)
    if diff != UNPLACED_1920:
        raise ValueError("Boston's row minus the nine districts is %d, not %d: her sentence would be wrong"
                         % (diff, UNPLACED_1920))
    if text.count("includes %d rental buildings" % UNPLACED_1920) != 1:
        raise ValueError("her sentence under the comparison must name %d" % UNPLACED_1920)


def age_compare(data, n, prose):
    cmp_ = data["age_before_1920"]
    areas = ["district_%d" % d for d in DISTRICTS] + ["boston"]
    if list(cmp_) != areas:
        raise ValueError("the before-1920 figures are not the nine districts in order and Boston")
    rows = []
    for a in areas:
        v = cmp_[a]
        if set(v) != {"built_before_1920", "recorded_year", "share_percent"} or not SHARE_RE.match(v["share_percent"]):
            raise ValueError("a before-1920 figure is not in the closed form")
        label = "Boston" if a == "boston" else "District %s" % a.split("_")[1]
        cls = ' class="boston"' if a == "boston" else (' class="cur" aria-current="true"' if a == "district_%d" % n else "")
        bar = ('<svg class="cmp-bar" viewBox="0 0 100 10" width="100" height="10" aria-hidden="true" focusable="false">'
               '<rect class="track" x="0" y="0" width="100" height="10"/><rect class="fill" x="0" y="0" width="%s" height="10"/>'
               '</svg>' % v["share_percent"])
        rows.append('<tr%s><th scope="row">%s</th><td class="n">%s</td><td class="n">%s</td>'
                    '<td class="share"><span class="sh"><span class="pct">%s%%</span>%s</span></td></tr>'
                    % (cls, label, n0(v["built_before_1920"]), n0(v["recorded_year"]), v["share_percent"], bar))
    head = ('<thead><tr><th scope="col">Area</th><th scope="col" class="n">Built before 1920</th>'
            '<th scope="col" class="n">With a recorded build year</th><th scope="col">Share</th></tr></thead>')
    unplaced_check(cmp_, prose.blocks["age-unplaced-note"]["text"])
    return ('<div class="age-cmp"><h3 id="age-cmp">%s</h3>\n%s<p class="note">%s</p>\n<p class="note">%s</p>\n</div>\n'
            % (AGE_CMP_TITLE, table_box("age-before-1920", prose("age-cmp-caption"), head,
                                         "<tbody>%s</tbody>" % "".join(rows), "age-cmp-box"),
               prose("age-1920-note"), prose("age-unplaced-note")))


# ---------------------------------------------------------------- inspector citations (T13o)

CITATION_COLS = (("buildings_with_a_citation", "buildings_with_a_citation_per_1000_rental_units", "cit-b"),
                 ("citations", "citations_per_1000_rental_units", "cit-c"))


def citations_section(data, n, prose, view):
    """The owner's paragraph and one table: the district, then Boston. Main count only; nothing by
    ward. Each "Per 1,000 rental units" header names the count it divides (headers attributes)."""
    cit = data["citations_2025"]
    name = "District %d" % n
    out = ['<section class="cit-sec" aria-labelledby="citations"><h2 id="citations">Inspector citations</h2>\n']
    out.append(view.only_wider(prose("main-only-age"), cls="main-only"))
    # The owner's paragraph (T13p): no lead-in, since the heading already names the part.
    out.append('<p class="why">%s</p>\n' % prose("citations-intro"))
    head = ('<thead><tr><th scope="col" id="cit-area">Area</th>'
            '<th scope="col" class="n" id="cit-b">Buildings with a citation</th>'
            '<th scope="col" class="n" id="cit-b-rate" headers="cit-b">Per 1,000 rental units</th>'
            '<th scope="col" class="n" id="cit-c">Citations</th>'
            '<th scope="col" class="n" id="cit-c-rate" headers="cit-c">Per 1,000 rental units</th>'
            '<th scope="col" class="n" id="cit-u">Rental units</th></tr></thead>')
    rows = []
    for key, label, rid in (("district_%d" % n, name, "cit-d"), ("boston", "Boston", "cit-bos")):
        v = cit[key]
        cells = []
        for count_key, rate_key, cid in CITATION_COLS:
            c = v[count_key]
            if not is_num(c) or c != int(c) or c < 0:
                raise ValueError("a citation count is not a count")
            cells.append('<td class="n" headers="%s %s">%s</td>' % (rid, cid, n0(c)))
            if c < MIN_COMPLAINTS:
                if rate_key in v:
                    raise ValueError("a citation count under 20 carries a rate")
                raise ValueError("a citation count under 20: the page has no words for it")
            if not re.match(r"^[0-9]+\.[0-9]{2}$", v.get(rate_key, "")):
                raise ValueError("a citation rate is not in the closed form")
            cells.append('<td class="n" headers="%s %s %s-rate">%s</td>' % (rid, cid, cid, v[rate_key]))
        cells.append('<td class="n" headers="%s cit-u">%s</td>' % (rid, n0(v["rental_units"])))
        cls = ' class="boston"' if key == "boston" else ""
        rows.append('<tr%s><th scope="row" id="%s">%s</th>%s</tr>' % (cls, rid, label, "".join(cells)))
    main = data["counts"][0]
    if (cit["district_%d" % n]["rental_units"], cit["boston"]["rental_units"]) != (
            main["districts"][n - 1]["rental_units"], main["boston"]["rental_units"]):
        raise ValueError("citation rental units differ from the complaints section's main count")
    out.append(table_box("citations-table", prose("citations-caption", district=name), head,
                         "<tbody>%s</tbody>" % "".join(rows)))
    out.append("</section>\n")
    return "".join(out)


# ---------------------------------------------------------------- ordinance points

# The points table, cell for cell from the owner's brief ("Points table"), with one cell in her
# words of 2026-11-26 ("Unpaid fines over $1,000, up to $10,000").
POINTS_ROWS = (
    ("Property is on the city's Problem Properties list", "4 per property", "Yes"),
    ("Owner doesn't fix a violation an inspector cited, and the city takes enforcement action", "2 per violation",
     "Partly, through the city's housing court cases, which undercount"),
    ("Emergency violation that reaches court", "3 per violation", "No, court records don't say which are emergencies"),
    ("Unregistered rental unit", "1 per unit", "No, there's no public registry"),
    ("Unpaid fines over $1,000, up to $10,000", "2", "Mostly, from open city tickets"),
    ("Unpaid fines over $10,000", "4", "Mostly, from open city tickets"),
)
# The two point sources (Boston as a whole) and the switch's two positions.
POINT_SOURCE_ROWS = (("problem_properties_list", "Problem Properties list"),
                     ("unpaid_fines_over_1000", "Unpaid fines over $1,000"))
POINT_POSITIONS = (("all_tickets", "all", "All tickets"),
                   ("without_trash_and_snow", "without", "Without trash and snow tickets"))
# The three words held back everywhere else on these pages; allowed only in the fragments that
# points_fragments() lists (each must appear exactly once on a district page; the how-to file:
# how_fragments()). Written in pieces
# so that this file holds the words only in the owner's approved copy (tests/held_words.py).
HELD_TERMS_RE = re.compile("doc" + "ket|19" + "58|cou" + "rt", re.I)
# "How to use this page": four steps since the owner cut the slider step (2026-11-27, T13s).
HOW_STEPS = ("how-1", "how-2", "how-3", "how-4")


def how_fragments(prose_text):
    """The how-to step that names the ordinance section (the owner's approval of 2026-11-27): the one
    fragment of the how-to text allowed a held-back word, on each district page and in the how-to file."""
    return ["<li>%s</li>" % html.escape(prose_text["how-2"], quote=False)]


def front_fragments(prose_text):
    """The picker page's trash and snow sentence (the owner's words of 2026-12-06, T17): the one fragment of the
    picker page allowed a held-back word (the ordinance's number, in her words)."""
    return ['<a href="trash-and-snow.html">Trash and snow</a>%s</li>'
            % html.escape(prose_text["front-trash"], quote=False)]


def how_list(prose):
    return '<ol class="how">%s</ol>' % "".join("<li>%s</li>" % prose(k) for k in HOW_STEPS)


def owners(v):
    if isinstance(v, dict):
        if v != {"shown": FEWER_THAN_5}:
            raise ValueError("an owner count that is neither a number nor the small-count mark")
        return FEWER_THAN_5
    if not is_num(v) or 1 <= v <= 4:
        raise ValueError("an owner count of 1 to 4 must be shown as fewer than 5")
    return n0(v)


# The bold lead-in of the owner's last paragraph in the ordinance section (her words of 2026-11-28,
# T13y: "bold it, styled like the other lead-ins"): the paragraph's first sentence, unchanged.
UNSEEN_LEAD = "What we can't see."


def unseen_paragraph(text):
    """The owner's last paragraph (escaped text, fill-in done) with its first sentence as a <strong>
    lead-in, as the other parts' lead-ins. Refuses a paragraph that does not open with it."""
    lead = html.escape(UNSEEN_LEAD, quote=False)
    if not text.startswith(lead + " "):
        raise ValueError("the last paragraph must open with its lead-in: " + UNSEEN_LEAD)
    return '<p class="points-unseen"><strong>%s</strong>%s</p>' % (lead, text[len(lead):])


def points_fragments(prose_text):
    """The exact HTML fragments of the owner's approved copy that may carry the held-back words.
    prose_text: block id -> the block's text."""
    t = lambda k: html.escape(prose_text[k], quote=False)  # noqa: E731
    out = ['<h2 id="points">%s</h2>' % t("points-heading"),
           '<p class="why"><strong>%s</strong> %s</p>' % (t("points-intro-title"), t("points-intro-rest")),
           '<p class="note">%s</p>' % t("points-no-cases"),
           unseen_paragraph(t("points-unseen").replace("{count}", FEWER_THAN_5)),
           '<p class="print-only">%s</p>' % P1_FOOT]  # her page-1 foot line (T13r)
    out += how_fragments(prose_text)  # the how-to step naming the section (T13s)
    for kind, pts, check in POINTS_ROWS:
        for cell in ('<th scope="row">%s</th>' % html.escape(kind, quote=False),
                     '<td>%s</td>' % html.escape(check, quote=False)):
            if HELD_TERMS_RE.search(cell) and cell not in out:
                out.append(cell)
    return out


def check_held_terms(page, fragments):
    """Refuse a page where a held-back word (HELD_TERMS_RE) occurs outside the allowed fragments.
    Each fragment given must occur exactly once."""
    rest = page
    for f in fragments:
        if rest.count(f) != 1:
            raise ValueError("an approved fragment is missing or repeated: %r" % f[:60])
        rest = rest.replace(f, " ")
    rest = re.sub(r"[0-9a-f]{40,64}|'sha256-[A-Za-z0-9+/=]+'", " ", rest)
    m = HELD_TERMS_RE.search(rest)
    if m:
        raise ValueError("a held-back word outside the approved copy: %r" % rest[max(0, m.start() - 40):m.end() + 40])


def part_sources(prose):
    """Her print-only run-in line at the end of the ordinance section (the owner's words of 2026-11-29,
    T13ac): "Sources for this part:" and the two lines of the Data sources list it names, from the same
    prose blocks, styled as page 1's "Data sources:" paragraph. display:none on screen."""
    return ('<div class="print-only pts-sources"><h3 id="pts-sources">%s</h3><ol aria-labelledby="pts-sources">%s</ol></div>\n'
            % (prose("points-sources-lead"), "".join("<li>%s</li>" % prose(k) for k in PART_SOURCES)))


# Her closing paragraph's two texts (the owner's words of 2026-11-29, T13ad), pinned: the build refuses
# the blocks reworded.
CLOSE_LEAD = "About the complaints tables on page 1:"
WITHIN_LINE = ("\"Within\" means within Boston's limits: the range a district's rate can reach from chance and the "
               "normal spread between districts.")


def closing_paragraph(prose):
    """Her print-only closing paragraph at the end of page 3 (the owner's words of 2026-11-29, T13ad): the
    bold run-in lead-in and the "within" line, after extra space; her limits note follows it, last."""
    for k, pin in (("points-close-lead", CLOSE_LEAD), ("points-within", WITHIN_LINE)):
        if prose.blocks[k]["text"] != pin:
            raise ValueError("her closing paragraph must read as approved: " + k)
    return '<p class="print-only pts-close"><strong>%s</strong> %s</p>\n' % (prose("points-close-lead"), prose("points-within"))


def points_section(data, n, prose, view):
    pts = data["ordinance_points"]
    if pts.get("citywide_owners_within_two_points") != {"shown": FEWER_THAN_5}:
        raise ValueError("the within-two-points figure is not the small-count mark")
    name = "District %d" % n
    out = ['<section class="points-sec" aria-labelledby="points"><h2 id="points">%s</h2>\n' % prose("points-heading")]
    # under the wider count, straight after the heading like the other four parts' lines (her words of 2026-11-28)
    out.append(view.only_wider(prose("same-both-points"), cls="main-only"))
    out.append('<p class="points-label">%s</p>\n' % prose("points-label"))
    out.append('<p class="why"><strong>%s</strong> %s</p>\n' % (prose("points-intro-title"), prose("points-intro-rest")))
    rows = "".join('<tr><th scope="row">%s</th><td>%s</td><td>%s</td></tr>'
                   % (html.escape(k, quote=False), html.escape(p, quote=False), html.escape(c, quote=False))
                   for k, p, c in POINTS_ROWS)
    head = ('<thead><tr><th scope="col">Kind of point</th><th scope="col">Points</th>'
            '<th scope="col">Can we check it?</th></tr></thead>')
    out.append(table_box("points-table", prose("points-table-caption"), head, "<tbody>%s</tbody>" % rows))
    out.append('<p class="note">%s</p>\n' % prose("points-thresholds"))
    out.append('<p class="note">%s</p>\n' % prose("points-no-cases"))
    count = owners(pts["owners_with_at_least_one_point"]["district_%d" % n])
    out.append('<p class="points-district">%s</p>\n' % prose("points-district", district=name, count=count))
    # the caption under the district sentence: the coordinator's sentence, then hers (T13w), one line
    out.append('<p class="points-cap">%s %s</p>\n' % (prose("points-district-caption"), prose("points-district-fines")))
    out.append('<h3 id="points-src">Where the points come from</h3>\n')
    out.append('<div class="switch-row" id="pts-switch-row" hidden><span id="pts-lab-a">All tickets</span>'
               '<button type="button" class="switch" id="pts-switch" role="switch" aria-checked="false" '
               'aria-labelledby="pts-lab-w"><span class="knob"></span></button>'
               '<span id="pts-lab-w">Without trash and snow tickets</span></div>\n')
    srows = []
    for key, label in POINT_SOURCE_ROWS:
        cells = "".join('<td class="n" data-pts="%s">%s owners</td>' % (v, owners(pts["point_sources"][pos][key]))
                        for pos, v, _ in POINT_POSITIONS)
        srows.append('<tr><th scope="row">%s</th>%s</tr>' % (e(label), cells))
    shead = ('<thead><tr><th scope="col">Source</th>%s</tr></thead>'
             % "".join('<th scope="col" class="n" data-pts="%s">%s</th>' % (v, e(word)) for _, v, word in POINT_POSITIONS))
    out.append(table_box("points-sources", prose("points-sources-caption"), shead,
                         "<tbody>%s</tbody>" % "".join(srows), "points-src"))
    out.append('%s\n</section>\n' % unseen_paragraph(prose("points-unseen", count=owners(
        pts["citywide_owners_within_two_points"]))))
    return "".join(out)


def building_tables(data, n, prose):
    b = data["buildings"]
    area = "district_%d" % n
    name = "District %d" % n
    dims = {x["id"]: x for x in b["dimensions"]}
    out = []
    for dim_id, cap_id, col in BUILDING_TABLES:
        rows = []
        for band in dims[dim_id]["bands"]:
            rows.append('<tr><th scope="row">%s</th>%s%s</tr>' % (
                e(BAND_LABELS[band["band"]]), building_cell(band["areas"][area]), building_cell(band["areas"]["boston"])))
        t, bt = b["totals"][area], b["totals"]["boston"]
        rows.append('<tr class="total"><th scope="row">Total</th><td class="n">%s</td><td class="n">%s</td>'
                    '<td class="n">%s</td><td class="n">%s</td></tr>'
                    % (n0(t["buildings"]), n0(t["rental_units"]), n0(bt["buildings"]), n0(bt["rental_units"])))
        head = ('<thead><tr><th scope="col" rowspan="2">%s</th><th scope="colgroup" colspan="2" class="grp">%s</th>'
                '<th scope="colgroup" colspan="2" class="grp">Boston</th></tr><tr>'
                '<th scope="col" class="n">Buildings</th><th scope="col" class="n">Rental units</th>'
                '<th scope="col" class="n">Buildings</th><th scope="col" class="n">Rental units</th></tr></thead>'
                % (e(col), name))
        out.append(table_box("b-" + dim_id.replace("_", "-"), prose(cap_id, district=name), head,
                             "<tbody>%s</tbody>" % "".join(rows), "bldg"))
    return "".join(out)


# ---------------------------------------------------------------- page

CSS = """
:root{--ink:#0f172a;--ink-2:#334155;--ink-3:#475569;--line:#e2e8f0;--line-2:#64748b;--paper:#f6f4ee;--surface:#ffffff;
--teal:#0f766e;--teal-deep:#115e59;--warn:#92400e;--warn-wash:#fffbeb;--radius:6px;--radius-input:4px;
--sans:"Inter",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;
--display:"Instrument Serif",Georgia,"Times New Roman",serif}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--surface);color:var(--ink);font:400 16px/1.55 var(--sans);overflow-wrap:break-word}
.wrap{max-width:880px;margin:0 auto;padding:0 16px}
a{color:var(--teal);text-underline-offset:2px}
a:hover{color:var(--teal-deep)}
:focus-visible{outline:3px solid var(--teal);outline-offset:2px}
.skip{position:absolute;left:-999px;top:8px;background:var(--surface);padding:8px 12px;z-index:10}
.skip:focus{left:8px}
[hidden]{display:none!important}
header.site{border-bottom:1px solid var(--line)}
.head-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;padding-top:12px;padding-bottom:12px}
.wordmark{font:600 18px/1.2 var(--sans);color:var(--ink);letter-spacing:-0.01em}
.print-only{display:none}
nav.pick{margin:16px 0 0;font-size:15px}
.pick-h{margin:0 0 4px;font:600 12px/1.2 var(--sans);letter-spacing:0.12em;text-transform:uppercase;color:var(--ink-3)}
ul.pick{list-style:none;margin:0 0 12px;padding:0;display:flex;flex-wrap:wrap;gap:6px}
ul.pick a{display:inline-block;padding:4px 10px;border:1px solid var(--line-2);border-radius:var(--radius-input);text-decoration:none;color:var(--ink);background:var(--surface)}
ul.pick a:hover{background:var(--paper)}
ul.pick a[aria-current="page"]{background:var(--teal);border-color:var(--teal);color:#fff;font-weight:600}
.eyebrow{margin:28px 0 4px;font:600 12px/1 var(--sans);letter-spacing:0.12em;text-transform:uppercase;color:var(--teal)}
h1{font:400 clamp(40px,8vw,56px)/1.05 var(--display);margin:0 0 12px;letter-spacing:-0.01em}
.headline{font-size:19px;line-height:1.5;margin:0 0 10px;max-width:68ch}
.label-line{margin:0 0 16px;font-size:14px;color:var(--ink-3);font-weight:500}
h2{font:700 clamp(24px,4vw,28px)/1.2 var(--sans);letter-spacing:-0.01em;margin:40px 0 10px;scroll-margin-top:12px}
h3{font:600 18px/1.3 var(--sans);margin:24px 0 6px}
p{margin:0 0 12px;max-width:70ch}
.count-box{background:var(--paper);border:1px solid var(--line);border-radius:var(--radius);padding:14px 16px;margin:8px 0 8px}
.switch-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 10px;font-weight:600;font-size:15px}
.switch{appearance:none;border:2px solid var(--ink-3);background:var(--surface);border-radius:999px;width:52px;height:30px;padding:0;position:relative;cursor:pointer;flex:none}
.switch .knob{position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:var(--ink-3);transition:left .15s}
.switch[aria-checked="true"]{background:var(--teal);border-color:var(--teal)}
.switch[aria-checked="true"] .knob{left:25px;background:#fff}
.context{font-size:15px;color:var(--ink-2);margin:0 0 8px;max-width:75ch}
.context:last-child{margin-bottom:0}
.main-only{font-weight:600;color:var(--ink-2);border-left:3px solid var(--teal);padding-left:10px}
caption{caption-side:top;font-size:13px;font-weight:500;color:var(--ink-3);text-align:left;padding:0 0 8px;max-width:70ch}
.cap-note{display:block;margin-top:2px}
.table-scroll{overflow-x:auto;margin:12px 0;border:1px solid var(--line);border-radius:var(--radius);padding:8px 12px 4px;background:var(--surface)}
table{border-collapse:collapse;width:100%;font-size:14px}
th,td{text-align:left;padding:6px 10px 6px 0;border-bottom:1px solid var(--line);vertical-align:top}
thead th{font-weight:600;color:var(--ink-3);font-size:13px;vertical-align:bottom}
th.grp{text-align:center;border-bottom:1px solid var(--line-2)}
tbody th{font-weight:500}
.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;padding-left:10px}
thead th.n{white-space:normal}
td.withheld{text-align:right;color:var(--ink-3);font-style:italic}
tr.boston th,tr.boston td,tr.total th,tr.total td{border-top:2px solid var(--line-2)}
tr.base th,tr.base td{background:var(--paper);font-weight:600}
tr.ward-row:target th,tr.ward-row:target td{background:var(--paper);font-weight:600}
tr.ward-row:target th{box-shadow:inset 3px 0 0 var(--teal)}
.why strong{font-weight:700}
.age-chart{margin:12px 0 4px;max-width:640px}
.age-chart svg{display:block;width:100%;height:auto}
.age-chart text{font-family:var(--sans);font-size:12px;fill:var(--ink)}
.age-chart .tick{fill:var(--ink-3);font-size:11px}
.age-chart .dis{fill:var(--teal)}
.age-chart .bos{stroke:var(--ink-3);stroke-width:1}
.age-chart .bos-fill{fill:var(--surface)}
.age-chart .bos-hatch{stroke:var(--ink-3);stroke-width:2}
.age-chart .grid{stroke:var(--line);stroke-width:1}
.age-chart .axis{stroke:var(--ink-3);stroke-width:1}
figcaption{font-size:13px;font-weight:500;color:var(--ink-3);margin:6px 0 0;max-width:70ch}
.age-note{font-size:14px;color:var(--ink-2)}
.age-caption{font-size:13px;font-weight:500;color:var(--ink-3);margin:12px 0 0}
ol.how{margin:0 0 12px;padding-left:22px;max-width:70ch}
ol.how li{margin-bottom:6px}
.methods ul,.methods ol{margin:0 0 12px;padding-left:20px;max-width:70ch}
.methods li{margin-bottom:4px}
.methods dl{display:flex;flex-wrap:wrap;gap:4px 20px;margin:0 0 12px;font-size:14px}
.methods dl div{display:flex;gap:6px}
.methods dt{font-weight:600}
.methods dd{margin:0}
.page-link{font-weight:600}
code{font-size:13px;overflow-wrap:anywhere;word-break:break-all}
.btn{appearance:none;background:var(--teal);color:#fff;border:0;border-radius:var(--radius-input);font:600 15px/1 var(--sans);padding:11px 20px;cursor:pointer}
.btn:hover{background:var(--teal-deep)}
.actions{margin:24px 0 40px}
footer.site{border-top:1px solid var(--line);margin-top:24px;padding:16px 0 32px;font-size:14px;color:var(--ink-3)}
@page{size:letter;margin:0.3in 0.45in}
@media print{
:root{--sans:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
:root{--display:Georgia,"Times New Roman",serif}
body{font-size:9pt;line-height:1.25;background:#fff}
.wrap{max-width:none;padding:0}
nav.pick,.switch-row,.actions,.skip,footer.site,.screen-only,.no-print,.how-sec{display:none!important}
.print-only{display:inline}
main{display:flex;flex-direction:column}
.complaints-sec,.cmp-row,.cols{display:contents}
.methods{order:1}
.wards-block{order:2;break-before:page}
.buildings-sec{order:3}
.age-sec{order:4;break-inside:avoid}
.age-chart{display:none!important}
.age-view{max-width:5.2in}
figcaption{font-size:9pt;max-width:none}
.age-note{font-size:9pt}
.age-bars{display:none!important}
.age-caption{font-size:9pt;margin:2px 0 0}
header.site{border-bottom:1px solid var(--line-2)}
.head-row{padding:0 0 3px;gap:2px 10px}
.wordmark{font-size:10pt}
.eyebrow{margin:6px 0 0;font-size:9pt}
h1{font-size:18pt;margin:0 0 1px}
.headline{font-size:10pt;line-height:1.25;margin:0 0 2px;max-width:none}
.label-line{font-size:9pt;margin:0 0 3px}
h2{font-size:11pt;margin:4px 0 1px;break-after:avoid}
h3{font-size:10pt;margin:3px 0 1px;break-after:avoid}
p,.methods ul,.methods ol{max-width:none;margin-bottom:3px}
.count-box{padding:3px 6px;margin:3px 0;border-radius:3px}
.context{font-size:9pt;margin:0 0 2px;max-width:none}
.main-only{font-size:9pt}
.table-scroll{overflow:visible;border:0;padding:0;margin:1px 0 3px;break-inside:avoid}
table{font-size:8pt;break-inside:avoid}
tbody th{white-space:nowrap}
caption{font-size:8pt;padding:0 0 2px;max-width:none}
th,td{padding:0 6px 0 0;line-height:1.15}
thead th{font-size:8pt}
.n{padding-left:4px}
td.withheld{font-size:8pt}
.methods h2{margin-top:4px}
.methods .print-block{margin:0 0 3px}
.methods h3,.methods ul,.methods ol,.methods li{display:inline;font-size:9pt;margin:0;padding:0}
.methods h3::after{content:": "}
.methods ol li+li::before{content:"; "}
.methods ul li+li::before{content:" "}
.methods dl{font-size:9pt;margin:0 0 2px;gap:0 12px}
.bldg-row .table-scroll{margin-bottom:8px}
a{color:var(--ink);text-decoration:none}
body:has(tr.ward-row:target) tr.ward-row:not(:target){display:none}
tr.ward-row:target th,tr.ward-row:target td{background:none}
}
"""

SCRIPT_WIDER = (
    "(function(){var d=document,r=d.getElementById('switch-row'),s=d.getElementById('count-switch');"
    "if(r&&s){r.hidden=false;s.addEventListener('click',function(){"
    "var w=s.getAttribute('aria-checked')!=='true',v=w?'wider':'main';"
    "s.setAttribute('aria-checked',w?'true':'false');"
    "var e=d.querySelectorAll('[data-view]');for(var i=0;i<e.length;i++){"
    "e[i].hidden=e[i].getAttribute('data-view')!==v;}});}"
)
SCRIPT_MAIN = "(function(){var d=document;"
SCRIPT_AGE = (
    "var ar=d.getElementById('age-switch-row'),as=d.getElementById('age-switch');"
    "if(ar&&as){ar.hidden=false;as.addEventListener('click',function(){"
    "var u=as.getAttribute('aria-checked')!=='true',v=u?'units':'buildings';"
    "as.setAttribute('aria-checked',u?'true':'false');"
    "var e=d.querySelectorAll('[data-age]');for(var i=0;i<e.length;i++){"
    "e[i].hidden=e[i].getAttribute('data-age')!==v;}});}"
)
SCRIPT_POINTS = (
    "var pr=d.getElementById('pts-switch-row'),ps=d.getElementById('pts-switch');"
    "if(pr&&ps){var pc=d.querySelectorAll('[data-pts]'),pv=function(v){for(var i=0;i<pc.length;i++){"
    "pc[i].hidden=pc[i].getAttribute('data-pts')!==v;}};pv('all');pr.hidden=false;"
    "ps.addEventListener('click',function(){var w=ps.getAttribute('aria-checked')!=='true';"
    "ps.setAttribute('aria-checked',w?'true':'false');pv(w?'without':'all');});}"
)
SCRIPT_END = (
    "var p=d.getElementById('print-button');if(p){d.getElementById('actions').hidden=false;"
    "p.addEventListener('click',function(){window.print();});}})();"
)


def script_text(wider):
    return (SCRIPT_WIDER if wider else SCRIPT_MAIN) + SCRIPT_AGE + SCRIPT_POINTS + SCRIPT_END


# District pages only: the ordinance points section's styles (kept out of CSS, which the picker
# and the how-to file share, so those stay byte for byte). Print: the section prints whole after
# housing age, with both columns of the sources table; the switch row is hidden like the others.
POINTS_CSS = (".points-label{margin:0 0 12px;font-size:14px;color:var(--ink-3);font-weight:500}"
              ".points-district{font-size:17px;font-weight:600;margin:16px 0 2px}"
              ".points-cap{font-size:13px;font-weight:500;color:var(--ink-3)}"
              ".points-src{max-width:640px}"
              "@media print{.points-sec{order:5;break-inside:avoid}"
              ".points-label,.points-cap{font-size:9pt;margin:0 0 3px}"
              ".points-district{font-size:10pt;margin:3px 0 1px}"
              ".points-src{max-width:5.2in}"
              ".points-src th[data-pts][hidden],.points-src td[data-pts][hidden]{display:table-cell!important}"
              # her page-3 sources line (T13ac), in page 1's "Data sources:" style
              ".points-sec .pts-sources{display:block;margin:0 0 3px}"
              ".pts-sources h3,.pts-sources ol,.pts-sources li{display:inline;font-size:9pt;margin:0;padding:0}"
              ".pts-sources h3::after{content:\": \"}.pts-sources ol li+li::before{content:\"; \"}"
              # her closing paragraph (T13ad): one printed line (15px) of space above it, 3px below
              ".points-sec .pts-close{display:block;margin:15px 0 3px}}")


# District pages only: the before-1920 comparison's styles. On screen a plain bar beside each
# share (the number is always text); in print the bars are hidden and the block keeps together.
AGE_CMP_CSS = (".age-cmp-box{max-width:640px}"
               ".age-cmp-box .sh{display:inline-flex;align-items:center;gap:8px;white-space:nowrap}"
               ".age-cmp-box .pct{min-width:3.5em;text-align:right;font-variant-numeric:tabular-nums}"
               ".cmp-bar{display:block;width:100px;height:10px;flex:none}"
               ".cmp-bar .track{fill:var(--line)}.cmp-bar .fill{fill:var(--teal)}"
               ".age-cmp-box tr.cur th,.age-cmp-box tr.cur td{background:var(--paper);font-weight:600}"
               ".age-cmp-box tr.cur th{box-shadow:inset 3px 0 0 var(--teal);padding-left:8px}"
               "@media print{.age-sec{break-inside:auto}.age-own{break-inside:avoid}.cmp-bar{display:none!important}.age-cmp{break-inside:avoid}"
               ".age-cmp-box{max-width:5.2in}.age-cmp-box tr.cur th{box-shadow:none;padding-left:0}"
               ".age-cmp-box tr.cur th,.age-cmp-box tr.cur td{background:none}}")
# District pages only: the inspector-citations part prints whole, after housing age.
CIT_CSS = "@media print{.cit-sec{order:4;break-inside:avoid}}"


def font_css(base):
    """The two @font-face rules for Inter, upright and italic (variable, weights 100 to 900, so 400 to
    700 as used), and one for Instrument Serif, the title face (regular only; the title is upright).
    base: the relative path from the page to dist/districts/. The font lists in --sans and --display
    keep the system fonts after them, so the text shows if the files fail to load. Both are screen
    only: the print rules redefine both lists without them."""
    return "".join(
        '@font-face{font-family:"Inter";font-style:%s;font-weight:100 900;font-display:swap;'
        'src:url("%s%s/%s") format("woff2")}' % (style, base, FONT_DIR, name)
        for style, name in (("normal", "InterVariable.woff2"), ("italic", "InterVariable-Italic.woff2"))) + (
        '@font-face{font-family:"Instrument Serif";font-style:normal;font-weight:400;font-display:swap;'
        'src:url("%s%s/InstrumentSerif-Regular.woff2") format("woff2")}' % (base, FONT_DIR))


def head(title, script, extra_css="", base=""):
    # font-src 'self': the page's own fonts only (T13z), from the same site
    csp = ("default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src data:; base-uri 'none'; "
           "form-action 'none'")
    if script:
        digest = base64.b64encode(hashlib.sha256(script.encode("utf-8")).digest()).decode("ascii")
        csp += "; script-src 'sha256-%s'" % digest
    out = ["<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n",
           '<meta name="viewport" content="width=device-width, initial-scale=1">\n',
           '<meta http-equiv="Content-Security-Policy" content="%s">\n' % e(csp),
           '<meta name="referrer" content="no-referrer">\n',
           '<link rel="icon" href="data:,">\n',
           "<title>%s</title>\n" % e(title),
           "<style>%s</style>\n" % font_css(base),
           "<style>%s</style>\n" % CSS.strip()]
    if extra_css:
        out.append("<style>%s</style>\n" % extra_css)
    out.append("</head>\n<body>\n")
    return "".join(out)


def site_header(link, anchors=""):
    # no preview line since the publishing plan's step 1 (the coordinator, 2026-12-01)
    return ('<a class="skip" href="#main">Skip to content</a>\n'
            '<header class="site"><div class="wrap head-row"><span class="wordmark">RateMyPlace</span>'
            '<span class="print-only page-link">%s%s</span></div></header>\n' % (e(link), anchors))


def ward_anchors(data, n):
    """Print only: the picked ward's #anchor after the page link, so the printed link opens that ward view."""
    return "".join('<span class="pw pw-%s">#%s</span>' % (wid, wid) for wid, _, _, _ in ward_rows(data, n))


def district_picker(current, prefix):
    items = []
    for d in DISTRICTS:
        cur = ' aria-current="page"' if d == current else ""
        items.append('<li><a href="%s%d/index.html"%s>District %d</a></li>' % (prefix, d, cur, d))
    return ('<nav class="pick" aria-labelledby="pick-d"><p class="pick-h" id="pick-d">Council district</p>'
            '<ul class="pick">%s</ul></nav>\n' % "".join(items))


def ward_picker(data, n):
    items = "".join('<li><a href="#%s">%s</a></li>' % (wid, e(label)) for wid, label, _, _ in ward_rows(data, n))
    return ('<nav class="pick" aria-labelledby="pick-w"><p class="pick-h" id="pick-w">Wards in District %d</p>'
            '<ul class="pick">%s</ul></nav>\n' % (n, items))


def ward_print_names(data, n):
    """Print only: when a ward is picked (the address ends in its #id), the printout names it."""
    spans = "".join('<span class="pw pw-%s"> &#183; %s, District %d</span>' % (wid, e(label), n)
                    for wid, label, _, _ in ward_rows(data, n))
    css = "".join("body:has(#%s:target) .pw-%s{display:inline}" % (wid, wid) for wid, _, _, _ in ward_rows(data, n))
    return spans, "<style>.pw{display:none}@media print{%s}</style>\n" % css


def render_district(data, blocks, n, wider=WIDER_COUNT_ENABLED, labels=None, age_note=AGE_NOTE_ENABLED):
    prose = Prose(blocks)
    view = View(wider)
    pv = data["provenance"]
    name = "District %d" % n
    link = "%s/districts/%d" % (SITE, n)
    if prose.blocks["label-rest"]["text"].find(long_date(pv["snapshot_date"])) < 0:
        raise ValueError("the label line's data date is not the snapshot date")
    check_within(data)
    sentence = headline_sentence(data, n)
    main, wide = data["counts"][0], data["counts"][1]
    script = script_text(wider)

    p = [head("%s: housing complaints | RateMyPlace" % name, script, extra_css=PAGE1_PRINT_SPACING + POINTS_CSS + AGE_CMP_CSS + CIT_CSS + NAV_CSS,
              base="../")]
    a = p.append
    a(site_header(link, ward_anchors(data, n)))
    a(site_nav(None, "../", n))
    a('<main id="main" class="wrap">\n')
    # 1. pickers
    a(district_picker(n, "../"))
    a(ward_picker(data, n))
    # 2. headline and label line
    spans, ward_css = ward_print_names(data, n)
    a('<p class="eyebrow">Council district%s</p>\n' % spans)
    a("<h1>%s</h1>\n" % name)
    s1 = view.both(prose("headline-1", district=name, rate=n1(main["districts"][n - 1]["rate"]),
                         boston_rate=n1(main["boston"]["rate"])),
                   prose("headline-1", district=name, rate=n1(wide["districts"][n - 1]["rate"]),
                         boston_rate=n1(wide["boston"]["rate"])))
    a('<p class="headline">%s %s %s</p>\n' % (s1, counted_link(prose("headline-" + sentence), sentence),
                                              prose("headline-3", district=name)))
    a('<p class="label-line">%s %s</p>\n' % (view.both(prose("label-main-start"), prose("label-wider-start")),
                                            prose("label-rest")))
    # 3. the count toggle and its two context lines
    if wider:
        a('<div class="count-box"><div class="switch-row" id="switch-row" hidden>'
          '<span id="lab-main">%s</span>'
          '<button type="button" class="switch" id="count-switch" role="switch" aria-checked="false" '
          'aria-labelledby="lab-wider"><span class="knob"></span></button>'
          '<span id="lab-wider">%s</span></div>'
          '<p class="context">%s</p><p class="context">%s</p></div>\n'
          % (prose("toggle-main"), prose("toggle-wider"), prose("context-1"), prose("context-2")))
    # 4. complaints
    a('<section class="complaints-sec" aria-labelledby="complaints"><h2 id="complaints">Complaints</h2>\n')
    a(rate_table(data, n, prose, view))
    a('<div class="cmp-row"><div class="wards-block">\n<h3 id="wards">Wards in %s</h3>\n' % name)
    a(ward_table(data, n, prose, view))
    a('</div><div>\n<h3 id="one-change-h">One change at a time</h3>\n')
    a(view.only_wider(prose("main-only-complaints"), cls="main-only"))
    why = prose("why-counted")
    title = "Why we counted more than one way."
    if not why.startswith(title):
        raise ValueError("the why-counted text must open with its title sentence")
    a('<p class="why"><strong>%s</strong>%s</p>\n' % (title, why[len(title):]))
    a("</div></div>\n")
    a(one_change_table(data, n, prose))
    a("</section>\n")
    # 5. rental buildings
    a('<section class="buildings-sec" aria-labelledby="buildings"><h2 id="buildings">Rental buildings</h2>\n')
    a(view.only_wider(prose("main-only-buildings"), cls="main-only"))
    a('<p class="note">%s</p>\n<div class="bldg-row">%s</div>\n' % (prose("buildings-small"), building_tables(data, n, prose)))
    a("</section>\n")
    # 5b. housing age (after rental buildings, as in the brief's order)
    a(age_section(data, n, prose, view, age_note))
    # 5b2. inspector citations (after housing age and its comparison; T13o)
    a(citations_section(data, n, prose, view))
    # 5c. ordinance points (after housing age; the owner's section, her answers of 2026-11-26)
    pts = points_section(data, n, prose, view)
    if FLOOR_NOTE_PRINTS:  # her note, print only, the last line of page 3 (inside the last printed section)
        if not pts.endswith("</section>\n"):
            raise ValueError("the ordinance section must end the printout")
        pts = (pts[:-len("</section>\n")] + part_sources(prose) + closing_paragraph(prose)
               + '<p class="print-only">%s</p>\n</section>\n' % prose("floor-note"))
    a(pts)
    # 6. how to use this page
    a('<div class="cols">\n<section class="how-sec" aria-labelledby="how"><h2 id="how">How to use this page</h2>\n%s\n</section>\n'
      % how_list(prose))
    # 7. methods and sources
    a('<section class="methods" aria-labelledby="methods"><h2 id="methods">Methods and sources</h2>\n')
    a('<dl><div><dt>Complaints</dt><dd>calendar 2025</dd></div><div><dt>Data snapshot</dt><dd>%s</dd></div>'
      '<div><dt>Analysis run</dt><dd>%s</dd></div></dl>\n' % (e(pv["snapshot_date"]), e(pv["run_date"])))
    a('<p class="no-print">%s</p>\n' % prose("method-result"))
    a('<p class="no-print">%s</p>\n' % prose("floor-note"))  # her note on screen (T13t)
    a('<p class="no-print">%s</p>\n' % prose("method-lots"))
    a('<p class="no-print">%s %s</p>\n' % (prose("method-wards"), prose("method-split")))
    # Printed: only the first two limits (the coordinator's print rule, 2026-11-22).
    a('<div class="print-block"><h3 id="limits">Limits</h3><ul>%s</ul></div>\n' % "".join(
        '<li%s>%s</li>' % ("" if k in PRINTED_LIMITS else ' class="no-print"', prose(k))
        for k in ("limit-1", "limit-2", "limit-3", "limit-4")))
    a('<div class="print-block"><h3 id="data-sources">Data sources</h3><ol aria-labelledby="data-sources">%s</ol></div>\n'
      % "".join('<li%s>%s</li>' % (' class="no-print"' if k in PART_SOURCES else "", prose(k)) for k in SOURCES))
    a('<p class="no-print">Analysis engine commit <code>%s</code></p>\n' % e(pv["engine_commit"]))
    a('<p>Page link: <span class="page-link">%s%s</span></p>\n' % (e(link), ward_anchors(data, n)))
    # Print only, the foot of page 1 (the owner's words of 2026-11-22): display:none on screen, so not read out.
    a('<p class="print-only">%s</p>\n' % P1_FOOT)
    a("</section>\n</div>\n")
    # 8. the council-scope views (T16): screen only, one line, just before the Print button
    a(ONE_PAGER_LINK)
    # 9. print
    a('<p class="actions" id="actions" hidden><button type="button" class="btn" id="print-button">Print</button></p>\n')
    a("</main>\n")
    a(ward_css)
    a("<script>%s</script>\n</body>\n</html>\n" % script)

    expected = (set(blocks) - {"headline-" + k for k in SENTENCES if k != sentence} - set(HWC_BLOCKS)
                - {HWC_LINK_BLOCK} - set(FRONT_BLOCKS))
    if any(blocks[k]["kind"] == "draft" for k in prose.used):
        raise ValueError("a draft block on a district page")
    if not age_note:
        expected.discard("age-note")
    used = set(prose.used)
    if not wider:  # View drops the wider-count text; only the main-count blocks reach the page
        expected -= set(WIDER_ONLY_BLOCKS)
        used -= set(WIDER_ONLY_BLOCKS)
    if used != expected:
        raise ValueError("prose blocks used and expected differ: %s" % ", ".join(sorted(used ^ expected)))
    page = "".join(p)
    if FLOOR_NOTE_PRINTS:  # her closing paragraph and her note end the ordinance section, once (T13ad)
        close = '<p class="print-only pts-close"><strong>%s</strong> %s</p>\n<p class="print-only">%s</p>\n</section>\n' % (
            html.escape(CLOSE_LEAD, quote=False), html.escape(WITHIN_LINE, quote=False),
            html.escape(prose.blocks["floor-note"]["text"], quote=False))
        if page.count(close) != 1 or page.count('class="print-only pts-close"') != 1:
            raise ValueError("her closing paragraph must stand once, straight before her note at the end of the printout")
    check_held_terms(page, points_fragments({k: b["text"] for k, b in blocks.items()}))
    return checked(page, prose, labels)


def render_index(data, blocks, labels=None):
    prose = Prose(blocks)
    p = [head("Council districts | RateMyPlace", None, extra_css=NAV_CSS + FRONT_CSS)]
    a = p.append
    a(site_header("%s/districts" % SITE))
    a(site_nav("index.html"))
    a('<main id="main" class="wrap">\n<p class="eyebrow">Housing complaints</p>\n<h1>Council districts</h1>\n')
    a(district_picker(None, ""))
    a(front_door(prose))
    a("</main>\n</body>\n</html>\n")
    if prose.used != set(FRONT_BLOCKS):
        raise ValueError("the picker page holds other text")
    page = checked("".join(p), prose, labels)
    check_held_terms(page, front_fragments({k: b["text"] for k, b in blocks.items()}))
    return page


def render_how_to(blocks, labels=None):
    """The owner's "How to use this page" text on its own, to attach: one printed page."""
    prose = Prose(blocks)
    link = "%s/districts" % SITE
    p = [head("How to use this page | RateMyPlace", None, extra_css=NAV_CSS)]
    a = p.append
    a(site_header(link))
    a(site_nav())
    a('<main id="main" class="wrap how-file">\n<h1>How to use this page</h1>\n%s\n' % how_list(prose))
    a('<p>Page link: <span class="page-link">%s</span></p>\n</main>\n</body>\n</html>\n' % e(link))
    if prose.used != set(HOW_STEPS):
        raise ValueError("the how-to file holds other text")
    page = "".join(p)
    check_held_terms(page, how_fragments({k: b["text"] for k, b in blocks.items()}))
    return checked(page, prose, labels)


# ---------------------------------------------------------------- how we counted (T15, a draft page)

# The page that says what the headline's middle sentence means and lists every way of counting behind it.
# Its own words are drafts (Kind: draft in prose-districts.md) until the owner rewrites them; the opening
# paragraph is her approved why-counted text, unchanged.
HWC_FILE = "how-we-counted.html"
HWC_LINK_OPEN = '<a class="hwc" href="../%s">' % HWC_FILE
# The words of each approved middle sentence that carry the link (the words themselves are unchanged).
HWC_LINKS = {"higher_all": "every way we counted", "higher_almost": "almost every way we counted",
             "lower_all": "every way we counted", "lower_almost": "almost every way we counted",
             "mixed": "how we counted"}
# The one-change rows, grouped in plain terms: the run's order, except that 2026 so far (last in the run)
# sits with the other years. Every row of the data but the baseline must be listed exactly once; the build
# refuses otherwise.
HWC_GROUPS = (
    ("Which complaints count", ("P2", "P3", "P4", "P5")),
    ("How complaints are counted", ("C2", "C3")),
    ("What we divide by", ("D2", "D4")),
    ("Which owners and building sizes", ("O2", "O3", "O2-D4", "O3-D4", "O4a", "O4b", "O4c", "O4d")),
    ("Which year", ("Y2023", "Y2024", "Y2026p (descriptive)")),
    ("How addresses and records are matched", ("Q1", "Q2", "Q3")),
)
# The rows whose sentences say they change two things; the data's choices_changed must agree.
HWC_TWO_CHANGES = ("C3", "O2-D4", "O3-D4")
HWC_PART_YEAR = "Y2026p (descriptive)"
HWC_NOT_RUN = ["D3"]  # hwc-not-run names the rental registry, which is D3


def hwc_row_block(label):
    return "hwc-" + label.replace(" (descriptive)", "").lower()


HWC_TEXT_BLOCKS = ("hwc-intro", "hwc-same-row", "hwc-every", "hwc-almost", "hwc-mixed", "hwc-ties", "hwc-hidden",
                   "hwc-checked", "hwc-list-intro", "hwc-not-run")
HWC_BLOCKS = HWC_TEXT_BLOCKS + tuple(hwc_row_block(x) for _, labels in HWC_GROUPS for x in labels)
# The views' link to the page, its text (her answer of 2026-12-04, T15 round 2). Since T17 the picker page and
# the how-to file reach the page through the navigation bar instead.
HWC_LINK_BLOCK = "hwc-link"


# ---------------------------------------------------------------- navigation (T17, her brief of 2026-12-06)

# The one navigation bar for all 16 pages under /districts: her seven items, in her order and her words. Each
# builder (this file, build_trash.py, build_views.py) calls site_nav(); nothing else draws the bar. carry: from
# a district page the link takes #district-N with it, so the page opens at that district where it can, and
# shows a link back to it (the picker is the way to every district, so it carries none).
NAV_ITEMS = (("index.html", "Council districts", False),
             ("trash-and-snow.html", "Trash and snow", True),
             ("what-the-list-would-count.html", "What the list would count", True),
             ("ward-map.html", "Ward map", True),
             ("complaint-types.html", "Complaint types", True),
             ("heat-by-month.html", "Heat by month", True),
             (HWC_FILE, "How we counted", True))
NAV_MENU = "Menu"
NAV_LABEL = "Council district pages"
# Screen only (the class no-print, and its own print rule). Wide screens show the row; narrow ones a <details>
# menu, which opens and closes with scripts off. Only one of the two is ever displayed, so a screen reader or
# the Tab key meets the links once.
NAV_CSS = (
    "nav.sitenav{border-bottom:1px solid var(--line);background:var(--paper)}"
    "nav.sitenav ul{list-style:none;margin:0;padding:0}"
    # the row is pulled out by its items' padding, so the first item's words line up with the page's edge and the
    # seven fit on one row at the page's width (880px)
    "nav.sitenav .nav-wide{display:flex;flex-wrap:wrap;margin:0 -5px;padding:6px 0}"
    "nav.sitenav a{display:inline-block;padding:6px 5px;border-radius:var(--radius-input);color:var(--ink-2);"
    "text-decoration:none;font-size:14px;font-weight:500;line-height:1.3}"
    "nav.sitenav a:hover{background:var(--surface);color:var(--teal-deep);text-decoration:underline}"
    "nav.sitenav a[aria-current=\"page\"]{background:var(--teal);color:#fff;font-weight:600}"
    "nav.sitenav a[aria-current=\"page\"]:hover{background:var(--teal-deep);color:#fff}"
    "nav.sitenav .nav-narrow{display:none}"
    "nav.sitenav summary{cursor:pointer;padding:10px 0;font-weight:600;color:var(--ink)}"
    "@media (max-width:760px){nav.sitenav .nav-wide{display:none}nav.sitenav .nav-narrow{display:block}"
    "nav.sitenav .nav-wide{margin:0}nav.sitenav .nav-narrow ul{padding:0 0 8px}"
    "nav.sitenav .nav-narrow a{display:block;padding:10px 12px;font-size:16px}}"
    "@media print{nav.sitenav{display:none!important}}"
)


def site_nav(current=None, prefix="", district=None):
    """The navigation bar. current: the file of the page it is on, marked with aria-current="page" (None on a
    district page, whose own District menu marks it); prefix: "../" from a district page; district: its number."""
    items = []
    for f, text, carry in NAV_ITEMS:
        href = prefix + f + ("#district-%d" % district if district and carry else "")
        cur = ' aria-current="page"' if f == current else ""
        items.append('<li><a href="%s"%s>%s</a></li>' % (href, cur, e(text)))
    lis = "".join(items)
    return ('<nav class="sitenav no-print" aria-label="%s"><div class="wrap"><ul class="nav-wide">%s</ul>'
            '<details class="nav-narrow"><summary>%s</summary><ul>%s</ul></details></div></nav>\n'
            % (e(NAV_LABEL), lis, e(NAV_MENU), lis))


# Her item 3: on every view, once a district is set, a link back to its page. Set means the address ends in
# #district-N (a link from a district page), or, on the two views with district buttons, a button was pressed
# (their script marks <body data-d>). With scripts off the address alone sets it; with no district set
# nothing shows, and the bar's first item leads to every district. A view with a section per district puts
# each district's link in its own section, under its heading, where the address lands; the others put all
# nine at the top of the page.
BACK_TEXT = "Back to District {n}"
BACK_CSS = (".back-d{display:none;margin:12px 0}"
            + "".join("body:not([data-d]):has(#district-%d:target) .bk-%d,body[data-d=\"district-%d\"] .bk-%d"
                      "{display:block}" % (n, n, n, n) for n in DISTRICTS))


def back_link(n, prefix="", note=None, target=False):
    """District n's link back, shown only when n is set. target: the page has no element of its own with the id
    district-n, so an empty one is added for the address to point at; hidden, so it has no box and the page opens
    at its top. note: a label shown before the link (the ward map's)."""
    return '<p class="back-d bk-%d no-print">%s%s<a href="%s%d/index.html">%s</a></p>\n' % (
        n, '<span id="district-%d" hidden></span>' % n if target else "", e(note.format(n=n)) + " " if note else "",
        prefix, n, e(BACK_TEXT.format(n=n)))


def back_links(prefix="", note=None, targets=False):
    """All nine links back, for the top of a page without a section per district."""
    return "".join(back_link(n, prefix, note, targets) for n in DISTRICTS)


# The district page's own link to its one-pager, one click away (T16's line, without the two view links the
# bar now carries).
ONE_PAGER_LINK = '<p class="no-print"><a href="one-pager.pdf">Download one-pager</a></p>\n'

# Her item 2: the picker page as the front door. Under the nine district buttons, every view with one sentence
# (Kind: draft, hers to edit), then the nine one-pagers. Screen only, so the picker's printout is unchanged.
FRONT_VIEWS = (("trash-and-snow.html", "front-trash"), ("what-the-list-would-count.html", "front-list"),
               ("ward-map.html", "front-ward-map"), ("complaint-types.html", "front-types"),
               ("heat-by-month.html", "front-heat"), (HWC_FILE, "front-hwc"))
FRONT_BLOCKS = tuple(k for _, k in FRONT_VIEWS) + ("front-one-pagers",)
FRONT_VIEWS_HEADING = "More views"
FRONT_ONE_PAGERS_HEADING = "One-page summaries"
FRONT_CSS = ("ul.front-list{list-style:none;margin:0 0 12px;padding:0;max-width:70ch}"
             "ul.front-list li{padding:8px 0;border-bottom:1px solid var(--line)}"
             "ul.front-list a{display:block;font-weight:600}")


def front_door(prose):
    names = {f: t for f, t, _ in NAV_ITEMS}
    out = ['<section class="front no-print" aria-labelledby="front-views"><h2 id="front-views">%s</h2>\n'
           % e(FRONT_VIEWS_HEADING)]
    out.append('<ul class="front-list">%s</ul>\n' % "".join(
        '<li><a href="%s">%s</a>%s</li>' % (f, e(names[f]), prose(k)) for f, k in FRONT_VIEWS))
    out.append('<h2 id="front-one-pagers">%s</h2>\n<p>%s</p>\n' % (e(FRONT_ONE_PAGERS_HEADING),
                                                                  prose("front-one-pagers")))
    out.append('<ul class="pick">%s</ul>\n</section>\n' % "".join(
        '<li><a href="%d/one-pager.pdf">District %d</a></li>' % (n, n) for n in DISTRICTS))
    return "".join(out)

# The page's own styles (kept out of CSS, which the picker and the how-to file share).
HWC_CSS = ("ul.hwc-terms{margin:0 0 12px;padding-left:22px;max-width:70ch}ul.hwc-terms li{margin-bottom:6px}"
           "dl.ways{margin:0 0 12px;max-width:70ch}"
           "dl.ways div{padding:6px 0;border-bottom:1px solid var(--line)}"
           "dl.ways dt{font-weight:600}dl.ways dd{margin:0;color:var(--ink-2)}"
           "@media print{ul.hwc-terms,dl.ways{max-width:none}ul.hwc-terms{margin:0 0 3px}ul.hwc-terms li{margin-bottom:1px}"
           "dl.ways{margin:0 0 3px}dl.ways div{padding:1px 0;break-inside:avoid}"
           "dl.ways dt{display:inline}dl.ways dt::after{content:\": \"}dl.ways dd{display:inline;color:var(--ink)}}")


def counted_link(text, sentence):
    """The approved middle sentence (escaped) with its counting words linked to the how-we-counted page.
    Only a link is added: the words are the approved words, once each."""
    phrase = html.escape(HWC_LINKS[sentence], quote=False)
    if text.count(phrase) != 1:
        raise ValueError("the headline's counting words must occur once: " + sentence)
    return text.replace(phrase, HWC_LINK_OPEN + phrase + "</a>")


def check_counted_facts(data):
    """What the how-we-counted page states, checked against the data. Refuses on any difference."""
    rows = data["one_change"]["rows"]
    listed = [x for _, g in HWC_GROUPS for x in g]
    if rows[0]["label"] != "BASE" or len(set(listed)) != len(listed) or sorted(r["label"] for r in rows[1:]) != sorted(listed):
        raise ValueError("the how-we-counted list differs from the one-change rows")
    if data["one_change"]["not_run"] != HWC_NOT_RUN:
        raise ValueError("the way that was not run is not the rental registry")
    if sorted(r["label"] for r in rows if r["choices_changed"] == 2) != sorted(HWC_TWO_CHANGES):
        raise ValueError("the rows that change two things differ from the page's")
    if any(r["choices_changed"] not in (1, 2) for r in rows[1:]):
        raise ValueError("a one-change row changes no thing or more than two")
    if [r["label"] for r in rows if r["part_year"]] != [HWC_PART_YEAR]:
        raise ValueError("the part-year row is not 2026 so far")
    if MIN_COMPLAINTS != 20:
        raise ValueError("the page says 20 complaints")
    for r in rows[1:]:
        for d in r["districts"]:
            if not d.get("hidden") and d["rate"] == r["boston_rate"]:
                raise ValueError("a district's rate equals Boston's: the page says none did")
    for n in DISTRICTS:  # the four definitions agree, as the page says
        headline_sentence(data, n)


def render_how_counted(data, blocks, labels=None):
    """What the headline's middle sentence means, and every way of counting behind it (T15, draft)."""
    check_counted_facts(data)
    prose = Prose(blocks)
    rows = {r["label"]: r for r in data["one_change"]["rows"]}
    link = "%s/districts/how-we-counted" % SITE
    p = [head("How we counted | RateMyPlace", None, extra_css=HWC_CSS + NAV_CSS + BACK_CSS)]
    a = p.append
    a(site_header(link))
    a(site_nav(HWC_FILE))
    a('<main id="main" class="wrap">\n')
    a(back_links("", targets=True))
    a(district_picker(None, ""))
    a('<p class="eyebrow">Council districts</p>\n<h1>How we counted</h1>\n')
    why = prose("why-counted")
    title = "Why we counted more than one way."
    if not why.startswith(title):
        raise ValueError("the why-counted text must open with its title sentence")
    a('<p class="why"><strong>%s</strong>%s</p>\n' % (title, why[len(title):]))
    a("<p>%s</p>\n" % prose("hwc-intro"))
    a('<h2 id="headline">What the headline means</h2>\n')
    a("<p>%s</p>\n" % prose("hwc-same-row"))
    a('<ul class="hwc-terms">%s</ul>\n' % "".join("<li>%s</li>" % prose(k) for k in ("hwc-every", "hwc-almost", "hwc-mixed")))
    for k in ("hwc-ties", "hwc-hidden", "hwc-checked"):
        a("<p>%s</p>\n" % prose(k))
    a('<h2 id="ways">The ways we counted</h2>\n')
    a("<p>%s</p>\n" % prose("hwc-list-intro", ways=len(rows) - 1))
    for i, (group, labels_) in enumerate(HWC_GROUPS):
        a('<h3 id="ways-%d">%s</h3>\n<dl class="ways">%s</dl>\n' % (i + 1, e(group), "".join(
            "<div><dt>%s</dt><dd>%s</dd></div>" % (e(rows[x]["name"]), prose(hwc_row_block(x))) for x in labels_)))
    a("<p>%s</p>\n" % prose("hwc-not-run"))
    a('<p>Page link: <span class="page-link">%s</span></p>\n</main>\n</body>\n</html>\n' % e(link))
    if prose.used != set(HWC_BLOCKS) | {"why-counted"}:
        raise ValueError("the how-we-counted page holds other text, or leaves a block out")
    page = "".join(p)
    check_held_terms(page, [])
    return checked(page, prose, labels)


def checked(page, prose, labels):
    """The page, after checking that every visible label is listed (labels: text -> source;
    None reads the list in this folder's prose-districts.md)."""
    if labels is None:
        labels = read_labels(os.path.join(HERE, PROSE))
    check_labels(page, prose.outputs, label_patterns(labels))
    return page


def render_all(data, blocks, wider=WIDER_COUNT_ENABLED, labels=None, age_note=AGE_NOTE_ENABLED):
    """path relative to dist/districts -> page text."""
    pages = {"index.html": render_index(data, blocks, labels), "how-to-use.html": render_how_to(blocks, labels),
             HWC_FILE: render_how_counted(data, blocks, labels)}
    for n in DISTRICTS:
        pages["%d/index.html" % n] = render_district(data, blocks, n, wider, labels, age_note)
    return pages


def main(root=HERE, wider=WIDER_COUNT_ENABLED, age_note=AGE_NOTE_ENABLED):
    with open(os.path.join(root, DATA), encoding="utf-8") as f:
        data = json.load(f)
    blocks = read_prose(os.path.join(root, PROSE))
    pages = render_all(data, blocks, wider, read_labels(os.path.join(root, PROSE)), age_note)
    fonts = {}
    for name, pin in sorted(FONT_FILES.items()):
        with open(os.path.join(root, FONT_DIR, name), "rb") as f:
            fonts[name] = f.read()
        if hashlib.sha256(fonts[name]).hexdigest() != pin:
            raise ValueError("a font file does not match its pinned SHA-256: " + name)
    out_dir = os.path.join(root, OUT_DIR)
    os.makedirs(os.path.join(out_dir, FONT_DIR), exist_ok=True)
    for name, raw in fonts.items():
        with open(os.path.join(out_dir, FONT_DIR, name), "wb") as f:
            f.write(raw)
    for rel, text in pages.items():
        path = os.path.join(out_dir, *rel.split("/"))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
    return out_dir


if __name__ == "__main__":
    print("Wrote " + main())
    sys.exit(0)
