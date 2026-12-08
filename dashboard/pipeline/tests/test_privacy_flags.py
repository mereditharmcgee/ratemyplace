"""The owner-occupant flags and the parcel export for the main site: python -m unittest discover -s tests

Fictional parcels and names only.
"""
import csv, os, sys, tempfile, unittest

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import export_parcel_privacy as epp
import privacy_flags as pf
from rules import owner_class, owner_norm


def lots():
    """Fictional lots covering each arm of the rule."""
    return pd.DataFrame([
        # PID,        LU,   OWN_OCC, units_num, units_shown, OWNER
        ["0100000001", "R2", "Y", 2.0, 2.0, "DOE JANE"],                 # owner-occupied two-family: hidden, small
        ["0100000002", "R4", "Y", 5.0, 5.0, "DOE FAMILY TRUST"],         # owner-occupied 5 units, personal trust: hidden
        ["0100000003", "A", "Y", 12.0, 12.0, "ROE JOHN"],                # owner-occupied 12 units: named, large
        ["0100000004", "A", "Y", 12.0, np.nan, "ROE MARY"],              # no verified count: small, hidden
        ["0100000005", "A", "N", np.nan, np.nan, "ROE PAT"],             # not owner-occupied, no count: named, small
        ["0100000006", "R3", "Y", 3.0, 3.0, "EXAMPLE HOLDINGS LLC"],    # company: named even when owner-occupied
        ["0100000007", "CM", "Y", 4.0, 4.0, "EXAMPLE CONDOMINIUM TRUST"],  # condo lot: never hidden
        ["100000008", "R2", "N", 2.0, 2.0, "ROE SAM"],                   # PID that lost its leading zero
    ], columns=["PID", "LU", "OWN_OCC", "units_num", "units_shown", "OWNER"])


def with_display(r):
    r = r.copy()
    r["oo_small_display"] = pf.oo_small_display(r)
    return r


class Flags(unittest.TestCase):
    def test_small_building_matches_the_old_inline_expression(self):
        r = lots()
        old = (r.units_num <= 6) | r.LU.isin(["R1", "R2", "R3"]) | r.units_num.isna() | r.units_shown.isna()
        self.assertTrue(pf.small_building(r).equals(old))
        self.assertEqual(list(pf.small_building(r)), [True, True, False, True, True, True, True, True])

    def test_oo_small_display_matches_the_old_inline_expression(self):
        r = lots()
        old = r.OWN_OCC.eq("Y") & ((r.units_num <= 6) | r.LU.isin(["R1", "R2", "R3"]) | r.units_num.isna() | r.units_shown.isna())
        self.assertTrue(pf.oo_small_display(r).equals(old))

    def test_owner_hidden_matches_the_old_inline_expression(self):
        r = with_display(lots())
        r["owner_raw"] = r.OWNER.map(pf.clean)
        r["own_key"] = r.owner_raw.map(owner_norm)
        r["own_class"] = r.own_key.map(owner_class)
        named = {"Company (LLC, corporation, or partnership)", "Public or quasi-public", "Condo association or trust"}
        for policy in ("ordinance", "all"):
            old = (policy == "ordinance") & r.oo_small_display & r.LU.ne("CM") & ~r.own_class.isin(named)
            self.assertTrue(pf.owner_hidden(r, policy).equals(old), policy)
        self.assertEqual(list(pf.owner_hidden(r, "ordinance")), [True, True, False, True, False, False, False, False])
        self.assertFalse(pf.owner_hidden(r, "all").any())


class ParcelExport(unittest.TestCase):
    def test_one_row_per_parcel_with_both_flags(self):
        frame = epp.parcel_privacy_frame(with_display(lots()), "ordinance", "2026-12-08")
        self.assertEqual(list(frame.columns), ["parcel_id", "owner_hidden", "small_building", "snapshot", "owner"])
        rows = {row.parcel_id: (row.owner_hidden, row.small_building) for row in frame.itertuples()}
        self.assertEqual(rows, {
            "0100000001": (1, 1), "0100000002": (1, 1), "0100000003": (0, 0), "0100000004": (1, 1),
            "0100000005": (0, 1), "0100000006": (0, 1), "0100000007": (0, 1), "0100000008": (0, 1),
        })
        self.assertTrue((frame.snapshot == "2026-12-08").all())

    def test_names_only_flagged_owners(self):
        frame = epp.parcel_privacy_frame(with_display(lots()), "ordinance", "2026-12-08")
        owners = dict(zip(frame.parcel_id, frame.owner))
        self.assertEqual(owners["0100000001"], "DOE JANE")
        self.assertEqual(owners["0100000002"], "DOE FAMILY TRUST")
        self.assertEqual(owners["0100000004"], "ROE MARY")
        for pid in ("0100000003", "0100000005", "0100000006", "0100000007", "0100000008"):
            self.assertEqual(owners[pid], "", pid)

    def test_a_repeated_parcel_keeps_the_more_private_value(self):
        r = with_display(lots())
        twin = r.iloc[[2]].copy()
        twin["OWN_OCC"] = "Y"; twin["units_shown"] = np.nan
        twin["oo_small_display"] = pf.oo_small_display(twin)
        frame = epp.parcel_privacy_frame(pd.concat([r, twin]), "ordinance", "2026-12-08")
        row = frame[frame.parcel_id == "0100000003"].iloc[0]
        self.assertEqual((row.owner_hidden, row.small_building), (1, 1))
        # The flagged twin carries the name; the unflagged row never contributes one.
        self.assertEqual(row.owner, "ROE JOHN")
        self.assertEqual(int((frame.parcel_id == "0100000003").sum()), 1)

    def test_writes_a_csv_outside_the_repo_and_refuses_one_inside(self):
        frame = epp.parcel_privacy_frame(with_display(lots()), "ordinance", "2026-12-08")
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "nested", "parcel-privacy.csv")
            if epp.inside_repo(path):
                self.skipTest("the temporary folder is inside the repo")
            epp.write_csv(frame, path)
            with open(path, newline="", encoding="utf-8") as f:
                rows = list(csv.DictReader(f))
            self.assertEqual(len(rows), 8)
            self.assertEqual(rows[0], {"parcel_id": "0100000001", "owner_hidden": "1", "small_building": "1", "snapshot": "2026-12-08", "owner": "DOE JANE"})
            with open(path, encoding="utf-8") as f:
                text = f.read()
            # Only flagged owners are named in the file.
            for name in ("ROE JOHN", "ROE PAT", "EXAMPLE HOLDINGS LLC", "EXAMPLE CONDOMINIUM TRUST", "ROE SAM"):
                self.assertNotIn(name, text)
        with self.assertRaises(SystemExit):
            epp.write_csv(frame, os.path.join(epp.REPO, "parcel-privacy.csv"))
        self.assertFalse(os.path.exists(os.path.join(epp.REPO, "parcel-privacy.csv")))

    def test_refuses_an_unflagged_name_before_writing(self):
        frame = epp.parcel_privacy_frame(with_display(lots()), "ordinance", "2026-12-08")
        epp.refuse_unflagged_names(frame)
        bad = frame.copy()
        unflagged = bad.index[bad.owner_hidden.ne(1)][0]
        bad.loc[unflagged, "owner"] = "ROE PAT"
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "parcel-privacy.csv")
            if epp.inside_repo(path):
                self.skipTest("the temporary folder is inside the repo")
            with self.assertRaises(SystemExit):
                epp.refuse_unflagged_names(bad)
            with self.assertRaises(SystemExit):
                epp.write_csv(bad, path)
            self.assertFalse(os.path.exists(path))

    def test_snapshot_is_the_pull_date_in_boston(self):
        self.assertEqual(epp.snapshot_date({"_finished": "2026-12-08T03:30:00+00:00"}), "2026-12-07")


if __name__ == "__main__":
    unittest.main()
