# MI Insider 🏘️

**Mercer Island Real Estate Intelligence Platform**

A sophisticated property analysis web application for Mercer Island, Washington, featuring AI-powered insights, ADU/DADU feasibility analysis, and cost estimation tools.

🌐 **Live Demo:** [https://mercerpe.uw.r.appspot.com](https://mercerpe.uw.r.appspot.com)

> **Deployment rule:** Always deploy this project explicitly to Google Cloud project `mercerpe` only. Use `gcloud app deploy app.yaml --project mercerpe`; do not rely on the active/default gcloud project.

---

## Features

### 🗺️ Interactive Property Map
- **6,884 Mercer Island properties** with real-time visualization
- Circle markers sized by sale amount
- White center dots indicate building permits
- Heat map overlay for price visualization
- Property clustering for better performance

### 🔍 Advanced Filtering
- Filter by price, lot size, zoning, water frontage, slope, and more
- Multi-criteria filtering with dynamic updates
- Address search with 1km proximity matching
- Independent search (searches all properties regardless of filters)

### 🤖 Agent Insights
AI-powered property classification:
- **Premium Waterfront** - High-value lakefront properties
- **Teardown Candidate** - Properties ideal for redevelopment
- **Recent Flip** - Renovated and resold within 2 years
- **Development Opportunity** - Large lots suitable for subdivision
- **Luxury Estate** - High-end properties (>$5M)

### 🏡 ADU/DADU Potential Analysis
Intelligent feasibility assessment for accessory dwelling units:
- **Zoning compliance** check (R-8.4, R-9.6, R-15, R-20)
- **Lot size requirements** (min 6,000 sqft for ADU, 7,200 sqft for DADU)
- **Steep slope analysis** with hazard area overlap calculation
- **Maximum unit calculation** based on zoning
- Real-time eligibility scoring

### 💰 Cost Estimator
Professional-grade construction cost analysis:
- **DADU estimates:** $450K - $585K (typical)
- **ADU estimates:** $225K - $293K (typical)
- Slope-adjusted pricing (0-50%+ terrain)
- Lot size multipliers
- Detailed cost breakdown:
  - Design + Permits
  - Foundation/Site Work
  - Structure Build
  - Utilities
  - Interior Finish
- **ROI calculator** with rental income projections
- Timeline estimates (10-14 months)

---

## Tech Stack

### Backend
- **Python 3.11** (Flask framework)
- **Pandas** for data processing
- **NumPy** for numerical calculations
- **JSON-based data store** (6,884 properties)

### Frontend
- **Leaflet.js** for interactive mapping
- **Vanilla JavaScript** (ES6 modules)
- **Custom ADU/DADU analysis engine**
- Responsive CSS (no frameworks)

### Deployment
- **Google Cloud App Engine** (Standard Environment)
- **Python 3.11 runtime**
- Auto-scaling up to 20 instances

---

## Data Sources

### King County Official Data
- **Assessor's Residential Building Data** (property characteristics)
- **Real Property Sales** (transaction history)
- **Parcel GIS Data** (spatial boundaries, lot sizes)
- **Building Permits** (construction activity)
- **Steep Slope Hazard Areas** (environmental constraints)

### Processed Metrics
- Slope percentage calculated from terrain analysis
- Water frontage measurements
- Zoning classifications
- Permit counts and valuations

---

## Installation

### Prerequisites
- Python 3.11+
- pip
- Git

### Local Development

1. **Clone the repository**
   ```bash
   git clone https://github.com/MercPek/MI_Insider.git
   cd MI_Insider
   ```

2. **Create virtual environment**
   ```bash
   python -m venv venv
   source venv/bin/activate  # On Windows: venv\Scripts\activate
   ```

3. **Install dependencies**
   ```bash
   pip install -r requirements.txt
   ```

4. **Prepare data files**
   
   The app requires these data files (not included in git due to size):
   - `data/mercer_island_unified_compact.json` (6,884 properties)
   - `data/labels.json` (column labels)
   
   Generate them using:
   ```bash
   python build_unified_json.py
   python extract_labels_to_json.py
   ```

5. **Run the development server**
   ```bash
   python app.py
   ```
   
   Visit: http://127.0.0.1:5001

---

## Deployment to Google Cloud

1. **Install gcloud CLI**
   ```bash
   gcloud init
   ```

2. **Deploy**
   ```bash
   gcloud app deploy app.yaml --project mercerpe
   ```
   Do not deploy this app to `mercer-island-re-491602` or any default/active gcloud project.

3. **View logs**
   ```bash
   gcloud app logs tail -s default
   ```

---

## Project Structure

```
MI_Insider/
├── app.py                          # Flask backend
├── requirements.txt                # Python dependencies
├── app.yaml                        # Google Cloud config
├── .gcloudignore                   # Deployment exclusions
│
├── templates/
│   └── index_unified.html          # Main UI template
│
├── static/
│   ├── app_unified.js              # Frontend logic
│   ├── aduEngine.js                # ADU/DADU analysis engine
│   ├── aduRules.js                 # Eligibility rules
│   ├── costEstimator.js            # Cost calculation module
│   ├── styles.css                  # Main stylesheet
│   ├── slopes.geojson              # Steep slope boundaries
│   └── MIAppICON.png               # App icon
│
├── data/                           # Not in git (too large)
│   ├── mercer_island_unified_compact.json
│   └── labels.json
│
├── build_unified_json.py           # Data processing script
├── extract_labels_to_json.py       # Label extraction
│
└── README.md                       # This file
```

---

## API Endpoints

### `GET /`
Main application interface

### `GET /labels`
Returns column labels and display names
```json
{
  "SalePrice": "Sale Price",
  "LotSize": "Lot Size",
  ...
}
```

### `GET /range`
Get min/max values for numeric columns
```json
{
  "SalePrice": {"min": 50000, "max": 67100000},
  ...
}
```

### `GET /unique-values`
Get unique values for categorical columns
```json
{
  "Zoning": ["R-8.4", "R-9.6", "R-15", ...],
  ...
}
```

### `POST /multi-filter`
Filter properties by multiple criteria
```json
{
  "filters": {
    "SalePrice": {"min": 1000000, "max": 2000000},
    "Zoning": ["R-9.6"]
  }
}
```

### `GET /geocode?address=<address>`
Geocode an address to coordinates

### `GET /nearest-property?lat=<lat>&lng=<lng>&threshold=<meters>`
Find nearest property to coordinates

---

## ADU/DADU Analysis Rules

### Eligibility Criteria

**ADU (Attached Accessory Dwelling Unit)**
- ✅ Minimum lot size: 6,000 sqft
- ✅ Allowed zones: R-8.4, R-9.6, R-15, R-20, R-30
- ✅ Max 1 ADU per parcel

**DADU (Detached Accessory Dwelling Unit)**
- ✅ Minimum lot size: 7,200 sqft
- ✅ Allowed zones: R-8.4, R-9.6, R-15, R-20, R-30
- ✅ Max 1 DADU per parcel

**Steep Slope Constraints**
- **< 30% overlap:** Allowed
- **30-50% overlap:** Possible (site-specific review)
- **> 50% overlap:** Not recommended

---

## Cost Estimation Model

### Base Costs (Mercer Island Market, 2025)
- **DADU:** $500,000 base (800 sqft typical)
- **ADU:** $250,000 base (600 sqft typical)

### Slope Multipliers
- **0-10%:** 1.0x (normal terrain)
- **10-30%:** 1.15x (+15% for moderate slope)
- **30-50%:** 1.3x (+30% for steep slope)
- **50%+:** 1.5x (+50% for very steep)

### Lot Size Adjustments
- **Large (12,000+ sqft):** 0.95x (economies of scale)
- **Standard (8,000-12,000 sqft):** 1.0x (normal)
- **Compact (<8,000 sqft):** 1.05x (tighter constraints)

### Cost Breakdown
- Design + Permits: 5-8%
- Foundation/Site: 10-30%
- Structure: 40-50%
- Utilities: 4-10%
- Interior: 10-30%

### ROI Assumptions
- **Monthly rent:** $3,000-$3,500 (Mercer Island market)
- **Annual income:** ~$39,000
- **Payback period:** 13-15 years typical

---

## Browser Support

- ✅ Chrome 90+
- ✅ Firefox 88+
- ✅ Safari 14+
- ✅ Edge 90+

---

## Contributing

This is a personal project, but suggestions and improvements are welcome!

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit your changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

---

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

---

## Acknowledgments

- **King County GIS** for comprehensive parcel and assessment data
- **Mercer Island City** for zoning and steep slope hazard data
- **Leaflet.js** for the mapping library
- **Google Cloud Platform** for hosting

---

## Contact

**Esai** - [Mercpek@outlook.com](mailto:Mercpek@outlook.com)

Project Link: [https://github.com/MercPek/MI_Insider](https://github.com/MercPek/MI_Insider)

Live Demo: [https://mercerpe.uw.r.appspot.com](https://mercerpe.uw.r.appspot.com)

---

**Explore smarter property insights** 🏘️
