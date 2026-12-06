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


# ---------------------------------------------------------------- T17 fix F2 (the verifier's N10)

# The classes T17 brought. A T17 style rule may only style an element carrying one of them, or an element inside
# the bar or the picker page's list; nothing on the T16 pages carries any of them (checked below).
T17_HOOK = re.compile(r"\.(sitenav|nav-wide|nav-narrow|back-d|bk-[1-9]|front-list|dist-[1-9]|dl-[1-9])(?![\w-])")


def css_rules(css):
    """(media, selector list, declarations) for every rule; @media one level deep, no other at-rules."""
    rules, media, i = [], None, 0
    while i < len(css):
        if css[i].isspace():
            i += 1
            continue
        if css[i] == "}":
            if media is None:
                raise ValueError("unbalanced } at %d" % i)
            media, i = None, i + 1
            continue
        j = css.index("{", i)
        head = css[i:j].strip()
        if head.startswith("@"):
            if media is not None or not head.startswith("@media "):
                raise ValueError("an at-rule other than one level of @media: " + head)
            media, i = head, j + 1
            continue
        k = css.index("}", j)
        if "{" in css[j + 1:k]:
            raise ValueError("a block inside a rule: " + head)
        rules.append((media, head, css[j + 1:k]))
        i = k + 1
    if media is not None:
        raise ValueError("an @media block is not closed")
    return rules


def split_selectors(sel):
    """The selector list split at its top-level commas (not those inside :has() or :not())."""
    out, depth, cur = [], 0, ""
    for ch in sel:
        depth += ch in "([" and 1 or ch in ")]" and -1 or 0
        if ch == "," and depth == 0:
            out.append(cur.strip())
            cur = ""
        else:
            cur += ch
    return out + [cur.strip()]


def compounds(sel):
    """A selector's compound parts and the combinators between them (" ", ">", "+" or "~")."""
    parts, combs, depth, cur, comb = [], [], 0, "", None
    for ch in sel.strip():
        if ch in "([":
            depth += 1
        elif ch in ")]":
            depth -= 1
        if depth == 0 and ch in " >+~":
            if cur:
                parts.append(cur)
                cur = ""
                comb = " " if comb is None else comb
            comb = ch if ch != " " else (comb or " ")
            continue
        if comb is not None and not cur and parts:
            combs.append(comb)
            comb = None
        cur += ch
    parts.append(cur)
    return parts, combs


def own(compound):
    """The compound's own classes, with what is inside :has(), :not() and [ ] taken out."""
    out, depth = "", 0
    for ch in compound:
        if ch in "([":
            depth += 1
        elif ch in ")]":
            depth -= 1
        elif depth == 0:
            out += ch
    return out


def print_blocks(page):
    """The inside of every @media print block in the page's styles."""
    out = []
    for m in re.finditer(r"@media print\{", page):
        depth, i = 1, m.end()
        while depth:
            depth += {"{": 1, "}": -1}.get(page[i], 0)
            i += 1
        out.append(page[m.end():i - 1])
    return out


def aimed_at_t17(sel):
    """True when the selector can only match an element T17 brought: its subject carries a T17 class, or it sits
    inside one, reached through descendant or child steps only (not a sibling step out of it)."""
    parts, combs = compounds(sel)
    if T17_HOOK.search(own(parts[-1])):
        return True
    for i, part in enumerate(parts[:-1]):
        if T17_HOOK.search(own(part)) and all(c in (" ", ">") for c in combs[i:]):
            return True
    return False


def t17_styles():
    return (("NAV_CSS", bd.NAV_CSS), ("BACK_CSS", bd.BACK_CSS), ("FRONT_CSS", bd.FRONT_CSS),
            ("MAP_OUTLINE_CSS", bv.MAP_OUTLINE_CSS))


class Guards(unittest.TestCase):
    """The verifier planted four changes that the T16 comparisons missed (fix round F2). These guards catch each."""

    @classmethod
    def setUpClass(cls):
        cls.pages = {}
        cls.pages.update(td.build_pages_t17(True))
        cls.pages.update(bt.render_all(*bt.load(FOLDER)))
        cls.pages.update(bv.render_all(FOLDER, ward_map=os.path.isfile(tv.REAL_TRASH))[0])

    def test_builders_make_the_pinned_bytes(self):
        """(a) The adapter in test_districts takes off only its own pinned copies; here the builders must still make
        exactly those, so a change to the bar, the styles, the back links or the picker's section is a change to
        the pins, made on purpose."""
        self.assertEqual(bd.NAV_CSS, td.T17_NAV_CSS)
        self.assertEqual(bd.BACK_CSS, td.T17_BACK_CSS)
        self.assertEqual(bd.FRONT_CSS, td.T17_FRONT_CSS)
        self.assertEqual(bd.ONE_PAGER_LINK, td.T17_ONE_PAGER_LINK)
        self.assertEqual([(f, t, c) for f, t, c in bd.NAV_ITEMS], list(td.T17_NAV_ITEMS))
        for args in [(None,), ("index.html",), ("how-we-counted.html",)] + [(None, "../", n) for n in range(1, 10)] + [
                (f,) for f, _, _ in td.T17_NAV_ITEMS]:
            self.assertEqual(bd.site_nav(*args), td.t17_nav(*args), args)
        self.assertEqual(bd.back_links("", targets=True), td.t17_back_links())
        self.assertEqual(bd.front_door(bd.Prose(bd.read_prose(os.path.join(FOLDER, bd.PROSE)))), td.t17_front())
        # and every page under /districts carries the pinned bar styles and back-link styles, once
        for rel in CURRENT:
            self.assertEqual(self.pages[rel].count(td.T17_NAV_CSS), 1, rel)
        for rel in VIEWS + ["how-we-counted.html"]:
            self.assertEqual(self.pages[rel].count(td.T17_BACK_CSS), 1, rel)
        self.assertEqual(self.pages["ward-map.html"].count(bv.MAP_OUTLINE_CSS), 1)

    def test_t17_styles_only_reach_t17_elements(self):
        """(b) Every rule T17 brings is aimed at T17's own elements; in print it only hides them."""
        for name, css in t17_styles():
            rules = css_rules(css)
            self.assertTrue(rules, name)
            for media, sel, decl in rules:
                self.assertIn(media, (None, "@media (max-width:760px)", "@media print", "@media screen"), (name, media))
                for one in split_selectors(sel):
                    self.assertTrue(aimed_at_t17(one), "%s: %r reaches beyond T17's elements" % (name, one))
                if media == "@media print":
                    self.assertTrue(all(T17_HOOK.search(own(compounds(x)[0][-1])) for x in split_selectors(sel)),
                                    (name, sel))
                    self.assertIn(decl, ("display:none", "display:none!important"), (name, sel))
                self.assertNotIn("@import", decl)
        # the hooks are new: nothing on the pages as T16 left them carries one
        for rel, p in td.build_pages(True).items():
            self.assertIsNone(T17_HOOK.search(re.sub(r"<style>.*?</style>", "", p, flags=re.S)), rel)

    def test_the_style_check_catches_the_plants(self):
        """The verifier's plants, and a few more ways out of the new elements, all fail the check."""
        for css in ["@media print{.points-sec{display:none!important}}", "@media screen{.points-sec{display:none}}",
                    "main h1,dl.ways{display:none}", "nav.sitenav ~ main h1{display:none}",
                    "nav.sitenav + main{display:none}", "body:has(.bk-1) h1{display:none}",
                    "p:not(.back-d){display:none}", ".back-d,section{display:none}",
                    "@media print{.bk-1 ~ *{display:none}}", "@media print{nav.sitenav{display:block}}",
                    "@import url(x.css);"]:
            with self.subTest(css=css):
                ok = True
                try:
                    for media, sel, decl in css_rules(css):
                        ok = ok and all(aimed_at_t17(x) for x in split_selectors(sel))
                        if media == "@media print":
                            ok = ok and decl in ("display:none", "display:none!important")
                except ValueError:
                    ok = False
                self.assertFalse(ok)

    def test_one_pager_link_is_screen_only(self):
        """(c) The district page's one link to its one-pager keeps its screen-only class, and the print styles hide
        that class."""
        for n in range(1, 10):
            p = self.pages["%d/index.html" % n]
            self.assertEqual(p.count('href="one-pager.pdf"'), 1, n)
            line = re.search(r'<p class="([^"]*)"><a href="one-pager.pdf">Download one-pager</a></p>', p)
            self.assertIsNotNone(line, n)
            self.assertIn("no-print", line.group(1).split(), n)
            hide = [d for block in print_blocks(p) for _, sel, d in css_rules(block)
                    if ".no-print" in split_selectors(sel)]
            self.assertEqual(hide, ["display:none!important"], n)


if __name__ == "__main__":
    unittest.main()
