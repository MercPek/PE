# Mercer Island Real Estate Intelligence System

## Overview
A Flask-based web application for analyzing single-family residential properties and building permits on Mercer Island, Washington. Provides geocoded property search, multi-field filtering, map visualization, and flip detection.

## Core Features

### 1. Property Data Management
- **SFR Database**: Single-family residential properties with full title/parcel information
- **Permits Database**: Building permits linked to properties via ParcelId
- **Auto-linking**: Permits automatically attached to properties based on normalized ParcelIds
- **Metrics**: Calculates permit counts and total fees per property

### 2. Flip Detection
Identifies potential house flips using logic:
- Sale date (DocRcrdgDt) compared against permit dates
- Flags properties where permits issued **after** sale total >$5,000
- Useful for finding renovation/flip activity

### 3. Address Search & Geocoding
- **Nominatim geocoding**: Convert address → lat/lon
- **Nearest property**: Find closest property to any coordinates
- **Haversine distance**: Accurate distance calculations (max 10 miles)

### 4. Advanced Filtering
- Multi-column filter builder
- Handles numeric ranges (min/max) and text search
- Column name fuzzy matching (case-insensitive, partial matches)
- Dataset switching: Houses, Permits, or Combined view

### 5. Map Visualization
- **Leaflet maps** with OpenStreetMap tiles
- **Marker clustering** for performance at high zoom
- **Heat maps** for density visualization
- **Dynamic viewport filtering**: Re-renders on map movement after filtering

## Architecture

### Backend (Python/Flask)
```
app.py               Main application logic
├── Data loading     Excel → Pandas DataFrames
├── Normalization    ParcelId standardization
├── Permit linking   Group permits by property
├── Flip detection   Date/fee analysis
├── Column resolver  Fuzzy column matching
└── API routes       JSON endpoints

geocode.py          Standalone geocoding retry script
```

### Frontend (HTML/JS)
```
templates/index.html         Dashboard layout
static/myApplication.js      Map + filter UI logic
static/styles.css            Custom styling
static/MIAppICON.png         Branding
```

### Data Files
```
data/
├── Mercer_Island_SFR_with_coords.xlsx    Property data with lat/lon
│   ├── Sheet: data                       Main records
│   └── Sheet: label                      Column labels (friendly names)
├── Mercer_Island_Permits.xlsx            Building permits
│   └── Sheet: data                       Permit records
└── Mercer_Island_SFRTitle.xlsx           (archive/reference)
```

### Dependencies
- **Flask**: Web framework
- **Pandas**: Data manipulation
- **openpyxl**: Excel file handling
- **geopy/Nominatim**: Geocoding
- **gunicorn**: Production server
- **Leaflet.js**: Interactive maps
- **noUiSlider**: Range sliders for filters

## Deployment

### Required Deployment Target

- Deploy this project **only** to Google Cloud project `mercerpe`.
- Use the explicit command: `gcloud app deploy app.yaml --project mercerpe`.
- Do **not** rely on `gcloud config get-value project`; the active/default project may be wrong.
- Production URL: `https://mercerpe.uw.r.appspot.com`

### Google Cloud App Engine
```yaml
runtime: python311
entrypoint: gunicorn -b :$PORT app:app
```

Files:
- `app.yaml`: GAE configuration
- `.gcloudignore`: Excludes venv, caches, etc.
- `requirements.txt`: Python dependencies

## API Endpoints

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/` | GET | Render main dashboard |
| `/headers` | GET | Get dataset column names |
| `/labels` | GET | Get friendly column labels |
| `/range` | GET | Get min/max for numeric column |
| `/unique-values` | GET | Get distinct values for dropdown |
| `/multi-filter` | POST | Apply filters, return records |
| `/geocode` | GET | Address → lat/lon |
| `/nearest-property` | GET | Find closest property to coordinates |

## Data Flow

1. **Startup**: Load Excel files → normalize ParcelIds → attach permits → calculate metrics
2. **User filters**: POST filter criteria → backend applies → returns filtered records
3. **Map updates**: Render markers for visible properties in current viewport
4. **Search**: Address → geocode → find nearest property → display details

## Key Design Decisions

### Permit Attachment
Permits grouped by ParcelId and stored as nested JSON arrays within each property record. Enables:
- Single query returns property + all permits
- Frontend can display permit history inline
- Easy metric calculations (count, fees)

### Column Flexibility
Two-layer column system:
- **Technical names**: As stored in Excel (e.g., `DocRcrdgDt`)
- **Friendly labels**: From "label" sheet (e.g., "Sale Date")
- Backend resolver matches either, case-insensitive

### Filter Strategy
- Numeric: Range matching (v1 ≤ value ≤ v2)
- Text: Contains matching, case-insensitive
- Permit filters: Return properties that match, not raw permit rows

### Performance
- **Clustering**: Prevents 1000s of individual markers
- **Viewport filtering**: Only render visible area
- **NaN handling**: Replace with None for clean JSON

## File Organization

```
mercerIS/
├── app.py                   Core Flask app
├── geocode.py              Retry script for failed geocodes
├── requirements.txt        Python deps
├── app.yaml                GAE config
├── .gcloudignore          Deployment exclusions
├── data/                   Excel data files
│   ├── Mercer_Island_SFR_with_coords.xlsx
│   ├── Mercer_Island_Permits.xlsx
│   └── Mercer_Island_SFRTitle.xlsx
├── static/                 Frontend assets
│   ├── myApplication.js   Main UI logic
│   ├── styles.css         Custom CSS
│   └── MIAppICON.png      Logo
├── templates/
│   └── index.html         Dashboard HTML
├── oldfiles/              Deprecated versions
├── venv/                  Python virtual environment
└── __pycache__/           Bytecode cache
```

## Development Workflow

1. **Local testing**: `python app.py` (Flask dev server)
2. **Deploy to GAE**: `gcloud app deploy app.yaml --project mercerpe`
3. **Geocoding**: Run `geocode.py` to fill missing lat/lon
4. **Backup iterations**: See `oldfiles/` for previous versions

## Future Enhancement Ideas
- Export filtered results to CSV
- Save/load filter presets
- Historical price trends
- Property detail modal with permit timeline
- Multi-address bulk lookup
- Property comparison tool

## Notes
- Nominatim has rate limits (1 req/sec) — `geocode.py` implements delays
- Flip detection threshold ($5,000) is configurable
- Max search radius hardcoded to 10 miles
- Designed for Mercer Island data only (centered at 47.5707, -122.2221)

---
**Stack**: Python 3.11 | Flask | Pandas | Leaflet | Google Cloud
**Status**: Production-ready, deployed on App Engine
