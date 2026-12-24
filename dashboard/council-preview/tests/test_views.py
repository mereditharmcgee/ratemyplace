"""Unit tests for the council-scope views (ward map, complaint types, heat by month) and the district one-pagers.

Run from dashboard/council-preview:

    python -I -B -m unittest tests.test_views -v

The figures are tied back to data/districts.json (the district pages' own data); the flag under 20 is checked
on every table and on the map, with nothing hidden; districts run 1 to 9; no dashes or ranking words; nothing
owner-level ships. The one-pager PDFs in public/districts/ are checked for one Letter page each, and, where Node
and Playwright are on this computer, printed again and compared byte for byte.
"""

import html as _html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

FOLDER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, FOLDER)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import build_districts as bd  # noqa: E402
import build_views as bv  # noqa: E402
from test_council_preview import DISTRICT_DIST, district_text, excluded_hits  # noqa: E402

REPO = os.path.dirname(os.path.dirname(FOLDER))
PUBLIC = os.path.join(REPO, "public", "districts")
REAL_TRASH = os.path.join(FOLDER, bv.TRASH)
FIXTURE = os.path.join(FOLDER, bv.TRASH_FIXTURE)
TYPE_KEYS = [k for k, _, _ in bv.TYPES]


def load(rel):
    with open(os.path.join(FOLDER, rel), encoding="utf-8") as f:
        return json.load(f)


def rows_of(page, table_id):
    """(row header, [cell texts]) for every body row of one table."""
    m = re.search(r'<table id="%s">(.*?)</table>' % re.escape(table_id), page, re.S)
    if not m:
        raise AssertionError("no table " + table_id)
    body = m.group(1).split("<tbody>", 1)[1]
    out = []
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", body, re.S):
        head = re.search(r"<th[^>]*>(.*?)</th>", tr, re.S)
        cells = re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)
        out.append((_html.unescape(re.sub(r"<[^>]+>", "", head.group(1))),
                    [" ".join(_html.unescape(re.sub(r"<[^>]+>", " ", c)).split()) for c in cells]))
    return out


def num(s):
    return int(s.replace(",", ""))


COUNT_RE = re.compile(r"^([0-9][0-9,]*)(?: (based on few cases))?$")


def count_flag(cell):
    """A count cell: (the count, whether it carries the few-cases pill). Refuses any other shape."""
    m = COUNT_RE.match(cell)
    if not m:
        raise AssertionError("not a count cell: %r" % cell)
    return num(m.group(1)), m.group(2) is not None


class Data(unittest.TestCase):
    """data/views.json against data/districts.json, number for number."""

    @classmethod
    def setUpClass(cls):
        cls.v = load(bv.VIEWS)
        cls.dj = load(bd.DATA)
        cls.main = cls.dj["counts"][0]

    def test_same_run_as_the_district_pages(self):
        for k in ("engine_commit", "snapshot_manifest_sha256", "ward_layer_manifest_sha256"):
            self.assertEqual(self.v["provenance"][k], self.dj["provenance"][k], k)
        self.assertEqual(self.main["count"], "main")

    def test_ward_complaints_tie_to_districts_json(self):
        dj_wards = {w["ward"]: w for w in self.main["wards"]}
        self.assertEqual([w["ward"] for w in self.v["wards"]], list(range(1, 23)))
        for w in self.v["wards"]:
            d = dj_wards[w["ward"]]
            self.assertEqual((w["complaints"]["n"], w["complaints"]["units"]), (d["complaints"], d["rental_units"]))
            self.assertEqual(w["split"], d["split"])
            self.assertEqual([p["district"] for p in w["pieces"]], [p["district"] for p in d["pieces"]])
            for p, q in zip(w["pieces"], d["pieces"]):
                self.assertEqual((p["complaints"]["n"], p["complaints"]["units"]), (q["complaints"], q["rental_units"]))
            if w["split"]:
                self.assertEqual(sum(p["complaints"]["n"] for p in w["pieces"]), w["complaints"]["n"])
                self.assertEqual(sum(p["complaints"]["units"] for p in w["pieces"]), w["complaints"]["units"])
            # citations use the same main-count rental units as the complaints
            self.assertEqual(w["citations"]["units"], w["complaints"]["units"])
        b = self.v["boston"]
        self.assertEqual((b["complaints"]["n"], b["complaints"]["units"]),
                         (self.main["boston"]["complaints"], self.main["boston"]["rental_units"]))

    def by_district(self, measure):
        out = {}
        for w in self.v["wards"]:
            for d, n in ([(p["district"], p[measure]["n"]) for p in w["pieces"]] if w["split"]
                         else [(w["district"], w[measure]["n"])]):
                out[d] = out.get(d, 0) + n
        return out

    def test_wards_add_up_to_each_district(self):
        comp, cit = self.by_district("complaints"), self.by_district("citations")
        for d in self.main["districts"]:
            n = d["district"]
            self.assertEqual(comp[n], d["complaints"], n)
            self.assertEqual(cit[n], self.dj["citations_2025"]["district_%d" % n]["citations"], n)
        self.assertEqual(self.v["boston"]["citations"]["n"], self.dj["citations_2025"]["boston"]["citations"])

    def test_types_add_up_to_each_districts_complaints(self):
        t = self.v["types_2025"]
        self.assertEqual(t["buckets"], TYPE_KEYS)
        for d in self.main["districts"]:
            self.assertEqual(sum(t["areas"][str(d["district"])].values()), d["complaints"])
        self.assertEqual(sum(t["areas"]["boston"].values()), self.main["boston"]["complaints"])

    def test_heat_months_and_2025_tie_to_the_heat_type(self):
        h = self.v["heat"]
        months = ["%d-%02d" % (y, m) for y in (2023, 2024, 2025, 2026) for m in range(1, 13)]
        months = months[:months.index("2026-10") + 1]
        self.assertEqual(h["months"], months)
        self.assertEqual(h["last_complete_month"], "2026-10")
        self.assertEqual(list(h["areas"]), [str(n) for n in range(1, 10)] + ["boston"])
        i0, i1 = months.index("2025-01"), months.index("2025-12") + 1
        for k, series in h["areas"].items():
            self.assertEqual(len(series), len(months), k)
            self.assertEqual(sum(series[i0:i1]), self.v["types_2025"]["areas"][k]["heat"], k)
        for i in range(len(months)):
            self.assertLessEqual(sum(h["areas"][str(n)][i] for n in range(1, 10)), h["areas"]["boston"][i])

    def test_only_aggregate_keys(self):
        """No owner, address, parcel or name field anywhere in the shipped data; the map keeps numbers only."""
        allowed = {"provenance", "engine_commit", "snapshot_manifest_sha256", "ward_layer_manifest_sha256",
                   "input_files_sha256", "results.csv", "views_aggregates.json", "ward_boundaries.geojson",
                   "council_districts.geojson", "wards", "ward", "split", "district", "complaints", "citations",
                   "pieces", "n", "units", "rate", "boston", "types_2025", "buckets", "areas", "heat", "months",
                   "last_complete_month"} | set(TYPE_KEYS) | {str(n) for n in range(1, 10)}
        seen = set()

        def walk(x):
            if isinstance(x, dict):
                for k, y in x.items():
                    seen.add(k)
                    walk(y)
            elif isinstance(x, list):
                for y in x:
                    walk(y)
        walk(self.v)
        self.assertEqual(seen - allowed, set())
        geo = load(bv.GEO)
        self.assertEqual(set(geo), {"width", "height", "wards", "districts", "ward_points", "district_points",
                                    "provenance", "note"})
        self.assertEqual(sorted(geo["wards"], key=int), [str(n) for n in range(1, 23)])
        self.assertEqual(sorted(geo["districts"], key=int), [str(n) for n in range(1, 10)])
        for k in ("wards", "districts"):
            for d in geo[k].values():
                self.assertRegex(d, r"^[MLZ0-9. \-]+$")

    def test_trash_schema_refuses_anything_more_than_ward_counts(self):
        with open(FIXTURE, encoding="utf-8") as f:
            good = json.load(f)
        bv.check_trash(json.loads(json.dumps(good)))
        bad = []
        x = json.loads(json.dumps(good)); x["owners"] = [{"name": "A"}]; bad.append(x)
        x = json.loads(json.dumps(good)); x["wards"]["1"]["dollars"] = 5; bad.append(x)
        x = json.loads(json.dumps(good)); x["wards"]["1"]["tickets"] = 5.5; bad.append(x)
        x = json.loads(json.dumps(good)); del x["wards"]["22"]; bad.append(x)
        x = json.loads(json.dumps(good)); x["codes"] = x["codes"][:-1]; bad.append(x)
        x = json.loads(json.dumps(good)); x["lookback"] = ["2025-01-01", "2026-01-01"]; bad.append(x)
        x = json.loads(json.dumps(good)); x["unmatched_tickets"] = -1; bad.append(x)
        for x in bad:
            with self.assertRaises(bv.Refused):
                bv.check_trash(x)
        if os.path.isfile(REAL_TRASH):
            with open(REAL_TRASH, encoding="utf-8") as f:
                bv.check_trash(json.load(f))


class Pages(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.v = load(bv.VIEWS)
        cls.dj = load(bd.DATA)
        cls.has_trash = os.path.isfile(REAL_TRASH)
        cls.pages, cls.blocks = bv.render_all(FOLDER, ward_map=cls.has_trash)
        cls.fix, _ = bv.render_all(FOLDER, trash_path=FIXTURE, fixture=True)
        with open(FIXTURE, encoding="utf-8") as f:
            cls.fixture_trash = json.load(f)

    def all_pages(self):
        return list(self.pages.items()) + [("fixture/ward-map.html", self.fix["ward-map.html"])]

    # ---- the ward map

    def test_ward_tables_every_ward_in_order_with_pieces(self):
        p = self.fix["ward-map.html"]
        for measure, key in (("c", "complaints"), ("t", "citations")):
            rows = rows_of(p, "wt-%s" % measure)
            expect = []
            for w in self.v["wards"]:
                expect.append(("Ward %d (whole ward)" % w["ward"], w[key]))
                for piece in w["pieces"]:
                    expect.append(("Ward %d (piece)" % w["ward"], piece[key], piece["district"]))
            self.assertEqual(len(rows), len(expect) + 1, measure)  # + the Boston row
            for (head, cells), e in zip(rows, expect):
                self.assertEqual(head, e[0])
                if len(e) == 3:
                    self.assertEqual(cells[0], str(e[2]))
                self.assertEqual(len(cells), 4)
                self.assertEqual(count_flag(cells[1]), (e[1]["n"], e[1]["n"] < bv.FEW), head)
                self.assertEqual(num(cells[2]), e[1]["units"])
                self.assertNotEqual(cells[3], "", "a rate is hidden")  # nothing hidden, even under 20
            self.assertEqual(rows[-1][0], "Boston")
        rows = rows_of(p, "wt-k")  # whole wards only: tickets are not split into pieces
        self.assertEqual([r[0] for r in rows[:22]], ["Ward %d (whole ward)" % n for n in range(1, 23)])
        for n, (head, cells) in enumerate(rows[:22], 1):
            t = self.fixture_trash["wards"][str(n)]["tickets"]
            self.assertEqual(len(cells), 2)
            self.assertEqual(count_flag(cells[1]), (t, t < bv.FEW), head)

    def test_map_flags_few_cases_with_a_pattern(self):
        p = self.fix["ward-map.html"]
        self.assertIn('<pattern id="few"', p)
        hatched = {m: sorted(int(w) for w in re.findall(r'<path class="few-o [^"]*\bf-%s\b[^"]*" data-ward="(\d+)"' % m, p))
                   for m in ("c", "t", "k")}
        self.assertEqual(hatched["k"], sorted(int(w) for w, x in self.fixture_trash["wards"].items()
                                              if x["tickets"] < bv.FEW))
        self.assertTrue(hatched["k"])  # the fixture plants two
        self.assertEqual(hatched["c"], [w["ward"] for w in self.v["wards"] if w["complaints"]["n"] < bv.FEW])
        self.assertEqual(hatched["t"], [w["ward"] for w in self.v["wards"] if w["citations"]["n"] < bv.FEW])
        self.assertIn("Hatched: " + bv.FEW_WORDS, bv.visible_text(p))

    def test_map_has_every_ward_and_district_and_a_panel_per_ward(self):
        p = self.fix["ward-map.html"]
        self.assertEqual(re.findall(r'<path class="w" id="w-(\d+)"', p), [str(n) for n in range(1, 23)])
        self.assertEqual(sorted(re.findall(r'<path class="dist dist-(\d)" ', p)), [str(n) for n in range(1, 10)])  # T17: one class per district
        for n in range(1, 23):
            self.assertIn('id="wi-%d"' % n, p)
        self.assertEqual(re.findall(r'<input type="radio" name="m" value="(\w)"', p), ["c", "t", "k"])

    def test_ward_map_trash_numbers_are_the_real_file(self):
        if not self.has_trash:
            self.skipTest("data/trash-wards.json is not here yet")
        with open(REAL_TRASH, encoding="utf-8") as f:
            trash = json.load(f)
        p = self.pages["ward-map.html"]
        rows = rows_of(p, "wt-k")
        for n in range(1, 23):
            self.assertEqual(count_flag(rows[n - 1][1][1])[0], trash["wards"][str(n)]["tickets"])
        self.assertNotIn("TEST BUILD", p)
        self.assertIn("TEST BUILD", self.fix["ward-map.html"])

    def test_missing_trash_file_refuses_the_ward_map(self):
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, "data"))
            for rel in (bv.VIEWS, bv.GEO, bd.DATA):
                shutil.copy(os.path.join(FOLDER, rel), os.path.join(tmp, rel))
            for rel in (bv.PROSE, bd.PROSE):
                shutil.copy(os.path.join(FOLDER, rel), tmp)
            with self.assertRaises(bv.Refused) as cm:
                bv.render_all(tmp)
            self.assertIn("trash-wards.json is missing", str(cm.exception))
            pages, _ = bv.render_all(tmp, ward_map=False)
            self.assertNotIn("ward-map.html", pages)

    # ---- complaint types

    def test_complaint_types_tie_and_flag(self):
        p = self.pages["complaint-types.html"]
        areas = self.v["types_2025"]["areas"]
        labels = [lab for _, lab, _ in bv.TYPES]
        for n in range(1, 10):
            rows = rows_of(p, "ct-t-%d" % n)
            self.assertEqual([r[0] for r in rows[:len(labels)]], labels)
            for (head, cells), k in zip(rows, TYPE_KEYS):
                dc, bc = areas[str(n)][k], areas["boston"][k]
                self.assertEqual(len(cells), 6)
                self.assertEqual((count_flag(cells[0]), count_flag(cells[3])),
                                 ((dc, dc < bv.FEW), (bc, bc < bv.FEW)), head)
                self.assertNotEqual(cells[2], "")

    # ---- heat by month

    def test_heat_tables_tie_and_flag(self):
        p = self.pages["heat-by-month.html"]
        h = self.v["heat"]
        self.assertEqual(len(rows_of(p, "hm-t-boston")), len(h["months"]))
        for n in range(1, 10):
            rows = rows_of(p, "hm-t-%d" % n)
            self.assertEqual(len(rows), len(h["months"]))
            for i, (head, cells) in enumerate(rows):
                dc, bc = h["areas"][str(n)][i], h["areas"]["boston"][i]
                self.assertEqual(len(cells), 4)
                self.assertEqual((count_flag(cells[0]), count_flag(cells[2])),
                                 ((dc, dc < bv.FEW), (bc, bc < bv.FEW)), head)
                self.assertNotEqual(cells[1], "")
        self.assertEqual(rows_of(p, "hm-t-7")[-1][0], "October 2026")

    # ---- one flag for all five views (T16 integration)

    def test_few_cases_flag_is_the_trash_pages_pill(self):
        """Same words and same look on every new view: the pill after the count, styled by build_trash.py's own
        rules; no other few-cases style and no separate note column."""
        import build_trash as bt
        rules = re.compile(r"(?:td )?\.few\{[^}]*\}")
        data, wards, blocks, labels = bt.load(FOLDER)
        trash_pages = bt.render_all(data, wards, blocks, labels)
        want = None
        for rel, p in list(trash_pages.items()) + [(k, v) for k, v in self.pages.items() if "one-pager" not in k]:
            css = "".join(re.findall(r"<style>(.*?)</style>", p, re.S))
            got = rules.findall(css)
            self.assertEqual(len(got), 4, rel)  # screen and print, in a table cell and elsewhere
            want = want or got
            self.assertEqual(got, want, rel)
        for rel in ("ward-map.html", "complaint-types.html", "heat-by-month.html"):
            p = self.pages[rel]
            self.assertNotIn('<td class="few">', p, rel)
            self.assertNotIn(">Note</th>", p, rel)
            flags = re.findall(r'<span class="few">([^<]*)</span>', p)
            self.assertTrue(flags, rel)
            self.assertEqual(set(flags), {bv.FEW_WORDS}, rel)
            self.assertNotRegex(bv.visible_text(p), r"(District \d|Boston): based on few cases")

    # ---- the ward map's key (T16 integration: ranges, not "under 20")

    def test_key_bins_read_as_ranges(self):
        p = self.pages["ward-map.html"] if self.has_trash else self.fix["ward-map.html"]
        found = re.findall(r'<div class="key" data-mv="(\w)"( hidden)?><h3>Key</h3><p class="key-m">([^<]*)</p>'
                           r'<ul>(.*?)</ul></div>', p)
        keys = {m: body for m, _, _, body in found}
        # fix round F7: each key names its measure, and only the complaints key (the colors the map starts with)
        # is on the page without scripts
        self.assertEqual([(m, h, name) for m, h, name, _ in found],
                         [("c", "", "Complaints per 1,000 rental units"),
                          ("t", " hidden", "Inspector citations per 1,000 rental units"),
                          ("k", " hidden", "Trash and snow tickets")])
        self.assertIn('<svg class="wmap" id="wmap" data-m="c"', p)
        labs = {m: re.findall(r'<span class="sw" style="[^"]*"></span>([^<]*)</li>', keys[m]) for m in keys}
        self.assertEqual(labs["c"], ["0.00 to 19.99", "20.00 to 29.99", "30.00 to 39.99", "40.00 and over"])
        self.assertEqual(labs["t"], ["0.00 to 19.99", "20.00 to 39.99", "40.00 to 59.99", "60.00 and over"])
        if self.has_trash:
            # fix round F10: the empty "3,000 to 3,999" band is joined to the one above it
            self.assertEqual(labs["k"], ["0 to 999", "1,000 to 1,999", "2,000 to 2,999", "3,000 and over"])
        self.assertNotRegex(bv.visible_text(p), r"\bunder \d")
        # every ward's color is the bin its shown number falls in, by the key's own words
        for m in keys:
            ranges = []
            for lab in labs[m]:
                a, b = (lab.split(" to ") + [None])[:2] if " to " in lab else (lab.split(" and over")[0], None)
                ranges.append((float(a.replace(",", "")), None if b is None else float(b.replace(",", ""))))
            vals = bv.ward_measures(self.v, None if m != "k" else self.real_or_fixture())
            used = set()
            for w, i in re.findall(r'<path class="w" id="w-(\d+)"[^>]* data-%s="(\d)"' % m, p):
                v = float(vals[int(w)][m][2].replace(",", ""))
                lo, hi = ranges[int(i)]
                self.assertTrue(lo <= v and (hi is None or v <= hi), (m, w, v, ranges[int(i)]))
                used.add(int(i))
            # every band of the key has a ward in it (fix round F10)
            self.assertEqual(used, set(range(len(ranges))), m)
        self.assertEqual(bv.no_empty_bins([1000, 2000, 3000, 4000], [10, 1500, 2500, 4500]), [1000, 2000, 3000])
        self.assertEqual(bv.no_empty_bins([10, 20, 30], [5, 25, 35]), [10, 30])
        self.assertEqual(bv.no_empty_bins([10, 20, 30], [5, 15, 25]), [10, 20])
        with self.assertRaises(bv.Refused):
            bv.no_empty_bins([10, 20, 30], [5, 6])
        self.assertEqual(bv.bin_labels([2.5, 5], 2), ["0.00 to 2.49", "2.50 to 4.99", "5.00 and over"])
        with self.assertRaises(bv.Refused):
            bv.bin_labels([2.5, 5], 0)

    # ---- fix round of 2026-12-04

    def test_type_charts_flag_few_cases_in_words(self):
        """F1: a bar resting on fewer than 20 complaints carries "based on few cases" after its number, in words."""
        p = self.pages["complaint-types.html"]
        areas = self.v["types_2025"]["areas"]
        total = 0
        for n in bd.DISTRICTS:
            svg = re.search(r'<figure class="ct-chart">.*?<svg[^>]*aria-labelledby="ct%d-t">(.*?)</svg>' % n, p, re.S).group(1)
            vals = re.findall(r'<text class="val"[^>]*>(.*?)</text>', svg)
            want = []
            for k, _, _ in bv.TYPES:
                want += [areas[str(n)][k] < bv.FEW, areas["boston"][k] < bv.FEW]
            got = [x.endswith('<tspan class="few-t" dx="6">%s</tspan>' % bv.FEW_WORDS) for x in vals]
            self.assertEqual(got, want, n)
            for x in vals:
                self.assertRegex(x, r'^\d+\.\d\d(<tspan class="few-t" dx="6">based on few cases</tspan>)?$')
            total += sum(want)
        self.assertEqual(p.count('class="few-t"'), total)
        self.assertEqual(total, 41)  # the verifiers' count
        self.assertIn(".ct-chart .few-t{font-weight:600;fill:var(--warn)}", p)
        with self.assertRaises(bv.Refused):
            bv.bar_value(1.0, 5, 600, 670)

    def test_ward_map_reads_true_without_scripts(self):
        """F7: with scripts off there are no buttons, so the words about them and the empty panel are hidden;
        the script shows them. Enter and Space on a focused ward do what a tap does. F8: no 6px ward numbers on a
        narrow screen."""
        for p in [self.fix["ward-map.html"]] + ([self.pages["ward-map.html"]] if self.has_trash else []):
            intro = re.search(r'<p class="intro">(.*?)</p>', p).group(1)
            self.assertNotIn("button", intro)
            self.assertNotIn("Hover", intro)
            self.assertIn('<p class="intro" id="wm-use" hidden>Use the buttons to choose what the colors show. Hover '
                          'over a ward, tap it, or move to it with the Tab key to see its numbers.</p>', p)
            self.assertIn('<div class="panel" id="panel" aria-live="polite" hidden><p id="wi-hint">', p)
            self.assertIn('<fieldset class="m-row" id="m-row" hidden>', p)
            script = re.search(r"<script>(.*?)</script>", p, re.S).group(1)
            self.assertIn("d.getElementById('panel').hidden=false;d.getElementById('wm-use').hidden=false;", script)
            self.assertIn("p.addEventListener('keydown',function(v){if(v.key==='Enter'||v.key===' '||"
                          "v.key==='Spacebar'){v.preventDefault();show(p);}});", script)
            self.assertIn("@media (max-width:600px){.wmap .wl{display:none}.wmap .dl{font-size:24px;stroke-width:5px}}", p)
            # every ward is still reachable: a focusable button in the map, and a row in the table
            self.assertEqual(len(re.findall(r'<path class="w" id="w-\d+"[^>]* tabindex="0" role="button"', p)), 22)

    def test_split_sentence_is_about_rental_buildings(self):
        """F9: a ward is split by where its rental buildings are (Ward 1 touches District 3 only at the islands)."""
        split = sum(1 for w in self.v["wards"] if w["split"])
        t = " ".join(bv.visible_text(self.fix["ward-map.html"]).split())
        self.assertIn("%d wards have rental buildings in more than one council district." % split, t)
        self.assertNotIn("cross a council district line", t)
        for w in self.v["wards"]:
            self.assertEqual(w["split"], len({pc["district"] for pc in w["pieces"]}) > 1, w["ward"])

    def test_one_pager_flags_every_count_under_20(self):
        """F2: her sentence unchanged, the pill after it when the owner count is under 20 (District 6: 17); any other
        one-pager figure resting on a count under 20 is flagged the same way."""
        pts = self.dj["ordinance_points"]["owners_with_at_least_one_point"]
        cit, age = self.dj["citations_2025"], self.dj["age_before_1920"]
        sentence = self.blocks["points-district"]["text"]
        for n in bd.DISTRICTS:
            p = self.pages["%d/one-pager.html" % n]
            c = pts["district_%d" % n]
            words = sentence.replace("{district}", "District %d" % n).replace("{count}", bd.owners(c))
            pill = ' <span class="few">%s</span>' % bv.FEW_WORDS
            under = isinstance(c, dict) or c < bv.FEW
            self.assertIn('<p class="pd">%s%s</p>' % (_html.escape(words, quote=False), pill if under else ""), p)
            counts = [cit["district_%d" % n]["citations"], cit["district_%d" % n]["buildings_with_a_citation"],
                      age["district_%d" % n]["built_before_1920"], cit["boston"]["citations"],
                      cit["boston"]["buildings_with_a_citation"], age["boston"]["built_before_1920"],
                      self.dj["counts"][0]["districts"][n - 1]["complaints"], self.dj["counts"][0]["boston"]["complaints"]]
            self.assertEqual(p.count('<span class="few">'), int(under) + sum(1 for x in counts if x < bv.FEW), n)
        self.assertIn('<p class="pd">In District 6, 17 owners have at least one point. <span class="few">based on few '
                      'cases</span></p>', self.pages["6/one-pager.html"])

    def test_one_pager_links_how_we_counted(self):
        """F4: on screen, "How we counted" on the one-pager is a real link; the printed words are the same."""
        for n in bd.DISTRICTS:
            p = self.pages["%d/one-pager.html" % n]
            self.assertIn('How we counted: <a class="page-link" href="https://ratemyplace.org/districts/how-we-counted">'
                          'ratemyplace.org/districts/how-we-counted</a></p>', p)

    def real_or_fixture(self):
        with open(REAL_TRASH if self.has_trash else FIXTURE, encoding="utf-8") as f:
            return json.load(f)

    def test_heat_page_names_the_last_month_and_2026_so_far(self):
        t = " ".join(bv.visible_text(self.pages["heat-by-month.html"]).split())
        self.assertIn("October 2026 is the last full month", t)
        self.assertIn("so far", t)
        self.assertIn("2026 so far", t)

    # ---- order 1 to 9

    def test_districts_run_1_to_9(self):
        ct = self.pages["complaint-types.html"]
        hm = self.pages["heat-by-month.html"]
        ds = ["district-%d" % n for n in range(1, 10)]
        self.assertEqual(re.findall(r'data-pick="([^"]+)"', ct), ds)
        self.assertEqual(re.findall(r'data-view="([^"]+)"', ct), ds)
        self.assertEqual(re.findall(r'data-pick="([^"]+)"', hm), ["boston"] + ds)
        self.assertEqual(re.findall(r'data-view="([^"]+)"', hm), ["boston"] + ds)
        ones = sorted(k for k in self.pages if k.endswith("one-pager.html"))
        self.assertEqual(ones, ["%d/one-pager.html" % n for n in range(1, 10)])

    # ---- the one-pagers

    def test_one_pager_figures_are_the_district_pages(self):
        main = self.dj["counts"][0]
        for n in range(1, 10):
            p = self.pages["%d/one-pager.html" % n]
            d = main["districts"][n - 1]
            rows = rows_of(p, "op-rate")
            self.assertEqual(rows[0][1], [bd.n0(d["complaints"]), bd.n0(d["rental_units"]), bd.n2(d["rate"])])
            self.assertEqual(rows[1][1], [bd.n0(main["boston"]["complaints"]), bd.n0(main["boston"]["rental_units"]),
                                          bd.n2(main["boston"]["rate"])])
            c, cb = self.dj["citations_2025"]["district_%d" % n], self.dj["citations_2025"]["boston"]
            key = rows_of(p, "op-key")
            self.assertEqual(key[0][1], [c["citations_per_1000_rental_units"], cb["citations_per_1000_rental_units"]])
            self.assertEqual(key[1][1], [c["buildings_with_a_citation_per_1000_rental_units"],
                                         cb["buildings_with_a_citation_per_1000_rental_units"]])
            self.assertEqual(key[2][1][0], self.dj["age_before_1920"]["district_%d" % n]["share_percent"] + "%")
            # the headline is the district page's own sentence
            page = os.path.join(FOLDER, bd.OUT_DIR, str(n), "index.html")
            if os.path.isfile(page):
                with open(page, encoding="utf-8") as f:
                    full = " ".join(bv.visible_text(f.read()).split())
                head = re.search(r'<p class="headline">(.*?)</p>', p, re.S).group(1)
                # sentence by sentence: the district page holds the main and the wider first sentence one after
                # the other, and a link inside the last, so compare without spaces
                sentences = [x for x in re.split(r"(?<=\.) ", " ".join(bv.visible_text(head).split())) if x]
                self.assertEqual(len(sentences), 3, n)
                for x in sentences:
                    self.assertIn(x.replace(" ", ""), full.replace(" ", ""), n)

    def test_one_pager_isd_ask_is_her_approved_wording(self):
        """Her ISD ask of 2026-12-05 (her answers, item 5), word for word, with no Draft marking left."""
        want = ("Public data can't show exactly who the list would catch: ISD works from fuller records, and some "
                "kinds of points, like unregistered units, can't be checked publicly at all. Before a vote, ISD should "
                "run the rule against its own records and show who it would list, and for what.")
        self.assertEqual(bv.ISD_ASK, want)
        b = self.blocks["op-isd-ask"]
        self.assertEqual((b["kind"], b["text"]), ("owner", want))
        self.assertTrue(b["source"].startswith("the owner's approved wording of 2026-12-05, word for word"))
        for n in range(1, 10):
            p = self.pages["%d/one-pager.html" % n]
            self.assertIn('<h2 id="isd">Ask for ISD</h2>\n<p>%s</p>' % _html.escape(want, quote=False), p)
            self.assertNotIn("draft-tag", p)
            self.assertNotIn(">Draft<", p)
            self.assertNotIn("Ask ISD to publish", p)
            self.assertIn("ratemyplace.org/districts/%d<" % n, p)
            self.assertIn("ratemyplace.org/districts/how-we-counted", p)
            self.assertIn(bd.read_prose(os.path.join(FOLDER, bd.PROSE))["points-district"]["text"]
                          .split("{", 1)[0].strip(), _html.unescape(p))

    def test_one_pager_fines_line_is_hers_from_the_data(self):
        """Her fines line of 2026-12-05 (her answers, item 2) in place of the two method lines, its two figures
        from the data; the build refuses data that would change her sentence."""
        want = ("Citywide, most fine points come from trash and snow tickets: 247 owners have points from unpaid fines "
                "over $1,000, and only 70 still do once those come out.")
        self.assertEqual(bv.FINES_LINE, want)
        self.assertEqual(self.blocks["op-fines"]["kind"], "owner")
        self.assertNotIn("247", self.blocks["op-fines"]["text"])  # filled from the data, not typed in
        self.assertNotIn("70", self.blocks["op-fines"]["text"])
        src = self.dj["ordinance_points"]["point_sources"]
        self.assertEqual((src["all_tickets"]["unpaid_fines_over_1000"],
                          src["without_trash_and_snow"]["unpaid_fines_over_1000"]), (247, 70))
        old = [bd.read_prose(os.path.join(FOLDER, bd.PROSE))[k]["text"]
               for k in ("points-district-caption", "points-district-fines")]
        for n in range(1, 10):
            p = self.pages["%d/one-pager.html" % n]
            self.assertEqual(p.count('<p class="cap">%s</p>' % _html.escape(want, quote=False)), 1, n)
            for x in old:
                self.assertNotIn(_html.escape(x, quote=False), p, n)
        # the build fails if the figures differ from hers, in either data file
        bad = json.loads(json.dumps(self.dj))
        bad["ordinance_points"]["point_sources"]["without_trash_and_snow"]["unpaid_fines_over_1000"] = 71
        with self.assertRaises(bv.Refused):
            blocks, labels = bv.load_blocks(FOLDER)
            bv.render_one_pager(bad, blocks, labels, 7)
        with self.assertRaises(bv.Refused):
            bv.fines_line(bv.ViewProse(self.blocks), self.dj, {"base": 247, "after_all_12": 69})
        # her "most" is the ranking check's one exception, and only in her exact sentence
        self.assertIsNone(bv.ranking_word(want))
        self.assertEqual(bv.ranking_word(want.replace("only 70", "only 71")), "most")

    # Her rule of 2026-12-05 (item 2): the per owner or per building verdict she retired on December 3. Only this
    # test holds the phrases (the build and the data no longer encode the old claim: her words of 2026-12-06).
    RETIRED_RE = re.compile(r"no one reach|nobody|no owner reach|one owner does|reaches the threshold"
                            r"|reach the threshold|counted per owner|counted per building|reaches_threshold", re.I)

    def test_retired_verdict_framing_is_on_no_file(self):
        """The verdict she retired is on no published page: the nine one-pagers, the five views, and (since her words
        of 2026-12-06 replaced the two sentences) the nine district pages, the picker, the how-to file and how we
        counted; nor in any of the four prose files, nor in the data the pages are built from."""
        public_files = ["%d/one-pager.html" % n for n in range(1, 10)] + [
            "trash-and-snow.html", "what-the-list-would-count.html", "ward-map.html", "complaint-types.html",
            "heat-by-month.html"] + ["%d/index.html" % n for n in range(1, 10)] + [
            "index.html", "how-to-use.html", "how-we-counted.html"]
        texts = []
        for rel in public_files:
            with open(os.path.join(PUBLIC, *rel.split("/")), encoding="utf-8") as f:
                texts.append((rel, f.read()))
        for name in ("prose-trash.md", "prose-views.md", "prose-districts.md", "prose-sources.md",
                     "README-districts.md", os.path.join("data", "districts.json")):
            with open(os.path.join(FOLDER, name), encoding="utf-8") as f:
                texts.append((name, f.read()))
        texts += [(k, v) for k, v in self.pages.items()]
        for rel, t in texts:
            flat = " ".join(_html.unescape(t).split())
            self.assertIsNone(self.RETIRED_RE.search(flat), rel)
        for phrase in ("Counted per owner, no one reaches the threshold.", "nobody citywide",
                       "Counted per building, one owner does"):
            self.assertIsNotNone(self.RETIRED_RE.search(phrase), phrase)

    def test_one_pager_held_words_only_in_the_approved_heading(self):
        for n in range(1, 10):
            p = self.pages["%d/one-pager.html" % n]
            prose = bd.Prose(self.blocks)
            prose("points-heading")
            bd.check_held_terms(p, bv.held_fragments(prose))
        for rel in ("complaint-types.html", "heat-by-month.html", "ward-map.html"):
            if rel in self.pages:
                bd.check_held_terms(self.pages[rel], [])

    # ---- words

    def test_no_dashes_or_ranking_words(self):
        for rel, p in self.all_pages():
            t = bv.visible_text(p)
            for d in bv.DASHES:
                self.assertNotIn(d, p, rel)
            self.assertIsNone(bv.ranking_word(t), rel)
        with open(os.path.join(FOLDER, bv.PROSE), encoding="utf-8") as f:
            prose = f.read()
        for d in bv.DASHES:
            self.assertNotIn(d, prose)

    def test_no_excluded_or_owner_level_words(self):
        addr = re.compile(r"\b\d+[A-Z]? [A-Z][a-z]+ (St|Street|Ave|Avenue|Rd|Road|Pl|Place|Ter|Terrace|Way|Blvd)\b")
        for rel, p in self.all_pages():
            t = " ".join(bv.visible_text(p).split())
            # as the folder-wide check reads the built file: the approved points heading is let through
            self.assertEqual(excluded_hits(district_text(os.path.join(DISTRICT_DIST, *rel.split("/")), p)), [], rel)
            self.assertIsNone(addr.search(t), rel)
            for w in ("absentee", "under-report", "underreport", "under report", "limited english",
                      "limited-english", " llc", " trust", "councilor", "councillor"):
                self.assertNotIn(w, t.lower(), rel)

    def test_how_we_counted_linked_where_our_counts_are_used(self):
        for rel in ("complaint-types.html", "heat-by-month.html", "ward-map.html"):
            if rel in self.pages:
                self.assertIn('<a href="how-we-counted.html">', self.pages[rel], rel)

    def test_two_builds_are_identical(self):
        again, _ = bv.render_all(FOLDER, ward_map=self.has_trash)
        self.assertEqual(again, self.pages)


class Published(unittest.TestCase):
    """public/districts/ holds this build's files byte for byte; the PDFs are one Letter page each."""

    @classmethod
    def setUpClass(cls):
        cls.has_trash = os.path.isfile(REAL_TRASH)
        cls.pages, _ = bv.render_all(FOLDER, ward_map=cls.has_trash)

    def test_public_pages_are_this_build(self):
        for rel in bv.built_files(ward_map=self.has_trash):
            with open(os.path.join(PUBLIC, *rel.split("/")), "rb") as f:
                self.assertEqual(f.read(), self.pages[rel].encode("utf-8"), rel)

    def test_public_ward_map_is_never_the_fixture(self):
        path = os.path.join(PUBLIC, "ward-map.html")
        if os.path.isfile(path):
            with open(path, encoding="utf-8") as f:
                self.assertNotIn("TEST BUILD", f.read())

    def test_no_pdf_inside_this_folder(self):
        for dirpath, dirnames, files in os.walk(FOLDER):
            dirnames[:] = [d for d in dirnames if d != "__pycache__"]
            self.assertEqual([x for x in files if x.endswith(".pdf")], [], dirpath)

    def test_one_pager_pdfs_are_one_letter_page(self):
        for n in range(1, 10):
            with open(os.path.join(PUBLIC, str(n), "one-pager.pdf"), "rb") as f:
                b = f.read().decode("latin1")
            self.assertTrue(b.startswith("%PDF-"))
            self.assertEqual(len(re.findall(r"/Type\s*/Page(?![s\w])", b)), 1, n)
            boxes = re.findall(r"/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]", b)
            self.assertTrue(boxes)
            for w, h in boxes:
                self.assertEqual((round(float(w)), round(float(h))), (612, 792), n)
            self.assertEqual(re.findall(r"/(?:CreationDate|ModDate) \(([^)]*)\)", b),
                             ["D:20261117000000+00'00'"] * 2)

    def test_one_pager_pdfs_hold_no_local_path(self):
        """A printed link keeps its target: the PDFs may link only to the live site, never to a file on this
        computer (fix round: the one-pager's How we counted link)."""
        for n in range(1, 10):
            with open(os.path.join(PUBLIC, str(n), "one-pager.pdf"), "rb") as f:
                pdf = f.read()
            self.assertNotIn(b"file:", pdf, n)
            self.assertNotIn(b"Users", pdf, n)
            self.assertEqual(re.findall(rb"/URI \(([^)]*)\)", pdf), [b"https://ratemyplace.org/districts/how-we-counted"], n)

    def test_one_pager_pdfs_print_again_byte_for_byte(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("Node is not on this computer")
        with tempfile.TemporaryDirectory() as html_dir, tempfile.TemporaryDirectory() as pdf_dir:
            for n in range(1, 10):
                os.makedirs(os.path.join(html_dir, str(n)))
                with open(os.path.join(html_dir, str(n), "one-pager.html"), "w", encoding="utf-8", newline="\n") as f:
                    f.write(self.pages["%d/one-pager.html" % n])
            r = subprocess.run([node, os.path.join(FOLDER, "make_one_pagers.cjs"), html_dir, pdf_dir],
                               capture_output=True, text=True, cwd=FOLDER)
            if r.returncode != 0 and "Cannot find module 'playwright'" in r.stderr:
                self.skipTest("Playwright is not installed")
            self.assertEqual(r.returncode, 0, r.stderr[-400:])
            report = json.loads(r.stdout)
            self.assertEqual([x["pages"] for x in report], [1] * 9)
            self.assertFalse(any(x["clipped"] for x in report))
            self.assertTrue(all(x["spare_in"] > 0 for x in report))
            for n in range(1, 10):
                with open(os.path.join(pdf_dir, str(n), "one-pager.pdf"), "rb") as a, \
                        open(os.path.join(PUBLIC, str(n), "one-pager.pdf"), "rb") as b:
                    self.assertEqual(a.read(), b.read(), n)


if __name__ == "__main__":
    unittest.main()
