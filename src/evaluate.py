import json

import joblib
import pandas as pd

from src.config import MODEL_FILE


def main():
    artifact = joblib.load(MODEL_FILE)
    metrics = artifact.get("metrics", [])
    if not metrics:
        print("No metrics found in model artifact.")
        return
    df = pd.DataFrame(metrics)
    print("Model metrics (sorted by RMSE):")
    print(df.to_string(index=False))
    print("\nBest model:", artifact.get("best_model_name"))
    print("Test start year:", artifact.get("test_start_year"))


if __name__ == "__main__":
    main()
