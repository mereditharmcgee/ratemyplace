"""Export the district pages' figures from the verified run folders.

    python -I -B export_districts.py --run-dir RUN_DIR --buildings-dir BUILDINGS_DIR \
        --points-dir POINTS_DIR --citations-dir CITATIONS_DIR --out data/districts.json --snapshot-date YYYY-MM-DD --run-date YYYY-MM-DD

Reads only the seven files named in PINNED, each checked against its pinned SHA-256 before it is
parsed, and refuses any other file. Writes figures from a closed list (see README-districts.md).
Standard library only. Copies numbers at full precision, except that a lower limit below zero is
written as 0 (the owner's words of 2026-11-28); the only things it works out are the
headline rule's counts (how many one-change rows put a district above or below Boston), the
placement of unsplit wards (the rule in export_counts.py) and which building cells are withheld.

Hidden values never reach the output: a row with fewer than 20 complaints keeps only its
complaints and rental units; a building cell of 1 to 4 buildings, and every further cell in
WITHHELD, keeps neither its buildings nor its rental units.
"""

import argparse
import csv
import fractions
import hashlib
import io
import itertools
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import export_counts as ec  # noqa: E402  (the existing export; reused, not changed)

Refused = ec.Refused

# The files this export may read, with the SHA-256 each must have. The first four are the same
# files, with the same pins, as export_counts.py. Nothing else in either folder is ever opened.
PINNED_RUN = dict(ec.PINNED)
PINNED_BUILDINGS = {
    "district_buildings_by_band.json": "f47cd66cb26e7dce1b3dfc834e01f31a2478bdd7a1350b58386285fa05f5c259",
}
# The ordinance points figures (the owner's figures of 2026-11-26, verified privately). Only the
# closed list in points_block() is read from it; every other key in it is left alone.
PINNED_POINTS = {
    "for_page_v2.json": "489f54e63a5f89cc011c9450620dfdadb8c4907b7709565d8fe9352418107bb7",
}
# The 2025 inspector-citation counts and rates (T13o, the owner's decisions of 2026-11-27). Only
# the counts and rates in citations_block() are read from it; its description strings are not.
PINNED_CITATIONS = {
    "for_page_rates.json": "616bc437bdd1c69395692040a96238d7898dca506a09ab8380d21d3cf04ff781",
}
ALLOW_LIST_CEILING = frozenset(set(ec.ALLOW_LIST_CEILING) | set(PINNED_BUILDINGS) | set(PINNED_POINTS)
                               | set(PINNED_CITATIONS))

MAIN_G1 = "P1.C1.D1.O1.G1.Y2025.Q0"
MAIN_G2 = "P1.C1.D1.O1.G2.Y2025.Q0"
WIDER_G1 = "P1.C1.D4.O1.G1.Y2025.Q0"
WIDER_G2 = "P1.C1.D4.O1.G2.Y2025.Q0"
COUNTS = (("main", MAIN_G1, MAIN_G2), ("wider", WIDER_G1, WIDER_G2))
DISTRICTS = ec.DISTRICTS
WARDS = ec.WARDS
MIN_COMPLAINTS = ec.MIN_COMPLAINTS
CLASSES = ec.CLASSES
HIDDEN_CLASS = "suppressed"  # the run's class on a row under the minimum; never exported

# One change at a time: the G1 rows of results.csv whose label is not "grid", in the run's order.
# The run's label -> the plain-language name used on the existing preview page (its District 7
# table, export_counts.VARIANTS). A label with no existing name keeps the run's own label.
EXISTING_NAMES = dict(ec.VARIANTS)
# Names written out in full where the existing name pointed at the row above it in that page's
# order, and the part-year row's name (both accepted by the coordinator, 2026-11-22).
EXISTING_NAMES.update({"O3-D4": "Private, not subsidized or nonprofit, lots added",
                       "Y2026p (descriptive)": "2026 so far (part year)"})
ONE_CHANGE_LABELS = (
    "D3", "BASE", "P2", "P3", "P4", "P5", "C2", "C3", "D2", "D4", "O2", "O3", "O2-D4", "O3-D4",
    "O4a", "O4b", "O4c", "O4d", "Y2023", "Y2024", "Q1", "Q2", "Q3", "Y2026p (descriptive)",
)
PART_YEAR_LABEL = "Y2026p (descriptive)"
NOT_RUN_STATUS = "not run: source unavailable"
RATE_UNITS = {
    "per 1,000 rental units": "rental units",
    "per 100 rental buildings": "buildings",
    "percent of buildings": "buildings",
}
SPEC_RE = re.compile(r"^(P\d)\.(C\d)\.(D\d)\.(O[0-9a-d]+)\.(G1)\.(Y\d{4}p?)\.(Q\d)$")

# Headline rule (the owner's brief): the sentence keys, in the order the rule tests them.
SENTENCES = ("higher_all", "higher_almost", "lower_all", "lower_almost", "mixed")
DEFINITIONS = ("run_rows", "without_part_year", "with_baseline", "one_choice_only")

# Rental buildings: the three dimensions on the page (the file's age dimension is not read into
# the output: housing age is not on the page). Band keys are the file's own.
BUILDING_DIMENSIONS = {
    "size": ("units <4", "units 4-6", "units 7-49", "units 50+"),
    "citation_history": ("citations <1", "citations 1-1", "citations 2-3", "citations 4+"),
    "owner_type": ("company", "individual", "public", "subsidized or nonprofit", "trust"),
}
# Housing age: the file's seven year groups (charted) and its no-year band (Boston's count only).
AGE_BANDS = ("built <1900", "built 1900-1919", "built 1920-1939", "built 1940-1959", "built 1960-1979",
             "built 1980-1999", "built 2000+")
AGE_UNKNOWN = "built unknown"
AREAS = tuple("district_%s" % d for d in DISTRICTS)
NO_DISTRICT_AREA = "no_district"
BOSTON_AREA = "boston"
SMALL_MAX = 4
FEWER_THAN_5 = "fewer than 5"
NOT_SHOWN = "not shown"
# Cells withheld beyond those of 1 to 4 buildings, so that no withheld number can be worked out
# from a row or column total (README-districts.md says why each one). (dimension, band, area).
WITHHELD = (
    ("size", "units 50+", "district_3"),
    ("size", "units 7-49", "district_3"),
    ("size", "units 7-49", "district_4"),
    ("citation_history", "citations 2-3", "district_1"),
    ("citation_history", "citations 2-3", "district_6"),
    ("citation_history", "citations 2-3", "district_7"),
    ("citation_history", "citations 2-3", "district_8"),
    ("citation_history", "citations 2-3", "district_9"),
    ("owner_type", "subsidized or nonprofit", "district_3"),
    ("owner_type", "subsidized or nonprofit", "boston"),
)
# The cells of 1 to 4 buildings the verified file holds. A change here means the data changed:
# the withheld list must then be worked out again, so the export refuses.
EXPECTED_SMALL = (
    ("size", "units 50+", "district_4"),
    ("citation_history", "citations 4+", "district_1"),
    ("citation_history", "citations 4+", "district_6"),
    ("citation_history", "citations 4+", "district_7"),
    ("citation_history", "citations 4+", "district_8"),
    ("citation_history", "citations 4+", "district_9"),
    ("owner_type", "public", "district_3"),
    ("owner_type", "public", "boston"),
)

DATE_RE = ec.DATE_RE
HEX64_RE = ec.HEX64_RE
HEX40_RE = ec.HEX40_RE


# ---------------------------------------------------------------- reading

def read_pinned(folder, name, pins):
    """The bytes of one allowed file after checking its SHA-256. Refuse anything else."""
    if name not in pins or name not in ALLOW_LIST_CEILING:
        raise Refused("not on the allow-list: %s" % name)
    if os.path.basename(name) != name:
        raise Refused("allow-list names are plain file names")
    path = os.path.join(folder, name)
    if os.path.islink(path) or not os.path.isfile(path):
        raise Refused("missing or not a regular file: %s" % name)
    with open(path, "rb") as f:
        data = f.read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != pins[name]:
        raise Refused("SHA-256 does not match the pinned value: %s" % name)
    return data, digest


def _scan_results(results_bytes, g2_specs):
    """One pass over results.csv.

    Returns (one_change, g2): one_change is a list of (label, spec_id, status, {area: row}) for
    the G1 rows whose label is not "grid", in the order the run first lists each specification;
    g2 maps (spec_id, geography, area) to the row for the two ward specifications.
    """
    text = results_bytes.decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text, newline=""))
    order = []
    by_spec = {}
    g2 = {}
    for row in reader:
        sid = row.get("spec_id")
        if sid in g2_specs:
            key = (sid, row.get("geography"), row.get("area"))
            if key in g2:
                raise Refused("duplicate ward row in results.csv")
            g2[key] = row
            continue
        if row.get("geography") != "G1" or row.get("labels") == "grid":
            continue
        if sid not in by_spec:
            by_spec[sid] = {"label": row.get("labels"), "status": row.get("status"), "rows": {}}
            order.append(sid)
        entry = by_spec[sid]
        if row.get("labels") != entry["label"] or row.get("status") != entry["status"]:
            raise Refused("one specification carries two labels or statuses")
        area = row.get("area")
        if area in entry["rows"]:
            raise Refused("duplicate one-change row in results.csv")
        entry["rows"][area] = row
    one_change = [(by_spec[s]["label"], s, by_spec[s]["status"], by_spec[s]["rows"]) for s in order]
    return one_change, g2


# ---------------------------------------------------------------- complaints

def floor_lower(v):
    """A lower limit below zero is written as 0, since a rate can't go below zero (the owner's words
    of 2026-11-28). The raw limits are kept in the private log, not here. Classes are the run's."""
    return 0 if v < 0 else v


def _limits(r, what):
    return {
        "lower_95": floor_lower(ec._num(r["lo95"], what + " limit")),
        "upper_95": ec._num(r["hi95"], what + " limit"),
        "class_95": ec._class(r["class95"], what + " class"),
        "lower_99_8": floor_lower(ec._num(r["lo99.8"], what + " limit")),
        "upper_99_8": ec._num(r["hi99.8"], what + " limit"),
        "class_99_8": ec._class(r["class99.8"], what + " class"),
    }


def _district_entry(r, d):
    """A district in one row. Under 20 complaints: complaints and rental units only."""
    complaints, units, rate, sup = ec._area_counts(r, "district")
    entry = {"district": int(d), "complaints": complaints, "rental_units": units}
    if sup:
        if r["class95"] != HIDDEN_CLASS or r["class99.8"] != HIDDEN_CLASS:
            raise Refused("a row under the minimum carries a class")
        entry["hidden"] = True
        return entry
    entry["rate"] = rate
    entry.update(_limits(r, "district"))
    return entry


def _check_spec(sid, label):
    m = SPEC_RE.match(sid or "")
    if not m:
        raise Refused("unexpected specification id")
    return m.groups()


def _choices_changed(sid):
    base = _check_spec(MAIN_G1, "BASE")
    parts = _check_spec(sid, "")
    return sum(1 for a, b in zip(base, parts) if a != b)


def one_change_rows(one_change):
    labels = tuple(label for label, _, _, _ in one_change)
    if labels != ONE_CHANGE_LABELS:
        raise Refused("the run's one-change rows differ from the expected list or order")
    rows, not_run = [], []
    for label, sid, status, by_area in one_change:
        _check_spec(sid, label)
        if status == NOT_RUN_STATUS:
            if any(by_area.get(a, {}).get("events") for a in by_area):
                raise Refused("a row not run carries counts")
            not_run.append(label)
            continue
        if status != "run":
            raise Refused("one-change row neither run nor marked not run")
        if set(by_area) != set(DISTRICTS) | {"citywide"}:
            raise Refused("one-change row without exactly the nine districts and Boston")
        unit = by_area["citywide"].get("rate_unit")
        if unit not in RATE_UNITS or any(r.get("rate_unit") != unit for r in by_area.values()):
            raise Refused("rate unit outside the known list")
        if label == "BASE" and sid != MAIN_G1:
            raise Refused("the baseline row is not the published baseline")
        b = by_area["citywide"]
        b_complaints, b_units, b_rate, b_sup = ec._area_counts(b, "Boston")
        if b_sup:
            raise Refused("Boston under the minimum")
        rows.append({
            "label": label,
            "name": "Baseline" if label == "BASE" else EXISTING_NAMES.get(label),
            "spec": sid,
            "choices_changed": _choices_changed(sid),
            "part_year": label == PART_YEAR_LABEL,
            "divided_by": RATE_UNITS[unit],
            "boston_rate": b_rate,
            "districts": [_district_entry(by_area[d], d) for d in DISTRICTS],
        })
    if rows[0]["label"] != "BASE":
        raise Refused("the baseline is not the first row that was run")
    return rows, not_run


def sentence_for(above, below, counted):
    """The owner's rule for the headline's middle sentence."""
    if counted <= 0:
        raise Refused("no one-change row to count")
    if above == counted:
        return "higher_all"
    if above * 5 >= counted * 4:
        return "higher_almost"
    if below == counted:
        return "lower_all"
    if below * 5 >= counted * 4:
        return "lower_almost"
    return "mixed"


def headline_counts(rows):
    """For each district, the rule under four definitions of which rows count."""
    keep = {
        "run_rows": lambda r: r["label"] != "BASE",
        "without_part_year": lambda r: r["label"] != "BASE" and not r["part_year"],
        "with_baseline": lambda r: True,
        "one_choice_only": lambda r: r["label"] != "BASE" and r["choices_changed"] == 1,
    }
    out = []
    for i, d in enumerate(DISTRICTS):
        defs = {}
        for name in DEFINITIONS:
            above = below = counted = 0
            for r in rows:
                if not keep[name](r):
                    continue
                e = r["districts"][i]
                if e.get("hidden"):
                    continue
                counted += 1
                if e["rate"] > r["boston_rate"]:
                    above += 1
                elif e["rate"] < r["boston_rate"]:
                    below += 1
            defs[name] = {"above": above, "below": below, "counted": counted,
                          "sentence": sentence_for(above, below, counted)}
        out.append({"district": int(d), "sentence": defs["run_rows"]["sentence"], "definitions": defs})
    return out


def count_block(rows, g1_spec):
    """Boston and the nine districts for one count, taken from its one-change row."""
    r = next((x for x in rows if x["spec"] == g1_spec), None)
    if r is None:
        raise Refused("count specification missing from the one-change rows")
    return r


def wards_for(g2, g2_spec, split, district_totals):
    """Wards and pieces for one count (counts and rates only), and the unsplit wards' placement."""
    listed = set(split["pieces"])
    wards, by_ward, seen = [], {}, set()
    for w in WARDS:
        r = g2.get((g2_spec, "G2", w))
        if r is None or r.get("status") != "run":
            raise Refused("ward row missing")
        e = ec._ward_entry(r, {"ward": int(w)})
        e["pieces"] = []
        wards.append(e)
        by_ward[int(w)] = e
    piece_sums = {int(d): [0, 0] for d in DISTRICTS}
    unsplit = {}
    for (sid, geo, area), r in sorted(g2.items()):
        if sid != g2_spec:
            continue
        if geo == "G2":
            if area not in WARDS and area != "citywide":
                raise Refused("unexpected ward area in results.csv")
            continue
        if geo != "G2 ward-by-district piece":
            raise Refused("unexpected geography in results.csv")
        m = ec.PIECE_RE.match(area or "")
        if not m or m.group(1) not in WARDS or (m.group(2) != ec.NO_DISTRICT and m.group(2) not in DISTRICTS):
            raise Refused("unexpected ward piece in results.csv")
        if area not in listed:
            raise Refused("piece not on the run's split-ward list")
        if r.get("status") != "run":
            raise Refused("piece not computed")
        seen.add(area)
        if m.group(2) == ec.NO_DISTRICT:
            continue  # a piece with no district is on no district page
        c, u, _, _ = ec._area_counts(r, "piece")
        piece_sums[int(m.group(2))][0] += c
        piece_sums[int(m.group(2))][1] += u
        by_ward[int(m.group(1))]["pieces"].append(ec._ward_entry(r, {"district": int(m.group(2))}))
    if seen != listed:
        raise Refused("pieces in results.csv differ from the run's split-ward list")
    split_wards = sorted(str(e["ward"]) for e in wards if any(p for p in split["pieces"] if p.split("|")[0] == str(e["ward"])))
    if split_wards != sorted(split["split_wards"]):
        raise Refused("split wards differ from the run's split-ward list")
    for e in wards:
        if str(e["ward"]) not in split_wards:
            c, u = e["complaints"], e["rental_units"]
            unsplit[e["ward"]] = (c, u)
        e["pieces"].sort(key=lambda p: p["district"])
    # A ward split with a no-district piece only would have no piece here; keep the run's list.
    placed = ec.place_unsplit_wards(district_totals, piece_sums, unsplit)
    for e in wards:
        if e["ward"] in placed:
            e["district"] = placed[e["ward"]]
        e["split"] = str(e["ward"]) in split_wards
    return wards, placed


# ---------------------------------------------------------------- rental buildings

def _cells(dim, bands):
    """(band, area) -> (buildings, rental units) for every area, no-district and Boston included."""
    got = [b.get("band") for b in dim.get("bands", [])]
    if tuple(got) != bands:
        raise Refused("building bands differ from the expected list")
    cells = {}
    for b in dim["bands"]:
        for a in AREAS + (NO_DISTRICT_AREA, BOSTON_AREA):
            v = b.get(a) or {}
            cells[(b["band"], a)] = (ec._count(v.get("buildings"), "buildings"),
                                     ec._count(v.get("rental_units"), "rental units"))
    return cells


def _moves(bands, withheld):
    """Ways to change withheld cells together that keep every row and column total.

    Rows are bands, columns the nine districts, no district and Boston; Boston equals the other
    ten columns added up, row by row. A move adds +k and -k around a rectangle of withheld cells
    (the no-district column is never shown, so its cells always count as withheld).
    """
    open_cols = AREAS + (NO_DISTRICT_AREA,)

    def w(c):
        return c[1] == NO_DISTRICT_AREA or c in withheld
    out = []
    for r, s in itertools.permutations(bands, 2):
        for a, b in itertools.permutations(open_cols, 2):
            m = {(r, a): 1, (r, b): -1, (s, b): 1, (s, a): -1}
            if all(w(c) for c in m):
                out.append(m)
        for a in open_cols:
            m = {(r, a): 1, (r, BOSTON_AREA): 1, (s, a): -1, (s, BOSTON_AREA): -1}
            if all(w(c) for c in m):
                out.append(m)
    return out


def _reachable(cell, delta, moves, value, withheld, measure):
    for m in moves:
        if cell not in m:
            continue
        k = delta * m[cell]
        ok = True
        for x, sign in m.items():
            v = value[x] + k * sign
            if x[1] == NO_DISTRICT_AREA:
                lo, hi = 0, None
            elif withheld[x] == FEWER_THAN_5:
                lo, hi = 1, (SMALL_MAX if measure == 0 else None)
            else:
                lo, hi = SMALL_MAX + 1, None
            if v < lo or (hi is not None and v > hi):
                ok = False
                break
        if ok:
            return True
    return False


def unsafe_cells(bands, cells, withheld):
    """Withheld cells that the published figures pin down. Empty means safe.

    A cell of 1 to 4 buildings must be able to take every value from 1 to 4 in some table that
    agrees with everything shown; every other withheld cell, and every withheld rental-unit
    count, must be able to move by one. Each such table is found as a move (see _moves).
    """
    moves = _moves(bands, withheld)
    bad = []
    for measure in (0, 1):
        value = {c: v[measure] for c, v in cells.items()}
        for c, kind in sorted(withheld.items()):
            if measure == 0 and kind == FEWER_THAN_5:
                ok = all(_reachable(c, t - value[c], moves, value, withheld, measure)
                         for t in range(1, SMALL_MAX + 1) if t != value[c])
            else:
                ok = _reachable(c, 1, moves, value, withheld, measure) or \
                    _reachable(c, -1, moves, value, withheld, measure)
            if not ok:
                bad.append((("buildings", "rental units")[measure],) + c)
    return bad


def buildings_block(doc, run_manifest, main_row, d2_row, withheld_list=WITHHELD, expected_small=EXPECTED_SMALL):
    if doc.get("areas") != list(AREAS) + [NO_DISTRICT_AREA, BOSTON_AREA]:
        raise Refused("building areas differ from the expected list")
    if (doc.get("snapshot") or {}).get("manifest_sha256") != run_manifest:
        raise Refused("the buildings file is not from the run's snapshot")
    if not HEX40_RE.match(doc.get("code_commit") or ""):
        raise Refused("buildings code commit missing")
    frame = doc.get("frame") or {}
    totals = {a: (ec._count((frame.get(a) or {}).get("buildings"), "buildings"),
                  ec._count((frame.get(a) or {}).get("rental_units"), "rental units"))
              for a in AREAS + (NO_DISTRICT_AREA, BOSTON_AREA)}
    for i in (0, 1):
        if sum(totals[a][i] for a in AREAS + (NO_DISTRICT_AREA,)) != totals[BOSTON_AREA][i]:
            raise Refused("building totals do not add up to Boston")
    # The buildings file and the run agree: rental units = the main count's, buildings = the
    # per-100-buildings row's.
    for j, d in enumerate(DISTRICTS):
        if totals["district_%s" % d] != (d2_row["districts"][j]["rental_units"], main_row["districts"][j]["rental_units"]):
            raise Refused("building totals disagree with the run")
    dims = {x.get("id"): x for x in doc.get("dimensions", [])}
    out_dims = []
    small_found = []
    for dim_id, bands in BUILDING_DIMENSIONS.items():
        if dim_id not in dims:
            raise Refused("building dimension missing")
        cells = _cells(dims[dim_id], bands)
        for a in AREAS + (NO_DISTRICT_AREA, BOSTON_AREA):
            for i in (0, 1):
                if sum(cells[(b, a)][i] for b in bands) != totals[a][i]:
                    raise Refused("building bands do not add up to the totals")
        for b in bands:
            for i in (0, 1):
                if sum(cells[(b, a)][i] for a in AREAS + (NO_DISTRICT_AREA,)) != cells[(b, BOSTON_AREA)][i]:
                    raise Refused("building bands do not add up to Boston")
        withheld = {}
        for (b, a), (n, u) in cells.items():
            if a != NO_DISTRICT_AREA and 1 <= n <= SMALL_MAX:
                withheld[(b, a)] = FEWER_THAN_5
                small_found.append((dim_id, b, a))
        for d_id, b, a in withheld_list:
            if d_id == dim_id:
                if (b, a) not in cells or (b, a) in withheld or cells[(b, a)][0] <= SMALL_MAX:
                    raise Refused("a further withheld cell is missing, small or zero")
                withheld[(b, a)] = NOT_SHOWN
        bad = unsafe_cells(bands, cells, withheld)
        if bad:
            raise Refused("withheld building cells can be worked out from the totals")
        rows = []
        for b in bands:
            areas = {}
            for a in AREAS + (BOSTON_AREA,):
                if (b, a) in withheld:
                    areas[a] = {"shown": withheld[(b, a)]}
                else:
                    n, u = cells[(b, a)]
                    areas[a] = {"buildings": n, "rental_units": u}
            rows.append({"band": b, "areas": areas})
        out_dims.append({"id": dim_id, "bands": rows})
    if sorted(small_found) != sorted(expected_small):
        raise Refused("cells of 1 to 4 buildings differ from the expected list; work out the withheld cells again")
    return {
        "code_commit": doc["code_commit"],
        "totals": {a: {"buildings": totals[a][0], "rental_units": totals[a][1]} for a in AREAS + (BOSTON_AREA,)},
        "dimensions": out_dims,
        "age": age_block(dims, totals),
    }


def age_block(dims, totals):
    """Housing age: the seven year groups for the nine districts and Boston, and Boston's count of
    buildings with no recorded year. No district's no-year count is written. A group of 1 to 4
    buildings in a district is refused (the owner's rule: stop and report; no withholding here)."""
    if "age" not in dims:
        raise Refused("building dimension missing")
    cells = _cells(dims["age"], AGE_BANDS + (AGE_UNKNOWN,))
    for a in AREAS + (NO_DISTRICT_AREA, BOSTON_AREA):
        for i in (0, 1):
            if sum(cells[(b, a)][i] for b in AGE_BANDS + (AGE_UNKNOWN,)) != totals[a][i]:
                raise Refused("age groups do not add up to the totals")
    for b in AGE_BANDS + (AGE_UNKNOWN,):
        for i in (0, 1):
            if sum(cells[(b, a)][i] for a in AREAS + (NO_DISTRICT_AREA,)) != cells[(b, BOSTON_AREA)][i]:
                raise Refused("age groups do not add up to Boston")
    for b in AGE_BANDS:
        for a in AREAS + (BOSTON_AREA,):
            if 1 <= cells[(b, a)][0] <= SMALL_MAX:
                raise Refused("an age group has 1 to 4 buildings: stop and report")
    return {
        "bands": [{"band": b, "areas": {a: {"buildings": cells[(b, a)][0], "rental_units": cells[(b, a)][1]}
                                        for a in AREAS + (BOSTON_AREA,)}} for b in AGE_BANDS],
        "boston_no_year_buildings": cells[(AGE_UNKNOWN, BOSTON_AREA)][0],
    }


# ---------------------------------------------------------------- ordinance points

# The closed list read from the points file. The two point sources, by the file's own row names.
POINT_SOURCES = (("Problem Properties list", "problem_properties_list"),
                 ("Unpaid fines over $1,000", "unpaid_fines_over_1000"))
POINT_POSITIONS = ("all_tickets", "without_trash_and_snow")
INTRO_FACTS = ("per_owner_any_owner_reaches_threshold",
               "per_building_some_owner_reaches_threshold_all_tickets",
               "per_building_some_owner_reaches_threshold_without_trash_and_snow")


def _owner_count(v):
    """An owner count as published: 0 or 5 and over as the number; 1 to 4, or the file's own
    small-count mark, as "fewer than 5". Anything else is refused."""
    if v == FEWER_THAN_5:
        return {"shown": FEWER_THAN_5}
    if isinstance(v, bool) or not isinstance(v, int) or v < 0:
        raise Refused("an owner count is not a count")
    return {"shown": FEWER_THAN_5} if 1 <= v <= SMALL_MAX else v


def points_block(doc, digest):
    """The ordinance points figures, from a closed list: owners with at least one point in each
    district, the citywide within-two-points mark, two citywide point sources in both positions,
    and the three facts the intro states. Nothing else in the file is read."""
    by = doc.get("owners_with_at_least_one_point_by_district")
    if not isinstance(by, dict) or set(by) != {"District %s" % d for d in DISTRICTS}:
        raise Refused("district owner counts differ from the nine districts")
    within = doc.get("citywide_owners_within_two_points")
    if within != FEWER_THAN_5:
        raise Refused("the within-two-points figure is not the small-count mark")
    src = doc.get("citywide_point_sources")
    if not isinstance(src, dict) or not all(isinstance(src.get(k), dict) for k in POINT_POSITIONS):
        raise Refused("point sources missing")
    facts = doc.get("intro_facts")
    if not isinstance(facts, dict) or not all(isinstance(facts.get(k), bool) for k in INTRO_FACTS):
        raise Refused("intro facts missing")
    sources = {}
    for pos in POINT_POSITIONS:
        sources[pos] = {}
        for name, key in POINT_SOURCES:
            if name not in src[pos]:
                raise Refused("point source missing")
            sources[pos][key] = _owner_count(src[pos][name])
    return {
        "input_file_sha256": digest,
        "intro_facts": {k: facts[k] for k in INTRO_FACTS},
        "owners_with_at_least_one_point": {"district_%s" % d: _owner_count(by["District %s" % d]) for d in DISTRICTS},
        "citywide_owners_within_two_points": {"shown": FEWER_THAN_5},
        "point_sources": sources,
    }


# ---------------------------------------------------------------- built before 1920 (T13l)

BEFORE_1920_BANDS = ("built <1900", "built 1900-1919")


def share_half_up(part, whole):
    """part / whole as a percentage with one decimal, from the exact fraction, rounded half up."""
    if whole <= 0 or part < 0 or part > whole:
        raise Refused("a share outside 0 to 100 percent")
    tenths = fractions.Fraction(part * 1000, whole)
    q = int((tenths * 2 + 1) // 2)
    return "%d.%d" % (q // 10, q % 10)


def before_1920_block(age):
    """The nine districts and Boston (in that order): rental buildings in the two groups before
    1920, rental buildings with a recorded year, and the share. Buildings only; summed from the
    housing-age groups already exported, so no other figure enters."""
    bands = {b["band"]: b["areas"] for b in age["bands"]}
    if list(bands)[:2] != list(BEFORE_1920_BANDS):
        raise Refused("the housing-age groups are not in the expected order")
    out = {}
    for a in AREAS + (BOSTON_AREA,):
        pre = sum(bands[b][a]["buildings"] for b in BEFORE_1920_BANDS)
        rec = sum(bands[b][a]["buildings"] for b in AGE_BANDS)
        out[a] = {"built_before_1920": pre, "recorded_year": rec, "share_percent": share_half_up(pre, rec)}
    return out


# ---------------------------------------------------------------- inspector citations (T13o)

CITATION_COUNTS = (("buildings_with_a_citation", "buildings_with_a_citation_per_1000_rental_units"),
                   ("citations", "citations_per_1000_rental_units"))


def rate_half_up(count, units):
    """count x 1000 / units from the exact fraction, rounded half up to two decimals, as text."""
    if units <= 0 or count < 0:
        raise Refused("a rate without a positive denominator")
    hundredths = fractions.Fraction(count * 100000, units)
    q = int((hundredths * 2 + 1) // 2)
    return "%d.%02d" % (q // 100, q % 100)


def citations_block(doc, main_count):
    """The nine districts and Boston (in that order): rental buildings with at least one 2025
    citation and the number of citations, each per 1,000 rental units, and the rental units. The
    rental units must be the complaints section's main count; each rate must be the exact fraction
    rounded half up; a count under the 20 minimum keeps no rate."""
    areas = doc.get("areas")
    names = ["District %s" % d for d in DISTRICTS] + ["Boston"]
    if not isinstance(areas, dict) or set(areas) != set(names):
        raise Refused("citation areas differ from the nine districts and Boston")
    units = {"District %s" % d["district"]: d["rental_units"] for d in main_count["districts"]}
    units["Boston"] = main_count["boston"]["rental_units"]
    out = {}
    for name, key in zip(names, AREAS + (BOSTON_AREA,)):
        a = areas[name]
        if not isinstance(a, dict):
            raise Refused("a citation area is not a record")
        u = a.get("rental_units")
        if isinstance(u, bool) or not isinstance(u, int) or u != units[name]:
            raise Refused("citation rental units differ from the complaints section's main count")
        row = {}
        for count_key, rate_key in CITATION_COUNTS:
            c = a.get(count_key)
            if isinstance(c, bool) or not isinstance(c, int) or c < 0:
                raise Refused("a citation count is not a count")
            row[count_key] = c
            if c >= MIN_COMPLAINTS:
                if a.get(rate_key) != rate_half_up(c, u):
                    raise Refused("a citation rate is not the exact fraction rounded half up")
                row[rate_key] = a[rate_key]
        row["rental_units"] = u
        out[key] = row
    return out


# ---------------------------------------------------------------- the whole export

def build_districts(run_dir, buildings_dir, pins_run=PINNED_RUN, pins_buildings=PINNED_BUILDINGS,
                    snapshot_date=None, run_date=None, withheld=WITHHELD, expected_small=EXPECTED_SMALL,
                    points_dir=None, pins_points=PINNED_POINTS, citations_dir=None, pins_citations=PINNED_CITATIONS):
    for d in (snapshot_date, run_date):
        if d is None or not DATE_RE.match(d):
            raise Refused("snapshot and run dates must be YYYY-MM-DD")
    run_dir = os.path.abspath(run_dir)
    buildings_dir = os.path.abspath(buildings_dir)
    raw, hashes = {}, {}
    for name in ("results.csv", "verdicts.json", "descriptive.json", "run_info.json"):
        raw[name], hashes[name] = read_pinned(run_dir, name, pins_run)
    name = "district_buildings_by_band.json"
    raw[name], hashes[name] = read_pinned(buildings_dir, name, pins_buildings)
    docs = {n: json.loads(raw[n].decode("utf-8")) for n in ("verdicts.json", "descriptive.json", "run_info.json")}
    bdoc = json.loads(raw[name].decode("utf-8"))
    if points_dir is None:
        raise Refused("the points folder is required")
    pname = "for_page_v2.json"
    praw, pdigest = read_pinned(os.path.abspath(points_dir), pname, pins_points)
    points = points_block(json.loads(praw.decode("utf-8")), pdigest)
    if citations_dir is None:
        raise Refused("the citations folder is required")
    craw, _ = read_pinned(os.path.abspath(citations_dir), "for_page_rates.json", pins_citations)
    cdoc = json.loads(craw.decode("utf-8"))

    g1 = docs["verdicts.json"]["by_geography"]["G1"]
    if g1.get("baseline_spec_id") != MAIN_G1:
        raise Refused("verdicts baseline is not the published baseline")
    one_change, g2 = _scan_results(raw["results.csv"], {MAIN_G2, WIDER_G2})
    all_rows = dict(((sid, "G1", a), r) for _, sid, _, by in one_change for a, r in by.items())
    all_rows.update(g2)
    ref = ec._provenance_consistent(docs, all_rows)

    rows, not_run = one_change_rows(one_change)
    slots = g1["slot_spec_ids"]
    for r in rows:
        if r["label"] in slots and slots[r["label"]] != r["spec"]:
            raise Refused("verdicts and results disagree on a specification")
    for label in not_run:
        if label not in slots:
            raise Refused("a row not run is not a slot in verdicts.json")
    for i, d in enumerate(DISTRICTS):
        a = g1["areas"].get(d) or {}
        if a.get("baseline_class998") != rows[0]["districts"][i].get("class_99_8"):
            raise Refused("verdicts and results disagree on a baseline class")

    split = docs["descriptive.json"]["split_wards_rental_unit_share_by_district"]
    counts, placements = [], []
    for key, g1_spec, g2_spec in COUNTS:
        r = count_block(rows, g1_spec)
        if any(e.get("hidden") for e in r["districts"]):
            raise Refused("a district under the minimum in a count shown on the page")
        totals = {e["district"]: (e["complaints"], e["rental_units"]) for e in r["districts"]}
        wards, placed = wards_for(g2, g2_spec, split, totals)
        placements.append(placed)
        b = g2.get((g2_spec, "G2", "citywide"))
        if b is None:
            raise Refused("ward citywide row missing")
        bc, bu, brate, _ = ec._area_counts(b, "Boston")
        rb = next(x for x in one_change if x[1] == g1_spec)[3]["citywide"]
        if (bc, bu) != ec._area_counts(rb, "Boston")[:2]:
            raise Refused("ward and district Boston totals disagree")
        counts.append({
            "count": key,
            "spec": g1_spec,
            "boston": {"complaints": bc, "rental_units": bu, "rate": r["boston_rate"]},
            "districts": r["districts"],
            "wards": wards,
        })
    if placements[0] != placements[1]:
        raise Refused("the unsplit wards fall in different districts under the two counts")

    d2 = next((x for x in rows if x["label"] == "D2"), None)
    if d2 is None:
        raise Refused("the per-100-buildings row is missing")
    buildings = buildings_block(bdoc, ref["manifest_sha256"], rows[0], d2, withheld, expected_small)

    return {
        "provenance": {
            "engine_commit": ref["git_commit"],
            "snapshot_date": snapshot_date,
            "run_date": run_date,
            "snapshot_manifest_sha256": ref["manifest_sha256"],
            "ward_layer_manifest_sha256": ref["ward_layer_manifest_sha256"],
            "buildings_code_commit": buildings.pop("code_commit"),
            "input_files_sha256": {n: hashes[n] for n in sorted(hashes)},
        },
        "counts": counts,
        "one_change": {"not_run": not_run, "rows": rows},
        "headline": headline_counts(rows),
        "buildings": buildings,
        "ordinance_points": points,
        "age_before_1920": before_1920_block(buildings["age"]),
        "citations_2025": citations_block(cdoc, counts[0]),
    }


def dump(data):
    return json.dumps(data, indent=2, ensure_ascii=True) + "\n"


def write_out(data, out, *folders):
    out = os.path.abspath(out)
    for folder in folders:
        folder = os.path.abspath(folder)
        if os.path.commonpath([out, folder]) == folder:
            raise Refused("the output may not be written inside an input folder")
    if not out.endswith(".json"):
        raise Refused("the output must be a .json file")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        f.write(dump(data))


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--run-dir", required=True)
    p.add_argument("--buildings-dir", required=True)
    p.add_argument("--points-dir", required=True)
    p.add_argument("--citations-dir", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--snapshot-date", required=True, help="YYYY-MM-DD; the run's outputs do not carry it")
    p.add_argument("--run-date", required=True, help="YYYY-MM-DD (UTC); the run's outputs do not carry it")
    a = p.parse_args(argv)
    try:
        data = build_districts(a.run_dir, a.buildings_dir, PINNED_RUN, PINNED_BUILDINGS,
                               a.snapshot_date, a.run_date, points_dir=a.points_dir,
                               citations_dir=a.citations_dir)
        write_out(data, a.out, a.run_dir, a.buildings_dir, a.points_dir, a.citations_dir)
    except Refused as e:
        print("Refused: %s" % e, file=sys.stderr)
        return 2
    print("Wrote %s" % a.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
