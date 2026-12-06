"""Unit tests for the council preview, on made-up data in a temporary folder.

Run from dashboard/council-preview:

    python -I -B -m unittest discover -s tests -v
"""

import builtins
import contextlib
import csv
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
import unittest
import io as _io

FOLDER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, FOLDER)

import build  # noqa: E402
import export_counts as ex  # noqa: E402

PROV = {
    "manifest_sha256": "a" * 64,
    "ward_layer_manifest_sha256": "b" * 64,
    "git_commit": "c" * 40,
    "scope": "full",
}
COLUMNS = ["spec_id", "geography", "area", "status", "events", "exposure", "rate", "suppressed", "lo95", "hi95",
           "lo99.8", "hi99.8", "class99.8", "class95", "width998_over_target"] + list(PROV)

# Excluded terms (criterion PB8 and the separation rule), held as SHA-256 digests of their lowercase
# words so that no file in this folder spells them out. (digest, number of words)
EXCLUDED = (
    ("ec463d334070265e65e1ba436911b1ba0a24f01166423a9fedd12c8d854d531b", 2),
    ("6bc545e629f5e029e6f51b9ceea03dabeec92418fa492c303508b4d4daea32df", 1),
    ("5e5e0e39c0e45c978aa0bfb19eb97c551fd82ffc24805fba382b3eeb3515cb11", 1),
    ("7a789a2d1892c240677e5fe1e2a95075c7bf1f4ad7fcf2698547bf8231aeba32", 2),
    ("8246c9702895538627c446d7fc687e04bf2a4f832e1a5cf4f5e092e1e228356d", 2),
    ("8f68d9693fb84bb9eacfba2bcec3e9224e3d84c1c93f07766618c5c0c767d9cd", 2),
    ("46c56ce7feb74b8283d9f243e429b0b57df7b615c1e2b6565e633c08d5436f25", 1),
    ("3922116149e62e455d3e646811b908a44180511a344e4a587b44bd171c1c44a3", 1),
    ("2b517b0b099e4deac2a24da26daa815a9e89687d8d583832fbe771b3062efbb6", 2),
    ("7051dca8ac20aa91a4bb88d012c51caa72770847bbb54685998e4d12b786622e", 1),
    ("522e6198a268c62c01c9944cc2c06902d8308d65e6444eb8ad10bbe98dc362b6", 1),
    ("e61db885bd6e7f403a7bc1d80577ecb7e31b18121b69534a04e986cd4d215fa0", 1),
    ("d93a9a958f6512adbe08f60b84802dcbefd4c6c74bb6f6f0279a77eec87f8bae", 1),
    ("e152337e4e85aa3e81482f0ce329aec7bfad531413fe53fef84f1f0d4165caee", 1),
    ("5d166dd6378ca19b723acec7b996b1ff0f0eff3dd5c5f10709577eaf3b2363c8", 1),
    ("b3ddc4db4bcdd2c93d7b23338dd6eabcecaebdfafd02e9bd80298e7cfb9f5214", 3),
    ("bdf5f8d568f1cd824ef7a598091d9f1540a6132201b254f8ec48420868156c07", 3),
    ("20a3eedeaddcc4720004f78f198c60f2e19e1cacaefff20c2807fb588c36c398", 3),
    ("87ce5638c90315a1738b58b2a336b1b75aa8b621186ce070e653503e27b52ea4", 1),
    ("122c16fb143d8fe5bf603071d2d74a7d5a0b9013d33a356719f4f370af66b1fd", 1),
    ("a8772a3f246e2c6c90bfb73a701675f3932b9e6c6943081e1bde6b78e92e2312", 1),
    ("535159fe5e04e2c555096668f8525331edfe4c0158ece29a7c11e29ea743fffa", 1),
    ("6ca2f07b9463cf2a0ba02785ff33e5dabf74fe069ab3b6e7a8a7a6e579a827f0", 2),
)


def excluded_hits(text):
    words = re.findall(r"[a-z0-9]+", text.lower())
    want = {d: n for d, n in EXCLUDED}
    hits = []
    for n in sorted(set(want.values())):
        for i in range(len(words) - n + 1):
            d = hashlib.sha256(" ".join(words[i:i + n]).encode()).hexdigest()
            if d in want and want[d] == n:
                hits.append(i)
    return hits


def row(sid, geo, area, events, exposure, cls=("within", "within"), limits=True):
    r = {"spec_id": sid, "geography": geo, "area": area, "status": "run", "events": "%.1f" % events,
         "exposure": "%.1f" % exposure, "rate": repr(1000.0 * events / exposure),
         "suppressed": "True" if events < 20 else "False"}
    r.update({k: "" for k in ("lo95", "hi95", "lo99.8", "hi99.8", "class99.8", "class95", "width998_over_target")})
    if limits and events >= 20:
        r.update({"lo95": "9.5", "hi95": "43.25", "lo99.8": "-0.75", "hi99.8": "53.125", "class99.8": cls[1],
                  "class95": cls[0], "width998_over_target": "2.0625"})
    r.update(PROV)
    return r


SPLIT_WARDS = (3, 4, 21)
# Where the made-up run's unsplit wards lie: ward w in district 1 + (w mod 9).
MADE_UP_PLACEMENT = {w: 1 + w % 9 for w in range(1, 23) if w not in SPLIT_WARDS}


def make_run(folder, tie=False, broken=False):
    """A made-up full-run folder. Returns its pins. tie: two placements fit; broken: none fits."""
    rows = []
    slots = {slot: (ex.BASELINE_G1 if slot == "BASE" else "MADEUP.%s.G1" % slot) for slot, _ in ex.VARIANTS}
    slots["D3"] = "MADEUP.D3.G1"
    # Wards: counts, with rental units as distinct powers of two so the placement is unique.
    ward_counts = {w: (7 if w == 2 else 50 + w, 2 ** (w + 4)) for w in range(1, 23)}
    if tie:
        ward_counts[6] = ward_counts[5]  # wards 5 and 6 interchangeable: two placements
    pieces = {"3|1": 30, "3|8": 4, "3|no district": 21, "21|9": 60, "21|8": 2, "4|7": 25, "4|2": 26}
    # Baseline district totals = its pieces plus its unsplit wards (MADE_UP_PLACEMENT).
    base_totals = {d: [0, 0] for d in range(1, 10)}
    for p, ev in pieces.items():
        dist = p.split("|")[1]
        if dist != "no district":
            base_totals[int(dist)][0] += ev
            base_totals[int(dist)][1] += 900
    for w, d in MADE_UP_PLACEMENT.items():
        base_totals[d][0] += ward_counts[w][0]
        base_totals[d][1] += ward_counts[w][1]
    if broken:
        base_totals[5][0] += 1  # no placement can match
    for slot, sid in slots.items():
        if slot == "D3":
            continue
        rows.append(row(sid, "G1", "citywide", 3000, 120000, limits=False))
        for d in range(1, 10):
            if slot == "BASE":
                ev, units = base_totals[d]
            else:
                ev, units = (5 if (slot == "O4d" and d == 7) else 100 + 10 * d), 10000 + d
            rows.append(row(sid, "G1", str(d), ev, units, cls=("above", "within") if d == 4 else ("within", "within")))
    rows.append(row(ex.BASELINE_G2, "G2", "citywide", 3000, 120000, limits=False))
    for w in range(1, 23):
        rows.append(row(ex.BASELINE_G2, "G2", str(w), ward_counts[w][0], ward_counts[w][1],
                        cls=("above", "within") if w == 14 else ("within", "within")))
    for p, ev in pieces.items():
        rows.append(row(ex.BASELINE_G2, "G2 ward-by-district piece", p, ev, 900, limits=False))
    with open(os.path.join(folder, "results.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS)
        w.writeheader()
        w.writerows(rows)
    areas = {str(d): {"area": str(d), "baseline_class998": "within", "share": 1.0,
                      "full_grid_share": 0.95 if d == 5 else 1.0, "full_grid_cells_shown": 2000 + d} for d in range(1, 10)}
    docs = {
        "verdicts.json": dict(PROV, by_geography={"G1": {"baseline_spec_id": ex.BASELINE_G1, "slot_spec_ids": slots,
                                                          "areas": areas}}),
        "descriptive.json": dict(PROV, split_wards_rental_unit_share_by_district={
            "split_wards": ["21", "3", "4"], "pieces": sorted(pieces)}),
        "run_info.json": dict(PROV, open_decisions=[], preflight={"baseline_against_published": "MATCH"}),
    }
    for name, doc in docs.items():
        with open(os.path.join(folder, name), "w", encoding="utf-8") as f:
            json.dump(doc, f)
    pins = {}
    for name in ("results.csv", "verdicts.json", "descriptive.json", "run_info.json"):
        with open(os.path.join(folder, name), "rb") as f:
            pins[name] = hashlib.sha256(f.read()).hexdigest()
    return pins


def html_text(s):
    import html as _html
    return _html.escape(s, quote=False)


def string_values(o, path=""):
    if isinstance(o, dict):
        for k, v in o.items():
            yield from string_values(v, path + "." + k)
    elif isinstance(o, list):
        for v in o:
            yield from string_values(v, path + "[]")
    elif isinstance(o, str):
        yield path, o


VOCAB = set(ex.CLASSES) | {ex.UNDER_MINIMUM, ex.NO_DISTRICT} | set(ex.VARIANT_LABELS)
TOP_KEYS = ["provenance", "boston", "districts", "district_7_variants", "wards"]
PROV_KEYS = {"engine_commit", "snapshot_date", "run_date", "snapshot_manifest_sha256",
             "ward_layer_manifest_sha256", "input_files_sha256"}
DISTRICT_KEYS = {"district", "complaints", "rental_units", "rate", "lower_95", "upper_95", "class_95",
                 "lower_99_8", "upper_99_8", "class_99_8", "bar_share", "full_grid_share", "full_grid_cells"}
D7_KEYS = {"variant", "district_7", "boston", "upper_95", "upper_99_8", "width_99_8"}
# "rate" only at 20 complaints or more; "district" on an unsplit ward only
WARD_KEYS = {"ward", "complaints", "rental_units", "rate", "pieces"}
PIECE_KEYS = {"district", "complaints", "rental_units", "rate"}


def expected_keys(base, entry):
    keys = set(base)
    if entry["complaints"] < ex.MIN_COMPLAINTS:
        keys.discard("rate")
    return keys


def check_closed_list(tc, counts):
    tc.assertEqual(list(counts), TOP_KEYS)
    tc.assertEqual(set(counts["provenance"]), PROV_KEYS)
    tc.assertEqual(set(counts["boston"]), {"complaints", "rental_units", "rate"})
    for d in counts["districts"]:
        tc.assertLessEqual(set(d), DISTRICT_KEYS)
    for v in counts["district_7_variants"]:
        tc.assertLessEqual(set(v), D7_KEYS)
    for w in counts["wards"]:
        keys = expected_keys(WARD_KEYS, w)
        tc.assertEqual(set(w), keys if w["pieces"] else keys | {"district"})
        if not w["pieces"]:
            tc.assertIn(w["district"], range(1, 10))
        for p in [w] + w["pieces"]:
            tc.assertIsInstance(p["complaints"], int)
            tc.assertIsInstance(p["rental_units"], int)
        for p in w["pieces"]:
            tc.assertEqual(set(p), expected_keys(PIECE_KEYS, p))
    for path, s in string_values(counts):
        if path.startswith(".provenance"):
            ok = bool(ex.DATE_RE.match(s) or ex.HEX64_RE.match(s) or ex.HEX40_RE.match(s))
        else:
            ok = s in VOCAB
        tc.assertTrue(ok, "text value outside the fixed vocabulary at " + path)


class Export(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.run = os.path.join(self.tmp.name, "run")
        os.makedirs(self.run)
        self.pins = make_run(self.run)

    def tearDown(self):
        self.tmp.cleanup()

    def counts(self):
        return ex.build_counts(self.run, self.pins, "2001-02-03", "2001-02-04")

    def test_made_up_export(self):
        c = self.counts()
        check_closed_list(self, c)
        self.assertEqual(c["boston"], {"complaints": 3000, "rental_units": 120000, "rate": 25.0})
        self.assertEqual([d["district"] for d in c["districts"]], list(range(1, 10)))
        d4 = c["districts"][3]
        self.assertEqual((d4["class_95"], d4["upper_95"], d4["lower_99_8"]), ("above", 43.25, -0.75))
        self.assertEqual(c["districts"][4]["full_grid_cells"], 2005)
        self.assertEqual([v["variant"] for v in c["district_7_variants"]], list(ex.VARIANT_LABELS))
        o4d = c["district_7_variants"][ex.VARIANT_LABELS.index("50 or more units")]
        self.assertEqual(o4d, {"variant": "50 or more units", "boston": 25.0, "district_7": "under the minimum"})
        self.assertEqual([w["ward"] for w in c["wards"]], list(range(1, 23)))
        w2 = c["wards"][1]  # 7 complaints: count and rental units, no rate
        self.assertEqual(w2, {"ward": 2, "complaints": 7, "rental_units": 64, "pieces": [], "district": 3})
        w3 = c["wards"][2]
        self.assertNotIn("district", w3)
        self.assertEqual([p["district"] for p in w3["pieces"]], [1, 8, "no district"])
        self.assertEqual(w3["pieces"][1], {"district": 8, "complaints": 4, "rental_units": 900})
        self.assertEqual(w3["pieces"][0]["rate"], 1000.0 * 30 / 900)
        self.assertEqual(c["wards"][20]["pieces"][0], {"district": 8, "complaints": 2, "rental_units": 900})
        self.assertEqual([p["district"] for p in c["wards"][20]["pieces"]], [8, 9])
        self.assertEqual({w["ward"]: w["district"] for w in c["wards"] if "district" in w}, MADE_UP_PLACEMENT)
        self.assertEqual(c["provenance"]["input_files_sha256"], dict(sorted(self.pins.items())))

    def _remake(self, **kw):
        shutil.rmtree(self.run)
        os.makedirs(self.run)
        self.pins = make_run(self.run, **kw)

    def test_placement_with_no_assignment_stops_the_export(self):
        self._remake(broken=True)
        with self.assertRaisesRegex(ex.Refused, "no assignment"):
            self.counts()

    def test_placement_with_two_assignments_stops_the_export(self):
        self._remake(tie=True)
        with self.assertRaisesRegex(ex.Refused, "more than one assignment"):
            self.counts()

    def test_placement_rule_directly(self):
        totals = {1: (30, 300), 2: (15, 150)}
        pieces = {1: [10, 100], 2: [0, 0]}
        self.assertEqual(ex.place_unsplit_wards(totals, pieces, {5: (20, 200), 6: (15, 150)}), {5: 1, 6: 2})
        with self.assertRaises(ex.Refused):  # none
            ex.place_unsplit_wards(totals, pieces, {5: (20, 201), 6: (15, 150)})
        with self.assertRaises(ex.Refused):  # two
            ex.place_unsplit_wards({1: (10, 100), 2: (10, 100)}, {1: [0, 0], 2: [0, 0]},
                                   {5: (10, 100), 6: (10, 100)})
        with self.assertRaises(ex.Refused):  # complaints match but units do not
            ex.place_unsplit_wards({1: (10, 100)}, {1: [0, 0]}, {5: (10, 99)})

    def test_reads_only_pinned_files(self):
        opened = []
        real_open = builtins.open

        def spy(file, *a, **k):
            opened.append(os.path.abspath(file))
            return real_open(file, *a, **k)
        builtins.open = spy
        try:
            self.counts()
        finally:
            builtins.open = real_open
        self.assertEqual(sorted(os.path.basename(p) for p in opened), sorted(self.pins))
        self.assertTrue(all(os.path.dirname(p) == os.path.abspath(self.run) for p in opened))

    def test_refuses_a_changed_file(self):
        with open(os.path.join(self.run, "run_info.json"), "a", encoding="utf-8") as f:
            f.write(" ")
        with self.assertRaisesRegex(ex.Refused, "SHA-256"):
            self.counts()

    def test_refuses_names_off_the_allow_list(self):
        for name in ("sentences.txt", "funnel_curves.csv.gz", "../results.csv", "FILES.sha256"):
            if "/" not in name:
                with open(os.path.join(self.run, name), "w") as f:
                    f.write("x")
            pins = dict(self.pins, **{name: hashlib.sha256(b"x").hexdigest()})
            with self.assertRaises(ex.Refused):
                ex.read_pinned(self.run, name, pins)
        with self.assertRaises(ex.Refused):
            ex.read_pinned(self.run, "funnels.json", self.pins)  # allowed name, but not pinned here

    def test_command_line_uses_the_pinned_hashes(self):
        out = os.path.join(self.tmp.name, "out", "counts.json")
        code = ex.main(["--run-dir", self.run, "--out", out, "--snapshot-date", "2001-02-03", "--run-date", "2001-02-04"])
        self.assertEqual(code, 2)
        self.assertFalse(os.path.exists(out))

    def test_pins_shape(self):
        self.assertLessEqual(set(ex.PINNED), ex.ALLOW_LIST_CEILING)
        for v in ex.PINNED.values():
            self.assertRegex(v, r"^[0-9a-f]{64}$")

    def test_refuses_output_inside_the_run_folder(self):
        with self.assertRaises(ex.Refused):
            ex.write_counts(self.counts(), os.path.join(self.run, "counts.json"), self.run)

    def test_refuses_bad_dates(self):
        with self.assertRaises(ex.Refused):
            ex.build_counts(self.run, self.pins, "17 Nov", "2001-02-04")

    def _rewrite_results(self, change):
        path = os.path.join(self.run, "results.csv")
        with open(path, newline="", encoding="utf-8") as f:
            rows = list(csv.DictReader(f))
        change(rows)
        with open(path, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=COLUMNS)
            w.writeheader()
            w.writerows(rows)
        with open(path, "rb") as f:
            self.pins["results.csv"] = hashlib.sha256(f.read()).hexdigest()

    def test_refuses_an_area_that_is_not_a_district_or_ward(self):
        self._rewrite_results(lambda rows: rows.append(dict(rows[1], area="X")))
        with self.assertRaises(ex.Refused):
            self.counts()

    def test_refuses_a_class_outside_the_vocabulary(self):
        def change(rows):
            rows[1]["class95"] = "high"
        self._rewrite_results(change)
        with self.assertRaises(ex.Refused):
            self.counts()

    def test_refuses_a_suppression_flag_that_disagrees(self):
        def change(rows):
            rows[1]["suppressed"] = "True"
        self._rewrite_results(change)
        with self.assertRaises(ex.Refused):
            self.counts()

    def test_a_suppressed_ward_flag_must_agree_with_the_minimum(self):
        def change(rows):
            for r in rows:
                if r["geography"] == "G2" and r["area"] == "2":
                    r["suppressed"] = "False"  # 7 complaints but not flagged
        self._rewrite_results(change)
        with self.assertRaisesRegex(ex.Refused, "20-complaint minimum"):
            self.counts()

    def test_committed_counts_are_on_the_closed_list(self):
        with open(os.path.join(FOLDER, "data", "counts.json"), encoding="utf-8") as f:
            check_closed_list(self, json.load(f))


class Build(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        run = os.path.join(self.tmp.name, "run")
        os.makedirs(run)
        pins = make_run(run)
        self.root = os.path.join(self.tmp.name, "preview")
        os.makedirs(os.path.join(self.root, "data"))
        self.counts = ex.build_counts(run, pins, "2001-02-03", "2001-02-04")
        ex.write_counts(self.counts, os.path.join(self.root, "data", "counts.json"), run)
        shutil.copy(os.path.join(FOLDER, "prose-sources.md"), self.root)

    def tearDown(self):
        self.tmp.cleanup()

    def page(self, stderr=None):
        with contextlib.redirect_stderr(stderr or _io.StringIO()):
            out = build.main(self.root)
        with open(out, "rb") as f:
            return f.read()

    def text(self):
        return self.page().decode("utf-8")

    def write_opening(self, text):
        with open(os.path.join(self.root, "opening.md"), "w", encoding="utf-8", newline="") as f:
            f.write(text)

    def test_two_builds_are_identical(self):
        self.assertEqual(self.page(), self.page())

    def test_reads_only_files_inside_its_folder(self):
        opened = []
        real_open = builtins.open

        def spy(file, *a, **k):
            opened.append(os.path.abspath(file))
            return real_open(file, *a, **k)
        for with_opening in (False, True):
            if with_opening:
                self.write_opening("Made-up opening.\n")
            opened.clear()
            builtins.open = spy
            try:
                with contextlib.redirect_stderr(_io.StringIO()):
                    build.main(self.root)
            finally:
                builtins.open = real_open
            rel = sorted(os.path.relpath(p, self.root).replace(os.sep, "/") for p in opened)
            want = ["data/counts.json", "dist/index.html", "prose-sources.md"]
            self.assertEqual(rel, sorted(want + ["opening.md"]) if with_opening else want)

    def test_preview_safeguards(self):
        p = self.page().decode("utf-8")
        self.assertIn('<meta name="robots" content="noindex, nofollow">', p)
        self.assertIn("Preview. Not yet published.", p)
        self.assertNotRegex(p, r"(?i)<script|<link[^>]+stylesheet|@import|url\(|<img|<iframe")
        self.assertNotRegex(p, r'(?i)(src|href|action)\s*=\s*"(https?:)?//')
        # the only absolute URL is the SVG namespace name, which is never fetched
        self.assertEqual(re.findall(r"https?://[^\"'\s<]+", p), ["http://www.w3.org/2000/svg"])

    def test_tables_have_captions_and_header_scopes(self):
        p = self.page().decode("utf-8")
        self.assertEqual(p.count("<table"), 4)
        self.assertEqual(p.count("<caption"), 4)
        self.assertEqual(re.findall(r'<table id="(t\d)">', p), ["t1", "t2", "t3", "t4"])
        for th in re.findall(r"<th\b[^>]*>", p[p.index("<table"):]):
            self.assertRegex(th, r'scope="(row|col|colgroup)"')

    def test_minimum_count(self):
        p = self.page().decode("utf-8")
        # Table 4, District 7 one change at a time: unchanged, the variant stays "under the minimum"
        t4 = p[p.index('id="t4"'):]
        t4 = t4[:t4.index("</table>")]
        self.assertIn("<th scope=\"row\">50 or more units</th><td>under the minimum (fewer than 20 complaints)</td>", t4)
        # Table 2, wards: under 20 shows the count and the rental units, and no rate
        t2 = p[p.index('id="t2"'):p.index('id="t3"')]
        ward2 = t2[t2.index(">Ward 2<"):t2.index(">Ward 3<")]
        self.assertIn('<td class="n">7</td><td class="n">64</td>'
                      '<td class="n">not shown (fewer than 20 complaints)</td>', ward2)
        ward3 = t2[t2.index(">Ward 3<"):t2.index(">Ward 4<")]
        self.assertIn('<td>District 8</td><td class="n">4</td><td class="n">900</td>'
                      '<td class="n">not shown (fewer than 20 complaints)</td>', ward3)
        self.assertIn('<td>District 1</td><td class="n">30</td><td class="n">900</td><td class="n">33.33</td>', ward3)
        self.assertEqual(t2.count("not shown (fewer than 20 complaints)"), 3)  # ward 2, 3|8, 21|8
        sentence = "Where a ward or a piece has fewer than 20 complaints, the count is shown and the rate is not."
        self.assertIn(sentence, t2[:t2.index("</caption>")])

    def test_build_refuses_a_ward_rate_under_the_minimum(self):
        bad = json.loads(json.dumps(self.counts))
        bad["wards"][1]["rate"] = 1.0  # ward 2 has 7 complaints
        with self.assertRaisesRegex(ValueError, "20-complaint minimum"):
            build.render(bad, build.read_prose(os.path.join(self.root, "prose-sources.md")))
        bad = json.loads(json.dumps(self.counts))
        del bad["wards"][0]["rate"]  # ward 1 has 51 complaints
        with self.assertRaisesRegex(ValueError, "20-complaint minimum"):
            build.render(bad, build.read_prose(os.path.join(self.root, "prose-sources.md")))

    def test_no_class_limit_or_verdict_for_wards(self):
        p = self.page().decode("utf-8")
        wards = p[p.index('id="wards"'):p.index('id="how-tested"')]
        text = re.sub(r"<[^>]+>", " ", wards)
        blocks = build.read_prose(os.path.join(self.root, "prose-sources.md"))
        self.assertNotIn("wards-limits", blocks)
        self.assertNotIn("by chance alone", p)
        for k in ("wards-no-limits",):  # the sentence that says no limits are shown
            self.assertIn(blocks[k]["text"], text)
            text = text.replace(blocks[k]["text"], " ")
        self.assertIn("No limits or classes are shown for wards or pieces.", blocks["wards-no-limits"]["text"])
        self.assertNotRegex(text, r"(?i)\b(within|above|below|limit|limits|class|classes|rank|verdict)\b")
        self.assertNotIn("<svg", wards)
        self.assertEqual(re.findall(r'<tr class="whole"><th scope="row">Ward (\d+)<', wards),
                         [str(n) for n in range(1, 23)])
        self.assertIn('<th scope="row">Ward 6</th><td>whole ward, District 7</td>', wards)
        t3 = wards[wards.index('id="t3"'):]
        self.assertIn("<th scope=\"row\">District 7</th><td>Ward 4 (piece), Ward 6 (whole ward), "
                      "Ward 15 (whole ward)</td>", t3)
        self.assertIn("<th scope=\"row\">District 9</th><td>Ward 8 (whole ward), Ward 17 (whole ward), "
                      "Ward 21 (piece)</td>", t3)
        self.assertIn("<th scope=\"row\">No district</th><td>Ward 3 (piece)</td>", t3)
        self.assertNotIn("owner", text)

    def test_footer_holds_provenance_and_the_nine_data_sources(self):
        p = self.page().decode("utf-8")
        foot = p[p.index('<footer'):]
        self.assertEqual(re.findall(r"<dt>(.*?)</dt>", foot), ["Data snapshot", "Analysis run", "Analysis engine commit"])
        self.assertEqual(re.findall(r"<dd>(.*?)</dd>", foot),
                         ["2001-02-03", "2001-02-04", "<code>%s</code>" % ("c" * 40)])
        self.assertEqual(re.findall(r"<h3[^>]*>(.*?)</h3>", foot), ["Data sources"])
        self.assertEqual(re.findall(r"<li>(.*?)</li>", foot), [
            "Boston 311 service requests, legacy system and new 311 system (Analyze Boston)",
            "Boston property assessment, fiscal year 2026 (Analyze Boston)",
            "Boston address list, SAM (Analyze Boston)",
            "RentSmart housing violation citations (Analyze Boston)",
            "Short-Term Rental Eligibility, income-restricted flags (Analyze Boston)",
            "City Council district boundaries (Analyze Boston)",
            "Ward boundaries (Analyze Boston)",
            "BPDA neighborhood boundaries (Analyze Boston)",
            "Rental unit and inspection figures, and the list of emergencies, stated by ISD at the "
            "City Council hearing on November 16, 2026",
        ])
        self.assertNotRegex(foot, r"(?i)<a\b|https?:")  # no link, no publisher URL
        blocks = build.read_prose(os.path.join(self.root, "prose-sources.md"))
        for i in range(1, 10):
            b = blocks["source-%d" % i]
            self.assertEqual(b["kind"], "own, label")
            self.assertEqual(b["source"], "the owner's wording, 2026-11-20")
        self.assertNotIn("source-10", blocks)

    def test_district_7_marked_without_colour(self):
        p = self.page().decode("utf-8")
        self.assertIn('<tr class="marked"><th scope="row">District 7 <span class="mark" aria-hidden="true">&#9670;</span>'
                      '<span class="vh"> (marked)</span></th>', p)
        svg = p[p.index("<svg"):p.index("</svg>")]
        self.assertIn('class="rowlab strong" text-anchor="end">District 7<', svg)
        self.assertEqual(svg.count("<path"), 2)  # legend diamond and District 7's diamond

    def test_limits_beside_every_class(self):
        p = self.page().decode("utf-8")
        t1 = p[p.index('<table id="t1">'):]
        t1 = t1[:t1.index("</table>")]
        self.assertIn("The nine districts at baseline", t1)
        checked = 0
        for tr in re.findall(r"<tr[^>]*><th scope=\"row\">District.*?</tr>", t1):
            if re.search(r">(within|above|below)<", tr):
                self.assertEqual(len(re.findall(r'<td class="n">-?\d+\.\d\d</td>', tr)), 5)
                checked += 1
        self.assertEqual(checked, 9)

    def test_every_prose_block_is_used_once(self):
        blocks = build.read_prose(os.path.join(self.root, "prose-sources.md"))
        prose = build.Prose(blocks)
        real = build.Prose
        build.Prose = lambda b: prose
        try:
            build.render(self.counts, blocks)
        finally:
            build.Prose = real
        self.assertEqual(sorted(prose.used), sorted(blocks))
        self.assertEqual(len(prose.used), len(set(prose.used)))

    def test_no_excluded_terms_in_page(self):
        self.assertEqual(excluded_hits(self.page().decode("utf-8")), [])
        self.write_opening("Made-up opening.\n")
        self.assertEqual(excluded_hits(self.page().decode("utf-8")), [])

    # ---- round 2

    def test_page_order(self):
        p = self.text()
        marks = ['class="preview"', "<h1>", 'class="dates"', 'class="opening"', '<h2 id="districts"', 'id="t1"',
                 "(see flags below)", 'id="wards"', 'id="t2"', 'id="t3"', 'id="how-tested"',
                 '<h3 id="district-7"', 'id="t4"', "Per 1,000 rental units unless stated.",
                 "District 7 is higher than Boston", 'id="result"', 'id="chart"', 'id="test"',
                 'id="at-95"', 'id="wards-method"', 'id="cautions"', 'id="hearing"', "<footer"]
        where = [p.index(m) for m in marks]
        self.assertEqual(where, sorted(where))
        # the opening sits directly under the header: nothing but the dates between the h1 and it
        self.assertEqual(p[p.index("</dl>") + 5:p.index('class="opening"')], "\n<div ")
        # exactly three h2 sections in main, and the eight parts are h3 inside "How we tested this"
        main = p[p.index("<main"):p.index("</main>")]
        self.assertEqual(re.findall(r'<h2 id="([^"]+)"', main), ["toc-h", "districts", "wards", "how-tested"])
        tested = main[main.index('id="how-tested"'):]
        self.assertEqual(re.findall(r'<h3 id="([^"]+)">', tested),
                         ["district-7", "result", "chart", "test", "at-95", "wards-method", "cautions", "hearing"])
        # the nine-district note sits under its table, before Wards
        self.assertLess(main.index("(see flags below)"), main.index('id="wards"'))
        self.assertIn('<h3 id="wards-method">How wards are assigned and split</h3>', tested)
        self.assertEqual(re.findall(r"<h4>(.*?)</h4>", tested), ["From the results summary", "From the methods appendix"])
        self.assertEqual(re.findall(r"<h3", main[:main.index('id="how-tested"')]), [])

    def test_wards_section_holds_only_the_two_tables(self):
        p = self.text()
        wards = p[p.index('<h2 id="wards">'):p.index('<section aria-labelledby="how-tested">')]
        outside = re.sub(r'<div class="table-scroll".*?</table></div>', "", wards, flags=re.S)
        self.assertEqual(re.sub(r"<[^>]+>|\s", "", outside), "Wards")
        blocks = build.read_prose(os.path.join(self.root, "prose-sources.md"))
        method = p[p.index('id="wards-method"'):p.index('id="cautions"')]
        for k in ("wards-assign", "wards-split-1", "wards-split-2"):
            self.assertIn(html_text(blocks[k]["text"]), method)

    def test_toc_matches_the_headings(self):
        p = self.text()
        toc = p[p.index('<nav class="toc"'):p.index("</nav>")]
        self.assertEqual(re.findall(r'<a href="#([^"]+)">', toc),
                         ["districts", "wards", "how-tested", "district-7", "result", "chart", "test", "at-95",
                          "wards-method", "cautions", "hearing"])
        for target, title in re.findall(r'<a href="#([^"]+)">(.*?)</a>', toc):
            self.assertRegex(p, r'<h[23] id="%s">%s</h[23]>' % (re.escape(target), re.escape(title)))

    def test_opening_absent_shows_placeholder_and_warns(self):
        err = _io.StringIO()
        p = self.page(stderr=err).decode("utf-8")
        self.assertIn('<div class="opening"><p class="placeholder">Opening text to come.</p></div>', p)
        self.assertIn(".placeholder{", p)
        self.assertIn("must not be deployed without the opening", err.getvalue())
        self.assertIn("opening.md", err.getvalue())

    def test_opening_present_is_shown_unchanged_in_order(self):
        self.write_opening("\ufeffFirst made-up paragraph <b>& not bold</b>.\r\nIts second line.\r\n\r\n\r\n"
                           "Second made-up *paragraph*, no markdown.\n\n# Third, not a heading\n")
        err = _io.StringIO()
        p = self.page(stderr=err).decode("utf-8")
        self.assertEqual(err.getvalue(), "")
        self.assertNotIn("Opening text to come.", p)
        self.assertNotIn("placeholder\">", p)
        self.assertIn('<div class="opening"><p>First made-up paragraph &lt;b&gt;&amp; not bold&lt;/b&gt;.\n'
                      'Its second line.</p><p>Second made-up *paragraph*, no markdown.</p>'
                      '<p># Third, not a heading</p></div>', p)
        self.assertEqual(self.page(), self.page())  # still byte-identical with an opening

    def test_empty_opening_is_refused(self):
        self.write_opening("\n  \n")
        with self.assertRaisesRegex(ValueError, "empty"):
            self.page()

    def test_unsplit_ward_districts_carry_the_placement_sentence(self):
        p = self.text()
        sentence = ("The district shown for a ward that is not split is worked out from the totals, not read from a "
                    "source file: it is the only placement in which every district's complaints and rental units "
                    "add up exactly.")
        self.assertEqual(p.count(sentence), 2)
        for tid in ("t2", "t3"):
            box = p[p.index('<table id="%s">' % tid):]
            self.assertIn(sentence, box[:box.index("</caption>")])
        t2 = p[p.index('id="t2"'):p.index('id="t3"')]
        self.assertIn("whole ward, District 3", t2)  # ward 2, unsplit

    def test_whole_ward_rows_have_one_weight(self):
        p = self.text()
        css = p[p.index("<style>"):p.index("</style>")]
        self.assertNotIn("tbody.split", css)
        self.assertNotRegex(css, r"tr\.whole[^{]*\{")
        self.assertRegex(css, r"tr\.piece th\{padding-left:16px\}")
        self.assertNotRegex(css, r"tr\.piece[^{]*\{[^}]*font")

    def test_table_numbers_in_own_captions(self):
        p = self.text()
        caps = re.findall(r"<caption[^>]*>(.*?)</caption>", p)
        self.assertEqual([re.match(r"Table (\d)\.", c).group(1) for c in caps], ["1", "2", "3", "4"])
        self.assertIn("The nine districts at baseline", caps[0])
        self.assertIn("Wards, calendar 2025", caps[1])
        self.assertIn("the counts are in Table 2)", caps[2])
        self.assertEqual(caps[3], "Table 4. District 7: the baseline and 21 other ways of counting. "
                                  '<span class="cap-note">Per 1,000 rental units unless stated.</span>')
        fig = p[p.index("<figcaption>"):p.index("</figcaption>")]
        self.assertEqual(re.findall(r"Table \d", fig), ["Table 1"])
        desc = p[p.index('<desc id="chart-desc">'):p.index("</desc>")]
        self.assertEqual(re.findall(r"Table \d", desc), ["Table 1"])


# The district pages' files (the coordinator's decisions of 2026-11-26 and 2026-11-27, on the
# owner's brief). Every excluded term is checked in them, as everywhere, after taking out only
# the owner's approved copy for the ordinance section: in a source file, the exact lines on the
# allow-list in tests/held_words.py; in a built district page, the exact approved fragments the
# build lists (build_districts.points_fragments). Nothing else in them is exempt.
DISTRICT_DIST = os.path.join("dist", "districts")


def district_text(rel, text):
    import held_words  # noqa: E402  (tests/; imported here so the older tests load without it)
    if rel in held_words.SOURCE_FILES:
        return held_words.strip_allowed(rel, text)
    if rel.startswith(DISTRICT_DIST + os.sep) and re.match(r"^\d+$", os.path.basename(os.path.dirname(rel))):
        import build_districts as bd  # noqa: E402
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        for f in bd.points_fragments({k: b["text"] for k, b in blocks.items()}):
            text = text.replace(f, " ", 1)
    if rel == os.path.join(DISTRICT_DIST, "how-to-use.html"):  # her how-to step 2 (T13s)
        import build_districts as bd  # noqa: E402
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        for f in bd.how_fragments({k: b["text"] for k, b in blocks.items()}):
            text = text.replace(f, " ", 1)
    if rel == os.path.join(DISTRICT_DIST, "index.html"):  # her picker sentence on trash and snow (T17, 2026-12-06)
        import build_districts as bd  # noqa: E402
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        for f in bd.front_fragments({k: b["text"] for k, b in blocks.items()}):
            text = text.replace(f, " ", 1)
    return text


def text_file(path):
    """A file in the folder, opened as text for the folder-wide checks. The two Inter font files
    (T13z) are binary and hold no prose: each is let through only if it is byte for byte the pinned
    release file (build_districts.FONT_FILES), and then reads as empty. Any other binary file fails."""
    name = os.path.basename(path)
    if name.endswith(".woff2"):
        import build_districts as bd  # noqa: E402  (imported here so the older tests load without it)
        with open(path, "rb") as f:
            digest = hashlib.sha256(f.read()).hexdigest()
        if bd.FONT_FILES.get(name) != digest:
            raise AssertionError("a font file that is not the pinned release file: " + path)
        return _io.StringIO("")
    return open(path, encoding="utf-8")


class Folder(unittest.TestCase):
    def test_no_excluded_terms_in_any_file(self):
        for dirpath, dirnames, files in os.walk(FOLDER):
            dirnames[:] = [d for d in dirnames if d != "__pycache__"]
            for name in files:
                rel = os.path.relpath(os.path.join(dirpath, name), FOLDER)
                with text_file(os.path.join(dirpath, name)) as f:
                    self.assertEqual(excluded_hits(district_text(rel, f.read())), [], name)

    def test_district_exemption_is_narrow(self):
        planted = "doc" + "ket " + "19" + "58"
        self.assertEqual(len(excluded_hits(planted)), 2)
        for rel in ("README-districts.md", "prose-districts.md", "build_districts.py",
                    os.path.join("dist", "districts", "7", "index.html"), "build.py",
                    os.path.join("dist", "districts", "how-to-use.html")):
            self.assertEqual(len(excluded_hits(district_text(rel, "x\n%s\ny" % planted))), 2, rel)
        # T13s: the how-to file is let off only her exact step 2; a one-word change is caught
        rel = os.path.join(DISTRICT_DIST, "how-to-use.html")
        with open(os.path.join(FOLDER, rel), encoding="utf-8") as f:
            how = f.read()
        self.assertEqual(excluded_hits(district_text(rel, how)), [])
        self.assertTrue(excluded_hits(how))
        changed = how.replace("inspector citations, and", "the citations, and")
        self.assertNotEqual(changed, how)
        self.assertTrue(excluded_hits(district_text(rel, changed)))

    def test_excluded_term_check_works(self):
        self.assertTrue(excluded_hits(hashlib.sha256(b"x").hexdigest() + " " + "SIGNIFI" + "CANT"))

    def test_real_build_is_reproducible(self):
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, "data"))
            shutil.copy(os.path.join(FOLDER, "data", "counts.json"), os.path.join(tmp, "data"))
            shutil.copy(os.path.join(FOLDER, "prose-sources.md"), tmp)
            with contextlib.redirect_stderr(_io.StringIO()):
                with open(build.main(tmp), "rb") as f:
                    one = f.read()
                with open(build.main(tmp), "rb") as f:
                    two = f.read()
            self.assertEqual(one, two)

    def test_build_needs_exactly_21_district_7_rows_besides_the_baseline(self):
        with tempfile.TemporaryDirectory() as tmp:
            run = os.path.join(tmp, "run")
            os.makedirs(run)
            counts = ex.build_counts(run, make_run(run), "2001-02-03", "2001-02-04")
            blocks = build.read_prose(os.path.join(FOLDER, "prose-sources.md"))
            self.assertEqual(len(counts["district_7_variants"]), 22)
            build.render(counts, blocks)  # 21 plus the baseline: builds
            for change in (lambda v: v.pop(), lambda v: v.append(dict(v[-1], variant="2024"))):
                bad = json.loads(json.dumps(counts))
                change(bad["district_7_variants"])
                with self.assertRaisesRegex(ValueError, "exactly 21 other District 7 rows"):
                    build.render(bad, blocks)
            bad = json.loads(json.dumps(counts))
            bad["district_7_variants"][0]["variant"] = "2025"  # no baseline row
            with self.assertRaisesRegex(ValueError, "District 7 baseline"):
                build.render(bad, blocks)

    def test_explanation_line_sits_between_the_nine_district_table_and_its_note(self):
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, "data"))
            shutil.copy(os.path.join(FOLDER, "data", "counts.json"), os.path.join(tmp, "data"))
            shutil.copy(os.path.join(FOLDER, "prose-sources.md"), tmp)
            with contextlib.redirect_stderr(_io.StringIO()):
                with open(build.main(tmp), encoding="utf-8") as f:
                    p = f.read()
        line = ('Limits and "within" are explained below under How we tested this; '
                'Bar and Full grid in the note that follows.')
        self.assertIn('</table></div>\n<p class="note">%s</p>\n<p class="note">"Bar"' % line, p)
        self.assertLess(p.index('<table id="t1">'), p.index(line))
        self.assertLess(p.index(line), p.index('<h2 id="wards">'))
        b = build.read_prose(os.path.join(FOLDER, "prose-sources.md"))["districts-explained"]
        self.assertEqual((b["source"], b["kind"], b["text"]), ("the owner's wording, 2026-11-20", "own, label", line))

    def test_committed_opening_is_one_plain_paragraph(self):
        with open(os.path.join(FOLDER, "opening.md"), "rb") as f:
            raw = f.read()
        self.assertFalse(raw.startswith(b"\xef\xbb\xbf"))  # UTF-8 without BOM
        self.assertTrue(raw.endswith(b"\n") and not raw.endswith(b"\n\n"))
        self.assertEqual(len(build.read_opening(os.path.join(FOLDER, "opening.md"))), 1)


if __name__ == "__main__":
    unittest.main()
