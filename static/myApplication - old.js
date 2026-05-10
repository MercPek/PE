// ==========================
// GLOBAL STATE (NEW)
// ==========================
let hasUserFiltered = false;

document.addEventListener("DOMContentLoaded", async () => {

    map = L.map('map').setView([47.5707, -122.2221], 13);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(map);

    markersLayer = L.layerGroup().addTo(map);

    document.getElementById("datasetSelect").addEventListener("change", handleDatasetChange);
    document.getElementById("addFilterBtn").addEventListener("click", addFilterRow);
    document.getElementById("applyFilterBtn").addEventListener("click", applyFilters);

    // ✅ SAFE auto refresh (only after filter)
    map.on("moveend", () => {
        if (!hasUserFiltered) return;

        if (window.currentRecords && window.currentRecords.length > 0) {
            drawMarkers(window.currentRecords);
        }
    });

    await handleDatasetChange();
});

// ==========================
// DATASET CHANGE
// ==========================
async function handleDatasetChange() {

    currentDataset = document.getElementById("datasetSelect").value;

    const res = await fetch(`/headers?dataset=${currentDataset}`);
    currentHeaders = await res.json();

    let labels = [];
    try {
        const res2 = await fetch(`/labels?dataset=${currentDataset}`);
        labels = await res2.json();
    } catch {}

    labelToColumn = {};
    columnToLabel = {};

    currentHeaders.forEach(col => {
        labelToColumn[col] = col;
        columnToLabel[col] = col;
    });

    labels.forEach(row => {
        if (row.label && row.label.trim() !== "") {
            labelToColumn[row.label] = row.column;
            columnToLabel[row.column] = row.label;
        }
    });

    displayColumns = labels.length
        ? labels.map(r => r.label)
        : currentHeaders;

    const resultBox = document.getElementById("resultSelect");
    if (resultBox) resultBox.innerHTML = "";

    document.getElementById("filtersContainer").innerHTML = "";

    addFilterRow();

    // ✅ RESET STATE
    hasUserFiltered = false;

    clearMap();
    showHint();
}

// ==========================
// FILTER UI
// ==========================
function addFilterRow() {

    const container = document.getElementById("filtersContainer");

    const row = document.createElement("div");

    const select = document.createElement("select");

    const cols = displayColumns.length ? displayColumns : currentHeaders;

    cols.forEach(label => {
        const opt = document.createElement("option");
        opt.value = label;
        opt.textContent = label;
        select.appendChild(opt);
    });

    const sliderDiv = document.createElement("div");
    const valueLabel = document.createElement("div");

    const input1 = document.createElement("input");
    const input2 = document.createElement("input");

    input1.type = "hidden";
    input2.type = "hidden";

    select.addEventListener("change", async () => {

        const label = select.value;
        const col = labelToColumn[label] || label;

        if (label === "Contractor") {

            const contractorSelect = document.createElement("select");
            const res = await fetch(`/unique-values?dataset=${currentDataset}&column=Contractor`);
            const contractors = await res.json();

            contractorSelect.innerHTML = "<option value=''>Select Contractor</option>";

            contractors.forEach(contractor => {
                const option = document.createElement("option");
                option.value = contractor;
                option.textContent = contractor;
                contractorSelect.appendChild(option);
            });

            sliderDiv.innerHTML = "";
            sliderDiv.appendChild(contractorSelect);

            contractorSelect.addEventListener("change", (e) => {
                input1.value = e.target.value;
                input2.value = "";
            });

        } else {

            const res = await fetch(`/range?dataset=${currentDataset}&column=${col}`);
            const data = await res.json();

            sliderDiv.innerHTML = "";
            valueLabel.textContent = "";

            if (data.min !== null && data.max !== null) {

                const slider = document.createElement("div");
                sliderDiv.appendChild(slider);

                noUiSlider.create(slider, {
                    start: [data.min, data.max],
                    connect: true,
                    step: 1,
                    range: {
                        min: data.min,
                        max: data.max
                    }
                });

                input1.value = Math.round(data.min);
                input2.value = Math.round(data.max);

                slider.noUiSlider.on("update", (values) => {
                    input1.value = Math.round(values[0]);
                    input2.value = Math.round(values[1]);
                    valueLabel.textContent = `${input1.value} - ${input2.value}`;
                });

            } else {
                input1.type = "text";
                sliderDiv.appendChild(input1);
            }
        }
    });

    row.appendChild(select);
    row.appendChild(sliderDiv);
    row.appendChild(valueLabel);
    row.appendChild(input1);
    row.appendChild(input2);

    container.appendChild(row);

    select.dispatchEvent(new Event("change"));
}

// ==========================
// APPLY FILTER
// ==========================
async function applyFilters() {

    const rows = document.getElementById("filtersContainer").children;
    const filters = [];

    for (let row of rows) {

        const label = row.querySelector("select").value;
        const col = labelToColumn[label];

        const inputs = row.querySelectorAll("input");
        const v1 = inputs[0].value;
        const v2 = inputs[1].value;

        if (v1 !== "" && v1 !== null) {
            filters.push({
                column: col,
                value1: v1,
                value2: v2
            });
        }
    }

    const res = await fetch("/multi-filter", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
            dataset: currentDataset,
            filters: filters
        })
    });

    const data = await res.json();

    window.currentRecords = data;

    // ✅ ALLOW rendering now
    hasUserFiltered = true;

    populateResults(data);
    drawMarkers(data);
}

// ==========================
// RESULTS
// ==========================
function populateResults(data) {

    let select = document.getElementById("resultSelect");

    if (!select) {
        select = document.createElement("select");
        select.id = "resultSelect";
        select.size = 10;
        select.style.width = "100%";
        document.getElementById("controls").appendChild(select);
    }

    select.innerHTML = "";

    data.slice(0, 500).forEach((row, i) => {

        let text = buildAddress(row);
        if (!text) text = `Record ${i}`;

        const opt = document.createElement("option");
        opt.textContent = text;
        opt.value = i;

        select.appendChild(opt);
    });

    select.onchange = () => {
        focusMarker(data[select.value]);
    };
}

// ==========================
// MAP
// ==========================
function drawMarkers(data) {

    // ✅ BLOCK render until user action
    if (!hasUserFiltered) return;

    clearMap();

    // ✅ VIEWPORT FILTER
    const bounds = map.getBounds();
    data = data.filter(row =>
        row.Lat && row.Lon && bounds.contains([row.Lat, row.Lon])
    );

    // ✅ LIMIT
    if (data.length > 800) {
        data = data.slice(0, 800);
    }

    data.forEach(row => {

        if (!row.Lat || !row.Lon) return;

        let radius = 6;
        let color = "orange";

        let price = Number(row.SaleAmt);

        if (!isNaN(price) && price > 0) {
            radius = Math.max(6, Math.min(20, Math.sqrt(price) / 50));
        }

        if (row.is_flip === true) {
            color = "red";
        }

    const house = L.circleMarker([lat, lon], {
        radius: houseRadius,

    // ✅ SOLID STYLE (no ring)
        stroke: false,

        fillColor: isFlip ? "#d9534f" : "#2c7be5",
        fillOpacity: 0.7
    });

        let popup = "";

        const address = row.SiteAddr || "";

        if (address) popup += `<b>${address}</b><br>`;

        if (row.SaleAmt) {
            popup += `Price: $${Number(row.SaleAmt).toLocaleString()}<br>`;
        }

        if (row.DocRcrdgDt) {
            popup += `Last Sold: ${row.DocRcrdgDt}<br>`;
        }

        if (row.Lat && row.Lon) {
            popup += `<a href="https://www.google.com/maps?q=${row.Lat},${row.Lon}" target="_blank">Google Maps</a><br>`;
        }

        if (address) {
            const z = encodeURIComponent(address);
            popup += `<a href="https://www.zillow.com/homes/${z}_rb/" target="_blank">Zillow</a>`;
        }

        houseMarker.bindPopup(popup);
        houseMarker.addTo(markersLayer);
        row._marker = houseMarker;

        // ===== permit overlay (unchanged) =====
        if (row.permits && Array.isArray(row.permits)) {

            row.permits.forEach(p => {

                let fee = Number(p.Fees) || 0;
                let smallRadius = Math.max(3, Math.min(8, Math.sqrt(fee) / 20));

                let offsetLat = row.Lat + (Math.random() - 0.5) * 0.0002;
                let offsetLon = row.Lon + (Math.random() - 0.5) * 0.0002;

                const permitMarker = L.circleMarker([offsetLat, offsetLon], {
                    radius: smallRadius,
                    color: "blue",
                    fillOpacity: 0.7,
                    weight: 1
                });

                let pPopup = `<b>Permit</b><br>`;

                if (p.Description) pPopup += `${p.Description}<br>`;
                if (p.Contractor) pPopup += `Contractor: ${p.Contractor}<br>`;
                if (p.Fees) pPopup += `Fees: $${Number(p.Fees).toLocaleString()}<br>`;
                if (p.Date) pPopup += `Date: ${p.Date}<br>`;

                permitMarker.bindPopup(pPopup);
                permitMarker.addTo(markersLayer);
            });
        }
    });
}

// ==========================
// HELPERS
// ==========================
function clearMap() {
    markersLayer.clearLayers();
}

function showHint() {
    let select = document.getElementById("resultSelect");
    if (select) {
        select.innerHTML = "<option>Apply filters to see results</option>";
    }
}

function buildAddress(row) {
    return [
        row.SiteAddr,
        row.SiteCity,
        row.SiteState,
        row.SiteZip || row.SiteZIP
    ].filter(Boolean).join(", ");
}

function focusMarker(row) {
    if (!row._marker) return;
    map.setView(row._marker.getLatLng(), 15);
    row._marker.openPopup();
}