from flask import Flask, jsonify, request, render_template
import pandas as pd
import json
import numpy as np
from math import radians, cos, sin, asin, sqrt
from geopy.geocoders import Nominatim
from pathlib import Path
import sys

PROJECT_ROOT = Path(__file__).resolve().parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.append(str(PROJECT_ROOT))

try:
    from src.predict import estimate_by_address, find_property_by_address, get_available_models, load_master
    PRICE_MODEL_AVAILABLE = True
except Exception as e:
    print(f"Price model import warning: {e}")
    PRICE_MODEL_AVAILABLE = False

app = Flask(__name__, template_folder="templates", static_folder="static")

# ==========================
# LOAD UNIFIED JSON DATA (20x faster than Excel!)
# ==========================
print("Loading unified JSON data...")
with open('data/mercer_island_unified_compact.json', 'r') as f:
    json_data = json.load(f)

METADATA = json_data['metadata']
PARCELS_DICT = json_data['parcels']

print(f"Loaded {METADATA['total_parcels']:,} parcels from JSON")

# Convert JSON to DataFrame for compatibility with existing code
def json_to_dataframe():
    records = []
    for parcel_id, parcel_data in PARCELS_DICT.items():
        record = {'ParcelId': parcel_id}
        for key, value in parcel_data.items():
            if key == 'geo':
                geo = parcel_data['geo']
                record['Lat'] = geo.get('Latitude')
                record['Lon'] = geo.get('Longitude')
                record['LotSizeSqFt'] = geo.get('LotSizeSqFt')
                record['overlap_area_sqft'] = geo.get('overlap_area_sqft')
                # Rename Slope % to Slope to avoid URL encoding issues
                record['Slope'] = geo.get('Slope %', 0)
            elif key == 'permits':
                record['permits'] = value if value else []
                record['permit_count'] = len(value) if value else 0
                total_fees = 0
                if value:
                    for permit in value:
                        fee = permit.get('Fees')
                        if fee:
                            try:
                                total_fees += float(fee)
                            except:
                                pass
                record['permit_fees'] = total_fees
            else:
                record[key] = value
        records.append(record)
    return pd.DataFrame(records)

print("Converting JSON to DataFrames...")
sfr_df = json_to_dataframe()

# Ensure numeric columns are properly typed
if 'Slope' in sfr_df.columns:
    sfr_df['Slope'] = pd.to_numeric(sfr_df['Slope'], errors='coerce').fillna(0)

# Create permits DataFrame
permits_records = []
for parcel_id, parcel_data in PARCELS_DICT.items():
    permits = parcel_data.get('permits', [])
    for permit in permits:
        permit_record = {'ParcelId': parcel_id, **permit}
        permits_records.append(permit_record)

permits_df = pd.DataFrame(permits_records) if permits_records else pd.DataFrame()

print(f"Ready: {len(sfr_df):,} properties, {len(permits_df):,} permits")

# Replace NaN with None for JSON compatibility
sfr_df = sfr_df.replace({np.nan: None})
permits_df = permits_df.replace({np.nan: None})

# ==========================
# FLIP DETECTION
# ==========================
def parse_date_safe(x):
    try:
        return pd.to_datetime(x)
    except:
        return pd.NaT

if "Sold  Date" in sfr_df.columns:
    sfr_df["SaleDateParsed"] = sfr_df["Sold  Date"].apply(parse_date_safe)
elif "DocRcrdgDt" in sfr_df.columns:
    sfr_df["SaleDateParsed"] = sfr_df["DocRcrdgDt"].apply(parse_date_safe)
else:
    sfr_df["SaleDateParsed"] = pd.NaT

def detect_flip(row):
    sale_date = row.get("SaleDateParsed")
    permits = row.get("permits", [])

    if not permits or pd.isna(sale_date):
        return False

    total_fees = 0

    for p in permits:
        permit_date = parse_date_safe(p.get("Date"))
        fee = pd.to_numeric(p.get("Fees", 0), errors="coerce") or 0
        total_fees += fee

        if pd.notna(permit_date) and permit_date > sale_date:
            if total_fees > 5000:
                return True

    return False

sfr_df["is_flip"] = sfr_df.apply(detect_flip, axis=1)

# ==========================
# DATASET SELECTOR
# ==========================
def get_dataset(name):
    if name == "sfr":
        return sfr_df.copy()
    elif name == "permits":
        return permits_df.copy()
    elif name == "combined":
        return sfr_df.copy()
    return sfr_df.copy()

# ==========================
# COLUMN RESOLVER
# ==========================
def resolve_column(df, col_input):
    col_input = str(col_input).strip().lower()

    for c in df.columns:
        if c.strip().lower() == col_input:
            return c

    for c in df.columns:
        if col_input in c.lower():
            return c

    return None

# ==========================
# ROUTES
# ==========================
def _asset_version(filename):
    try:
        return int((PROJECT_ROOT / "static" / filename).stat().st_mtime)
    except Exception:
        return 1

@app.route("/")
def index():
    return render_template(
        "price_estimator.html",
        ico_version=_asset_version("images/MercerPE_ICON.png"),
        css_version=_asset_version("css/price_estimator.css"),
        js_version=_asset_version("js/price_estimator.js"),
    )

@app.route("/report")
def price_report_page():
    return render_template(
        "price_report.html",
        ico_version=_asset_version("images/MercerPE_ICON.png"),
        css_version=_asset_version("css/price_estimator.css"),
        js_version=_asset_version("js/price_report.js"),
    )

@app.route("/mi-insider")
def mi_insider_old():
    return render_template("index_unified.html")

@app.route("/old")
def index_old():
    return render_template("index.html")

@app.route("/slopes-geojson")
def slopes_geojson():
    """Serve the slope layer GeoJSON for map overlay"""
    import os
    geojson_path = os.path.join("data", "Mercer_Island_Environmental_Slopes.geojson")
    try:
        with open(geojson_path, 'r') as f:
            geojson_data = json.load(f)
        return jsonify(geojson_data)
    except Exception as e:
        return jsonify({"error": str(e)}), 404

@app.route("/headers")
def headers():
    dataset = request.args.get("dataset", "sfr")
    df = get_dataset(dataset)
    return jsonify(list(df.columns)) if not df.empty else jsonify([])

@app.route("/data")
def get_data():
    """Return all property data for initial load"""
    dataset = request.args.get("dataset", "sfr")
    df = get_dataset(dataset)
    # Replace NaN/NaT with None for JSON serialization
    df = df.replace({np.nan: None, pd.NaT: None})
    return jsonify(df.to_dict(orient="records"))

# Load labels from JSON (loaded once at startup)
with open('data/labels.json', 'r') as f:
    LABELS_DATA = json.load(f)

@app.route("/labels")
def labels():
    """Return friendly labels for UI from all sources"""
    dataset = request.args.get("dataset", "all")
    
    result = []
    
    try:
        # Load Titles labels from JSON
        if dataset in ["sfr", "all"]:
            for col, label in LABELS_DATA['titles'].items():
                label_str = label.strip()
                # Skip Address from filters
                if label_str == "Address":
                    continue
                # Skip WtrfntNm (categorical water frontage - we use the numeric "Water Frontage" instead)
                if col == "WtrfntNm":
                    continue
                # Use the friendly label as the column name since JSON data has friendly names
                result.append({
                    "column": label_str,  # Use friendly name as column
                    "label": label_str,
                    "source": "property"
                })
            
            print(f"  Titles: {len([r for r in result if r['source']=='property'])} labels")
        
        # Load Spatial labels from JSON
        if dataset in ["spatial", "all"]:
            try:
                for col, label in LABELS_DATA['spatial'].items():
                    label_str = label.strip()
                    # Rename "Slope %" to "Slope" to avoid URL encoding issues
                    if label_str == "Slope %":
                        label_str = "Slope"
                    # Skip if already exists from Titles
                    if not any(r['label'] == label_str for r in result):
                        result.append({
                            "column": label_str,
                            "label": label_str,
                            "source": "spatial"
                        })
                print(f"  Spatial: {len([r for r in result if r['source']=='spatial'])} labels")
            except Exception as e:
                print(f"Spatial labels error: {e}")
        
        # Add special "Permits" category
        if dataset in ["all"]:
            result.append({
                "column": "_permits_",
                "label": "Permits",
                "source": "permits_category"
            })
            print(f"  Added 'Permits' category")
        
        # Load Permit labels from JSON (for second-level)
        if dataset in ["permits", "all"]:
            for col, label in LABELS_DATA['permits'].items():
                label_str = label.strip()
                # Skip Parcel ID from permit filters
                if label_str == "Parcel ID":
                    continue
                # Permits in JSON also use friendly names
                result.append({
                    "column": label_str,  # Use friendly name
                    "label": label_str,
                    "source": "permit"
                })
            print(f"  Permits: {len([r for r in result if r['source']=='permit'])} labels")
        
        print(f"TOTAL: Returning {len(result)} labels for dataset={dataset}")
        return jsonify(result)
    except Exception as e:
        print(f"Label error ({dataset}): {e}")
        import traceback
        traceback.print_exc()
        return jsonify([])

@app.route("/range")
def get_range():
    dataset = request.args.get("dataset", "sfr")
    column = request.args.get("column")
    df = get_dataset(dataset)

    real_col = resolve_column(df, column)
    
    import sys
    print(f"DEBUG /range: column='{column}', real_col='{real_col}'", file=sys.stderr, flush=True)

    if not real_col:
        print(f"  -> Column not found", file=sys.stderr, flush=True)
        return jsonify({"min": None, "max": None})

    col = pd.to_numeric(df[real_col], errors="coerce").dropna()

    return jsonify({
        "min": float(col.min()) if not col.empty else None,
        "max": float(col.max()) if not col.empty else None
    })

@app.route("/unique-values")
def unique_values():
    dataset = request.args.get("dataset", "sfr")
    column = request.args.get("column")

    df = get_dataset(dataset)
    real_col = resolve_column(df, column)

    if not real_col:
        return jsonify([])

    # For Contractor, sort by permit count (most permits first)
    if column and column.lower() == "contractor":
        counts = df[real_col].dropna().astype(str).str.strip().value_counts()
        values = counts.index.tolist()  # Already sorted by count descending
    else:
        values = df[real_col].dropna().astype(str).str.strip().unique().tolist()
        values.sort()

    return jsonify(values)

# ==========================
# FILTER (UNCHANGED)
# ==========================
@app.route("/multi-filter", methods=["POST"])
def multi_filter():

    req = request.json
    dataset = req.get("dataset", "sfr")
    filters = req.get("filters", [])
    permit_filters = req.get("permitFilters", [])

    df = get_dataset(dataset)

    # Apply property filters
    for f in filters:

        col = f.get("col") or f.get("column")
        v1 = f.get("v1") if "v1" in f else f.get("value1")
        v2 = f.get("v2") if "v2" in f else f.get("value2")

        if v1 is None or str(v1).strip() == "":
            continue

        real_col = resolve_column(df, col)
        if not real_col:
            continue

        col_series = df[real_col]

        try:
            float(v1)
            if v2 not in [None, ""]:
                float(v2)
            is_numeric = True
        except:
            is_numeric = False

        if is_numeric:
            v1n = float(v1)
            v2n = float(v2) if v2 not in [None, ""] else v1n

            numeric_series = pd.to_numeric(col_series, errors="coerce")
            mask = (numeric_series >= v1n) & (numeric_series <= v2n)
            mask = mask.fillna(False)

            df = df[mask]

        else:
            val = str(v1).strip().lower()

            df = df[
                col_series.astype(str)
                .str.strip()
                .str.lower()
                .str.contains(val, na=False, regex=False)
            ]

    # Apply permit filters (ANY permit matches ALL conditions)
    if permit_filters and len(permit_filters) > 0:
        def has_matching_permit(permits_list):
            if not isinstance(permits_list, list) or len(permits_list) == 0:
                return False
            
            for permit in permits_list:
                # Check if THIS permit matches ALL conditions
                all_match = True
                
                for pf in permit_filters:
                    col = pf.get('col')
                    operator = pf.get('operator')
                    value = pf.get('value')
                    
                    if not col or not operator or not value:
                        continue
                    
                    permit_val = permit.get(col)
                    
                    # String comparison
                    if operator == 'contains':
                        if not permit_val or str(value).lower() not in str(permit_val).lower():
                            all_match = False
                            break
                    elif operator == 'equals':
                        if str(permit_val).lower() != str(value).lower():
                            all_match = False
                            break
                    elif operator == 'starts_with':
                        if not str(permit_val).lower().startswith(str(value).lower()):
                            all_match = False
                            break
                    elif operator == 'ends_with':
                        if not str(permit_val).lower().endswith(str(value).lower()):
                            all_match = False
                            break
                    # Date comparison
                    elif operator in ['after', 'before', 'equals']:
                        try:
                            permit_date = parse_date_safe(permit_val)
                            compare_date = parse_date_safe(value)
                            
                            if pd.isna(permit_date) or pd.isna(compare_date):
                                all_match = False
                                break
                            
                            if operator == 'after' and not (permit_date > compare_date):
                                all_match = False
                                break
                            elif operator == 'before' and not (permit_date < compare_date):
                                all_match = False
                                break
                            elif operator == 'equals' and not (permit_date == compare_date):
                                all_match = False
                                break
                        except:
                            all_match = False
                            break
                
                if all_match:
                    return True  # Found a permit that matches all conditions
            
            return False  # No permit matched all conditions
        
        # Filter dataframe
        df = df[df['permits'].apply(has_matching_permit)]

    if dataset == "permits":
        parcel_ids = df["ParcelId"].dropna().astype(str).unique().tolist()
        df = sfr_df[sfr_df["ParcelId"].isin(parcel_ids)].copy()

    if "SaleDateParsed" in df.columns:
        df = df.drop(columns=["SaleDateParsed"])

    records = df.to_dict(orient="records")

    def clean_nan(obj):
        if isinstance(obj, dict):
            return {k: clean_nan(v) for k, v in obj.items()}
        elif isinstance(obj, list):
            return [clean_nan(v) for v in obj]
        elif isinstance(obj, float) and np.isnan(obj):
            return None
        return obj

    records = clean_nan(records)

    return app.response_class(json.dumps(records), mimetype="application/json")

# ==========================
# PRICE ESTIMATOR API
# ==========================
def _money(x):
    try:
        return f"${float(x):,.0f}"
    except Exception:
        return "N/A"

def _safe_value(v):
    if isinstance(v, (list, dict, tuple)):
        return v
    try:
        if pd.isna(v):
            return None
    except Exception:
        pass
    if isinstance(v, (np.integer, np.floating)):
        v = v.item()
    if isinstance(v, float) and (np.isnan(v) or np.isinf(v)):
        return None
    return v

def _clean_records(records):
    return [{k: _safe_value(v) for k, v in rec.items()} for rec in records]

def _similar_houses(row, limit=3, valuation_year=None, valuation_month=None, model_name=None):
    if not PRICE_MODEL_AVAILABLE:
        return []
    master = load_master().copy()
    for col in ["house_size", "lot_size", "bedrooms", "bathrooms", "sale_amount", "geo_latitude", "geo_longitude"]:
        if col in master.columns:
            master[col] = pd.to_numeric(master[col], errors="coerce")
    selected_pid = str(row.get("parcelid"))
    comps = master[master.get("sale_amount").notna()].copy()
    comps = comps[comps["sale_amount"] > 50000]
    comps = comps[comps["parcelid"].astype(str) != selected_pid]
    subject_waterfront = (pd.to_numeric(row.get("water_frontage"), errors="coerce") or 0) > 0 or pd.notna(row.get("wtrfntnm"))
    if subject_waterfront:
        comp_waterfront = (pd.to_numeric(comps.get("water_frontage"), errors="coerce").fillna(0) > 0) | comps.get("wtrfntnm", pd.Series(index=comps.index, dtype=object)).notna()
        waterfront_comps = comps[comp_waterfront].copy()
        if len(waterfront_comps) >= limit:
            comps = waterfront_comps
    if comps.empty:
        return []

    house_size = pd.to_numeric(row.get("house_size"), errors="coerce")
    lot_size = pd.to_numeric(row.get("lot_size"), errors="coerce")
    beds = pd.to_numeric(row.get("bedrooms"), errors="coerce")
    baths = pd.to_numeric(row.get("bathrooms"), errors="coerce")
    lat = pd.to_numeric(row.get("geo_latitude"), errors="coerce")
    lon = pd.to_numeric(row.get("geo_longitude"), errors="coerce")

    comps["score"] = 0.0
    if pd.notna(house_size) and house_size > 0:
        comps["score"] += (abs(comps["house_size"] - house_size) / house_size).fillna(1) * 4
    if pd.notna(lot_size) and lot_size > 0:
        comps["score"] += (abs(comps["lot_size"] - lot_size) / lot_size).fillna(1) * 1.5
    if pd.notna(beds):
        comps["score"] += abs(comps["bedrooms"] - beds).fillna(3) * 0.7
    if pd.notna(baths):
        comps["score"] += abs(comps["bathrooms"] - baths).fillna(3) * 0.7
    if pd.notna(lat) and pd.notna(lon):
        comps["distance_mi"] = comps.apply(lambda r: haversine(lat, lon, r["geo_latitude"], r["geo_longitude"]) if pd.notna(r.get("geo_latitude")) and pd.notna(r.get("geo_longitude")) else np.nan, axis=1)
        comps["score"] += comps["distance_mi"].fillna(5) * 1.2
    else:
        comps["distance_mi"] = np.nan

    comps = comps.sort_values("score").head(limit)
    result = []
    for _, c in comps.iterrows():
        est_price = None
        est_display = None
        if valuation_year and valuation_month and c.get("address"):
            try:
                comp_est, _ = estimate_by_address(str(c.get("address")), int(valuation_year), int(valuation_month), model_name)
                est_price = comp_est.estimated_price
                est_display = _money(est_price)
            except Exception:
                pass
        result.append({
            "parcelid": _safe_value(c.get("parcelid")),
            "address": _safe_value(c.get("address")),
            "estimated_price": _safe_value(est_price),
            "estimated_price_display": est_display,
            "last_sale_amount": _safe_value(c.get("sale_amount")),
            "last_sale_amount_display": _money(c.get("sale_amount")),
            "sold_date": _safe_value(c.get("sold_date")),
            "house_size": _safe_value(c.get("house_size")),
            "lot_size": _safe_value(c.get("lot_size")),
            "bedrooms": _safe_value(c.get("bedrooms")),
            "bathrooms": _safe_value(c.get("bathrooms")),
            "distance_mi": round(float(c.get("distance_mi")), 2) if pd.notna(c.get("distance_mi")) else None,
            "lat": _safe_value(c.get("geo_latitude")),
            "lon": _safe_value(c.get("geo_longitude")),
        })
    return result

def _estimate_payload(address, year, month, model_name=None):
    if not PRICE_MODEL_AVAILABLE:
        raise RuntimeError("Price model is not available. Run the ML build sequence first.")
    estimate, selected_row = estimate_by_address(address, int(year), int(month), model_name)
    row = selected_row.iloc[0].to_dict()
    facts = {
        "parcelid": estimate.parcelid,
        "address": estimate.address,
        "house_size": _safe_value(row.get("house_size")),
        "lot_size": _safe_value(row.get("lot_size")),
        "bedrooms": _safe_value(row.get("bedrooms")),
        "bathrooms": _safe_value(row.get("bathrooms")),
        "yr_built": _safe_value(row.get("yr_built")),
        "condition": _safe_value(row.get("condition")),
        "view": _safe_value(row.get("view")),
        "water_frontage": _safe_value(row.get("water_frontage")),
        "lat": _safe_value(row.get("geo_latitude")),
        "lon": _safe_value(row.get("geo_longitude")),
    }
    return {
        "estimate": {
            "parcelid": estimate.parcelid,
            "address": estimate.address,
            "valuation_year": estimate.valuation_year,
            "valuation_month": estimate.valuation_month,
            "estimated_price": estimate.estimated_price,
            "low_estimate": estimate.low_estimate,
            "high_estimate": estimate.high_estimate,
            "estimated_price_display": _money(estimate.estimated_price),
            "low_estimate_display": _money(estimate.low_estimate),
            "high_estimate_display": _money(estimate.high_estimate),
            "model_name": estimate.model_name,
        },
        "facts": facts,
        "similar_houses": _similar_houses(row, limit=3, valuation_year=year, valuation_month=month, model_name=model_name),
        "source_record": {k: _safe_value(v) for k, v in row.items()},
    }

@app.route("/api/price-models")
def api_price_models():
    if not PRICE_MODEL_AVAILABLE:
        return jsonify({"models": [], "error": "model unavailable"}), 503
    return jsonify({"models": get_available_models()})

@app.route("/api/price-map")
def api_price_map():
    if PRICE_MODEL_AVAILABLE:
        master = load_master()
        lat_col, lon_col, addr_col = "geo_latitude", "geo_longitude", "address"
        rows = master.dropna(subset=[lat_col, lon_col])[["parcelid", addr_col, lat_col, lon_col]].copy()
        rows = rows.rename(columns={addr_col: "address", lat_col: "lat", lon_col: "lon"})
        rows["address"] = rows["address"].fillna("")
        return jsonify(_clean_records(rows.to_dict(orient="records")))
    rows = sfr_df.dropna(subset=["Lat", "Lon"])[["ParcelId", "Address", "Lat", "Lon"]].copy()
    rows = rows.rename(columns={"ParcelId": "parcelid", "Address": "address", "Lat": "lat", "Lon": "lon"})
    rows["address"] = rows["address"].fillna("")
    return jsonify(_clean_records(rows.to_dict(orient="records")))

@app.route("/api/price-nearest")
def api_price_nearest():
    if not PRICE_MODEL_AVAILABLE:
        return jsonify({"error": "model unavailable"}), 503
    lat = request.args.get("lat", type=float)
    lon = request.args.get("lon", type=float)
    if lat is None or lon is None:
        return jsonify({"error": "lat and lon are required"}), 400
    master = load_master().copy()
    master = master.dropna(subset=["geo_latitude", "geo_longitude"])
    if master.empty:
        return jsonify({"error": "no geocoded properties"}), 404
    master["dist"] = master.apply(lambda r: haversine(lat, lon, r["geo_latitude"], r["geo_longitude"]), axis=1)
    nearest = master.sort_values("dist").iloc[0]
    return jsonify({
        "parcelid": _safe_value(nearest.get("parcelid")),
        "address": _safe_value(nearest.get("address")),
        "lat": _safe_value(nearest.get("geo_latitude")),
        "lon": _safe_value(nearest.get("geo_longitude")),
        "distance_mi": round(float(nearest.get("dist")), 3),
    })

@app.route("/api/price-estimate", methods=["POST"])
def api_price_estimate():
    data = request.get_json(force=True) or {}
    address = data.get("address", "")
    year = data.get("year")
    month = data.get("month")
    model_name = data.get("model")
    if not address or not year or not month:
        return jsonify({"error": "address, year, and month are required"}), 400
    try:
        return jsonify(_estimate_payload(address, year, month, model_name))
    except Exception as e:
        return jsonify({"error": str(e)}), 400

# ==========================
# GEOCODE + NEAREST (UNCHANGED)
# ==========================
geolocator = Nominatim(user_agent="mi_app")

@app.route("/geocode")
def geocode():
    address = request.args.get("address")

    if not address:
        return jsonify({"error": "no address"}), 400

    location = geolocator.geocode(address)
    if not location:
        return jsonify({"error": "not found"}), 404

    return jsonify({"lat": location.latitude, "lon": location.longitude})

def haversine(lat1, lon1, lat2, lon2):
    R = 3958.8
    lat1, lon1, lat2, lon2 = map(radians, [lat1, lon1, lat2, lon2])
    return 2 * R * asin(sqrt(sin((lat2-lat1)/2)**2 + cos(lat1)*cos(lat2)*sin((lon2-lon1)/2)**2))

@app.route("/nearest-property")
def nearest_property():

    lat = request.args.get("lat", type=float)
    lon = request.args.get("lon", type=float)
    max_miles = request.args.get("max_miles", default=10, type=float)

    df = sfr_df.dropna(subset=["Lat","Lon"]).copy()
    df["dist"] = df.apply(lambda r: haversine(lat, lon, r["Lat"], r["Lon"]), axis=1)

    nearest = df.sort_values("dist").iloc[0]

    if nearest["dist"] > max_miles:
        return jsonify({"error": "too_far"}), 404

    result = nearest.to_dict()
    result.pop("dist", None)

    return jsonify(result)

# ==========================
# RUN
# ==========================
if __name__ == "__main__":
    import os
    app.config['TEMPLATES_AUTO_RELOAD'] = True
    
    # Use PORT from environment (App Engine) or default to 5001 for local dev
    port = int(os.environ.get('PORT', 5001))
    
    print("\n" + "="*70)
    print(f"Starting Flask app on http://127.0.0.1:{port}")
    print("="*70 + "\n")
    app.run(debug=False, host="0.0.0.0", port=port)