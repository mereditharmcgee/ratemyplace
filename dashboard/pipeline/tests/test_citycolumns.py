"""Column-name tests for the full city tables. Small made-up files, no city data."""
import os, sys, tempfile, unittest
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import pandas as pd
import citycolumns as cc

# The SAM header as the city published it from Nov 30, 2026: lowercase, except the two POINT columns.
SAM_LOWER = ("_id,sam_address_id,building_id,relationship_type,full_address,street_number,is_range,range_from,range_to,unit,"
             "full_street_name,street_id,zip_code,x_coord,y_coord,parcel_id,POINT_X,POINT_Y")
ROW = "1,900,2,1,1 Example St,1,0,,,,Example St,7,02127,0,0,0100001000,-71.05,42.33"


class CityColumns(unittest.TestCase):
    def read(self, header, needed, row=ROW):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "sam_addresses.csv")
            with open(path, "w", encoding="utf-8") as f:
                f.write(header + "\n" + row + "\n")
            return cc.read_city_csv(path, needed)

    def test_the_lowercase_file_reads_the_same_as_the_uppercase_file(self):
        lower, upper = self.read(SAM_LOWER, cc.SAM), self.read(SAM_LOWER.upper(), cc.SAM)
        self.assertEqual(list(lower.columns), cc.SAM)
        self.assertTrue(lower.equals(upper))
        self.assertEqual(lower.PARCEL_ID[0], "0100001000")   # still text, leading zero kept
        self.assertEqual(lower.ZIP_CODE[0], "02127")
        self.assertEqual(lower.POINT_X[0], "-71.05")

    def test_a_missing_column_stops_the_run_and_is_named_without_row_values(self):
        with self.assertRaises(SystemExit) as e:
            self.read(SAM_LOWER.replace("parcel_id", "lot_id"), cc.SAM)
        self.assertEqual(str(e.exception), "city columns changed in sam_addresses.csv: missing PARCEL_ID")

    def test_a_row_with_too_many_fields_still_stops_the_run(self):
        with self.assertRaises(pd.errors.ParserError):
            self.read(SAM_LOWER, cc.SAM, row=ROW + "\n" + ROW.replace("Example St,7", "Example St,stray,7"))

    def test_an_exact_name_wins_and_two_loose_matches_stop_the_run(self):
        self.assertEqual(cc.match_columns(["unit", "UNIT"], ["UNIT"], "f.csv"), {"UNIT": "UNIT"})
        with self.assertRaises(SystemExit) as e:
            cc.match_columns(["unit", "Unit"], ["UNIT"], "f.csv")
        self.assertIn("more than one match for UNIT", str(e.exception))


if __name__ == "__main__":
    unittest.main()
