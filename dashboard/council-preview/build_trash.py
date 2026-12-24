"""Build the two trash and snow pages from data/trash.json, data/trash-wards.json and prose-trash.md.

    python -I -B build_trash.py

Writes dist/districts/trash-and-snow.html (the "Trash and snow" view) and
dist/districts/what-the-list-would-count.html (the scenario tool), beside the district pages that
build_districts.py writes; their fonts/ folder is the district pages' own, so build the district pages
first. Copy the two files byte for byte into public/districts/.

The data files are aggregates only, made in the private folder from the verified trash and snow check
of 2026-12-04 (precompute.py there): ticket-line counts by code and area, Boston-wide unpaid dollars by
code, owner counts, and the scenario table (owners with unpaid fines over $1,000 for each of the 4,096
subsets of the 12 codes, added up per owner and per building). Nothing per owner, lot, address or ticket.
This build checks the files' arithmetic and refuses anything else.

Design, fonts, content security policy and print rules are the district pages' own (build_districts.py,
imported and unchanged). Every visible string is a block of prose-trash.md or one of its labels; the
build refuses any other. Standard library only. No network, no clock, no randomness.
"""

import html
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import build_districts as bd  # noqa: E402

DATA = os.path.join("data", "trash.json")
WARDS = os.path.join("data", "trash-wards.json")
PROSE = "prose-trash.md"
OUT_DIR = bd.OUT_DIR
TS_FILE = "trash-and-snow.html"
WL_FILE = "what-the-list-would-count.html"
LOOKBACK = ["2025-11-17", "2026-11-17"]
SNAPSHOT = "2026-11-17"

CODES = ("1", "2", "3", "15a", "15b", "15c", "15d", "16a", "16b", "17a", "17b", "17c")
ALL = (1 << len(CODES)) - 1
# The brief's three groups: key, heading, short name, codes.
GROUPS = (
    ("storage", "Improper storage (codes 1 and 2)", "Improper storage", ("1", "2")),
    ("overfilled", "Overfilled barrel or dumpster (code 3)", "Overfilled barrel or dumpster", ("3",)),
    ("snow", "Snow (codes 15, 16 and 17)", "Snow", CODES[3:]),
)
# Each code in plain words (the ticket file's own descriptions, see prose-trash.md "Labels").
MEANING = {
    "1": "Trash stored the wrong way, residential property",
    "2": "Trash stored the wrong way, commercial property",
    "3": "Barrel or dumpster overfilled",
    "15a": "Snow not removed, private property", "15b": "Snow not removed, private property",
    "15c": "Snow not removed, private property", "15d": "Snow not removed, private property",
    "16a": "Snow not removed, non-residential property", "16b": "Snow not removed, non-residential property",
    "17a": "Sidewalk not cleared of snow", "17b": "Sidewalk not cleared of snow", "17c": "Sidewalk not cleared of snow",
}
# The fine for one ticket line of each code (every line of a code carries the same amount in the ticket file).
# The build refuses data whose Boston-wide dollars are not this fine times the lines.
FINE = {"1": 25, "2": 50, "3": 100, "15a": 50, "15b": 100, "15c": 100, "15d": 150, "16a": 150, "16b": 200,
        "17a": 50, "17b": 100, "17c": 200}

# The brief's small-numbers rule for the new views: never hidden; under 20 carries the flag.
FEW = 20
FEW_TEXT = "based on few cases"

# The breakdown table: row label, the codes taken out, indented under the row before.
DROP_ROWS = (
    ("None (every code counted)", (), False),
    ("Improper storage, codes 1 and 2", ("1", "2"), False),
    ("Code 1 only", ("1",), True),
    ("Code 2 only", ("2",), True),
    ("Overfilled barrel or dumpster, code 3", ("3",), False),
    ("All trash, codes 1, 2 and 3", ("1", "2", "3"), False),
    ("Snow, codes 15, 16 and 17", CODES[3:], False),
    ("Code 17a only", ("17a",), True),
    ("All 12 trash and snow codes", CODES, False),
)
# The scenario tool's starting points (the coordinator: all, minus each group, minus all).
PRESETS = (
    ("All 12 codes, as written", ()),
    ("All but improper storage (codes 1 and 2)", ("1", "2")),
    ("All but overfilled barrel or dumpster (code 3)", ("3",)),
    ("All but snow (codes 15, 16 and 17)", CODES[3:]),
    ("None of the 12 codes", CODES),
)

SOURCES = ("source-10", "source-2", "source-3", "source-6", "source-7")
WL_SOURCES = ("source-10", "source-2", "source-3")
# No link to How we counted on these two pages (fix round F4, 2026-12-04): that page explains the complaint
# counts and never mentions tickets or owner points; the owner's rule links it only where a page uses those
# counts. These pages carry their own notes on the numbers.


# ---------------------------------------------------------------- inputs

LABEL_RE = re.compile(r"^- `(.+)`: (.+)$")


def read_labels(path):
    """The "Labels" part of prose-trash.md: label text -> source."""
    labels, on = {}, False
    with open(path, encoding="utf-8") as f:
        for line in f.read().splitlines():
            if line.startswith("## "):
                on = line.strip() == "## Labels"
                continue
            m = LABEL_RE.match(line) if on else None
            if m:
                if m.group(1) in labels:
                    raise ValueError("duplicate label: " + m.group(1))
                labels[m.group(1)] = m.group(2).strip()
    if not labels:
        raise ValueError("no labels listed")
    return labels


def mask_of(codes):
    return sum(1 << CODES.index(c) for c in codes)


def scenario(data, mode, removed=()):
    return data["scenario"][mode][ALL & ~mask_of(removed)]


def check_data(data, wards):
    """The two files' arithmetic and shape. Refuses anything unexpected."""
    if list(data) != ["provenance", "lookback", "codes", "groups", "tickets", "ward_pieces", "citywide_unpaid_dollars",
                      "owners", "scenario"]:
        raise ValueError("trash.json holds other keys")
    if data["lookback"] != LOOKBACK or wards["lookback"] != LOOKBACK:
        raise ValueError("the lookback is not November 17, 2025 to November 17, 2026")
    if data["provenance"]["snapshot_date"] != SNAPSHOT:
        raise ValueError("the snapshot date differs")
    if tuple(data["codes"]) != CODES or tuple(wards["codes"]) != CODES:
        raise ValueError("the codes differ from the 12 trash and snow codes")
    if {k: tuple(v) for k, v in data["groups"].items()} != {k: c for k, _, _, c in GROUPS}:
        raise ValueError("the groups differ from the brief's three")
    t = data["tickets"]
    if list(t["districts"]) != [str(n) for n in bd.DISTRICTS]:
        raise ValueError("districts missing or out of order")
    for c in CODES:
        if sum(t["districts"][d][c] for d in t["districts"]) + t["no_district"][c] != t["boston"][c]:
            raise ValueError("district counts do not add up to Boston's for code " + c)
        if data["citywide_unpaid_dollars"][c] != FINE[c] * t["boston"][c]:
            raise ValueError("Boston's unpaid dollars are not the fine times the lines for code " + c)
    pieces = data["ward_pieces"]
    if list(pieces) != [str(n) for n in bd.DISTRICTS]:
        raise ValueError("ward pieces missing or out of order")
    ward_sum = {}
    for d, ps in pieces.items():
        if [p["ward"] for p in ps] != sorted(p["ward"] for p in ps):
            raise ValueError("wards out of order in District " + d)
        if sum(p["tickets"] for p in ps) != sum(t["districts"][d].values()):
            raise ValueError("the wards of District %s do not add up to the district" % d)
        for p in ps:
            if set(p) != {"ward", "tickets", "by_group", "whole"} or sum(p["by_group"].values()) != p["tickets"]:
                raise ValueError("a ward piece's groups do not add up")
            ward_sum[str(p["ward"])] = ward_sum.get(str(p["ward"]), 0) + p["tickets"]
    if set(wards) != {"lookback", "codes", "wards", "unmatched_tickets"}:
        raise ValueError("trash-wards.json holds other keys")
    if {w: v["tickets"] for w, v in wards["wards"].items()} != ward_sum:
        raise ValueError("trash-wards.json differs from the ward pieces")
    if any(set(v) != {"tickets"} for v in wards["wards"].values()):
        raise ValueError("trash-wards.json holds more than ticket counts")
    if sum(ward_sum.values()) + wards["unmatched_tickets"] != sum(t["boston"].values()):
        raise ValueError("the wards and the unmatched lines do not add up to Boston's")
    if wards["unmatched_tickets"] != sum(t["no_district"].values()):
        raise ValueError("the unmatched lines differ from the lines with no district")
    s = data["scenario"]
    if s["bit_order"] != list(CODES):
        raise ValueError("the scenario table's bit order differs")
    for mode in ("per_owner", "per_building"):
        tab = s[mode]
        if len(tab) != ALL + 1 or not all(isinstance(x, int) and not isinstance(x, bool) and x >= 0 for x in tab):
            raise ValueError("the scenario table is not 4,096 whole numbers")
        for m in range(ALL + 1):  # taking a code out never adds an owner
            for i in range(len(CODES)):
                if m >> i & 1 and tab[m] < tab[m & ~(1 << i)]:
                    raise ValueError("the scenario table is not monotone")
    o = data["owners"]
    if (s["per_owner"][ALL], s["per_owner"][0]) != (o["base"], o["after_all_12"]):
        raise ValueError("the owner counts differ from the scenario table")
    if o["merged_duplicates"]["base"] > o["base"]:
        raise ValueError("merging duplicates added owners")


# ---------------------------------------------------------------- formatting

def few(n):
    """A count, never hidden: under 20 it carries the flag."""
    return bd.n0(n) + (' <span class="few">%s</span>' % FEW_TEXT if n < FEW else "")


def num_td(n):
    return '<td class="n">%s</td>' % few(n)


def dollars(x):
    if x != int(x):
        raise ValueError("a dollar amount with cents")
    return "$" + bd.n0(x)


def group_sum(counts, codes):
    return sum(counts[c] for c in codes)


# ---------------------------------------------------------------- trash and snow

def codes_table(data):
    """Boston as a whole: code, meaning, fine, unpaid lines and their amount (citywide dollars only)."""
    t, usd = data["tickets"]["boston"], data["citywide_unpaid_dollars"]
    rows = []
    for key, head, _, codes in GROUPS:
        rows.append('<tr class="grp-row"><th scope="rowgroup" colspan="5">%s</th></tr>' % bd.e(head))
        for c in codes:
            rows.append('<tr><th scope="row">%s</th><td>%s</td><td class="n">%s</td>%s<td class="n">%s</td></tr>'
                        % (c, bd.e(MEANING[c]), dollars(FINE[c]), num_td(t[c]), dollars(usd[c])))
    rows.append('<tr class="total"><th scope="row" colspan="3">All 12 codes</th>%s<td class="n">%s</td></tr>'
                % (num_td(sum(t.values())), dollars(sum(usd.values()))))
    head = ('<thead><tr><th scope="col">Code</th><th scope="col">What it means</th><th scope="col" class="n">Fine per line</th>'
            '<th scope="col" class="n">Unpaid lines</th><th scope="col" class="n">Unpaid amount</th></tr></thead>')
    return head, "<tbody>%s</tbody>" % "".join(rows)


def districts_table(data):
    """Unpaid lines by group, the nine districts side by side in order 1 to 9, then not placed and Boston. No dollars."""
    t = data["tickets"]
    cols = [t["districts"][str(n)] for n in bd.DISTRICTS] + [t["no_district"], t["boston"]]
    rows = []
    for _, _, name, codes in GROUPS:
        rows.append('<tr><th scope="row">%s</th>%s</tr>' % (bd.e(name), "".join(num_td(group_sum(c, codes)) for c in cols)))
    rows.append('<tr class="total"><th scope="row">All 12 codes</th>%s</tr>'
                % "".join(num_td(group_sum(c, CODES)) for c in cols))
    head = ('<thead><tr><th scope="col">Group</th>%s<th scope="col" class="n">Not placed</th>'
            '<th scope="col" class="n">Boston</th></tr></thead>'
            % "".join('<th scope="col" class="n">District %d</th>' % n for n in bd.DISTRICTS))
    return head, "<tbody>%s</tbody>" % "".join(rows)


def district_codes_table(data, n):
    t = data["tickets"]
    dc, bc = t["districts"][str(n)], t["boston"]
    rows = []
    for _, head, _, codes in GROUPS:
        rows.append('<tr class="grp-row"><th scope="rowgroup" colspan="4">%s</th></tr>' % bd.e(head))
        for c in codes:
            rows.append('<tr><th scope="row">%s</th><td class="what">%s</td>%s%s</tr>' % (c, bd.e(MEANING[c]), num_td(dc[c]), num_td(bc[c])))
    rows.append('<tr class="total"><th scope="row" colspan="2">All 12 codes</th>%s%s</tr>'
                % (num_td(sum(dc.values())), num_td(sum(bc.values()))))
    head = ('<thead><tr><th scope="col">Code</th><th scope="col">What it means</th>'
            '<th scope="col" class="n">District %d</th><th scope="col" class="n">Boston</th></tr></thead>' % n)
    return head, "<tbody>%s</tbody>" % "".join(rows)


def ward_table(data, n):
    rows = []
    for p in data["ward_pieces"][str(n)]:
        label = "Ward %d (%s)" % (p["ward"], "whole ward" if p["whole"] else "piece")
        rows.append('<tr><th scope="row">%s</th>%s%s</tr>' % (
            label, "".join(num_td(p["by_group"][k]) for k, _, _, _ in GROUPS), num_td(p["tickets"])))
    head = ('<thead><tr><th scope="col">Ward</th>%s<th scope="col" class="n">All 12 codes</th></tr></thead>'
            % "".join('<th scope="col" class="n">%s</th>' % bd.e(name) for _, _, name, _ in GROUPS))
    return head, "<tbody>%s</tbody>" % "".join(rows)


def drop_table(data):
    base = scenario(data, "per_owner")
    rows = []
    for label, removed, sub in DROP_ROWS:
        left = scenario(data, "per_owner", removed)
        lost = "<td></td>" if not removed else num_td(base - left)
        rows.append('<tr%s><th scope="row">%s</th>%s%s</tr>' % (' class="sub"' if sub else "", bd.e(label), lost, num_td(left)))
    head = ('<thead><tr><th scope="col">Codes taken out</th><th scope="col" class="n">Owners no longer over $1,000</th>'
            '<th scope="col" class="n">Owners still over $1,000</th></tr></thead>')
    return head, "<tbody>%s</tbody>" % "".join(rows)


def picker():
    items = ['<li><a href="#citywide">Citywide</a></li>']
    items += ['<li><a href="#district-%d">District %d</a></li>' % (n, n) for n in bd.DISTRICTS]
    return ('<nav class="pick" aria-labelledby="pick-d"><p class="pick-h" id="pick-d">Council district</p>'
            '<ul class="pick">%s</ul></nav>\n' % "".join(items))


CUR = "background:var(--teal);border-color:var(--teal);color:#fff;font-weight:600"
# The "based on few cases" pill, on screen and in print: one definition for all five council-scope views (the two
# pages here and build_views.py's three, which import these; T16 integration).
FEW_CSS = (".few{display:inline-block;margin-left:6px;padding:0 6px;border:1px solid #fcd34d;background:var(--warn-wash);"
           "color:var(--warn);border-radius:999px;font-size:12px;font-weight:600;line-height:1.5;white-space:nowrap;"
           "font-variant-numeric:normal}"
           "td .few{display:block;width:fit-content;max-width:7.5em;margin:2px 0 0 auto;white-space:normal;text-align:center;"
           "font-size:11px;line-height:1.2;padding:1px 6px;border-radius:8px}")
FEW_PRINT_CSS = (".few{font-size:7pt;padding:0 3px;margin-left:3px;border-color:var(--warn)}"
                 "td .few{display:inline-block;font-size:6.5pt;padding:0 3px;margin:0 0 0 3px;white-space:nowrap;"
                 "border-radius:999px;line-height:1.3}")
TS_CSS = ((".lead{font-size:18px;line-height:1.5;max-width:68ch}" + FEW_CSS +
          "#ts-districts{min-width:760px}#ts-codes{min-width:540px}td.what{min-width:8em}"
          "tr.grp-row th{background:var(--paper);font-weight:600;color:var(--ink-2);padding-left:6px}"
          "tr.sub th{padding-left:18px;font-weight:400}"
          "ul.notes{margin:0 0 12px;padding-left:22px;max-width:70ch}ul.notes li{margin-bottom:6px}"
          ".dview{display:none}.dview:target{display:block}"
          "body:has(.dview:target) #citywide{display:none}"
          "body:not(:has(.dview:target)) ul.pick a[href=\"#citywide\"]{%s}"
          "%s"
          ".pv{display:none}"
          "@media print{.lead{font-size:10pt;line-height:1.3;max-width:none;margin-bottom:3px}" + FEW_PRINT_CSS +
          "ul.notes{max-width:none;margin:0 0 3px}ul.notes li{margin-bottom:1px}"
          "tr.grp-row th{background:none;padding-left:0}tr.sub th{padding-left:8px}"
          "#ts-districts,#ts-codes{min-width:0}"
          "%s}")
          % (CUR, "".join("body:has(#district-%d:target) ul.pick a[href=\"#district-%d\"]{%s}" % (n, n, CUR)
                          for n in bd.DISTRICTS),
             "".join("body:has(#district-%d:target) .pv-%d{display:inline}" % (n, n) for n in bd.DISTRICTS)))


def sources_block(prose, keys):
    return ('<div class="print-block"><h3 id="data-sources">Data sources</h3><ol aria-labelledby="data-sources">%s</ol></div>\n'
            % "".join("<li>%s</li>" % prose(k) for k in keys))


def render_trash(data, wards, blocks, labels):
    check_data(data, wards)
    prose = bd.Prose(blocks)
    t = data["tickets"]
    o = data["owners"]
    link = "%s/districts/trash-and-snow" % bd.SITE
    anchors = "".join('<span class="pv pv-%d">#district-%d</span>' % (n, n) for n in bd.DISTRICTS)
    total, unplaced = sum(t["boston"].values()), sum(t["no_district"].values())
    placed = total - unplaced
    share = "{:.1f}".format(100.0 * placed / total)
    base = scenario(data, "per_owner")

    p = [bd.head("Trash and snow tickets | RateMyPlace", None, extra_css=TS_CSS + bd.NAV_CSS + bd.BACK_CSS)]
    a = p.append
    a(bd.site_header(link, anchors))
    a(bd.site_nav("trash-and-snow.html"))
    a('<main id="main" class="wrap">\n')
    a(picker())
    a('<p class="eyebrow">Council districts</p>\n<h1>Trash and snow tickets</h1>\n')
    a('<p class="lead">%s</p>\n' % prose("ts-intro"))
    a('<p class="label-line">%s</p>\n' % prose("label-rest"))
    # citywide view (shown unless a district is picked)
    a('<section id="citywide" aria-labelledby="what">\n<h2 id="what">What the tickets are</h2>\n')
    a(bd.table_box("ts-codes", prose("ts-codes-caption"), *codes_table(data)))
    a("<p>%s</p>\n" % prose("ts-dollars", dollars=dollars(sum(data["citywide_unpaid_dollars"].values()))))
    a('<h2 id="by-district">By district</h2>\n')
    a(bd.table_box("ts-districts", prose("ts-districts-caption"), *districts_table(data)))
    a('<p class="note">%s</p>\n' % prose("ts-placed", placed=bd.n0(placed), all=bd.n0(total), share=share,
                                         unplaced=bd.n0(unplaced)))
    a("</section>\n")
    # one view per district, in order 1 to 9
    for n in bd.DISTRICTS:
        name = "District %d" % n
        a('<section class="dview" id="district-%d" aria-labelledby="dh-%d">\n<h2 id="dh-%d">%s</h2>\n' % (n, n, n, name))
        a(bd.back_link(n))  # T17: shown when this district is set
        a(bd.table_box("ts-d%d" % n, prose("ts-district-caption", district=name), *district_codes_table(data, n)))
        a('<h3 id="dw-%d">Wards in %s</h3>\n' % (n, name))
        a(bd.table_box("ts-w%d" % n, prose("ts-wards-caption", district=name), *ward_table(data, n)))
        a('<p class="note">%s</p>\n' % prose("ts-placed", placed=bd.n0(placed), all=bd.n0(total), share=share,
                                             unplaced=bd.n0(unplaced)))
        a("</section>\n")
    # Boston as a whole, under every view
    a('<section aria-labelledby="owners"><h2 id="owners">Owners with points for unpaid fines</h2>\n')
    a("<p>%s</p>\n" % prose("ts-owners-intro", base=bd.n0(base), after=bd.n0(o["after_all_12"])))
    a(bd.table_box("ts-drop", prose("ts-drop-caption", base=bd.n0(base)), *drop_table(data)))
    m = o["merged_duplicates"]
    a('<p class="note">%s</p>\n' % prose("ts-merged", merged_base=bd.n0(m["base"]), base=bd.n0(base),
                                         merged_after=bd.n0(m["after_all_12"])))
    a("<p>%s</p>\n" % prose("ts-frame-1", drop3=bd.n0(base - scenario(data, "per_owner", ("3",))), base=bd.n0(base)))
    a("<p>%s</p>\n</section>\n" % prose("ts-frame-2"))
    a('<section aria-labelledby="notes"><h2 id="notes">Notes on the numbers</h2>\n')
    a('<ul class="notes">%s</ul>\n' % "".join(
        "<li>%s</li>" % prose(k) for k in ("ts-note-unpaid", "ts-note-lines", "ts-note-letters", "ts-note-same", "few-rule")))
    a("<p>%s</p>\n</section>\n" % prose("ts-method"))
    a('<section class="methods" aria-labelledby="data-sources">\n')
    a('<dl><div><dt>Data snapshot</dt><dd>%s</dd></div></dl>\n' % bd.e(data["provenance"]["snapshot_date"]))
    a(sources_block(prose, SOURCES))
    a('<p>Page link: <span class="page-link">%s%s</span></p>\n</section>\n' % (bd.e(link), anchors))
    a("</main>\n</body>\n</html>\n")
    page = "".join(p)
    expected = {"label-rest", "few-rule", "ts-intro", "ts-codes-caption", "ts-dollars", "ts-districts-caption", "ts-placed",
                "ts-district-caption", "ts-wards-caption", "ts-owners-intro", "ts-drop-caption", "ts-merged", "ts-frame-1",
                "ts-frame-2", "ts-note-unpaid", "ts-note-lines", "ts-note-letters", "ts-note-same", "ts-method"} | set(SOURCES)
    if prose.used != expected:
        raise ValueError("trash page blocks used and expected differ: %s" % ", ".join(sorted(prose.used ^ expected)))
    return checked(page, prose, labels)


# ---------------------------------------------------------------- what the list would count

WL_CSS = (".lead{font-size:18px;line-height:1.5;max-width:68ch}" + FEW_CSS +
          ".points-label{margin:0 0 12px;font-size:14px;color:var(--ink-3);font-weight:500}"
          ".wl-box{position:sticky;top:0;z-index:2;background:var(--paper);border:1px solid var(--line);"
          "border-radius:var(--radius);padding:12px 16px;margin:12px 0 16px}"
          ".wl-line{font-weight:600;color:var(--ink);margin:0 0 6px;max-width:75ch}"
          ".wl-count{font-size:18px;font-weight:600;margin:0 0 2px}"
          ".wl-count .big{font:400 44px/1 var(--display);margin-right:6px;font-variant-numeric:tabular-nums}"
          ".wl-sub{font-size:14px;color:var(--ink-2);margin:0}"
          ".mode-note{font-size:14px;color:var(--ink-2);margin:0 0 6px}"
          "fieldset.grp{border:1px solid var(--line);border-radius:var(--radius);margin:0 0 12px;padding:8px 14px 10px}"
          "fieldset.grp legend{font-weight:700;padding:0 4px}"
          "fieldset.grp ul{list-style:none;margin:4px 0 0;padding:0 0 0 26px;columns:2 18rem;column-gap:20px}"
          "fieldset.grp li{margin:0 0 4px;break-inside:avoid}"
          "fieldset.grp label{display:inline-flex;gap:8px;align-items:flex-start;cursor:pointer}"
          "fieldset.grp label.all{font-weight:600}"
          "fieldset.grp input{width:18px;height:18px;margin:3px 0 0;accent-color:var(--teal);flex:none}"
          "@media print{.lead{font-size:10pt;line-height:1.3;max-width:none;margin-bottom:3px}"
          ".points-label{font-size:9pt;margin:0 0 3px}"
          ".wl-box{position:static;padding:4px 8px;margin:4px 0;border-color:var(--line-2)}"
          ".wl-line{font-size:10pt;margin:0 0 2px;max-width:none}.wl-count{font-size:11pt}.wl-count .big{font-size:20pt}"
          ".wl-sub,.mode-note{font-size:9pt}" + FEW_PRINT_CSS +
          "fieldset.grp{padding:2px 8px 3px;margin:0 0 3px;break-inside:avoid}fieldset.grp ul{columns:2;margin:0}"
          "fieldset.grp li{margin:0;font-size:8.5pt}fieldset.grp input{width:11px;height:11px;margin-top:1px}"
          ".wl-codes{display:block}}")


def script_text(data):
    po = ",".join(str(x) for x in data["scenario"]["per_owner"])
    pb = ",".join(str(x) for x in data["scenario"]["per_building"])
    return (
        "(function(){var d=document,PO=[%s],PB=[%s],t=d.getElementById('wl-tool');if(!t)return;t.hidden=false;"
        "var bx=[].slice.call(d.querySelectorAll('input[data-bit]')),gs=[].slice.call(d.querySelectorAll('input[data-group]')),"
        "sw=d.getElementById('wl-switch'),sr=d.getElementById('wl-switch-row');sr.hidden=false;"
        "function set(id,v){var e=d.getElementById(id);if(e.textContent!==v)e.textContent=v;}"
        "function show(id,on){var e=d.getElementById(id);if(e.hidden===on)e.hidden=!on;}"
        "function up(){var m=0,k=0,l=[],pb=sw.getAttribute('aria-checked')==='true';"
        "bx.forEach(function(b){if(b.checked){m|=1<<+b.getAttribute('data-bit');k++;l.push(b.getAttribute('data-code'));}});"
        "var n=(pb?PB:PO)[m];set('wl-n',String(n));show('wl-few',n<%d);show('wl-mode-o',!pb);show('wl-mode-b',pb);"
        "set('wl-k',String(k));set('wl-codes',l.length?l.join(', '):'none');"
        "gs.forEach(function(g){var c=0,a=0;bx.forEach(function(b){if(b.getAttribute('data-in')===g.getAttribute('data-group'))"
        "{a++;if(b.checked)c++;}});g.checked=c===a;g.indeterminate=c>0&&c<a;});}"
        "bx.forEach(function(b){b.addEventListener('change',up);});"
        "gs.forEach(function(g){g.addEventListener('change',function(){bx.forEach(function(b){"
        "if(b.getAttribute('data-in')===g.getAttribute('data-group'))b.checked=g.checked;});up();});});"
        "sw.addEventListener('click',function(){sw.setAttribute('aria-checked',sw.getAttribute('aria-checked')==='true'?'false':'true');up();});"
        "var p=d.getElementById('print-button');if(p){d.getElementById('actions').hidden=false;"
        "p.addEventListener('click',function(){window.print();});}up();})();"
        % (po, pb, FEW))


def code_label(c):
    return "Code %s: %s" % (c, MEANING[c])


def render_list(data, wards, blocks, labels):
    check_data(data, wards)
    prose = bd.Prose(blocks)
    link = "%s/districts/what-the-list-would-count" % bd.SITE
    po_all, pb_all = scenario(data, "per_owner"), scenario(data, "per_building")
    script = script_text(data)
    p = [bd.head("What the list would count | RateMyPlace", script, extra_css=WL_CSS + bd.NAV_CSS + bd.BACK_CSS)]
    a = p.append
    a(bd.site_header(link))
    a(bd.site_nav("what-the-list-would-count.html"))
    a('<main id="main" class="wrap">\n')
    # T17: Boston as a whole, so a district from the address only brings the link back to its page
    a(bd.back_links("", targets=True))
    a('<p class="eyebrow">Council districts</p>\n<h1>What the list would count</h1>\n')
    a('<p class="points-label">%s</p>\n' % prose("points-label"))
    a('<p class="lead">%s</p>\n' % prose("wl-intro"))
    a('<p class="label-line">%s</p>\n' % prose("label-rest"))
    # the count, with the owner's line always beside it (sticky on screen)
    a('<div class="wl-box" id="wl-box">\n<p class="wl-line">%s</p>\n' % prose("wl-line"))
    a('<div id="wl-live" aria-live="polite" aria-atomic="true">'
      '<p class="wl-count"><span class="big" id="wl-n">%s</span> <span>owners with unpaid fines over $1,000</span>'
      '<span id="wl-few"%s> <span class="few">%s</span></span></p>'
      '<p class="wl-sub"><span id="wl-mode-o">Fines added up per owner.</span><span id="wl-mode-b" hidden>Fines added up '
      'per building.</span> <span id="wl-k">%d</span> <span>of 12 trash and snow codes counted.</span></p></div>\n'
      % (bd.n0(po_all), "" if po_all < FEW else " hidden", FEW_TEXT, len(CODES)))
    a('<p class="print-only wl-codes"><span>Codes counted:</span> <span id="wl-codes">%s</span></p>\n</div>\n'
      % ", ".join(CODES))
    # the controls, shown by the script (with scripts off the page shows the count above and the starting points)
    a('<div id="wl-tool" hidden>\n')
    a('<div class="switch-row" id="wl-switch-row" hidden><span>Fines added up</span><span id="wl-lab-o">Per owner</span>'
      '<button type="button" class="switch" id="wl-switch" role="switch" aria-checked="false" aria-labelledby="wl-lab-b">'
      '<span class="knob"></span></button><span id="wl-lab-b">Per building</span></div>\n')
    a('<p class="mode-note">%s</p>\n<p class="mode-note">%s</p>\n' % (prose("wl-owner"), prose("wl-building")))
    a('<h2 id="codes">Codes to count</h2>\n')
    for key, head, _, codes in GROUPS:
        items = "".join(
            '<li><label><input type="checkbox" id="c-%s" data-bit="%d" data-code="%s" data-in="%s" checked>'
            '<span>%s</span></label></li>' % (c, CODES.index(c), c, key, bd.e(code_label(c))) for c in codes)
        a('<fieldset class="grp"><legend>%s</legend><label class="all"><input type="checkbox" id="g-%s" data-group="%s" '
          'checked><span>All of this group</span></label><ul>%s</ul></fieldset>\n' % (bd.e(head), key, key, items))
    a("<p>%s</p>\n" % prose("wl-other", owner_none=bd.n0(data["scenario"]["per_owner"][0]),
                             building_none=bd.n0(data["scenario"]["per_building"][0])))
    a("</div>\n")
    # the starting points, always shown
    a('<h2 id="presets">Starting points</h2>\n')
    rows = "".join('<tr><th scope="row">%s</th>%s%s</tr>' % (
        bd.e(label), num_td(scenario(data, "per_owner", rem)), num_td(scenario(data, "per_building", rem)))
        for label, rem in PRESETS)
    head = ('<thead><tr><th scope="col">Trash and snow codes counted</th><th scope="col" class="n">Per owner</th>'
            '<th scope="col" class="n">Per building</th></tr></thead>')
    a(bd.table_box("wl-presets", prose("wl-presets-caption"), head, "<tbody>%s</tbody>" % rows))
    a("<p>%s</p>\n" % prose("wl-base", building_all=bd.n0(pb_all), owner_all=bd.n0(po_all)))
    a('<section class="methods" aria-labelledby="notes"><h2 id="notes">Notes on the numbers</h2>\n')
    a("<p>%s</p>\n<p>%s</p>\n" % (prose("wl-method"), prose("few-rule")))
    a('<dl><div><dt>Data snapshot</dt><dd>%s</dd></div></dl>\n' % bd.e(data["provenance"]["snapshot_date"]))
    a(sources_block(prose, WL_SOURCES))
    a('<p>Page link: <span class="page-link">%s</span></p>\n</section>\n' % bd.e(link))
    a('<p class="actions" id="actions" hidden><button type="button" class="btn" id="print-button">Print</button></p>\n')
    a("</main>\n<script>%s</script>\n</body>\n</html>\n" % script)
    page = "".join(p)
    expected = {"points-label", "wl-intro", "label-rest", "wl-line", "wl-owner", "wl-building", "wl-other",
                "wl-presets-caption", "wl-base", "wl-method", "few-rule"} | set(WL_SOURCES)
    if prose.used != expected:
        raise ValueError("list page blocks used and expected differ: %s" % ", ".join(sorted(prose.used ^ expected)))
    return checked(page, prose, labels)


# ---------------------------------------------------------------- checks and output

DASHES = ("\u2014", "\u2013")
HELD = re.compile("doc" + "ket|19" + "58|cou" + "rt", re.I)


def checked(page, prose, labels):
    """Every visible string is a block's text or a listed label; no dash; none of the held-back words."""
    bd.check_labels(page, prose.outputs, bd.label_patterns(labels))
    if any(x in page for x in DASHES):
        raise ValueError("an em or en dash on a page")
    body = re.sub(r"'sha256-[A-Za-z0-9+/=]+'", " ", page)
    if HELD.search(body):
        raise ValueError("a held-back word on a trash and snow page")
    return page


def render_all(data, wards, blocks, labels):
    return {TS_FILE: render_trash(data, wards, blocks, labels), WL_FILE: render_list(data, wards, blocks, labels)}


def load(root=HERE):
    with open(os.path.join(root, DATA), encoding="utf-8") as f:
        data = json.load(f)
    with open(os.path.join(root, WARDS), encoding="utf-8") as f:
        wards = json.load(f)
    return data, wards, bd.read_prose(os.path.join(root, PROSE)), read_labels(os.path.join(root, PROSE))


def main(root=HERE):
    data, wards, blocks, labels = load(root)
    for k, b in blocks.items():
        if b["kind"] not in ("draft", "owner", "copied"):
            raise ValueError("a block of another kind: " + k)
    pages = render_all(data, wards, blocks, labels)
    out_dir = os.path.join(root, OUT_DIR)
    os.makedirs(out_dir, exist_ok=True)
    for rel, text in pages.items():
        with open(os.path.join(out_dir, rel), "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
    return out_dir


if __name__ == "__main__":
    print("Wrote " + main())
    sys.exit(0)
