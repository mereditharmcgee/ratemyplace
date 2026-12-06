"""T17, the navigation round (her brief of 2026-12-06): one navigation bar on every page under /districts, the
picker page as a front door, and district memory on the views.

Run from dashboard/council-preview: python -m unittest discover -s tests
"""
import html as _html
import os
import re
import sys
import unittest

FOLDER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, FOLDER)

import build_districts as bd  # noqa: E402
import build_trash as bt  # noqa: E402
import build_views as bv  # noqa: E402
import test_districts as td  # noqa: E402
import test_views as tv  # noqa: E402
import held_words  # noqa: E402

# Her items, her order, her words.
ITEMS = [("index.html", "Council districts"), ("trash-and-snow.html", "Trash and snow"),
         ("what-the-list-would-count.html", "What the list would count"), ("ward-map.html", "Ward map"),
         ("complaint-types.html", "Complaint types"), ("heat-by-month.html", "Heat by month"),
         ("how-we-counted.html", "How we counted")]
VIEWS = ["trash-and-snow.html", "what-the-list-would-count.html", "ward-map.html", "complaint-types.html",
         "heat-by-month.html"]
DISTRICT_PAGES = ["%d/index.html" % n for n in range(1, 10)]
# Each page and the nav item it is (None: a district page, whose own District menu marks it, and the how-to file).
CURRENT = dict([(f, f) for f, _ in ITEMS] + [(p, None) for p in DISTRICT_PAGES] + [("how-to-use.html", None)])
DASH = re.compile("[–—]")


def nav_of(page):
    found = re.findall(r'<nav class="sitenav no-print".*?</nav>\n', page, re.S)
    return found


def links(fragment):
    return [(h, _html.unescape(t), cur) for h, cur, t in
            re.findall(r'<a href="([^"]*)"( aria-current="page")?>([^<]*)</a>', fragment)]


class Navigation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pages = {}
        cls.pages.update(td.build_pages_t17(True))
        cls.pages.update(bt.render_all(*bt.load(FOLDER)))
        views, cls.view_blocks = bv.render_all(FOLDER, ward_map=os.path.isfile(tv.REAL_TRASH))
        cls.pages.update(views)
        cls.blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))

    def test_every_page(self):
        """Her list: the picker, the nine district pages, how we counted, the five views and the how-to file, 17."""
        self.assertEqual(sorted(CURRENT), sorted(p for p in self.pages if not p.endswith("one-pager.html")))
        self.assertEqual(len(CURRENT), 17)

    def test_bar_on_every_page_in_her_order(self):
        for rel in CURRENT:
            p = self.pages[rel]
            navs = nav_of(p)
            self.assertEqual(len(navs), 1, rel)
            nav = navs[0]
            prefix = "../" if rel in DISTRICT_PAGES else ""
            wide = re.search(r'<ul class="nav-wide">(.*?)</ul>', nav).group(1)
            narrow = re.search(r'<details class="nav-narrow"><summary>Menu</summary><ul>(.*?)</ul></details>',
                               nav).group(1)
            self.assertEqual(wide, narrow, rel)  # the phone menu holds the same seven
            got = links(wide)
            self.assertEqual([t for _, t, _ in got], [t for _, t in ITEMS], rel)
            self.assertEqual([h.split("#")[0] for h, _, _ in got], [prefix + f for f, _ in ITEMS], rel)
            # the bar comes right after the site's header, before the page's main
            self.assertLess(p.index("</header>"), p.index(nav), rel)
            self.assertLess(p.index(nav), p.index('<main id="main"'), rel)

    def test_current_page_marked(self):
        for rel, cur in CURRENT.items():
            got = links(nav_of(self.pages[rel])[0].split("<details")[0])
            marked = [h for h, _, c in got if c]
            self.assertEqual(marked, [cur] if cur else [], rel)
        self.assertIn('nav.sitenav a[aria-current="page"]{background:var(--teal);color:#fff;font-weight:600}',
                      bd.NAV_CSS)  # the visible style

    def test_district_pages_carry_the_district(self):
        for n in range(1, 10):
            got = links(nav_of(self.pages["%d/index.html" % n])[0].split("<details")[0])
            self.assertEqual(got[0][0], "../index.html")  # the picker is not set to a district
            for h, _, _ in got[1:]:
                self.assertTrue(h.endswith("#district-%d" % n), h)
            # her District 1 to 9 menu stays where it was, and the one-pager stays one click away
            p = self.pages["%d/index.html" % n]
            self.assertEqual(p.count(bd.ONE_PAGER_LINK), 1)
            self.assertIn('href="one-pager.pdf"', bd.ONE_PAGER_LINK)
        for rel in CURRENT:
            if rel not in DISTRICT_PAGES:
                self.assertNotIn("#district-", nav_of(self.pages[rel])[0], rel)

    def test_hidden_in_print(self):
        self.assertIn("@media print{nav.sitenav{display:none!important}}", bd.NAV_CSS)
        for rel in CURRENT:
            p = self.pages[rel]
            self.assertEqual(p.count(bd.NAV_CSS), 1, rel)
            self.assertIn(",.no-print,", p, rel)  # the print styles every page shares hide .no-print

    def test_works_without_script(self):
        """The phone menu is a details element and the bar has no script of its own."""
        for rel in CURRENT:
            nav = nav_of(self.pages[rel])[0]
            self.assertNotIn("<script", nav)
            self.assertIsNone(re.search(r" on[a-z]+=", nav))  # no inline handlers
        self.assertIn("@media (max-width:760px){nav.sitenav .nav-wide{display:none}nav.sitenav .nav-narrow{display:block}",
                      bd.NAV_CSS)

    def test_one_pagers_have_no_bar(self):
        for n in range(1, 10):
            p = self.pages["%d/one-pager.html" % n]
            self.assertNotIn("sitenav", p)
            self.assertNotIn("back-d", p)

    def test_back_links(self):
        for rel in VIEWS + ["how-we-counted.html"]:
            p = self.pages[rel]
            for n in range(1, 10):
                want = '<a href="%d/index.html">Back to District %d</a></p>' % (n, n)
                self.assertEqual(p.count(want), 1, (rel, n))
                # an address ending #district-n has something to point at
                self.assertEqual(len(re.findall(r'id="district-%d"' % n, p)), 1, (rel, n))
            self.assertEqual(p.count(bd.BACK_CSS), 1, rel)
        for n in range(1, 10):
            self.assertIn('body:not([data-d]):has(#district-%d:target) .bk-%d' % (n, n), bd.BACK_CSS)
            self.assertIn('body[data-d="district-%d"] .bk-%d' % (n, n), bd.BACK_CSS)
        self.assertIn("District 7 is outlined on the map.", bv.visible_text(self.pages["ward-map.html"]))
        self.assertIn("body:has(#district-7:target) .wmap .dist-7{stroke-width:7}", self.pages["ward-map.html"])
        for rel in ("complaint-types.html", "heat-by-month.html"):  # a press on a district button sets it too
            self.assertIn("d.body.setAttribute('data-d',k)", self.pages[rel])
        for rel in CURRENT:
            if rel not in VIEWS + ["how-we-counted.html"]:
                self.assertNotIn("back-d", self.pages[rel].replace(bd.BACK_CSS, ""), rel)

    def test_front_door(self):
        p = self.pages["index.html"]
        front = re.search(r'<section class="front no-print".*?</section>', p, re.S).group(0)
        self.assertLess(p.index('<ul class="pick">'), p.index(front))  # the nine buttons stay first
        items = re.findall(r'<li><a href="([^"]+)">([^<]+)</a>([^<]+)</li>', front)
        self.assertEqual([(f, t) for f, t, _ in items], ITEMS[1:])
        for (f, k), (_, _, text) in zip(bd.FRONT_VIEWS, items):
            self.assertEqual(self.blocks[k]["kind"], "draft", k)
            self.assertEqual(_html.unescape(text), self.blocks[k]["text"], k)
        self.assertEqual(re.findall(r'<a href="(\d)/one-pager.pdf">District (\d)</a>', front),
                         [(str(n), str(n)) for n in range(1, 10)])
        drafts = " ".join(self.blocks[k]["text"] for k in bd.FRONT_BLOCKS)
        self.assertIsNone(DASH.search(drafts))
        self.assertIsNone(bv.ranking_word(drafts))
        self.assertIsNone(tv.Pages.RETIRED_RE.search(drafts))
        for w in td.BANNED:
            self.assertNotIn(w, drafts)
        self.assertIsNone(held_words.SOURCE_RE.search(drafts))  # no held-back word
        # the only figures: the fine line, the wards and the complaint year, none from a count
        self.assertEqual(sorted(re.findall(r"[\d,]*\d", drafts)), ["1,000", "2025", "22"])
        for k in bd.FRONT_BLOCKS:  # one plain sentence each
            self.assertEqual(self.blocks[k]["text"].count(". "), 0, k)
            self.assertTrue(self.blocks[k]["text"].endswith("."), k)

    def test_no_dashes_in_the_bar(self):
        for rel in CURRENT:
            self.assertIsNone(DASH.search(nav_of(self.pages[rel])[0]), rel)


if __name__ == "__main__":
    unittest.main()
