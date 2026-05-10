import re

import numpy as np
import pandas as pd


def is_waterfront_series(df: pd.DataFrame) -> pd.Series:
    water_frontage = pd.to_numeric(df.get("water_frontage", 0), errors="coerce").fillna(0)
    waterfront_name = df.get("wtrfntnm", pd.Series(index=df.index, dtype=object)).notna()
    return (water_frontage > 0) | waterfront_name


def shoreline_bucket(row: pd.Series) -> str:
    address = str(row.get("address", "")).lower()
    if re.search(r"\bw\b|west", address):
        return "west"
    if re.search(r"\be\b|east", address):
        return "east"
    if re.search(r"\bn\b|north", address):
        return "north"
    if re.search(r"\bs\b|south", address):
        return "south"

    lat = pd.to_numeric(row.get("geo_latitude"), errors="coerce")
    lon = pd.to_numeric(row.get("geo_longitude"), errors="coerce")
    if pd.isna(lat) or pd.isna(lon):
        return "unknown"
    # Approximate Mercer Island center. Good enough for shoreline segmentation.
    center_lat, center_lon = 47.567, -122.226
    if abs(lon - center_lon) >= abs(lat - center_lat) * 1.35:
        return "east" if lon > center_lon else "west"
    return "north" if lat > center_lat else "south"


def _num(row: pd.Series, name: str) -> float:
    return pd.to_numeric(row.get(name), errors="coerce")


def premium_feature_row(row: pd.Series, base_estimate: float, valuation_year: int, valuation_month: int, market_stats: dict | None = None) -> dict:
    market_stats = market_stats or {}
    water_frontage = _num(row, "water_frontage")
    lot_size = _num(row, "lot_size")
    house_size = _num(row, "house_size")
    assd_land = _num(row, "assdlandval")
    assd_total = _num(row, "assdttlval")
    lat = _num(row, "geo_latitude")
    lon = _num(row, "geo_longitude")
    view = str(row.get("view", "")).lower()

    safe_base = max(float(base_estimate or 0), 1.0)
    return {
        "base_log": np.log1p(safe_base),
        "base_estimate": safe_base,
        "valuation_year": valuation_year,
        "valuation_month": valuation_month,
        "valuation_numeric_month": valuation_year * 12 + valuation_month,
        "water_frontage": water_frontage,
        "log_water_frontage": np.log1p(water_frontage) if pd.notna(water_frontage) else np.nan,
        "lot_size": lot_size,
        "log_lot_size": np.log1p(lot_size) if pd.notna(lot_size) else np.nan,
        "house_size": house_size,
        "log_house_size": np.log1p(house_size) if pd.notna(house_size) else np.nan,
        "assdlandval": assd_land,
        "log_assdlandval": np.log1p(assd_land) if pd.notna(assd_land) else np.nan,
        "assdttlval": assd_total,
        "log_assdttlval": np.log1p(assd_total) if pd.notna(assd_total) else np.nan,
        "land_value_per_lot_sqft": assd_land / lot_size if pd.notna(assd_land) and pd.notna(lot_size) and lot_size > 0 else np.nan,
        "land_to_total_assessed_ratio": assd_land / assd_total if pd.notna(assd_land) and pd.notna(assd_total) and assd_total > 0 else np.nan,
        "frontage_per_10k_lot": water_frontage / (lot_size / 10000.0) if pd.notna(water_frontage) and pd.notna(lot_size) and lot_size > 0 else np.nan,
        "geo_latitude": lat,
        "geo_longitude": lon,
        "view_lake": int("lake" in view or "washington" in view),
        "view_skyline": int("skyline" in view or "seattle" in view),
        "view_mountain": int("rainier" in view or "mountain" in view or "mt." in view),
        "shoreline_bucket": shoreline_bucket(row),
        "recent_waterfront_ppsf": market_stats.get("recent_waterfront_ppsf", np.nan),
        "recent_waterfront_sale_to_assdland": market_stats.get("recent_waterfront_sale_to_assdland", np.nan),
    }


def build_premium_features(rows: pd.DataFrame, base_estimates: list[float], valuation_years: list[int], valuation_months: list[int], market_stats: dict | None = None) -> pd.DataFrame:
    records = []
    for (_, row), base, year, month in zip(rows.iterrows(), base_estimates, valuation_years, valuation_months):
        records.append(premium_feature_row(row, base, int(year), int(month), market_stats))
    return pd.DataFrame(records)


def apply_waterfront_premium(root_artifact: dict, selected_row: pd.Series, base_estimate: float, valuation_year: int, valuation_month: int) -> tuple[float, str, float | None]:
    premium = root_artifact.get("waterfront_premium") or {}
    if not premium.get("enabled"):
        return base_estimate, "", None
    model = premium.get("model")
    feature_columns = premium.get("feature_columns")
    if model is None or not feature_columns:
        return base_estimate, "", None
    X = pd.DataFrame([premium_feature_row(selected_row, base_estimate, valuation_year, valuation_month, premium.get("market_stats"))])
    for col in feature_columns:
        if col not in X.columns:
            X[col] = np.nan
    X = X[feature_columns]
    adjustment_log = float(model.predict(X)[0])
    lo, hi = premium.get("adjustment_log_clip", [-0.25, 0.45])
    adjustment_log = float(np.clip(adjustment_log, lo, hi))
    adjusted = float(base_estimate * np.exp(adjustment_log))
    return adjusted, premium.get("model_name", "waterfront_premium"), adjustment_log
