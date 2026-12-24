"""Build the council preview page from data/counts.json.

    python -I -B build.py

Reads only data/counts.json, prose-sources.md and (when it is there) opening.md, all inside
this folder, and writes dist/index.html. No network, no clock, no randomness: two builds from
the same inputs are identical byte for byte. Standard library only.

Without opening.md the page shows a marked placeholder where the opening goes, and the build
prints a warning to stderr: such a page must not be deployed.
"""

import html
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
COUNTS = os.path.join("data", "counts.json")
PROSE = "prose-sources.md"
OPENING = "opening.md"
OUT = os.path.join("dist", "index.html")

UNDER_MINIMUM = "under the minimum"
NO_DISTRICT = "no district"
MIN_COMPLAINTS = 20
DISTRICT_UNDER_MIN_TEXT = "under the minimum (fewer than 20 complaints)"
DISTRICT_COMPLAINTS_UNDER_MIN_TEXT = "fewer than 20 complaints"
WARD_NO_RATE_TEXT = "not shown (fewer than 20 complaints)"
OPENING_PLACEHOLDER = "Opening text to come."
OPENING_WARNING = ("Warning: opening.md is missing, so the page shows the placeholder "
                   "\"Opening text to come.\" The page must not be deployed without the opening.")
D7_OTHER_WAYS = 21  # Table 4's caption says "the baseline and 21 other ways of counting"
MARKED = 7  # District 7 is marked in the chart and the district table


# ---------------------------------------------------------------- inputs

def read_prose(path):
    """Blocks of prose-sources.md: id -> {'source', 'kind', 'text'}."""
    blocks = {}
    cur = None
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
        if not b["text"] or not b["source"] or not b["kind"]:
            raise ValueError("incomplete prose block: " + k)
    return blocks


def read_opening(path):
    """Paragraphs of opening.md, or None when the file is not there.

    Plain paragraphs separated by blank lines. No markdown processing: the text of each paragraph
    is kept as written (its line breaks included) and only HTML-escaped when the page is built.
    """
    if not os.path.isfile(path):
        return None
    with open(path, encoding="utf-8-sig") as f:
        lines = f.read().splitlines()
    paras, cur = [], []
    for line in lines:
        if line.strip():
            cur.append(line)
        elif cur:
            paras.append("\n".join(cur))
            cur = []
    if cur:
        paras.append("\n".join(cur))
    if not paras:
        raise ValueError("opening.md is empty")
    return paras


class Prose:
    """Hands out prose blocks and records which were used, so tests can check every one is."""

    def __init__(self, blocks):
        self.blocks = blocks
        self.used = []

    def __call__(self, block_id, **fill):
        b = self.blocks[block_id]
        if block_id in self.used:
            raise ValueError("prose block used twice: " + block_id)
        self.used.append(block_id)
        text = b["text"]
        if fill:
            if not b["kind"].startswith("own"):
                raise ValueError("only own blocks take values: " + block_id)
            text = text.format(**fill)
        elif "{" in text:
            raise ValueError("unfilled value in prose block: " + block_id)
        return html.escape(text, quote=False)


# ---------------------------------------------------------------- formatting

def e(s):
    return html.escape(str(s), quote=True)


def n0(x):
    return "{:,}".format(int(x))


def n2(x):
    return "{:.2f}".format(float(x))


def pct(x):
    x = float(x)
    if x == 1.0:
        return "100%"
    return "{:.1f}%".format(x * 100)


def is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def mark(d):
    """District label; District 7 also carries a diamond and the words, so colour is never the cue."""
    if d == MARKED:
        return ('District 7 <span class="mark" aria-hidden="true">&#9670;</span>'
                '<span class="vh"> (marked)</span>')
    return "District %d" % d


# ---------------------------------------------------------------- chart

def chart_svg(counts, prose):
    ds = counts["districts"]
    boston = counts["boston"]["rate"]
    W, left, right = 380, 76, 366
    top, row_h = 62, 26
    H = top + row_h * len(ds) + 40
    lo_dom, hi_dom = -5.0, 60.0

    def x(v):
        return round(left + (float(v) - lo_dom) / (hi_dom - lo_dom) * (right - left), 2)

    out = []
    out.append('<svg viewBox="0 0 %d %d" role="img" aria-labelledby="chart-title chart-desc" '
               'xmlns="http://www.w3.org/2000/svg">' % (W, H))
    out.append('<title id="chart-title">Chart 1. Rate per 1,000 rental units by council district, calendar 2025</title>')
    out.append('<desc id="chart-desc">%s</desc>' % prose("chart-desc"))
    # legend: what each mark is, on the chart itself
    out.append('<g class="legend-svg">')
    out.append('<rect x="2" y="7" width="22" height="12" class="b95"/>'
               '<text x="30" y="17">95% limits</text>')
    out.append('<line x1="128" y1="13" x2="150" y2="13" class="l998"/>'
               '<line x1="128" y1="8" x2="128" y2="18" class="l998"/>'
               '<line x1="150" y1="8" x2="150" y2="18" class="l998"/>'
               '<text x="156" y="17">99.8% limits</text>')
    out.append('<circle cx="13" cy="37" r="5" class="dot"/><text x="30" y="41">District rate</text>')
    out.append('<path d="M139 30 L146 37 L139 44 L132 37 Z" class="dot"/>'
               '<text x="156" y="41">District 7</text>')
    out.append('<line x1="244" y1="37" x2="266" y2="37" class="bos"/>'
               '<text x="272" y="41">Boston&#8217;s rate</text>')
    out.append('</g>')
    y0, y1 = top - 6, top + row_h * len(ds)
    # gridlines and axis
    for t in range(0, 61, 10):
        cls = "zero" if t == 0 else "grid"
        out.append('<line x1="%s" y1="%d" x2="%s" y2="%d" class="%s"/>' % (x(t), y0, x(t), y1, cls))
        out.append('<text x="%s" y="%d" class="tick" text-anchor="middle">%d</text>' % (x(t), y1 + 14, t))
    out.append('<text x="%s" y="%d" class="tick" text-anchor="middle">Rate per 1,000 rental units</text>'
               % (round((left + right) / 2, 2), y1 + 32))
    for i, d in enumerate(ds):
        cy = top + row_h * i + row_h / 2
        num = d["district"]
        if num == MARKED:
            out.append('<rect x="0" y="%s" width="%d" height="%d" class="hl"/>' % (cy - row_h / 2, W, row_h))
        label_cls = "rowlab strong" if num == MARKED else "rowlab"
        label = "District %d" % num
        out.append('<text x="%d" y="%s" class="%s" text-anchor="end">%s</text>'
                   % (left - 6, cy + 4, label_cls, label))
        if not is_num(d["rate"]):
            out.append('<text x="%s" y="%s" class="tick">%s</text>' % (left + 4, cy + 4, e(DISTRICT_UNDER_MIN_TEXT)))
            continue
        a, b = x(d["lower_99_8"]), x(d["upper_99_8"])
        out.append('<line x1="%s" y1="%s" x2="%s" y2="%s" class="l998"/>' % (a, cy, b, cy))
        out.append('<line x1="%s" y1="%s" x2="%s" y2="%s" class="l998"/>' % (a, cy - 6, a, cy + 6))
        out.append('<line x1="%s" y1="%s" x2="%s" y2="%s" class="l998"/>' % (b, cy - 6, b, cy + 6))
        a, b = x(d["lower_95"]), x(d["upper_95"])
        out.append('<rect x="%s" y="%s" width="%s" height="12" class="b95"/>' % (a, cy - 6, round(b - a, 2)))
        rx = x(d["rate"])
        if num == MARKED:
            out.append('<path d="M%s %s L%s %s L%s %s L%s %s Z" class="dot"/>'
                       % (rx, cy - 8, round(rx + 8, 2), cy, rx, cy + 8, round(rx - 8, 2), cy))
        else:
            out.append('<circle cx="%s" cy="%s" r="5" class="dot"/>' % (rx, cy))
    bx = x(boston)
    out.append('<line x1="%s" y1="%d" x2="%s" y2="%d" class="bos"/>' % (bx, y0, bx, y1))
    out.append('<text x="%s" y="%d" class="tick" text-anchor="middle">Boston %s</text>' % (bx, y0 - 2, n2(boston)))
    out.append("</svg>")
    return "".join(out)


# ---------------------------------------------------------------- tables

# Tables are numbered in page order: Table 1 the nine districts (id t1), Table 2 wards (t2),
# Table 3 wards by council district (t3), Table 4 District 7 one change at a time (t4).

def table_districts(counts, prose):
    """Table 1. The nine districts."""
    rows = []
    for d in counts["districts"]:
        num = d["district"]
        cls = ' class="marked"' if num == MARKED else ""
        if is_num(d["rate"]):
            cells = [n0(d["complaints"]), n0(d["rental_units"]), n2(d["rate"]),
                     n2(d["lower_95"]), n2(d["upper_95"]), e(d["class_95"]),
                     n2(d["lower_99_8"]), n2(d["upper_99_8"]), e(d["class_99_8"])]
            tds = "".join('<td class="n">%s</td>' % c if i not in (5, 8) else '<td>%s</td>' % c
                          for i, c in enumerate(cells))
        else:
            tds = ('<td class="n">%s</td><td class="n">%s</td><td colspan="7">%s</td>'
                   % (e(DISTRICT_COMPLAINTS_UNDER_MIN_TEXT), n0(d["rental_units"]), e(DISTRICT_UNDER_MIN_TEXT)))
        tds += '<td class="n">%s</td><td class="n">%s of %s</td>' % (
            pct(d["bar_share"]), pct(d["full_grid_share"]), n0(d["full_grid_cells"]))
        rows.append('<tr%s><th scope="row">%s</th>%s</tr>' % (cls, mark(num), tds))
    b = counts["boston"]
    rows.append('<tr class="boston"><th scope="row">Boston</th><td class="n">%s</td><td class="n">%s</td>'
                '<td class="n">%s</td>%s</tr>' % (n0(b["complaints"]), n0(b["rental_units"]), n2(b["rate"]),
                                                   '<td></td>' * 8))
    head = ('<thead><tr><th scope="col" rowspan="2">District</th><th scope="col" rowspan="2" class="n">Complaints</th>'
            '<th scope="col" rowspan="2" class="n">Rental units</th>'
            '<th scope="col" rowspan="2" class="n">Rate per 1,000 rental units</th>'
            '<th scope="colgroup" colspan="3" class="grp">At 95%</th>'
            '<th scope="colgroup" colspan="3" class="grp">At 99.8%</th>'
            '<th scope="col" rowspan="2" class="n">Bar</th><th scope="col" rowspan="2" class="n">Full grid</th></tr>'
            '<tr><th scope="col" class="n">Lower limit</th><th scope="col" class="n">Upper limit</th><th scope="col">Class</th>'
            '<th scope="col" class="n">Lower limit</th><th scope="col" class="n">Upper limit</th><th scope="col">Class</th></tr>'
            '</thead>')
    return table_box("t1", prose("table1-caption"), head, "<tbody>%s</tbody>" % "".join(rows))


def table_d7(counts, prose):
    """Table 4. District 7 one change at a time: the baseline and exactly 21 other ways of counting."""
    vs = counts["district_7_variants"]
    others = [v for v in vs if v["variant"] != "Baseline"]
    if len(vs) - len(others) != 1 or len(others) != D7_OTHER_WAYS:
        raise ValueError("counts.json must hold the District 7 baseline and exactly %d other District 7 rows "
                         "(the caption says: the baseline and 21 other ways of counting); it holds %d other rows"
                         % (D7_OTHER_WAYS, len(others)))
    rows = []
    for v in counts["district_7_variants"]:
        if is_num(v["district_7"]):
            cells = '<td class="n">%s</td><td class="n">%s</td><td class="n">%s</td><td class="n">%s</td><td class="n">%s</td>' % (
                n2(v["district_7"]), n2(v["boston"]), n2(v["upper_95"]), n2(v["upper_99_8"]), n2(v["width_99_8"]))
        else:
            cells = '<td>%s</td><td class="n">%s</td><td></td><td></td><td></td>' % (
                e(DISTRICT_UNDER_MIN_TEXT), n2(v["boston"]))
        rows.append('<tr><th scope="row">%s</th>%s</tr>' % (e(v["variant"]), cells))
    head = ('<thead><tr><th scope="col">Variant</th><th scope="col" class="n">District 7</th>'
            '<th scope="col" class="n">Boston</th><th scope="col" class="n">Upper 95%</th>'
            '<th scope="col" class="n">Upper 99.8%</th><th scope="col" class="n">99.8% width (x Boston)</th></tr></thead>')
    cap = prose("table2-caption") + ' <span class="cap-note">%s</span>' % prose("table2-units")
    return table_box("t4", cap, head, "<tbody>%s</tbody>" % "".join(rows))


def ward_cells(r):
    """Complaints and rental units always; the rate only when the row has 20 complaints or more."""
    if not is_num(r["complaints"]) or not is_num(r["rental_units"]):
        raise ValueError("a ward or piece without a complaint count or rental units")
    has_rate = "rate" in r
    if has_rate != (r["complaints"] >= MIN_COMPLAINTS) or (has_rate and not is_num(r["rate"])):
        raise ValueError("a ward or piece rate disagrees with the 20-complaint minimum")
    rate = n2(r["rate"]) if has_rate else e(WARD_NO_RATE_TEXT)
    return '<td class="n">%s</td><td class="n">%s</td><td class="n">%s</td>' % (
        n0(r["complaints"]), n0(r["rental_units"]), rate)


def piece_district(p):
    return "no district" if p["district"] == NO_DISTRICT else "District %d" % p["district"]


def table_wards(counts, prose):
    """Table 2. Wards and the pieces of split wards."""
    bodies = []
    for w in counts["wards"]:
        where = "whole ward, District %d" % w["district"] if "district" in w else "whole ward"
        rows = ['<tr class="whole"><th scope="row">Ward %d</th><td>%s</td>%s</tr>'
                % (w["ward"], where, ward_cells(w))]
        for p in w["pieces"]:
            rows.append('<tr class="piece"><th scope="row"><span class="vh">Ward %d, </span>'
                        '<span class="indent" aria-hidden="true">Ward %d piece</span></th><td>%s</td>%s</tr>'
                        % (w["ward"], w["ward"], piece_district(p), ward_cells(p)))
        cls = ' class="split"' if w["pieces"] else ""
        bodies.append("<tbody%s>%s</tbody>" % (cls, "".join(rows)))
    head = ('<thead><tr><th scope="col">Ward</th><th scope="col">Council district</th>'
            '<th scope="col" class="n">Complaints</th><th scope="col" class="n">Rental units</th>'
            '<th scope="col" class="n">Rate per 1,000 rental units</th></tr></thead>')
    cap = (prose("wards-caption") + " " + prose("wards-no-limits") + " " + prose("wards-under-20")
           + ' <span class="cap-note">%s</span>' % prose("wards-placement"))
    return table_box("t2", cap, head, "".join(bodies))


def table_index(counts, prose):
    """Table 3. Wards and ward pieces by council district."""
    by_d = {}
    for w in counts["wards"]:
        if "district" in w:
            by_d.setdefault(w["district"], []).append((w["ward"], "Ward %d (whole ward)" % w["ward"]))
        for p in w["pieces"]:
            by_d.setdefault(p["district"], []).append((w["ward"], "Ward %d (piece)" % w["ward"]))
    keys = sorted(k for k in by_d if k != NO_DISTRICT)
    if NO_DISTRICT in by_d:
        keys.append(NO_DISTRICT)
    rows = []
    for k in keys:
        label = "No district" if k == NO_DISTRICT else "District %d" % k
        rows.append('<tr><th scope="row">%s</th><td>%s</td></tr>'
                    % (label, ", ".join(t for _, t in sorted(by_d[k]))))
    head = '<thead><tr><th scope="col">Council district</th><th scope="col">Wards and ward pieces in it</th></tr></thead>'
    cap = prose("wards-index-caption") + ' <span class="cap-note">%s</span>' % prose("index-placement")
    return table_box("t3", cap, head, "<tbody>%s</tbody>" % "".join(rows))


def table_box(tid, caption, head, body, tall=False):
    cls = "table-scroll tall" if tall else "table-scroll"
    return ('<div class="%s" role="region" aria-labelledby="%s-cap" tabindex="0">'
            '<table id="%s"><caption id="%s-cap">%s</caption>%s%s</table></div>'
            % (cls, tid, tid, tid, caption, head, body))


# ---------------------------------------------------------------- page

CSS = """
:root{--ink:#0f172a;--ink-2:#475569;--line:#e2e8f0;--paper:#f6f4ee;--surface:#ffffff;--teal:#0f766e;
--teal-deep:#115e59;--teal-wash:#f0fdfa;--boston:#64748b;--warn:#92400e;--warn-wash:#fffbeb;--radius:6px;
--sans:"Inter",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;
--display:"Instrument Serif",Georgia,"Times New Roman",serif}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--surface);color:var(--ink);font:400 16px/1.55 var(--sans);overflow-wrap:break-word}
.wrap{max-width:860px;margin:0 auto;padding:0 16px}
a{color:var(--teal);text-underline-offset:2px}
a:hover{color:var(--teal-deep)}
:focus-visible{outline:3px solid var(--teal);outline-offset:2px}
.skip{position:absolute;left:-999px;top:8px;background:var(--surface);padding:8px 12px;z-index:10}
.skip:focus{left:8px}
.vh{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
header.site{border-bottom:1px solid var(--line)}
.head-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;padding-top:12px;padding-bottom:12px}
.wordmark{font:600 18px/1.2 var(--sans);color:var(--ink);letter-spacing:-0.01em}
.preview{margin:0;padding:4px 10px;border:1px solid #fcd34d;border-radius:999px;background:var(--warn-wash);color:var(--warn);font-weight:600;font-size:14px}
h1{font:400 clamp(32px,7vw,48px)/1.1 var(--display);margin:28px 0 10px;letter-spacing:-0.01em}
h2{font:400 clamp(26px,5vw,32px)/1.15 var(--display);margin:40px 0 10px;scroll-margin-top:12px}
p{margin:0 0 12px;max-width:70ch}
.dates{display:flex;flex-wrap:wrap;gap:4px 20px;margin:0 0 16px;padding:0;font-size:14px;color:var(--ink-2)}
.dates div{display:flex;gap:6px}
.dates dt{font-weight:600}
.dates dd{margin:0}
nav.toc{background:var(--paper);border-radius:var(--radius);padding:12px 16px;margin:16px 0 8px;font-size:15px}
nav.toc h2{font:600 14px/1.3 var(--sans);margin:0 0 6px;color:var(--ink-2)}
nav.toc ol{margin:0;padding-left:20px}
nav.toc ol ol{margin:2px 0 4px;columns:2 220px}
nav.toc li{margin:2px 0}
figure{margin:16px 0 8px}
.chart{max-width:560px}
.chart svg{display:block;width:100%;height:auto}
.chart text{font-family:var(--sans);font-size:12px;fill:var(--ink)}
.chart .tick{fill:var(--ink-2);font-size:11px}
.chart .rowlab{fill:var(--ink)}
.chart .strong{font-weight:700}
.chart .grid{stroke:var(--line);stroke-width:1}
.chart .zero{stroke:#94a3b8;stroke-width:1}
.chart .l998{stroke:var(--ink-2);stroke-width:2;fill:none}
.chart .b95{fill:#ccfbf1;stroke:var(--teal);stroke-width:1.5}
.chart .dot{fill:var(--ink);stroke:var(--surface);stroke-width:1.5}
.chart .bos{stroke:var(--boston);stroke-width:2;stroke-dasharray:5 4}
.chart .hl{fill:var(--paper)}
figcaption,caption{font-size:14px;color:var(--ink-2);text-align:left;margin:8px 0;max-width:70ch}
caption{caption-side:top;padding:0 0 8px}
.cap-note{display:block;margin-top:2px}
.table-scroll{overflow-x:auto;margin:12px 0 12px;border:1px solid var(--line);border-radius:var(--radius);padding:0 12px 4px}
.table-scroll.tall{max-height:640px;overflow-y:auto}
table{border-collapse:collapse;width:100%;font-size:14px}
th,td{text-align:left;padding:7px 10px 7px 0;border-bottom:1px solid var(--line);vertical-align:top}
thead th{font-weight:600;color:var(--ink-2);font-size:13px;vertical-align:bottom;background:var(--surface)}
.tall thead th{position:sticky;top:0}
th.grp{text-align:center;border-bottom:1px solid #cbd5e1}
tbody th{font-weight:500;white-space:nowrap}
.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;padding-left:10px}
thead th.n{white-space:normal}
tr.marked th,tr.marked td{background:var(--paper);font-weight:600}
.mark{font-size:12px}
tr.boston th,tr.boston td{border-top:2px solid #cbd5e1}
tr.piece th{padding-left:16px}
tbody + tbody tr:first-child th,tbody + tbody tr:first-child td{border-top:2px solid #cbd5e1}
.note{font-size:15px}
ul.plain{margin:0 0 12px;padding-left:20px;max-width:70ch}
ul.plain li{margin-bottom:8px}
h3{font:400 clamp(22px,4vw,25px)/1.2 var(--display);margin:32px 0 8px;scroll-margin-top:12px}
h4{font:600 15px/1.35 var(--sans);margin:18px 0 6px}
.opening p{font-size:17px}
.placeholder{margin:16px 0;padding:12px 16px;border:2px dashed #d97706;border-radius:var(--radius);background:var(--warn-wash);color:var(--warn);font-weight:600;max-width:70ch}
footer.site h3{font:600 14px/1.3 var(--sans);margin:16px 0 4px;color:var(--ink)}
footer.site ol{margin:2px 0 0;padding-left:20px}
footer.site{border-top:1px solid var(--line);margin-top:40px;padding:20px 0 32px;font-size:14px;color:var(--ink-2)}
footer.site h2{font:600 15px/1.3 var(--sans);margin:0 0 8px;color:var(--ink)}
footer.site dl{margin:0}
footer.site dt{font-weight:600;color:var(--ink);margin-top:8px}
footer.site dd{margin:0}
footer.site ul{margin:2px 0 0;padding-left:20px}
code{font-size:13px;overflow-wrap:anywhere;word-break:break-all}
"""

# Top-level sections, then the parts of "How we tested this" (one heading level down), in page order.
SECTIONS = (
    ("districts", "The nine districts"),
    ("wards", "Wards"),
    ("how-tested", "How we tested this"),
)
TESTED_PARTS = (
    ("district-7", "District 7 one change at a time"),
    ("result", "The result"),
    ("chart", "Districts against Boston"),
    ("test", "What the test asks"),
    ("at-95", "At 95% only"),
    ("wards-method", "How wards are assigned and split"),
    ("cautions", "Cautions and limits"),
    ("hearing", "Rental units against the hearing figure"),
)
FOOTER_SOURCES_LABEL = "Data sources"
FOOTER_SOURCES = tuple("source-%d" % i for i in range(1, 10))


def toc():
    items = []
    for i, t in SECTIONS:
        sub = ""
        if i == "how-tested":
            sub = "<ol>%s</ol>" % "".join('<li><a href="#%s">%s</a></li>' % (j, e(u)) for j, u in TESTED_PARTS)
        items.append('<li><a href="#%s">%s</a>%s</li>' % (i, e(t), sub))
    return ('<nav class="toc" aria-labelledby="toc-h"><h2 id="toc-h">On this page</h2><ol>%s</ol></nav>\n'
            % "".join(items))


def opening_html(opening):
    """The opening paragraphs unchanged, or the marked placeholder when there is no opening.md."""
    if opening is None:
        return '<div class="opening"><p class="placeholder">%s</p></div>\n' % e(OPENING_PLACEHOLDER)
    return '<div class="opening">%s</div>\n' % "".join(
        "<p>%s</p>" % html.escape(t, quote=False) for t in opening)


def part(pid, title):
    return '<section aria-labelledby="%s"><h3 id="%s">%s</h3>\n' % (pid, pid, e(title))


def render(counts, blocks, opening=None):
    prose = Prose(blocks)
    pv = counts["provenance"]
    parts = dict(TESTED_PARTS)
    p = []
    a = p.append
    a("<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n")
    a('<meta name="viewport" content="width=device-width, initial-scale=1">\n')
    a('<meta name="robots" content="noindex, nofollow">\n')
    a('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; '
      'img-src data:; base-uri \'none\'; form-action \'none\'">\n')
    a('<meta name="referrer" content="no-referrer">\n')
    a('<link rel="icon" href="data:,">\n')
    a("<title>Council preview: housing complaints by district | RateMyPlace</title>\n")
    a("<style>%s</style>\n</head>\n<body>\n" % CSS.strip())
    a('<a class="skip" href="#main">Skip to content</a>\n')
    a('<header class="site"><div class="wrap head-row"><span class="wordmark">RateMyPlace</span>'
      '<p class="preview">%s</p></div></header>\n' % prose("preview-line"))
    a('<main id="main" class="wrap">\n')
    a("<h1>Living-conditions complaints by council district</h1>\n")
    a('<dl class="dates"><div><dt>Complaints</dt><dd>calendar 2025</dd></div>'
      '<div><dt>Data snapshot</dt><dd>%s</dd></div><div><dt>Analysis run</dt><dd>%s</dd></div></dl>\n'
      % (e(pv["snapshot_date"]), e(pv["run_date"])))
    a(opening_html(opening))
    a(toc())

    a('<section aria-labelledby="districts"><h2 id="districts">The nine districts</h2>\n')
    a(table_districts(counts, prose))
    a('\n<p class="note">%s</p>\n<p class="note">%s</p>\n</section>\n'
      % (prose("districts-explained"), prose("table1-note")))

    a('<section aria-labelledby="wards"><h2 id="wards">Wards</h2>\n')
    a(table_wards(counts, prose))
    a("\n")
    a(table_index(counts, prose))
    a("\n</section>\n")

    a('<section aria-labelledby="how-tested"><h2 id="how-tested">How we tested this</h2>\n')

    a(part("district-7", parts["district-7"]))
    a(table_d7(counts, prose))
    a('\n<p class="note">%s</p>\n</section>\n' % prose("table2-note"))

    a(part("result", parts["result"]))
    a("<p>%s</p>\n<p>%s</p>\n</section>\n" % (prose("result-1"), prose("result-2")))

    a(part("chart", parts["chart"]))
    a('<figure class="chart">%s<figcaption>%s</figcaption></figure>\n</section>\n'
      % (chart_svg(counts, prose), prose("chart-caption", boston_rate=n2(counts["boston"]["rate"]))))

    a(part("test", parts["test"]))
    a("<p>%s</p>\n</section>\n" % prose("test-asks"))

    a(part("at-95", parts["at-95"]))
    a("<p>%s</p>\n<p>%s</p>\n</section>\n" % (prose("at95-1"), prose("at95-2")))

    a(part("wards-method", parts["wards-method"]))
    a("<p>%s</p>\n<p>%s %s</p>\n</section>\n" % (prose("wards-assign"), prose("wards-split-1"),
                                                prose("wards-split-2")))

    a(part("cautions", parts["cautions"]))
    a('<h4>From the results summary</h4><ul class="plain">%s</ul>\n'
      % "".join("<li>%s</li>" % prose(k) for k in ("caution-1", "caution-2", "caution-3")))
    a('<h4>From the methods appendix</h4><ul class="plain">%s</ul>\n</section>\n'
      % "".join("<li>%s</li>" % prose(k) for k in ("limit-1", "limit-2", "limit-3", "limit-4")))

    a(part("hearing", parts["hearing"]))
    a("<p>%s</p>\n</section>\n" % prose("hearing-1"))
    a("</section>\n</main>\n")

    a('<footer class="site"><div class="wrap"><h2>Sources</h2><dl>')
    a("<dt>Data snapshot</dt><dd>%s</dd>" % e(pv["snapshot_date"]))
    a("<dt>Analysis run</dt><dd>%s</dd>" % e(pv["run_date"]))
    a("<dt>Analysis engine commit</dt><dd><code>%s</code></dd>" % e(pv["engine_commit"]))
    a("</dl>")
    a('<h3 id="data-sources">%s</h3><ol aria-labelledby="data-sources">%s</ol>'
      % (e(FOOTER_SOURCES_LABEL), "".join("<li>%s</li>" % prose(k) for k in FOOTER_SOURCES)))
    a("</div></footer>\n</body>\n</html>\n")

    unused = sorted(set(blocks) - set(prose.used))
    if unused:
        raise ValueError("prose blocks not used on the page: " + ", ".join(unused))
    return "".join(p)


def main(root=HERE):
    """Build dist/index.html under root. Without opening.md, print a warning to stderr."""
    with open(os.path.join(root, COUNTS), encoding="utf-8") as f:
        counts = json.load(f)
    blocks = read_prose(os.path.join(root, PROSE))
    opening = read_opening(os.path.join(root, OPENING))
    if opening is None:
        print(OPENING_WARNING, file=sys.stderr)
    page = render(counts, blocks, opening)
    out = os.path.join(root, OUT)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        f.write(page)
    return out


if __name__ == "__main__":
    print("Wrote " + main())
    sys.exit(0)
