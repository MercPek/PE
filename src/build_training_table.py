import json

import pandas as pd

from src.config import MASTER_PARQUET, TRAINING_PARQUET, PROCESSED_DIR, MODEL_METADATA_FILE, MODELS_DIR
from src.features import build_training_target_and_dates


def main():
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    MODELS_DIR.mkdir(parents=True, exist_ok=True)

    df = pd.read_parquet(MASTER_PARQUET)
    train_df, target_col, sale_date_col = build_training_target_and_dates(df)

    print("Training table shape:", train_df.shape)
    print("Target column:", target_col)
    print("Sale date column:", sale_date_col)
    print("Sale year range:", train_df["sale_year"].min(), train_df["sale_year"].max())

    train_df.to_parquet(TRAINING_PARQUET, index=False)

    metadata = {
        "target_col": target_col,
        "sale_date_col": sale_date_col,
        "rows": int(len(train_df)),
        "sale_year_min": int(train_df["sale_year"].min()),
        "sale_year_max": int(train_df["sale_year"].max()),
    }

    with open(MODEL_METADATA_FILE, "w", encoding="utf-8") as f:
        json.dump(metadata, f, indent=2)

    print(f"Saved {TRAINING_PARQUET}")
    print(f"Saved {MODEL_METADATA_FILE}")


if __name__ == "__main__":
    main()
