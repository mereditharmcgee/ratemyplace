"""Export the council preview's counts from a verified main-run output folder.

    python -I -B export_counts.py --run-dir RUN_DIR --out data/counts.json \
        --snapshot-date YYYY-MM-DD --run-date YYYY-MM-DD

Reads only the files named in PINNED, each checked against its pinned SHA-256 before it is
parsed, and refuses any other file. Writes counts only, from a closed list (see README.md).
Standard library only. Computes nothing that is not already in the outputs.
"""

import argparse
import csv
import hashlib
import io
import json
import os
import re
import sys

# The main run's output files this export may read, with the SHA-256 each must have. These
# equal the run's own checksum list. Nothing else in the run folder is ever opened.
PINNED = {
    "results.csv": "c154904cc21be85d01b756982675fe63de8f465947ec2bd5aa3223160795e3a5",
    "verdicts.json": "b8fdc3a6a267b8a02c8828bac3d0e9f9f98fb32eaa8ad08248e64812c0f1d3dd",
    "descriptive.json": "e005794b5ca47cfecd7a2bb36bd5e375fc23f35ca2a52586e992c814837a790e",
    "run_info.json": "422e83ba073b2f93a287cb8faa1620ccd8025672a97ccba17ddc8d3c24590ae5",
}
# The most the allow-list may ever hold. A name outside this set is refused even if pinned.
ALLOW_LIST_CEILING = frozenset(
    {"results.csv", "verdicts.json", "funnels.json", "descriptive.json", "run_info.json"}
)

BASELINE_G1 = "P1.C1.D1.O1.G1.Y2025.Q0"
BASELINE_G2 = "P1.C1.D1.O1.G2.Y2025.Q0"
DISTRICTS = [str(n) for n in range(1, 10)]
WARDS = [str(n) for n in range(1, 23)]
MIN_COMPLAINTS = 20

# Fixed vocabulary: every text value written to counts.json is one of these (README.md).
CLASSES = ("within", "above", "below")
UNDER_MINIMUM = "under the minimum"
NO_DISTRICT = "no district"
# District 7 one change at a time: (slot in the run's verdicts, label as in the results summary's Table 2).
VARIANTS = (
    ("BASE", "Baseline"),
    ("C2", "One per issue per building per 7 days"),
    ("C3", "Share of buildings with a complaint (%)"),
    ("D2", "Per 100 rental buildings"),
    ("D4", "Adding lots without a usable unit count"),
    ("O2", "Private owners only"),
    ("O2-D4", "Private owners, lots added"),
    ("O3", "Private, not subsidized or nonprofit"),
    ("O3-D4", "Same, lots added"),
    ("O4a", "1 to 3 units"),
    ("O4b", "4 to 6 units"),
    ("O4c", "7 to 49 units"),
    ("O4d", "50 or more units"),
    ("P2", "Emergencies only"),
    ("P3", "Without general living conditions"),
    ("P4", "Inspector citations only"),
    ("P5", "Complaint followed by a citation within 60 days"),
    ("Q1", "Older address matching"),
    ("Q2", "Without old records still open"),
    ("Q3", "Without invalid or no-violation closures"),
    ("Y2023", "2023"),
    ("Y2024", "2024"),
)
VARIANT_LABELS = tuple(label for _, label in VARIANTS)

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
HEX64_RE = re.compile(r"^[0-9a-f]{64}$")
HEX40_RE = re.compile(r"^[0-9a-f]{40}$")
PIECE_RE = re.compile(r"^(\d{1,2})\|(\d|no district)$")


class Refused(Exception):
    """The export will not go on. The message names no data value."""


def read_pinned(run_dir, name, pins):
    """Return the bytes of one allowed file after checking its SHA-256. Refuse anything else."""
    if name not in pins or name not in ALLOW_LIST_CEILING:
        raise Refused("not on the allow-list: %s" % name)
    if os.path.basename(name) != name:
        raise Refused("allow-list names are plain file names")
    path = os.path.join(run_dir, name)
    if os.path.islink(path) or not os.path.isfile(path):
        raise Refused("missing or not a regular file: %s" % name)
    with open(path, "rb") as f:
        data = f.read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != pins[name]:
        raise Refused("SHA-256 does not match the pinned value: %s" % name)
    return data, digest


def _num(s, what):
    try:
        v = float(s)
    except (TypeError, ValueError):
        raise Refused("not a number: %s" % what)
    if v != v or v in (float("inf"), float("-inf")):
        raise Refused("not a finite number: %s" % what)
    return v


def _count(s, what):
    v = _num(s, what)
    if v < 0 or v != int(v):
        raise Refused("not a whole count: %s" % what)
    return int(v)


def _bool(s, what):
    if s == "True":
        return True
    if s == "False":
        return False
    raise Refused("not a true/false flag: %s" % what)


def _class(s, what):
    if s not in CLASSES:
        raise Refused("class outside the fixed vocabulary: %s" % what)
    return s


def _rows_by_spec(results_bytes, wanted):
    """Rows of results.csv for the wanted specification ids, keyed by (spec_id, geography, area)."""
    text = results_bytes.decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text, newline=""))
    out = {}
    for row in reader:
        sid = row.get("spec_id")
        if sid in wanted:
            key = (sid, row.get("geography"), row.get("area"))
            if key in out:
                raise Refused("duplicate row in results.csv for one specification and area")
            out[key] = row
    return out


def _provenance_consistent(docs, rows):
    keys = ("manifest_sha256", "ward_layer_manifest_sha256", "git_commit", "scope")
    ref = {k: docs["run_info.json"].get(k) for k in keys}
    for name, doc in docs.items():
        for k in keys:
            if doc.get(k) != ref[k]:
                raise Refused("provenance differs between output files: %s" % k)
    for row in rows.values():
        for k in keys:
            if row.get(k) != ref[k]:
                raise Refused("provenance differs in results.csv: %s" % k)
    if ref["scope"] != "full":
        raise Refused("not a full run")
    if not HEX64_RE.match(ref["manifest_sha256"] or "") or not HEX64_RE.match(ref["ward_layer_manifest_sha256"] or ""):
        raise Refused("manifest hashes missing")
    if not HEX40_RE.match(ref["git_commit"] or ""):
        raise Refused("engine commit missing")
    if docs["run_info.json"].get("open_decisions") != []:
        raise Refused("the run has open decisions")
    pre = docs["run_info.json"].get("preflight") or {}
    if pre.get("baseline_against_published") != "MATCH":
        raise Refused("the run's baseline pre-flight did not match")
    return ref


def _row(rows, sid, geo, area):
    r = rows.get((sid, geo, area))
    if r is None:
        raise Refused("row missing in results.csv")
    if r.get("status") != "run":
        raise Refused("row not computed in results.csv")
    return r


def _area_counts(r, what):
    complaints = _count(r["events"], what + " complaints")
    units = _count(r["exposure"], what + " rental units")
    rate = _num(r["rate"], what + " rate")
    suppressed = _bool(r["suppressed"], what + " suppressed")
    if suppressed != (complaints < MIN_COMPLAINTS):
        raise Refused("suppression flag disagrees with the 20-complaint minimum")
    return complaints, units, rate, suppressed


def build_counts(run_dir, pins=PINNED, snapshot_date=None, run_date=None):
    for d in (snapshot_date, run_date):
        if d is None or not DATE_RE.match(d):
            raise Refused("snapshot and run dates must be YYYY-MM-DD")
    run_dir = os.path.abspath(run_dir)
    raw = {}
    hashes = {}
    for name in ("results.csv", "verdicts.json", "descriptive.json", "run_info.json"):
        raw[name], hashes[name] = read_pinned(run_dir, name, pins)
    docs = {n: json.loads(raw[n].decode("utf-8")) for n in ("verdicts.json", "descriptive.json", "run_info.json")}

    g1 = docs["verdicts.json"]["by_geography"]["G1"]
    if g1.get("baseline_spec_id") != BASELINE_G1:
        raise Refused("verdicts baseline is not the published baseline")
    slots = g1["slot_spec_ids"]
    wanted = {BASELINE_G1, BASELINE_G2}
    for slot, _ in VARIANTS:
        if slot not in slots:
            raise Refused("slot missing in verdicts.json")
        wanted.add(slots[slot])
    if slots["BASE"] != BASELINE_G1:
        raise Refused("slot BASE is not the published baseline")
    rows = _rows_by_spec(raw["results.csv"], wanted)
    ref = _provenance_consistent(docs, rows)

    # Boston and the nine districts at baseline.
    c, u, rate, sup = _area_counts(_row(rows, BASELINE_G1, "G1", "citywide"), "Boston")
    boston = {"complaints": c, "rental_units": u, "rate": rate}
    areas = g1["areas"]
    districts = []
    for d in DISTRICTS:
        r = _row(rows, BASELINE_G1, "G1", d)
        c, u, rate, sup = _area_counts(r, "district")
        a = areas.get(d)
        if a is None or a.get("area") != d:
            raise Refused("district missing in verdicts.json")
        if a.get("baseline_class998") != r["class99.8"]:
            raise Refused("verdicts and results disagree on a baseline class")
        entry = {"district": int(d), "complaints": UNDER_MINIMUM if sup else c, "rental_units": u}
        if sup:
            entry["rate"] = UNDER_MINIMUM
        else:
            entry.update({
                "rate": rate,
                "lower_95": _num(r["lo95"], "limit"),
                "upper_95": _num(r["hi95"], "limit"),
                "class_95": _class(r["class95"], "class"),
                "lower_99_8": _num(r["lo99.8"], "limit"),
                "upper_99_8": _num(r["hi99.8"], "limit"),
                "class_99_8": _class(r["class99.8"], "class"),
            })
        entry["bar_share"] = _num(a["share"], "bar share")
        entry["full_grid_share"] = _num(a["full_grid_share"], "full-grid share")
        entry["full_grid_cells"] = _count(a["full_grid_cells_shown"], "full-grid cells")
        districts.append(entry)
    extra = {k for (sid, geo, k) in rows if sid == BASELINE_G1 and geo == "G1"} - set(DISTRICTS) - {"citywide"}
    if extra:
        raise Refused("unexpected district area in results.csv")

    # District 7 against Boston, one change at a time.
    d7 = []
    for slot, label in VARIANTS:
        sid = slots[slot]
        r = _row(rows, sid, "G1", "7")
        b = _row(rows, sid, "G1", "citywide")
        c, u, rate, sup = _area_counts(r, "District 7 variant")
        entry = {"variant": label, "boston": _num(b["rate"], "Boston variant rate")}
        if sup:
            entry["district_7"] = UNDER_MINIMUM
        else:
            entry.update({
                "district_7": rate,
                "upper_95": _num(r["hi95"], "limit"),
                "upper_99_8": _num(r["hi99.8"], "limit"),
                "width_99_8": _num(r["width998_over_target"], "width"),
            })
        d7.append(entry)

    # Wards and the pieces of split wards, baseline only. Counts only: no class, limit or rank.
    # Under 20 complaints: complaints and rental units, no rate (see _ward_entry).
    split = docs["descriptive.json"]["split_wards_rental_unit_share_by_district"]
    listed_pieces = set(split["pieces"])
    wards = []
    seen_pieces = set()
    for w in WARDS:
        r = _row(rows, BASELINE_G2, "G2", w)
        wards.append(_ward_entry(r, {"ward": int(w)}))
    by_ward = {int(w): e for w, e in zip(WARDS, wards)}
    for (sid, geo, area), r in sorted(rows.items()):
        if sid != BASELINE_G2:
            continue
        if geo == "G2":
            if area not in WARDS and area != "citywide":
                raise Refused("unexpected ward area in results.csv")
            continue
        if geo != "G2 ward-by-district piece":
            raise Refused("unexpected geography in results.csv")
        m = PIECE_RE.match(area or "")
        if not m or m.group(1) not in WARDS or (m.group(2) != NO_DISTRICT and m.group(2) not in DISTRICTS):
            raise Refused("unexpected ward piece in results.csv")
        if area not in listed_pieces:
            raise Refused("piece not on the run's split-ward list")
        seen_pieces.add(area)
        district = m.group(2) if m.group(2) == NO_DISTRICT else int(m.group(2))
        if r.get("status") != "run":
            raise Refused("piece not computed")
        by_ward[int(m.group(1))].setdefault("pieces", []).append(_ward_entry(r, {"district": district}))
    if seen_pieces != listed_pieces:
        raise Refused("pieces in results.csv differ from the run's split-ward list")
    split_wards = sorted(str(e["ward"]) for e in wards if "pieces" in e)
    if split_wards != sorted(split["split_wards"]):
        raise Refused("split wards differ from the run's split-ward list")
    for e in wards:
        e.setdefault("pieces", [])
        e["pieces"].sort(key=lambda p: (p["district"] == NO_DISTRICT, p["district"] if p["district"] != NO_DISTRICT else 0))

    # Place each unsplit ward in its council district (see place_unsplit_wards).
    totals = {}
    for d in DISTRICTS:
        c, u, _, _ = _area_counts(_row(rows, BASELINE_G1, "G1", d), "district")
        totals[int(d)] = (c, u)
    piece_sums = {k: [0, 0] for k in totals}
    unsplit = {}
    for (sid, geo, area), r in rows.items():
        if sid != BASELINE_G2:
            continue
        c, u, _, _ = _area_counts(r, "ward")
        if geo == "G2 ward-by-district piece":
            dist = area.split("|")[1]
            if dist != NO_DISTRICT:
                piece_sums[int(dist)][0] += c
                piece_sums[int(dist)][1] += u
        elif area in WARDS and area not in split_wards:
            unsplit[int(area)] = (c, u)
    placed = place_unsplit_wards(totals, piece_sums, unsplit)
    for e in wards:
        if e["ward"] in placed:
            e["district"] = placed[e["ward"]]

    return {
        "provenance": {
            "engine_commit": ref["git_commit"],
            "snapshot_date": snapshot_date,
            "run_date": run_date,
            "snapshot_manifest_sha256": ref["manifest_sha256"],
            "ward_layer_manifest_sha256": ref["ward_layer_manifest_sha256"],
            "input_files_sha256": {n: hashes[n] for n in sorted(hashes)},
        },
        "boston": boston,
        "districts": districts,
        "district_7_variants": d7,
        "wards": wards,
    }


def place_unsplit_wards(totals, piece_sums, unsplit):
    """Assign each unsplit ward to one council district.

    The rule: for every district, the baseline complaints and the baseline rental units of its
    ward pieces plus its whole (unsplit) wards must both equal the district's baseline totals
    exactly. There must be exactly one such assignment; none, or more than one, is refused.
    totals: district -> (complaints, units); piece_sums: district -> [complaints, units] of its
    pieces; unsplit: ward -> (complaints, units). Returns ward -> district.
    """
    need = {}
    for d, (c, u) in totals.items():
        rc, ru = c - piece_sums[d][0], u - piece_sums[d][1]
        if rc < 0 or ru < 0:
            raise Refused("ward placement: a district's pieces exceed its totals")
        need[d] = [rc, ru]
    order = sorted(unsplit)
    n = len(order)
    if n > 22:
        raise Refused("ward placement: too many unsplit wards")
    # Every subset of unsplit wards by its (complaints, units) sum, as bit masks.
    sums_c = [0] * (1 << n)
    sums_u = [0] * (1 << n)
    for m in range(1, 1 << n):
        low = m & -m
        i = low.bit_length() - 1
        sums_c[m] = sums_c[m ^ low] + unsplit[order[i]][0]
        sums_u[m] = sums_u[m ^ low] + unsplit[order[i]][1]
    wanted = {tuple(v) for v in need.values()}
    by_sum = {}
    for m in range(1 << n):
        key = (sums_c[m], sums_u[m])
        if key in wanted:
            by_sum.setdefault(key, []).append(m)
    districts = sorted(need)
    full = (1 << n) - 1
    solutions = []
    chosen = {}

    def walk(k, used):
        if len(solutions) > 1:
            return
        if k == len(districts):
            if used == full:
                solutions.append(dict(chosen))
            return
        d = districts[k]
        for m in by_sum.get(tuple(need[d]), []):
            if m & used == 0:
                chosen[d] = m
                walk(k + 1, used | m)
                del chosen[d]

    walk(0, 0)
    solutions = [{order[i]: d for d, m in s.items() for i in range(n) if m >> i & 1} for s in solutions]
    if not solutions:
        raise Refused("ward placement: no assignment of unsplit wards matches the district totals")
    if len(solutions) > 1:
        raise Refused("ward placement: more than one assignment of unsplit wards matches the district totals")
    return solutions[0]


def _ward_entry(r, head):
    """A ward or piece: complaints and rental units always; the rate only at 20 complaints or more.

    _area_counts has already refused a suppression flag that disagrees with the minimum, so a
    suppressed row here is exactly a row with fewer than 20 complaints. Such a row gets no
    "rate" key at all.
    """
    c, u, rate, sup = _area_counts(r, "ward")
    e = dict(head)
    e.update({"complaints": c, "rental_units": u})
    if not sup:
        e["rate"] = rate
    return e


def dump(counts):
    return json.dumps(counts, indent=2, ensure_ascii=True) + "\n"


def write_counts(counts, out, run_dir):
    out = os.path.abspath(out)
    run_dir = os.path.abspath(run_dir)
    if os.path.commonpath([out, run_dir]) == run_dir:
        raise Refused("the output may not be written inside the run folder")
    if not out.endswith(".json"):
        raise Refused("the output must be a .json file")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        f.write(dump(counts))


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--run-dir", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--snapshot-date", required=True, help="YYYY-MM-DD; the run's outputs do not carry it")
    p.add_argument("--run-date", required=True, help="YYYY-MM-DD (UTC); the run's outputs do not carry it")
    a = p.parse_args(argv)
    try:
        counts = build_counts(a.run_dir, PINNED, a.snapshot_date, a.run_date)
        write_counts(counts, a.out, a.run_dir)
    except Refused as e:
        print("Refused: %s" % e, file=sys.stderr)
        return 2
    print("Wrote %s" % a.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
