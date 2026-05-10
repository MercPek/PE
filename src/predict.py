import re
from dataclasses import dataclass

import joblib
import numpy as np
import pandas as pd

from src.config import MASTER_PARQUET, MODEL_FILE, ADDRESS_COL_CANDIDATES, PARCEL_ID_COL
from src.features import find_first_existing_column, add_valuation_date_features, add_common_engineered_features
from src.waterfront_premium import apply_waterfront_premium


@dataclass
class PriceEstimate:
    parcelid: str | None
    address: str | None
    valuation_year: int
    valuation_month: int
    estimated_price: float
    low_estimate: float
    high_estimate: float
    model_name: str


def normalize_address(value: str) -> str:
    value = str(value).lower().strip()
    value = re.sub(r"[^a-z0-9 ]+", " ", value)
    value = re.sub(r"\s+", " ", value)
    direction_aliases = {
        "north": "n",
        "south": "s",
        "east": "e",
        "west": "w",
        "northeast": "ne",
        "northwest": "nw",
        "southeast": "se",
        "southwest": "sw",
    }
    tokens = [direction_aliases.get(token, token) for token in value.split()]
    return " ".join(tokens)


def load_artifact():
    return joblib.load(MODEL_FILE)


def load_master():
    return pd.read_parquet(MASTER_PARQUET)


def find_property_by_address(df: pd.DataFrame, address_query: str) -> pd.DataFrame:
    address_col = find_first_existing_column(df, ADDRESS_COL_CANDIDATES)
    if not address_col:
        raise ValueError(f"Could not find address column. Tried: {ADDRESS_COL_CANDIDATES}")
    q = normalize_address(address_query)
    normalized = df[address_col].astype(str).map(normalize_address)
    mask = normalized.str.contains(re.escape(q), na=False)
    matches = df[mask].copy()
    if matches.empty:
        q_tokens = q.split()
        if q_tokens:
            mask = normalized.apply(lambda x: set(q_tokens).issubset(set(str(x).split())))
            matches = df[mask].copy()
    return matches


def prepare_prediction_row(row: pd.DataFrame, artifact: dict, valuation_year: int, valuation_month: int) -> pd.DataFrame:
    out = row.copy()
    out = add_valuation_date_features(out, valuation_year, valuation_month)
    out = add_common_engineered_features(out)
    X = out.drop(columns=[c for c in artifact["drop_columns"] if c in out.columns], errors="ignore")
    for col in ["parcelid", "parcel_id"]:
        if col in X.columns:
            X = X.drop(columns=[col])
    feature_columns = artifact["feature_columns"]
    for col in feature_columns:
        if col not in X.columns:
            X[col] = np.nan
    return X[feature_columns]


def is_waterfront_row(row: pd.Series) -> bool:
    water_frontage = pd.to_numeric(row.get("water_frontage"), errors="coerce")
    return (pd.notna(water_frontage) and water_frontage > 0) or pd.notna(row.get("wtrfntnm"))


def select_prediction_artifact(root_artifact: dict, selected: pd.DataFrame, model_name: str | None = None) -> tuple[dict, str]:
    row = selected.iloc[0]
    segment_models = root_artifact.get("segment_models") or {}
    auto_requested = model_name in (None, "", "auto_segmented")
    if root_artifact.get("segment_models_enabled") and auto_requested and is_waterfront_row(row) and "waterfront" in segment_models:
        artifact = segment_models["waterfront"]
        return artifact, artifact.get("best_model_name", "waterfront")
    return root_artifact, model_name or root_artifact.get("best_model_name", "best_model")


def get_available_models() -> list[str]:
    artifact = load_artifact()
    models = artifact.get("available_models") or list((artifact.get("models") or {}).keys())
    if not models:
        models = [artifact.get("best_model_name", "best_model")]
    if artifact.get("waterfront_premium", {}).get("enabled"):
        models = ["auto_waterfront_premium"] + [m for m in models if m != "auto_waterfront_premium"]
    if artifact.get("segment_models_enabled") and artifact.get("segment_models"):
        return ["auto_segmented"] + [m for m in models if m != "auto_segmented"]
    return models


def estimate_by_address(address: str, valuation_year: int, valuation_month: int, model_name: str | None = None) -> tuple[PriceEstimate, pd.DataFrame]:
    artifact = load_artifact()
    master = load_master()
    matches = find_property_by_address(master, address)
    if matches.empty:
        raise ValueError(f"No property found for address query: {address}")
    selected = matches.iloc[[0]].copy()
    prediction_artifact, selected_model_name = select_prediction_artifact(artifact, selected, model_name)
    X = prepare_prediction_row(selected, prediction_artifact, valuation_year, valuation_month)

    requested_model_name = model_name
    models = prediction_artifact.get("models") or {}
    model_lookup_name = selected_model_name
    if selected_model_name == "auto_waterfront_premium":
        model_lookup_name = prediction_artifact.get("best_model_name", "best_model")
    model = models.get(model_lookup_name) if models else None
    if model is None:
        model = prediction_artifact["model"]
        model_lookup_name = prediction_artifact.get("best_model_name", model_lookup_name)

    pred_log = model.predict(X)[0]
    pred = float(np.expm1(pred_log))
    premium_allowed = requested_model_name in (None, "", "auto_waterfront_premium", artifact.get("best_model_name", "best_model"))
    if premium_allowed and is_waterfront_row(selected.iloc[0]):
        adjusted_pred, premium_name, _adjustment_log = apply_waterfront_premium(artifact, selected.iloc[0], pred, valuation_year, valuation_month)
        if premium_name:
            pred = adjusted_pred
            selected_model_name = f"{model_lookup_name}+{premium_name}"
        else:
            selected_model_name = model_lookup_name
    else:
        selected_model_name = model_lookup_name
    low = pred * 0.90
    high = pred * 1.10
    address_col = find_first_existing_column(master, ADDRESS_COL_CANDIDATES)
    parcel_col = PARCEL_ID_COL if PARCEL_ID_COL in selected.columns else None
    result = PriceEstimate(
        parcelid=str(selected.iloc[0][parcel_col]) if parcel_col else None,
        address=str(selected.iloc[0][address_col]) if address_col else address,
        valuation_year=valuation_year,
        valuation_month=valuation_month,
        estimated_price=pred,
        low_estimate=low,
        high_estimate=high,
        model_name=selected_model_name,
    )
    return result, selected


if __name__ == "__main__":
    estimate, _ = estimate_by_address("9203 SE 40th", 2025, 6)
    print(estimate)
