"""Read a full city table by column name, whatever case the city is using this week.

On Nov 30, 2026 the city republished the SAM address file with its columns in lowercase
(PARCEL_ID became parcel_id, while POINT_X kept its capitals) and every nightly run stopped. The data
was the same, only the header changed. So the header is matched without regard to case, and each
column is handed back under the name the pipeline uses.

A column that is really gone still stops the run. The message holds only the file name and column
names, never a row value, so it is safe in the public log (see quiet.py) and names what to fix.
"""
import os
import pandas as pd

ASSESSMENT = ["PID", "CM_ID", "GIS_ID", "ST_NUM", "ST_NUM2", "ST_NAME", "ZIP_CODE", "CITY", "LU", "LUC", "LU_DESC", "OWN_OCC",
              "OWNER", "MAIL_ADDRESSEE", "MAIL_STREET_ADDRESS", "MAIL_CITY", "MAIL_STATE", "MAIL_ZIP_CODE", "RES_UNITS", "YR_BUILT"]
SAM = ["SAM_ADDRESS_ID", "RELATIONSHIP_TYPE", "PARCEL_ID", "STREET_NUMBER", "IS_RANGE", "RANGE_FROM", "RANGE_TO", "UNIT",
       "FULL_STREET_NAME", "ZIP_CODE", "POINT_X", "POINT_Y"]
ISD = ["case_no", "sam_id", "status", "status_dttm", "description", "violation_stno", "violation_sthigh", "violation_street",
       "violation_suffix", "violation_zip", "latitude", "longitude"]


def match_columns(found, needed, name):
    """{city's column: our column} for the needed columns. Exits, naming the columns, if any is missing or ambiguous."""
    by_key = {}
    for c in found:
        by_key.setdefault(c.strip().lower(), []).append(c)
    out, missing, doubled = {}, [], []
    for want in needed:
        hits = by_key.get(want.lower(), [])
        if want in hits:
            out[want] = want
        elif len(hits) == 1:
            out[hits[0]] = want
        else:
            (doubled if hits else missing).append(want)
    if missing or doubled:
        parts = ["missing " + ", ".join(missing)] if missing else []
        parts += ["more than one match for " + ", ".join(doubled)] if doubled else []
        raise SystemExit(f"city columns changed in {name}: {'; '.join(parts)}")
    return out


def read_city_csv(path, needed):
    """Only the needed columns, as text, under the pipeline's names and in the pipeline's order.

    The whole file is read first. With usecols, pandas silently accepts a row that has too many fields, which
    shifts that row's values into the wrong columns (an owner flag included). A full read stops the run.
    """
    table = pd.read_csv(path, dtype=str, low_memory=False)
    cols = match_columns(list(table.columns), needed, os.path.basename(path))
    return table[list(cols)].rename(columns=cols)[list(needed)].copy()
