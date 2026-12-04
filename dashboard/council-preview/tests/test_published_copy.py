"""The site's copy of the district pages (public/districts/) must be exactly what the generator makes.

The pages are built by build_districts.py and copied byte for byte into public/districts/, which the
site serves as plain files. This test rebuilds them from the generator into a temporary folder and
fails if any file under public/districts/ differs by a byte, or if a file is added or missing there,
so a hand edit of the copy, or a generator change without a fresh copy, is caught.

To refresh the copy after a generator change, from the repository root:

    python dashboard/council-preview/build_districts.py
    rm -r public/districts && cp -r dashboard/council-preview/dist/districts public/districts

Standard library only.
"""

import os
import shutil
import sys
import tempfile
import unittest

FOLDER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, FOLDER)

import build_districts as bd  # noqa: E402

REPO = os.path.dirname(os.path.dirname(FOLDER))
PUBLISHED = os.path.join(REPO, "public", "districts")


def tree(root):
    """Relative path (with /) -> bytes, for every file under root."""
    out = {}
    for d, _, files in os.walk(root):
        for name in files:
            path = os.path.join(d, name)
            with open(path, "rb") as f:
                out[os.path.relpath(path, root).replace(os.sep, "/")] = f.read()
    return out


def fresh_build():
    """The generator's output, built from this folder's inputs into a temporary folder."""
    with tempfile.TemporaryDirectory() as tmp:
        os.makedirs(os.path.join(tmp, "data"))
        shutil.copy(os.path.join(FOLDER, bd.DATA), os.path.join(tmp, "data"))
        shutil.copy(os.path.join(FOLDER, bd.PROSE), tmp)
        shutil.copytree(os.path.join(FOLDER, bd.FONT_DIR), os.path.join(tmp, bd.FONT_DIR))
        bd.main(tmp)
        return tree(os.path.join(tmp, bd.OUT_DIR))


def differences(published, built):
    """What differs between two trees: files only in one, and files whose bytes differ."""
    added = sorted(set(published) - set(built))
    missing = sorted(set(built) - set(published))
    changed = sorted(k for k in set(published) & set(built) if published[k] != built[k])
    return added, missing, changed


class PublishedCopy(unittest.TestCase):
    def test_public_districts_is_the_generator_output(self):
        self.assertTrue(os.path.isdir(PUBLISHED), "public/districts/ is missing")
        built = fresh_build()
        # what the generator makes: twelve pages (the how-we-counted page since T15) and the five font files
        self.assertEqual(len(built), 17)
        self.assertIn("7/index.html", built)
        self.assertIn("how-we-counted.html", built)
        self.assertIn("fonts/OFL.txt", built)
        added, missing, changed = differences(tree(PUBLISHED), built)
        self.assertEqual(added, [], "files in public/districts/ that the generator does not make")
        self.assertEqual(missing, [], "files the generator makes that are missing from public/districts/")
        self.assertEqual(changed, [], "files in public/districts/ that differ from the generator's output")

    def test_the_comparison_catches_a_change(self):
        built = fresh_build()
        edited = dict(built)
        edited["7/index.html"] = edited["7/index.html"].replace(b"District 7", b"District 8", 1)
        edited["extra.html"] = b"<p>hand-made</p>"
        del edited["fonts/OFL.txt"]
        self.assertEqual(differences(edited, built), (["extra.html"], ["fonts/OFL.txt"], ["7/index.html"]))
        # a line-ending change alone is a difference too
        crlf = dict(built)
        crlf["index.html"] = crlf["index.html"].replace(b"\n", b"\r\n")
        self.assertEqual(differences(crlf, built), ([], [], ["index.html"]))


if __name__ == "__main__":
    unittest.main()
