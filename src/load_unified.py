import json
import re
from typing import Any

import pandas as pd

from src.config import UNIFIED_JSON, COMPACT_UNIFIED_JSON, SPATIAL_REF_XLSX, PROCESSED_DIR, MASTER_PARQUET


def clean_column_name(col: str) -> str:
    col = str(col).strip().lower()
    col = col.replace(".", "_")
    col = re.sub(r"[^a-z0-9_]+", "_", col)
    col = re.sub(r"_+", "_", col)
    return col.strip("_")


def load_json(path=None) -> Any:
    if path is None:
        path = UNIFIED_JSON if UNIFIED_JSON.exists() else COMPACT_UNIFIED_JSON
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def normalize_unified_json(data: Any) -> pd.DataFrame:
    # Actual Mercer project shape: {metadata: ..., parcels: {parcel_id: {...}}}
    if isinstance(data, dict) and "parcels" in data and isinstance(data["parcels"], dict):
        rows = []
        for parcel_id, parcel in data["parcels"].items():
            row = {"parcelid": parcel_id}
            for key, value in parcel.items():
                if key == "geo" and isinstance(value, dict):
                    for gk, gv in value.items():
                        row[f"geo_{gk}"] = gv
                elif key == "permits":
                    permits = value or []
                    row["permit_count"] = len(permits)
                    row["permit_total_fees"] = sum(pd.to_numeric(p.get("Fees", 0), errors="coerce") or 0 for p in permits)
                    dates = pd.to_datetime([p.get("Date") for p in permits], errors="coerce") if permits else pd.Series([], dtype="datetime64[ns]")
                    valid_dates = pd.Series(dates).dropna()
                    row["permit_first_date"] = valid_dates.min() if len(valid_dates) else pd.NaT
                    row["permit_last_date"] = valid_dates.max() if len(valid_dates) else pd.NaT
                    row["permit_descriptions"] = " | ".join(str(p.get("Description", "")) for p in permits[:5])
                else:
                    row[key] = value
            rows.append(row)
        df = pd.DataFrame(rows)
    elif isinstance(data, list):
        df = pd.json_normalize(data)
    elif isinstance(data, dict):
        if "properties" in data:
            df = pd.json_normalize(data["properties"])
        elif "data" in data:
            df = pd.json_normalize(data["data"])
        else:
            df = pd.json_normalize(data)
    else:
        raise ValueError(f"Unsupported JSON structure: {type(data)}")

    df.columns = [clean_column_name(c) for c in df.columns]
    return df


def add_spatial_only_parcels(df: pd.DataFrame) -> pd.DataFrame:
    """Add parcels that exist in spatial reference data but not in the title/unified feed.

    These rows may not have full assessor/title facts, but they should still be
    searchable/selectable by address and usable by the AVM with missing-value
    handling in the trained pipeline.
    """
    if not SPATIAL_REF_XLSX.exists():
        return df

    spatial = pd.read_excel(SPATIAL_REF_XLSX, sheet_name="geodata")
    spatial.columns = [clean_column_name(c) for c in spatial.columns]
    if "parcelid" not in spatial.columns or "address" not in spatial.columns:
        return df

    existing = set(df.get("parcelid", pd.Series(dtype=str)).astype(str))
    missing = spatial[~spatial["parcelid"].astype(str).isin(existing)].copy()
    if missing.empty:
        return df

    rows = pd.DataFrame({col: pd.NA for col in df.columns}, index=missing.index)
    rows["parcelid"] = missing["parcelid"].astype(str)
    rows["address"] = missing["address"].astype(str).str.replace(r"\s+98040\s*$", "", regex=True).str.replace(r"\s+", " ", regex=True).str.strip()
    if "latitude" in missing.columns:
        rows["geo_latitude"] = pd.to_numeric(missing["latitude"], errors="coerce")
    if "longitude" in missing.columns:
        rows["geo_longitude"] = pd.to_numeric(missing["longitude"], errors="coerce")
    if "lotsizesqft" in missing.columns:
        rows["lot_size"] = pd.to_numeric(missing["lotsizesqft"], errors="coerce")
        if "geo_lotsizesqft" in rows.columns:
            rows["geo_lotsizesqft"] = pd.to_numeric(missing["lotsizesqft"], errors="coerce")
    if "overlap_area_sqft" in missing.columns and "geo_overlap_area_sqft" in rows.columns:
        rows["geo_overlap_area_sqft"] = pd.to_numeric(missing["overlap_area_sqft"], errors="coerce")
    if "overlap_percentage" in missing.columns and "geo_slope" in rows.columns:
        rows["geo_slope"] = pd.to_numeric(missing["overlap_percentage"], errors="coerce")

    return pd.concat([df, rows], ignore_index=True)


def main():
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    data = load_json()
    df = normalize_unified_json(data)
    before = len(df)
    df = add_spatial_only_parcels(df)

    print("Loaded unified JSON")
    print("Shape:", df.shape)
    print("Spatial-only rows added:", len(df) - before)
    print("Columns:")
    for c in df.columns:
        print(" -", c)

    df.to_parquet(MASTER_PARQUET, index=False)
    print(f"Saved {MASTER_PARQUET}")


if __name__ == "__main__":
    main()
