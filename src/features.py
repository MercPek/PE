import re
from typing import Iterable

import numpy as np
import pandas as pd

from src.config import TARGET_COL_CANDIDATES, SALE_DATE_COL_CANDIDATES, ADDRESS_COL_CANDIDATES


def find_first_existing_column(df: pd.DataFrame, candidates: Iterable[str]) -> str | None:
    existing = set(df.columns)
    for col in candidates:
        if col in existing:
            return col
    return None


def clean_money_series(s: pd.Series) -> pd.Series:
    if pd.api.types.is_numeric_dtype(s):
        return pd.to_numeric(s, errors="coerce")
    return pd.to_numeric(
        s.astype(str)
         .str.replace("$", "", regex=False)
         .str.replace(",", "", regex=False)
         .str.replace(" ", "", regex=False),
        errors="coerce",
    )


def add_date_features(df: pd.DataFrame, date_col: str, prefix: str) -> pd.DataFrame:
    out = df.copy()
    dt = pd.to_datetime(out[date_col], errors="coerce")
    out[f"{prefix}_year"] = dt.dt.year
    out[f"{prefix}_month"] = dt.dt.month
    out[f"{prefix}_quarter"] = dt.dt.quarter
    out[f"{prefix}_numeric_month"] = dt.dt.year * 12 + dt.dt.month
    return out


def add_valuation_date_features(df: pd.DataFrame, valuation_year: int | None = None, valuation_month: int | None = None) -> pd.DataFrame:
    out = df.copy()
    out["valuation_year"] = valuation_year if valuation_year is not None else out.get("sale_year")
    out["valuation_month"] = valuation_month if valuation_month is not None else out.get("sale_month", 6)
    out["valuation_numeric_month"] = out["valuation_year"] * 12 + out["valuation_month"]
    out["valuation_quarter"] = ((out["valuation_month"] - 1) // 3) + 1
    return out


def add_common_engineered_features(df: pd.DataFrame) -> pd.DataFrame:
    out = df.copy()

    year_built = find_first_existing_column(out, ["yr_built", "year_built", "yearbuilt", "built_year"])
    if year_built:
        out[year_built] = pd.to_numeric(out[year_built], errors="coerce")
        if "valuation_year" in out.columns:
            out["house_age_at_valuation"] = out["valuation_year"] - out[year_built]
            out.loc[out["house_age_at_valuation"] < 0, "house_age_at_valuation"] = np.nan

    year_reno = find_first_existing_column(out, ["yr_renovated", "year_renovated", "yr_reno"])
    if year_reno:
        out[year_reno] = pd.to_numeric(out[year_reno], errors="coerce")
        if "valuation_year" in out.columns:
            out["years_since_renovation"] = out["valuation_year"] - out[year_reno]
            out.loc[(out[year_reno].isna()) | (out[year_reno] <= 0), "years_since_renovation"] = np.nan

    slope_col = find_first_existing_column(out, ["geo_slope", "geo_slope_pct", "slope", "slope_pct", "deep_slope_overlap_pct"])
    if slope_col:
        out[slope_col] = pd.to_numeric(out[slope_col], errors="coerce")
        out["high_deep_slope_flag"] = (out[slope_col] >= 25).astype("Int64")

    for sqft_col in ["house_size", "bldgsqft", "lot_size", "geo_lotsizesqft"]:
        if sqft_col in out.columns:
            out[sqft_col] = pd.to_numeric(out[sqft_col], errors="coerce")

    if "house_size" in out.columns and "lot_size" in out.columns:
        out["house_to_lot_ratio"] = out["house_size"] / out["lot_size"].replace(0, np.nan)

    return out


def build_training_target_and_dates(df: pd.DataFrame) -> tuple[pd.DataFrame, str, str]:
    out = df.copy()

    target_col = find_first_existing_column(out, TARGET_COL_CANDIDATES)
    sale_date_col = find_first_existing_column(out, SALE_DATE_COL_CANDIDATES)

    if not target_col:
        raise ValueError(f"Could not find sale price column. Tried: {TARGET_COL_CANDIDATES}")
    if not sale_date_col:
        raise ValueError(f"Could not find sale date column. Tried: {SALE_DATE_COL_CANDIDATES}")

    out[target_col] = clean_money_series(out[target_col])
    out[sale_date_col] = pd.to_datetime(out[sale_date_col], errors="coerce")

    out = out[out[target_col].notna()]
    out = out[out[sale_date_col].notna()]
    out = out[out[target_col] > 50_000]

    out = add_date_features(out, sale_date_col, "sale")
    out = add_valuation_date_features(out)
    out = add_common_engineered_features(out)

    return out, target_col, sale_date_col


def columns_to_drop_for_training(df: pd.DataFrame, target_col: str, sale_date_col: str) -> list[str]:
    drop_patterns = ["owner", "mailing", "taxpayer", "phone", "email", "name"]
    exact_drops = {
        target_col, sale_date_col,
        "last_sold_price", "last_sale_price", "sale_price", "sold_price",
        "saleamount", "sale_amount", "lastsoldprice", "price_per_sqft",
        "assdimprval", "assdlandval", "assdttlval", "mtg1amt",
        "permit_first_date", "permit_last_date", "permit_descriptions",
        "sale_year", "sale_month", "sale_quarter", "sale_numeric_month",
    }
    drops = []
    for col in df.columns:
        if col in exact_drops:
            drops.append(col)
        elif any(pattern in col for pattern in drop_patterns):
            drops.append(col)
    return sorted(set(drops))
