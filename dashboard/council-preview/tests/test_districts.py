"""Unit tests for the district pages: the export on made-up data in a temporary folder, the
committed data/districts.json, and the pages built from it under both settings.

Run from dashboard/council-preview:

    python -I -B -m unittest discover -s tests -v
"""

import base64
import builtins
import copy
import csv
import hashlib
import html as _html
import json
import os
import re
import shutil
import sys
import tempfile
import unittest

FOLDER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, FOLDER)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import build  # noqa: E402
import build_districts as bd  # noqa: E402
import export_districts as ex  # noqa: E402
from test_council_preview import excluded_hits, text_file  # noqa: E402
import held_words  # noqa: E402

PROV = {"manifest_sha256": "a" * 64, "ward_layer_manifest_sha256": "b" * 64, "git_commit": "c" * 40, "scope": "full"}
COLUMNS = ["spec_id", "labels", "geography", "area", "status", "events", "exposure", "rate", "rate_unit", "suppressed",
           "lo95", "hi95", "lo99.8", "hi99.8", "class99.8", "class95"] + list(PROV)
SPECS = {
    "D3": "P1.C1.D3.O1.G1.Y2025.Q0", "BASE": "P1.C1.D1.O1.G1.Y2025.Q0", "P2": "P2.C1.D1.O1.G1.Y2025.Q0",
    "P3": "P3.C1.D1.O1.G1.Y2025.Q0", "P4": "P4.C1.D1.O1.G1.Y2025.Q0", "P5": "P5.C1.D1.O1.G1.Y2025.Q0",
    "C2": "P1.C2.D1.O1.G1.Y2025.Q0", "C3": "P1.C3.D2.O1.G1.Y2025.Q0", "D2": "P1.C1.D2.O1.G1.Y2025.Q0",
    "D4": "P1.C1.D4.O1.G1.Y2025.Q0", "O2": "P1.C1.D1.O2.G1.Y2025.Q0", "O3": "P1.C1.D1.O3.G1.Y2025.Q0",
    "O2-D4": "P1.C1.D4.O2.G1.Y2025.Q0", "O3-D4": "P1.C1.D4.O3.G1.Y2025.Q0", "O4a": "P1.C1.D1.O4a.G1.Y2025.Q0",
    "O4b": "P1.C1.D1.O4b.G1.Y2025.Q0", "O4c": "P1.C1.D1.O4c.G1.Y2025.Q0", "O4d": "P1.C1.D1.O4d.G1.Y2025.Q0",
    "Y2023": "P1.C1.D1.O1.G1.Y2023.Q0", "Y2024": "P1.C1.D1.O1.G1.Y2024.Q0", "Q1": "P1.C1.D1.O1.G1.Y2025.Q1",
    "Q2": "P1.C1.D1.O1.G1.Y2025.Q2", "Q3": "P1.C1.D1.O1.G1.Y2025.Q3",
    "Y2026p (descriptive)": "P1.C1.D1.O1.G1.Y2026p.Q0",
}
SPLIT_PIECES = {"3|1": 30, "3|8": 4, "21|9": 60, "21|8": 2, "4|7": 25, "4|2": 26}
PLACEMENT = {w: 1 + w % 9 for w in range(1, 23) if w not in (3, 4, 21)}
MADE_UP_SMALL = (("size", "units 50+", "district_1"),)
MADE_UP_WITHHELD = (("size", "units 50+", "district_2"), ("size", "units 7-49", "district_1"),
                    ("size", "units 7-49", "district_2"))
AREAS = ["district_%d" % d for d in range(1, 10)]


def g1_row(label, area, events, exposure, unit="per 1,000 rental units", hidden=False):
    r = {"spec_id": SPECS[label], "labels": label, "geography": "G1", "area": area, "status": "run",
         "events": "%.1f" % events, "exposure": "%.1f" % exposure, "rate": repr(1000.0 * events / exposure),
         "rate_unit": unit, "suppressed": "True" if events < 20 else "False"}
    r.update({k: "" for k in ("lo95", "hi95", "lo99.8", "hi99.8", "class99.8", "class95")})
    if area != "citywide":
        cls = "suppressed" if events < 20 else "within"
        r.update({"lo95": "9.5", "hi95": "43.25", "lo99.8": "-0.75", "hi99.8": "53.125", "class99.8": cls, "class95": cls})
    r.update(PROV)
    return r


def g2_row(spec, geo, area, events, exposure):
    r = {"spec_id": spec, "labels": "BASE", "geography": geo, "area": area, "status": "run", "events": "%.1f" % events,
         "exposure": "%.1f" % exposure, "rate": repr(1000.0 * events / exposure), "rate_unit": "per 1,000 rental units",
         "suppressed": "True" if events < 20 else "False"}
    r.update({k: "" for k in ("lo95", "hi95", "lo99.8", "hi99.8", "class99.8", "class95")})
    r.update(PROV)
    return r


def made_up_buildings(totals_units):
    """A made-up buildings file: district d has 1000 + d buildings. One small cell (size 50+,
    District 1: 2 buildings) protected by a rectangle with District 2 (MADE_UP_WITHHELD)."""
    def band_split(total, parts):
        return [total - sum(parts)] + parts
    dims = []
    areas = {}
    for i, a in enumerate(AREAS):
        areas[a] = (1000 + i + 1, totals_units[i + 1])
    areas["no_district"] = (10, 20)
    shapes = {
        "size": ("units <4", "units 4-6", "units 7-49", "units 50+"),
        "citation_history": ("citations <1", "citations 1-1", "citations 2-3", "citations 4+"),
        "owner_type": ("company", "individual", "public", "subsidized or nonprofit", "trust"),
    }
    for dim_id, bands in shapes.items():
        cols = {}
        for a, (nb, nu) in areas.items():
            k = len(bands) - 1
            if a == "no_district":
                b, u = [nb] + [0] * k, [nu] + [0] * k
            else:
                b, u = band_split(nb, [20] * k), band_split(nu, [100] * k)
                if dim_id == "size" and a == "district_1":
                    b = band_split(nb, [20, 38, 2])
                if dim_id == "size" and a == "district_2":
                    b = band_split(nb, [20, 20, 10])
            cols[a] = (b, u)
        rows = []
        for j, band in enumerate(bands):
            row = {"band": band}
            for a in AREAS + ["no_district"]:
                row[a] = {"buildings": cols[a][0][j], "rental_units": cols[a][1][j]}
            row["boston"] = {k: sum(row[a][k] for a in AREAS + ["no_district"]) for k in ("buildings", "rental_units")}
            rows.append(row)
        dims.append({"id": dim_id, "bands": rows})
    age = []
    for j, band in enumerate(ex.AGE_BANDS + (ex.AGE_UNKNOWN,)):
        row = {"band": band}
        for a in AREAS + ["no_district"]:
            nb, nu = areas[a]
            if a == "no_district":  # all of no-district's buildings have no year here
                v = (nb, nu) if band == ex.AGE_UNKNOWN else (0, 0)
            elif band == ex.AGE_UNKNOWN:
                v = (nb - 7 * 100, nu - 7 * 50)
            else:
                v = (100, 50)
            row[a] = {"buildings": v[0], "rental_units": v[1]}
        row["boston"] = {k: sum(row[a][k] for a in AREAS + ["no_district"]) for k in ("buildings", "rental_units")}
        age.append(row)
    dims.append({"id": "age", "bands": age})
    frame = {a: {"buildings": v[0], "rental_units": v[1]} for a, v in areas.items()}
    frame["boston"] = {k: sum(frame[a][k] for a in AREAS + ["no_district"]) for k in ("buildings", "rental_units")}
    return {"areas": AREAS + ["no_district", "boston"], "snapshot": {"manifest_sha256": PROV["manifest_sha256"]},
            "code_commit": "d" * 40, "frame": frame, "dimensions": dims}


def made_up_points():
    """A made-up points file with the real file's shape: the closed list plus keys that must never
    be read (a note, a reading, a placement rule, a citywide total and the over-$10,000 line)."""
    return {
        "label": "made-up label",
        "date": "2001-02-05",
        "reading": "made-up reading NEVER-READ-1",
        "district_placement_rule": "NEVER-READ-2",
        "owners_with_at_least_one_point_by_district": {"District %d" % d: 10 + d for d in range(1, 10)},
        "citywide_owners_within_two_points": "fewer than 5",
        "citywide_owners_with_any_fine_point": {"all_tickets": 991, "without_trash_and_snow": 992},
        "citywide_point_sources_note": "NEVER-READ-3",
        "citywide_point_sources": {
            "all_tickets": {"Problem Properties list": "fewer than 5", "Unpaid fines over $1,000": 991,
                            "of which unpaid fines over $10,000": 77713},
            "without_trash_and_snow": {"Problem Properties list": 3, "Unpaid fines over $1,000": 992,
                                       "of which unpaid fines over $10,000": 77714}},
        "input_sha256": {"x": "e" * 64},
    }


def write_points(pdir, doc):
    path = os.path.join(pdir, "for_page_v2.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f)
    with open(path, "rb") as f:
        return {"for_page_v2.json": hashlib.sha256(f.read()).hexdigest()}


def made_up_units():
    """The made-up run's main-count rental units: {"District d": units, "Boston": units} (as make_run)."""
    ward_counts = {w: (7 if w == 2 else 50 + w, 2 ** (w + 4)) for w in range(1, 23)}
    totals = {d: 0 for d in range(1, 10)}
    for p in SPLIT_PIECES:
        totals[int(p.split("|")[1])] += 900
    for w, d in PLACEMENT.items():
        totals[d] += ward_counts[w][1]
    out = {"District %d" % d: u for d, u in totals.items()}
    out["Boston"] = sum(totals.values())
    return out


def made_up_citations():
    """A made-up citations file with the real file's shape, plus strings and a key never read."""
    areas = {}
    for i, (name, units) in enumerate(made_up_units().items()):
        b, c = 30 + i, 100 + 7 * i
        areas[name] = {"buildings_with_a_citation": b,
                       "buildings_with_a_citation_per_1000_rental_units": ex.rate_half_up(b, units),
                       "citations": c, "citations_per_1000_rental_units": ex.rate_half_up(c, units),
                       "rental_units": units, "by_type": {"NEVER-READ-TYPE": 5}}
    return {"what": "NEVER-READ-WHAT", "rounding": "NEVER-READ-ROUNDING", "areas": areas}


def write_citations(cdir, doc):
    path = os.path.join(cdir, "for_page_rates.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f)
    with open(path, "rb") as f:
        return {"for_page_rates.json": hashlib.sha256(f.read()).hexdigest()}


def make_run(run, bdir):
    """Made-up run and buildings folders. Returns (run pins, buildings pins)."""
    ward_counts = {w: (7 if w == 2 else 50 + w, 2 ** (w + 4)) for w in range(1, 23)}
    totals = {d: [0, 0] for d in range(1, 10)}
    for p, ev in SPLIT_PIECES.items():
        totals[int(p.split("|")[1])][0] += ev
        totals[int(p.split("|")[1])][1] += 900
    for w, d in PLACEMENT.items():
        totals[d][0] += ward_counts[w][0]
        totals[d][1] += ward_counts[w][1]
    bdoc = made_up_buildings({d: totals[d][1] for d in totals})
    rows = [{"spec_id": SPECS["D3"], "labels": "D3", "geography": "G1", "area": "", "status": "not run: source unavailable",
             **{k: "" for k in COLUMNS if k not in ("spec_id", "labels", "geography", "area", "status") and k not in PROV},
             **PROV}]
    boston_c = sum(v[0] for v in totals.values())
    boston_u = sum(v[1] for v in totals.values())
    for label in ex.ONE_CHANGE_LABELS[1:]:
        unit = {"C3": "percent of buildings", "D2": "per 100 rental buildings"}.get(label, "per 1,000 rental units")
        for d in range(1, 10):
            c, u = totals[d]
            if label == "O4d" and d == 7:
                c = 5
            elif label not in ("BASE", "D4"):
                c = c + (d - 5) * 3  # District 1 lower, District 9 higher than the rest
            if unit != "per 1,000 rental units":
                u = 1000 + d
            rows.append(g1_row(label, str(d), c, u, unit))
        bu = sum(1000 + d for d in range(1, 10)) + 10 if unit != "per 1,000 rental units" else boston_u
        rows.append(g1_row(label, "citywide", boston_c, bu, unit))
    for spec in (ex.MAIN_G2, ex.WIDER_G2):
        rows.append(g2_row(spec, "G2", "citywide", boston_c, boston_u))
        for w in range(1, 23):
            rows.append(g2_row(spec, "G2", str(w), *ward_counts[w]))
        for p, ev in SPLIT_PIECES.items():
            rows.append(g2_row(spec, "G2 ward-by-district piece", p, ev, 900))
    with open(os.path.join(run, "results.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS)
        w.writeheader()
        w.writerows(rows)
    slots = {k: v for k, v in SPECS.items() if k != "Y2026p (descriptive)"}
    areas = {str(d): {"area": str(d), "baseline_class998": "within"} for d in range(1, 10)}
    docs = {
        "verdicts.json": dict(PROV, by_geography={"G1": {"baseline_spec_id": ex.MAIN_G1, "slot_spec_ids": slots, "areas": areas}}),
        "descriptive.json": dict(PROV, split_wards_rental_unit_share_by_district={
            "split_wards": ["21", "3", "4"], "pieces": sorted(SPLIT_PIECES)}),
        "run_info.json": dict(PROV, open_decisions=[], preflight={"baseline_against_published": "MATCH"}),
    }
    for name, doc in docs.items():
        with open(os.path.join(run, name), "w", encoding="utf-8") as f:
            json.dump(doc, f)
    with open(os.path.join(bdir, "district_buildings_by_band.json"), "w", encoding="utf-8") as f:
        json.dump(bdoc, f)
    pins = {}
    for name in ("results.csv", "verdicts.json", "descriptive.json", "run_info.json"):
        with open(os.path.join(run, name), "rb") as f:
            pins[name] = hashlib.sha256(f.read()).hexdigest()
    with open(os.path.join(bdir, "district_buildings_by_band.json"), "rb") as f:
        bpins = {"district_buildings_by_band.json": hashlib.sha256(f.read()).hexdigest()}
    return pins, bpins


class MadeUp(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.run = os.path.join(self.tmp.name, "run")
        self.bdir = os.path.join(self.tmp.name, "bld")
        self.pdir = os.path.join(self.tmp.name, "pts")
        self.cdir = os.path.join(self.tmp.name, "cit")
        os.makedirs(self.run)
        os.makedirs(self.bdir)
        os.makedirs(self.pdir)
        os.makedirs(self.cdir)
        self.pins, self.bpins = make_run(self.run, self.bdir)
        self.ppins = write_points(self.pdir, made_up_points())
        self.cpins = write_citations(self.cdir, made_up_citations())

    def tearDown(self):
        self.tmp.cleanup()

    def export(self, **kw):
        kw.setdefault("withheld", MADE_UP_WITHHELD)
        kw.setdefault("expected_small", MADE_UP_SMALL)
        kw.setdefault("points_dir", self.pdir)
        kw.setdefault("pins_points", self.ppins)
        kw.setdefault("citations_dir", self.cdir)
        kw.setdefault("pins_citations", self.cpins)
        return ex.build_districts(self.run, self.bdir, self.pins, self.bpins, "2001-02-03", "2001-02-04", **kw)

    def test_points_closed_list(self):
        data = self.export()
        check_closed_list(self, data)
        pts = data["ordinance_points"]
        self.assertEqual(pts["owners_with_at_least_one_point"], {"district_%d" % d: 10 + d for d in range(1, 10)})
        self.assertEqual(pts["point_sources"], {
            "all_tickets": {"problem_properties_list": {"shown": "fewer than 5"}, "unpaid_fines_over_1000": 991},
            "without_trash_and_snow": {"problem_properties_list": {"shown": "fewer than 5"}, "unpaid_fines_over_1000": 992}})
        text = ex.dump(data)
        for never in ("NEVER-READ", "77713", "77714", "10,000", "10000", "of which", "made-up label", "2001-02-05",
                      "input_sha256", "eeeeeeee", "reading", "placement", "any_fine"):
            self.assertNotIn(never, text)

    def test_points_refuses_a_changed_file_and_a_bad_count(self):
        with open(os.path.join(self.pdir, "for_page_v2.json"), "a") as f:
            f.write(" ")
        with self.assertRaisesRegex(ex.Refused, "SHA-256"):
            self.export()
        doc = made_up_points()
        del doc["owners_with_at_least_one_point_by_district"]["District 9"]
        with self.assertRaisesRegex(ex.Refused, "nine districts"):
            self.export(pins_points=write_points(self.pdir, doc))
        doc = made_up_points()
        doc["citywide_owners_within_two_points"] = 3
        with self.assertRaisesRegex(ex.Refused, "small-count mark"):
            self.export(pins_points=write_points(self.pdir, doc))
        doc = made_up_points()
        doc["owners_with_at_least_one_point_by_district"]["District 2"] = 3
        self.assertEqual(self.export(pins_points=write_points(self.pdir, doc))["ordinance_points"]
                         ["owners_with_at_least_one_point"]["district_2"], {"shown": "fewer than 5"})

    def test_made_up_export(self):
        data = self.export()
        check_closed_list(self, data)
        rows = data["one_change"]["rows"]
        self.assertEqual(data["one_change"]["not_run"], ["D3"])
        self.assertEqual([r["label"] for r in rows], list(ex.ONE_CHANGE_LABELS[1:]))
        o4d = next(r for r in rows if r["label"] == "O4d")["districts"][6]
        self.assertEqual(set(o4d), {"district", "complaints", "rental_units", "hidden"})
        for h in data["headline"]:
            run = h["definitions"]["run_rows"]
            self.assertEqual(h["sentence"], ex.sentence_for(run["above"], run["below"], run["counted"]))
            self.assertEqual(run["counted"], 21 if h["district"] == 7 else 22)  # O4d hidden in District 7
        cells = data["buildings"]["dimensions"][0]["bands"]
        self.assertEqual(cells[3]["areas"]["district_1"], {"shown": "fewer than 5"})
        self.assertEqual(cells[3]["areas"]["district_2"], {"shown": "not shown"})

    def test_refuses_withheld_cells_that_can_be_worked_out(self):
        for i in range(len(MADE_UP_WITHHELD)):
            short = MADE_UP_WITHHELD[:i] + MADE_UP_WITHHELD[i + 1:]
            with self.assertRaisesRegex(ex.Refused, "worked out"):
                self.export(withheld=short)

    def test_refuses_when_the_small_cells_change(self):
        with self.assertRaisesRegex(ex.Refused, "work out the withheld cells again"):
            self.export(expected_small=())

    def test_age_copied_and_small_age_group_refused(self):
        data = self.export()
        ag = data["buildings"]["age"]
        self.assertEqual([b["areas"]["district_3"]["buildings"] for b in ag["bands"]], [100] * 7)
        self.assertEqual(ag["boston_no_year_buildings"], 10 + sum(1000 + d - 700 for d in range(1, 10)))
        path = os.path.join(self.bdir, "district_buildings_by_band.json")
        with open(path, encoding="utf-8") as f:
            doc = json.load(f)
        age = next(x for x in doc["dimensions"] if x["id"] == "age")["bands"]
        age[0]["district_3"]["buildings"] -= 97  # 3 buildings before 1900 ...
        age[7]["district_3"]["buildings"] += 97  # ... the rest with no year, so the totals still add up
        age[0]["boston"]["buildings"] -= 97
        age[7]["boston"]["buildings"] += 97
        with open(path, "w", encoding="utf-8") as f:
            json.dump(doc, f)
        with open(path, "rb") as f:
            self.bpins["district_buildings_by_band.json"] = hashlib.sha256(f.read()).hexdigest()
        with self.assertRaisesRegex(ex.Refused, "age group has 1 to 4 buildings"):
            self.export()

    def test_refuses_a_changed_file(self):
        with open(os.path.join(self.run, "run_info.json"), "a") as f:
            f.write(" ")
        with self.assertRaisesRegex(ex.Refused, "SHA-256"):
            self.export()

    def test_refuses_names_off_the_allow_list(self):
        with self.assertRaisesRegex(ex.Refused, "allow-list"):
            ex.read_pinned(self.run, "funnels.json", self.pins)
        with self.assertRaisesRegex(ex.Refused, "allow-list"):
            ex.read_pinned(self.run, "other.csv", dict(self.pins, **{"other.csv": "0" * 64}))

    def test_reads_only_pinned_files(self):
        opened = []
        real_open = builtins.open

        def spy(path, *a, **k):
            opened.append(os.path.abspath(str(path)))
            return real_open(path, *a, **k)
        builtins.open = spy
        try:
            self.export()
        finally:
            builtins.open = real_open
        names = {os.path.basename(p) for p in opened}
        self.assertEqual(names, set(ex.PINNED_RUN) | set(ex.PINNED_BUILDINGS) | set(ex.PINNED_POINTS)
                         | set(ex.PINNED_CITATIONS))

    def test_refuses_a_suppression_flag_that_disagrees(self):
        path = os.path.join(self.run, "results.csv")
        with open(path, encoding="utf-8") as f:
            text = f.read()
        text = text.replace(",5.0,", ",5.0,", 1)
        rows = list(csv.DictReader(text.splitlines()))
        for r in rows:
            if r["labels"] == "O4d" and r["area"] == "7":
                r["suppressed"] = "False"
        with open(path, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=COLUMNS)
            w.writeheader()
            w.writerows(rows)
        with open(path, "rb") as f:
            self.pins["results.csv"] = hashlib.sha256(f.read()).hexdigest()
        with self.assertRaisesRegex(ex.Refused, "suppression flag"):
            self.export()

    def test_refuses_output_inside_an_input_folder(self):
        with self.assertRaisesRegex(ex.Refused, "inside an input folder"):
            ex.write_out({}, os.path.join(self.bdir, "x.json"), self.run, self.bdir)

    def test_command_line_uses_the_pinned_hashes(self):
        out = os.path.join(self.tmp.name, "out.json")
        rc = ex.main(["--run-dir", self.run, "--buildings-dir", self.bdir, "--points-dir", self.pdir,
                      "--citations-dir", self.cdir, "--out", out,
                      "--snapshot-date", "2001-02-03", "--run-date", "2001-02-04"])
        self.assertEqual(rc, 2)  # made-up files do not match the real pins
        self.assertFalse(os.path.exists(out))

    def test_made_up_pages_build(self):
        data = self.export()
        data["provenance"]["snapshot_date"] = "2026-11-17"
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        # her sentence under the comparison names 143 (T13ae): the build refuses made-up figures that
        # do not leave 143 unplaced, so Boston's made-up row is set to leave exactly that
        cmp_ = data["age_before_1920"]
        with self.assertRaisesRegex(ValueError, "not 143"):
            bd.render_all(data, blocks, True)
        cmp_["boston"]["recorded_year"] = sum(cmp_["district_%d" % d]["recorded_year"] for d in bd.DISTRICTS) + 143
        for wider in (True, False):
            pages = bd.render_all(data, blocks, wider)
            self.assertEqual(len(pages), 12)  # with the how-we-counted page (T15)


# ---------------------------------------------------------------- the committed data

TOP = ["provenance", "counts", "one_change", "headline", "buildings", "ordinance_points", "age_before_1920",
       "citations_2025"]
POINTS_KEYS = ["input_file_sha256", "owners_with_at_least_one_point",
               "citywide_owners_within_two_points", "point_sources"]
DISTRICT_KEYS = {"district", "complaints", "rental_units", "rate", "lower_95", "upper_95", "class_95",
                 "lower_99_8", "upper_99_8", "class_99_8"}
HIDDEN_KEYS = {"district", "complaints", "rental_units", "hidden"}


def check_closed_list(tc, data):
    tc.assertEqual(list(data), TOP)
    tc.assertEqual(set(data["provenance"]), {"engine_commit", "snapshot_date", "run_date", "snapshot_manifest_sha256",
                                             "ward_layer_manifest_sha256", "buildings_code_commit", "input_files_sha256"})
    tc.assertEqual([c["count"] for c in data["counts"]], ["main", "wider"])
    pts = data["ordinance_points"]
    tc.assertEqual(list(pts), POINTS_KEYS)
    tc.assertRegex(pts["input_file_sha256"], "^[0-9a-f]{64}$")
    tc.assertEqual(list(pts["owners_with_at_least_one_point"]), AREAS)
    tc.assertEqual(pts["citywide_owners_within_two_points"], {"shown": "fewer than 5"})
    tc.assertEqual(list(pts["point_sources"]), ["all_tickets", "without_trash_and_snow"])
    for pos in pts["point_sources"].values():
        tc.assertEqual(list(pos), ["problem_properties_list", "unpaid_fines_over_1000"])
    for v in list(pts["owners_with_at_least_one_point"].values()) + [
            x for pos in pts["point_sources"].values() for x in pos.values()]:
        if isinstance(v, dict):
            tc.assertEqual(v, {"shown": "fewer than 5"})
        else:
            tc.assertTrue(isinstance(v, int) and not isinstance(v, bool) and not 1 <= v <= 4, v)
    for c in data["counts"]:
        for d in c["districts"]:
            tc.assertEqual(set(d), DISTRICT_KEYS)
        for w in c["wards"]:
            for e in [w] + w["pieces"]:
                tc.assertEqual("rate" in e, e["complaints"] >= 20)
    for r in data["one_change"]["rows"]:
        tc.assertEqual(set(r), {"label", "name", "spec", "choices_changed", "part_year", "divided_by", "boston_rate", "districts"})
        for d in r["districts"]:
            if d["complaints"] < 20:
                tc.assertEqual(set(d), HIDDEN_KEYS)
            else:
                tc.assertEqual(set(d), DISTRICT_KEYS)
    for dim in data["buildings"]["dimensions"]:
        for band in dim["bands"]:
            for cell in band["areas"].values():
                if "shown" in cell:
                    tc.assertEqual(set(cell), {"shown"})
                else:
                    tc.assertEqual(set(cell), {"buildings", "rental_units"})
                    tc.assertFalse(1 <= cell["buildings"] <= 4)


def main_css(page):
    """The page's main stylesheet (the <style> block that holds :root), not the font rules (T13z)."""
    blocks = re.findall(r"<style>(.*?)</style>", page, re.S)
    main = [b for b in blocks if ":root{" in b]
    if len(main) != 1:
        raise AssertionError("not exactly one main stylesheet")
    return main[0]


FONT_CSP = "font-src &#x27;self&#x27;; "
# Inter on screen only; printouts keep the computer's own font (her words of 2026-11-29, T13z): the
# print rule that redefines the font list without Inter, first in the main stylesheet's print block
PRINT_SANS = '@media print{\n:root{--sans:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}\n'
# the title face the same way (her words of 2026-11-29, T13aa: "on screen only like Inter"): the print
# rule that redefines the title's font list without Instrument Serif, straight after the one above
PRINT_DISPLAY = ':root{--display:Georgia,"Times New Roman",serif}\n'


def print_blocks(css):
    """The text inside every @media print{...} block of a stylesheet (braces matched)."""
    out = []
    for m in re.finditer(r"@media print\{", css):
        depth, i = 1, m.end()
        while depth:
            depth += {"{": 1, "}": -1}.get(css[i], 0)
            i += 1
        out.append(css[m.end():i - 1])
    return out


def strip_fonts(page, rel):
    """A built page without its font rules, the CSP's font-src and the two print font rules (T13z,
    T13aa), each required exactly once, so the hashes of pages built before T13z still hold."""
    rules = "<style>%s</style>\n" % bd.font_css("../" if rel[0].isdigit() else "")
    prnt = PRINT_SANS + PRINT_DISPLAY
    if page.count(rules) != 1 or page.count(FONT_CSP) != 1 or page.count(prnt) != 1:
        raise AssertionError("the font rules, font-src or print font rules are not on the page exactly once: " + rel)
    return page.replace(rules, "").replace(FONT_CSP, "").replace(prnt, "@media print{\n")


def committed():
    with open(os.path.join(FOLDER, bd.DATA), encoding="utf-8") as f:
        return json.load(f)


# T13t: the owner's words of 2026-11-28, exact.
# T13u: the ISD source line on the district pages, her words of 2026-11-28 ("Yes, drop it"); the older
# preview keeps her line of 2026-11-20 (prose-sources.md block source-9).
# her two source lines of 2026-11-29 (T13ac): on screen in the list, printed on page 3 as one run-in line
SOURCE_10 = "Public Works Violations (Analyze Boston)"
SOURCE_11 = ("Problem Properties list: the city task force's public list, and the problem-property flag in the "
             "Short-Term Rental Eligibility data (Analyze Boston)")
PART_SOURCES_LIS = '<li class="no-print">%s</li><li class="no-print">%s</li>' % (SOURCE_10, SOURCE_11)
PART_SOURCES_LINE = ('<div class="print-only pts-sources"><h3 id="pts-sources">Sources for this part</h3>'
                     '<ol aria-labelledby="pts-sources"><li>%s</li><li>%s</li></ol></div>\n' % (SOURCE_10, SOURCE_11))
PART_SOURCES_CSS = ('.points-sec .pts-sources{display:block;margin:0 0 3px}'
                    '.pts-sources h3,.pts-sources ol,.pts-sources li{display:inline;font-size:9pt;margin:0;padding:0}'
                    '.pts-sources h3::after{content:": "}.pts-sources ol li+li::before{content:"; "}')


# her closing paragraph at the end of page 3 (T13ad), print only, between the sources line and her note
CLOSE_LEAD = "About the complaints tables on page 1:"
WITHIN_LINE = ("\"Within\" means within Boston's limits: the range a district's rate can reach from chance and the "
               "normal spread between districts.")
CLOSING = '<p class="print-only pts-close"><strong>%s</strong> %s</p>\n' % (CLOSE_LEAD, WITHIN_LINE)
CLOSING_CSS = ".points-sec .pts-close{display:block;margin:15px 0 3px}"


def strip_part_sources(page):
    """A district page without her two screen-only list lines and her page-3 sources line (T13ac), each
    required exactly once, so the hashes of pages built before T13ac still hold."""
    if page.count(PART_SOURCES_LIS) != 1 or page.count(PART_SOURCES_LINE) != 1:
        raise AssertionError("her two source lines or her page-3 line are not on the page exactly once")
    return page.replace(PART_SOURCES_LIS, "").replace(PART_SOURCES_LINE, "")


SOURCE_9 = "Rental unit figures, and the list of emergencies, stated by ISD at the City Council hearing on November 16, 2026"
SOURCE_9_OLD = ("Rental unit and inspection figures, and the list of emergencies, stated by ISD at the City Council "
                "hearing on November 16, 2026")
FLOOR_NOTE = "A lower limit below zero is shown as 0, since a rate can't go below zero. No district's result changes."
LOWER_KEYS = ("lower_95", "lower_99_8")


def lower_limits(o, out=None):
    """Every lower limit in the data file, as (path, value)."""
    out = [] if out is None else out
    if isinstance(o, dict):
        for k, v in o.items():
            if k in LOWER_KEYS:
                out.append(v)
            else:
                lower_limits(v, out)
    elif isinstance(o, list):
        for x in o:
            lower_limits(x, out)
    return out


def mask_floored(o):
    """The data with each lower limit of 0 (a floored one, T13t) replaced by a marker."""
    if isinstance(o, dict):
        return {k: "floored" if k in LOWER_KEYS and v == 0 else mask_floored(v) for k, v in o.items()}
    if isinstance(o, list):
        return [mask_floored(x) for x in o]
    return o


# A limits cell's lower value as built: a bare 0, or a number with two decimals.
LIMITS_CELL = re.compile(r">(-?\d[\d,]*(?:\.\d+)?) to (-?\d[\d,]*\.\d\d)<")


def mask_floor_page(page):
    """A built page with her floor note taken out and every lower limit shown as 0 masked, as the
    pages built before T13t were masked at each lower limit below zero to pin the hashes below."""
    page = page.replace('<p class="no-print">%s</p>\n' % FLOOR_NOTE, "", 1)
    return re.sub(r">(?:-\d+\.\d\d|0) to ", ">FLOORED to ", page)


class Committed(unittest.TestCase):
    def test_closed_list(self):
        check_closed_list(self, committed())

    def test_existing_values_unchanged(self):
        """Without the one new key, the data file is byte for byte the file before it (962872d6...).
        T13t: every lower limit the export now writes as 0 is masked, and the masked file is compared
        with the c5a577b file (6895825a...) masked the same way at each of its lower limits below zero.
        So the zeros sit exactly where those limits were, and nothing else in the file changed. The
        pins below are those masked c5a577b hashes; unmasked they were 6895825a..., 84cb06b4...,
        dffbaa09... and 962872d6...
        T16 round 3 (the owner's words of 2026-12-06): the one change since is the removal of the
        ordinance section's three yes or no intro figures. The first three pins were e7928a4c...,
        ddd73e8a... and fb0ee83d...; the new ones are the c041ef9 file with only that key taken out.
        The last pin, without the ordinance section, is unchanged."""
        d = mask_floored(committed())
        self.assertEqual(hashlib.sha256(ex.dump(d).encode("utf-8")).hexdigest(),
                         "ad58bb1ea9071d280927a08b785d4667230620c7f07a105682e7b9a621a9bb6a")
        d.pop("citations_2025")
        self.assertEqual(hashlib.sha256(ex.dump(d).encode("utf-8")).hexdigest(),
                         "d328fb372f4922d34d540d9fed60e8a790ce1e28a51c9d6c521dba66ab3363b4")
        d.pop("age_before_1920")
        self.assertEqual(hashlib.sha256(ex.dump(d).encode("utf-8")).hexdigest(),
                         "c649d29821715b730f9d7211410cf46d6f20cca42869a413c36c4a6899a7e536")
        pts = d.pop("ordinance_points")
        self.assertEqual(hashlib.sha256(ex.dump(d).encode("utf-8")).hexdigest(),
                         "efb9962569d33424b1521986a6808b0ce644193e454289287a528f57372ddc77")
        self.assertEqual(pts["input_file_sha256"], ex.PINNED_POINTS["for_page_v2.json"])

    def test_no_lower_limit_below_zero_in_the_data_file(self):
        """T13t: the export writes a lower limit below zero as 0 (the owner's words of 2026-11-28)."""
        lows = lower_limits(committed())
        self.assertEqual(len(lows), 436)
        self.assertEqual([v for v in lows if v < 0], [])
        zeros = [v for v in lows if v == 0]
        self.assertEqual(len(zeros), 228)
        self.assertTrue(all(type(v) is int for v in zeros))  # written as 0, not a rounded run value
        with open(os.path.join(FOLDER, bd.DATA), encoding="utf-8") as f:
            text = f.read()
        self.assertIsNone(re.search(r'"lower_(?:95|99_8)": -', text))
        self.assertIsNone(re.search(r'"lower_(?:95|99_8)": 0\.0[,\n]', text))

    def test_export_floors_lower_limits_only(self):
        row = {"lo95": "-987.6543210987", "hi95": "4.1", "class95": "within",
               "lo99.8": "1.25", "hi99.8": "6.5", "class99.8": "above"}
        self.assertEqual(ex._limits(row, "x"), {"lower_95": 0, "upper_95": 4.1, "class_95": "within",
                                                "lower_99_8": 1.25, "upper_99_8": 6.5, "class_99_8": "above"})
        self.assertEqual(ex.floor_lower(-20.8), 0)
        self.assertEqual(ex.floor_lower(0.0), 0.0)
        self.assertEqual(ex.floor_lower(0.17), 0.17)
        # the class is the run's, never worked out again: an odd one passes through unchanged
        row["class95"] = "below"
        self.assertEqual(ex._limits(row, "x")["class_95"], "below")

    def test_verified_facts(self):
        d = committed()
        main, wide = d["counts"]
        self.assertEqual((main["boston"]["complaints"], main["boston"]["rental_units"], round(main["boston"]["rate"], 2)),
                         (3290, 125776, 26.16))
        self.assertEqual([round(x["rate"], 2) for x in main["districts"]],
                         [16.42, 16.04, 30.16, 41.57, 29.61, 25.31, 32.74, 18.90, 30.74])
        self.assertEqual((wide["boston"]["complaints"], wide["boston"]["rental_units"], round(wide["boston"]["rate"], 2)),
                         (5261, 183233, 28.71))
        for c in (main, wide):
            for x in c["districts"]:
                self.assertEqual((x["class_95"], x["class_99_8"]), ("within", "within"))
        self.assertEqual(sum("rate" not in w for w in wide["wards"]), 0)
        pieces = lambda c: [p for w in c["wards"] for p in w["pieces"]]  # noqa: E731
        self.assertEqual(len(pieces(main)), 37)
        self.assertEqual(sum("rate" not in p for p in pieces(wide)), 4)
        self.assertEqual(sum("rate" not in p for p in pieces(main)), 11)
        rows = d["one_change"]["rows"]
        self.assertEqual(len(rows), 23)
        self.assertEqual(d["one_change"]["not_run"], ["D3"])
        hidden = {(r["label"], x["district"]) for r in rows for x in r["districts"] if x.get("hidden")}
        self.assertEqual(hidden, {("O4d", n) for n in range(2, 8)} | {("P2", 2)})
        totals = d["buildings"]["totals"]
        want = {1: (5852, 17291), 2: (4841, 14902), 3: (6338, 13891), 4: (6655, 13304), 5: (6237, 10943),
                6: (5135, 10984), 7: (3837, 10262), 8: (2485, 15453), 9: (4741, 18382)}
        for n, (b, u) in want.items():
            self.assertEqual((totals["district_%d" % n]["buildings"], totals["district_%d" % n]["rental_units"]), (b, u))
        self.assertEqual((totals["boston"]["buildings"], totals["boston"]["rental_units"]), (46281, 125776))

    def test_headline_sentences_and_four_definitions(self):
        want = {1: ("lower_almost", 21, 22, "below"), 2: ("lower_all", 20, 20, "below"),
                3: ("mixed", 15, 21, "above"), 4: ("higher_all", 21, 21, "above"),
                5: ("higher_almost", 17, 21, "above"), 6: ("mixed", 15, 21, "below"),
                7: ("higher_almost", 20, 21, "above"), 8: ("lower_almost", 19, 22, "below"),
                9: ("higher_almost", 20, 22, "above")}
        d = committed()
        for h in d["headline"]:
            s, k, n, side = want[h["district"]]
            run = h["definitions"]["run_rows"]
            self.assertEqual((h["sentence"], run[side], run["counted"]), (s, k, n))
            self.assertEqual({v["sentence"] for v in h["definitions"].values()}, {s})
            self.assertEqual(bd.headline_sentence(d, h["district"]), s)

    def test_build_refuses_when_definitions_disagree(self):
        d = committed()
        d["headline"][0]["definitions"]["one_choice_only"]["sentence"] = "mixed"
        with self.assertRaisesRegex(ValueError, "four definitions"):
            bd.headline_sentence(d, 1)
        d = committed()
        d["one_change"]["rows"][3]["districts"][0]["rate"] = 999.0
        with self.assertRaisesRegex(ValueError, "disagree with the one-change rows"):
            bd.headline_sentence(d, 1)

    def test_build_refuses_a_hidden_value(self):
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        d = committed()
        row = next(r for r in d["one_change"]["rows"] if r["label"] == "O4d")
        row["districts"][6]["rate"] = 1.0
        with self.assertRaisesRegex(ValueError, "more than its complaints"):
            bd.render_district(d, blocks, 7)
        d = committed()
        d["buildings"]["dimensions"][0]["bands"][3]["areas"]["district_4"] = {"buildings": 3, "rental_units": 9}
        with self.assertRaisesRegex(ValueError, "1 to 4 buildings"):
            bd.render_district(d, blocks, 4)

    def test_the_withheld_cells(self):
        d = committed()
        got = sorted((dim["id"], b["band"], a, c["shown"]) for dim in d["buildings"]["dimensions"]
                     for b in dim["bands"] for a, c in b["areas"].items() if "shown" in c)
        want = sorted([x + ("fewer than 5",) for x in ex.EXPECTED_SMALL] + [x + ("not shown",) for x in ex.WITHHELD])
        self.assertEqual(got, want)
        self.assertNotIn("district_buildings_by_band", json.dumps(d["buildings"]))


# ---------------------------------------------------------------- the pages

# T17 (her brief of 2026-12-06, the navigation round): one navigation bar on every page, a link back to a district
# on How we counted, and on the picker page a section on every view and the one-pagers; T16's link lines that
# the bar made redundant went. The tests below pin the pages as T16 left them, so to_t16() takes T17's
# additions off and puts T16's lines back, each piece found exactly once; class Navigation checks the pages as
# built.
T16_HWC_NAV = '<p class="no-print"><a href="how-we-counted.html">How we counted</a></p>\n'
T16_VIEW_FILES = (("trash-and-snow.html", "Trash and snow tickets"),
                  ("what-the-list-would-count.html", "What the list would count"),
                  ("ward-map.html", "Ward map"),
                  ("complaint-types.html", "Complaint types by district"),
                  ("heat-by-month.html", "Heat complaints by month"))
T16_VIEWS_NAV = '<ul class="no-print">%s</ul>\n' % "".join(
    '<li><a href="%s">%s</a></li>' % (f, t) for f, t in T16_VIEW_FILES)


def t16_view_links(n):
    return ('<p class="no-print"><a href="one-pager.pdf">Download one-pager</a> &middot; '
            '<a href="../complaint-types.html#district-%d">Complaint types in District %d</a> &middot; '
            '<a href="../heat-by-month.html#district-%d">Heat complaints by month in District %d</a></p>\n'
            % (n, n, n, n))


# T17 fix F2 (the verifier's N10, 2026-12-06): the adapter takes off only these pinned bytes. They are written out
# here, not read from build_districts, so any byte a builder adds inside the bar, its styles, the back links, the
# one-pager line or the picker page's section stays on the page: the piece is then not found, and every T16
# comparison below fails. test_nav.Pins checks that the builders still make exactly these bytes.
T17_NAV_ITEMS = (("index.html", "Council districts", False),
                 ("trash-and-snow.html", "Trash and snow", True),
                 ("what-the-list-would-count.html", "What the list would count", True),
                 ("ward-map.html", "Ward map", True),
                 ("complaint-types.html", "Complaint types", True),
                 ("heat-by-month.html", "Heat by month", True),
                 ("how-we-counted.html", "How we counted", True))
T17_NAV_CSS = ('nav.sitenav{border-bottom:1px solid var(--line);background:var(--paper)}'
               'nav.sitenav ul{list-style:none;margin:0;padding:0}'
               'nav.sitenav .nav-wide{display:flex;flex-wrap:wrap;margin:0 -5px;padding:6px 0}'
               'nav.sitenav a{display:inline-block;padding:6px 5px;border-radius:var(--radius-input);color:var(--ink-2);text-decoration:none;font-size:14px;font-weight:500;line-height:1.3}'
               'nav.sitenav a:hover{background:var(--surface);color:var(--teal-deep);text-decoration:underline}'
               'nav.sitenav a[aria-current="page"]{background:var(--teal);color:#fff;font-weight:600}'
               'nav.sitenav a[aria-current="page"]:hover{background:var(--teal-deep);color:#fff}'
               'nav.sitenav .nav-narrow{display:none}'
               'nav.sitenav summary{cursor:pointer;padding:10px 0;font-weight:600;color:var(--ink)}'
               '@media (max-width:760px){'
               'nav.sitenav .nav-wide{display:none}'
               'nav.sitenav .nav-narrow{display:block}'
               'nav.sitenav .nav-wide{margin:0}'
               'nav.sitenav .nav-narrow ul{padding:0 0 8px}'
               'nav.sitenav .nav-narrow a{display:block;padding:10px 12px;font-size:16px}}'
               '@media print{'
               'nav.sitenav{display:none!important}}')
T17_FRONT_CSS = ('ul.front-list{list-style:none;margin:0 0 12px;padding:0;max-width:70ch}'
                 'ul.front-list li{padding:8px 0;border-bottom:1px solid var(--line)}'
                 'ul.front-list a{display:block;font-weight:600}')
T17_BACK_CSS = (".back-d{display:none;margin:12px 0}"
                + "".join('body:not([data-d]):has(#district-%d:target) .bk-%d,body[data-d="district-%d"] .bk-%d'
                          "{display:block}" % (n, n, n, n) for n in range(1, 10)))
# The ward map's outline (her item 3): district N's existing line drawn 7px and its existing label in teal, on screen
# only, when the address ends #district-N. The classes dist-N and dl-N sit on lines and labels the map already had.
T17_MAP_OUTLINE_CSS = "@media screen{%s}" % "".join(
    "body:has(#district-%d:target) .wmap .dist-%d{stroke-width:7}"
    "body:has(#district-%d:target) .wmap .dl-%d{fill:var(--teal)}" % (n, n, n, n) for n in range(1, 10))
T17_WM_OUTLINE = "District {n} is outlined on the map. "
# Her three picker sentences of 2026-12-06, word for word (the ordinance's number written in pieces, held_words.py).
T17_HER_FRONT = {
    "front-trash": "Shows unpaid trash and snow tickets in each district and ward, and how much of the fine-point "
                   "count under #" + "19" + "58 they make up.",
    "front-list": "Choose which trash and snow tickets count, and whether fines add up per owner or per building, and "
                  "see how many owners across Boston would get fine points.",
    "front-heat": "Shows heat complaints month by month in each district and in Boston, so you can see when no-heat "
                  "problems peak.",
}
T17_ONE_PAGER_LINK = '<p class="no-print"><a href="one-pager.pdf">Download one-pager</a></p>\n'
T17_FRONT = (("trash-and-snow.html", "Trash and snow", "front-trash"),
             ("what-the-list-would-count.html", "What the list would count", "front-list"),
             ("ward-map.html", "Ward map", "front-ward-map"),
             ("complaint-types.html", "Complaint types", "front-types"),
             ("heat-by-month.html", "Heat by month", "front-heat"),
             ("how-we-counted.html", "How we counted", "front-hwc"))


def t17_nav(current=None, prefix="", district=None):
    """The bar, byte for byte."""
    lis = "".join('<li><a href="%s%s%s"%s>%s</a></li>' % (
        prefix, f, "#district-%d" % district if district and carry else "",
        ' aria-current="page"' if f == current else "", text) for f, text, carry in T17_NAV_ITEMS)
    return ('<nav class="sitenav no-print" aria-label="Council district pages"><div class="wrap">'
            '<ul class="nav-wide">%s</ul><details class="nav-narrow"><summary>Menu</summary><ul>%s</ul></details>'
            '</div></nav>\n' % (lis, lis))


def t17_back_link(n, note="", target=False):
    """One link back to district n, byte for byte. target: with its empty target; note: the ward map's line."""
    return '<p class="back-d bk-%d no-print">%s%s<a href="%d/index.html">Back to District %d</a></p>\n' % (
        n, '<span id="district-%d" hidden></span>' % n if target else "", note.format(n=n), n, n)


def t17_back_links(note=""):
    """The nine links back at the top of a page (How we counted, the list page, the ward map), each with its target."""
    return "".join(t17_back_link(n, note, True) for n in range(1, 10))


def t17_front():
    """The picker page's section, byte for byte; only the sentences come from the prose file (hers to edit)."""
    blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
    say = lambda k: _html.escape(blocks[k]["text"], quote=False)  # noqa: E731
    return ('<section class="front no-print" aria-labelledby="front-views"><h2 id="front-views">More views</h2>\n'
            '<ul class="front-list">%s</ul>\n'
            '<h2 id="front-one-pagers">One-page summaries</h2>\n<p>%s</p>\n'
            '<ul class="pick">%s</ul>\n</section>\n' % (
                "".join('<li><a href="%s">%s</a>%s</li>' % (f, t, say(k)) for f, t, k in T17_FRONT),
                say("front-one-pagers"),
                "".join('<li><a href="%d/one-pager.pdf">District %d</a></li>' % (n, n) for n in range(1, 10))))


def nav_for(rel):
    """The bar as the page carries it."""
    if rel[0].isdigit():
        return t17_nav(None, "../", int(rel.split("/")[0]))
    return t17_nav({"index.html": "index.html", "how-to-use.html": None, "how-we-counted.html": "how-we-counted.html"}[rel])


def cut_once(page, piece, rel, put=""):
    if page.count(piece) != 1:
        raise AssertionError("%s: a pinned T17 piece is not on the page exactly once: %r" % (rel, piece[:90]))
    return page.replace(piece, put)


def to_t16(page, rel):
    """The page as T16 built it: the pinned T17 pieces off, T16's lines back."""
    page = cut_once(page, nav_for(rel), rel)
    if rel[0].isdigit():
        page = cut_once(page, T17_NAV_CSS + "</style>", rel, "</style>")  # the end of the page's own extra styles
        return cut_once(page, T17_ONE_PAGER_LINK, rel, t16_view_links(int(rel.split("/")[0])))
    if rel == "index.html":
        page = cut_once(page, "<style>%s</style>\n" % (T17_NAV_CSS + T17_FRONT_CSS), rel)
        return cut_once(page, t17_front(), rel, T16_HWC_NAV + T16_VIEWS_NAV)
    if rel == "how-to-use.html":
        page = cut_once(page, "<style>%s</style>\n" % T17_NAV_CSS, rel)
        return cut_once(page, "</ol>\n", rel, "</ol>\n" + T16_HWC_NAV + T16_VIEWS_NAV)
    if rel == "how-we-counted.html":
        page = cut_once(page, T17_NAV_CSS + T17_BACK_CSS + "</style>", rel, "</style>")
        return cut_once(page, '<main id="main" class="wrap">\n' + t17_back_links(), rel, '<main id="main" class="wrap">\n')
    raise AssertionError("no T16 form for " + rel)


def build_pages_t17(wider):
    return bd.render_all(committed(), bd.read_prose(os.path.join(FOLDER, bd.PROSE)), wider)


def build_pages(wider):
    """The pages as T16 left them (see to_t16)."""
    return {rel: to_t16(p, rel) for rel, p in build_pages_t17(wider).items()}


def text_of(page):
    t = re.sub(r"<style>.*?</style>|<script>.*?</script>", " ", page, flags=re.S)
    t = strip_counted_link(t)  # the headline's link (T15) is inline: its words read with the sentence, no gap
    return _html.unescape(re.sub(r"<[^>]+>", " ", t))


# Her one-word change of 2026-12-04 (T15 round 3) in block context-2: "reliable" became "clear".
CLEAR_COUNT = "where city records give a clear count, or about 183,000"
RELIABLE_COUNT = "where city records give a reliable count, or about 183,000"


def restore_reliable(page):
    """A district page with the earlier word "reliable" put back in context-2, once; checked on its own."""
    if page.count(CLEAR_COUNT) != 1:
        raise AssertionError("her context-2 sentence is not on the page exactly once")
    return page.replace(CLEAR_COUNT, RELIABLE_COUNT)


def strip_counted_link(page):
    """A page without its link to the how-we-counted page (T15): on a district page the headline's words alone,
    as before; on the picker page and the how-to file the link's paragraph taken out (round 2)."""
    page = page.replace(T16_HWC_NAV, "")
    return re.sub(re.escape(bd.HWC_LINK_OPEN) + r"([^<]*)</a>", r"\1", page)


def strip_view_links(page, rel):
    """A page without its links to the council-scope views (T16): on a district page the one screen-only line
    before the Print button, on the picker page and the how-to file the list after the "How we counted" line.
    Each must be there exactly once; the how-we-counted page has none."""
    if rel[0].isdigit():
        line = t16_view_links(int(rel.split("/")[0]))
    elif rel in ("index.html", "how-to-use.html"):
        line = T16_VIEWS_NAV
    else:
        assert "one-pager.pdf" not in page and "ward-map.html" not in page, rel
        return page
    assert page.count(line) == 1, rel
    return page.replace(line, "")


def fragments():
    blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
    return bd.points_fragments({k: b["text"] for k, b in blocks.items()})


def strip_fragments(page):
    for f in fragments():
        page = page.replace(f, " ", 1)
    return page


def how_fragments():
    blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
    return bd.how_fragments({k: b["text"] for k, b in blocks.items()})


def front_fragments():
    blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
    return bd.front_fragments({k: b["text"] for k, b in blocks.items()})


def strip_how(page):
    """The how-to file without her step 2 (T13s), the one fragment there allowed a held-back word."""
    for f in how_fragments():
        page = page.replace(f, " ", 1)
    return page


AGE_1920_NOTE = ("Across Boston, 4,280 rental buildings are recorded as built in exactly 1920. "
                 "They are not counted as built before 1920.")
# her sentence under the comparison (the owner's words of 2026-12-01, T13ae), after her 1920 note
UNPLACED = ("Boston's row includes 143 rental buildings that could not be placed in a council district, so the "
            "nine districts add up to less than Boston.")
UNPLACED_LINE = '<p class="note">%s</p>\n' % UNPLACED
AGE_CMP_CAPTION = "All nine council districts and Boston, counting only rental buildings with a recorded build year."
AGE_CMP_OLD_CAPTION = "The nine council districts and Boston: rental buil" + "dings built before 1920"  # T13l, replaced in T13q
AGE_CMP_ROWS = [("District 1", "4,477", "5,839", "76.7"), ("District 2", "3,532", "4,814", "73.4"),
                ("District 3", "4,547", "6,325", "71.9"), ("District 4", "4,384", "6,640", "66.0"),
                ("District 5", "2,755", "6,229", "44.2"), ("District 6", "2,590", "5,120", "50.6"),
                ("District 7", "2,882", "3,827", "75.3"), ("District 8", "1,415", "2,475", "57.2"),
                ("District 9", "2,044", "4,739", "43.1"), ("Boston", "28,692", "46,151", "62.2")]


PREVIEW_CSS = (".preview{margin:0;padding:4px 10px;border:1px solid #fcd34d;border-radius:999px;background:var(--warn-wash);"
               "color:var(--warn);font-weight:600;font-size:14px}\n")
PREVIEW_PRINT_CSS = ".preview{font-size:9pt;padding:0 6px}\n"
ROBOTS = '<meta name="robots" content="noindex, nofollow">\n'


def restore_preview(page):
    """A built page with the noindex tag, the preview line and its two style rules put back where they
    were before the publishing plan's step 1 (2026-12-01), so the hashes of earlier pages still hold.
    Each place must be found exactly once."""
    places = (('<meta name="viewport" content="width=device-width, initial-scale=1">\n', ROBOTS),
              ("letter-spacing:-0.01em}\n.print-only{display:none}\n", None),
              (".wordmark{font-size:10pt}\n.eyebrow{", None),
              ("</span></div></header>\n", None))
    for at, _ in places:
        if page.count(at) != 1:
            raise AssertionError("a place for the preview pieces is not on the page once: %r" % at[:40])
    page = page.replace(places[0][0], places[0][0] + ROBOTS)
    page = page.replace(places[1][0], "letter-spacing:-0.01em}\n" + PREVIEW_CSS + ".print-only{display:none}\n")
    page = page.replace(places[2][0], ".wordmark{font-size:10pt}\n" + PREVIEW_PRINT_CSS + ".eyebrow{")
    return page.replace(places[3][0], '</span><p class="preview">Preview. Not yet published.</p></div></header>\n')


def mask_withheld(page):
    """A district page with its withheld building cells back in the one-cell form they had before
    2026-12-01 (colspan 2), so the hashes of pages built before then still hold."""
    page, k = re.subn(r'<td class="withheld">(fewer than 5|not shown)</td><td class="withheld">not shown</td>',
                      r'<td colspan="2" class="withheld">\1</td>', page)
    if not k or 'class="withheld"' in page.replace('<td colspan="2" class="withheld">', ""):
        raise AssertionError("withheld cells not in the two-cell form")
    return page


def strip_unplaced(page):
    """A district page without her sentence under the comparison (T13ae), required once straight after
    her 1920 note, so the hashes of pages built before T13ae still hold."""
    line = '<p class="note">%s</p>\n' % AGE_1920_NOTE
    if page.count(line + UNPLACED_LINE) != 1 or page.count(UNPLACED) != 1:
        raise AssertionError("her sentence under the comparison is not on the page once, after her 1920 note")
    return page.replace(line + UNPLACED_LINE, line)


def strip_age_compare(page):
    """A district page without the nine-district comparison (T13l), its wrapper and its styles."""
    page = strip_unplaced(page)
    page, k = re.subn(r'</div>\n<div class="age-cmp">.*?<p class="note">%s</p>\n</div>\n' % re.escape(AGE_1920_NOTE),
                      "", page, flags=re.S)
    assert k == 1
    return page.replace('<div class="age-own">', "", 1).replace(bd.AGE_CMP_CSS, "")


def strip_points(page):
    """A district page with the ordinance section and its styles and script taken out: what the
    page was before the section was added."""
    page = strip_age_compare(page)
    page, k = re.subn(r'<section class="cit-sec".*?</section>\n', "", page, flags=re.S)
    assert k == 1
    page = page.replace(bd.CIT_CSS, "")
    page = re.sub(r'<section class="points-sec".*?</section>\n', "", page, flags=re.S)
    page = page.replace(bd.POINTS_CSS, "")
    new, old = bd.script_text(True), bd.script_text(True).replace(bd.SCRIPT_POINTS, "")
    if new not in page:
        new, old = bd.script_text(False), bd.script_text(False).replace(bd.SCRIPT_POINTS, "")
    digest = lambda s: base64.b64encode(hashlib.sha256(s.encode("utf-8")).digest()).decode("ascii")  # noqa: E731
    return page.replace(new, old).replace(digest(new), digest(old))


POINTS_HEADING = "Docket #1958"
POINTS_LABEL = "This analysis is an estimate built from partial public data. It is not the list and must never be presented as one."
POINTS_INTRO = (
    "How Docket #1958 would work, using public data. The proposed ordinance gives owners points for certain problems, "
    "and owners who pass a threshold go on a public list. We scored every Boston owner we could, using only public "
    "data. The ordinance leaves one thing open: whether fines add up per owner or per building. Public data can't "
    "show exactly who the list would catch, because ISD works from fuller records. What it can show is what the "
    "points we can check would be made of.")
POINTS_TABLE = [
    ("Property is on the city's Problem Properties list", "4 per property", "Yes"),
    ("Owner doesn't fix a violation an inspector cited, and the city takes enforcement action", "2 per violation",
     "Partly, through the city's housing court cases, which undercount"),
    ("Emergency violation that reaches court", "3 per violation", "No, court records don't say which are emergencies"),
    ("Unregistered rental unit", "1 per unit", "No, there's no public registry"),
    ("Unpaid fines over $1,000, up to $10,000", "2", "Mostly, from open city tickets"),
    ("Unpaid fines over $10,000", "4", "Mostly, from open city tickets"),
]
POINTS_UNDER = ["Owners make the list at 6 points if they own 1 to 50 units, 10 points for 51 to 500, and 14 points "
                "for 501 or more.",
                # the owner's words of 2026-12-06 (her third follow-up)
                "The counts in this section do not include points for unfixed violations, which public data shows "
                "only through housing court cases."]
POINTS_CAPTION = "An owner with buildings that earn points in more than one district is counted in each of them."
# T13w: her sentence of 2026-11-28, shown after the caption in the same line
POINTS_FINES = "Fines are added up across all of an owner's rental buildings in Boston."  # T13x B (was: "... owner's buildings ...", T13w)
POINTS_CAPTION_LINE = POINTS_CAPTION + " " + POINTS_FINES
# T13x: her line for the ordinance section under the wider count (2026-11-28), built like the other four
SAME_BOTH = "This part is the same for both counts."
MAIN_ONLY_LINE = '<p class="main-only" data-view="wider" hidden>This part is shown for the main count only.</p>'
SAME_BOTH_LINE = '<p class="main-only" data-view="wider" hidden>%s</p>' % SAME_BOTH
POINTS_UNSEEN = (
    "What we can't see. Two kinds of points can't be checked with public data: emergency violations that reach court, "
    "and unregistered rental units. Points for unfixed violations are left out too: public data shows them only "
    "partly, through housing court cases. Across Boston, fewer than 5 owners are within two points of the "
    "threshold, so a single unseen violation could put them on the list.")
POINTS_COUNTS = {1: 22, 2: 24, 3: 38, 4: 52, 5: 30, 6: 17, 7: 34, 8: 51, 9: 37}


BRIEF_HEADLINE_D7 = ("In 2025, District 7 had 32.7 living-conditions complaints for every 1,000 rental units, compared "
                     "with 26.2 across Boston. It came out higher than Boston almost every way we counted. Boston's "
                     "districts differ a lot from one another, and District 7's gap falls within that usual spread.")
LABEL_LINE = "Showing the main count. Based on public city data as of November 17, 2026. All figures are estimates."
MAIN_ONLY = "This part is shown for the main count only."
# "How to use this page", as the owner approved it on 2026-11-27 (T13s): four steps, the slider step cut.
HOW_2 = "The headline gives the main result. Scroll down for complaints, rental buildings, housing age, inspector citations, and Docket #1958."
HOW_TEXT = [
    "Choose your district from the menu at the top. You can also pick a ward inside it.",
    HOW_2,
    "The switch under the headline changes between the main count and the wider count. "
    "The headline and the complaints figures update. The other numbers stay the same.",
    "To print or save a PDF, click Print or press Ctrl+P. You'll get a clean summary of whatever you're looking at, "
    "with the district, the count, and the data date on it."]
# The cut steps, in pieces (T13s): the old steps 2 and 3 and the slider step reach no page and no source.
HOW_CUT = ["Scroll down for complaints, housing age, inspector citations, lang" + "uage, and the ordinance.",
           "Every number on the page " + "updates.",
           "In the ordinance section, the sli" + "der shows what would happen"]
# The five steps as built up to aea7fdf, for the tests that prove earlier pages unchanged byte for byte.
HOW_OLD = [HOW_TEXT[0],
           "The headline gives the main result. " + HOW_CUT[0],
           "The switch under the headline changes between the main count and the wider count. " + HOW_CUT[1],
           HOW_CUT[2] + " if owners had points that public data can't see.",
           HOW_TEXT[3]]


def how_list_html(steps):
    return '<ol class="how">%s</ol>' % "".join("<li>%s</li>" % _html.escape(s, quote=False) for s in steps)


def old_how(page):
    """The page with her four steps (T13s) put back to the five built before, so earlier hashes still hold.
    The four must be there exactly once."""
    new = how_list_html(HOW_TEXT)
    if page.count(new) != 1:
        raise AssertionError("her four how-to steps are not on the page exactly once")
    return page.replace(new, how_list_html(HOW_OLD))
CONTEXT_START = "To compare districts fairly, we need to know"


BANNED = tuple("".join(x) for x in (
    ("signifi", "cant"), ("signifi", "cantly"), ("unde", "r-repo", "rting"), ("unde", "rrepo", "rting"), ("ra", "nk"), ("doc", "ket"), ("19", "58"), ("cou", "rt"), ("absen", "tee"), ("par", "cel"),
    ("tra", "ct"), ("neighbour", "hood"), ("neighbor", "hood")))


class Pages(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.on = build_pages(True)
        cls.off = build_pages(False)
        cls.picker_t17 = build_pages_t17(True)["index.html"]  # T17: the picker page's front door, as built

    def test_two_builds_are_identical_and_the_existing_page_is_unchanged(self):
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, "data"))
            for rel in ("data/districts.json", "data/counts.json", "prose-districts.md", "prose-sources.md", "opening.md"):
                shutil.copy(os.path.join(FOLDER, rel), os.path.join(tmp, rel))
            shutil.copytree(os.path.join(FOLDER, bd.FONT_DIR), os.path.join(tmp, bd.FONT_DIR))
            outs = []
            for _ in range(2):
                out = bd.main(tmp)
                got = {}
                for dirpath, _, files in os.walk(out):
                    for name in files:
                        with open(os.path.join(dirpath, name), "rb") as f:
                            got[os.path.relpath(os.path.join(dirpath, name), out)] = f.read()
                outs.append(got)
            self.assertEqual(outs[0], outs[1])
            # twelve pages (the how-we-counted page since T15), the three font files and the two licences (T13z, T13aa)
            self.assertEqual(len(outs[0]), 17)
            for name, pin in bd.FONT_FILES.items():
                self.assertEqual(hashlib.sha256(outs[0][os.path.join(bd.FONT_DIR, name)]).hexdigest(), pin, name)
            with open(build.main(tmp), "rb") as f:
                self.assertEqual(hashlib.sha256(f.read()).hexdigest(),
                                 "e1deb4d1d5e39becfcbb8035ca3b2ef392b9db817503e1813fef852592e6cd81")

    def test_reads_only_files_inside_its_folder(self):
        opened = []
        real_open = builtins.open

        def spy(path, *a, **k):
            opened.append(os.path.abspath(str(path)))
            return real_open(path, *a, **k)
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, "data"))
            shutil.copy(os.path.join(FOLDER, bd.DATA), os.path.join(tmp, "data"))
            shutil.copy(os.path.join(FOLDER, bd.PROSE), tmp)
            shutil.copytree(os.path.join(FOLDER, bd.FONT_DIR), os.path.join(tmp, bd.FONT_DIR))
            builtins.open = spy
            try:
                bd.main(tmp)
            finally:
                builtins.open = real_open
            reads = [p for p in opened if not p.startswith(os.path.join(os.path.abspath(tmp), "dist"))]
            self.assertEqual(sorted({os.path.basename(p) for p in reads}),
                             sorted(["districts.json", "prose-districts.md"] + list(bd.FONT_FILES)))
            for p in reads:
                if os.path.basename(p) in bd.FONT_FILES:
                    self.assertEqual(os.path.dirname(p), os.path.join(os.path.abspath(tmp), bd.FONT_DIR))

    def test_approved_copy_word_for_word(self):
        t = " ".join(text_of(self.off["7/index.html"]).split())
        self.assertIn(BRIEF_HEADLINE_D7, t)
        self.assertIn(LABEL_LINE, t)
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        brief, up = None, FOLDER
        for _ in range(8):  # the brief sits in the main checkout's gitignored docs/coordination
            path = os.path.join(up, "docs", "coordination", "2026-11-22-districts-brief.md")
            if os.path.isfile(path):
                with open(path, encoding="utf-8") as f:
                    brief = " ".join(f.read().split())
                break
            up = os.path.dirname(up)
        if brief is None:
            self.skipTest("the brief is not in this checkout")
        for k, b in blocks.items():
            if b["kind"] == "approved" and "{" not in b["text"]:
                text = b["text"]
                if k == "context-2":  # her one-word change of 2026-12-04 (T15 round 3): the brief says "reliable"
                    self.assertEqual(text.count(CLEAR_COUNT), 1)
                    text = text.replace(CLEAR_COUNT, RELIABLE_COUNT)
                self.assertIn(text, brief, k)

    def test_headline_per_district(self):
        d = committed()
        sentences = {k: bd.read_prose(os.path.join(FOLDER, bd.PROSE))["headline-" + k]["text"] for k in bd.SENTENCES}
        for n in range(1, 10):
            t = " ".join(text_of(self.on["%d/index.html" % n]).split())
            self.assertIn(sentences[bd.headline_sentence(d, n)], t)
            self.assertIn("and District %d's gap falls within that usual spread." % n, t)
            rate = "{:.1f}".format(d["counts"][0]["districts"][n - 1]["rate"])
            self.assertIn("In 2025, District %d had %s living-conditions" % (n, rate), t)
            for k, s in sentences.items():
                if k != bd.headline_sentence(d, n):
                    self.assertNotIn(s, t)

    def test_every_prose_block_is_used(self):
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        allp = " ".join(" ".join(text_of(p).split()) for p in list(self.on.values()) + [self.picker_t17])
        for k, b in blocks.items():
            if "{" in b["text"]:
                continue
            self.assertIn(_html.unescape(b["text"]), allp, k)

    def test_toggle_on(self):
        for n in range(1, 10):
            p = self.on["%d/index.html" % n]
            self.assertEqual(p.count('id="count-switch"'), 1)
            self.assertIn('<div class="switch-row" id="switch-row" hidden>', p)
            self.assertIn('<span id="lab-main">Main count</span>', p)
            self.assertIn('<span id="lab-wider">Wider count, includes estimates.</span>', p)
            self.assertEqual(p.count(MAIN_ONLY), 4)  # T13o: the citations part adds one (was 3)
            self.assertIn('data-view="wider" hidden>Showing the wider count, which includes estimates.</span>', p)
            self.assertIn(CONTEXT_START, p)
            for chunk in re.findall(r'<[a-z]+[^>]*data-view="wider"[^>]*>', p):
                self.assertIn(" hidden", chunk)  # wider numbers stay hidden until the switch is used
            # the headline's middle sentence is outside the switched spans
            mid = re.search(r'<p class="headline">(.*?)</p>', p).group(1)
            self.assertEqual(mid.count('data-view="wider"'), 1)
        wide7 = "{:.1f}".format(committed()["counts"][1]["districts"][6]["rate"])
        self.assertIn("In 2025, District 7 had %s living-conditions" % wide7, self.on["7/index.html"])

    def test_toggle_off(self):
        for n in range(1, 10):
            p = self.off["%d/index.html" % n]
            for gone in ('id="count-switch"', "data-view", MAIN_ONLY, "Wider count, includes estimates.",
                         "Showing the wider count", CONTEXT_START):
                self.assertNotIn(gone, p)
            self.assertIn(LABEL_LINE, " ".join(text_of(p).split()))

    def test_script_is_pinned_by_hash_and_page_reads_without_it(self):
        for pages in (self.on, self.off):
            for n in range(1, 10):
                p = pages["%d/index.html" % n]
                scripts = re.findall(r"<script>(.*?)</script>", p, re.S)
                self.assertEqual(len(scripts), 1)
                digest = base64.b64encode(hashlib.sha256(scripts[0].encode()).digest()).decode()
                self.assertIn("script-src 'sha256-%s'" % digest, _html.unescape(p))
                self.assertNotIn("unsafe-eval", p)
                self.assertNotIn("script-src 'unsafe-inline'", p)
                self.assertIn('id="actions" hidden', p)

    def test_safeguards(self):
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                # publishing plan step 1 (the coordinator, 2026-12-01): no noindex tag, no preview line
                self.assertNotIn('name="robots"', p, rel)
                self.assertNotIn("noindex", p, rel)
                self.assertNotIn("Not yet published", p, rel)
                self.assertNotIn('class="preview"', p, rel)
                self.assertEqual(p.count('<header class="site"><div class="wrap head-row"><span class="wordmark">RateMyPlace</span>'
                                         '<span class="print-only page-link">'), 1, rel)
                self.assertNotIn("http://", p)
                self.assertNotIn("https://", p)
                self.assertNotRegex(p, r"(src|href)=\"//")
                self.assertNotIn("analytics", p.lower())
                self.assertNotIn("<form", p)
                self.assertNotIn("<input type=\"password\"", p)

    def test_banned_words_and_gated_parts_absent(self):
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                # The owner's approved fragments may hold the held-back words; nothing else may.
                if rel[0].isdigit():
                    p = strip_fragments(p)
                elif rel == "how-to-use.html":
                    p = strip_how(p)
                low = text_of(p).lower()
                # Spelled in pieces so that this file never holds the words (see test_council_preview).
                for w in BANNED:
                    self.assertIsNone(re.search(r"\b%ss?\b" % re.escape(w), low), (rel, w))
                top = " ".join(re.findall(r'<p class="headline">(.*?)</p>|<h[1-6][^>]*>(.*?)</h[1-6]>', p, re.S).__str__().split()).lower()
                for w in ("low" + "est", "high" + "est"):
                    self.assertNotIn(w, top, (rel, w))
                self.assertEqual(excluded_hits(p), [], rel)
                headings = " ".join(re.findall(r"<h[1-6][^>]*>(.*?)</h[1-6]>", p)).lower()
                for w in ("language", "ordinance", "slider"):
                    self.assertNotIn(w, headings)
                # T13o: the inspector-citations part is on the district pages, once (was: absent)
                self.assertEqual(headings.count("inspector citations"), 1 if rel[0].isdigit() else 0, rel)

    def test_tables_have_captions_and_scopes(self):
        for n in range(1, 10):
            p = self.on["%d/index.html" % n]
            tables = re.findall(r"<table.*?</table>", p, re.S)
            self.assertEqual(len(tables), 12)
            for t in tables:
                self.assertIn("<caption", t)
                ths = re.findall(r"<th[ >][^>]*", t)
                self.assertTrue(all("scope=" in th for th in ths))

    def test_one_change_table(self):
        d = committed()
        p = self.on["7/index.html"]
        t = re.search(r'<table id="one-change">.*?</table>', p, re.S).group(0)
        names = re.findall(r'<th scope="row">(.*?)</th>', t)
        rows = d["one_change"]["rows"]
        self.assertEqual(names, [_html.escape(r["name"] or r["label"]) for r in rows])
        self.assertIn("23 rows, the baseline and 22 other ways of counting", t)
        self.assertIn("One more way of counting was planned and not run", t)
        hidden = re.search(r'<tr><th scope="row">50 or more units</th>(.*?)</tr>', t).group(1)
        self.assertEqual(hidden, '<td class="n">9</td><td class="n">435</td><td colspan="7">fewer than 20 complaints</td>')

    def test_ward_picker_and_views(self):
        d = committed()
        for n in range(1, 10):
            p = self.on["%d/index.html" % n]
            want = bd.ward_rows(d, n)
            links = re.findall(r'<a href="#(ward-[0-9a-z-]+)">', p)
            self.assertEqual(links, [w[0] for w in want])
            for wid, _, _, _ in want:
                row = re.search(r'<tr id="%s" class="ward-row">(.*?)</tr>' % wid, p).group(1)
                self.assertEqual(row.count("<td"), 3)
                self.assertNotIn("within", row)
                self.assertIn("body:has(#%s:target) .pw-%s{display:inline}" % (wid, wid), p)
            self.assertIn('<a href="../%d/index.html" aria-current="page">' % n, p)
            for m in range(1, 10):
                self.assertIn('href="../%d/index.html"' % m, p)
            self.assertIn("ratemyplace.org/districts/%d" % n, p)
        self.assertNotIn("no district", json.dumps(d["counts"]))

    def test_print_rules(self):
        p = self.on["7/index.html"]
        css = re.search(r"@media print\{(.*)\}\s*</style>", p, re.S)
        self.assertIsNotNone(css)
        self.assertIn("nav.pick,.switch-row,.actions", p)
        self.assertIn("break-inside:avoid", p)
        self.assertIn("@page{size:letter", p)

    def test_print_short_form(self):
        css = re.search(r"@media print\{(.*?)\n\}", self.on["7/index.html"], re.S).group(1)
        self.assertIn(".no-print,.how-sec{display:none!important}", css)
        self.assertIn(".wards-block{order:2;break-before:page}", css)
        sizes = [float(x) for x in re.findall(r"font-size:([0-9.]+)pt", css)]
        self.assertGreaterEqual(min(sizes), 8)
        self.assertIn("table{font-size:8pt", css)
        self.assertIn("body{font-size:9pt", css)
        self.assertNotIn(".preview", css)  # no preview line since 2026-12-01 (publishing plan step 1)
        self.assertIn(".eyebrow{margin:6px 0 0;font-size:9pt}", css)
        running = [float(x) for x in re.findall(r"(?:body|\.preview|\.eyebrow|\.headline|\.label-line|\.context|h2|h3|"
                                                r"\.main-only|\.methods h3[^{]*|\.methods dl)\{[^}]*font-size:([0-9.]+)pt", css)]
        self.assertGreaterEqual(min(running), 9)
        for n in range(1, 10):
            p = self.on["%d/index.html" % n]
            self.assertIn('<section class="how-sec"', p)
            lis = re.findall(r'<li( class="no-print")?>(.*?)</li>', re.search(r'id="limits".*?</ul>', p).group(0))
            printed = [t for c, t in lis if not c]
            self.assertEqual(printed, [
                "Complaint rates reflect who feels able to call, not only housing conditions. Tenants who fear "
                "retaliation or displacement, lack time, do not speak English or distrust the city may call less.",
                "A low complaint rate is not evidence of good conditions."])
            sources = re.search(r'<ol aria-labelledby="data-sources">(.*?)</ol>', p).group(0)
            # all but her two lines of 2026-11-29 print; those two are screen only here (T13ac)
            self.assertEqual(sources.count("no-print"), 2)
            self.assertTrue(sources.endswith(PART_SOURCES_LIS + "</ol>"))
            # T13t: her floor note is the fifth, screen only; T16: the links to the one-pager and two views the sixth
            self.assertEqual(p.count('<p class="no-print">'), 6)
            self.assertEqual(p.count(t16_view_links(n)), 1)
            self.assertEqual(p.count('<p class="no-print">%s</p>' % FLOOR_NOTE), 1)

    def test_every_visible_label_is_listed(self):
        labels = bd.read_labels(os.path.join(FOLDER, bd.PROSE))
        self.assertGreaterEqual(len(labels), 80)
        for text, source in labels.items():
            self.assertTrue(source.startswith(("older page", "run", "brief", "T13f", "the owner's words of 2026-11-22",
                                               "the owner's words of 2026-11-26", "her answer of 2026-11-27", "T13l",
                                               "her words of 2026-11-27", "the owner's words of 2026-11-27",
                                               "T15 draft", "T17",
                                               "coordinator draft for the owner to edit, 2026-12-04; ")), text)
        d = committed()
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        for gone in ("Way of counting", "Ward {n} (piece)", "fewer than 5", "Print", "{n} buildings", "Boston",
                     "Download one-pager", "Complaint types", "Heat by month", "Ward map",  # T17: the bar's words
                     "Menu", "Back to District {n}", "More views", "One-page summaries"):
            short = dict(labels)
            del short[gone]
            with self.assertRaisesRegex(ValueError, "not listed in prose-districts.md"):
                bd.render_all(d, blocks, True, short)
        with self.assertRaisesRegex(ValueError, "not listed"):
            bd.check_labels("<p>Made-up heading</p>", [], bd.label_patterns(labels))
        bd.check_labels("<p>12.34</p><p>1,234</p><p>-0.73 to 53.05</p>", [], bd.label_patterns(labels))

    def test_brand_tokens(self):
        p = self.on["7/index.html"]
        self.assertNotIn("#cbd5e1", p.lower())
        self.assertIn("--line-2:#64748b;", p)
        self.assertIn("h2{font:700 clamp(24px,4vw,28px)/1.2", p)
        self.assertIn("caption{caption-side:top;font-size:13px;font-weight:500;", p)

    def test_ward_print_link(self):
        d = committed()
        for n in range(1, 10):
            p = self.on["%d/index.html" % n]
            for wid, _, _, _ in bd.ward_rows(d, n):
                self.assertEqual(p.count('<span class="pw pw-%s">#%s</span>' % (wid, wid)), 2)

    def test_housing_age_counts_and_shares(self):
        d = committed()
        ag = d["buildings"]["age"]
        self.assertEqual([b["band"] for b in ag["bands"]], list(ex.AGE_BANDS))
        self.assertEqual(ag["boston_no_year_buildings"], 130)
        self.assertEqual(set(ag), {"bands", "boston_no_year_buildings"})  # no district's no-year count
        boston = sum(b["areas"]["boston"]["buildings"] for b in ag["bands"])
        self.assertEqual(boston + 130, d["buildings"]["totals"]["boston"]["buildings"])
        for n in range(1, 10):
            area = "district_%d" % n
            for key in ("buildings", "rental_units"):
                counts = [b["areas"][area][key] for b in ag["bands"]]
                self.assertLessEqual(sum(counts), d["buildings"]["totals"][area][key])
                if key == "buildings":
                    self.assertFalse(any(1 <= c <= 4 for c in counts))
            p = self.on["%d/index.html" % n]
            for tid, key in (("age-buildings", "buildings"), ("age-rental-units", "rental_units")):
                t = re.search(r'<table id="%s">.*?</table>' % tid, p, re.S).group(0)
                rows = re.findall(r'<tr><th scope="row">[^<]+</th><td class="n">([0-9,]+)</td><td class="n">([0-9.]+)%</td>'
                                  r'<td class="n">([0-9,]+)</td><td class="n">([0-9.]+)%</td></tr>', t)
                self.assertEqual(len(rows), 7)
                self.assertEqual([int(r[0].replace(",", "")) for r in rows], [b["areas"][area][key] for b in ag["bands"]])
                self.assertEqual([int(r[2].replace(",", "")) for r in rows], [b["areas"]["boston"][key] for b in ag["bands"]])
                for col in (1, 3):
                    self.assertAlmostEqual(sum(float(r[col]) for r in rows), 100.0, delta=0.35)
        self.assertIn("130 of Boston's 46,281 rental buildings have no build year on record and are left out.",
                      _html.unescape(self.on["7/index.html"]))

    def test_housing_age_note_setting(self):
        note = ("Across Boston, most buildings in the 1980 to 1999 group are recorded as built in 1999, "
                "which likely stands in for an unknown year.")
        old = "Most " + "buildings in the 1980"  # the earlier wording, held in pieces so it is not live copy
        self.assertTrue(bd.AGE_NOTE_ENABLED)
        for wider in (True, False):
            pages = build_pages(wider)  # the default setting: the note is on
            for n in range(1, 10):
                p = pages["%d/index.html" % n]
                self.assertEqual(p.count(note), 1)
                self.assertRegex(p, r'</figure>\n<p class="age-note">%s</p>' % re.escape(note))
            off = bd.render_all(committed(), bd.read_prose(os.path.join(FOLDER, bd.PROSE)), wider, None, False)
            for rel, p in off.items():
                self.assertNotIn(note, p, rel)
                self.assertNotIn('class="age-note"', p, rel)
        for dirpath, dirnames, files in os.walk(FOLDER):
            dirnames[:] = [d for d in dirnames if d != "__pycache__"]
            for name in files:
                if name.endswith((".html", ".md", ".py", ".json")):
                    with text_file(os.path.join(dirpath, name)) as f:
                        self.assertNotIn(old, f.read(), name)

    def test_housing_age_sentence_and_caption(self):
        sentence = ("Each bar shows what share of the district's rental buildings, or units, went up in each period, "
                    "with Boston alongside for comparison.")
        caption = "Counts only buildings with a recorded build year"
        intro = ("When rental buildings were built. " + sentence + " Build years come from city property records, "
                 "and for very old buildings they're often estimates. This shows age only, not condition.")
        for pages in (self.on, self.off):
            for n in range(1, 10):
                p = pages["%d/index.html" % n]
                self.assertIn(intro, " ".join(text_of(p).split()))
                self.assertEqual(p.count('<span class="age-bars">%s</span>' % _html.escape(sentence, quote=False)), 1)
                self.assertEqual(p.count(caption), 1)
                self.assertIn('<p class="age-caption" id="age-caption">%s</p>' % caption, p)
                self.assertNotIn("how many of the district", p)
                self.assertLess(p.index('id="age-caption"'), p.index('<table id="age-buildings">'))

    def test_housing_age_print_speaks_of_no_bars(self):
        p = self.on["7/index.html"]
        css = re.search(r"@media print\{(.*?)\n\}", p, re.S).group(1)
        self.assertIn(".age-chart{display:none!important}", css)
        self.assertIn(".age-bars{display:none!important}", css)
        self.assertIn(".age-caption{font-size:9pt", css)
        self.assertIn(".age-note{font-size:9pt}", css)
        sec = p[p.index('<section class="age-sec"'):]
        sec = sec[:sec.index("</section>")]
        # what print leaves: drop the chart figures, the bars sentence and the switch (all hidden in print)
        printed = re.sub(r'<figure class="age-chart".*?</figure>|<span class="age-bars">.*?</span>|'
                         r'<div class="switch-row".*?</div>', " ", sec, flags=re.S)
        printed = re.sub(r'<p class="main-only"[^>]*>.*?</p>', " ", printed)
        words = text_of(printed).lower()
        for w in ("bar", "bars", "chart"):
            self.assertIsNone(re.search(r"\b%s\b" % w, words), w)
        for keep in ("Counts only buildings with a recorded build year", "Across Boston, most buildings"):
            self.assertIn(keep, text_of(printed))

    def test_page_one_foot_line(self):
        line = "Continued on pages 2 and 3, including inspector citations and Docket #1958."
        self.assertEqual(bd.P1_FOOT, line)
        element = '<p class="print-only">%s</p>\n' % line
        # All eleven pages as built at 5dc0184, before the line. Taking the one element out must give them back
        # byte for byte, so the screen output, the stylesheet, the picker and the how-to page are unchanged.
        # T13t: the pins are those pages with their lower limits below zero masked (mask_floor_page),
        # the hashes the same test gives on the c5a577b build; unmasked they were c7531bae... and c9b2fb5a...
        before = {True: "be1cc93663406e92a6a442990391f6b79a722c93bb94d4735bf945cd80ec74ea",
                  False: "0af2ba91584c430d85b5b2fd2f19a6970a2fba2527d227bfc6b083ea2dca71a7"}
        for wider, pages in ((True, self.on), (False, self.off)):
            h = hashlib.sha256()
            for rel in sorted(pages):
                if rel == bd.HWC_FILE:
                    continue  # the how-we-counted page (T15) is new, checked on its own
                p = strip_view_links(pages[rel], rel)  # the links to the five views (T16), checked in test_view_links
                p = strip_counted_link(p)  # the headline's link to it (T15), checked on its own
                if rel[0].isdigit() and wider:  # context-2 is on the page only with the wider count
                    p = restore_reliable(p)  # her "clear" for "reliable" (T15 round 3), checked on its own
                self.assertNotIn("reliable", p if not (rel[0].isdigit() and wider) else p.replace(RELIABLE_COUNT, ""))
                p = strip_fonts(p, rel)  # the Inter font rules and their CSP word (T13z), checked on their own
                p = restore_preview(p)  # noindex tag and preview line, gone since 2026-12-01, checked on their own
                if rel != "index.html":
                    p = old_how(p)  # her four how-to steps (T13s) are checked on their own
                if rel[0].isdigit():
                    p = mask_withheld(p)  # withheld building cells as two cells (2026-12-01), checked on their own
                    p = strip_part_sources(p)  # her two source lines and her page-3 line (T13ac), checked on their own
                    p = mask_floor_page(p)  # lower limits shown as 0 and her note (T13t), checked on their own
                    # her shortened ISD source line (T13u) is checked on its own; put the earlier one back
                    self.assertEqual(p.count("<li>%s</li>" % SOURCE_9), 1, rel)
                    p = p.replace("<li>%s</li>" % SOURCE_9, "<li>%s</li>" % SOURCE_9_OLD)
                if rel[0].isdigit():
                    p = strip_points(p)  # the ordinance section (2026-11-26) is checked on its own
                    self.assertEqual(p.count(line), 1, rel)
                    self.assertEqual(p.count(element), 1, rel)
                    # at the foot of page 1: straight after the page link, the last thing in the printed sources
                    self.assertRegex(p, r'<p>Page link: <span class="page-link">[^\n]*</span></p>\n'
                                        + re.escape(element) + r'</section>\n</div>\n')
                    # print only: hidden on screen (display:none, so not read out), shown in print
                    css = main_css(p)
                    screen, prnt = css.split("@media print{", 1)
                    self.assertIn("\n.print-only{display:none}\n", screen)
                    self.assertIn("\n.print-only{display:inline}\n", prnt)
                    self.assertNotIn(line, " ".join(text_of(re.sub(r'<[^>]*class="print-only"[^>]*>[^<]*(<span[^>]*>[^<]*</span>)*[^<]*</[a-z]+>', " ", p)).split()))
                    # the page-1 spacing: its own print-only stylesheet, spacing properties only
                    spacing = "<style>%s</style>\n" % bd.PAGE1_PRINT_SPACING
                    self.assertEqual(p.count(spacing), 1, rel)
                    self.assertTrue(bd.PAGE1_PRINT_SPACING.startswith("@media print{"))
                    props = re.findall(r"([a-z-]+):", re.sub(r"^@media print\{", "", bd.PAGE1_PRINT_SPACING))
                    self.assertTrue(set(props) <= {"margin", "margin-top", "margin-bottom", "padding-top",
                                                   "padding-bottom"}, props)
                    p = p.replace(element, "").replace(spacing, "")
                else:
                    self.assertNotIn(line, p, rel)
                h.update(rel.encode() + b"\0" + p.encode("utf-8") + b"\0")
            self.assertEqual(h.hexdigest(), before[wider])

    # ------------------------------------------------ before 1920, nine districts (T13l, 2026-11-27)

    def cmp_block(self, p):
        return re.search(r'<div class="age-cmp">.*?<p class="note">[^<]*</p>\n</div>\n', p, re.S).group(0)

    def test_age_cmp_figures(self):
        """AC1: the figures, from the band file's two groups before 1920, shares half up from the exact fraction."""
        d = committed()
        got = d["age_before_1920"]
        self.assertEqual(list(got), AREAS + ["boston"])
        bands = {b["band"]: b["areas"] for b in d["buildings"]["age"]["bands"]}
        for (label, pre, rec, share), a in zip(AGE_CMP_ROWS, AREAS + ["boston"]):
            v = got[a]
            self.assertEqual(list(v), ["built_before_1920", "recorded_year", "share_percent"])
            self.assertEqual((bd.n0(v["built_before_1920"]), bd.n0(v["recorded_year"]), v["share_percent"]), (pre, rec, share))
            self.assertEqual(v["built_before_1920"], bands["built <1900"][a]["buildings"] + bands["built 1900-1919"][a]["buildings"])
            self.assertEqual(v["recorded_year"], sum(bands[b][a]["buildings"] for b in ex.AGE_BANDS))
        for part, whole, want in ((1, 8, "12.5"), (1, 16, "6.3"), (3, 16, "18.8"), (1, 3, "33.3"), (2, 3, "66.7"),
                                  (0, 7, "0.0"), (7, 7, "100.0"), (1, 2000, "0.1"), (1, 2001, "0.0")):
            self.assertEqual(ex.share_half_up(part, whole), want, (part, whole))
        text = json.dumps(got)
        for never in ("1920-", "exactly", "units", "rental_units", "4280"):
            self.assertNotIn(never, text)

    def test_age_cmp_made_up_export(self):
        with tempfile.TemporaryDirectory() as tmp:
            run, bdir, pdir, cdir = (os.path.join(tmp, x) for x in ("run", "bld", "pts", "cit"))
            for x in (run, bdir, pdir, cdir):
                os.makedirs(x)
            pins, bpins = make_run(run, bdir)
            data = ex.build_districts(run, bdir, pins, bpins, "2001-02-03", "2001-02-04", MADE_UP_WITHHELD,
                                      MADE_UP_SMALL, pdir, write_points(pdir, made_up_points()),
                                      cdir, write_citations(cdir, made_up_citations()))
        v = data["age_before_1920"]
        self.assertEqual(v["district_3"], {"built_before_1920": 200, "recorded_year": 700, "share_percent": "28.6"})
        self.assertEqual(v["boston"], {"built_before_1920": 1800, "recorded_year": 6300, "share_percent": "28.6"})

    def test_age_cmp_order_and_copy(self):
        """AC2 and AC3: district order then Boston in the source, no ranking words, title and note exact."""
        first = None
        for pages in (self.on, self.off):
            for n in range(1, 10):
                p = pages["%d/index.html" % n]
                b = self.cmp_block(p)
                self.assertTrue(b.startswith('<div class="age-cmp"><h3 id="age-cmp">Share of rental buildings built before 1920</h3>\n'))
                self.assertTrue(b.endswith('<p class="note">%s</p>\n%s</div>\n' % (AGE_1920_NOTE, UNPLACED_LINE)))  # T13ae after it
                self.assertEqual(p.count(AGE_1920_NOTE), 1)
                # T13q: her caption, once, as the table's caption; the builder's earlier caption nowhere
                self.assertEqual(p.count(AGE_CMP_CAPTION), 1)
                self.assertIn('<caption id="age-before-1920-cap">%s</caption>' % AGE_CMP_CAPTION, b)
                self.assertNotIn(AGE_CMP_OLD_CAPTION, p)
                rows = re.findall(r'<tr(?: class="[a-z]+")?(?: aria-current="true")?><th scope="row">(.*?)</th>'
                                  r'<td class="n">(.*?)</td><td class="n">(.*?)</td><td class="share"><span class="sh"><span class="pct">(.*?)%</span>', b)
                self.assertEqual(rows, [tuple(r) for r in AGE_CMP_ROWS])
                self.assertEqual(b.count("<tr"), 11)
                cur = re.findall(r'<tr class="cur" aria-current="true"><th scope="row">(.*?)</th>', b)
                self.assertEqual(cur, ["District %d" % n])
                self.assertEqual(b.count("aria-current"), 1)
                # the same block on every page but for the marked row
                same = b.replace(' class="cur" aria-current="true"', "")
                first = first or same
                self.assertEqual(same, first)
                # inside the housing-age part, after its own content, before the section ends
                sec = p[p.index('<section class="age-sec"'):]
                sec = sec[:sec.index("</section>")]
                self.assertIn(b, sec + "</section>")
                self.assertGreater(sec.index('<div class="age-cmp">'), sec.index('<p class="note">%s' % "130 of Boston"))
                low = (_html.unescape(text_of(b)) + " " + " ".join(re.findall(r'(?:aria-[a-z]+|title)="([^"]*)"', b))).lower()
                for w in ("old" + "est", "new" + "est", "high" + "est", "low" + "est", "ra" + "nk", "fir" + "st",
                          "la" + "st", "lea" + "ds"):
                    self.assertIsNone(re.search(r"\b%s" % w, low), w)
                self.assertNotIn("<button", b)
                self.assertNotIn("sort", b.lower())
        for w in ("old" + "est", "ra" + "nk", "fir" + "st", "la" + "st", "lea" + "ds", "content:"):
            self.assertNotIn(w, bd.AGE_CMP_CSS.lower())
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        self.assertEqual(blocks["age-1920-note"]["text"], AGE_1920_NOTE)
        self.assertTrue(blocks["age-1920-note"]["source"].startswith("her answer of 2026-11-27; figure checked in T13k"))
        labels = bd.read_labels(os.path.join(FOLDER, bd.PROSE))
        self.assertTrue(labels["Share of rental buildings built before 1920"].startswith("her answer of 2026-11-27"))
        # T13q: her approval of the column headings is recorded; the caption is hers
        for lab in ("Built before 1920", "With a recorded build year"):
            self.assertTrue(labels[lab].startswith("her words of 2026-11-27 (T13q: approved as is"), lab)
        for lab in ("Area", "Share", "Boston", "Rental units", "Buildings with a citation", "Per 1,000 rental units",
                    "Citations"):
            self.assertIn("2026-11-27", labels[lab], lab)
            self.assertIn("T13q", labels[lab], lab)
        self.assertEqual(blocks["age-cmp-caption"]["text"], AGE_CMP_CAPTION)
        self.assertTrue(blocks["age-cmp-caption"]["source"].startswith("her words of 2026-11-27"))
        for dirpath, dirnames, files in os.walk(FOLDER):
            dirnames[:] = [x for x in dirnames if x != "__pycache__"]
            for name in files:
                with text_file(os.path.join(dirpath, name)) as f:
                    self.assertNotIn(AGE_CMP_OLD_CAPTION, f.read(), name)
        for lab in ("Built before 1920", "With a recorded build year", "Area", "Share", "Boston", "District {n}"):
            self.assertIn(lab, labels)

    def test_age_cmp_switches_leave_it_alone(self):
        """AC4: buildings only; no switch reaches it; print shows the table, not the bars."""
        for pages in (self.on, self.off):
            b = self.cmp_block(pages["7/index.html"])
            self.assertNotIn("data-age", b)
            self.assertNotIn("data-view", b)
            self.assertNotIn(" hidden", b)
            self.assertNotIn("units", _html.unescape(text_of(b)).lower())
        self.assertEqual(self.cmp_block(self.on["7/index.html"]), self.cmp_block(self.off["7/index.html"]))
        css = bd.AGE_CMP_CSS
        prnt = css.split("@media print{", 1)[1]
        self.assertIn(".cmp-bar{display:none!important}", prnt)
        self.assertIn(".age-cmp{break-inside:avoid}", prnt)
        self.assertNotIn("font-size", css)
        self.assertNotIn("age-cmp", self.on["how-to-use.html"] + self.on["index.html"])

    # ------------------------------------------------ inspector citations (T13o, 2026-11-27)

    CIT_EXPECTED = {1: (68, "3.93", 301, "17.41", 17291), 2: (52, "3.49", 159, "10.67", 14902),
                    3: (116, "8.35", 537, "38.66", 13891), 4: (187, "14.06", 831, "62.46", 13304),
                    5: (83, "7.58", 414, "37.83", 10943), 6: (85, "7.74", 376, "34.23", 10984),
                    7: (92, "8.97", 352, "34.30", 10262), 8: (75, "4.85", 209, "13.52", 15453),
                    9: (135, "7.34", 467, "25.41", 18382), 0: (893, "7.10", 3646, "28.99", 125776)}
    CIT_KEYS = ["buildings_with_a_citation", "buildings_with_a_citation_per_1000_rental_units", "citations",
                "citations_per_1000_rental_units", "rental_units"]
    CIT_PARA = ("When a city inspector confirms a violation of the State Sanitary Code, it becomes "
                "a citation. This shows how many rental buildings in the district had at least one citation in 2025, and "
                "how many citations there were in all, both also per 1,000 rental units, with Boston alongside. City data "
                "doesn't say whether an inspection started with a tenant's complaint or a routine visit, so citations "
                "partly depend on who calls, too. The rental buildings table above counts citations from 2023 and 2024 "
                "instead, so the two won't match.")
    # The earlier last sentence (T13o, held, then dropped in T13p), in pieces so no file holds it.
    CIT_OLD_LAST = "so its num" + "bers are larger"
    # The coordinator's earlier caption (T13o), replaced by hers in T13q, in pieces.
    CIT_OLD_CAPTION = "rental units they are div" + "ided by"

    def cit_section(self, p):
        return re.search(r'<section class="cit-sec".*?</section>', p, re.S).group(0)

    def test_citations_figures(self):
        """CT1: the figures, exact rounding, the complaints section's main-count denominator."""
        d = committed()
        cit = d["citations_2025"]
        self.assertEqual(list(cit), AREAS + ["boston"])
        main = d["counts"][0]
        for n, want in self.CIT_EXPECTED.items():
            v = cit["boston" if n == 0 else "district_%d" % n]
            self.assertEqual(list(v), self.CIT_KEYS)
            self.assertEqual(tuple(v[k] for k in self.CIT_KEYS), want)
            units = main["boston"]["rental_units"] if n == 0 else main["districts"][n - 1]["rental_units"]
            self.assertEqual(v["rental_units"], units)
            self.assertEqual(v["buildings_with_a_citation_per_1000_rental_units"],
                             ex.rate_half_up(v["buildings_with_a_citation"], units))
            self.assertEqual(v["citations_per_1000_rental_units"], ex.rate_half_up(v["citations"], units))
        for c, u, want in ((1, 8000, "0.13"), (1, 400000, "0.00"), (1, 200000, "0.01"), (3, 1000, "3.00"),
                           (1, 3, "333.33"), (2, 3, "666.67"), (5, 2000000, "0.00"), (1, 199999, "0.01")):
            self.assertEqual(ex.rate_half_up(c, u), want, (c, u))
        for n, (b, br, c, cr, u) in self.CIT_EXPECTED.items():
            if n:
                s = self.cit_section(self.on["%d/index.html" % n])
                self.assertIn('<td class="n" headers="cit-d cit-b">%s</td><td class="n" headers="cit-d cit-b cit-b-rate">%s</td>'
                              '<td class="n" headers="cit-d cit-c">%s</td><td class="n" headers="cit-d cit-c cit-c-rate">%s</td>'
                              '<td class="n" headers="cit-d cit-u">%s</td>' % (bd.n0(b), br, bd.n0(c), cr, bd.n0(u)), s)

    def test_citations_export_checks(self):
        """CT1 and CT6 on made-up data: a wrong rate or denominator is refused; under 20 keeps no rate."""
        with tempfile.TemporaryDirectory() as tmp:
            run, bdir, pdir, cdir = (os.path.join(tmp, x) for x in ("run", "bld", "pts", "cit"))
            for x in (run, bdir, pdir, cdir):
                os.makedirs(x)
            pins, bpins = make_run(run, bdir)
            ppins = write_points(pdir, made_up_points())

            def export(doc):
                return ex.build_districts(run, bdir, pins, bpins, "2001-02-03", "2001-02-04", MADE_UP_WITHHELD,
                                          MADE_UP_SMALL, pdir, ppins, cdir, write_citations(cdir, doc))
            data = export(made_up_citations())
            text = ex.dump(data["citations_2025"])
            for never in ("NEVER-READ", "by_type", "what", "rounding"):
                self.assertNotIn(never, text)
            doc = made_up_citations()
            doc["areas"]["District 3"]["citations_per_1000_rental_units"] = "999.99"
            with self.assertRaisesRegex(ex.Refused, "rounded half up"):
                export(doc)
            doc = made_up_citations()
            doc["areas"]["Boston"]["rental_units"] += 1
            with self.assertRaisesRegex(ex.Refused, "main count"):
                export(doc)
            doc = made_up_citations()
            del doc["areas"]["District 9"]
            with self.assertRaisesRegex(ex.Refused, "nine districts and Boston"):
                export(doc)
            doc = made_up_citations()
            doc["areas"]["District 2"]["buildings_with_a_citation"] = 19
            v = export(doc)["citations_2025"]["district_2"]
            self.assertEqual(list(v), ["buildings_with_a_citation", "citations", "citations_per_1000_rental_units",
                                       "rental_units"])
        # the page refuses a count under 20, with or without a rate (it has no words for one)
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        for with_rate in (True, False):
            d = committed()
            v = d["citations_2025"]["district_7"]
            v["citations"] = 19
            if not with_rate:
                del v["citations_per_1000_rental_units"]
            with self.assertRaisesRegex(ValueError, "under 20"):
                bd.render_district(d, blocks, 7)

    def test_citations_copy(self):
        """CT2: the paragraph word for word; the held sentence nowhere; the earlier third sentence nowhere."""
        old = "by ty" + "pe, and how concentrated they are among owners"
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                flat = " ".join(_html.unescape(text_of(p)).split())
                self.assertNotIn(self.CIT_OLD_LAST, p, rel)
                self.assertNotIn("citations-held", p, rel)
                self.assertNotIn(old, flat, rel)
                if rel[0].isdigit():
                    s = self.cit_section(p)
                    self.assertEqual(flat.count(self.CIT_PARA), 1, rel)
                    self.assertIn('<h2 id="citations">Inspector citations</h2>', s)
                    self.assertIn('<p class="why">%s</p>' % _html.escape(self.CIT_PARA, quote=False), s)
                    self.assertNotIn("<strong>", s)
                    self.assertEqual(_html.unescape(text_of(s)).count("Inspector citations"), 1)  # the heading only
                    n = int(rel.split("/")[0])
                    cap = ("District %d and Boston, calendar year 2025. Rates use the main count of rental units, "
                           "the same one the complaints section starts on." % n)
                    self.assertIn('<caption id="citations-table-cap">%s</caption>' % cap, s)
                    self.assertEqual(p.count(cap), 1, rel)
                    self.assertNotIn(self.CIT_OLD_CAPTION, p, rel)
        self.assertFalse(hasattr(bd, "CITATION_NOTE_" + "ENABLED"))
        for dirpath, dirnames, files in os.walk(FOLDER):
            dirnames[:] = [x for x in dirnames if x != "__pycache__"]
            for name in files:
                with text_file(os.path.join(dirpath, name)) as f:
                    self.assertNotIn(old, f.read(), name)
        labels = bd.read_labels(os.path.join(FOLDER, bd.PROSE))
        for lab in ("Inspector citations", "Buildings with a citation", "Per 1,000 rental units", "Citations",
                    "Rental units", "Area", "Boston", "District {n}"):
            self.assertIn(lab, labels)
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        self.assertTrue(blocks["citations-caption"]["source"].startswith("her words of 2026-11-27 (T13q)"))
        self.assertEqual(blocks["citations-caption"]["kind"], "owner")
        for dirpath, dirnames, files in os.walk(FOLDER):
            dirnames[:] = [x for x in dirnames if x != "__pycache__"]
            for name in files:
                with text_file(os.path.join(dirpath, name)) as f:
                    self.assertNotIn(self.CIT_OLD_CAPTION, f.read(), name)
        # the same caption in both views of the count switch
        for n in range(1, 10):
            caps = [re.search(r"<caption id=\"citations-table-cap\">.*?</caption>", pages["%d/index.html" % n]).group(0)
                    for pages in (self.on, self.off)]
            self.assertEqual(caps[0], caps[1])
            self.assertNotIn("data-view", caps[0])
        self.assertNotIn("citations-held", blocks)
        self.assertEqual(blocks["citations-intro"]["text"], self.CIT_PARA)
        self.assertTrue(blocks["citations-intro"]["source"].startswith("her words of 2026-11-27 (T13p)"))

    def test_citations_order(self):
        """CT3: buildings with a citation before citations; the district, then Boston; after the
        housing-age comparison, before the ordinance points; headers tie each rate to its count."""
        for pages in (self.on, self.off):
            for n in range(1, 10):
                p = pages["%d/index.html" % n]
                s = self.cit_section(p)
                heads = re.findall(r"<th scope=\"col\"[^>]*>(.*?)</th>", s)
                self.assertEqual(heads, ["Area", "Buildings with a citation", "Per 1,000 rental units", "Citations",
                                         "Per 1,000 rental units", "Rental units"])
                self.assertIn('id="cit-b-rate" headers="cit-b"', s)
                self.assertIn('id="cit-c-rate" headers="cit-c"', s)
                self.assertEqual(re.findall(r'<th scope="row" id="[a-z-]+">(.*?)</th>', s), ["District %d" % n, "Boston"])
                self.assertLess(p.index('<div class="age-cmp">'), p.index('<section class="cit-sec"'))
                self.assertLess(p.index('</section>', p.index('<section class="age-sec"')), p.index('<section class="cit-sec"'))
                self.assertLess(p.index('<section class="cit-sec"'), p.index('<section class="points-sec"'))

    def test_citations_stays_out(self):
        """CT4 and CT5: totals only; nothing by type, owner, date or ward; no wider-count figures."""
        d = committed()
        for v in d["citations_2025"].values():
            self.assertTrue(set(v) <= set(self.CIT_KEYS))
        for pages in (self.on, self.off):
            for n in range(1, 10):
                s = self.cit_section(pages["%d/index.html" % n])
                low = " ".join(_html.unescape(text_of(s)).split())
                self.assertEqual(low.count(self.CIT_PARA), 1)
                # her paragraph names 2023 and 2024 (the rental buildings table's years, T13p); outside it, nothing may
                low = low.replace(self.CIT_PARA, " ").lower()
                for w in ("type", "owner", "ward", "2023", "2024", "wider", "estimate"):
                    self.assertNotIn(w, low.replace("main count only", ""), (n, w))
                self.assertNotIn("data-age", s)
                self.assertEqual(len(re.findall(r"<tr", s)), 3)
        # the switch shows one line in the wider view and changes no figure
        on, off = self.cit_section(self.on["7/index.html"]), self.cit_section(self.off["7/index.html"])
        self.assertEqual(on.replace('<p class="main-only" data-view="wider" hidden>%s</p>' % MAIN_ONLY, ""), off)
        self.assertEqual(on.count("data-view"), 1)
        # ward views are the same page: no ward anchor, row or figure in this part
        self.assertNotIn("ward-", on)

    # ------------------------------------------------ ordinance points (2026-11-26)

    def section(self, p):
        return re.search(r'<section class="points-sec".*?</section>', p, re.S).group(0)

    def test_points_copy_exact(self):
        for pages in (self.on, self.off):
            for n in range(1, 10):
                p = pages["%d/index.html" % n]
                s = self.section(p)
                flat = " ".join(_html.unescape(text_of(s)).split())
                # T13x: under the wider count her line comes straight after the heading
                same = SAME_BOTH_LINE if pages is self.on else ""
                self.assertTrue(s.startswith('<section class="points-sec" aria-labelledby="points">'
                                             '<h2 id="points">%s</h2>\n%s<p class="points-label">%s</p>'
                                             % (POINTS_HEADING, same, POINTS_LABEL)))
                s = s.replace(same, "", 1) if same else s  # the section otherwise holds no view-specific part
                lead = POINTS_INTRO[:POINTS_INTRO.index(" using public data.") + len(" using public data.")]
                self.assertIn('<p class="why"><strong>%s</strong> ' % lead, s)
                for text in [POINTS_LABEL, POINTS_INTRO, POINTS_CAPTION_LINE, POINTS_UNSEEN] + POINTS_UNDER:
                    self.assertEqual(flat.count(text), 1, text)
                self.assertIn("<h3 id=\"points-src\">Where the points come from</h3>", s)
                self.assertNotIn("This part is shown for the main count only.", s)
                self.assertNotIn("data-view", s)
                # after housing age, before how to use this page
                self.assertLess(p.index('<section class="age-sec"'), p.index('<section class="points-sec"'))
                self.assertLess(p.index('<section class="points-sec"'), p.index('<section class="how-sec"'))

    def test_points_same_for_both_counts(self):
        """T13x: her line, exact, once per district page, in the ordinance section straight after its
        heading, wider count only; the same element, class and attributes as the other four parts'
        lines, which stay as they were."""
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        self.assertEqual(blocks["same-both-points"]["text"], SAME_BOTH)
        self.assertEqual(blocks["same-both-points"]["kind"], "owner")
        self.assertTrue(blocks["same-both-points"]["source"].startswith("the owner's words of 2026-11-28 (T13x)"))
        self.assertIn("same-both-points", bd.WIDER_ONLY_BLOCKS)
        for k in ("main-only-complaints", "main-only-buildings", "main-only-age"):
            self.assertEqual(blocks[k]["text"], "This part is shown for the main count only.")
        heading = '<h2 id="points">%s</h2>\n' % POINTS_HEADING
        for n in range(1, 10):
            p = self.on["%d/index.html" % n]
            self.assertEqual(p.count(SAME_BOTH), 1, n)
            self.assertEqual(p.count(heading + SAME_BOTH_LINE), 1, n)
            self.assertIn(SAME_BOTH_LINE, self.section(p), n)
            self.assertEqual(p.count(MAIN_ONLY_LINE), 4, n)  # the other four, unchanged
            # the other four sit straight after their parts' headings in the same way (housing age: its h2)
            for h in ('<h2 id="buildings">Rental buildings</h2>\n', '<h2 id="age">Housing age</h2>\n',
                      '<h2 id="citations">Inspector citations</h2>\n'):
                self.assertEqual(p.count(h + MAIN_ONLY_LINE), 1, (n, h))
            # wider count only: shown by the script only in the wider view, like the others
            self.assertNotIn(SAME_BOTH, self.off["%d/index.html" % n], n)
        # dropping or rewording it fails
        p = self.on["7/index.html"]
        for bad in (p.replace(SAME_BOTH_LINE, ""), p.replace(SAME_BOTH, "This part is the same for both views.")):
            self.assertNotEqual(bad, p)
            self.assertNotEqual(bad.count(heading + SAME_BOTH_LINE), 1)

    def test_points_unseen_lead_in(self):
        """T13y: the last paragraph's first sentence is a bold lead-in (<strong> at the start, as the
        other parts' lead-ins), her words unchanged; dropping the bold or changing a word fails."""
        self.assertEqual(bd.UNSEEN_LEAD, "What we can't see.")
        self.assertTrue(POINTS_UNSEEN.startswith(bd.UNSEEN_LEAD + " "))
        para = '<p class="points-unseen"><strong>%s</strong>%s</p>' % (bd.UNSEEN_LEAD, POINTS_UNSEEN[len(bd.UNSEEN_LEAD):])
        frags = fragments()
        self.assertIn(para, frags)
        for pages in (self.on, self.off):
            for n in range(1, 10):
                p = pages["%d/index.html" % n]
                self.assertEqual(p.count(para), 1, n)
                self.assertIn(para, self.section(p), n)
                self.assertIn(POINTS_UNSEEN, " ".join(_html.unescape(text_of(p)).split()), n)
        p = self.on["7/index.html"]
        plain = '<p class="points-unseen">%s</p>' % POINTS_UNSEEN
        for bad in (p.replace(para, plain),                                            # bold dropped
                    p.replace(para, para.replace("can't see", "cannot see")),          # a word changed
                    p.replace(para, para.replace("</strong> Two kinds", " Two kinds</strong>"))):  # lead-in moved
            self.assertNotEqual(bad, p)
            with self.assertRaises(ValueError):
                bd.check_held_terms(bad, frags)
        with self.assertRaises(ValueError):
            bd.unseen_paragraph("We can't see. Two kinds")

    def test_unseen_lead_in_only_in_its_own_paragraph(self):
        """T13ab: "What we can't see." is not a label. The label check takes it only at the start of its
        own paragraph, read with the rest of that paragraph as block points-unseen; the same words
        anywhere else, bold or not, are refused."""
        labels = bd.read_labels(os.path.join(FOLDER, bd.PROSE))
        self.assertNotIn(bd.UNSEEN_LEAD, labels)
        d = committed()
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        para_open = '<p class="points-unseen"><strong>%s</strong>' % bd.UNSEEN_LEAD
        plants = (
            lambda p: p.replace("</main>", "<p><strong>%s</strong></p>\n</main>" % bd.UNSEEN_LEAD, 1),
            lambda p: p.replace("</main>", "<p>%s</p>\n</main>" % bd.UNSEEN_LEAD, 1),
            lambda p: p.replace("</main>", "<h3>%s</h3>\n</main>" % bd.UNSEEN_LEAD, 1),
            # the whole paragraph again, but not as its own paragraph (another class)
            lambda p: p.replace("</main>", re.search(r'<p class="points-unseen">.*?</p>', p).group(0)
                                .replace('class="points-unseen"', 'class="points-label"') + "\n</main>", 1),
            # its own paragraph with the rest of the words gone
            lambda p: re.sub(r'(<p class="points-unseen"><strong>[^<]*</strong>)[^<]*</p>', r"\1</p>", p, count=1),
        )
        original = bd.checked
        try:
            seen = []
            bd.checked = lambda page, prose, lab: seen.append(page) or original(page, prose, lab)
            bd.render_district(d, blocks, 7, True, labels)  # the built page passes as is
            self.assertEqual(seen[0].count(para_open), 1)
            for plant in plants:
                bd.checked = lambda page, prose, lab, plant=plant: original(plant(page), prose, lab)
                with self.assertRaisesRegex(ValueError, "not listed in prose-districts.md"):
                    bd.render_district(d, blocks, 7, True, labels)
        finally:
            bd.checked = original

    def test_own_district_row_bold_on_screen_and_in_print(self):
        """T13ab: in the before-1920 comparison the page's own district row (class cur) is bold, 600, on
        screen and in print alike: the screen rule sets it and no print rule changes the weight; every
        other row keeps the table's weights. Fails if the bold is removed."""
        rule = ".age-cmp-box tr.cur th,.age-cmp-box tr.cur td{background:var(--paper);font-weight:600}"

        def check(css):
            screen, prnt = css.split("@media print{", 1)
            self.assertEqual(screen.count(rule), 1)
            self.assertNotIn("font-weight", prnt)
            self.assertEqual(re.findall(r"tr\.cur[^{]*\{[^}]*font-weight:(\d+)", screen), ["600"])
        check(bd.AGE_CMP_CSS)
        for pages in (self.on, self.off):
            for n in range(1, 10):
                p = pages["%d/index.html" % n]
                self.assertEqual(p.count(bd.AGE_CMP_CSS), 1, n)
                t = re.search(r'<table id="age-before-1920">.*?</table>', p, re.S).group(0)
                cur = re.findall(r'<tr class="cur" aria-current="true"><th scope="row">([^<]*)</th>', t)
                self.assertEqual(cur, ["District %d" % n], n)
                self.assertEqual(t.count('class="cur"'), 1, n)
        for undone in (bd.AGE_CMP_CSS.replace(";font-weight:600}", "}"), bd.AGE_CMP_CSS.replace(rule, "")):
            with self.assertRaises(AssertionError):
                check(undone)

    def test_points_table_cells(self):
        p = self.on["4/index.html"]
        t = re.search(r'<table id="points-table">.*?</table>', p, re.S).group(0)
        self.assertEqual([_html.unescape(x) for x in re.findall(r'<th scope="col">(.*?)</th>', t)],
                         ["Kind of point", "Points", "Can we check it?"])
        rows = re.findall(r'<tr><th scope="row">(.*?)</th><td>(.*?)</td><td>(.*?)</td></tr>', t)
        self.assertEqual([tuple(_html.unescape(c) for c in r) for r in rows], POINTS_TABLE)
        self.assertEqual(_html.unescape(re.search(r"<caption[^>]*>(.*?)</caption>", t).group(1)),
                         "The kinds of points in the proposed ordinance, how many points each gives, and whether "
                         "public data can check it.")

    def test_points_district_sentence(self):
        d = committed()["ordinance_points"]["owners_with_at_least_one_point"]
        self.assertEqual({n: d["district_%d" % n] for n in range(1, 10)}, POINTS_COUNTS)
        for pages in (self.on, self.off):
            for n, c in POINTS_COUNTS.items():
                s = self.section(pages["%d/index.html" % n])
                self.assertIn('<p class="points-district">In District %d, %d owners have at least one point.</p>\n'
                              '<p class="points-cap">%s</p>' % (n, c, POINTS_CAPTION_LINE), s)
                self.assertEqual(len(re.findall(r"owners have at least one point", s)), 1)

    def test_points_district_caption_line(self):
        """T13w: the caption under the district sentence is the two sentences, exactly, as one line
        (one paragraph) on every district page and view; dropping or rewording her sentence fails.
        The Boston-wide caption is unchanged."""
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        self.assertEqual(blocks["points-district-caption"]["text"], POINTS_CAPTION)
        self.assertEqual(blocks["points-district-fines"]["text"], POINTS_FINES)
        self.assertEqual(blocks["points-district-fines"]["kind"], "owner")
        self.assertTrue(blocks["points-district-fines"]["source"].startswith("the owner's words of 2026-11-28 (T13w)"))
        line = '<p class="points-cap">%s</p>\n' % _html.escape(POINTS_CAPTION_LINE, quote=False)
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                if not rel[0].isdigit():
                    self.assertNotIn(POINTS_FINES, p, rel)
                    continue
                self.assertEqual(p.count(line), 1, rel)
                self.assertEqual(p.count(POINTS_FINES), 1, rel)
                caps = re.findall(r'<p class="points-cap">(.*?)</p>', self.section(p))
                self.assertIn(_html.escape(POINTS_CAPTION_LINE, quote=False), caps, rel)
                self.assertIn('<caption id="points-sources-cap">Boston as a whole: how many owners have points from each '
                              'source. Fines are added up per owner.</caption>', p, rel)
        # the build refuses the page if her sentence is dropped or reworded in the prose list
        for bad in ("", "Fines are added up across all of an owner's buildings."):
            b2 = dict(blocks, **{"points-district-fines": dict(blocks["points-district-fines"], text=bad)})
            if not bad:
                b2.pop("points-district-fines")
            with self.assertRaises((KeyError, ValueError, AssertionError)):
                page = bd.render_district(committed(), b2, 7)
                self.assertEqual(page.count(line), 1)

    def test_points_sources_table_and_switch(self):
        s = self.section(self.on["7/index.html"])
        t = re.search(r'<table id="points-sources">.*?</table>', s, re.S).group(0)
        self.assertEqual(_html.unescape(re.search(r"<caption[^>]*>(.*?)</caption>", t).group(1)),
                         "Boston as a whole: how many owners have points from each source. Fines are added up per owner.")
        self.assertIn('<th scope="col">Source</th><th scope="col" class="n" data-pts="all">All tickets</th>'
                      '<th scope="col" class="n" data-pts="without">Without trash and snow tickets</th>', t)
        self.assertIn('<tr><th scope="row">Problem Properties list</th><td class="n" data-pts="all">fewer than 5 owners</td>'
                      '<td class="n" data-pts="without">fewer than 5 owners</td></tr>', t)
        self.assertIn('<tr><th scope="row">Unpaid fines over $1,000</th><td class="n" data-pts="all">247 owners</td>'
                      '<td class="n" data-pts="without">70 owners</td></tr>', t)
        self.assertEqual(len(re.findall(r"<tr>", t)), 3)
        # the switch: built like the others, hidden until the script runs; the script shows one column
        self.assertIn('<div class="switch-row" id="pts-switch-row" hidden><span id="pts-lab-a">All tickets</span>'
                      '<button type="button" class="switch" id="pts-switch" role="switch" aria-checked="false" '
                      'aria-labelledby="pts-lab-w"><span class="knob"></span></button>'
                      '<span id="pts-lab-w">Without trash and snow tickets</span></div>', s)
        self.assertIn(bd.SCRIPT_POINTS, self.on["7/index.html"])
        self.assertIn(bd.SCRIPT_POINTS, self.off["7/index.html"])
        self.assertIn("pv('all');pr.hidden=false;", bd.SCRIPT_POINTS)
        self.assertIn("pv(w?'without':'all')", bd.SCRIPT_POINTS)
        d = committed()["ordinance_points"]["point_sources"]
        self.assertEqual(d, {"all_tickets": {"problem_properties_list": {"shown": "fewer than 5"}, "unpaid_fines_over_1000": 247},
                             "without_trash_and_snow": {"problem_properties_list": {"shown": "fewer than 5"},
                                                        "unpaid_fines_over_1000": 70}})

    def test_points_scripts_off_and_print(self):
        s = self.section(self.on["7/index.html"])
        # scripts off: no cell carries hidden, so both columns show; the switch row stays hidden
        self.assertNotRegex(s, r'data-pts="[a-z]+" hidden')
        self.assertEqual(s.count('data-pts="all"'), 3)
        self.assertEqual(s.count('data-pts="without"'), 3)
        css = bd.POINTS_CSS
        self.assertIn("@media print{.points-sec{order:5;break-inside:avoid}", css)
        self.assertIn(".points-src th[data-pts][hidden],.points-src td[data-pts][hidden]{display:table-cell!important}", css)
        for size in re.findall(r"font-size:([0-9.]+)pt", css.split("@media print{", 1)[1]):
            self.assertGreaterEqual(float(size), 9)
        self.assertIn(css, self.on["7/index.html"])
        self.assertNotIn("points-", self.on["how-to-use.html"])
        self.assertNotIn("points-", self.on["index.html"])

    def test_points_build_refuses_a_small_owner_count(self):
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        d = committed()
        d["ordinance_points"]["owners_with_at_least_one_point"]["district_7"] = 3
        with self.assertRaisesRegex(ValueError, "fewer than 5"):
            bd.render_district(d, blocks, 7)

    def test_points_old_wordings_absent(self):
        olds = ("entirely through " + "trash and snow tickets", "Unpaid fines of " + "$1,000 to $10,000")
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                for o in olds:
                    self.assertNotIn(o, _html.unescape(p), rel)
        for dirpath, dirnames, files in os.walk(FOLDER):
            dirnames[:] = [x for x in dirnames if x != "__pycache__"]
            for name in files:
                with text_file(os.path.join(dirpath, name)) as f:
                    text = f.read()
                for o in olds:
                    self.assertNotIn(o, text, name)

    def test_held_terms_only_in_the_approved_copy(self):
        frags = fragments()
        self.assertEqual(len(frags), 9)  # T13r: her page-1 foot line is the eighth; T13s: her how-to step 2 the ninth
        self.assertEqual(how_fragments(), ["<li>%s</li>" % _html.escape(HOW_2, quote=False)])
        self.assertIn(how_fragments()[0], frags)
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                if rel[0].isdigit():
                    for f in frags:
                        self.assertEqual(p.count(f), 1, (rel, f))
                    bd.check_held_terms(p, frags)  # passes as built
                if rel == "how-to-use.html":
                    bd.check_held_terms(p, how_fragments())  # passes as built
                rest = strip_fragments(p) if rel[0].isdigit() else strip_how(p) if rel == "how-to-use.html" else p
                rest = re.sub(r"[0-9a-f]{40,64}|'sha256-[A-Za-z0-9+/=]+'", " ", rest)
                self.assertIsNone(bd.HELD_TERMS_RE.search(rest), rel)
        p = self.on["7/index.html"]
        word = {"d": "Doc" + "ket", "y": "19" + "58", "c": "cou" + "rt"}
        planted = [
            p.replace("<h3 id=\"wards\">", "<h3 id=\"wards\">%s " % word["d"]),           # outside the section
            p.replace("<h3 id=\"points-src\">", "<h3 id=\"points-src\">%s " % word["y"]),  # inside it, off the copy
            p.replace('<p class="points-cap">', '<p class="points-cap">The %s ' % word["c"]),
            p.replace('<p class="points-cap">', '<p class="points-cap">38 %s cases. ' % word["c"]),  # a number by it
            p.replace("</main>", '<p hidden>%s</p></main>' % word["c"].upper()),
            p.replace('id="points-src"', 'id="%s-src"' % word["c"]),                     # in an attribute
            p.replace("Yes</td>", "Yes, %s</td>" % word["c"]),                           # inside a table cell
            p.replace('<p class="note">The counts', '<p class="note">The counts', 1).replace(frags[2], frags[2] * 2),
        ]
        # T13r: her page-1 foot line, with one word changed, fails (on the page and in the source)
        foot = '<p class="print-only">%s</p>' % bd.P1_FOOT
        planted.append(p.replace(foot, foot.replace("inspector", "the")))
        planted.append(p.replace(foot, foot.replace("including", "with")))
        # T13s: her how-to step 2, with one word changed, fails on a district page and in the how-to file
        step = how_fragments()[0]
        one_word = [step.replace("inspector", "the"), step.replace("rental", "all"), step.replace("main", "first"),
                    step.replace("and ", "", 1)]
        for changed in one_word:
            self.assertNotEqual(changed, step)
            planted.append(p.replace(step, changed))
        planted.append(p.replace(step, step * 2))  # repeated
        for i, bad in enumerate(planted):
            self.assertNotEqual(bad, p, i)
            with self.assertRaises(ValueError, msg=i):
                bd.check_held_terms(bad, frags)
        how = self.on["how-to-use.html"]
        for i, bad in enumerate([how.replace(step, c) for c in one_word] + [how.replace(step, step * 2),
                                 how.replace("</main>", "<p>%s</p></main>" % word["d"])]):
            self.assertNotEqual(bad, how, i)
            with self.assertRaises(ValueError, msg=("how-to", i)):
                bd.check_held_terms(bad, how_fragments())
        # each other banned word still fails on a district page, in the section as elsewhere
        for w in BANNED:
            bad = p.replace('<p class="points-cap">', '<p class="points-cap">%s ' % w)
            self.assertIsNotNone(re.search(r"\b%ss?\b" % re.escape(w), text_of(strip_fragments(bad)).lower()), w)

    def test_held_words_in_source_files_only_on_the_allow_list(self):
        for rel in held_words.SOURCE_FILES:
            with open(os.path.join(FOLDER, rel), encoding="utf-8") as f:
                held_words.check_source(rel, f.read())
        self.assertEqual(sorted(held_words.ALLOW), sorted(held_words.SOURCE_FILES))

    def test_held_words_planted_in_source_files_fail(self):
        d, y, c = held_words.WORDS["{D}"], held_words.WORDS["{Y}"], held_words.WORDS["{C}"]
        texts = {}
        for rel in held_words.SOURCE_FILES:
            with open(os.path.join(FOLDER, rel), encoding="utf-8") as f:
                texts[rel] = f.read()
        planted = [
            ("README-districts.md", "\n%s %s\n" % (d, y)),
            ("README-districts.md", "\nSee the %s line.\n" % c),
            ("README-districts.md", "\n%s\n" % y),
            ("prose-districts.md", "\nSource: the brief's %s %s part.\n" % (d, y)),
            ("prose-districts.md", "\n> The %s figures: 38 cases.\n" % c),
            ("build_districts.py", "\n# %s\n" % c.upper()),
            ("export_districts.py", '\nX = "%s"\n' % d.lower()),
            (os.path.join("data", "districts.json"), '\n"%s": 1\n' % y),
            (os.path.join("tests", "test_districts.py"), "\n# %s %s\n" % (d, y)),
        ]
        for rel, extra in planted:
            with self.assertRaises(ValueError, msg=(rel, extra)):
                held_words.check_source(rel, texts[rel] + extra)
        # T13r: a one-word change to her page-1 foot line in the source fails
        # T13s: a one-word change to her how-to step 2 in the source fails
        step = "Scroll down for complaints, rental buildings, housing age, inspector citations, and"
        self.assertEqual(texts["prose-districts.md"].count(step), 1)
        for changed in ("Scroll down for complaints, rental buildings, housing age, the citations, and",
                        "Scroll down to complaints, rental buildings, housing age, inspector citations, and"):
            with self.assertRaises(ValueError, msg=changed):
                held_words.check_source("prose-districts.md", texts["prose-districts.md"].replace(step, changed))
        for old, new in (("including", "with"), ("2 and 3", "2 to 3")):
            with self.assertRaises(ValueError, msg=old):
                held_words.check_source("build_districts.py", texts["build_districts.py"].replace(
                    'and 3, including inspector', 'and 3, including inspector'.replace(old, new) if old != "2 and 3"
                    else 'to 3, including inspector'))
        # an approved line repeated is one occurrence too many
        line = held_words.allowed("prose-districts.md")[0]
        with self.assertRaises(ValueError):
            held_words.check_source("prose-districts.md", texts["prose-districts.md"] + "\n" + line + "\n")
        # the list is exact: taking out any one entry fails
        for rel, entries in held_words.ALLOW.items():
            for i in range(len(entries)):
                short = dict(held_words.ALLOW, **{rel: entries[:i] + entries[i + 1:]})
                with self.assertRaises(ValueError, msg=(rel, i)):
                    held_words.check_source(rel, texts[rel], short)
        # a year inside a longer run of digits (a decimal in the data file) is not the word
        self.assertEqual(held_words.held_lines('"x": 57.0961958561,\n"h": "ab%sfe"' % y), [])

    # The built HTML files under dist/districts (T16): build_districts.py's twelve pages, build_trash.py's two and
    # build_views.py's three views and nine one-pagers. The dashboard CI job builds all three before the tests.
    BUILT_HTML = sorted(["index.html", "how-to-use.html", "how-we-counted.html"]
                        + ["%d/index.html" % n for n in range(1, 10)]
                        + ["trash-and-snow.html", "what-the-list-would-count.html"]
                        + ["ward-map.html", "complaint-types.html", "heat-by-month.html"]
                        + ["%d/one-pager.html" % n for n in range(1, 10)])

    def check_built_file(self, path):
        """A district page must hold every approved fragment once; a one-pager only the points heading (the brief
        of 2026-12-04: the approved by-district sentence under its heading); the how-to file her step 2; any other
        page none. A held-back word anywhere else fails."""
        with open(path, encoding="utf-8") as f:
            page = f.read()
        district = re.match(r"^\d+$", os.path.basename(os.path.dirname(path))) is not None
        name = os.path.basename(path)
        if district and name not in ("index.html", "one-pager.html"):
            raise ValueError("an unexpected file in a district folder: " + name)
        if district and name == "one-pager.html":
            heading = [f for f in fragments() if f.startswith('<h2 id="points">')]
            self.assertEqual(len(heading), 1)
            bd.check_held_terms(page, heading)
            return
        bd.check_held_terms(page, fragments() if district else how_fragments() if name == "how-to-use.html"
                            else front_fragments() if name == "index.html" else [])  # T17: her picker sentence

    def test_held_words_in_the_built_files_on_disk(self):
        """The pages under dist/districts as they are on disk, so a hand edit after the build fails."""
        root = os.path.join(FOLDER, bd.OUT_DIR)
        if not os.path.isdir(root):
            self.skipTest("dist/districts not built")
        seen = []
        for dirpath, dirnames, files in os.walk(root):
            for name in files:
                if name.endswith(".html"):
                    self.check_built_file(os.path.join(dirpath, name))
                    seen.append(os.path.relpath(os.path.join(dirpath, name), root).replace(os.sep, "/"))
        self.assertEqual(sorted(seen), self.BUILT_HTML)
        self.assertEqual(len(seen), 26)
        # a hand edit to a built page fails the same check
        d, c = held_words.WORDS["{D}"], held_words.WORDS["{C}"]
        with tempfile.TemporaryDirectory() as tmp:
            for n, edit in ((7, lambda p: p.replace("<h3 id=\"wards\">", "<h3 id=\"wards\">%s " % d)),
                            (4, lambda p: p.replace("</main>", "<p>Two %s cases.</p></main>" % c))):
                with open(os.path.join(root, str(n), "index.html"), encoding="utf-8") as f:
                    page = f.read()
                os.makedirs(os.path.join(tmp, str(n)))
                path = os.path.join(tmp, str(n), "index.html")
                with open(path, "w", encoding="utf-8") as f:
                    f.write(edit(page))
                with self.assertRaises(ValueError):
                    self.check_built_file(path)
            with open(os.path.join(root, "how-to-use.html"), encoding="utf-8") as f:
                how = f.read()
            step = how_fragments()[0]
            path = os.path.join(tmp, "how-to-use.html")
            for bad in ("<p>%s</p>" % c, how.replace("</main>", "<p>%s</p></main>" % c),
                        how.replace(step, step.replace("inspector", "the"))):
                self.assertNotEqual(bad, how)
                with open(path, "w", encoding="utf-8") as f:
                    f.write(bad)
                with self.assertRaises(ValueError):
                    self.check_built_file(path)
            with open(path, "w", encoding="utf-8") as f:
                f.write(how)
            self.check_built_file(path)  # the page as built passes
            # a one-pager passes with its points heading, and fails with a held-back word anywhere else, with the
            # heading gone, or with a district page's other fragments
            with open(os.path.join(root, "7", "one-pager.html"), encoding="utf-8") as f:
                one = f.read()
            heading = [f for f in fragments() if f.startswith('<h2 id="points">')][0]
            other = next(f for f in fragments() if not f.startswith('<h2 id="points">'))
            os.makedirs(os.path.join(tmp, "7"), exist_ok=True)
            path = os.path.join(tmp, "7", "one-pager.html")
            for bad in (one.replace("</main>", "<p>%s</p></main>" % c), one.replace(heading, "<h2>x</h2>"),
                        one.replace("</main>", other + "</main>")):
                self.assertNotEqual(bad, one)
                with open(path, "w", encoding="utf-8") as f:
                    f.write(bad)
                with self.assertRaises((ValueError, AssertionError)):
                    self.check_built_file(path)
            with open(path, "w", encoding="utf-8") as f:
                f.write(one)
            self.check_built_file(path)
            # a view with any held-back word fails; a stray file in a district folder fails
            with open(os.path.join(root, "ward-map.html"), encoding="utf-8") as f:
                view = f.read()
            path = os.path.join(tmp, "ward-map.html")
            for bad in (view.replace("</main>", "<p>%s</p></main>" % d), view.replace("</main>", heading + "</main>")):
                with open(path, "w", encoding="utf-8") as f:
                    f.write(bad)
                with self.assertRaises(ValueError):
                    self.check_built_file(path)
            path = os.path.join(tmp, "7", "extra.html")
            with open(path, "w", encoding="utf-8") as f:
                f.write(view)
            with self.assertRaises(ValueError):
                self.check_built_file(path)

    def test_held_words_in_freshly_built_pages(self):
        with tempfile.TemporaryDirectory() as tmp:
            for name in ("build_districts.py", "prose-districts.md"):
                shutil.copy(os.path.join(FOLDER, name), tmp)
            os.makedirs(os.path.join(tmp, "data"))
            shutil.copy(os.path.join(FOLDER, bd.DATA), os.path.join(tmp, "data"))
            shutil.copytree(os.path.join(FOLDER, bd.FONT_DIR), os.path.join(tmp, bd.FONT_DIR))
            out = bd.main(tmp)
            seen = 0
            for dirpath, dirnames, files in os.walk(out):
                for name in files:
                    if name.endswith(".html"):
                        self.check_built_file(os.path.join(dirpath, name))
                        seen += 1
                    else:  # the fonts and licence, byte for byte the pinned release files (T13z)
                        with open(os.path.join(dirpath, name), "rb") as f:
                            self.assertEqual(hashlib.sha256(f.read()).hexdigest(), bd.FONT_FILES[name], name)
            self.assertEqual(seen, 12)

    def test_housing_age_scripts_off_and_order(self):
        for pages in (self.on, self.off):
            p = pages["7/index.html"]
            self.assertIn('<div class="switch-row" id="age-switch-row" hidden>', p)
            self.assertIn('<figure class="age-chart" data-age="buildings">', p)
            self.assertIn('<figure class="age-chart" data-age="units" hidden>', p)
            self.assertIn('<div class="age-view" data-age="buildings">', p)
            self.assertIn('<div class="age-view" data-age="units" hidden>', p)
            self.assertLess(p.index('id="buildings"'), p.index('id="age"'))
            self.assertLess(p.index('id="age"'), p.index('id="how"'))
            svg = re.search(r'<figure class="age-chart" data-age="buildings">(<svg.*?</svg>)', p, re.S).group(1)
            self.assertEqual(svg.count('class="dis"'), 8)  # seven bars and the legend key
            self.assertEqual(svg.count('class="bos"'), 8)
        for w in ("old" + "est", "new" + "est"):
            self.assertNotIn(w, text_of(self.on["7/index.html"]).lower())
        self.assertIn("This part is shown for the main count only.</p>", self.on["7/index.html"].split('id="age"')[1][:300])
        self.assertNotIn("This part is shown", self.off["7/index.html"])

    # ------------------------------------------------ Inter carried with the pages (T13z, the owner's words of 2026-11-28)

    FONT_RULES = {
        "": ('@font-face{font-family:"Inter";font-style:normal;font-weight:100 900;font-display:swap;'
             'src:url("fonts/InterVariable.woff2") format("woff2")}'
             '@font-face{font-family:"Inter";font-style:italic;font-weight:100 900;font-display:swap;'
             'src:url("fonts/InterVariable-Italic.woff2") format("woff2")}'
             '@font-face{font-family:"Instrument Serif";font-style:normal;font-weight:400;font-display:swap;'
             'src:url("fonts/InstrumentSerif-Regular.woff2") format("woff2")}'),
    }
    FONT_RULES["../"] = FONT_RULES[""].replace('url("fonts/', 'url("../fonts/')
    SANS = '--sans:"Inter",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;'
    DISPLAY = '--display:"Instrument Serif",Georgia,"Times New Roman",serif}'

    def test_font_files_pinned_and_in_the_output(self):
        self.assertEqual(bd.FONT_FILES, {
            "InterVariable.woff2": "693b77d4f32ee9b8bfc995589b5fad5e99adf2832738661f5402f9978429a8e3",
            "InterVariable-Italic.woff2": "e564f652916db6c139570fefb9524a77c4d48f30c92928de9db19b6b5c7a262a",
            "LICENSE.txt": "262481e844521b326f5ecd053e59b98c8b2da78c8ee1bdbb6e8174305e54935a",
            "InstrumentSerif-Regular.woff2": "ca21b99b0d6b88a0dc34cebfe48104611e5c7f8f92746bed26c37aa470174322",
            "OFL.txt": "129ed7618959716959f2941fdd5b49e0ad6e6c1d78726761786a00253d865521"})
        sizes = {"InterVariable.woff2": 352240, "InterVariable-Italic.woff2": 387976, "LICENSE.txt": 4380,
                 "InstrumentSerif-Regular.woff2": 27440, "OFL.txt": 4405}
        for name, pin in bd.FONT_FILES.items():
            for where in (os.path.join(FOLDER, bd.FONT_DIR), os.path.join(FOLDER, bd.OUT_DIR, bd.FONT_DIR)):
                with open(os.path.join(where, name), "rb") as f:
                    raw = f.read()
                self.assertEqual(hashlib.sha256(raw).hexdigest(), pin, (where, name))
                self.assertEqual(len(raw), sizes[name], name)
        for lic in ("LICENSE.txt", "OFL.txt"):
            with open(os.path.join(FOLDER, bd.FONT_DIR, lic), encoding="utf-8") as f:
                self.assertIn("SIL OPEN FONT LICENSE Version 1.1", f.read())
        with open(os.path.join(FOLDER, bd.FONT_DIR, "README.md"), encoding="utf-8") as f:
            note = f.read()
        for s in ("Inter 4.1", "https://github.com/rsms/inter/releases/tag/v4.1", "2026-11-28", "SIL Open Font License 1.1",
                  "| Inter (`InterVariable.woff2`, `InterVariable-Italic.woff2`) | `LICENSE.txt` |",
                  "| Instrument Serif (`InstrumentSerif-Regular.woff2`) | `OFL.txt` |",
                  "https://github.com/Instrument/instrument-serif", "65c0ef225f386a3c7e87570a4aa9cc0262c2fd81",
                  "2026-11-29", "Version 1.000; ttfautohint (v1.8.4.7-5d5b);gftools[0.9.27]"):
            self.assertIn(s, note)
        for pin in bd.FONT_FILES.values():
            self.assertIn(pin, note)
        # a font file missing or changed: the build refuses
        for broken in ("missing", "changed"):
            with tempfile.TemporaryDirectory() as tmp:
                os.makedirs(os.path.join(tmp, "data"))
                shutil.copy(os.path.join(FOLDER, bd.DATA), os.path.join(tmp, "data"))
                shutil.copy(os.path.join(FOLDER, bd.PROSE), tmp)
                shutil.copytree(os.path.join(FOLDER, bd.FONT_DIR), os.path.join(tmp, bd.FONT_DIR))
                path = os.path.join(tmp, bd.FONT_DIR, "InterVariable-Italic.woff2")
                if broken == "missing":
                    os.remove(path)
                else:
                    with open(path, "ab") as f:
                        f.write(b"\0")
                with self.assertRaises((ValueError, OSError)):
                    bd.main(tmp)

    def test_font_rules_on_every_page(self):
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                base = "../" if rel[0].isdigit() else ""
                self.assertEqual(bd.font_css(base), self.FONT_RULES[base])
                # the font rules: their own <style> block, first in the head, once
                self.assertEqual(p.count("<style>%s</style>\n" % self.FONT_RULES[base]), 1, rel)
                self.assertEqual(p.count("@font-face"), 3, rel)
                self.assertLess(p.index("<style>%s</style>" % self.FONT_RULES[base]), p.index(":root{"), rel)
                # the files they name are the ones in the output, at that address from the page
                for name in ("InterVariable.woff2", "InterVariable-Italic.woff2", "InstrumentSerif-Regular.woff2"):
                    target = os.path.normpath(os.path.join(FOLDER, bd.OUT_DIR, os.path.dirname(rel), base, "fonts", name))
                    self.assertTrue(os.path.isfile(target), (rel, target))
                # the kept fallback: the system fonts after Inter
                self.assertEqual(main_css(p).count(self.SANS), 1, rel)
                # same-site fonts only, and no outside address anywhere on the page
                csp = re.search(r'Content-Security-Policy" content="([^"]*)"', p).group(1)
                self.assertIn("font-src &#x27;self&#x27;;", csp, rel)
                self.assertIn("default-src &#x27;none&#x27;", csp, rel)
                self.assertIsNone(re.search(r"(?i)https?:|//[a-z0-9.-]+\.[a-z]{2,}|fonts\.g|googleapis|gstatic", p), rel)
                self.assertNotIn("<link rel=\"stylesheet\"", p, rel)
                self.assertNotIn("@import", p, rel)
        # each fails if its subject is removed
        p = self.on["7/index.html"]
        self.assertNotEqual(p.replace("<style>%s</style>\n" % self.FONT_RULES["../"], "").count("@font-face"), 3)
        self.assertNotIn(self.SANS, main_css(p.replace(self.SANS, '--sans:"Inter",sans-serif;')))
        self.assertIsNotNone(re.search(r"(?i)https?:", p.replace('url("../fonts/', 'url("https://fonts.example/')))

    def test_inter_on_screen_only(self):
        """Her words of 2026-11-29 (T13z): Inter on screen only, printouts in the computer's own font.
        The screen font list names Inter first; no print rule names Inter, and the main print block
        redefines the list without it, so a computer with Inter installed still prints in its own font."""
        def check(p, rel):
            css = main_css(p)
            screen = css.split("@media print{", 1)[0]
            self.assertEqual(screen.count(self.SANS), 1, rel)
            self.assertTrue(css.count(PRINT_SANS) == 1 and p.count(PRINT_SANS) == 1, rel)
            blocks = [b for s in re.findall(r"<style>(.*?)</style>", p, re.S) for b in print_blocks(s)]
            self.assertTrue(blocks, rel)
            for b in blocks:
                self.assertNotIn("inter", b.lower(), rel)
            sans = [s for b in blocks for s in re.findall(r"--sans:([^;}]*)", b)]
            self.assertEqual(sans, ['ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif'], rel)
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                check(p, rel)
        # fails if either half is undone
        p = self.on["7/index.html"]
        for undone in (p.replace(PRINT_SANS, "@media print{\n"),
                       p.replace(PRINT_SANS, PRINT_SANS.replace("--sans:", '--sans:"Inter",')),
                       p.replace(self.SANS, self.SANS.replace('"Inter",', ""))):
            with self.assertRaises(AssertionError):
                check(undone, "7/index.html")

    def test_title_font_on_screen_only(self):
        """Her words of 2026-11-29 (T13aa): carry Instrument Serif, on screen only like Inter. The screen
        title list names it first with Georgia and the serif fonts after it; the only rule using the
        title list is h1; no print rule names it, and the main print block redefines the list without
        it, so the title prints in Georgia even on a computer with Instrument Serif installed."""
        def check(p, rel):
            css = main_css(p)
            screen = css.split("@media print{", 1)[0]
            self.assertEqual(screen.count(self.DISPLAY), 1, rel)
            self.assertEqual(re.findall(r"([^{}\n]+)\{[^{}]*var\(--display\)", p), ["h1"], rel)
            self.assertTrue(css.count(PRINT_SANS + PRINT_DISPLAY) == 1, rel)
            blocks = [b for s in re.findall(r"<style>(.*?)</style>", p, re.S) for b in print_blocks(s)]
            for b in blocks:
                self.assertNotIn("instrument", b.lower(), rel)
            disp = [d for b in blocks for d in re.findall(r"--display:([^;}]*)", b)]
            self.assertEqual(disp, ['Georgia,"Times New Roman",serif'], rel)
            self.assertNotIn("font-family", "".join(blocks), rel)
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                check(p, rel)
        # fails if either half is undone
        p = self.on["7/index.html"]
        for undone in (p.replace(PRINT_DISPLAY, ""),
                       p.replace(PRINT_DISPLAY, PRINT_DISPLAY.replace("--display:", '--display:"Instrument Serif",')),
                       p.replace(self.DISPLAY, self.DISPLAY.replace('"Instrument Serif",', ""))):
            with self.assertRaises(AssertionError):
                check(undone, "7/index.html")

    def test_visible_text_unchanged_by_the_fonts(self):
        """The fonts add no visible wording: each page without its font rules and font-src is the page
        as it was."""
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                self.assertEqual(text_of(strip_fonts(p, rel)).split(), text_of(p).split(), rel)
                self.assertNotIn("Inter", text_of(p), rel)
                self.assertNotIn("License", text_of(p), rel)

    def test_view_links(self):
        """T16 (the coordinator's wiring of 2026-12-04): new links only, screen only, nothing else. Each district
        page has one line just before the Print button: its one-pager, and the complaint types and heat views
        opened at that district. The picker page and the how-to file list the five views right after the "How we
        counted" line, in a fixed order."""
        files = ["trash-and-snow.html", "what-the-list-would-count.html", "ward-map.html", "complaint-types.html",
                 "heat-by-month.html"]
        texts = ["Trash and snow tickets", "What the list would count", "Ward map", "Complaint types by district",
                 "Heat complaints by month"]
        self.assertEqual([f for f, _ in T16_VIEW_FILES], files)
        self.assertEqual([t for _, t in T16_VIEW_FILES], texts)
        nav = T16_VIEWS_NAV
        self.assertEqual(nav, '<ul class="no-print">%s</ul>\n' % "".join(
            '<li><a href="%s">%s</a></li>' % (f, t) for f, t in zip(files, texts)))
        for pages in (self.on, self.off):
            for n in range(1, 10):
                p = pages["%d/index.html" % n]
                line = ('<p class="no-print"><a href="one-pager.pdf">Download one-pager</a> &middot; '
                        '<a href="../complaint-types.html#district-%d">Complaint types in District %d</a> &middot; '
                        '<a href="../heat-by-month.html#district-%d">Heat complaints by month in District %d</a></p>\n'
                        % (n, n, n, n))
                self.assertEqual(t16_view_links(n), line)
                self.assertEqual(p.count(line), 1)
                self.assertIn(line + '<p class="actions" id="actions" hidden>', p)
                self.assertNotIn(nav, p)
            for rel, before in (("index.html", '<p class="no-print"><a href="how-we-counted.html">How we counted</a></p>\n'),
                                ("how-to-use.html", '<p class="no-print"><a href="how-we-counted.html">How we counted</a></p>\n')):
                self.assertEqual(pages[rel].count(nav), 1, rel)
                self.assertIn(before + nav, pages[rel])
            self.assertNotIn(nav, pages[bd.HWC_FILE])
            self.assertNotIn("one-pager.pdf", pages[bd.HWC_FILE])
        # screen only: the line and the list are in elements the print stylesheet hides
        css = re.search(r"@media print\{(.*?)\n\}", self.on["7/index.html"], re.S).group(1)
        self.assertIn(".no-print", css.split("{display:none!important}")[0])
        # every link points at a file the site serves
        public = os.path.join(os.path.dirname(os.path.dirname(FOLDER)), "public", "districts")
        if os.path.isdir(public):
            for f in files:
                self.assertTrue(os.path.isfile(os.path.join(public, f)), f)
            for n in range(1, 10):
                self.assertTrue(os.path.isfile(os.path.join(public, str(n), "one-pager.pdf")), n)

    def test_how_to_file(self):
        p = self.on["how-to-use.html"]
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        self.assertIn("<h1>How to use this page</h1>", p)
        self.assertEqual(p.count(T16_VIEWS_NAV), 1)  # T16, checked in test_view_links
        items = re.findall(r"<li>(.*?)</li>", p.replace(T16_VIEWS_NAV, ""))
        self.assertEqual([_html.unescape(x) for x in items], [blocks["how-%d" % i]["text"] for i in range(1, 5)])
        self.assertEqual([_html.unescape(x) for x in items], HOW_TEXT)
        self.assertIn("ratemyplace.org/districts", p)
        self.assertEqual(self.on["how-to-use.html"], self.off["how-to-use.html"])

    def test_how_to_steps(self):
        """T13s: her four steps, word for word and in order, on the nine pages and in the how-to file."""
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        self.assertEqual(bd.HOW_STEPS, ("how-1", "how-2", "how-3", "how-4"))
        self.assertEqual([blocks[k]["text"] for k in bd.HOW_STEPS], HOW_TEXT)
        self.assertNotIn("how-5", blocks)
        self.assertEqual([blocks[k]["kind"] for k in bd.HOW_STEPS], ["approved", "owner", "owner", "approved"])
        for k in ("how-2", "how-3"):
            self.assertTrue(blocks[k]["source"].startswith(
                "the coordinator's wording, approved by the owner on 2026-11-27, in place of the brief's"), k)
        self.assertTrue(blocks["how-4"]["source"].startswith('the brief, "How to use this page", item 5; shown as step 4'))
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                if rel in ("index.html", bd.HWC_FILE):
                    self.assertNotIn('class="how"', p)
                    continue
                how = re.findall(r'<ol class="how">(.*?)</ol>', p)
                self.assertEqual(len(how), 1, rel)
                items = [_html.unescape(x) for x in re.findall(r"<li>(.*?)</li>", how[0])]
                self.assertEqual(items, HOW_TEXT, rel)
                text = " ".join(items).lower()
                for w in ("slider", "language"):
                    self.assertNotIn(w, text, (rel, w))
                for old in HOW_CUT:
                    self.assertNotIn(old, _html.unescape(p), rel)
        self.assertEqual(len([r for r in self.on if r[0].isdigit()]), 9)
        # no source that reaches a page holds a cut step
        for name in (bd.PROSE, "build_districts.py", bd.DATA):
            with open(os.path.join(FOLDER, name), encoding="utf-8") as f:
                src = f.read()
            for old in HOW_CUT:
                self.assertNotIn(old, src, name)

    def test_how_to_step_two_names_the_headings_in_order(self):
        """T13s: the five parts step 2 names are h2 headings on every district page, in that order."""
        parts = ["Complaints", "Rental buildings", "Housing age", "Inspector citations", "Doc" + "ket #" + "19" + "58"]
        self.assertIn("complaints, rental buildings, housing age, inspector citations, and %s." % parts[4], HOW_2)
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                if rel[0].isdigit():
                    heads = [_html.unescape(re.sub(r"<[^>]+>", "", h)) for h in re.findall(r"<h2[^>]*>(.*?)</h2>", p)]
                    named = [h for h in heads if h in parts]
                    self.assertEqual(named, parts, rel)

    def test_how_to_step_three_holds(self):
        """T13s: between the views, only numbers in the headline, the label line and the complaints
        section (wards table included) change. Each district page holds both views (data-view); the
        script shows one. Everything from the rental buildings section on has the same numbers in both."""
        elem = re.compile(r'<(span|p)((?: class="[^"]*")?) data-view="(main|wider)"( hidden)?>(.*?)</\1>', re.S)

        def view(page, v):
            def keep(m):
                self.assertNotIn("<" + m.group(1), m.group(5))  # no nesting, so the pattern is exact
                return m.group(5) if m.group(3) == v else ""
            return elem.sub(keep, page)

        def numbers(t):
            return re.findall(r"\d[\d,.]*", text_of(t))

        seen = 0
        for rel, p in self.on.items():
            if not rel[0].isdigit():
                continue
            seen += 1
            self.assertEqual(len(re.findall(r'<section class="complaints-sec"', p)), 1, rel)
            self.assertEqual(len(re.findall(r'<section class="buildings-sec"', p)), 1, rel)
            both = view(view(p, "main"), "wider")
            self.assertNotIn("data-view", both[both.index("<main"):both.index("</main>")], rel)
            parts = {}
            for v in ("main", "wider"):
                q = view(p, v)
                q = q[q.index("<main"):]
                c, b = q.index('<section class="complaints-sec"'), q.index('<section class="buildings-sec"')
                self.assertLess(c, b, rel)
                parts[v] = {"top": q[:c], "complaints": q[c:b], "rest": q[b:]}
            # the headline, the label line and the complaints figures change ...
            self.assertNotEqual(numbers(parts["main"]["top"]), numbers(parts["wider"]["top"]), rel)
            self.assertNotEqual(numbers(parts["main"]["complaints"]), numbers(parts["wider"]["complaints"]), rel)
            # ... and no other number does
            self.assertTrue(numbers(parts["main"]["rest"]), rel)
            self.assertEqual(numbers(parts["main"]["rest"]), numbers(parts["wider"]["rest"]), rel)
            # in the top, only the headline and the label line carry view-specific text
            for m in elem.finditer(p[p.index("<main"):p.index('<section class="complaints-sec"')]):
                if re.search(r"\d", m.group(5)):
                    before = p[:p.index(m.group(0))]
                    tag = before[max(before.rfind('<p class="headline'), before.rfind('<p class="label-line'),
                                     before.rfind("<h1")):]
                    self.assertTrue(tag.startswith(('<p class="headline', '<p class="label-line')), (rel, m.group(0)[:80]))
        self.assertEqual(seen, 9)

    # ------------------------------------------------ lower limits shown as 0 (T13t, the owner's words of 2026-11-28)

    def test_no_lower_limit_below_zero_on_any_page(self):
        seen_zero = 0
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                self.assertIsNone(re.search(r"-\d+(?:\.\d+)? to ", _html.unescape(p)), rel)
                self.assertNotIn("−", p, rel)  # no minus sign of any kind
                if not rel[0].isdigit():
                    self.assertEqual(LIMITS_CELL.findall(p), [], rel)  # the picker and how-to file show no limits
                    continue
                cells = LIMITS_CELL.findall(p)
                self.assertTrue(cells, rel)
                for lo, hi in cells:
                    # a lower limit is the bare 0 or a number above zero with two decimals
                    self.assertTrue(lo == "0" or (re.fullmatch(r"\d+\.\d\d", lo) and float(lo) > 0), (rel, lo))
                    self.assertGreater(float(hi), 0, rel)
                    seen_zero += lo == "0"
                self.assertNotIn(">0.00 to ", p, rel)
        # 228 floored cells on the nine pages with the wider count; 219 without it (no wider complaints row)
        self.assertEqual(seen_zero, 228 + 219)

    def test_floored_cells_on_each_page(self):
        d = committed()
        for pages, wider in ((self.on, True), (self.off, False)):
            for n in range(1, 10):
                p = pages["%d/index.html" % n]
                want = 0
                for r in d["one_change"]["rows"]:
                    e = r["districts"][n - 1]
                    if not e.get("hidden"):
                        want += (e["lower_95"] == 0) + (e["lower_99_8"] == 0)
                for c in d["counts"][:2 if wider else 1]:
                    e = c["districts"][n - 1]
                    want += (e["lower_95"] == 0) + (e["lower_99_8"] == 0)
                got = sum(1 for lo, _ in LIMITS_CELL.findall(p) if lo == "0")
                self.assertEqual(got, want, (n, wider))
        self.assertEqual([sum(1 for lo, _ in LIMITS_CELL.findall(self.on["%d/index.html" % n]) if lo == "0")
                          for n in range(1, 10)], [26, 23, 25, 25, 25, 25, 25, 27, 27])

    def test_lower_limits_shown_as_built(self):
        self.assertEqual(bd.lower(0), "0")
        self.assertEqual(bd.lower(0.0), "0")
        self.assertEqual(bd.lower(0.17694555208971896), "0.18")
        self.assertEqual(bd.limits(0, 53.0512), "0 to 53.05")
        for bad in (-0.004, -0.5, -20.8):
            with self.assertRaises(ValueError):
                bd.lower(bad)
        d = committed()
        d["one_change"]["rows"][3]["districts"][0]["lower_95"] = -987.65  # made up: no run limit, at any precision
        with self.assertRaises(ValueError):
            bd.render_district(d, bd.read_prose(os.path.join(FOLDER, bd.PROSE)), 1)

    def test_floor_note(self):
        """Her note, exact, on each district page twice: on screen once, in Methods and sources straight
        after the paragraph on Boston's limits (no-print, so printed page 1 gains nothing); in print once,
        print only, as the last thing in the last printed section (the end of page 3; the printouts
        themselves are checked by the separate PDF check, see the T13t report)."""
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        self.assertEqual(blocks["floor-note"]["text"], FLOOR_NOTE)
        self.assertTrue(blocks["floor-note"]["source"].startswith("the owner's words of 2026-11-28"))
        self.assertEqual(blocks["floor-note"]["kind"], "owner")
        self.assertIs(bd.FLOOR_NOTE_PRINTS, True)
        screen = '<p class="no-print">%s</p>\n' % FLOOR_NOTE
        printed = '<p class="print-only">%s</p>\n' % FLOOR_NOTE
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                if not rel[0].isdigit():
                    self.assertNotIn(FLOOR_NOTE[:30], p, rel)
                    continue
                self.assertEqual(p.count(FLOOR_NOTE), 2, rel)
                self.assertEqual(p.count(screen), 1, rel)
                self.assertEqual(p.count(printed), 1, rel)
                # on screen: in Methods and sources, after the paragraph on Boston's limits
                methods = p[p.index('<section class="methods"'):]
                methods = methods[:methods.index("</section>")]
                self.assertIn(screen, methods, rel)
                self.assertNotIn(printed, methods, rel)
                self.assertRegex(methods, r'<p class="no-print">In the baseline \(calendar 2025[^<]*</p>\n' + re.escape(screen))
                # in print: the last thing in the ordinance section, which prints last (order 5, the highest)
                pts = p[p.index('<section class="points-sec"'):]
                pts = pts[:pts.index("</section>") + len("</section>")]
                self.assertTrue(pts.endswith(printed + "</section>"), rel)
                css = main_css(p)
                screen_css, print_css = css.split("@media print{", 1)
                self.assertIn("\n.print-only{display:none}\n", screen_css)
                self.assertIn("\n.print-only{display:inline}\n", print_css)
                self.assertIn(".no-print,.how-sec{display:none!important}", print_css)
                all_css = " ".join(re.findall(r"<style>(.*?)</style>", p, re.S))
                orders = [int(x) for x in re.findall(r"order:(\d+)", all_css)]
                self.assertEqual(max(orders), 5)
                self.assertEqual(all_css.count("order:5"), 1)
                self.assertIn(".points-sec{order:5;", all_css)
                # scripts off, on screen: the print copy is display:none, so the note reads once
                visible = re.sub(r'<p class="print-only">.*?</p>', " ", p)
                self.assertEqual(text_of(visible).count(FLOOR_NOTE), 1, rel)
                # printed: the screen copy is no-print, so the note prints once
                printed_text = re.sub(r'<p class="no-print">.*?</p>', " ", p)
                self.assertEqual(text_of(printed_text).count(FLOOR_NOTE), 1, rel)
        with self.assertRaises(ValueError):  # the print copy needs the ordinance section to end the printout
            real = bd.points_section
            try:
                bd.points_section = lambda *a: real(*a) + "<p>x</p>\n"
                bd.render_district(committed(), bd.read_prose(os.path.join(FOLDER, bd.PROSE)), 1)
            finally:
                bd.points_section = real

    def test_no_result_changes_with_the_floor(self):
        """'No district's result changes': at a floored limit the class read against 0 to the upper
        limit is the run's class, and no shown rate is below zero."""
        d = committed()
        n = 0
        for spec, dists in ([(r["spec"], r["districts"]) for r in d["one_change"]["rows"]]
                            + [(c["spec"], c["districts"]) for c in d["counts"]]):
            for e in dists:
                if e.get("hidden"):
                    continue
                for lo, hi, cl in (("lower_95", "upper_95", "class_95"), ("lower_99_8", "upper_99_8", "class_99_8")):
                    if e[lo] == 0:
                        n += 1
                        self.assertGreaterEqual(e["rate"], 0)
                        self.assertEqual(e[cl], "above" if e["rate"] > e[hi] else "within", (spec, e["district"]))
        self.assertEqual(n, 228)

    def test_isd_source_line(self):
        """T13u: the ISD line in Data sources reads her words of 2026-11-28 on every district page, on
        screen and in print, and the earlier line is gone from them; the older preview keeps it."""
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        self.assertEqual(blocks["source-9"]["text"], SOURCE_9)
        self.assertEqual(blocks["source-9"]["kind"], "owner")
        self.assertTrue(blocks["source-9"]["source"].startswith("the owner's words of 2026-11-28 (T13u)"))
        self.assertIn("Block source-8", blocks["source-9"]["source"])
        self.assertEqual(bd.SOURCES.index("source-9"), 7)  # the eighth line; her two lines of T13ac follow
        self.assertNotIn("source-8", bd.SOURCES)
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                self.assertNotIn("and inspection figures", p, rel)
                if not rel[0].isdigit():
                    self.assertNotIn(SOURCE_9, p, rel)
                    continue
                sources = re.search(r'<ol aria-labelledby="data-sources">(.*?)</ol>', p).group(1)
                self.assertEqual(re.findall(r"<li>(.*?)</li>", sources)[-1], SOURCE_9, rel)
                self.assertEqual(p.count(SOURCE_9), 1, rel)
                self.assertNotIn(SOURCE_9_OLD, p, rel)
        # the older preview's own block is unchanged
        with open(os.path.join(FOLDER, "prose-sources.md"), encoding="utf-8") as f:
            self.assertIn("> %s\n" % SOURCE_9_OLD, f.read())

    def test_part_sources_in_the_list(self):
        """T13ac: her two lines, word for word, the ninth and tenth items of the Data sources list on
        every district page, after the other eight in their order; screen only there (not printed on
        page 1); no date; not on the picker or the how-to file. Fails if either is removed or reworded."""
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        for k, text in (("source-10", SOURCE_10), ("source-11", SOURCE_11), ("points-sources-lead", "Sources for this part")):
            self.assertEqual(blocks[k]["text"], text)
            self.assertEqual(blocks[k]["kind"], "owner")
            self.assertTrue(blocks[k]["source"].startswith("the owner's words of 2026-11-29 (T13ac"), k)
            self.assertIsNone(re.search(r"\d|January|February|March|April|May|June|July|August|September|October|"
                                        r"November|December|\.$", text), k)
        self.assertEqual(bd.SOURCES, ("source-1", "source-2", "source-3", "source-4", "source-5", "source-6", "source-7",
                                      "source-9", "source-10", "source-11"))
        self.assertEqual(bd.PART_SOURCES, ("source-10", "source-11"))
        first8 = [blocks[k]["text"] for k in bd.SOURCES[:8]]

        def check(p, rel):
            ol = re.search(r'<ol aria-labelledby="data-sources">(.*?)</ol>', p).group(1)
            items = re.findall(r'<li( class="no-print")?>(.*?)</li>', ol)
            self.assertEqual([_html.unescape(t) for c, t in items], first8 + [SOURCE_10, SOURCE_11], rel)
            self.assertEqual([bool(c) for c, t in items], [False] * 8 + [True, True], rel)
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                if rel[0].isdigit():
                    check(p, rel)
                else:
                    self.assertNotIn(SOURCE_10, p, rel)
                    self.assertNotIn("Problem Properties list:", p, rel)
        p = self.on["7/index.html"]
        for bad in (p.replace("<li class=\"no-print\">%s</li>" % SOURCE_10, ""),
                    p.replace(SOURCE_11, SOURCE_11.replace("task force's", "task force")),
                    p.replace(PART_SOURCES_LIS, PART_SOURCES_LIS.replace(' class="no-print"', ""))):
            with self.assertRaises(AssertionError):
                check(bad, "7/index.html")

    def test_part_sources_print_line(self):
        """T13ac: her page-3 line, print only, at the end of the ordinance section straight before her
        limits note (still the section's last line): the lead-in and the list's own two lines, from the
        same blocks, in page 1's "Data sources:" run-in style (9pt, lead-in with ": ", "; " between items,
        no full stop at the end, as page 1's paragraph). Fails if it is removed, moved, reworded or shown
        on screen."""
        css_page1 = (".methods h3,.methods ul,.methods ol,.methods li{display:inline;font-size:9pt;margin:0;padding:0}\n"
                     ".methods h3::after{content:\": \"}\n.methods ol li+li::before{content:\"; \"}")
        self.assertIn(css_page1, bd.CSS)
        prnt = bd.POINTS_CSS.split("@media print{", 1)[1]
        self.assertEqual(prnt.count(PART_SOURCES_CSS), 1)
        self.assertNotIn("pts-sources", bd.POINTS_CSS.split("@media print{", 1)[0])
        end = PART_SOURCES_LINE + CLOSING + '<p class="print-only">%s</p>\n</section>\n' % FLOOR_NOTE  # T13ad between

        def check(p, rel):
            sec = re.search(r'<section class="points-sec".*?</section>\n', p, re.S).group(0)
            self.assertTrue(sec.endswith(end), rel)
            self.assertEqual(p.count(PART_SOURCES_LINE), 1, rel)
            self.assertEqual(p.count('id="pts-sources"'), 1, rel)
            self.assertIn(PART_SOURCES_CSS, p, rel)
            self.assertNotIn("Sources for this part", " ".join(text_of(re.sub(r'<div class="print-only pts-sources">.*?</div>', " ", p)).split()), rel)
        for pages in (self.on, self.off):
            for n in range(1, 10):
                p = pages["%d/index.html" % n]
                check(p, n)
                # the two items are the list's own two lines, the same text
                ol = re.search(r'<ol aria-labelledby="data-sources">(.*?)</ol>', p).group(1)
                self.assertEqual(re.findall(r'<li class="no-print">(.*?)</li>', ol),
                                 re.findall(r"<li>(.*?)</li>", re.search(r'<ol aria-labelledby="pts-sources">(.*?)</ol>', p).group(1)))
                self.assertIsNone(bd.HELD_TERMS_RE.search(PART_SOURCES_LINE))
        p = self.on["7/index.html"]
        moved = p.replace(PART_SOURCES_LINE, "").replace('<p class="points-unseen">', PART_SOURCES_LINE + '<p class="points-unseen">', 1)
        for bad in (p.replace(PART_SOURCES_LINE, ""), moved,
                    p.replace(PART_SOURCES_LINE, PART_SOURCES_LINE.replace("Sources for this part", "Sources")),
                    p.replace(PART_SOURCES_LINE, PART_SOURCES_LINE.replace("print-only pts-sources", "pts-sources"))):
            with self.assertRaises(AssertionError):
                check(bad, 7)

    def test_unplaced_sentence(self):
        """T13ae (her words of 2026-12-01): her sentence, word for word, once on every district page,
        straight after her 1920 note under the comparison and styled as it (class note, nothing hiding
        it on screen or in print). The build works the 143 out from the data file and refuses any other
        difference, or a sentence that does not name 143. Fails if the sentence is removed, moved or
        reworded."""
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        b = blocks["age-unplaced-note"]
        self.assertEqual(b["text"], UNPLACED)
        self.assertEqual(b["kind"], "owner")
        self.assertTrue(b["source"].startswith("the owner's words of 2026-12-01 (T13ae"))
        self.assertIn("checked by the build", b["source"])
        self.assertIsNone(bd.HELD_TERMS_RE.search(UNPLACED))
        d = committed()
        cmp_ = d["age_before_1920"]
        self.assertEqual(bd.UNPLACED_1920, 143)
        self.assertEqual(cmp_["boston"]["recorded_year"] - sum(cmp_["district_%d" % k]["recorded_year"] for k in bd.DISTRICTS), 143)
        end = '<p class="note">%s</p>\n%s</div>\n' % (AGE_1920_NOTE, UNPLACED_LINE)

        def check(p, rel):
            blk = re.search(r'<div class="age-cmp">.*?</div>\n(?=</section>)', p, re.S).group(0)
            self.assertTrue(blk.endswith(end), rel)
            self.assertEqual(p.count(UNPLACED), 1, rel)
            self.assertIn(UNPLACED, " ".join(_html.unescape(text_of(p)).split()), rel)
        for pages in (self.on, self.off):
            for n in range(1, 10):
                check(pages["%d/index.html" % n], n)
            for rel in ("index.html", "how-to-use.html"):
                self.assertNotIn("could not be placed", pages[rel])
        self.assertNotIn(".age-cmp .note", bd.CSS + bd.AGE_CMP_CSS)  # styled as her 1920 note: same class, no rule of its own
        p = self.on["7/index.html"]
        note = '<p class="note">%s</p>\n' % AGE_1920_NOTE
        for bad in (p.replace(UNPLACED_LINE, ""),
                    p.replace(note + UNPLACED_LINE, UNPLACED_LINE + note),
                    p.replace(UNPLACED, UNPLACED.replace("could not be placed", "were not placed"))):
            with self.assertRaises(AssertionError):
                check(bad, 7)
        # the build refuses a data file whose difference is not 143, and a sentence not naming 143
        for k, delta in (("boston", 1), ("district_4", -1)):
            d2 = committed()
            d2["age_before_1920"][k]["recorded_year"] += delta
            with self.assertRaisesRegex(ValueError, "not 143"):
                bd.render_district(d2, blocks, 7, True)
        b2 = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        b2["age-unplaced-note"]["text"] = UNPLACED.replace("143", "144")
        with self.assertRaisesRegex(ValueError, "must name 143"):
            bd.render_district(d, b2, 7, True)

    def test_closing_paragraph(self):
        """T13ad (her words of 2026-11-29): at the end of page 3, after the sources line, one printed line of
        space, then one paragraph: the bold run-in lead-in "About the complaints tables on page 1:" and
        the "within" line; then her limits note, last. Print only. The lead-in is a <strong> styled as
        "What we can't see." (no rule of its own). Fails if it is removed, moved, reworded, shown on
        screen or restyled; the build refuses the blocks reworded or the paragraph left out."""
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        self.assertEqual((bd.CLOSE_LEAD, bd.WITHIN_LINE), (CLOSE_LEAD, WITHIN_LINE))
        for k, text in (("points-close-lead", CLOSE_LEAD), ("points-within", WITHIN_LINE)):
            self.assertEqual(blocks[k]["text"], text)
            self.assertEqual(blocks[k]["kind"], "owner")
            self.assertTrue(blocks[k]["source"].startswith("the owner's words of 2026-11-29 (T13ad"), k)
            self.assertIsNone(bd.HELD_TERMS_RE.search(text), k)
        # the quote and apostrophe characters of the screen sentence it is lifted from
        self.assertIn('are "within" Boston\'s limits, the range a district\'s rate can reach from chance and the normal '
                      'spread between districts', blocks["method-result"]["text"])
        screen, prnt = bd.POINTS_CSS.split("@media print{", 1)
        self.assertEqual(prnt.count(CLOSING_CSS), 1)
        self.assertNotIn("pts-close", screen)
        self.assertIsNone(re.search(r"(points-unseen|pts-close)[^{}]*strong", bd.CSS + bd.POINTS_CSS))
        end = PART_SOURCES_LINE + CLOSING + '<p class="print-only">%s</p>\n</section>\n' % FLOOR_NOTE

        def check(p, rel):
            sec = re.search(r'<section class="points-sec".*?</section>\n', p, re.S).group(0)
            self.assertTrue(sec.endswith(end), rel)
            self.assertEqual(p.count(CLOSING), 1, rel)
            self.assertIn(CLOSING_CSS, p, rel)
            self.assertIn('<p class="points-unseen"><strong>', sec, rel)  # the lead-in it is styled as
            vis = " ".join(_html.unescape(text_of(re.sub(r'<p class="print-only pts-close">.*?</p>', " ", p))).split())
            self.assertNotIn(CLOSE_LEAD, vis, rel)
            self.assertNotIn("means within Boston", vis, rel)
        for pages in (self.on, self.off):
            for n in range(1, 10):
                check(pages["%d/index.html" % n], n)
            for rel in ("index.html", "how-to-use.html"):
                self.assertNotIn(CLOSE_LEAD, pages[rel])
        p = self.on["7/index.html"]
        note = '<p class="print-only">%s</p>\n' % FLOOR_NOTE
        for bad in (p.replace(CLOSING, ""),
                    p.replace(CLOSING + note, note + CLOSING),
                    p.replace(CLOSING, CLOSING.replace("<strong>", "").replace("</strong>", "")),
                    p.replace(CLOSING, CLOSING.replace("print-only pts-close", "pts-close")),
                    p.replace(CLOSING_CSS, CLOSING_CSS.replace("15px", "3px"))):
            with self.assertRaises(AssertionError):
                check(bad, 7)
        # the build refuses the blocks reworded, or the paragraph left out
        d = committed()
        for k, new in (("points-close-lead", "About the tables on page 1:"),
                       ("points-within", WITHIN_LINE.replace("chance", "luck"))):
            b2 = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
            b2[k]["text"] = new
            with self.assertRaisesRegex(ValueError, "must read as approved"):
                bd.render_district(d, b2, 7, True)
        original = bd.closing_paragraph
        try:
            bd.closing_paragraph = lambda prose: ""
            with self.assertRaisesRegex(ValueError, "prose blocks used and expected differ"):
                bd.render_district(d, blocks, 7, True)
            # both blocks still read, but the paragraph dropped from the page, or put after her note: refused
            for broken in (lambda prose: (original(prose), "")[1],
                           lambda prose: original(prose).replace("print-only pts-close", "pts-close")):
                bd.closing_paragraph = broken
                with self.assertRaisesRegex(ValueError, "her closing paragraph must stand once"):
                    bd.render_district(d, blocks, 7, True)
        finally:
            bd.closing_paragraph = original

    def test_points_no_cases_line(self):
        """T13v: the line under the points table reads her words of 2026-11-28 ("in this section"),
        once per district page, inside the ordinance section; the earlier line ("on this page") is
        gone from every page and refused by the held-word checks, on the page and in the source."""
        blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))
        new, old = POINTS_UNDER[1], POINTS_UNDER[1].replace("in this section", "on this page")
        self.assertEqual(blocks["points-no-cases"]["text"], new)
        self.assertEqual(blocks["points-no-cases"]["kind"], "owner")
        self.assertTrue(blocks["points-no-cases"]["source"].startswith("the owner's words of 2026-11-28 (T13v)"))
        frags = fragments()
        self.assertIn('<p class="note">%s</p>' % new, frags)
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                self.assertNotIn(old, p, rel)
                if not rel[0].isdigit():
                    self.assertNotIn(new, p, rel)
                    continue
                self.assertEqual(p.count('<p class="note">%s</p>' % new), 1, rel)
                sec = p[p.index('<section class="points-sec"'):]
                self.assertIn('<p class="note">%s</p>' % new, sec[:sec.index("</section>")], rel)
        # the old line put back fails, on a page and in the source
        p = self.on["7/index.html"]
        with self.assertRaises(ValueError):
            bd.check_held_terms(p.replace(new, old), frags)
        with open(os.path.join(FOLDER, bd.PROSE), encoding="utf-8") as f:
            src = f.read()
        self.assertEqual(src.count("> %s\n" % new), 1)
        with self.assertRaises(ValueError):
            held_words.check_source(bd.PROSE, src.replace("> %s\n" % new, "> %s\n" % old))
        self.assertNotIn(old, src)

    def test_row_names(self):
        names = [r["name"] for r in committed()["one_change"]["rows"]]
        self.assertEqual(names, [
            "Baseline", "Emergencies only", "Without general living conditions", "Inspector citations only",
            "Complaint followed by a citation within 60 days", "One per issue per building per 7 days",
            "Share of buildings with a complaint (%)", "Per 100 rental buildings",
            "Adding lots without a usable unit count", "Private owners only", "Private, not subsidized or nonprofit",
            "Private owners, lots added", "Private, not subsidized or nonprofit, lots added", "1 to 3 units",
            "4 to 6 units", "7 to 49 units", "50 or more units", "2023", "2024", "Older address matching",
            "Without old records still open", "Without invalid or no-violation closures", "2026 so far (part year)"])
        self.assertFalse(any(n.startswith("Same") for n in names))

    def test_buildings_tables_hide_small_cells(self):
        p = self.on["4/index.html"]
        t = re.search(r'<table id="b-size">.*?</table>', p, re.S).group(0)
        # two cells, one per column (the coordinator's mark words, 2026-12-01): neither column reads as blank
        self.assertIn('<th scope="row">50 or more units</th><td class="withheld">fewer than 5</td>'
                      '<td class="withheld">not shown</td>', t)
        self.assertIn('<th scope="row">7 to 49 units</th><td class="withheld">not shown</td>'
                      '<td class="withheld">not shown</td>', t)
        for pages in (self.on, self.off):
            for n in range(1, 10):
                p = pages["%d/index.html" % n]
                self.assertNotIn('colspan="2" class="withheld"', p, n)
                cells = re.findall(r'<td class="withheld">(.*?)</td><td class="withheld">(.*?)</td>', p)
                self.assertEqual(len(cells), p.count('class="withheld"') // 2, n)
                self.assertTrue(cells, n)
                self.assertTrue(set(cells) <= {("fewer than 5", "not shown"), ("not shown", "not shown")}, n)
        self.assertEqual(bd.building_cell({"shown": "fewer than 5"}),
                         '<td class="withheld">fewer than 5</td><td class="withheld">not shown</td>')
        self.assertEqual(bd.building_cell({"shown": "not shown"}),
                         '<td class="withheld">not shown</td><td class="withheld">not shown</td>')
        for bad in ({"shown": "3"}, {"shown": "fewer than 5", "buildings": 3}, {"buildings": 3, "rental_units": 9}):
            with self.assertRaises(ValueError):
                bd.building_cell(bad)
        # the note under the tables is unchanged
        self.assertEqual(bd.read_prose(os.path.join(FOLDER, bd.PROSE))["buildings-small"]["text"][:60],
                         '"Fewer than 5" stands for 1 to 4 buildings. "Not shown" marks'[:60])


# ---------------------------------------------------------------- how we counted (T15, a draft page)

WHY_COUNTED = ("Why we counted more than one way. Any count of complaints involves judgment calls: which complaints "
               "count, what you divide by, which year you look at. If a result only shows up under one set of choices, "
               "it might just be a quirk of those choices. So we tried the other reasonable options too, like counting "
               "only emergencies such as no heat or no water, counting only problems an inspector confirmed, and looking "
               "at 2023 and 2024. It's like stepping on several bathroom scales. If they all say about the same thing, "
               "you can trust the number.")
SENTENCE_OF = {1: "lower_almost", 2: "lower_all", 3: "mixed", 4: "higher_all", 5: "higher_almost", 6: "mixed",
               7: "higher_almost", 8: "lower_almost", 9: "higher_almost"}


class HowWeCounted(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.on = build_pages(True)
        cls.off = build_pages(False)
        cls.blocks = bd.read_prose(os.path.join(FOLDER, bd.PROSE))

    def test_cutoffs(self):
        """The headline rule as the page states it: all on one side; at least 4 of every 5 (80%), not all; else mixed.
        A tie counts toward neither side."""
        f = bd.sentence_for
        self.assertEqual(f(21, 0, 21), "higher_all")
        self.assertEqual(f(20, 1, 21), "higher_almost")
        self.assertEqual(f(4, 1, 5), "higher_almost")  # exactly 80%
        self.assertEqual(f(4, 0, 5), "higher_almost")  # one tie stops "every way"
        self.assertEqual(f(16, 5, 21), "mixed")  # 76.2%
        self.assertEqual(f(17, 4, 21), "higher_almost")  # 81.0%
        self.assertEqual(f(3, 1, 4), "mixed")  # 75%
        self.assertEqual(f(0, 20, 20), "lower_all")
        self.assertEqual(f(1, 21, 22), "lower_almost")
        self.assertEqual(f(0, 4, 5), "lower_almost")
        self.assertEqual(f(6, 15, 21), "mixed")
        self.assertEqual(f(0, 0, 1), "mixed")
        with self.assertRaises(ValueError):
            f(0, 0, 0)

    def test_sentences_and_counts_per_district(self):
        """The published sentence counts every row that was run but the baseline (run_rows), less the district's
        hidden rows; the four definitions agree for every district."""
        d = committed()
        rows = d["one_change"]["rows"]
        self.assertEqual(len(rows), 23)
        self.assertEqual(d["one_change"]["not_run"], ["D3"])
        hidden = {n: sum(1 for r in rows[1:] if r["districts"][n - 1].get("hidden")) for n in bd.DISTRICTS}
        self.assertEqual(hidden, {1: 0, 2: 2, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 0, 9: 0})
        for n in bd.DISTRICTS:
            self.assertEqual(bd.headline_sentence(d, n), SENTENCE_OF[n])
            h = next(x for x in d["headline"] if x["district"] == n)
            self.assertEqual(h["definitions"]["run_rows"]["counted"], 22 - hidden[n])

    def test_links_per_district(self):
        for pages in (self.on, self.off):
            for n in bd.DISTRICTS:
                p = pages["%d/index.html" % n]
                phrase = bd.HWC_LINKS[SENTENCE_OF[n]]
                self.assertEqual(p.count("<a class=\"hwc\""), 1, n)
                self.assertEqual(p.count('<a class="hwc" href="../how-we-counted.html">%s</a>' % phrase), 1, n)
                self.assertEqual(p.count("how-we-counted"), 1, n)
                head = re.search(r'<p class="headline">(.*?)</p>', p).group(1)
                self.assertIn(bd.HWC_LINK_OPEN, head)
                # the approved words are unchanged: the sentence with the link taken out
                text = _html.unescape(strip_counted_link(head))
                self.assertEqual(text.count(self.blocks["headline-" + SENTENCE_OF[n]]["text"]), 1, n)
        # the picker page and the how-to file: one screen-only link each, after the buttons / the four steps (round 2)
        nav = T16_HWC_NAV
        self.assertEqual(nav, '<p class="no-print"><a href="how-we-counted.html">How we counted</a></p>\n')
        for rel, after in (("index.html", "</ul></nav>\n"), ("how-to-use.html", "</ol>\n")):
            p = self.on[rel]
            self.assertEqual(p, self.off[rel])
            self.assertEqual(p.count("how-we-counted"), 1, rel)
            self.assertEqual(p.count(after + nav), 1, rel)
        with self.assertRaisesRegex(ValueError, "once"):
            bd.counted_link("It came out higher than Boston.", "higher_all")

    def test_page(self):
        p = self.on[bd.HWC_FILE]
        self.assertEqual(p, self.off[bd.HWC_FILE])
        self.assertIn("<title>How we counted | RateMyPlace</title>", p)
        self.assertNotIn("<script", p)
        self.assertNotIn("noindex", p)
        text = " ".join(text_of(p).split())
        self.assertEqual(text.count(WHY_COUNTED), 1)
        self.assertLess(text.index(WHY_COUNTED), text.index("Each district page opens with a headline"))
        self.assertIn("Each of the 22 ways below", text)
        names = [_html.unescape(x) for x in re.findall(r"<dt>(.*?)</dt>", p)]
        self.assertEqual(sorted(names), sorted(r["name"] for r in committed()["one_change"]["rows"][1:]))
        self.assertEqual(len(names), 22)
        for k in bd.HWC_BLOCKS:
            self.assertEqual(text.count(" ".join(self.blocks[k]["text"].replace("{ways}", "22").split())), 1, k)
        self.assertIn("ratemyplace.org/districts/how-we-counted", p)

    def test_drafts(self):
        """Every new block is a draft with a source line; no draft holds an em or en dash; no draft reaches a
        district page."""
        for k in bd.HWC_BLOCKS:
            b = self.blocks[k]
            self.assertEqual(b["kind"], "draft", k)
            self.assertTrue(b["source"].startswith("T15 draft."), k)
            self.assertNotIn("—", b["text"], k)
            self.assertNotIn("–", b["text"], k)
        self.assertEqual(sorted(k for k, b in self.blocks.items() if b["kind"] == "draft"),
                         sorted(bd.HWC_BLOCKS + (bd.HWC_LINK_BLOCK,)
                                + tuple(k for k in bd.FRONT_BLOCKS if k not in T17_HER_FRONT)))  # T17: four drafts
        for k, text in T17_HER_FRONT.items():  # and her three, word for word (2026-12-06)
            self.assertEqual((self.blocks[k]["kind"], self.blocks[k]["text"]), ("owner", text), k)
        self.assertEqual(self.blocks[bd.HWC_LINK_BLOCK]["text"], "How we counted")
        drafts = [b["text"] for b in self.blocks.values() if b["kind"] == "draft"]
        for pages in (self.on, self.off):
            for rel, p in pages.items():
                if not rel[0].isdigit():
                    continue
                text = " ".join(text_of(p).split())
                for t in drafts:
                    self.assertNotIn(t.split("{")[0][:60], text, rel)
        with open(os.path.join(FOLDER, bd.PROSE), encoding="utf-8") as f:
            src = f.read()
        for dash in ("—", "–"):
            bad = src.replace("> Leaves out publicly owned buildings.", "> Leaves out publicly owned buildings %s all." % dash)
            self.assertNotEqual(bad, src)
            with tempfile.TemporaryDirectory() as tmp:
                path = os.path.join(tmp, bd.PROSE)
                with open(path, "w", encoding="utf-8") as f:
                    f.write(bad)
                with self.assertRaisesRegex(ValueError, "em or en dash"):
                    bd.read_prose(path)

    def test_refuses_data_the_page_does_not_describe(self):
        blocks = self.blocks
        for change, msg in (
                (lambda d: d["one_change"]["rows"].pop(5), "differs from the one-change rows"),
                (lambda d: d["one_change"].__setitem__("not_run", ["P6"]), "rental registry"),
                (lambda d: d["one_change"]["rows"][3].__setitem__("choices_changed", 2), "two things"),
                (lambda d: d["one_change"]["rows"][-1].__setitem__("part_year", False), "part-year"),
                (lambda d: d["one_change"]["rows"][2]["districts"][0].__setitem__(
                    "rate", d["one_change"]["rows"][2]["boston_rate"]), "equals Boston"),
        ):
            d = committed()
            change(d)
            with self.assertRaisesRegex(ValueError, msg):
                bd.render_how_counted(d, blocks)


if __name__ == "__main__":
    unittest.main()
