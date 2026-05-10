import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import HuberRegressor, Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from src.config import MODEL_FILE, TRAINING_PARQUET
from src.predict import prepare_prediction_row
from src.waterfront_premium import build_premium_features, is_waterfront_series


def make_onehot():
    try:
        return OneHotEncoder(handle_unknown="ignore", sparse_output=False)
    except TypeError:
        return OneHotEncoder(handle_unknown="ignore", sparse=False)


def rmse(y_true, y_pred):
    return float(np.sqrt(mean_squared_error(y_true, y_pred)))


def base_predict(root_artifact: dict, rows: pd.DataFrame) -> np.ndarray:
    model_name = root_artifact.get("best_model_name", "best_model")
    model = (root_artifact.get("models") or {}).get(model_name) or root_artifact["model"]
    preds = []
    for _, row in rows.iterrows():
        one = pd.DataFrame([row])
        X = prepare_prediction_row(one, root_artifact, int(row["sale_year"]), int(row["sale_month"]))
        preds.append(float(np.expm1(model.predict(X)[0])))
    return np.array(preds)


def make_market_stats(train_df: pd.DataFrame) -> dict:
    recent_cutoff = int(train_df["sale_year"].max()) - 2
    recent = train_df[train_df["sale_year"] >= recent_cutoff].copy()
    if recent.empty:
        recent = train_df.copy()
    house_size = pd.to_numeric(recent.get("house_size"), errors="coerce")
    sale_amount = pd.to_numeric(recent.get("sale_amount"), errors="coerce")
    assd_land = pd.to_numeric(recent.get("assdlandval"), errors="coerce")
    ppsf = sale_amount / house_size.replace(0, np.nan)
    land_ratio = sale_amount / assd_land.replace(0, np.nan)
    return {
        "recent_waterfront_ppsf": float(ppsf.replace([np.inf, -np.inf], np.nan).dropna().median()),
        "recent_waterfront_sale_to_assdland": float(land_ratio.replace([np.inf, -np.inf], np.nan).dropna().median()),
    }


def evaluate(name: str, model, X_train, y_train, X_test, y_test, base_test):
    model.fit(X_train, y_train)
    adj_log = np.clip(model.predict(X_test), -0.25, 0.45)
    pred = base_test * np.exp(adj_log)
    return {
        "model_name": name,
        "mae": float(mean_absolute_error(y_test, pred)),
        "rmse": rmse(y_test, pred),
        "r2": float(r2_score(y_test, pred)),
        "median_abs_error": float(np.median(np.abs(y_test - pred))),
        "mean_adjustment_pct": float((np.exp(adj_log).mean() - 1) * 100),
    }, model


def main():
    root = joblib.load(MODEL_FILE)
    df = pd.read_parquet(TRAINING_PARQUET)
    wf = is_waterfront_series(df)
    water = df[wf].copy()
    water = water[pd.to_numeric(water["sale_amount"], errors="coerce") > 50_000].copy()

    max_year = int(water["sale_year"].max())
    test_start_year = max_year - 2
    train = water[water["sale_year"] < test_start_year].copy()
    test = water[water["sale_year"] >= test_start_year].copy()

    print("Waterfront rows:", len(water), "Train:", len(train), "Test:", len(test), "Test start:", test_start_year)
    market_stats = make_market_stats(train)
    print("Market stats:", market_stats)

    base_train = base_predict(root, train)
    base_test = base_predict(root, test)
    y_train_sale = pd.to_numeric(train["sale_amount"], errors="coerce").to_numpy(dtype=float)
    y_test_sale = pd.to_numeric(test["sale_amount"], errors="coerce").to_numpy(dtype=float)
    y_train_resid = np.log(y_train_sale) - np.log(np.maximum(base_train, 1))

    X_train = build_premium_features(train, base_train.tolist(), train["sale_year"].tolist(), train["sale_month"].tolist(), market_stats)
    X_test = build_premium_features(test, base_test.tolist(), test["sale_year"].tolist(), test["sale_month"].tolist(), market_stats)
    numeric_cols = X_train.select_dtypes(include=["number", "bool"]).columns.tolist()
    categorical_cols = [c for c in X_train.columns if c not in numeric_cols]

    num_scaled = Pipeline([("imputer", SimpleImputer(strategy="median")), ("scaler", StandardScaler())])
    num = Pipeline([("imputer", SimpleImputer(strategy="median"))])
    cat = Pipeline([("imputer", SimpleImputer(strategy="most_frequent")), ("onehot", make_onehot())])
    linear_pre = ColumnTransformer([("num", num_scaled, numeric_cols), ("cat", cat, categorical_cols)], remainder="drop")
    tree_pre = ColumnTransformer([("num", num, numeric_cols), ("cat", cat, categorical_cols)], remainder="drop")

    candidates = {
        "premium_ridge": Pipeline([("preprocess", linear_pre), ("model", Ridge(alpha=2.0))]),
        "premium_huber": Pipeline([("preprocess", linear_pre), ("model", HuberRegressor(alpha=0.001, epsilon=1.5, max_iter=1000))]),
        "premium_gradient_boosting": Pipeline([("preprocess", tree_pre), ("model", GradientBoostingRegressor(random_state=42, n_estimators=120, learning_rate=0.035, max_depth=2, min_samples_leaf=8))]),
        "premium_random_forest": Pipeline([("preprocess", tree_pre), ("model", RandomForestRegressor(random_state=42, n_estimators=300, min_samples_leaf=5, n_jobs=-1))]),
    }

    base_metrics = {
        "model_name": "base_avm_no_premium",
        "mae": float(mean_absolute_error(y_test_sale, base_test)),
        "rmse": rmse(y_test_sale, base_test),
        "r2": float(r2_score(y_test_sale, base_test)),
        "median_abs_error": float(np.median(np.abs(y_test_sale - base_test))),
        "bias": float(np.mean(base_test - y_test_sale)),
    }
    print("Base metrics:", base_metrics)

    results = []
    fitted = {}
    for name, model in candidates.items():
        metrics, fit = evaluate(name, model, X_train, y_train_resid, X_test, y_test_sale, base_test)
        metrics["bias"] = float(np.mean(base_test * np.exp(np.clip(fit.predict(X_test), -0.25, 0.45)) - y_test_sale))
        print(metrics)
        results.append(metrics)
        fitted[name] = fit

    results_df = pd.DataFrame(results).sort_values(["mae", "median_abs_error"])
    best = str(results_df.iloc[0]["model_name"])
    best_metrics = results_df.iloc[0].to_dict()
    enabled = bool(best_metrics["mae"] < base_metrics["mae"] and best_metrics["median_abs_error"] <= base_metrics["median_abs_error"] * 1.10)

    root["waterfront_premium"] = {
        "enabled": enabled,
        "model": fitted[best],
        "model_name": best,
        "feature_columns": X_train.columns.tolist(),
        "market_stats": market_stats,
        "adjustment_log_clip": [-0.25, 0.45],
        "base_metrics": base_metrics,
        "metrics": results_df.to_dict(orient="records"),
        "training_rows": len(train),
        "test_rows": len(test),
        "test_start_year": test_start_year,
        "notes": "Residual premium calibrator on top of base AVM for waterfront homes only.",
    }
    joblib.dump(root, MODEL_FILE)
    print("\nModel comparison:")
    print(results_df)
    print("Selected:", best, "enabled:", enabled)
    print("Saved waterfront premium artifact to", MODEL_FILE)


if __name__ == "__main__":
    main()
