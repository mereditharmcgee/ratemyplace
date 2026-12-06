"""Unit tests for the trash and snow pages (build_trash.py): the figures, the small-numbers rule, no dollars by
district or ward, districts in order, no dashes, and a scan of every file of these pages for owner-level data.

Run from dashboard/council-preview:

    python -I -B -m unittest tests.test_trash -v

The scan against the private files runs only when the three paths below are set (they stay on the owner's
computer; no path is written here):

    RMP_TRASH_PRIVATE_CHECK  the verified trash and snow check folder (its score-run-cutoff/owners_*.csv)
    RMP_TRASH_TICKETS        the Public Works Violations pull it read (pwd_tickets.csv)
    RMP_TRASH_ASSESSMENT     the snapshot's assessment_fy2026.csv

Standard library only.
"""

import base64
import copy
import csv
import hashlib
import html as _html
import json
import os
import re
import sys
import tempfile
import unittest

FOLDER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, FOLDER)

import build_districts as bd  # noqa: E402
import build_trash as bt  # noqa: E402

REPO = os.path.dirname(os.path.dirname(FOLDER))
PUBLISHED = os.path.join(REPO, "public", "districts")
PAGES = (bt.TS_FILE, bt.WL_FILE)
# Every file of these pages: the generator, its copy, its data and the pages as published.
OWN_FILES = [os.path.join(FOLDER, x) for x in ("build_trash.py", "prose-trash.md", bt.DATA, bt.WARDS,
                                                os.path.join("tests", "test_trash.py"))]
SHIPPED = [os.path.join(PUBLISHED, p) for p in PAGES] + [os.path.join(FOLDER, bt.DATA), os.path.join(FOLDER, bt.WARDS)]

# The verified figures (the trash and snow check of 2026-12-04 and its round 2).
VERIFIED = {"base": 247, "after_all_12": 70, "drop_code_1": 64, "drop_code_2": 5, "drop_code_3": 119,
            "drop_code_17a": 4, "drop_all_trash": 175, "drop_snow": 4, "drop_both": 177}
STORAGE, TRASH, SNOW = ("1", "2"), ("1", "2", "3"), bt.CODES[3:]
WL_LINE = ("This shows what public data suggests. It is not ISD's list. ISD works from fuller records, and some kinds of "
           "points can't be checked publicly at all.")
RANKING = re.compile(r"\b(rank\w*|highest|lowest|worst|best|top|bottom|leading|leads|trails|first place|last place)\b", re.I)


def load():
    return bt.load(FOLDER)


def build():
    data, wards, blocks, labels = load()
    return bt.render_all(data, wards, blocks, labels)


def visible(page):
    """The page's text with styles and scripts taken out."""
    body = re.sub(r"<style>.*?</style>|<script>.*?</script>", " ", page, flags=re.S)
    return _html.unescape(re.sub(r"<[^>]+>", " ", body))


def section(page, start, end="</section>"):
    i = page.index(start)
    return page[i:page.index(end, i)]


class Figures(unittest.TestCase):
    def setUp(self):
        self.data, self.wards, _, _ = load()

    def left(self, mode, removed=()):
        return bt.scenario(self.data, mode, removed)

    def test_verified_owner_figures(self):
        base = self.left("per_owner")
        got = {"base": base, "after_all_12": self.left("per_owner", bt.CODES),
               "drop_code_1": base - self.left("per_owner", ("1",)), "drop_code_2": base - self.left("per_owner", ("2",)),
               "drop_code_3": base - self.left("per_owner", ("3",)), "drop_code_17a": base - self.left("per_owner", ("17a",)),
               "drop_all_trash": base - self.left("per_owner", TRASH), "drop_snow": base - self.left("per_owner", SNOW),
               "drop_both": base - self.left("per_owner", bt.CODES)}
        self.assertEqual(got, VERIFIED)
        self.assertEqual(self.data["owners"], {"base": 247, "after_all_12": 70,
                                               "merged_duplicates": {"base": 243, "after_all_12": 70}})

    def test_per_building_base(self):
        # score.py's fines_per_property specification, as written (round 2: 191, 61 without the 12 codes)
        self.assertEqual((self.left("per_building"), self.left("per_building", bt.CODES)), (191, 61))

    def test_group_figures_on_the_pages(self):
        self.assertEqual(self.left("per_owner", STORAGE), 177)  # not in the verified list: improper storage as one group
        self.assertEqual(self.left("per_building", STORAGE), 140)
        self.assertEqual((self.left("per_owner", ("3",)), self.left("per_building", ("3",))), (128, 103))
        self.assertEqual((self.left("per_owner", SNOW), self.left("per_building", SNOW)), (243, 187))

    def test_ticket_lines(self):
        t = self.data["tickets"]
        self.assertEqual(sum(t["boston"].values()), 34151)
        self.assertEqual([sum(t["districts"][str(n)].values()) for n in bd.DISTRICTS],
                         [4017, 4039, 3837, 4061, 2797, 1704, 3310, 6019, 4231])
        self.assertEqual(sum(t["no_district"].values()), 136)
        self.assertEqual(sum(self.data["citywide_unpaid_dollars"].values()), 1705875)

    def test_ward_file(self):
        with open(os.path.join(FOLDER, "data", "districts.json"), encoding="utf-8") as f:
            dj = json.load(f)
        self.assertEqual(sorted(self.wards["wards"], key=int), [str(w["ward"]) for w in dj["counts"][0]["wards"]])
        self.assertEqual(self.wards["unmatched_tickets"], 136)
        self.assertEqual(sum(v["tickets"] for v in self.wards["wards"].values()) + 136, 34151)
        self.assertEqual(self.wards["codes"], list(bt.CODES))
        self.assertEqual(self.wards["lookback"], ["2025-11-17", "2026-11-17"])
        # the ward pieces fall in the same districts as on the district pages
        for w in dj["counts"][0]["wards"]:
            want = sorted(p["district"] for p in w["pieces"]) if w["split"] else [w["district"]]
            got = sorted(int(d) for d, ps in self.data["ward_pieces"].items() for p in ps if p["ward"] == w["ward"])
            self.assertEqual(got, want, w["ward"])

    def test_scenario_table_shape(self):
        for mode in ("per_owner", "per_building"):
            self.assertEqual(len(self.data["scenario"][mode]), 4096)
        self.assertEqual(self.data["scenario"]["bit_order"], list(bt.CODES))


class Pages(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pages = build()
        cls.ts, cls.wl = cls.pages[bt.TS_FILE], cls.pages[bt.WL_FILE]

    def test_published_copy_is_the_generator_output(self):
        for name, text in self.pages.items():
            with open(os.path.join(PUBLISHED, name), "rb") as f:
                self.assertEqual(f.read(), text.encode("utf-8"), name)

    def test_build_is_reproducible(self):
        self.assertEqual(build(), self.pages)

    def test_figures_on_the_trash_page(self):
        drop = section(self.ts, 'id="ts-drop"', "</table>")
        rows = re.findall(r'<tr[^>]*><th scope="row">([^<]+)</th>(.*?)</tr>', drop)
        nums = {label: [int(x.replace(",", "")) for x in re.findall(r'<td class="n">([0-9,]+)', cells)] for label, cells in rows}
        self.assertEqual(nums, {"None (every code counted)": [247], "Improper storage, codes 1 and 2": [70, 177],
                                "Code 1 only": [64, 183], "Code 2 only": [5, 242],
                                "Overfilled barrel or dumpster, code 3": [119, 128], "All trash, codes 1, 2 and 3": [175, 72],
                                "Snow, codes 15, 16 and 17": [4, 243], "Code 17a only": [4, 243],
                                "All 12 trash and snow codes": [177, 70]})
        text = visible(self.ts)
        self.assertIn("247 owners have unpaid fines over $1,000", text)
        self.assertIn("Without the 12 trash and snow codes, 70 do.", text)
        self.assertIn("243 owners have unpaid fines over $1,000 instead of 247, and without the 12 codes it is still 70.", text)
        self.assertIn("removes 119 of the 247 owners", text)
        self.assertIn("$1,705,875", text)

    def test_required_framing_and_notes(self):
        text = " ".join(visible(self.ts).split())
        for phrase in ("drive most of the drop", "rats", "can't tell a building with a rat problem from one that missed a pickup day",
                       "who the city billed, not who caused the problem", '"Unpaid" means the ticket line\'s status',
                       "never closed out", "Counts are ticket lines, not ticket numbers",
                       "The letter after a snow code is not a count of repeat offenses.",
                       "Codes 1 and 3 often appear on the same ticket"):
            self.assertIn(phrase, text)

    def test_snow_letters_make_no_property_type_claim(self):
        """Her answer of 2026-12-05 (item 4): the note in her words, and no claim anywhere that a snow code's letter
        stands for a type or size of property. The codes' own descriptions from the ticket file stay."""
        with open(os.path.join(FOLDER, "prose-trash.md"), encoding="utf-8") as f:
            prose = f.read()
        claim = re.compile(r"type of property|property type|kind of property|size of (the )?(property|building)"
                           r"|small home|letters? (in|after) (the|a) snow codes? (stand|mean|show)", re.I)
        for name, t in (("trash-and-snow.html", self.ts), ("what-the-list-would-count.html", self.wl),
                        ("prose-trash.md", prose)):
            self.assertIsNone(claim.search(" ".join(t.split())), name)
        self.assertEqual(visible(self.ts).count("The letter after a snow code is not a count of repeat offenses."), 1)

    def test_no_link_to_how_we_counted(self):
        """Fix round F4 (2026-12-04): How we counted explains the complaint counts and never mentions tickets or
        owner points, so these two pages, which carry their own notes on the numbers, do not link to it in their
        text. T17 (her brief of 2026-12-06) puts the full navigation bar on every page under /districts, How we
        counted included, so the bar's link is the only one. Her answer of 2026-12-06: "Keep How we counted in the bar
        on the trash pages; the pages' own text still doesn't link it." (her words)."""
        for name, page in (("trash-and-snow.html", self.ts), ("what-the-list-would-count.html", self.wl)):
            nav = bd.site_nav(name)
            self.assertEqual(page.count(nav), 1, name)
            self.assertEqual(nav.count('href="how-we-counted.html"'), 2)  # the row and the phone menu
            rest = page.replace(nav, "")
            self.assertNotIn("how-we-counted", rest)
            self.assertNotIn("How we counted", visible(rest))
            self.assertNotIn("hwc-nav", rest)

    def test_lines_not_placed_say_why(self):
        """Fix round F5: the lines not placed can't be matched to a lot in the address and assessing records."""
        text = " ".join(visible(self.ts).split())
        self.assertIn("can't be matched to a property lot in the city's address and assessing records; they count "
                      "in Boston's total only.", text)
        self.assertNotIn("usable address record", text)

    def test_list_page_starts_at_247_and_works_without_script(self):
        box = section(self.wl, '<div class="wl-box"', '<div id="wl-tool"')
        self.assertIn('<span class="big" id="wl-n">247</span>', box)
        self.assertIn('<span id="wl-few" hidden>', box)
        self.assertIn('<div id="wl-tool" hidden>', self.wl)
        presets = section(self.wl, 'id="wl-presets"', "</table>")
        self.assertNotIn("hidden", presets)
        rows = re.findall(r'<th scope="row">([^<]+)</th><td class="n">([0-9,]+)</td><td class="n">([0-9,]+)</td>', presets)
        self.assertEqual(rows, [("All 12 codes, as written", "247", "191"),
                                ("All but improper storage (codes 1 and 2)", "177", "140"),
                                ("All but overfilled barrel or dumpster (code 3)", "128", "103"),
                                ("All but snow (codes 15, 16 and 17)", "243", "187"), ("None of the 12 codes", "70", "61")])

    def test_always_visible_line_and_caution(self):
        box = section(self.wl, '<div class="wl-box"', '<div id="wl-live"')
        self.assertIn('<p class="wl-line">%s</p>' % _html.escape(WL_LINE, quote=False), box)
        self.assertEqual(self.wl.count(_html.escape(WL_LINE, quote=False)), 1)
        caution = bd.read_prose(os.path.join(FOLDER, bd.PROSE))["points-label"]["text"]
        self.assertIn('<p class="points-label">%s</p>' % _html.escape(caution, quote=False), self.wl)
        # the box is never hidden, on screen or in print
        css = "".join(re.findall(r"<style>(.*?)</style>", self.wl, flags=re.S))
        self.assertNotRegex(css, r"\.wl-box[^{]*\{[^}]*display:none")
        self.assertNotRegex(css, r"\.wl-line[^{]*\{[^}]*display:none")

    def test_controls_are_real_and_accessible(self):
        self.assertEqual(len(re.findall(r'<input type="checkbox" id="c-[0-9a-d]+" data-bit="\d+"', self.wl)), 12)
        self.assertEqual(len(re.findall(r'<input type="checkbox" id="g-\w+" data-group=', self.wl)), 3)
        self.assertEqual(self.wl.count('<label>'), 12)
        self.assertEqual(self.wl.count('<fieldset class="grp"><legend>'), 3)
        self.assertIn('<div id="wl-live" aria-live="polite" aria-atomic="true">', self.wl)
        self.assertIn('role="switch" aria-checked="false" aria-labelledby="wl-lab-b"', self.wl)

    def test_script_ships_only_the_count_table(self):
        data, _, _, _ = load()
        script = re.search(r"<script>(.*?)</script>", self.wl, flags=re.S).group(1)
        arrays = re.findall(r"\[([0-9,]+)\]", script)
        self.assertEqual(arrays, [",".join(map(str, data["scenario"]["per_owner"])),
                                  ",".join(map(str, data["scenario"]["per_building"]))])
        digest = base64.b64encode(hashlib.sha256(script.encode("utf-8")).digest()).decode("ascii")
        self.assertIn("script-src &#x27;sha256-%s&#x27;" % digest, self.wl)
        self.assertNotIn("<script>", self.ts)
        # no request of any kind: no fetch, no outside address
        for page in (self.ts, self.wl):
            self.assertNotRegex(page, r"fetch\(|XMLHttpRequest|https?://")

    def test_small_numbers_never_hidden_and_flagged_under_20(self):
        flag = '<span class="few">based on few cases</span>'
        cells = 0
        for page in (self.ts, self.wl):
            for cell in re.findall(r'<td class="n">(.*?)</td>', page):
                if cell.startswith("$"):
                    continue
                n = int(re.match(r"[0-9,]+", cell).group().replace(",", ""))
                self.assertEqual(flag in cell, n < 20, cell)
                cells += 1
            self.assertNotRegex(page, r"fewer than (5|20)|>not shown<|suppressed")
        self.assertGreater(cells, 200)
        # every small ticket count of the data is on the page with its flag
        data, _, _, _ = load()
        for n in bd.DISTRICTS:
            view = section(self.ts, 'id="district-%d"' % n)
            for c in bt.CODES:
                v = data["tickets"]["districts"][str(n)][c]
                self.assertIn('<td class="n">%s</td>' % bt.few(v), view)
        self.assertIn("show('wl-few',n<20)", self.wl)

    def test_no_dollars_by_district_or_ward(self):
        for n in bd.DISTRICTS:
            self.assertNotIn("$", section(self.ts, 'id="district-%d"' % n))
        self.assertNotIn("$", section(self.ts, 'id="ts-districts"', "</table>"))
        # outside the district views, dollars stand only in Boston's codes table, its line, and the $1,000 rule
        rest = re.sub(r'<section class="dview".*?</section>', "", self.ts, flags=re.S)
        for m in re.finditer(r"\$[0-9]+(?:,[0-9]{3})*", visible(rest)):
            self.assertTrue(m.group() == "$1,000" or m.group() in visible(section(self.ts, 'id="citywide"')), m.group())
        self.assertEqual(set(re.findall(r"\$[0-9]+(?:,[0-9]{3})*", visible(self.wl))), {"$1,000"})
        data, wards, _, _ = load()
        self.assertEqual(set(data["citywide_unpaid_dollars"]), set(bt.CODES))
        for w in wards["wards"].values():
            self.assertEqual(set(w), {"tickets"})
        for ps in data["ward_pieces"].values():
            for p in ps:
                self.assertEqual(set(p), {"ward", "tickets", "by_group", "whole"})
        self.assertEqual(set(data["tickets"]["districts"]["1"]), set(bt.CODES))

    def test_districts_in_order_1_to_9(self):
        want = ["District %d" % n for n in bd.DISTRICTS]
        pick = section(self.ts, '<ul class="pick">', "</ul>")
        self.assertEqual(re.findall(r">(District \d)<", pick), want)
        head = section(self.ts, 'id="ts-districts"', "</thead>")
        self.assertEqual(re.findall(r">(District \d)<", head), want)
        self.assertEqual(re.findall(r'<section class="dview" id="district-(\d)"', self.ts), [str(n) for n in bd.DISTRICTS])

    def test_no_ranking_words(self):
        for page in (self.ts, self.wl):
            self.assertIsNone(RANKING.search(visible(page)))

    def test_no_dashes_or_held_back_words(self):
        held = re.compile("doc" + "ket|19" + "58|cou" + "rt", re.I)
        for path in OWN_FILES + SHIPPED:
            with open(path, encoding="utf-8") as f:
                text = f.read()
            self.assertNotIn("\u2014", text, path)
            self.assertNotIn("\u2013", text, path)
            self.assertIsNone(held.search(re.sub(r"[0-9a-f]{64}|'sha256-[A-Za-z0-9+/=]+'", " ", text)), path)

    def test_every_new_sentence_is_in_prose_trash(self):
        blocks = bd.read_prose(os.path.join(FOLDER, bt.PROSE))
        for k, b in blocks.items():
            if b["kind"] == "draft":
                self.assertTrue(b["source"].startswith("coordinator draft for the owner to edit, 2026-12-04"), k)
            else:
                self.assertIn(b["kind"], ("owner", "copied"), k)
        # an unlisted sentence on a page stops the build
        data, wards, blocks, labels = load()
        bad = copy.deepcopy(blocks)
        bad["ts-frame-2"]["text"] += " Plus a sentence nobody approved."
        bad["ts-frame-2"]["kind"] = "draft"
        page = bt.render_trash(data, wards, bad, labels)  # the block itself carries it, so it is listed
        self.assertIn("nobody approved", page)
        with self.assertRaisesRegex(ValueError, "not listed"):
            bt.checked(page.replace("Notes on the numbers", "Notes on the numbers, ranked"), bd.Prose(blocks), labels)

    def test_build_refuses_owner_level_or_broken_data(self):
        data, wards, blocks, labels = load()
        bad = copy.deepcopy(data)
        bad["owners_list"] = ["x"]
        with self.assertRaisesRegex(ValueError, "other keys"):
            bt.render_trash(bad, wards, blocks, labels)
        bad = copy.deepcopy(wards)
        bad["wards"]["1"]["dollars"] = 5
        with self.assertRaisesRegex(ValueError, "more than ticket counts|differs"):
            bt.render_trash(data, bad, blocks, labels)
        bad = copy.deepcopy(data)
        bad["scenario"]["per_owner"][0] = 300
        with self.assertRaisesRegex(ValueError, "monotone|differ"):
            bt.render_list(bad, wards, blocks, labels)
        bad = copy.deepcopy(data)
        bad["tickets"]["districts"]["3"]["1"] += 1
        with self.assertRaisesRegex(ValueError, "add up"):
            bt.render_trash(bad, wards, blocks, labels)


class Privacy(unittest.TestCase):
    """Nothing owner-level in any shipped file: aggregates only (always), and none of the private names, addresses,
    lot ids or ticket numbers (when the private paths are set)."""

    def shipped_texts(self):
        out = {}
        for path in SHIPPED:
            with open(path, encoding="utf-8") as f:
                out[path] = f.read()
        return out

    def test_data_files_are_aggregates_only(self):
        data, wards, _, _ = load()
        self.assertEqual(list(data["provenance"]), ["snapshot_date", "tickets_sha256", "scoring_run_sha256",
                                                    "ticket_places_sha256"])

        def walk(x, path=""):
            if isinstance(x, dict):
                for k, v in x.items():
                    self.assertRegex(k, r"^[a-z_0-9]+$", path)
                    walk(v, path + "/" + k)
            elif isinstance(x, list):
                for v in x:
                    walk(v, path)
            elif isinstance(x, str):
                self.assertRegex(x, r"^(\d{4}-\d\d-\d\d|[0-9a-f]{64}|\d{1,2}[a-d]?)$", path)
            else:
                self.assertIsInstance(x, (int, float, bool), path)
                self.assertLessEqual(x, 1705875, path)
        walk(data)
        walk(wards)
        self.assertEqual(max(data["scenario"]["per_owner"]), 247)

    def test_no_long_digit_runs_in_shipped_files(self):
        # parcel and lot ids are 10 digits; SAM ids and owner-level amounts are not on these pages
        for path, text in self.shipped_texts().items():
            text = re.sub(r"[0-9a-f]{64}|'sha256-[A-Za-z0-9+/=]+'|&#x27;sha256-[A-Za-z0-9+/=]+&#x27;", " ", text)
            self.assertEqual(re.findall(r"\d{8,}", text), [], path)
            self.assertNotRegex(text, r"(?i)\b(owner_name|address|parcel|gis_id|pid|sam_id|ticket_no|case_no)\b\s*[\"']?\s*[:=]")

    @unittest.skipUnless(all(os.environ.get(k) for k in ("RMP_TRASH_PRIVATE_CHECK", "RMP_TRASH_TICKETS", "RMP_TRASH_ASSESSMENT")),
                         "private paths not set: the scan against the private files runs on the owner's computer only")
    def test_no_private_value_in_shipped_files(self):
        norm = lambda s: " ".join(re.sub(r"[^A-Z0-9]+", " ", s.upper()).split())  # noqa: E731
        names, addrs, ids = set(), set(), set()
        run = os.path.join(os.environ["RMP_TRASH_PRIVATE_CHECK"], "score-run-cutoff")
        for name in sorted(os.listdir(run)):
            if name.startswith("owners_") and name.endswith(".csv"):
                with open(os.path.join(run, name), newline="", encoding="utf-8") as f:
                    names |= {norm(r["grp"]) for r in csv.DictReader(f) if r.get("grp")}
        with open(os.environ["RMP_TRASH_TICKETS"], newline="", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                for k in ("ticket_no", "case_no"):
                    if r[k].strip():
                        ids.add(norm(r[k]))
                sid = r["sam_id"].strip()
                if sid.endswith(".0"):
                    sid = sid[:-2]
                if len(sid) >= 5:
                    ids.add(sid)
                street = norm(r["violation_street"] or "")
                if street and (r["violation_stno"] or "").strip():
                    addrs.add(norm(r["violation_stno"] + " " + street))
                if (r["contact_addr1"] or "").strip():
                    addrs.add(norm(r["contact_addr1"]))
        with open(os.environ["RMP_TRASH_ASSESSMENT"], newline="", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                for k in ("PID", "GIS_ID"):
                    v = (r.get(k) or "").strip()
                    if v.endswith(".0"):
                        v = v[:-2]
                    if v:
                        ids.add(v)
                        ids.add(v.zfill(10))
                        ids.add(v.lstrip("0"))
                if r.get("OWNER"):
                    names.add(norm(r["OWNER"]))
                if r.get("MAIL_STREET_ADDRESS"):
                    addrs.add(norm(r["MAIL_STREET_ADDRESS"]))
        names.discard("")
        addrs.discard("")
        self.assertGreater(len(names), 40000)
        self.assertGreater(len(addrs), 50000)
        self.assertGreater(len(ids), 100000)
        hits = []
        for path, text in self.shipped_texts().items():
            text = re.sub(r"[0-9a-f]{64}|'sha256-[A-Za-z0-9+/=]+'|&#x27;sha256-[A-Za-z0-9+/=]+&#x27;", " ", text)
            text = re.sub(r"<style>.*?</style>", " ", text, flags=re.S)  # styles hold no content
            # word runs within one piece of text (a table cell, a sentence), not across two cells
            nodes = [norm(_html.unescape(x)).split() for x in re.split(r"<[^>]+>", text)]
            words = [w for node in nodes for w in node]
            grams = {" ".join(node[i:i + n]) for node in nodes for n in range(1, 9) for i in range(len(node) - n + 1)}
            # an id: any token in the private id lists that is 6 or more characters (counts on the page are shorter)
            hits += [(os.path.basename(path), "id", w) for w in set(words) if len(w) >= 6 and w in ids]
            hits += [(os.path.basename(path), "name", g) for g in grams & names if len(g) >= 4 and " " in g]
            hits += [(os.path.basename(path), "address", g) for g in grams & addrs if " " in g]
            single = {g for g in grams & names if " " not in g}
            hits += [(os.path.basename(path), "one-word name", g) for g in single - ALLOWED_ONE_WORD]
        self.assertEqual(sorted(hits), [])


# Ordinary words of the pages that are also, by themselves, the whole name of some owner of record in the
# assessor's file (a one-word owner name). Listed here after the scan of 2026-12-04 found them, so that any other
# one-word match still fails; none is an owner named on these pages.
ALLOWED_ONE_WORD = set()


if __name__ == "__main__":
    unittest.main()
