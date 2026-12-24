"""Export only: a private per-parcel file for the main site's owner-occupant rule.

  python export_parcel_privacy.py                  write to the default private path
  python export_parcel_privacy.py --out PATH.csv   write somewhere else (never inside the repo)

Run after build.py. It reads work/build.pkl and writes one CSV. It changes no rule, no dashboard
page and no file export.py writes. One row per residential lot:

  parcel_id       the lot's main assessing record PID, 10 digits with the leading zero. That is
                  the form the main site keeps in buildings.parcel_id and building_owners.parcel_id
                  (both come from the assessor's PID through toCanonicalParcel).
  owner_hidden    1 when the dashboard publishes this lot's owner as "Individual owner":
                  export.py's `hidden`, computed by the same function (privacy_flags.owner_hidden).
  small_building  1 when the lot has 6 or fewer units or no reliable count: the unit half of the
                  same flag (privacy_flags.small_building).
  snapshot        the date of the pull the build came from (America/New_York).
  owner           the assessor's OWNER as recorded (whitespace collapsed), ONLY on rows with
                  owner_hidden = 1, and blank on every other row. The site's loader turns it into
                  the site's own owner key, so a flagged owner is hidden on the site even where the
                  site holds no owner row for that parcel. No unflagged parcel's owner is written.

The file holds names of flagged owners: keep it private and outside the repo (write_csv refuses
a path inside it).

A lot whose main record is not a PID the site holds (a condo lot keyed on its condo main record,
another record on a multi-record lot) simply has no row the site can match; the site then falls
back to its own rule (src/lib/records/ownerPrivacy.ts). The file is loaded into D1 by
scripts/parcel-privacy-sql.ts, which writes SQL and applies nothing.
"""
import csv, datetime, os, pickle, sys
from zoneinfo import ZoneInfo

import pandas as pd

from config import OWNER_NAME_POLICY, WORK
from privacy_flags import owner_columns, owner_hidden, small_building

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
DEFAULT_OUT = os.environ.get(
    "PARCEL_PRIVACY_OUT",
    os.path.join(os.path.expanduser("~"), "rmp-private", "2026-12-08-round1", "parcel-privacy.csv"),
)
COLUMNS = ["parcel_id", "owner_hidden", "small_building", "snapshot", "owner"]


def snapshot_date(pull_log):
    finished = datetime.datetime.fromisoformat(pull_log["_finished"])
    return finished.astimezone(ZoneInfo("America/New_York")).date().isoformat()


def parcel_privacy_frame(buildings, policy, snapshot):
    """One row per main-record PID. A PID that appears twice keeps the more private value of each flag."""
    r = buildings.copy()
    r["owner_raw"], r["own_key"], r["own_class"] = owner_columns(r)
    pid = r.PID.astype("string").str.replace(r"\.0$", "", regex=True).str.zfill(10)
    hidden = owner_hidden(r, policy).astype(bool)
    out = pd.DataFrame({
        "parcel_id": pid,
        "owner_hidden": hidden.astype(int),
        "small_building": small_building(r).astype(bool).astype(int),
        # The name travels only on a flagged row; every other row carries a blank.
        "owner": r.owner_raw.where(hidden, "").fillna("").astype(str),
    })
    out = out[pid.str.fullmatch(r"\d{10}").fillna(False).astype(bool)]
    flags = out.groupby("parcel_id", as_index=False)[["owner_hidden", "small_building"]].max()
    # A flagged parcel's owner: the first non-blank owner among its flagged rows.
    names = out[out.owner_hidden.eq(1) & out.owner.ne("")].groupby("parcel_id", as_index=False)["owner"].first()
    out = flags.merge(names, on="parcel_id", how="left")
    out["owner"] = out.owner.where(out.owner_hidden.eq(1), "").fillna("")
    out["snapshot"] = snapshot
    return out.sort_values("parcel_id").reset_index(drop=True)[COLUMNS]


def inside_repo(path):
    full = os.path.abspath(path)
    try:
        return os.path.commonpath([os.path.normcase(full), os.path.normcase(REPO)]) == os.path.normcase(REPO)
    except ValueError:   # a different drive on Windows
        return False


def refuse_unflagged_names(frame):
    """Stop before anything is written if an unflagged parcel carries a name."""
    if (frame.owner.ne("") & frame.owner_hidden.ne(1)).any():
        raise SystemExit("refusing to write the parcel privacy file: an unflagged parcel carries an owner name")


def write_csv(frame, path):
    refuse_unflagged_names(frame)
    if inside_repo(path):
        raise SystemExit("refusing to write the parcel privacy file inside the repo; pass --out with a private path")
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    frame.to_csv(path, index=False, columns=COLUMNS, quoting=csv.QUOTE_MINIMAL, lineterminator="\n")


def main(argv):
    out = argv[argv.index("--out") + 1] if "--out" in argv else DEFAULT_OUT
    bd = pickle.load(open(os.path.join(WORK, "build.pkl"), "rb"))
    if bd["as_of"]:
        raise SystemExit("build.pkl was built with --as-of; re-run build.py without it before exporting")
    frame = parcel_privacy_frame(bd["buildings"], OWNER_NAME_POLICY, snapshot_date(bd["pull_log"]))
    refuse_unflagged_names(frame)
    write_csv(frame, out)
    # Counts only: never a name, never a parcel id.
    print("policy", OWNER_NAME_POLICY, "| parcels", len(frame), "| owner_hidden", int(frame.owner_hidden.sum()),
          "| small_building", int(frame.small_building.sum()), "| snapshot", frame.snapshot.iloc[0] if len(frame) else "-")
    print("written", os.path.abspath(out))


if __name__ == "__main__":
    import quiet
    quiet.quiet_errors()
    main(sys.argv[1:])
