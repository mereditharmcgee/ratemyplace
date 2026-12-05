"""Export the figures and the map geometry for the three council-scope views (ward map, complaint types,
heat complaints by month) and the district one-pagers.

    python -I -B export_views.py --run-dir RUN_DIR --aggregates-dir AGG_DIR --ward-geo-dir WARD_RAW_DIR \
        --district-geo-dir SNAPSHOT_RAW_DIR

Reads only pinned files, each checked against its SHA-256 before it is parsed:
  results.csv               the main run's results (the same file and pin as export_districts.py), for the 2025
                            inspector citations by ward and ward piece (P4.C1.D1.O1.G2.Y2025.Q0), the citations by
                            district (P4 at G1, tied to citations_2025 in data/districts.json), the complaints by ward
                            piece (the main count's G2 rows, for the rate of a piece under 20) and the engine's four
                            complaint groups for 2025 (tied to the complaint types below);
  views_aggregates.json     district and Boston totals worked out privately with the same engine on the same
                            snapshot: 2025 complaints by the engine's complaint types, and heat complaints by month;
  ward_boundaries.geojson   the ward layer the run used (its manifest hash is the run's ward_layer_manifest_sha256);
  council_districts.geojson the snapshot's council district boundaries (the snapshot the run used).
and data/districts.json in this folder, read only to tie figures to the district pages.

Writes data/views.json (figures) and data/wards-geo.json (simplified ward and district outlines, as SVG paths, with
the ward and district numbers only: no councilor names or any other field). Standard library only. Nothing here is by
owner, building or address.
"""

import argparse
import csv
import hashlib
import io
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import export_counts as ec  # noqa: E402  (reused, not changed)
import export_districts as ed  # noqa: E402  (reused, not changed)

Refused = ec.Refused

PINNED_AGGREGATES = {"views_aggregates.json": "6142e62c0ec7e780341a8727237438c76ae6ccb680d441e5f26358c117d5c18a"}
PINNED_WARD_GEO = {"ward_boundaries.geojson": "af85a4f2e33e22210065806c4bb130f80f8fca9eb18576b892989d7606e8e23a"}
PINNED_DISTRICT_GEO = {"council_districts.geojson": "ef7fbe241cb8d764c7821e5809773aa841df365147912443e3261fa490993306"}

DISTRICTS = ec.DISTRICTS
WARDS = ec.WARDS
MAIN_G1 = ed.MAIN_G1
MAIN_G2 = ed.MAIN_G2
P4_G1 = "P4.C1.D1.O1.G1.Y2025.Q0"
P4_G2 = "P4.C1.D1.O1.G2.Y2025.Q0"
# The engine's complaint types (pipeline rules.living_bucket), in the order the views list them, and the engine's four
# groups (engine.FOUR_GROUPS at 447a560) that results.csv carries as mix_* columns.
BUCKETS = ("heat", "pests_interior", "utilities", "mold_ventilation", "living_conditions", "maintenance",
           "unsafe_dangerous", "other_living")
FOUR_GROUPS = {"pests_residential": ("pests_interior",), "general_living_conditions": ("living_conditions",),
               "heat": ("heat",), "utilities_mold_upkeep_unsafe": ("utilities", "maintenance", "mold_ventilation",
                                                                   "unsafe_dangerous", "other_living")}
FIRST_MONTH = "2023-01"
LAST_COMPLETE_MONTH = "2026-10"   # the snapshot was taken 2026-11-17

# Map frame: an equirectangular projection at Boston's latitude, cropped on the east at CLIP_EAST so the outer harbor
# islands (part of Ward 1 and District 3, no rental units) fall off the edge.
LAT0 = 42.32
WIDTH = 600.0
CLIP_EAST = -70.965
SIMPLIFY = 0.6          # Douglas-Peucker tolerance, in map units (WIDTH wide)
# Label points (longitude, latitude) for the two shapes whose centre falls in the harbor, off the cropped map.
LABEL_AT = {"ward": {"1": (-71.025, 42.377)}, "district": {"3": (-71.062, 42.296)}}
# District labels moved off a ward label they would cover (map units).
NUDGE = {"4": (0, 24), "5": (-36, 0), "9": (-30, 14)}


def read_pinned(folder, name, pins):
    """The bytes of one pinned file after checking its SHA-256 (as export_districts.read_pinned)."""
    if name not in pins or os.path.basename(name) != name:
        raise Refused("not on the allow-list: %s" % name)
    path = os.path.join(folder, name)
    if os.path.islink(path) or not os.path.isfile(path):
        raise Refused("missing or not a regular file: %s" % name)
    with open(path, "rb") as f:
        data = f.read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != pins[name]:
        raise Refused("SHA-256 does not match the pinned value: %s" % name)
    return data, digest


# ---------------------------------------------------------------- results.csv

def scan(results_bytes):
    """(spec_id, geography, area) -> row, for the specifications the views use."""
    want = {MAIN_G1, MAIN_G2, P4_G1, P4_G2}
    out = {}
    for row in csv.DictReader(io.StringIO(results_bytes.decode("utf-8-sig"), newline="")):
        if row.get("spec_id") not in want:
            continue
        key = (row["spec_id"], row["geography"], row["area"])
        if key in out:
            raise Refused("duplicate row in results.csv")
        out[key] = row
    return out


def entry(row, what):
    """Count, rental units and the run's rate, kept whatever the count (the new views show small numbers with a flag)."""
    c, u, rate, _ = ec._area_counts(row, what)
    return {"n": c, "units": u, "rate": rate}


def wards_block(rows, districts_json):
    """Each ward: complaints (main count) and inspector citations (2025), whole ward and pieces. Complaints are tied
    to data/districts.json number for number."""
    main = districts_json["counts"][0]
    if main["count"] != "main" or main["spec"] != MAIN_G1:
        raise Refused("districts.json's first count is not the main count")
    by_ward = {w["ward"]: w for w in main["wards"]}
    out = []
    for w in WARDS:
        rc, rp = rows.get((MAIN_G2, "G2", w)), rows.get((P4_G2, "G2", w))
        if rc is None or rp is None:
            raise Refused("ward row missing")
        c, p = entry(rc, "ward"), entry(rp, "ward")
        dj = by_ward[int(w)]
        if (c["n"], c["units"]) != (dj["complaints"], dj["rental_units"]) or ("rate" in dj and dj["rate"] != c["rate"]):
            raise Refused("ward complaints differ from districts.json")
        if p["units"] != c["units"]:
            raise Refused("citation rental units differ from the complaints' main count")
        e = {"ward": int(w), "split": dj["split"], "complaints": c, "citations": p, "pieces": []}
        if not dj["split"]:
            e["district"] = dj["district"]
        for piece in dj["pieces"]:
            area = "%s|%d" % (w, piece["district"])
            pc, pp = rows.get((MAIN_G2, "G2 ward-by-district piece", area)), rows.get((P4_G2, "G2 ward-by-district piece", area))
            if pc is None or pp is None:
                raise Refused("piece row missing")
            ce, pe = entry(pc, "piece"), entry(pp, "piece")
            if (ce["n"], ce["units"]) != (piece["complaints"], piece["rental_units"]) or \
                    ("rate" in piece and piece["rate"] != ce["rate"]):
                raise Refused("piece complaints differ from districts.json")
            if pe["units"] != ce["units"]:
                raise Refused("piece citation units differ")
            e["pieces"].append({"district": piece["district"], "complaints": ce, "citations": pe})
        out.append(e)
    b = rows.get((P4_G2, "G2", "citywide"))
    bc = entry(rows[(MAIN_G2, "G2", "citywide")], "Boston")
    bp = entry(b, "Boston")
    if (bc["n"], bc["units"]) != (main["boston"]["complaints"], main["boston"]["rental_units"]) or bp["units"] != bc["units"]:
        raise Refused("Boston totals differ")
    return out, {"complaints": bc, "citations": bp}


def tie_citations(rows, districts_json):
    """The P4 district rows are the district pages' 2025 citations, number for number."""
    cit = districts_json["citations_2025"]
    for d in DISTRICTS + ["citywide"]:
        r = rows.get((P4_G1, "G1", d))
        key = "boston" if d == "citywide" else "district_%s" % d
        c, u, _, _ = ec._area_counts(r, "citations")
        if (c, u) != (cit[key]["citations"], cit[key]["rental_units"]):
            raise Refused("P4 rows differ from the district pages' citations")


# ---------------------------------------------------------------- aggregates

def months_list():
    out, (y, m) = [], (2023, 1)
    while "%04d-%02d" % (y, m) <= LAST_COMPLETE_MONTH:
        out.append("%04d-%02d" % (y, m))
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


def _counts(v, what):
    if isinstance(v, bool) or not isinstance(v, int) or v < 0:
        raise Refused("%s is not a count" % what)
    return v


def aggregates_block(agg, rows, districts_json, run_ref):
    if agg.get("engine_commit") != run_ref["git_commit"] or agg.get("snapshot_manifest_sha256") != run_ref["manifest_sha256"]:
        raise Refused("the aggregates are not from the run's engine and snapshot")
    if agg.get("spec") != MAIN_G1 or tuple(agg.get("buckets") or ()) != BUCKETS:
        raise Refused("the aggregates' specification or types differ")
    main = districts_json["counts"][0]
    complaints = {str(d["district"]): d["complaints"] for d in main["districts"]}
    complaints["boston"] = main["boston"]["complaints"]
    types = {}
    for a in DISTRICTS + ["boston"]:
        t = agg["types_2025"][a]
        if set(t) != set(BUCKETS):
            raise Refused("types differ")
        types[a] = {b: _counts(t[b], "a type count") for b in BUCKETS}
        if sum(types[a].values()) != complaints[a]:
            raise Refused("types do not add up to the district pages' complaints")
        if a != "boston":
            r = rows[(MAIN_G1, "G1", a)]
            for g, bks in FOUR_GROUPS.items():
                if int(float(r["mix_" + g])) != sum(types[a][b] for b in bks):
                    raise Refused("types do not add up to the run's four groups")
    if sum(types[a]["heat"] for a in DISTRICTS) > types["boston"]["heat"]:
        raise Refused("districts' heat exceeds Boston's")
    months = months_list()
    if agg.get("heat_months") != months:
        raise Refused("heat months differ from January 2023 to the last complete month")
    heat = {}
    for a in DISTRICTS + ["boston"]:
        v = agg["heat_monthly"][a]
        if len(v) != len(months):
            raise Refused("a heat series of the wrong length")
        heat[a] = [_counts(x, "a monthly count") for x in v]
    # 2025 heat by month adds up to the 2025 heat type count, district by district
    for a in DISTRICTS + ["boston"]:
        if sum(x for m, x in zip(months, heat[a]) if m.startswith("2025")) != types[a]["heat"]:
            raise Refused("2025 heat by month differs from the 2025 type count")
    return {"types_2025": {"buckets": list(BUCKETS), "areas": types},
            "heat": {"months": months, "last_complete_month": LAST_COMPLETE_MONTH, "areas": heat}}


# ---------------------------------------------------------------- geometry

def project(lon, lat):
    k = math.cos(math.radians(LAT0))
    return lon * k, -lat


def frame_of(features):
    xs, ys = [], []
    for ring in features:
        for x, y in ring:
            xs.append(x)
            ys.append(y)
    k = math.cos(math.radians(LAT0))
    x0, x1 = min(xs), CLIP_EAST * k
    y0, y1 = min(ys), max(ys)
    s = WIDTH / (x1 - x0)
    return x0, y0, s, round((y1 - y0) * s, 1)


def dp(points, tol):
    """Douglas-Peucker on a closed ring (first point repeated last). Keeps the first point."""
    if len(points) < 4:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    # split the ring at its farthest point from the first, so a closed ring simplifies well
    far = max(range(len(points)), key=lambda i: (points[i][0] - points[0][0]) ** 2 + (points[i][1] - points[0][1]) ** 2)
    keep[far] = True
    stack = [(0, far), (far, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = points[a]
        bx, by = points[b]
        dx, dy = bx - ax, by - ay
        norm = math.hypot(dx, dy)
        best, idx = -1.0, None
        for i in range(a + 1, b):
            px, py = points[i]
            d = abs(dy * (px - ax) - dx * (py - ay)) / norm if norm else math.hypot(px - ax, py - ay)
            if d > best:
                best, idx = d, i
        if idx is not None and best > tol:
            keep[idx] = True
            stack.append((a, idx))
            stack.append((idx, b))
    return [p for p, k in zip(points, keep) if k]


def rings_of(geom):
    if geom["type"] == "Polygon":
        polys = [geom["coordinates"]]
    elif geom["type"] == "MultiPolygon":
        polys = geom["coordinates"]
    else:
        raise Refused("unexpected geometry type")
    return [ring for poly in polys for ring in poly]


def path_of(rings):
    parts = []
    for ring in rings:
        pts = ["%s %s" % (fmt(x), fmt(y)) for x, y in ring[:-1]]
        parts.append("M" + "L".join(pts) + "Z")
    return "".join(parts)


def fmt(v):
    s = "%.1f" % v
    return "0.0" if s == "-0.0" else s


def centroid(ring):
    a = cx = cy = 0.0
    for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
        c = x0 * y1 - x1 * y0
        a += c
        cx += (x0 + x1) * c
        cy += (y0 + y1) * c
    a *= 0.5
    return cx / (6 * a), cy / (6 * a)


def geometry(ward_doc, district_doc):
    wards, dists = {}, {}
    for f in ward_doc["features"]:
        w = str(int(f["properties"]["Ward1"]))
        if w in wards:
            raise Refused("duplicate ward")
        wards[w] = [[project(x, y) for x, y, *_ in ring] for ring in rings_of(f["geometry"])]
    for f in district_doc["features"]:
        d = str(int(f["properties"]["DISTRICT"]))
        if d in dists:
            raise Refused("duplicate district")
        dists[d] = [[project(x, y) for x, y, *_ in ring] for ring in rings_of(f["geometry"])]
    if sorted(wards, key=int) != WARDS or sorted(dists, key=int) != DISTRICTS:
        raise Refused("the boundary files do not hold the 22 wards and 9 districts")
    x0, y0, s, height = frame_of([r for rs in wards.values() for r in rs])

    def to_map(rings):
        out = []
        for ring in rings:
            pts = [((x - x0) * s, (y - y0) * s) for x, y in ring]
            pts = dp(pts, SIMPLIFY)
            out.append([(round(x, 1), round(y, 1)) for x, y in pts])
        return out
    wm = {w: to_map(wards[w]) for w in WARDS}
    dm = {d: to_map(dists[d]) for d in DISTRICTS}
    def label(kind, key, rings):
        if key in LABEL_AT[kind]:
            x, y = project(*LABEL_AT[kind][key])
            return [round((x - x0) * s, 1), round((y - y0) * s, 1)]
        cx, cy = centroid(max(rings, key=len))
        dx, dy = NUDGE.get(key, (0, 0)) if kind == "district" else (0, 0)
        return [round(cx + dx, 1), round(cy + dy, 1)]
    return {
        "width": WIDTH, "height": height,
        "note": "Equirectangular at latitude %.2f; cropped on the east at longitude %.3f; Douglas-Peucker %.1f map units."
                % (LAT0, CLIP_EAST, SIMPLIFY),
        "wards": {w: path_of(wm[w]) for w in WARDS},
        "districts": {d: path_of(dm[d]) for d in DISTRICTS},
        "ward_points": {w: label("ward", w, wm[w]) for w in WARDS},
        "district_points": {d: label("district", d, dm[d]) for d in DISTRICTS},
    }


# ---------------------------------------------------------------- the whole export

def build_views(run_dir, aggregates_dir, ward_geo_dir, district_geo_dir, districts_json,
                pins_aggregates=PINNED_AGGREGATES):
    raw, hashes = {}, {}
    for name in ("results.csv", "verdicts.json", "descriptive.json", "run_info.json"):
        raw[name], hashes[name] = ed.read_pinned(os.path.abspath(run_dir), name, ed.PINNED_RUN)
    docs = {n: json.loads(raw[n].decode("utf-8")) for n in ("verdicts.json", "descriptive.json", "run_info.json")}
    rows = scan(raw["results.csv"])
    ref = ec._provenance_consistent(docs, rows)
    if ref["git_commit"] != districts_json["provenance"]["engine_commit"] or \
            ref["manifest_sha256"] != districts_json["provenance"]["snapshot_manifest_sha256"] or \
            ref["ward_layer_manifest_sha256"] != districts_json["provenance"]["ward_layer_manifest_sha256"]:
        raise Refused("the run is not the one behind districts.json")
    araw, adigest = read_pinned(os.path.abspath(aggregates_dir), "views_aggregates.json", pins_aggregates)
    agg = json.loads(araw.decode("utf-8"))
    wraw, wdigest = read_pinned(os.path.abspath(ward_geo_dir), "ward_boundaries.geojson", PINNED_WARD_GEO)
    draw, ddigest = read_pinned(os.path.abspath(district_geo_dir), "council_districts.geojson", PINNED_DISTRICT_GEO)
    tie_citations(rows, districts_json)
    wards, boston = wards_block(rows, districts_json)
    aggs = aggregates_block(agg, rows, districts_json, ref)
    geo = geometry(json.loads(wraw.decode("utf-8")), json.loads(draw.decode("utf-8")))
    geo["provenance"] = {"ward_boundaries_sha256": wdigest, "council_districts_sha256": ddigest,
                         "ward_layer_manifest_sha256": ref["ward_layer_manifest_sha256"],
                         "snapshot_manifest_sha256": ref["manifest_sha256"]}
    data = {
        "provenance": {
            "engine_commit": ref["git_commit"],
            "snapshot_manifest_sha256": ref["manifest_sha256"],
            "ward_layer_manifest_sha256": ref["ward_layer_manifest_sha256"],
            "input_files_sha256": {"results.csv": hashes["results.csv"], "views_aggregates.json": adigest,
                                   "ward_boundaries.geojson": wdigest, "council_districts.geojson": ddigest},
        },
        "wards": wards,
        "boston": boston,
    }
    data.update(aggs)
    return data, geo


def dump(data):
    return json.dumps(data, indent=1, ensure_ascii=True) + "\n"


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--run-dir", required=True)
    p.add_argument("--aggregates-dir", required=True)
    p.add_argument("--ward-geo-dir", required=True)
    p.add_argument("--district-geo-dir", required=True)
    a = p.parse_args(argv)
    with open(os.path.join(HERE, "data", "districts.json"), encoding="utf-8") as f:
        dj = json.load(f)
    try:
        data, geo = build_views(a.run_dir, a.aggregates_dir, a.ward_geo_dir, a.district_geo_dir, dj)
    except Refused as e:
        print("Refused: %s" % e, file=sys.stderr)
        return 2
    for name, obj in (("views.json", data), ("wards-geo.json", geo)):
        with open(os.path.join(HERE, "data", name), "w", encoding="utf-8", newline="\n") as f:
            f.write(dump(obj))
    print("Wrote data/views.json and data/wards-geo.json")
    return 0


if __name__ == "__main__":
    sys.exit(main())
