import json

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from src.config import MODEL_FILE, MODEL_METADATA_FILE, MODELS_DIR, TRAINING_PARQUET
from src.features import columns_to_drop_for_training


def is_waterfront_df(df: pd.DataFrame) -> pd.Series:
    water_frontage = pd.to_numeric(df.get("water_frontage", 0), errors="coerce").fillna(0)
    waterfront_name = df.get("wtrfntnm", pd.Series(index=df.index, dtype=object)).notna()
    return (water_frontage > 0) | waterfront_name


def make_onehot():
    try:
        return OneHotEncoder(handle_unknown="ignore", sparse_output=False)
    except TypeError:
        return OneHotEncoder(handle_unknown="ignore", sparse=False)


def rmse(y_true, y_pred):
    return float(np.sqrt(mean_squared_error(y_true, y_pred)))


def evaluate_model(name, model, X_train, y_train_log, X_test, y_test):
    model.fit(X_train, y_train_log)
    pred = np.expm1(model.predict(X_test))
    return {
        "model_name": name,
        "mae": float(mean_absolute_error(y_test, pred)),
        "rmse": rmse(y_test, pred),
        "r2": float(r2_score(y_test, pred)),
        "median_abs_error": float(np.median(np.abs(y_test - pred))),
    }, model


def main():
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    with open(MODEL_METADATA_FILE, "r", encoding="utf-8") as f:
        metadata = json.load(f)
    target_col = metadata["target_col"]
    sale_date_col = metadata["sale_date_col"]

    df = pd.read_parquet(TRAINING_PARQUET)
    wf = is_waterfront_df(df)
    water_df = df[wf].copy()
    if len(water_df) < 120:
        raise RuntimeError(f"Not enough waterfront sales to train segment model: {len(water_df)}")

    max_year = int(water_df["sale_year"].max())
    test_start_year = max_year - 2
    train_df = water_df[water_df["sale_year"] < test_start_year].copy()
    test_df = water_df[water_df["sale_year"] >= test_start_year].copy()
    if len(test_df) < 25:
        test_start_year = max_year - 3
        train_df = water_df[water_df["sale_year"] < test_start_year].copy()
        test_df = water_df[water_df["sale_year"] >= test_start_year].copy()

    drop_cols = columns_to_drop_for_training(df, target_col, sale_date_col)
    # For waterfront homes, assessed land/improvement value is an important
    # premium signal. The general historical model drops it to avoid leakage,
    # but the waterfront segment is intended for today's listing assessment.
    drop_cols = [c for c in drop_cols if c not in {"assdimprval", "assdlandval", "assdttlval"}]
    for col in ["parcelid", "parcel_id"]:
        if col in df.columns and col not in drop_cols:
            drop_cols.append(col)

    X_train = train_df.drop(columns=[c for c in drop_cols if c in train_df.columns])
    y_train = train_df[target_col]
    y_train_log = np.log1p(y_train)
    X_test = test_df.drop(columns=[c for c in drop_cols if c in test_df.columns])
    y_test = test_df[target_col]

    all_null_cols = X_train.columns[X_train.isna().all()].tolist()
    X_train = X_train.drop(columns=all_null_cols)
    X_test = X_test.drop(columns=[c for c in all_null_cols if c in X_test.columns])

    text_like = [c for c in X_train.columns if X_train[c].dtype == "object" and X_train[c].nunique(dropna=True) > 100]
    X_train = X_train.drop(columns=text_like)
    X_test = X_test.drop(columns=[c for c in text_like if c in X_test.columns])

    numeric_cols = X_train.select_dtypes(include=["number", "bool"]).columns.tolist()
    categorical_cols = [c for c in X_train.columns if c not in numeric_cols]

    num = Pipeline(steps=[("imputer", SimpleImputer(strategy="median"))])
    num_scaled = Pipeline(steps=[("imputer", SimpleImputer(strategy="median")), ("scaler", StandardScaler())])
    cat = Pipeline(steps=[("imputer", SimpleImputer(strategy="most_frequent")), ("onehot", make_onehot())])
    tree_pre = ColumnTransformer([("num", num, numeric_cols), ("cat", cat, categorical_cols)], remainder="drop")
    lin_pre = ColumnTransformer([("num", num_scaled, numeric_cols), ("cat", cat, categorical_cols)], remainder="drop")

    candidates = {
        "waterfront_ridge": Pipeline([("preprocess", lin_pre), ("model", Ridge(alpha=1.0))]),
        "waterfront_random_forest": Pipeline([("preprocess", tree_pre), ("model", RandomForestRegressor(n_estimators=400, random_state=42, n_jobs=-1, min_samples_leaf=2))]),
    }

    results = []
    fitted = {}
    for name, model in candidates.items():
        print(f"Training {name}...")
        metrics, fit = evaluate_model(name, model, X_train, y_train_log, X_test, y_test)
        print(metrics)
        results.append(metrics)
        fitted[name] = fit

    results_df = pd.DataFrame(results).sort_values("rmse")
    best_name = str(results_df.iloc[0]["model_name"])
    segment_artifact = {
        "model": fitted[best_name],
        "models": fitted,
        "available_models": list(fitted.keys()),
        "feature_columns": X_train.columns.tolist(),
        "drop_columns": drop_cols + all_null_cols + text_like,
        "target_col": target_col,
        "sale_date_col": sale_date_col,
        "test_start_year": test_start_year,
        "metrics": results_df.to_dict(orient="records"),
        "best_model_name": best_name,
        "segment": "waterfront",
        "training_rows": len(train_df),
        "test_rows": len(test_df),
    }

    artifact = joblib.load(MODEL_FILE)
    artifact.setdefault("segment_models", {})["waterfront"] = segment_artifact
    artifact.setdefault("segment_rules", {})["waterfront"] = "water_frontage > 0 or wtrfntnm present"
    joblib.dump(artifact, MODEL_FILE)
    print("Waterfront rows:", len(water_df))
    print("Train rows:", len(train_df), "Test rows:", len(test_df), "Test start year:", test_start_year)
    print(results_df)
    print("Saved waterfront segment model:", best_name)


if __name__ == "__main__":
    main()
