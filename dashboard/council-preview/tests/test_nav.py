"""T17, the navigation round (her brief of 2026-12-06): one navigation bar on every page under /districts, the
picker page as a front door, and district memory on the views.

Run from dashboard/council-preview: python -m unittest discover -s tests
"""
import hashlib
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
            # her three of 2026-12-06 word for word (Kind: owner); the other four are drafts, hers to edit
            want = ("owner", td.T17_HER_FRONT[k]) if k in td.T17_HER_FRONT else ("draft", self.blocks[k]["text"])
            self.assertEqual((self.blocks[k]["kind"], self.blocks[k]["text"]), want, k)
            self.assertEqual(_html.unescape(text), self.blocks[k]["text"], k)
        self.assertEqual(self.blocks["front-one-pagers"]["kind"], "draft")
        self.assertEqual(re.findall(r'<a href="(\d)/one-pager.pdf">District (\d)</a>', front),
                         [(str(n), str(n)) for n in range(1, 10)])
        drafts = " ".join(self.blocks[k]["text"] for k in bd.FRONT_BLOCKS)
        self.assertIsNone(DASH.search(drafts))
        self.assertIsNone(bv.ranking_word(drafts))
        self.assertIsNone(tv.Pages.RETIRED_RE.search(drafts))
        # no banned or held-back word and no other figure: her trash sentence, exact, is the one exception (the
        # ordinance's number, in her words); the wards and the complaint year are the only other figures
        self.assertEqual(drafts.count(td.T17_HER_FRONT["front-trash"]), 1)
        rest = drafts.replace(td.T17_HER_FRONT["front-trash"], " ")
        for w in td.BANNED:
            self.assertNotIn(w, rest)
        self.assertIsNone(held_words.SOURCE_RE.search(rest))
        self.assertEqual(sorted(re.findall(r"[\d,]*\d", rest)), ["2025", "22"])
        for k in bd.FRONT_BLOCKS:  # one plain sentence each
            self.assertEqual(self.blocks[k]["text"].count(". "), 0, k)
            self.assertTrue(self.blocks[k]["text"].endswith("."), k)

    def test_no_dashes_in_the_bar(self):
        for rel in CURRENT:
            self.assertIsNone(DASH.search(nav_of(self.pages[rel])[0]), rel)


# ---------------------------------------------------------------- T17 fix F2 (the verifier's N10)

# The classes T17 brought on elements T17 brought. A T17 style rule may only style an element carrying one of them,
# or an element inside the bar or the picker page's list; nothing on the pages as T16 left them carries any of them
# (checked below). The ward map's dist-N and dl-N are new classes on lines and labels the map already had, so they
# are not hooks: the outline rules are pinned byte for byte and may do only what those bytes do (round 3).
T17_HOOK = re.compile(r"\.(sitenav|nav-wide|nav-narrow|back-d|bk-[1-9]|front-list)(?![\w-])")
# The outline's one shape of rule: on screen, district N's own line 7px wide or its own label in teal.
OUTLINE_RULE = re.compile(r"body:has\(#district-([1-9]):target\) \.wmap \.(dist|dl)-\1")
OUTLINE_DECL = {"dist": "stroke-width:7", "dl": "fill:var(--teal)"}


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
    return (("NAV_CSS", bd.NAV_CSS), ("BACK_CSS", bd.BACK_CSS), ("FRONT_CSS", bd.FRONT_CSS))


def scope_ok(css):
    """True when every rule is aimed at T17's own elements and, in print, only hides them."""
    try:
        rules = css_rules(css)
    except ValueError:
        return False
    for media, sel, decl in rules:
        if media not in (None, "@media (max-width:760px)", "@media print", "@media screen") or "@import" in decl:
            return False
        if not all(aimed_at_t17(x) for x in split_selectors(sel)):
            return False
        if media == "@media print" and (decl not in ("display:none", "display:none!important") or not all(
                T17_HOOK.search(own(compounds(x)[0][-1])) for x in split_selectors(sel))):
            return False
    return bool(rules)


def outline_ok(css):
    """True when every rule is the outline's own shape: on screen, district N's line or label, nothing else."""
    try:
        rules = css_rules(css)
    except ValueError:
        return False
    for media, sel, decl in rules:
        m = OUTLINE_RULE.fullmatch(sel)
        if media != "@media screen" or not m or decl != OUTLINE_DECL[m.group(2)]:
            return False
    return len(rules) == 18


# Round 3 (the verifier's NEW-10 and NEW-11): each page's styles, with T17's pinned pieces taken off once each, are
# byte for byte its styles at ec57f9f (origin/main before T17; sha256 of the page's <style> contents joined, taken
# from that commit's public/districts). A rule added to a page's or a view's own styles fails here.
STYLES_AT_EC57F9F = {
    "index.html": "e08023e7251ecd34f45d16468dac56b88eece9f8b3a68c349f999c5d088dda30",
    "how-to-use.html": "e08023e7251ecd34f45d16468dac56b88eece9f8b3a68c349f999c5d088dda30",
    "how-we-counted.html": "92c9b49d5e6bd2a4087ece9f143ce2a24bb8567808692f3dc4f3d1639a133eb3",
    "1/index.html": "2ef52f1e16813f86ee79ae9d4cc4d6ac14de3d76a6f6282f5cea70ed1e1cfe3a",
    "2/index.html": "84532aab75a9a34421e0fadc1c3090626ea2ffa7ab1ece38676159f23c29a2f4",
    "3/index.html": "0d25b42b8efb031c3bb23bc32faf008886e58d1b21c98d2b319a5270721842d0",
    "4/index.html": "ca03c10681fbbb65a4cb33f6a75118450cfe1cc573c5b3970dd02ace8ec716d5",
    "5/index.html": "459c469af066f422d49e2198bdbfd349510a28aeb2195558eeba40424bf69eff",
    "6/index.html": "88a6672d9d0a69c7655608ccae5df70f6df9c338e1381e35dc4362a15d8e214c",
    "7/index.html": "f52ab63ed38fc4c6891b2496249558fce72d1e118a309ff94b1b11b9ac2f7045",
    "8/index.html": "7bab31052694701162ee8ba9c5195a3052d5d8d209d427408d7af529021385ca",
    "9/index.html": "1c8ea0c28450de4d1c7ccf792f5d0a74e3dc93be19f718dfdcaa7ae3ef8a76e0",
    "trash-and-snow.html": "c33d60d6bd57c3d9d12b0aeaaeedbe25a9cddd9131407b2f77938e4a66370887",
    "what-the-list-would-count.html": "c9a57f4f35dd4179bc531e05baeb3c41ae492888d8ad0f87f6dca97f93dcaa1d",
    "ward-map.html": "1ef3aef0a7190ee57414ad89f5b99840eae4afa4d0cde7dd7aeb9a8b24327a05",
    "complaint-types.html": "28eec310df61d8bb86a6202606020ed1957a4c852738d05e5881ad1c4097d080",
    "heat-by-month.html": "d009715297a8dd80deef29cc4e2829dd4077edf5b73abf3c22b491c289645689",
}
T17_STYLE_PIECES = dict(
    [("index.html", (td.T17_NAV_CSS + td.T17_FRONT_CSS,)), ("how-to-use.html", (td.T17_NAV_CSS,)),
     ("how-we-counted.html", (td.T17_NAV_CSS + td.T17_BACK_CSS,)),
     ("ward-map.html", (td.T17_MAP_OUTLINE_CSS, td.T17_NAV_CSS + td.T17_BACK_CSS))]
    + [("%d/index.html" % n, (td.T17_NAV_CSS,)) for n in range(1, 10)]
    + [(f, (td.T17_NAV_CSS + td.T17_BACK_CSS,)) for f in ("trash-and-snow.html", "what-the-list-would-count.html",
                                                          "complaint-types.html", "heat-by-month.html")])


def styles_without_t17(page, rel):
    s = "".join(re.findall(r"<style>(.*?)</style>", page, re.S))
    for piece in T17_STYLE_PIECES[rel]:
        if s.count(piece) != 1:
            raise AssertionError("%s: a pinned T17 style piece is not in the styles exactly once" % rel)
        s = s.replace(piece, "")
    return s


def view_as_t16(page, rel):
    """A view with T17's pinned markup taken off: the bar, and its links back."""
    page = td.cut_once(page, td.t17_nav(rel), rel)
    if rel == "what-the-list-would-count.html":
        return td.cut_once(page, td.t17_back_links(), rel)
    if rel == "ward-map.html":
        return td.cut_once(page, td.t17_back_links(td.T17_WM_OUTLINE), rel)
    for n in range(1, 10):
        page = td.cut_once(page, td.t17_back_link(n), rel)
    return page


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
        self.assertEqual(bd.back_links("", bv.WM_OUTLINE, targets=True), td.t17_back_links(td.T17_WM_OUTLINE))
        for n in range(1, 10):
            self.assertEqual(bd.back_link(n), td.t17_back_link(n))
        self.assertEqual(bv.MAP_OUTLINE_CSS, td.T17_MAP_OUTLINE_CSS)  # round 3: the outline, byte for byte
        self.assertEqual(bd.front_door(bd.Prose(bd.read_prose(os.path.join(FOLDER, bd.PROSE)))), td.t17_front())
        # and every page under /districts carries the pinned bar styles and back-link styles, once
        for rel in CURRENT:
            self.assertEqual(self.pages[rel].count(td.T17_NAV_CSS), 1, rel)
        for rel in VIEWS + ["how-we-counted.html"]:
            self.assertEqual(self.pages[rel].count(td.T17_BACK_CSS), 1, rel)
        self.assertEqual(self.pages["ward-map.html"].count(td.T17_MAP_OUTLINE_CSS), 1)

    def test_t17_styles_only_reach_t17_elements(self):
        """(b) Every rule T17 brings is aimed at T17's own elements; in print it only hides them."""
        for name, css in t17_styles():
            self.assertTrue(scope_ok(css), name)
            for media, sel, decl in css_rules(css):
                for one in split_selectors(sel):
                    self.assertTrue(aimed_at_t17(one), "%s: %r reaches beyond T17's elements" % (name, one))
        # the ward map's outline does only what its pinned bytes do: on screen, the district's own line and label
        self.assertTrue(outline_ok(bv.MAP_OUTLINE_CSS))
        # the hooks are new: nothing on the pages as T16 left them carries one, the five views included
        t16 = dict(td.build_pages(True))
        t16.update({rel: view_as_t16(self.pages[rel], rel) for rel in VIEWS})
        self.assertEqual(sorted(t16), sorted(CURRENT))
        for rel, p in t16.items():
            self.assertIsNone(T17_HOOK.search(re.sub(r"<style>.*?</style>", "", p, flags=re.S)), rel)

    def test_page_styles_are_ec57f9f_plus_the_pinned_pieces(self):
        """Round 3: on all 17 pages, the five views included, the styles are ec57f9f's byte for byte plus T17's
        pinned pieces, so no rule is added to a page's own styles (the verifier's NEW-10 and NEW-11)."""
        self.assertEqual(sorted(STYLES_AT_EC57F9F), sorted(CURRENT))
        for rel in CURRENT:
            s = styles_without_t17(self.pages[rel], rel)
            self.assertEqual(hashlib.sha256(s.encode("utf-8")).hexdigest(), STYLES_AT_EC57F9F[rel], rel)

    def test_the_style_check_catches_the_plants(self):
        """The verifier's plants, and a few more ways out of the new elements, all fail the check."""
        for css in ["@media print{.points-sec{display:none!important}}", "@media screen{.points-sec{display:none}}",
                    "main h1,dl.ways{display:none}", "nav.sitenav ~ main h1{display:none}",
                    "nav.sitenav + main{display:none}", "body:has(.bk-1) h1{display:none}",
                    "p:not(.back-d){display:none}", ".back-d,section{display:none}",
                    "@media print{.bk-1 ~ *{display:none}}", "@media print{nav.sitenav{display:block}}",
                    "@import url(x.css);"]:
            with self.subTest(css=css):
                self.assertFalse(scope_ok(css))
        # the dist-N and dl-N classes are not hooks: a rule on them fails the bar's check
        self.assertFalse(scope_ok(".wmap .dist-3,.wmap .dl-3{display:none}"))
        # and the outline's own check refuses the verifier's NEW-5, NEW-6 and NEW-7
        outline = bv.MAP_OUTLINE_CSS
        for css in [outline.replace("@media screen{", "@media print{.wmap .dl-3{display:none!important}}@media screen{", 1),
                    outline.replace("@media screen{", "@media screen{.wmap .dist-3,.wmap .dl-3{display:none}", 1),
                    outline.replace("@media screen{", "@media screen{body:has(#district-7:target) .wmap{display:none}", 1),
                    outline.replace("stroke-width:7", "display:none", 1),
                    outline.replace(".dist-3{", ".dist-4{", 1)]:
            with self.subTest(css=css[:80]):
                self.assertFalse(outline_ok(css))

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
