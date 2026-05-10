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

from src.config import TRAINING_PARQUET, MODEL_FILE, MODEL_METADATA_FILE, MODELS_DIR
from src.features import columns_to_drop_for_training

try:
    from xgboost import XGBRegressor
except Exception:
    XGBRegressor = None
try:
    from lightgbm import LGBMRegressor
except Exception:
    LGBMRegressor = None
try:
    from catboost import CatBoostRegressor
except Exception:
    CatBoostRegressor = None


def rmse(y_true, y_pred):
    return float(np.sqrt(mean_squared_error(y_true, y_pred)))


def evaluate_model(name, model, X_train, y_train_log, X_test, y_test):
    model.fit(X_train, y_train_log)
    pred_log = model.predict(X_test)
    pred = np.expm1(pred_log)
    return {
        "model_name": name,
        "mae": float(mean_absolute_error(y_test, pred)),
        "rmse": rmse(y_test, pred),
        "r2": float(r2_score(y_test, pred)),
        "median_abs_error": float(np.median(np.abs(y_test - pred))),
    }, model


def make_onehot():
    try:
        return OneHotEncoder(handle_unknown="ignore", sparse_output=False)
    except TypeError:
        return OneHotEncoder(handle_unknown="ignore", sparse=False)


def main():
    MODELS_DIR.mkdir(parents=True, exist_ok=True)

    with open(MODEL_METADATA_FILE, "r", encoding="utf-8") as f:
        metadata = json.load(f)

    target_col = metadata["target_col"]
    sale_date_col = metadata["sale_date_col"]
    df = pd.read_parquet(TRAINING_PARQUET)

    max_year = int(df["sale_year"].max())
    test_start_year = max_year
    train_df = df[df["sale_year"] < test_start_year].copy()
    test_df = df[df["sale_year"] >= test_start_year].copy()
    if len(test_df) < 30:
        test_start_year = max_year - 1
        train_df = df[df["sale_year"] < test_start_year].copy()
        test_df = df[df["sale_year"] >= test_start_year].copy()

    print("Train rows:", len(train_df))
    print("Test rows:", len(test_df))
    print("Test start year:", test_start_year)

    drop_cols = columns_to_drop_for_training(df, target_col, sale_date_col)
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

    # Drop free-text high-cardinality fields for MVP stability.
    text_like = [c for c in X_train.columns if X_train[c].dtype == "object" and X_train[c].nunique(dropna=True) > 250]
    X_train = X_train.drop(columns=text_like)
    X_test = X_test.drop(columns=[c for c in text_like if c in X_test.columns])

    numeric_cols = X_train.select_dtypes(include=["number", "bool"]).columns.tolist()
    categorical_cols = [c for c in X_train.columns if c not in numeric_cols]

    numeric_transformer = Pipeline(steps=[("imputer", SimpleImputer(strategy="median"))])
    numeric_scaled_transformer = Pipeline(steps=[("imputer", SimpleImputer(strategy="median")), ("scaler", StandardScaler())])
    categorical_transformer = Pipeline(steps=[("imputer", SimpleImputer(strategy="most_frequent")), ("onehot", make_onehot())])

    tree_preprocessor = ColumnTransformer(
        transformers=[("num", numeric_transformer, numeric_cols), ("cat", categorical_transformer, categorical_cols)],
        remainder="drop",
    )
    linear_preprocessor = ColumnTransformer(
        transformers=[("num", numeric_scaled_transformer, numeric_cols), ("cat", categorical_transformer, categorical_cols)],
        remainder="drop",
    )

    candidates = {
        "ridge_baseline": Pipeline(steps=[("preprocess", linear_preprocessor), ("model", Ridge(alpha=1.0))]),
        "random_forest": Pipeline(steps=[("preprocess", tree_preprocessor), ("model", RandomForestRegressor(n_estimators=250, random_state=42, n_jobs=-1, min_samples_leaf=2))]),
    }
    if XGBRegressor:
        candidates["xgboost"] = Pipeline(steps=[("preprocess", tree_preprocessor), ("model", XGBRegressor(n_estimators=500, learning_rate=0.035, max_depth=4, subsample=0.85, colsample_bytree=0.85, objective="reg:squarederror", tree_method="hist", random_state=42, n_jobs=-1))])
    if LGBMRegressor:
        candidates["lightgbm"] = Pipeline(steps=[("preprocess", tree_preprocessor), ("model", LGBMRegressor(n_estimators=500, learning_rate=0.035, num_leaves=31, random_state=42, n_jobs=-1, verbose=-1))])
    if CatBoostRegressor:
        candidates["catboost"] = Pipeline(steps=[("preprocess", tree_preprocessor), ("model", CatBoostRegressor(iterations=500, learning_rate=0.035, depth=6, loss_function="RMSE", random_seed=42, verbose=False))])

    results = []
    fitted_models = {}
    for name, model in candidates.items():
        print(f"Training {name}...")
        try:
            metrics, fitted = evaluate_model(name, model, X_train, y_train_log, X_test, y_test)
            print(metrics)
            results.append(metrics)
            fitted_models[name] = fitted
        except Exception as e:
            print(f"SKIPPED {name}: {e}")

    results_df = pd.DataFrame(results).sort_values("rmse")
    print("\nModel comparison:")
    print(results_df)
    best_name = results_df.iloc[0]["model_name"]

    artifact = {
        "model": fitted_models[best_name],  # backward-compatible default/best model
        "models": fitted_models,
        "available_models": list(fitted_models.keys()),
        "feature_columns": X_train.columns.tolist(),
        "drop_columns": drop_cols + all_null_cols + text_like,
        "target_col": target_col,
        "sale_date_col": sale_date_col,
        "test_start_year": test_start_year,
        "metrics": results_df.to_dict(orient="records"),
        "best_model_name": best_name,
    }
    joblib.dump(artifact, MODEL_FILE)
    print(f"Saved best model: {best_name}")
    print(f"Model file: {MODEL_FILE}")


if __name__ == "__main__":
    main()
