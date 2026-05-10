from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = PROJECT_ROOT / "data"
RAW_DIR = DATA_DIR / "raw"
PROCESSED_DIR = DATA_DIR / "processed"
MODELS_DIR = PROJECT_ROOT / "models"
REPORTS_DIR = PROJECT_ROOT / "reports"

# Prefer the plan's filename, fall back to existing compact JSON in this copied project.
UNIFIED_JSON = DATA_DIR / "mercer_island_unified.json"
COMPACT_UNIFIED_JSON = DATA_DIR / "mercer_island_unified_compact.json"
SPATIAL_REF_XLSX = DATA_DIR / "Mercer_Island_Spatial_Ref.xlsx"
MASTER_PARQUET = PROCESSED_DIR / "master_properties.parquet"
TRAINING_PARQUET = PROCESSED_DIR / "training_table.parquet"

MODEL_FILE = MODELS_DIR / "best_price_model.joblib"
MODEL_METADATA_FILE = MODELS_DIR / "model_metadata.json"

PARCEL_ID_COL = "parcelid"
ADDRESS_COL_CANDIDATES = [
    "address",
    "site_address",
    "property_address",
    "situs_address",
    "full_address",
]

TARGET_COL_CANDIDATES = [
    "last_sold_price",
    "last_sale_price",
    "sale_price",
    "sold_price",
    "saleamount",
    "sale_amount",
    "lastsoldprice",
]

SALE_DATE_COL_CANDIDATES = [
    "last_sold_date",
    "last_sale_date",
    "sale_date",
    "sold_date",
    "solddate",
    "sale_dt",
]
