import math
from datetime import date

import numpy as np
import pandas as pd


def safe_price_per_sqft(df, price_col="sale_price", sqft_col="sqft"):
    return df[price_col] / df[sqft_col].replace(0, np.nan)


def calculate_similarity_score(subject, comps):
    comps = comps.copy()

    sqft_score = 1 - abs(comps["sqft"] - subject["sqft"]) / subject["sqft"]
    bed_score = 1 - abs(comps["beds"] - subject["beds"]) / 5
    bath_score = 1 - abs(comps["baths"] - subject["baths"]) / 5

    comps["similarity_score"] = (
        0.50 * sqft_score.clip(0, 1)
        + 0.25 * bed_score.clip(0, 1)
        + 0.25 * bath_score.clip(0, 1)
    )

    return comps.sort_values("similarity_score", ascending=False)


def calculate_comp_estimate(subject, selected_comps):
    selected_comps = selected_comps.copy()

    selected_comps["price_per_sqft"] = (
        selected_comps["sale_price"] / selected_comps["sqft"].replace(0, np.nan)
    )

    median_ppsf = selected_comps["price_per_sqft"].median()
    comp_estimate = subject["sqft"] * median_ppsf

    return comp_estimate, median_ppsf


def haversine_miles(lat1, lon1, lat2, lon2):
    if pd.isna(lat1) or pd.isna(lon1) or pd.isna(lat2) or pd.isna(lon2):
        return np.nan
    radius_miles = 3958.8
    lat1, lon1, lat2, lon2 = map(math.radians, [lat1, lon1, lat2, lon2])
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    a = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 2 * radius_miles * math.asin(math.sqrt(a))


def normalize_subject(row):
    return {
        "parcelid": str(row.get("parcelid", "")),
        "address": row.get("address"),
        "sqft": pd.to_numeric(row.get("house_size"), errors="coerce"),
        "beds": pd.to_numeric(row.get("bedrooms"), errors="coerce"),
        "baths": pd.to_numeric(row.get("bathrooms"), errors="coerce"),
        "lot_size": pd.to_numeric(row.get("lot_size"), errors="coerce"),
        "lat": pd.to_numeric(row.get("geo_latitude"), errors="coerce"),
        "lon": pd.to_numeric(row.get("geo_longitude"), errors="coerce"),
    }


def build_comps_table(master, subject, valuation_date=None, months_back=12, max_distance_miles=1.0,
                      sqft_tolerance=0.20, bed_diff=1, bath_diff=1):
    if valuation_date is None:
        valuation_date = date.today()

    df = master.copy()
    df["sale_price"] = pd.to_numeric(df.get("sale_amount"), errors="coerce")
    df["sale_date"] = pd.to_datetime(df.get("sold_date"), errors="coerce")
    df["sqft"] = pd.to_numeric(df.get("house_size"), errors="coerce")
    df["beds"] = pd.to_numeric(df.get("bedrooms"), errors="coerce")
    df["baths"] = pd.to_numeric(df.get("bathrooms"), errors="coerce")
    df["lot_size"] = pd.to_numeric(df.get("lot_size"), errors="coerce")
    df["lat"] = pd.to_numeric(df.get("geo_latitude"), errors="coerce")
    df["lon"] = pd.to_numeric(df.get("geo_longitude"), errors="coerce")

    comps = df[
        (df["sale_price"].notna())
        & (df["sale_price"] > 50_000)
        & (df["sale_date"].notna())
        & (df["sqft"].notna())
        & (df["sqft"] > 0)
    ].copy()

    comps = comps[comps.get("parcelid").astype(str) != str(subject.get("parcelid"))]

    end = pd.Timestamp(valuation_date)
    start = end - pd.DateOffset(months=int(months_back))
    comps = comps[(comps["sale_date"] <= end) & (comps["sale_date"] >= start)]

    subject_sqft = subject.get("sqft")
    if pd.notna(subject_sqft) and subject_sqft > 0:
        comps = comps[abs(comps["sqft"] - subject_sqft) <= subject_sqft * sqft_tolerance]

    if pd.notna(subject.get("beds")):
        comps = comps[abs(comps["beds"] - subject["beds"]) <= bed_diff]

    if pd.notna(subject.get("baths")):
        comps = comps[abs(comps["baths"] - subject["baths"]) <= bath_diff]

    comps["distance"] = comps.apply(
        lambda r: haversine_miles(subject.get("lat"), subject.get("lon"), r["lat"], r["lon"]),
        axis=1,
    )
    if max_distance_miles is not None:
        comps = comps[(comps["distance"].notna()) & (comps["distance"] <= max_distance_miles)]

    if comps.empty:
        return comps

    comps = calculate_similarity_score(subject, comps)
    comps["price_per_sqft"] = safe_price_per_sqft(comps)

    out = comps[[
        "address", "sale_date", "sale_price", "sqft", "beds", "baths", "lot_size",
        "distance", "price_per_sqft", "similarity_score", "parcelid"
    ]].copy()
    out.insert(0, "select", False)
    out["sale_date"] = out["sale_date"].dt.date
    out["distance"] = out["distance"].round(2)
    out["price_per_sqft"] = out["price_per_sqft"].round(0)
    out["similarity_score"] = out["similarity_score"].round(3)
    return out
