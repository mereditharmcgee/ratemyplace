"""Build the council-scope views and the district one-pagers.

    python -I -B build_views.py                    # all pages; fails if data/trash-wards.json is missing
    python -I -B build_views.py --without-ward-map # the other pages only (the ward map waits for the trash file)
    python -I -B build_views.py --pdf              # also print the nine one-pagers to PDF (Node and Playwright)
    python -I -B build_views.py --publish          # then copy the built files, byte for byte, to public/districts/

Reads data/views.json and data/wards-geo.json (export_views.py), data/districts.json (export_districts.py; read only),
data/trash-wards.json (made by the trash-and-snow build; schema in TRASH_KEYS), prose-views.md, and the reused blocks
and labels of prose-districts.md (read only). Writes, under dist/districts/:

    ward-map.html  complaint-types.html  heat-by-month.html  <n>/one-pager.html

With --pdf the nine <n>/one-pager.pdf are printed into a new temporary folder outside this one (this folder's tests
read every file in it as text), and --publish copies them from there to public/districts/<n>/one-pager.pdf.

The district pages, the picker, how-to-use.html and how-we-counted.html are build_districts.py's and are not touched.
No network, no clock, no randomness: two builds from the same inputs are identical byte for byte. Standard library
only (the PDFs need Node and Playwright, run by make_one_pagers.cjs).
"""

import argparse
from decimal import Decimal
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import build_districts as bd  # noqa: E402  (reused, not changed)
import export_districts as ed  # noqa: E402  (reused, not changed: the half-up rate and share)
import build_trash as bt  # noqa: E402  (reused: the few-cases pill styles, FEW_CSS and FEW_PRINT_CSS)

VIEWS = os.path.join("data", "views.json")
GEO = os.path.join("data", "wards-geo.json")
TRASH = os.path.join("data", "trash-wards.json")
TRASH_FIXTURE = os.path.join("tests", "fixtures", "trash-wards.FIXTURE.json")
PROSE = "prose-views.md"
OUT_DIR = bd.OUT_DIR
PUBLIC = os.path.join(os.path.dirname(os.path.dirname(HERE)), "public", "districts")
SITE = bd.SITE
DISTRICTS = bd.DISTRICTS
FEW = 20                          # the owner's flag threshold for the new views (brief of 2026-12-04)
FEW_WORDS = "based on few cases"
MONTHS = bd.MONTHS

# The trash file's schema (the coordinator's brief of 2026-12-04): nothing else is read, and any other key refuses.
TRASH_KEYS = {"lookback", "codes", "wards", "unmatched_tickets"}
TRASH_CODES = ("1", "2", "3", "15a", "15b", "15c", "15d", "16a", "16b", "17a", "17b", "17c")
TRASH_LOOKBACK = ["2025-11-17", "2026-11-17"]

# Reused blocks of prose-districts.md (read only; refused if a draft other than hwc-link, or holding a dash).
REUSED = ("label-rest", "label-main-start", "headline-1", "headline-higher_all", "headline-higher_almost",
          "headline-lower_all", "headline-lower_almost", "headline-mixed", "headline-3", "points-heading",
          "points-label", "points-district", "hwc-link")
SOURCES = ("source-1", "source-2", "source-3", "source-4", "source-5", "source-6", "source-7", "source-9")
POINT_SOURCES = ("source-10", "source-11")

TYPES = (("heat", "Heat", "ct-def-heat"), ("pests_interior", "Pests", "ct-def-pests"),
         ("utilities", "Water, power, gas and sewage", "ct-def-utilities"),
         ("mold_ventilation", "Mold and dampness", "ct-def-mold"),
         ("living_conditions", "General living conditions", "ct-def-living"),
         ("maintenance", "Maintenance", "ct-def-maintenance"),
         ("unsafe_dangerous", "Unsafe or dangerous conditions", "ct-def-unsafe"),
         ("other_living", "Other", "ct-def-other"))
MEASURES = (("c", "complaints", "Complaints per 1,000 rental units"),
            ("t", "citations", "Inspector citations per 1,000 rental units"),
            ("k", "trash", "Trash and snow tickets"))
# Sequential teal ramps from the brand's teal (Tailwind teal 100 to 900; teal-700 #0f766e is the brand's Signal
# Teal); lightness falls step by step. Text on the two darkest steps is white.
RAMPS = {3: ("#ccfbf1", "#14b8a6", "#115e59"),
         4: ("#ccfbf1", "#5eead4", "#0d9488", "#115e59"),
         5: ("#ccfbf1", "#5eead4", "#14b8a6", "#0f766e", "#134e4a")}
DARK_FROM = {3: 2, 4: 2, 5: 3}
KEY_PLACES = {"c": 2, "t": 2, "k": 0}  # the decimals each measure is shown with on the page
NICE = (1, 2, 2.5, 5)
# Ranking words (the owner's rule: no ranking language). "At least" is a quantity, not a ranking.
RANKING_RE = re.compile(r"\b(highest|lowest|worst|best|rank|ranks|ranked|ranking|top|bottom|leads|leading|most)\b"
                        r"|(?<!\bat )\bleast\b", re.I)
DASHES = (chr(0x2014), chr(0x2013))
# The owner's approved wording of 2026-12-05 (her answers to the five T16 decisions, items 2 and 5), word for word.
# Blocks op-fines and op-isd-ask must render to exactly these; the fines figures are filled from the data, so the
# build refuses data that no longer gives 247 and 70.
FINES_LINE = ("Citywide, most fine points come from trash and snow tickets: 247 owners have points from unpaid fines "
              "over $1,000, and only 70 still do once those come out.")
ISD_ASK = ("Public data can't show exactly who the list would catch: ISD works from fuller records, and some kinds of "
           "points, like unregistered units, can't be checked publicly at all. Before a vote, ISD should run the rule "
           "against its own records and show who it would list, and for what.")


def ranking_word(text):
    """The first ranking word in a page's text, or None. Her approved fines line is the one exception: its "most"
    is a share of the fine points, not a ranking, and her words go in unchanged (2026-12-05)."""
    m = RANKING_RE.search(text.replace(FINES_LINE, " "))
    return m.group(0) if m else None


class Refused(Exception):
    pass


# ---------------------------------------------------------------- inputs

def read_labels(path):
    """The Labels list of prose-views.md: label -> source."""
    out, on = {}, False
    rx = re.compile(r"^- `(.+)` \[(.+)\]$")
    with open(path, encoding="utf-8") as f:
        for line in f.read().splitlines():
            if line.startswith("## "):
                on = line.strip() == "## Labels"
                continue
            m = rx.match(line) if on else None
            if m:
                if m.group(1) in out:
                    raise Refused("duplicate label: " + m.group(1))
                out[m.group(1)] = m.group(2)
    if not out:
        raise Refused("no labels listed")
    return out


def load_blocks(root):
    new = bd.read_prose(os.path.join(root, PROSE))
    old = bd.read_prose(os.path.join(root, bd.PROSE))
    if set(new) & set(old):
        raise Refused("a block id is in both prose files")
    if any(b["kind"] not in ("draft", "owner") for b in new.values()):
        raise Refused("every new block is a draft for the owner or her own approved words")
    if any(x in b["text"] for b in new.values() for x in DASHES):
        raise Refused("a new block holds an em or en dash")
    blocks = dict(new)
    for k in REUSED + SOURCES + POINT_SOURCES:
        b = old[k]
        if (b["kind"] == "draft" and k != "hwc-link") or any(x in b["text"] for x in DASHES):
            raise Refused("a reused block is a draft or holds a dash: " + k)
        blocks[k] = b
    labels = dict(bd.read_labels(os.path.join(root, bd.PROSE)))
    labels.update(read_labels(os.path.join(root, PROSE)))
    return blocks, labels


def check_trash(doc):
    """The trash file, against its schema: ticket counts by ward only, never dollars or anything by owner."""
    if not isinstance(doc, dict) or set(doc) != TRASH_KEYS:
        raise Refused("trash-wards.json: keys differ from lookback, codes, wards, unmatched_tickets")
    if doc["lookback"] != TRASH_LOOKBACK:
        raise Refused("trash-wards.json: the lookback is not Nov 17, 2025 to Nov 17, 2026")
    codes = doc["codes"]
    if not isinstance(codes, list) or sorted(str(c).strip().lower() for c in codes) != sorted(TRASH_CODES):
        raise Refused("trash-wards.json: the codes are not the 12 trash and snow codes")
    wards = doc["wards"]
    if not isinstance(wards, dict) or sorted(wards, key=lambda x: int(x)) != [str(w) for w in range(1, 23)]:
        raise Refused("trash-wards.json: wards are not 1 to 22")
    for w, v in wards.items():
        if not isinstance(v, dict) or set(v) != {"tickets"} or not _count(v["tickets"]):
            raise Refused("trash-wards.json: a ward holds more than a ticket count")
    if not _count(doc["unmatched_tickets"]):
        raise Refused("trash-wards.json: unmatched_tickets is not a count")
    return doc


def _count(v):
    return isinstance(v, int) and not isinstance(v, bool) and v >= 0


# ---------------------------------------------------------------- formatting

e = bd.e
n0 = bd.n0
n2 = bd.n2


def rate(count, units):
    """count per 1,000 units, from the exact fraction rounded half up (export_districts.rate_half_up)."""
    return ed.rate_half_up(count, units)


def share(part, whole):
    return ed.share_half_up(part, whole) + "%"


def month_name(m):
    y, mo = m.split("-")
    return "%s %s" % (MONTHS[int(mo) - 1], y)


def long_date(iso):
    return bd.long_date(iso)


def few(n):
    """A count, never hidden: under 20 it carries the flag, the same pill as on the trash and snow pages."""
    return n0(n) + (' <span class="few">%s</span>' % FEW_WORDS if n < FEW else "")


def count_td(n):
    return '<td class="n">%s</td>' % few(n)


def and_list(items):
    items = [str(x) for x in items]
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def nice_bins(values):
    """Breaks for a sequential key: the smallest nice step that puts all values in 3 to 5 bins."""
    lo_v, hi_v = min(values), max(values)
    for mag in (0.1, 1, 10, 100, 1000, 10000):
        for k in NICE:
            step = k * mag
            lo = int(lo_v // step) * step
            hi = (int(hi_v // step) + 1) * step
            nb = round((hi - lo) / step)
            if nb <= 5:
                breaks = [lo + step * i for i in range(1, nb)]
                if len(breaks) < 2:
                    continue
                return breaks
    raise Refused("no key fits")


def no_empty_bins(breaks, values):
    """The key without an empty band (fix round F10): a band that no ward falls in is joined to the band above it,
    so every color in the key is on the map. The bands below keep their equal widths. Refused under 3 bands."""
    breaks = list(breaks)
    i = 0
    while i <= len(breaks):
        if any(bin_of(v, breaks) == i for v in values):
            i += 1
            continue
        if i == len(breaks):        # the top band is empty: the band below it becomes "and over"
            breaks.pop()
        else:                       # join the band to the one above it
            breaks.pop(i)
    if len(breaks) < 2:
        raise Refused("fewer than 3 bands with wards in them")
    return breaks


def bin_of(v, breaks):
    i = 0
    while i < len(breaks) and v >= breaks[i]:
        i += 1
    return i


def bin_labels(breaks, places):
    """The key's words: each bin as the range of the values the page shows in it, starting at 0, at the precision
    the page shows them (places: 2 for the rates, 0 for ticket counts). So the lowest complaints bin reads
    "0.00 to 19.99", not "under 20", which could be read as the few-cases rule."""
    unit = Decimal(1).scaleb(-places)
    edges = [Decimal(repr(b)).quantize(unit) for b in breaks]
    if [float(x) for x in edges] != [float(b) for b in breaks]:
        raise Refused("a key break is finer than the page's precision")
    fmt = "{:,.%df}" % places
    lows = [Decimal(0).quantize(unit)] + edges
    out = ["%s to %s" % (fmt.format(lo), fmt.format(hi - unit)) for lo, hi in zip(lows, edges)]
    out.append("%s and over" % fmt.format(edges[-1]))
    return out


# ---------------------------------------------------------------- shared page parts

VIEWS_CSS = (
    ".intro{max-width:70ch}"
    # the few-cases pill: build_trash.py's one definition, so all five views flag small numbers alike
    + bt.FEW_CSS +
    ".note{font-size:14px;color:var(--ink-2)}"
    ".m-row{border:0;margin:8px 0 12px;padding:0;display:flex;flex-wrap:wrap;gap:6px}"
    ".m-row legend{font:600 12px/1.2 var(--sans);letter-spacing:.12em;text-transform:uppercase;color:var(--ink-3);"
    "margin:0 0 4px;padding:0;width:100%}"
    ".m-row label{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border:1px solid var(--line-2);"
    "border-radius:var(--radius-input);cursor:pointer;font-size:15px;background:var(--surface)}"
    ".m-row input{accent-color:var(--teal);margin:0}"
    ".m-row label:has(input:checked){background:var(--teal);border-color:var(--teal);color:#fff;font-weight:600}"
    ".m-row label:has(input:focus-visible){outline:3px solid var(--teal);outline-offset:2px}"
    "ul.pick button{font:inherit;display:inline-block;padding:4px 10px;border:1px solid var(--line-2);"
    "border-radius:var(--radius-input);color:var(--ink);background:var(--surface);cursor:pointer}"
    "ul.pick button[aria-pressed=\"true\"]{background:var(--teal);border-color:var(--teal);color:#fff;font-weight:600}"
    ".hwc-line{font-size:14px}"
    "@media print{.intro{max-width:none}.note{font-size:9pt}.m-row{display:none!important}"
    + bt.FEW_PRINT_CSS +
    "body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}"
)


def view_head(title, script, css):
    return bd.head(title, script, extra_css=VIEWS_CSS + css + bd.NAV_CSS + bd.BACK_CSS, base="")


def methods(prose, pv, sources=SOURCES):
    return ('<section class="methods" aria-labelledby="methods"><h2 id="methods">Methods and sources</h2>\n'
            '<dl><div><dt>Data snapshot</dt><dd>%s</dd></div><div><dt>Analysis run</dt><dd>%s</dd></div></dl>\n'
            '<div class="print-block"><h3 id="data-sources">Data sources</h3><ol aria-labelledby="data-sources">%s</ol>'
            '</div>\n' % (e(pv["snapshot_date"]), e(pv["run_date"]), "".join("<li>%s</li>" % prose(k) for k in sources)))


def hwc_line(prose):
    return '<p class="hwc-line no-print"><a href="how-we-counted.html">%s</a></p>\n' % prose("hwc-link")


def finish(page, prose, labels, expect_used):
    if prose.used != set(expect_used):
        raise Refused("prose blocks used and expected differ: %s" % ", ".join(sorted(prose.used ^ set(expect_used))))
    bd.check_labels(page, prose.outputs, bd.label_patterns(labels))
    text = visible_text(page)
    if any(x in text for x in DASHES):
        raise Refused("a page shows an em or en dash")
    m = ranking_word(text)
    if m:
        raise Refused("a ranking word on a page: %r" % m)
    bd.check_held_terms(page, held_fragments(prose))
    return page


def held_fragments(prose):
    """The one place a new page may carry a held-back word: the approved points heading on a one-pager."""
    if "points-heading" in prose.used:
        return ['<h2 id="points">%s</h2>' % html.escape(prose.blocks["points-heading"]["text"], quote=False)]
    return []


def visible_text(page):
    body = re.sub(r"<style>.*?</style>|<script>.*?</script>", " ", page, flags=re.S)
    return html.unescape(re.sub(r"<[^>]+>", " ", body))


def picker(items, label_id, label):
    """Buttons that switch the view (shown by the script); with scripts off every view is on the page in order."""
    li = "".join('<li><button type="button" data-pick="%s" aria-pressed="false">%s</button></li>' % (k, e(t))
                 for k, t in items)
    return ('<nav class="pick" id="pick-row" aria-labelledby="%s" hidden><p class="pick-h" id="%s">%s</p>'
            '<ul class="pick">%s</ul></nav>\n' % (label_id, label_id, e(label), li))


SCRIPT_PICK = (
    "function pick(k,push){var s=d.querySelectorAll('[data-view]');for(var i=0;i<s.length;i++){"
    "s[i].hidden=s[i].getAttribute('data-view')!==k;}var b=d.querySelectorAll('[data-pick]');"
    "for(var j=0;j<b.length;j++){b[j].setAttribute('aria-pressed',b[j].getAttribute('data-pick')===k?'true':'false');}"
    "if(push&&history.replaceState){history.replaceState(null,'','#'+k);}if(push){d.body.setAttribute('data-d',k);}}"
    "var pr=d.getElementById('pick-row');if(pr){pr.hidden=false;var bs=d.querySelectorAll('[data-pick]');"
    "for(var i=0;i<bs.length;i++){bs[i].addEventListener('click',function(){pick(this.getAttribute('data-pick'),true);});}"
    "var h=(location.hash||'').slice(1),ok=false;for(var j=0;j<bs.length;j++){if(bs[j].getAttribute('data-pick')===h){ok=true;}}"
    "pick(ok?h:bs[0].getAttribute('data-pick'),false);if(ok){d.body.setAttribute('data-d',h);}}"
)
SCRIPT_PRINT = ("var p=d.getElementById('print-button');if(p){d.getElementById('actions').hidden=false;"
                "p.addEventListener('click',function(){window.print();});}")


def actions():
    return '<p class="actions" id="actions" hidden><button type="button" class="btn" id="print-button">Print</button></p>\n'


# ---------------------------------------------------------------- ward map

# T17 (her item 3): reached from a district page (#district-N), that district's line drawn bold and its label in
# teal, on screen only, so a printout is the same whichever way the page was opened. Its own constant, so the
# T17 tests can check that every rule it brings is aimed at the district lines' own new classes.
MAP_OUTLINE_CSS = "@media screen{%s}" % "".join(
    "body:has(#district-%d:target) .wmap .dist-%d{stroke-width:7}"
    "body:has(#district-%d:target) .wmap .dl-%d{fill:var(--teal)}" % (n, n, n, n) for n in DISTRICTS)
MAP_CSS = (
    ".map-wrap{display:grid;grid-template-columns:minmax(0,1fr) 250px;gap:16px;align-items:start;margin:8px 0 12px}"
    "@media (max-width:760px){.map-wrap{grid-template-columns:1fr}}"
    ".wmap{display:block;width:100%;height:auto;max-height:78vh}"
    ".wmap .w{stroke:#fff;stroke-width:1;cursor:pointer;outline:none}"
    ".wmap .few-o{fill:url(#few);pointer-events:none;display:none}"
    ".wmap .dist{fill:none;stroke:var(--ink);stroke-width:2.5;stroke-linejoin:round;pointer-events:none}"
    ".wmap .hl{fill:none;stroke:var(--ink);stroke-width:4;pointer-events:none}"
    ".wmap .hl2{fill:none;stroke:#fff;stroke-width:1.5;pointer-events:none}"
    ".wmap text{font-family:var(--sans);pointer-events:none}"
    ".wmap .wl{font-size:11px;font-weight:600;text-anchor:middle;dominant-baseline:central;fill:var(--ink)}"
    ".wmap .dl{font-size:13px;font-weight:700;text-anchor:middle;dominant-baseline:central;fill:var(--ink);"
    "paint-order:stroke;stroke:#fff;stroke-width:3.5px;stroke-linejoin:round}"
    # narrow screens (fix round F8): ward numbers would print at about 6px, so they are dropped and the district
    # labels made larger; a tap on a ward names it in the panel, and every ward is in the table
    "@media (max-width:600px){.wmap .wl{display:none}.wmap .dl{font-size:24px;stroke-width:5px}}"
    ".key{margin:0 0 12px;font-size:13px}.key h3{margin:0 0 4px;font-size:13px;letter-spacing:.12em;"
    "text-transform:uppercase;color:var(--ink-3)}"
    ".key .key-m{margin:0 0 6px;font-weight:600;color:var(--ink-2)}"
    ".key ul{list-style:none;margin:0;padding:0}.key li{display:flex;align-items:center;gap:8px;margin:0 0 3px}"
    ".sw{display:inline-block;width:22px;height:14px;border:1px solid var(--line-2);border-radius:2px;flex:none}"
    ".sw-few{background:repeating-linear-gradient(45deg,#0f172a 0 2px,#fff 2px 4px)}"
    ".panel{border:1px solid var(--line);border-radius:var(--radius);padding:10px 12px;background:var(--paper);"
    "font-size:14px;min-height:96px}"
    ".panel h3{margin:0 0 4px;font-size:16px}.panel dl{margin:0}.panel dl div{display:flex;justify-content:space-between;"
    "gap:8px;border-bottom:1px solid var(--line);padding:2px 0}.panel dt{font-weight:500}.panel dd{margin:0;"
    "font-variant-numeric:tabular-nums;text-align:right}.panel p{margin:4px 0 0}"
    "tr.piece th{padding-left:16px;font-weight:400}"
    "@media print{.map-wrap{display:block}.wmap{max-height:6.4in;width:auto;margin:0 auto}.panel,.skip-map{display:none!important}"
    ".key{font-size:8pt;margin:2px 0}.key ul{display:flex;flex-wrap:wrap;gap:2px 12px}.key h3{display:none}"
    ".key .key-m{margin:0 0 2px}"
    ".wards-tables{break-before:page}}"
    + MAP_OUTLINE_CSS
)
WM_OUTLINE = "District {n} is outlined on the map."


def ward_measures(data, trash):
    """Per ward and measure: (value for the key, count, shown text, few flag)."""
    out = {}
    for w in data["wards"]:
        c, t = w["complaints"], w["citations"]
        k = trash["wards"][str(w["ward"])]["tickets"] if trash else None
        out[w["ward"]] = {
            "c": (float(n2(c["rate"])), c["n"], n2(c["rate"]), c["n"] < FEW),
            "t": (float(rate(t["n"], t["units"])), t["n"], rate(t["n"], t["units"]), t["n"] < FEW),
            "k": None if k is None else (float(k), k, n0(k), k < FEW),
        }
    return out


def map_svg(geo, data, meas, bins, ramps):
    w, h = geo["width"], geo["height"]
    p = ['<svg class="wmap" id="wmap" data-m="c" viewBox="0 0 %s %s" role="group" aria-labelledby="map-title">'
         % (bd.n0(w) if w == int(w) else w, h)]
    p.append('<title id="map-title">Ward map</title>')
    p.append('<defs><pattern id="few" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">'
             '<rect width="6" height="6" fill="none"/><line x1="1" y1="0" x2="1" y2="6" stroke="#0f172a" stroke-width="1.6"/>'
             '<line x1="4" y1="0" x2="4" y2="6" stroke="#ffffff" stroke-width="1.6"/></pattern></defs>')
    css = []
    for m, _, _ in MEASURES:
        if bins.get(m) is None:
            continue
        nb = len(bins[m]) + 1
        for i, col in enumerate(ramps[nb]):
            css.append('#wmap[data-m="%s"] .w[data-%s="%d"]{fill:%s}' % (m, m, i, col))
            if i >= DARK_FROM[nb]:
                css.append('#wmap[data-m="%s"] .wl[data-%s="%d"]{fill:#fff}' % (m, m, i))
        css.append('#wmap[data-m="%s"] .few-o.f-%s{display:inline}' % (m, m))
    wards = sorted(data["wards"], key=lambda x: x["ward"])
    for x in wards:
        n = x["ward"]
        attrs = "".join(' data-%s="%d"' % (m, bin_of(meas[n][m][0], bins[m])) for m, _, _ in MEASURES if bins.get(m) is not None)
        p.append('<path class="w" id="w-%d" data-ward="%d"%s tabindex="0" role="button" aria-label="Ward %d" '
                 'aria-controls="panel" d="%s"/>' % (n, n, attrs, n, geo["wards"][str(n)]))
    for x in wards:
        n = x["ward"]
        flags = " ".join("f-%s" % m for m, _, _ in MEASURES if bins.get(m) is not None and meas[n][m][3])
        if flags:
            p.append('<path class="few-o %s" data-ward="%d" d="%s"/>' % (flags, n, geo["wards"][str(n)]))
    for d in DISTRICTS:
        p.append('<path class="dist dist-%d" d="%s"/>' % (d, geo["districts"][str(d)]))
    p.append('<path class="hl" id="hl" d="" hidden/><path class="hl2" id="hl2" d="" hidden/>')
    for x in wards:
        n = x["ward"]
        cx, cy = geo["ward_points"][str(n)]
        attrs = "".join(' data-%s="%d"' % (m, bin_of(meas[n][m][0], bins[m])) for m, _, _ in MEASURES if bins.get(m) is not None)
        p.append('<text class="wl" x="%s" y="%s"%s aria-hidden="true">%d</text>' % (cx, cy, attrs, n))
    for d in DISTRICTS:
        cx, cy = geo["district_points"][str(d)]
        p.append('<text class="dl dl-%d" x="%s" y="%s" aria-hidden="true">D%d</text>' % (d, cx, cy, d))
    p.append("</svg>")
    return "".join(p), "".join(css)


def key_block(m, bins, ramps, measure):
    """One key per measure, naming it (fix round F7). Only the complaints key is on the page without scripts, the
    measure the map is colored by until a button is used; the script shows the key of the chosen measure."""
    nb = len(bins) + 1
    items = "".join('<li><span class="sw" style="background:%s"></span>%s</li>' % (col, e(lab))
                    for col, lab in zip(ramps[nb], bin_labels(bins, KEY_PLACES[m])))
    items += '<li><span class="sw sw-few"></span>Hatched: %s</li>' % FEW_WORDS
    return '<div class="key" data-mv="%s"%s><h3>Key</h3><p class="key-m">%s</p><ul>%s</ul></div>' % (
        m, "" if m == "c" else " hidden", e(measure), items)


def ward_table(data, which, prose, cap_id, trash=None):
    rows = []
    if which == "k":
        for w in range(1, 23):
            k = trash["wards"][str(w)]["tickets"]
            x = next(y for y in data["wards"] if y["ward"] == w)
            dist = "Split" if x["split"] else str(x["district"])
            rows.append('<tr><th scope="row">Ward %d (whole ward)</th><td>%s</td>%s</tr>' % (w, dist, count_td(k)))
        head = ('<thead><tr><th scope="col">Ward</th><th scope="col">District</th><th scope="col" class="n">Tickets</th>'
                '</tr></thead>')
        cap = prose(cap_id, start=long_date(trash["lookback"][0]), end=long_date(trash["lookback"][1]))
        return bd.table_box("wt-k", cap, head, "<tbody>%s</tbody>" % "".join(rows))
    key = "complaints" if which == "c" else "citations"
    word = "Complaints" if which == "c" else "Citations"

    def cells(v):
        r = n2(v["rate"]) if which == "c" else rate(v["n"], v["units"])
        return '%s<td class="n">%s</td><td class="n">%s</td>' % (count_td(v["n"]), n0(v["units"]), r)
    for x in sorted(data["wards"], key=lambda y: y["ward"]):
        dist = "Split" if x["split"] else str(x["district"])
        rows.append('<tr><th scope="row">Ward %d (whole ward)</th><td>%s</td>%s</tr>' % (x["ward"], dist, cells(x[key])))
        for pc in x["pieces"]:
            rows.append('<tr class="piece"><th scope="row">Ward %d (piece)</th><td>%d</td>%s</tr>'
                        % (x["ward"], pc["district"], cells(pc[key])))
    b = data["boston"][key]
    rb = n2(b["rate"]) if which == "c" else rate(b["n"], b["units"])
    rows.append('<tr class="boston"><th scope="row">Boston</th><td></td><td class="n">%s</td><td class="n">%s</td>'
                '<td class="n">%s</td></tr>' % (n0(b["n"]), n0(b["units"]), rb))
    head = ('<thead><tr><th scope="col">Ward</th><th scope="col">District</th><th scope="col" class="n">%s</th>'
            '<th scope="col" class="n">Rental units</th><th scope="col" class="n">%s per 1,000 rental units</th>'
            '</tr></thead>' % (word, word))
    return bd.table_box("wt-" + which, prose(cap_id), head, "<tbody>%s</tbody>" % "".join(rows))


def panel(data, meas, trash):
    # hidden without scripts (fix round F7): nothing fills it then
    out = ['<div class="panel" id="panel" aria-live="polite" hidden><p id="wi-hint">%s</p>' % "{hint}"]
    for x in sorted(data["wards"], key=lambda y: y["ward"]):
        n = x["ward"]
        rows = []
        for m, _, lab in MEASURES:
            v = meas[n][m]
            if v is None:
                continue
            flag = ' <span class="few">%s</span>' % FEW_WORDS if v[3] else ""
            rows.append("<div><dt>%s</dt><dd>%s%s</dd></div>" % (e(lab), v[2], flag))
        rows.insert(1, "<div><dt>Complaints</dt><dd>%s</dd></div>" % n0(x["complaints"]["n"]))
        rows.insert(3, "<div><dt>Citations</dt><dd>%s</dd></div>" % n0(x["citations"]["n"]))
        rows.insert(4, "<div><dt>Rental units</dt><dd>%s</dd></div>" % n0(x["complaints"]["units"]))
        if x["split"]:
            where = "<p>Split across Districts %s</p>" % and_list(p["district"] for p in x["pieces"])
        else:
            where = "<p>District %d</p>" % x["district"]
        out.append('<div class="wi" id="wi-%d" hidden><h3>Ward %d</h3>%s<dl>%s</dl></div>' % (n, n, where, "".join(rows)))
    out.append("</div>")
    return "".join(out)


SCRIPT_MAP = (
    "(function(){var d=document,svg=d.getElementById('wmap'),row=d.getElementById('m-row');"
    "function setM(m){svg.setAttribute('data-m',m);var e=d.querySelectorAll('[data-mv]');for(var i=0;i<e.length;i++){"
    "e[i].hidden=e[i].getAttribute('data-mv')!==m;}}"
    "if(svg&&row){row.hidden=false;d.getElementById('panel').hidden=false;d.getElementById('wm-use').hidden=false;"
    "var ms=d.querySelectorAll('input[name=m]');for(var i=0;i<ms.length;i++){"
    "ms[i].addEventListener('change',function(){if(this.checked){setM(this.value);}});if(ms[i].checked){setM(ms[i].value);}}"
    "var hl=d.getElementById('hl'),hl2=d.getElementById('hl2'),hint=d.getElementById('wi-hint'),cur=null;"
    "function show(p){var w=p.getAttribute('data-ward'),pd=p.getAttribute('d');hl.setAttribute('d',pd);"
    "hl2.setAttribute('d',pd);hl.removeAttribute('hidden');hl2.removeAttribute('hidden');hint.hidden=true;if(cur){cur.hidden=true;}"
    "cur=d.getElementById('wi-'+w);cur.hidden=false;}"
    "var ps=svg.querySelectorAll('.w');for(var j=0;j<ps.length;j++){(function(p){"
    "p.addEventListener('mouseenter',function(){show(p);});p.addEventListener('focus',function(){show(p);});"
    "p.addEventListener('click',function(){show(p);});"
    "p.addEventListener('keydown',function(v){if(v.key==='Enter'||v.key===' '||v.key==='Spacebar'){"
    "v.preventDefault();show(p);}});})(ps[j]);}}"
)


def render_ward_map(data, geo, dj, trash, blocks, labels, fixture=False):
    prose = bd.Prose(blocks)
    pv = dj["provenance"]
    meas = ward_measures(data, trash)
    bins = {}
    for m, _, _ in MEASURES:
        vals = [meas[w][m][0] for w in meas]
        bins[m] = no_empty_bins(nice_bins(vals), vals)
    svg, map_css = map_svg(geo, data, meas, bins, RAMPS)
    script = SCRIPT_MAP + SCRIPT_PRINT + "})();"
    link = "%s/districts/ward-map" % SITE
    p = [view_head("Ward map | RateMyPlace", script, MAP_CSS + map_css)]
    a = p.append
    a(bd.site_header(link))
    a(bd.site_nav("ward-map.html"))
    a('<main id="main" class="wrap">\n')
    a(bd.back_links("", WM_OUTLINE, targets=True))
    a('<p class="eyebrow">Council districts</p>\n<h1>Ward map</h1>\n')
    if fixture:
        a('<p class="count-box"><strong>%s</strong></p>\n' % prose("wm-fixture"))
    a('<p class="intro">%s</p>\n' % prose("wm-intro"))
    # how to use the buttons and the map: shown by the script only (fix round F7)
    a('<p class="intro" id="wm-use" hidden>%s</p>\n' % prose("wm-use"))
    a('<p class="label-line">%s %s</p>\n' % (prose("label-main-start"), prose("label-rest")))
    a(hwc_line(prose))
    a('<fieldset class="m-row" id="m-row" hidden><legend>Show</legend>%s</fieldset>\n' % "".join(
        '<label><input type="radio" name="m" value="%s"%s>%s</label>' % (m, " checked" if m == "c" else "", e(lab))
        for m, _, lab in MEASURES))
    start, end = long_date(trash["lookback"][0]), long_date(trash["lookback"][1])
    a('<p class="note" data-mv="c">%s</p>\n' % prose("wm-desc-complaints"))
    a('<p class="note" data-mv="t">%s</p>\n' % prose("wm-desc-citations"))
    a('<p class="note" data-mv="k">%s</p>\n' % prose("wm-desc-trash", start=start, end=end))
    a('<p class="no-print"><a class="skip-map" href="#wards-tables">Skip the map</a></p>\n')
    a('<div class="map-wrap"><div>%s</div><div>' % svg)
    a("".join(key_block(m, bins[m], RAMPS, lab) for m, _, lab in MEASURES))
    a(panel(data, meas, trash).replace("{hint}", prose("wm-hint")))
    a("</div></div>\n")
    a('<p class="note">%s %s</p>\n' % (prose("wm-key"), prose("wm-few")))
    split = sum(1 for w in data["wards"] if w["split"])
    a('<p class="note">%s</p>\n' % prose("wm-split", split=split))
    a('<p class="note" data-mv="k">%s %s</p>\n' % (prose("wm-trash-pieces"), prose("wm-unmatched", n=n0(trash["unmatched_tickets"]))))
    a('<p class="note">%s %s</p>\n' % (prose("wm-islands"), prose("wm-boundaries")))
    a('<section class="wards-tables" id="wards-tables" aria-label="Every ward">\n')
    a('<div data-mv="c">%s</div>\n' % ward_table(data, "c", prose, "wm-cap-complaints"))
    a('<div data-mv="t">%s</div>\n' % ward_table(data, "t", prose, "wm-cap-citations"))
    a('<div data-mv="k">%s</div>\n' % ward_table(data, "k", prose, "wm-cap-trash", trash))
    a("</section>\n")
    a(methods(prose, pv, SOURCES + POINT_SOURCES[:1]))
    a('<p>Page link: <span class="page-link">%s</span></p>\n</section>\n' % e(link))
    a(actions())
    a("</main>\n<script>%s</script>\n</body>\n</html>\n" % script)
    expect = {"wm-intro", "wm-use", "label-main-start", "label-rest", "hwc-link", "wm-desc-complaints", "wm-desc-citations",
              "wm-desc-trash", "wm-hint", "wm-key", "wm-few", "wm-split", "wm-trash-pieces", "wm-unmatched", "wm-islands",
              "wm-boundaries", "wm-cap-complaints", "wm-cap-citations", "wm-cap-trash"} | set(SOURCES) | {"source-10"}
    if fixture:
        expect.add("wm-fixture")
    return finish("".join(p), prose, labels, expect), bins


# ---------------------------------------------------------------- complaint types

TYPES_CSS = (
    ".ct-chart{margin:12px 0 4px;max-width:720px}.ct-chart svg{display:block;width:100%;height:auto}"
    ".ct-chart text{font-family:var(--sans);font-size:12px;fill:var(--ink)}.ct-chart .tick{fill:var(--ink-3);font-size:11px}"
    ".ct-chart .dis{fill:var(--teal)}.ct-chart .bos-fill{fill:var(--surface)}.ct-chart .bos{fill:none;stroke:var(--ink-3);stroke-width:1}"
    ".ct-chart .bos-hatch{stroke:var(--ink-3);stroke-width:2}.ct-chart .grid{stroke:var(--line);stroke-width:1}"
    ".ct-chart .axis{stroke:var(--ink-3);stroke-width:1}.ct-chart .val{font-size:11px;fill:var(--ink-2)}"
    ".ct-chart .few-t{font-weight:600;fill:var(--warn)}"
    "dl.defs{margin:0 0 12px;max-width:70ch}dl.defs div{padding:4px 0;border-bottom:1px solid var(--line)}"
    "dl.defs dt{font-weight:600;display:inline}dl.defs dt::after{content:\": \"}dl.defs dd{display:inline;margin:0;color:var(--ink-2)}"
    ".ct-view h2{margin-top:24px}"
    ".chart-scroll{position:relative;overflow-x:auto}"
    "@media (max-width:640px){.ct-chart .chart-scroll>svg{min-width:560px}}"
    "@media print{.ct-chart{max-width:6.2in}dl.defs{max-width:none;font-size:9pt}dl.defs div{padding:0}"
    ".ct-view{break-inside:avoid}}"
)


FLAG_EM = 0.62          # a generous average glyph width at 11px, in ems, to check the flag words fit the chart


def bar_value(v, n, x0, right):
    """A bar's number, and after it the flag words when the bar rests on fewer than 20 complaints (fix round F1):
    the same words as the tables, in words and not by color alone. Refused if the words would run off the chart."""
    num = "%.2f" % v
    if n >= FEW:
        return num
    if x0 + 11 * FLAG_EM * (len(num) + 1 + len(FEW_WORDS)) > right:
        raise Refused("the few-cases words do not fit beside a bar")
    return '%s<tspan class="few-t" dx="6">%s</tspan>' % (num, FEW_WORDS)


def type_chart(dist_rates, bos_rates, district, uid, dist_counts, bos_counts):
    """Paired horizontal bars, district solid and Boston hatched, one scale from zero (as the age chart). A bar
    resting on fewer than 20 complaints carries the words "based on few cases" after its number."""
    labs = [lab for _, lab, _ in TYPES]
    top = max(max(dist_rates), max(bos_rates))
    step = 2 if top <= 12 else 5
    hi = (int(top // step) + 1) * step
    lw, pw, rh, gap = 200, 420, 13, 10
    h = 30 + len(TYPES) * (2 * rh + gap) + 6
    x = lambda v: lw + pw * v / hi  # noqa: E731
    o = ['<svg viewBox="0 0 %d %d" role="img" aria-labelledby="%s-t">' % (lw + pw + 50, h, uid),
         '<title id="%s-t">Complaint types chart, %s and Boston</title>' % (uid, e(district)),
         '<defs><pattern id="%s-h" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)">'
         '<line class="bos-hatch" x1="0" y1="0" x2="0" y2="5"/></pattern></defs>' % uid]
    for t in range(0, hi + 1, step):
        o.append('<line class="grid" x1="%.1f" y1="20" x2="%.1f" y2="%d"/><text class="tick" x="%.1f" y="14" '
                 'text-anchor="middle">%d</text>' % (x(t), x(t), h - 6, x(t), t))
    y = 26
    right = lw + pw + 50
    for lab, dv, bv, dn, bn in zip(labs, dist_rates, bos_rates, dist_counts, bos_counts):
        o.append('<text x="%d" y="%.1f" text-anchor="end" dominant-baseline="central">%s</text>'
                 % (lw - 8, y + rh, e(lab)))
        o.append('<rect class="dis" x="%d" y="%d" width="%.1f" height="%d" rx="2"/>' % (lw, y, max(x(dv) - lw, 0), rh))
        o.append('<text class="val" x="%.1f" y="%.1f" dominant-baseline="central">%s</text>'
                 % (x(dv) + 4, y + rh / 2, bar_value(dv, dn, x(dv) + 4, right)))
        o.append('<rect class="bos-fill" x="%d" y="%d" width="%.1f" height="%d"/><rect x="%d" y="%d" width="%.1f" '
                 'height="%d" fill="url(#%s-h)"/><rect class="bos" x="%d" y="%d" width="%.1f" height="%d"/>'
                 % (lw, y + rh, max(x(bv) - lw, 0), rh, lw, y + rh, max(x(bv) - lw, 0), rh, uid, lw, y + rh,
                    max(x(bv) - lw, 0), rh))
        o.append('<text class="val" x="%.1f" y="%.1f" dominant-baseline="central">%s</text>'
                 % (x(bv) + 4, y + 1.5 * rh, bar_value(bv, bn, x(bv) + 4, right)))
        y += 2 * rh + gap
    o.append('<line class="axis" x1="%d" y1="20" x2="%d" y2="%d"/>' % (lw, lw, h - 6))
    o.append("</svg>")
    return "".join(o)


def render_types(data, dj, blocks, labels):
    prose = bd.Prose(blocks)
    pv = dj["provenance"]
    main = dj["counts"][0]
    units = {str(d["district"]): d["rental_units"] for d in main["districts"]}
    units["boston"] = main["boston"]["rental_units"]
    t = data["types_2025"]
    if tuple(t["buckets"]) != tuple(k for k, _, _ in TYPES):
        raise Refused("complaint types differ from the page's list")
    areas = t["areas"]
    totals = {a: sum(areas[a].values()) for a in areas}
    for d in main["districts"]:
        if totals[str(d["district"])] != d["complaints"]:
            raise Refused("types do not add up to the district pages' complaints")
    script = "(function(){var d=document;" + SCRIPT_PICK + SCRIPT_PRINT + "})();"
    link = "%s/districts/complaint-types" % SITE
    p = [view_head("Complaint types by district | RateMyPlace", script, TYPES_CSS)]
    a = p.append
    a(bd.site_header(link))
    a(bd.site_nav("complaint-types.html"))
    a('<main id="main" class="wrap">\n')
    a('<p class="eyebrow">Council districts</p>\n<h1>Complaint types by district</h1>\n')
    a('<p class="intro">%s</p>\n' % prose("ct-intro"))
    a('<p class="label-line">%s %s</p>\n' % (prose("label-main-start"), prose("label-rest")))
    a(hwc_line(prose))
    a('<p class="note">%s %s</p>\n' % (prose("ct-types"), prose("ct-few")))
    a(picker([("district-%d" % n, "District %d" % n) for n in DISTRICTS], "pick-v", "Show"))
    bos = areas["boston"]
    for n in DISTRICTS:
        name = "District %d" % n
        da = areas[str(n)]
        dr = [da[k] * 1000.0 / units[str(n)] for k, _, _ in TYPES]
        br = [bos[k] * 1000.0 / units["boston"] for k, _, _ in TYPES]
        a('<section class="ct-view" id="district-%d" data-view="district-%d" aria-labelledby="ct-h-%d">' % (n, n, n))
        a('<h2 id="ct-h-%d">%s</h2>\n' % (n, name))
        a(bd.back_link(n))  # T17: shown when this district is set
        a('<figure class="ct-chart"><div class="chart-scroll" role="region" aria-labelledby="ct%d-t" tabindex="0">%s</div>'
          '<figcaption>%s</figcaption></figure>\n'
          % (n, type_chart(dr, br, name, "ct%d" % n, [da[k] for k, _, _ in TYPES], [bos[k] for k, _, _ in TYPES]),
             prose("ct-chart-caption", district=name)))
        rows = []
        for k, lab, _ in TYPES:
            rows.append('<tr><th scope="row">%s</th>%s<td class="n">%s</td><td class="n">%s</td>'
                        '%s<td class="n">%s</td><td class="n">%s</td></tr>' % (
                            e(lab), count_td(da[k]), share(da[k], totals[str(n)]), rate(da[k], units[str(n)]),
                            count_td(bos[k]), share(bos[k], totals["boston"]), rate(bos[k], units["boston"])))
        dm = main["districts"][n - 1]
        rows.append('<tr class="total"><th scope="row">All living-conditions complaints</th><td class="n">%s</td>'
                    '<td class="n">100.0%%</td><td class="n">%s</td><td class="n">%s</td><td class="n">100.0%%</td>'
                    '<td class="n">%s</td></tr>' % (n0(totals[str(n)]), n2(dm["rate"]), n0(totals["boston"]),
                                                            n2(main["boston"]["rate"])))
        head = ('<thead><tr><th scope="col" rowspan="2">Type</th><th scope="colgroup" colspan="3" class="grp">%s</th>'
                '<th scope="colgroup" colspan="3" class="grp">Boston</th></tr>'
                '<tr>%s%s</tr></thead>' % (name, *(
                    '<th scope="col" class="n">Complaints</th><th scope="col" class="n">Share of complaints</th>'
                    '<th scope="col" class="n">Per 1,000 rental units</th>',) * 2))
        a(bd.table_box("ct-t-%d" % n, prose("ct-table-caption", district=name), head, "<tbody>%s</tbody>" % "".join(rows)))
        a("</section>\n")
    a('<p class="note">%s</p>\n' % prose("ct-rounding"))
    a('<h2 id="defs">What each type includes</h2>\n<dl class="defs">%s</dl>\n' % "".join(
        "<div><dt>%s</dt><dd>%s</dd></div>" % (e(lab), prose(blk)) for _, lab, blk in TYPES))
    a(methods(prose, pv, ("source-1", "source-2", "source-3", "source-6")))
    a('<p>Page link: <span class="page-link">%s</span></p>\n</section>\n' % e(link))
    a(actions())
    a("</main>\n<script>%s</script>\n</body>\n</html>\n" % script)
    expect = {"ct-intro", "label-main-start", "label-rest", "hwc-link", "ct-types", "ct-few", "ct-chart-caption",
              "ct-table-caption", "ct-rounding", "source-1", "source-2", "source-3", "source-6"} | {b for _, _, b in TYPES}
    return finish("".join(p), prose, labels, expect)


# ---------------------------------------------------------------- heat by month

HEAT_CSS = (
    ".hm-chart{margin:12px 0 4px;max-width:760px;position:relative}.hm-chart svg{display:block;width:100%;height:auto}"
    ".hm-chart text{font-family:var(--sans);font-size:12px;fill:var(--ink)}.hm-chart .tick{fill:var(--ink-3);font-size:11px}"
    ".hm-chart .grid{stroke:var(--line);stroke-width:1}.hm-chart .axis{stroke:var(--ink-3);stroke-width:1}"
    ".hm-chart .ld{fill:none;stroke:var(--teal);stroke-width:2;stroke-linejoin:round}"
    ".hm-chart .lb{fill:none;stroke:var(--ink-3);stroke-width:2;stroke-dasharray:6 3;stroke-linejoin:round}"
    ".hm-chart .pd{fill:var(--teal);stroke:#fff;stroke-width:1.5}.hm-chart .pd.o{fill:#fff;stroke:var(--teal);stroke-width:1.5}"
    ".hm-chart .pb{fill:var(--ink-3);stroke:#fff;stroke-width:1.5}.hm-chart .pb.o{fill:#fff;stroke:var(--ink-3);stroke-width:1.5}"
    ".hm-chart .xh{stroke:var(--ink-2);stroke-width:1}.hm-chart .hit{fill:transparent}"
    ".tip{position:absolute;pointer-events:none;background:var(--surface);border:1px solid var(--line-2);border-radius:4px;"
    "padding:6px 8px;font-size:13px;line-height:1.35;box-shadow:0 1px 2px rgba(15,23,42,.08);max-width:240px}"
    ".tip strong{display:block}"
    ".hkey{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13px;margin:4px 0}.hkey span{display:inline-flex;align-items:center;gap:6px}"
    ".hkey svg{width:28px;height:12px}"
    ".hm-view h2{margin-top:24px}.hm-view tbody th{white-space:nowrap}"
    ".chart-scroll{position:relative;overflow-x:auto}"
    "@media (max-width:640px){.hm-chart .chart-scroll>svg{min-width:600px}}"
    "@media print{.hm-chart{max-width:6.8in}.tip{display:none!important}.hm-view .table-scroll{break-inside:auto}"
    ".hm-view table{break-inside:auto}.hkey{font-size:8pt}}"
)
COLD = ("10", "11", "12", "01", "02", "03")


def heat_chart(months, series, ymax, uid):
    """Line chart: series is [(cls, rates, counts)], first the district (if any), then Boston."""
    lw, top, pw, ph = 44, 22, 690, 220
    w, h = lw + pw + 12, top + ph + 30
    n = len(months)
    x = lambda i: lw + pw * (i + 0.5) / n  # noqa: E731
    y = lambda v: top + ph - ph * v / ymax  # noqa: E731
    o = ['<svg viewBox="0 0 %d %d" role="img" aria-labelledby="%s-t" data-n="%d">' % (w, h, uid, n),
         '<title id="%s-t">Heat complaints chart</title>' % uid]
    step = 0.5 if ymax <= 3 else 1
    v = 0.0
    while v <= ymax + 1e-9:
        o.append('<line class="grid" x1="%d" y1="%.1f" x2="%d" y2="%.1f"/><text class="tick" x="%d" y="%.1f" '
                 'text-anchor="end" dominant-baseline="central">%s</text>' % (lw, y(v), lw + pw, y(v), lw - 6, y(v), "%.1f" % v))
        v += step
    o.append('<text class="tick" x="%d" y="%d" text-anchor="start">per 1,000</text>' % (lw + 4, top - 4))
    for i, m in enumerate(months):
        if m[5:] in ("01", "07"):
            o.append('<line class="axis" x1="%.1f" y1="%d" x2="%.1f" y2="%d"/><text class="tick" x="%.1f" y="%d" '
                     'text-anchor="middle">%s %s</text>' % (x(i), top + ph, x(i), top + ph + 4, x(i), top + ph + 16,
                                                           "Jan" if m[5:] == "01" else "Jul", m[:4]))
    o.append('<line class="axis" x1="%d" y1="%d" x2="%d" y2="%d"/>' % (lw, top + ph, lw + pw, top + ph))
    o.append('<line class="xh" id="%s-x" x1="0" y1="%d" x2="0" y2="%d" hidden/>' % (uid, top, top + ph))
    for cls, rates, counts in reversed(series):
        pts = " ".join("%.1f,%.1f" % (x(i), y(r)) for i, r in enumerate(rates))
        o.append('<polyline class="l%s" points="%s"/>' % (cls, pts))
    for cls, rates, counts in reversed(series):
        for i, (r, c) in enumerate(zip(rates, counts)):
            o.append('<circle class="p%s%s" cx="%.1f" cy="%.1f" r="%s"/>' % (cls, " o" if c < FEW else "", x(i), y(r),
                                                                             "3.2" if c < FEW else "3"))
    for i in range(n):
        o.append('<rect class="hit" data-i="%d" x="%.1f" y="%d" width="%.1f" height="%d"/>' % (i, lw + pw * i / n, top, pw / n, ph))
    o.append("</svg>")
    return "".join(o)


def heat_key(district):
    items = []
    if district:
        items.append('<span><svg viewBox="0 0 28 12" aria-hidden="true"><line x1="0" y1="6" x2="28" y2="6" stroke="#0f766e" '
                     'stroke-width="2"/><circle cx="14" cy="6" r="3" fill="#0f766e"/></svg>%s</span>' % district)
    items.append('<span><svg viewBox="0 0 28 12" aria-hidden="true"><line x1="0" y1="6" x2="28" y2="6" stroke="#475569" '
                 'stroke-width="2" stroke-dasharray="6 3"/><circle cx="14" cy="6" r="3" fill="#475569"/></svg>Boston</span>')
    items.append('<span><svg viewBox="0 0 28 12" aria-hidden="true"><circle cx="14" cy="6" r="3.2" fill="#fff" '
                 'stroke="#475569" stroke-width="1.5"/></svg>Open circle: %s</span>' % FEW_WORDS)
    return '<p class="hkey">%s</p>' % "".join(items)


SCRIPT_TIP = (
    "var cs=d.querySelectorAll('.hm-chart');for(var c=0;c<cs.length;c++){(function(f){"
    "var svg=f.querySelector('svg'),tip=f.querySelector('.tip'),xh=svg.querySelector('.xh'),"
    "tb=d.getElementById(f.getAttribute('data-table')),hs=tb.querySelectorAll('thead tr:last-child th');"
    "var hits=svg.querySelectorAll('.hit');function off(){tip.hidden=true;xh.setAttribute('hidden','');}"
    "for(var i=0;i<hits.length;i++){(function(r){r.addEventListener('mouseenter',function(){"
    "var k=+r.getAttribute('data-i'),row=tb.querySelectorAll('tbody tr')[k],cells=row.children,"
    "cx=+r.getAttribute('x')+(+r.getAttribute('width'))/2;xh.setAttribute('x1',cx);xh.setAttribute('x2',cx);"
    "xh.removeAttribute('hidden');while(tip.firstChild){tip.removeChild(tip.firstChild);}"
    "var s=d.createElement('strong');s.textContent=cells[0].textContent;tip.appendChild(s);"
    "for(var j=1;j<cells.length;j++){if(!cells[j].textContent){continue;}var t=d.createElement('div');"
    "t.textContent=hs[j].getAttribute('data-tip')+': '+cells[j].textContent;tip.appendChild(t);}"
    "tip.hidden=false;var bw=svg.getBoundingClientRect(),sc=bw.width/svg.viewBox.baseVal.width,"
    "left=cx*sc+12;if(left+tip.offsetWidth>bw.width){left=cx*sc-tip.offsetWidth-12;}"
    "tip.style.left=left+'px';tip.style.top='8px';});})(hits[i]);}"
    "svg.addEventListener('mouseleave',off);})(cs[c]);}"
)


def render_heat(data, dj, blocks, labels):
    prose = bd.Prose(blocks)
    pv = dj["provenance"]
    main = dj["counts"][0]
    units = {str(d["district"]): d["rental_units"] for d in main["districts"]}
    units["boston"] = main["boston"]["rental_units"]
    hm = data["heat"]
    months = hm["months"]
    if months[0] != "2023-01" or months[-1] != hm["last_complete_month"]:
        raise Refused("heat months are not January 2023 to the last complete month")
    areas = hm["areas"]
    for n in DISTRICTS:  # 2025 by month adds up to the 2025 heat type count on the complaint types page
        if sum(c for m, c in zip(months, areas[str(n)]) if m.startswith("2025")) != data["types_2025"]["areas"][str(n)]["heat"]:
            raise Refused("2025 heat by month differs from the complaint types")
    rates = {a: [c * 1000.0 / units[a] for c in v] for a, v in areas.items()}
    top = max(max(v) for v in rates.values())
    ymax = (int(top / 0.5) + 1) * 0.5
    first, last = month_name(months[0]), month_name(months[-1])
    script = "(function(){var d=document;" + SCRIPT_PICK + SCRIPT_TIP + SCRIPT_PRINT + "})();"
    link = "%s/districts/heat-by-month" % SITE
    p = [view_head("Heat complaints by month | RateMyPlace", script, HEAT_CSS)]
    a = p.append
    a(bd.site_header(link))
    a(bd.site_nav("heat-by-month.html"))
    a('<main id="main" class="wrap">\n')
    a('<p class="eyebrow">Council districts</p>\n<h1>Heat complaints by month</h1>\n')
    a('<p class="intro">%s</p>\n' % prose("hm-intro", first=first, last=last, snapshot=long_date(pv["snapshot_date"])))
    a('<p class="label-line">%s %s</p>\n' % (prose("label-main-start"), prose("label-rest")))
    a(hwc_line(prose))
    a('<p class="note">%s</p>\n' % prose("hm-what"))
    why = prose("hm-why-rates")
    a('<p class="note"><strong>%s</strong>%s</p>\n' % ("Why rates.", why[len("Why rates."):]))
    a('<p class="note">%s</p>\n' % prose("hm-few"))
    a(picker([("boston", "Boston")] + [("district-%d" % n, "District %d" % n) for n in DISTRICTS], "pick-v", "Show"))
    for key in ["boston"] + [str(n) for n in DISTRICTS]:
        name = "Boston" if key == "boston" else "District %s" % key
        vid = "boston" if key == "boston" else "district-%s" % key
        areas_name = "Boston" if key == "boston" else "%s and Boston" % name
        series = [] if key == "boston" else [("d", rates[key], areas[key])]
        series.append(("b", rates["boston"], areas["boston"]))
        a('<section class="hm-view" id="%s" data-view="%s" aria-labelledby="hm-h-%s">' % (vid, vid, key))
        a('<h2 id="hm-h-%s">%s</h2>\n' % (key, name))
        if key != "boston":
            a(bd.back_link(int(key)))  # T17: shown when this district is set
        for k2 in ([key] if key == "boston" else [key, "boston"]):
            tot = sum(areas[k2])
            cold = sum(c for m, c in zip(months, areas[k2]) if m[5:] in COLD)
            a('<p class="note">%s</p>\n' % prose("hm-summary", area="Boston" if k2 == "boston" else name, total=n0(tot),
                                                 first=first, last=last, cold=n0(cold), pct=ed.share_half_up(cold, tot)))
        if key != "boston":
            under = sum(1 for c in areas[key] if c < FEW)
            a('<p class="note">%s</p>\n' % prose("hm-district-few", district=name, under=under, months=len(months)))
        tid = "hm-t-%s" % key
        a('<figure class="hm-chart" data-table="%s"><div class="chart-scroll" role="region" aria-labelledby="hm%s-t" tabindex="0">'
          '%s<div class="tip" hidden></div></div><figcaption>%s %s</figcaption></figure>\n'
          % (tid, key, heat_chart(months, series, ymax, "hm%s" % key), heat_key(None if key == "boston" else name),
             prose("hm-chart-caption", areas=areas_name)))
        cols = [key] if key == "boston" else [key, "boston"]
        head = '<thead><tr><th scope="col" data-tip="Month">Month</th>'
        for c in cols:
            nm = "Boston" if c == "boston" else name
            head += ('<th scope="col" class="n" data-tip="%s, complaints">%s heat complaints</th>'
                     '<th scope="col" class="n" data-tip="%s, per 1,000">%s per 1,000 rental units</th>'
                     % (nm, nm, nm, nm))
        head += "</tr></thead>"
        rows = []
        for i, m in enumerate(months):
            cells = "".join('%s<td class="n">%s</td>' % (count_td(areas[c][i]), rate(areas[c][i], units[c]))
                            for c in cols)
            rows.append('<tr><th scope="row">%s</th>%s</tr>' % (month_name(m), cells))
        a(bd.table_box(tid, prose("hm-table-caption", areas=areas_name), head, "<tbody>%s</tbody>" % "".join(rows)))
        yrows = []
        for yr in ("2023", "2024", "2025", "2026"):
            lab = "2026 so far" if yr == "2026" else yr
            cells = ""
            for c in cols:
                s = sum(x for m, x in zip(months, areas[c]) if m.startswith(yr))
                cells += '%s<td class="n">%s</td>' % (count_td(s), rate(s, units[c]))
            yrows.append('<tr><th scope="row">%s</th>%s</tr>' % (lab, cells))
        yhead = head.replace('data-tip="Month">Month', 'data-tip="Year">Year')
        a('<h3 id="hm-y-%s">Heat complaints by year</h3>\n' % key)
        a(bd.table_box("hm-y-t-%s" % key, prose("hm-years-caption", areas=areas_name, last=last), yhead,
                       "<tbody>%s</tbody>" % "".join(yrows)))
        a("</section>\n")
    a(methods(prose, pv, ("source-1", "source-2", "source-3", "source-6")))
    a('<p>Page link: <span class="page-link">%s</span></p>\n</section>\n' % e(link))
    a(actions())
    a("</main>\n<script>%s</script>\n</body>\n</html>\n" % script)
    expect = {"hm-intro", "label-main-start", "label-rest", "hwc-link", "hm-what", "hm-why-rates", "hm-few", "hm-summary",
              "hm-district-few", "hm-chart-caption", "hm-table-caption", "hm-years-caption", "source-1", "source-2",
              "source-3", "source-6"}
    return finish("".join(p), prose, labels, expect)


# ---------------------------------------------------------------- one-pager

ONE_CSS = (
    ".op h2{font-size:18px;margin:18px 0 4px}.op .headline{font-size:17px}.op .table-scroll{max-width:640px}"
    ".op .caution{font-weight:600;color:var(--ink-2);border-left:3px solid var(--teal);padding-left:10px}"
    ".op .pd{font-size:16px;font-weight:600;margin:6px 0 2px}.op .cap{font-size:13px;color:var(--ink-3);font-weight:500}"
    ".op .srcs{font-size:13px;color:var(--ink-2)}.op .srcs h3,.op .srcs ol,.op .srcs li{display:inline;font-size:inherit;"
    "margin:0;padding:0}.op .srcs h3::after{content:\": \"}.op .srcs ol li+li::before{content:\"; \"}"
    "@page{size:letter;margin:0.5in 0.6in}"
    "@media print{.op{font-size:10pt;line-height:1.3}.op h1{font-size:24pt;margin:0 0 4px}.op .eyebrow{margin:8px 0 0}"
    ".op .headline{font-size:12pt;line-height:1.35;margin:0 0 4px}.op h2{font-size:12pt;margin:12px 0 3px}"
    ".op .label-line{font-size:9pt;margin:0 0 4px}.op p{margin:0 0 4px}.op .table-scroll{max-width:5.6in;margin:2px 0 4px}"
    ".op table{font-size:9.5pt}.op caption{font-size:8.5pt}.op th,.op td{padding:1px 8px 1px 0}"
    ".op .pd{font-size:10.5pt;margin:4px 0 1px}.op .cap,.op .srcs{font-size:8.5pt}.op .caution{font-size:9.5pt}"
    ".op .foot{margin-top:10px;font-size:9pt}}"
)


class ViewProse(bd.Prose):
    """The district pages' Prose, which lets only listed owner blocks take fill-ins. The one owner block of these
    views that does is her fines line, whose two figures come from the data; its result is pinned to her sentence."""
    FILL_INS = ("op-fines",)

    def __call__(self, block_id, **fill):
        if not (fill and block_id in self.FILL_INS):
            return super().__call__(block_id, **fill)
        text = self.blocks[block_id]["text"].format(**fill)
        self.used.add(block_id)
        self.outputs.append(text)
        return html.escape(text, quote=False)


def fines_line(prose, dj, trash_owners=None):
    """Her fines line (2026-12-05), filled from the data: owners with points from unpaid fines over $1,000, per
    owner, with every Public Works ticket and without the trash and snow tickets. Refused unless the figures are the
    ones her words state, and unless the trash pages' own file gives the same two."""
    src = dj["ordinance_points"]["point_sources"]
    every = src["all_tickets"]["unpaid_fines_over_1000"]
    without = src["without_trash_and_snow"]["unpaid_fines_over_1000"]
    if trash_owners is not None and (trash_owners["base"], trash_owners["after_all_12"]) != (every, without):
        raise Refused("the trash pages' owner counts differ from the district pages'")
    text = prose("op-fines", every=bd.n0(every), without=bd.n0(without))
    if html.unescape(text) != FINES_LINE:
        raise Refused("the fines line is not her approved sentence: the figures differ")
    return text


def render_one_pager(dj, blocks, labels, n, trash_owners=None):
    prose = ViewProse(blocks)
    pv = dj["provenance"]
    name = "District %d" % n
    main = dj["counts"][0]
    d = main["districts"][n - 1]
    bos = main["boston"]
    if not bd.check_shown(d):
        raise Refused("a district under 20 complaints")
    sentence = bd.headline_sentence(dj, n)
    bd.check_within(dj)
    link = "%s/districts/%d" % (SITE, n)
    script = "(function(){var d=document;" + SCRIPT_PRINT + "})();"
    p = [bd.head("%s: one-page summary | RateMyPlace" % name, script, extra_css=VIEWS_CSS + ONE_CSS, base="../")]
    a = p.append
    a(bd.site_header(link))
    a('<main id="main" class="wrap op">\n')
    a('<p class="eyebrow">One-page summary</p>\n<h1>%s</h1>\n' % name)
    a('<p class="headline">%s %s %s</p>\n' % (
        prose("headline-1", district=name, rate=bd.n1(d["rate"]), boston_rate=bd.n1(bos["rate"])),
        prose("headline-" + sentence), prose("headline-3", district=name)))
    a('<p class="label-line">%s %s</p>\n' % (prose("label-main-start"), prose("label-rest")))
    a('<h2 id="rate">Main rate</h2>\n')
    head = ('<thead><tr><th scope="col">Area</th><th scope="col" class="n">Complaints</th>'
            '<th scope="col" class="n">Rental units</th><th scope="col" class="n">Rate per 1,000 rental units</th></tr></thead>')
    body = ('<tbody><tr><th scope="row">%s</th><td class="n">%s</td><td class="n">%s</td><td class="n">%s</td></tr>'
            '<tr class="boston"><th scope="row">Boston</th><td class="n">%s</td><td class="n">%s</td><td class="n">%s</td></tr>'
            '</tbody>' % (name, few(d["complaints"]), n0(d["rental_units"]), n2(d["rate"]), few(bos["complaints"]),
                          n0(bos["rental_units"]), n2(bos["rate"])))
    a(bd.table_box("op-rate", prose("op-rate-caption", district=name), head, body))
    a('<h2 id="key">Key numbers</h2>\n')
    cit, age = dj["citations_2025"], dj["age_before_1920"]
    dk, bk = "district_%d" % n, "boston"
    for k in (dk, bk):
        if cit[k]["rental_units"] != (d if k == dk else bos)["rental_units"]:
            raise Refused("citation rental units differ from the main count")
    def flagged(shown, count):
        """A figure, with the few-cases pill when the count it rests on is under 20 (fix round F2)."""
        return shown + (' <span class="few">%s</span>' % FEW_WORDS if count < FEW else "")
    rows = [("Citations per 1,000 rental units",
             flagged(cit[dk]["citations_per_1000_rental_units"], cit[dk]["citations"]),
             flagged(cit[bk]["citations_per_1000_rental_units"], cit[bk]["citations"])),
            ("Buildings with a citation per 1,000 rental units",
             flagged(cit[dk]["buildings_with_a_citation_per_1000_rental_units"], cit[dk]["buildings_with_a_citation"]),
             flagged(cit[bk]["buildings_with_a_citation_per_1000_rental_units"], cit[bk]["buildings_with_a_citation"])),
            ("Share of rental buildings built before 1920",
             flagged(age[dk]["share_percent"] + "%", age[dk]["built_before_1920"]),
             flagged(age[bk]["share_percent"] + "%", age[bk]["built_before_1920"]))]
    head = ('<thead><tr><th scope="col">Figure</th><th scope="col" class="n">%s</th><th scope="col" class="n">Boston</th>'
            '</tr></thead>' % name)
    body = "<tbody>%s</tbody>" % "".join('<tr><th scope="row">%s</th><td class="n">%s</td><td class="n">%s</td></tr>'
                                         % (e(x), y, z) for x, y, z in rows)
    a(bd.table_box("op-key", prose("op-key-caption", district=name), head, body))
    pts = dj["ordinance_points"]
    a('<h2 id="points">%s</h2>\n' % prose("points-heading"))
    a('<p class="caution">%s</p>\n' % prose("points-label"))
    owned = pts["owners_with_at_least_one_point"][dk]
    pill = ' <span class="few">%s</span>' % FEW_WORDS if isinstance(owned, dict) or owned < FEW else ""
    a('<p class="pd">%s%s</p>\n' % (prose("points-district", district=name, count=bd.owners(owned)), pill))
    # her fines line of 2026-12-05 in place of the two method lines (her answers, item 2)
    a('<p class="cap">%s</p>\n' % fines_line(prose, dj, trash_owners))
    # her ISD ask of 2026-12-05 (her answers, item 5): approved, so no draft tag
    isd = prose("op-isd-ask")
    if blocks["op-isd-ask"]["kind"] != "owner" or html.unescape(isd) != ISD_ASK:
        raise Refused("the ISD ask is not her approved wording of 2026-12-05")
    a('<h2 id="isd">Ask for ISD</h2>\n<p>%s</p>\n' % isd)
    a('<p class="note">%s</p>\n' % prose("op-more"))
    a('<div class="srcs"><h3 id="op-src">Data sources</h3><ol aria-labelledby="op-src">%s</ol></div>\n'
      % "".join("<li>%s</li>" % prose(k) for k in SOURCES + POINT_SOURCES))
    a('<p class="foot">Page link: <span class="page-link">%s</span><br>How we counted: '
      '<a class="page-link" href="https://%s/districts/how-we-counted">%s/districts/how-we-counted</a></p>\n'
      % (e(link), SITE, SITE))
    # (the live address, not a relative one: the PDF keeps a link's target, and a relative link would print this
    # computer's folder into it)
    a('<p class="no-print"><a href="one-pager.pdf">Download one-pager</a></p>\n')
    a(actions())
    a("</main>\n<script>%s</script>\n</body>\n</html>\n" % script)
    expect = {"headline-1", "headline-" + sentence, "headline-3", "label-main-start", "label-rest", "op-rate-caption",
              "op-key-caption", "points-heading", "points-label", "points-district", "op-fines", "op-isd-ask",
              "op-more"} | set(SOURCES) | set(POINT_SOURCES)
    return finish("".join(p), prose, labels, expect)


# ---------------------------------------------------------------- the build

def load(root, trash_path=None, need_trash=True):
    with open(os.path.join(root, VIEWS), encoding="utf-8") as f:
        data = json.load(f)
    with open(os.path.join(root, GEO), encoding="utf-8") as f:
        geo = json.load(f)
    with open(os.path.join(root, bd.DATA), encoding="utf-8") as f:
        dj = json.load(f)
    if data["provenance"]["engine_commit"] != dj["provenance"]["engine_commit"] or \
            data["provenance"]["snapshot_manifest_sha256"] != dj["provenance"]["snapshot_manifest_sha256"]:
        raise Refused("views.json and districts.json are not from the same run")
    trash = None
    if need_trash:
        path = trash_path or os.path.join(root, TRASH)
        if not os.path.isfile(path):
            raise Refused("data/trash-wards.json is missing: the ward map is not built without the real ticket counts")
        with open(path, encoding="utf-8") as f:
            trash = check_trash(json.load(f))
    return data, geo, dj, trash


def render_all(root=HERE, trash_path=None, ward_map=True, fixture=False):
    """path relative to dist/districts -> page text. A fixture build is the ward map alone: the other pages do not
    read the trash file, so a test build of them would only be a second copy."""
    data, geo, dj, trash = load(root, trash_path, ward_map)
    blocks, labels = load_blocks(root)
    pages = {}
    if ward_map:
        pages["ward-map.html"], _ = render_ward_map(data, geo, dj, trash, blocks, labels, fixture)
    if fixture:
        return pages, blocks
    pages["complaint-types.html"] = render_types(data, dj, blocks, labels)
    pages["heat-by-month.html"] = render_heat(data, dj, blocks, labels)
    owners = None
    if os.path.isfile(os.path.join(root, bt.DATA)):
        with open(os.path.join(root, bt.DATA), encoding="utf-8") as f:
            owners = json.load(f)["owners"]
    for n in DISTRICTS:
        pages["%d/one-pager.html" % n] = render_one_pager(dj, blocks, labels, n, owners)
    return pages, blocks


def main(root=HERE, out_dir=None, trash_path=None, ward_map=True, fixture=False, pdf=False):
    """Write the pages under out_dir. With pdf, also print the one-pagers into a new temporary folder outside
    dashboard/council-preview (its tests read every file in it as text) and return that folder."""
    pages, _ = render_all(root, trash_path, ward_map, fixture)
    out_dir = out_dir or os.path.join(root, OUT_DIR)
    for rel, text in pages.items():
        path = os.path.join(out_dir, *rel.split("/"))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
    pdf_dir = None
    if pdf:
        pdf_dir = tempfile.mkdtemp(prefix="rmp-one-pagers-")
        print(make_pdfs(out_dir, pdf_dir).strip())
    return out_dir, sorted(pages), pdf_dir


def make_pdfs(html_dir, pdf_dir):
    script = os.path.join(HERE, "make_one_pagers.cjs")
    r = subprocess.run(["node", script, os.path.abspath(html_dir), os.path.abspath(pdf_dir)],
                       capture_output=True, text=True)
    if r.returncode != 0:
        raise Refused("the one-pager PDFs were not made: " + (r.stderr or r.stdout)[-400:])
    return r.stdout


def built_files(ward_map=True):
    """The pages this build owns under public/districts/, besides the nine <n>/one-pager.pdf."""
    rels = (["ward-map.html"] if ward_map else []) + ["complaint-types.html", "heat-by-month.html"]
    return rels + ["%d/one-pager.html" % n for n in DISTRICTS]


def publish(out_dir, pdf_dir, ward_map=True):
    """Copy this build's pages and PDFs, byte for byte, into public/districts/ (the district pages' own files are
    untouched)."""
    pairs = [(os.path.join(out_dir, *rel.split("/")), rel) for rel in built_files(ward_map)]
    pairs += [(os.path.join(pdf_dir, str(n), "one-pager.pdf"), "%d/one-pager.pdf" % n) for n in DISTRICTS]
    for src, rel in pairs:
        dst = os.path.join(PUBLIC, *rel.split("/"))
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copyfile(src, dst)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--without-ward-map", action="store_true")
    ap.add_argument("--trash-fixture", action="store_true",
                    help="test build from the fixture into dist/fixture/districts/ (never published)")
    ap.add_argument("--pdf", action="store_true")
    ap.add_argument("--publish", action="store_true")
    args = ap.parse_args()
    try:
        if args.trash_fixture:
            if args.publish or args.pdf:
                raise Refused("a fixture build is the ward map alone: never published, no PDFs")
            # under dist/ (ignored by git), beside the real build, with the fonts the pages load
            out, rels, pdf_dir = main(out_dir=os.path.join(HERE, "dist", "fixture", "districts"),
                             trash_path=os.path.join(HERE, TRASH_FIXTURE), fixture=True, pdf=args.pdf)
            os.makedirs(os.path.join(out, bd.FONT_DIR), exist_ok=True)
            for name in bd.FONT_FILES:
                shutil.copyfile(os.path.join(HERE, bd.FONT_DIR, name), os.path.join(out, bd.FONT_DIR, name))
        else:
            if args.publish and not args.pdf:
                raise Refused("--publish needs --pdf, so the PDFs match the pages")
            out, rels, pdf_dir = main(ward_map=not args.without_ward_map, pdf=args.pdf)
            if args.publish:
                publish(out, pdf_dir, ward_map=not args.without_ward_map)
                print("Published to %s" % PUBLIC)
    except (Refused, ValueError) as ex:
        print("Refused: %s" % ex, file=sys.stderr)
        sys.exit(2)
    print("Wrote %d files under %s" % (len(rels), out))
    if pdf_dir:
        print("PDFs printed under %s" % pdf_dir)
