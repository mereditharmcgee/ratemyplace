"""The owner-occupant flags, defined once.

build.py computes `oo_small_display` with `oo_small_display(r)`, export.py hides an owner name
with `owner_hidden(r, policy)`, and export_parcel_privacy.py writes both halves out for the main
site. Every reader goes through these functions, so the dashboard and the main site cannot apply
two different rules. Moving the expressions here changed no value: build.py and export.py compute
exactly what they computed before (tests/test_privacy_flags.py holds the old inline expressions
against these).
"""
import re

import pandas as pd

from rules import owner_class, owner_norm

# A one, two or three family class is 6 or fewer units by definition.
SMALL_CLASSES = ["R1", "R2", "R3"]

# Under the "ordinance" policy an owner-occupied small building is named only when its owner is plainly an entity.
# Everything else is treated as a person: the name classifier reads surnames such as Hill or Park as organizations.
NAMED_WHEN_OWNER_OCCUPIED = {"Company (LLC, corporation, or partnership)", "Public or quasi-public", "Condo association or trust"}


def clean(v):
    return "" if v is None or (isinstance(v, float) and pd.isna(v)) else re.sub(r"\s+", " ", str(v)).strip()


def small_building(r):
    """The unit half of the owner-name rule: 6 or fewer units, a one, two or three family class, or no usable count.

    A building with no count (`units_num`) or no verified count (`units_shown`) is treated as small: lean toward privacy.
    Needs the columns units_num, LU and units_shown (build.py's residential frame).
    """
    return (r.units_num <= 6) | r.LU.isin(SMALL_CLASSES) | r.units_num.isna() | r.units_shown.isna()


def oo_small_display(r):
    """Owner-occupied and small (see small_building)."""
    return r.OWN_OCC.eq("Y") & small_building(r)


def owner_columns(r):
    """The owner name as published, its key and its class: (owner_raw, own_key, own_class), each a Series."""
    owner_raw = r.OWNER.map(clean)
    own_key = owner_raw.map(owner_norm)
    return owner_raw, own_key, own_key.map(owner_class)


def owner_hidden(r, policy):
    """Whether a lot's owner is published as "Individual owner". Needs oo_small_display, LU and own_class."""
    return (policy == "ordinance") & r.oo_small_display & r.LU.ne("CM") & ~r.own_class.isin(NAMED_WHEN_OWNER_OCCUPIED)
