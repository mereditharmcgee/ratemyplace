"""The site's copy of the district pages (public/districts/) must be exactly what the generators make.

The pages are built by build_districts.py, build_trash.py and build_views.py and copied byte for byte into
public/districts/, which the site serves as plain files. This test rebuilds them from the generators into a
temporary folder and fails if any file under public/districts/ differs by a byte, or if a file is added or
missing there, so a hand edit of the copy, or a generator change without a fresh copy, is caught.

The nine one-pager PDFs are printed by build_views.py with Node and Playwright (make_one_pagers.cjs), on this
computer's fonts. Where those can run, the fresh build prints them too and they are compared byte for byte
(test_one_pager_pdfs_are_a_fresh_print); where they cannot (the dashboard CI job installs no Playwright at this
step), that one test says it was skipped, and the other test still requires each PDF to be present, and
test_views.py checks each is one Letter page.

To refresh the copy after a generator change, from dashboard/council-preview:

    python build_districts.py
    python build_trash.py
    python build_views.py --pdf --publish

then copy build_districts.py's twelve pages and build_trash.py's two from dist/districts/ to public/districts/
(build_views.py --publish copies its own files and the PDFs).

Standard library only.
"""

import os
import shutil
import subprocess
import sys
import tempfile
import unittest

FOLDER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, FOLDER)

import build_districts as bd  # noqa: E402
import build_trash as bt  # noqa: E402
import build_views as bv  # noqa: E402

REPO = os.path.dirname(os.path.dirname(FOLDER))
PUBLISHED = os.path.join(REPO, "public", "districts")

DISTRICTS = range(1, 10)
# Every file public/districts/ holds, by the generator that makes it.
FROM_DISTRICTS = (["index.html", "how-to-use.html", "how-we-counted.html"]
                  + ["%d/index.html" % n for n in DISTRICTS]
                  + ["fonts/InstrumentSerif-Regular.woff2", "fonts/InterVariable-Italic.woff2",
                     "fonts/InterVariable.woff2", "fonts/LICENSE.txt", "fonts/OFL.txt"])
FROM_TRASH = ["trash-and-snow.html", "what-the-list-would-count.html"]
FROM_VIEWS = (["ward-map.html", "complaint-types.html", "heat-by-month.html"]
              + ["%d/one-pager.html" % n for n in DISTRICTS])
PDFS = ["%d/one-pager.pdf" % n for n in DISTRICTS]
EXPECTED = sorted(FROM_DISTRICTS + FROM_TRASH + FROM_VIEWS + PDFS)

DATA_FILES = (bd.DATA, bt.DATA, bt.WARDS, bv.VIEWS, bv.GEO)
PROSE_FILES = (bd.PROSE, bt.PROSE, bv.PROSE)


def tree(root):
    """Relative path (with /) -> bytes, for every file under root."""
    out = {}
    for d, _, files in os.walk(root):
        for name in files:
            path = os.path.join(d, name)
            with open(path, "rb") as f:
                out[os.path.relpath(path, root).replace(os.sep, "/")] = f.read()
    return out


def can_print():
    """Node and the repository's Playwright can run make_one_pagers.cjs here."""
    node = shutil.which("node")
    if not node:
        return False
    r = subprocess.run([node, "-e", "require.resolve('playwright')"], cwd=FOLDER, capture_output=True)
    return r.returncode == 0


def fresh_build(pdf=False):
    """The generators' output, built from this folder's inputs into a temporary folder, in order: the
    district pages, the trash and snow pages, the views and one-pagers (with pdf, the PDFs too)."""
    with tempfile.TemporaryDirectory() as tmp:
        os.makedirs(os.path.join(tmp, "data"))
        for rel in DATA_FILES:
            shutil.copy(os.path.join(FOLDER, rel), os.path.join(tmp, rel))
        for rel in PROSE_FILES:
            shutil.copy(os.path.join(FOLDER, rel), tmp)
        shutil.copytree(os.path.join(FOLDER, bd.FONT_DIR), os.path.join(tmp, bd.FONT_DIR))
        bd.main(tmp)
        bt.main(tmp)
        out, _, pdf_dir = bv.main(tmp, pdf=pdf)
        built = tree(out)
        if pdf_dir:
            try:
                for rel in PDFS:
                    with open(os.path.join(pdf_dir, *rel.split("/")), "rb") as f:
                        built[rel] = f.read()
            finally:
                shutil.rmtree(pdf_dir, ignore_errors=True)
        return built


def differences(published, built):
    """What differs between two trees: files only in one, and files whose bytes differ."""
    added = sorted(set(published) - set(built))
    missing = sorted(set(built) - set(published))
    changed = sorted(k for k in set(published) & set(built) if published[k] != built[k])
    return added, missing, changed


class PublishedCopy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.built = fresh_build()

    def test_public_districts_is_the_generator_output(self):
        self.assertTrue(os.path.isdir(PUBLISHED), "public/districts/ is missing")
        built = self.built
        # what the generators make, besides the PDFs: 12 district pages (the picker, the how-to file, the
        # how-we-counted page and nine districts) and five font files; two trash and snow pages; three views
        # and nine one-pagers
        self.assertEqual(sorted(built), sorted(FROM_DISTRICTS + FROM_TRASH + FROM_VIEWS))
        self.assertEqual(len(built), 17 + 2 + 3 + 9)
        published = tree(PUBLISHED)
        self.assertEqual(sorted(published), EXPECTED, "public/districts/ does not hold exactly the expected files")
        self.assertEqual(len(published), 40)
        for rel in PDFS:  # their bytes: test_one_pager_pdfs_are_a_fresh_print
            self.assertTrue(published[rel].startswith(b"%PDF-"), rel)
        added, missing, changed = differences({k: v for k, v in published.items() if k not in PDFS}, built)
        self.assertEqual(added, [], "files in public/districts/ that the generators do not make")
        self.assertEqual(missing, [], "files the generators make that are missing from public/districts/")
        self.assertEqual(changed, [], "files in public/districts/ that differ from the generators' output")

    def test_one_pager_pdfs_are_a_fresh_print(self):
        if not can_print():
            self.skipTest("Node or Playwright is not available here, so the PDFs cannot be printed again")
        built = fresh_build(pdf=True)
        published = tree(PUBLISHED)
        self.assertEqual(sorted(built), EXPECTED)
        self.assertEqual(differences(published, built), ([], [], []))

    def test_the_comparison_catches_a_change(self):
        built = self.built
        edited = dict(built)
        edited["7/index.html"] = edited["7/index.html"].replace(b"District 7", b"District 8", 1)
        edited["extra.html"] = b"<p>hand-made</p>"
        del edited["fonts/OFL.txt"]
        self.assertEqual(differences(edited, built), (["extra.html"], ["fonts/OFL.txt"], ["7/index.html"]))
        # a line-ending change alone is a difference too
        crlf = dict(built)
        crlf["index.html"] = crlf["index.html"].replace(b"\n", b"\r\n")
        self.assertEqual(differences(crlf, built), ([], [], ["index.html"]))
        # a view's page and a one-pager are compared like the rest
        for rel in ("ward-map.html", "7/one-pager.html", "trash-and-snow.html"):
            edited = dict(built)
            edited[rel] = edited[rel] + b" "
            self.assertEqual(differences(edited, built), ([], [], [rel]))


if __name__ == "__main__":
    unittest.main()
