// ==========================
// GLOBAL STATE
// ==========================
let hasUserFiltered = false;
window.currentRecords = [];

let map;
let markersLayer;
let clusterGroup;
let heatLayer = null;
let slopeLayer = null;
let currentDataset;
let currentHeaders = [];
let displayColumns = [];
let labelToColumn = {};
let columnToLabel = {};

// Selected property state
let selectedProperty = null;
let selectedSource = null; // 'search' | 'results' | 'map' | null
let selectedMarker = null;

document.addEventListener("DOMContentLoaded", async () => {

    map = L.map('map').setView([47.5707, -122.2221], 13);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(map);

    markersLayer = L.layerGroup().addTo(map);
    clusterGroup = L.markerClusterGroup({
        showCoverageOnHover: true,
        zoomToBoundsOnClick: true,
        spiderfyOnMaxZoom: true,
        removeOutsideVisibleBounds: true,
        iconCreateFunction: function(cluster) {
            const count = cluster.getChildCount();
            return L.divIcon({
                html: `<div class="cluster-icon"><span class="cluster-count">${count}</span></div>`,
                className: 'custom-cluster-icon',
                iconSize: L.point(40, 40)
            });
        },
        polygonOptions: {
            stroke: true,
            color: '#3388ff',
            weight: 2,
            opacity: 0.5,
            fill: true,
            fillColor: '#3388ff',
            fillOpacity: 0.2
        }
    });

    document.getElementById("datasetSelect").addEventListener("change", handleDatasetChange);
    document.getElementById("addFilterBtn").addEventListener("click", addFilterRow);
    document.getElementById("applyFilterBtn").addEventListener("click", applyFilters);

    document.getElementById("searchButton").addEventListener("click", handleSearch);
    document.getElementById("addressInput").addEventListener("keypress", (e) => {
        if (e.key === "Enter") handleSearch();
    });

    document.getElementById("toggleSlopes").addEventListener("change", () => {
        toggleSlopeLayer();
        returnToMainView();
    });
    document.getElementById("toggleCluster").addEventListener("change", () => {
        drawMarkers(window.currentRecords);
        returnToMainView();
    });
    document.getElementById("toggleHeat").addEventListener("change", () => {
        drawMarkers(window.currentRecords);
        returnToMainView();
    });
    document.getElementById("clearSelectionBtn").addEventListener("click", clearSelection);
    
    // Load slope layer on startup
    loadSlopeLayer();

    map.on("moveend", () => {
        if (!hasUserFiltered) return;
        drawMarkers(window.currentRecords);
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
        if (row.label) {
            labelToColumn[row.label] = row.column;
            columnToLabel[row.column] = row.label;
        }
    });

    displayColumns = labels.length ? labels.map(r => r.label) : currentHeaders;

    document.getElementById("filtersContainer").innerHTML = "";

    hasUserFiltered = false;
    window.currentRecords = [];

    clearMap();
    clearResults();
    showHint();

    addFilterRow();
}

// ==========================
// ADD FILTER ROW
// ==========================
function addFilterRow() {

    const container = document.getElementById("filtersContainer");

    const row = document.createElement("div");
    row.className = "filter-row";

    const topRow = document.createElement("div");
    topRow.className = "filter-top";

    const bottomRow = document.createElement("div");
    bottomRow.className = "filter-bottom";

    const select = document.createElement("select");

    const cols = displayColumns.length ? displayColumns : currentHeaders;

    cols.forEach(label => {
        const opt = document.createElement("option");
        opt.value = label;
        opt.textContent = label;
        select.appendChild(opt);
    });

    const sliderDiv = document.createElement("div");
    sliderDiv.className = "slider-container";

    const valueLabel = document.createElement("div");
    valueLabel.className = "filter-value";

    const input1 = document.createElement("input");
    const input2 = document.createElement("input");

    input1.type = "text";
    input2.type = "text";
    input1.style.display = "none";
    input2.style.display = "none";

    const deleteBtn = document.createElement("button");
    deleteBtn.textContent = "−";
    deleteBtn.className = "filter-btn";

    deleteBtn.onclick = () => {
        if (container.children.length > 1) row.remove();
    };

    select.addEventListener("change", async () => {

        const label = select.value;
        const col = labelToColumn[label] || label;

        sliderDiv.innerHTML = "";
        valueLabel.textContent = "";
        input1.value = "";
        input2.value = "";

        const res = await fetch(`/range?dataset=${currentDataset}&column=${col}`);
        const data = await res.json();

        if (data.min === null || data.max === null) {

            const selectBox = document.createElement("select");

            const res2 = await fetch(`/unique-values?dataset=${currentDataset}&column=${col}`);
            let list = await res2.json();

            list = list
                .filter(v => v !== null && v !== "")
                .map(v => v.toString().trim())
                .filter(v => v !== "")
                .filter((v, i, arr) => arr.indexOf(v) === i)
                .sort();

            selectBox.innerHTML = "<option value=''>Select value</option>";

            list.forEach(v => {
                const option = document.createElement("option");
                option.value = v;
                option.textContent = v;
                selectBox.appendChild(option);
            });

            sliderDiv.appendChild(selectBox);

            valueLabel.textContent = "Exact match";

            selectBox.addEventListener("change", (e) => {
                input1.value = e.target.value;
                input2.value = "";
                valueLabel.textContent = e.target.value;
            });

        } else {

            const slider = document.createElement("div");
            sliderDiv.appendChild(slider);

            noUiSlider.create(slider, {
                start: [data.min, data.max],
                connect: true,
                step: 1,
                range: { min: data.min, max: data.max }
            });

            input1.value = Math.round(data.min);
            input2.value = Math.round(data.max);

            slider.noUiSlider.on("update", (values) => {
                input1.value = Math.round(values[0]);
                input2.value = Math.round(values[1]);
                valueLabel.textContent = `${input1.value} - ${input2.value}`;
            });
        }
    });

    topRow.appendChild(select);
    topRow.appendChild(deleteBtn);

    bottomRow.appendChild(sliderDiv);
    bottomRow.appendChild(valueLabel);

    row.appendChild(topRow);
    row.appendChild(bottomRow);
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
            filters.push({ col, v1, v2 });
        }
    }

    const res = await fetch("/multi-filter", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({ dataset: currentDataset, filters })
    });

    const data = await res.json();

    window.currentRecords = data;
    hasUserFiltered = true;

    populateResults(data);
    drawMarkers(data);
    updateBrowseStatus();
    
    // Check if selected property still matches filters
    if (selectedProperty && !data.find(r => getPropertyId(r) === getPropertyId(selectedProperty))) {
        updateSelectedPropertyDisplay(true); // Property outside filters
    }
}

// ==========================
// SEARCH
// ==========================
async function handleSearch() {

    const input = document.getElementById("addressInput").value;
    const status = document.getElementById("searchStatus");

    if (!input) {
        status.innerText = "Enter address";
        return;
    }

    status.innerText = "Searching...";

    try {

        const geoRes = await fetch(`/geocode?address=${encodeURIComponent(input)}`);
        const geo = await geoRes.json();

        if (!geo.lat) {
            status.innerText = "Address not found";
            return;
        }

        const res = await fetch(`/nearest-property?lat=${geo.lat}&lon=${geo.lon}&max_miles=10`);
        const property = await res.json();

        // Set as selected property
        setSelectedProperty(property, 'search');
        
        // Clear search input
        document.getElementById("addressInput").value = "";
        document.getElementById("addressInput").placeholder = "Search another address...";
        
        // Center and zoom map
        const lat = property.Lat || property.lat;
        const lon = property.Lon || property.lon;
        map.setView([lat, lon], 17);
        
        status.innerText = "";
        
        // Redraw markers to show blue selected marker
        drawMarkers(window.currentRecords);

    } catch {
        status.innerText = "Search failed";
    }
}

// ==========================
// MAP DRAW
// ==========================
function drawMarkers(data) {

    clearMap();

    if (!data || data.length === 0) return;

    const bounds = map.getBounds();

    data = data.filter(r => {
        const lat = r.Lat || r.lat;
        const lon = r.Lon || r.lon;
        return lat && lon && bounds.contains([lat, lon]);
    });

    const useCluster = document.getElementById("toggleCluster").checked;
    const useHeat = document.getElementById("toggleHeat").checked;

    // Heat map mode
    if (useHeat) {
        const heatData = data.map(r => {
            const lat = r.Lat || r.lat;
            const lon = r.Lon || r.lon;
            const price = Number(r.SaleAmt) || 0;
            return [lat, lon, price / 500000]; // intensity based on price
        });
        
        if (heatLayer) {
            map.removeLayer(heatLayer);
        }
        heatLayer = L.heatLayer(heatData, {radius: 25, blur: 15, maxZoom: 17}).addTo(map);
        return;
    } else {
        if (heatLayer) {
            map.removeLayer(heatLayer);
            heatLayer = null;
        }
    }

    // Create markers
    const targetLayer = useCluster ? clusterGroup : markersLayer;

    data.slice(0, 800).forEach(row => {

        const lat = row.Lat || row.lat;
        const lon = row.Lon || row.lon;

        const price = Number(row.SaleAmt) || 0;
        const permitCount = Number(row.permit_count || 0);
        const isFlip = row.is_flip === true;

        const houseRadius = Math.max(6, Math.min(30, Math.sqrt(price) / 150));

        // Check if this is the selected property
        const isSelected = selectedProperty && getPropertyId(row) === getPropertyId(selectedProperty);
        
        const house = L.circleMarker([lat, lon], {
            radius: isFlip ? houseRadius + 2 : houseRadius,
            stroke: isSelected,
            color: isSelected ? "#0066ff" : "#000",
            weight: isSelected ? 3 : 0,
            fillColor: isSelected ? "#0066ff" : (isFlip ? "#28a745" : "#f39c12"),
            fillOpacity: isSelected ? 0.9 : (isFlip ? 1.0 : 0.7)
        });
        
        // Add white center dot
        if (!useCluster) {
            const centerDot = L.circleMarker([lat, lon], {
                radius: 3,
                stroke: false,
                fillColor: "#ffffff",
                fillOpacity: 1
            });
            markersLayer.addLayer(centerDot);
        }

        if (permitCount > 0 && !useCluster) {

            const angleStep = (2 * Math.PI) / permitCount;
            const dotDistance = houseRadius + 6;

            for (let i = 0; i < permitCount; i++) {

                const angle = i * angleStep;

                const offsetLat = lat + (Math.sin(angle) * dotDistance * 0.00001);
                const offsetLon = lon + (Math.cos(angle) * dotDistance * 0.00001);

                L.circleMarker([offsetLat, offsetLon], {
                    radius: 4,
                    stroke: true,
                    color: "#bbbbbb",
                    weight: 0.7,
                    fillColor: "#ffffff",
                    fillOpacity: 1
                }).addTo(markersLayer);
            }
        }

        house.bindPopup(() => {

            const street = row.SiteAddr || "";
            const city = row.SiteCity || "";

            const address = [street, city].filter(Boolean).join(", ");

            let soldDate = row.DocRcrdgDt || row.SaleDate || "";
            if (soldDate) {
                const d = new Date(soldDate);
                if (!isNaN(d)) soldDate = d.toLocaleDateString();
            }

            const priceText = `$${price.toLocaleString()}`;

            const permitFees = Number(row.permit_fees || 0);

            const permitText = permitCount > 0
                ? `${permitCount} permits ($${permitFees.toLocaleString()})<br>`
                : "";

            const gmapLink = `https://www.google.com/maps?q=${lat},${lon}`;
            const zillowLink = `https://www.zillow.com/homes/${encodeURIComponent(address)}_rb/`;

            return `
                <div style="font-size:14px; line-height:1.4;">
                    <b style="font-size:16px;">${address}</b><br><br>

                    <span style="font-size:18px; font-weight:bold;">
                        ${priceText}
                    </span><br>

                    Sold: ${soldDate || "N/A"}<br>
                    ${permitText}

                    <br>
                    <a href="${gmapLink}" target="_blank">Google</a> |
                    <a href="${zillowLink}" target="_blank">Zillow</a>
                </div>
            `;
        });

        // Add click handler to markers
        house.on('click', () => {
            setSelectedProperty(row, 'map');
            document.getElementById("addressInput").value = "";
            drawMarkers(window.currentRecords);
        });
        
        targetLayer.addLayer(house);
    });

    // Add cluster group to map if clustering
    if (useCluster) {
        clusterGroup.addTo(map);
    }
    
    // Draw selected property marker if it exists and is outside current results
    if (selectedProperty && !data.find(r => getPropertyId(r) === getPropertyId(selectedProperty))) {
        drawSelectedMarkerAlone();
    }
}

function drawSelectedMarkerAlone() {
    if (!selectedProperty) return;
    
    const lat = selectedProperty.Lat || selectedProperty.lat;
    const lon = selectedProperty.Lon || selectedProperty.lon;
    
    if (!lat || !lon) return;
    
    // Remove old selected marker if exists
    if (selectedMarker) {
        markersLayer.removeLayer(selectedMarker);
    }
    
    // Create blue selected marker
    selectedMarker = L.circleMarker([lat, lon], {
        radius: 12,
        stroke: true,
        color: "#0066ff",
        weight: 3,
        fillColor: "#0066ff",
        fillOpacity: 0.9
    });
    
    // Add white center dot
    const centerDot = L.circleMarker([lat, lon], {
        radius: 3,
        stroke: false,
        fillColor: "#ffffff",
        fillOpacity: 1
    });
    markersLayer.addLayer(centerDot);
    
    const address = buildAddress(selectedProperty);
    const price = Number(selectedProperty.SaleAmt) || 0;
    const priceText = price > 0 ? `$${price.toLocaleString()}` : "N/A";
    
    selectedMarker.bindPopup(`
        <div style="font-size:14px;">
            <strong>${address}</strong><br>
            Price: ${priceText}<br>
            <em style="color:#0066ff;">(Selected Property)</em>
        </div>
    `);
    
    selectedMarker.addTo(markersLayer);
}

function returnToMainView() {
    // Return to Mercer Island main view
    map.setView([47.5707, -122.2221], 13);
}

// ==========================
// HELPERS
// ==========================
function clearMap() { 
    markersLayer.clearLayers(); 
    clusterGroup.clearLayers();
    if (map.hasLayer(clusterGroup)) {
        map.removeLayer(clusterGroup);
    }
    if (heatLayer) {
        map.removeLayer(heatLayer);
        heatLayer = null;
    }
}

function clearResults() {
    document.getElementById("resultSelect").innerHTML = "";
}

function showHint() {
    document.getElementById("resultSelect").innerHTML =
        "<option>Apply filters to see results</option>";
}

function populateResults(data) {

    let select = document.getElementById("resultSelect");
    select.innerHTML = "";

    data.forEach((row, i) => {

        let text = buildAddress(row) || `Record ${i}`;

        const opt = document.createElement("option");
        opt.textContent = text;
        opt.value = i;
        opt.dataset.index = i;

        select.appendChild(opt);
    });

    select.onchange = () => {
        const property = data[select.value];
        setSelectedProperty(property, 'results');
        
        // Clear search input
        document.getElementById("addressInput").value = "";
        
        // Highlight selected row
        highlightSelectedRow(select.value);
        
        // Center map
        const lat = property.Lat || property.lat;
        const lon = property.Lon || property.lon;
        map.setView([lat, lon], 17);
        
        // Redraw markers
        drawMarkers(window.currentRecords);
    };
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
    // This function is now mainly used for legacy compatibility
    // Main selection logic is in setSelectedProperty
    const lat = row.Lat || row.lat;
    const lon = row.Lon || row.lon;
    map.setView([lat, lon], 17);
}

// ==========================
// SELECTED PROPERTY MANAGEMENT
// ==========================
function getPropertyId(property) {
    return property.ParcelId || property.PIN || property.pin || String(property.OBJECTID);
}

function setSelectedProperty(property, source) {
    selectedProperty = property;
    selectedSource = source;
    
    updateSelectedPropertyDisplay(false);
    updateBrowseStatus();
}

function clearSelection() {
    selectedProperty = null;
    selectedSource = null;
    
    // Remove blue marker
    if (selectedMarker) {
        markersLayer.removeLayer(selectedMarker);
        selectedMarker = null;
    }
    
    // Hide selected property panel
    document.getElementById("selectedPropertyCard").style.display = "none";
    
    // Clear highlighted row
    const select = document.getElementById("resultSelect");
    select.selectedIndex = -1;
    
    // Reset search placeholder
    document.getElementById("addressInput").placeholder = "Search address...";
    
    // Redraw markers
    drawMarkers(window.currentRecords);
    updateBrowseStatus();
}

function updateSelectedPropertyDisplay(outsideFilters) {
    if (!selectedProperty) {
        document.getElementById("selectedPropertyCard").style.display = "none";
        return;
    }
    
    const card = document.getElementById("selectedPropertyCard");
    const content = document.getElementById("selectedPropertyContent");
    
    card.style.display = "block";
    
    const address = buildAddress(selectedProperty);
    const price = Number(selectedProperty.SaleAmt) || 0;
    const priceText = price > 0 ? `$${price.toLocaleString()}` : "N/A";
    
    let soldDate = selectedProperty.DocRcrdgDt || selectedProperty.SaleDate || "";
    if (soldDate) {
        const d = new Date(soldDate);
        if (!isNaN(d)) soldDate = d.toLocaleDateString();
    }
    
    const permitCount = Number(selectedProperty.permit_count || 0);
    const permitFees = Number(selectedProperty.permit_fees || 0);
    const permitText = permitCount > 0 ? `${permitCount} permits ($${permitFees.toLocaleString()})` : "No permits";
    
    let statusMsg = "";
    if (outsideFilters) {
        statusMsg = '<div style="color:#ff6600; font-size:12px; margin-top:4px;">⚠ This property is outside current filters.</div>';
    }
    
    content.innerHTML = `
        <div style="font-size:13px; line-height:1.5;">
            <strong style="font-size:15px;">${address}</strong><br>
            <div style="margin-top:6px;">
                <strong>Price:</strong> ${priceText}<br>
                <strong>Sold:</strong> ${soldDate || "N/A"}<br>
                <strong>Permits:</strong> ${permitText}
            </div>
            ${statusMsg}
        </div>
    `;
}

function updateBrowseStatus() {
    const statusDiv = document.getElementById("browseStatus");
    const count = window.currentRecords.length;
    
    let statusText = "";
    
    if (count > 0) {
        statusText = `Showing ${count} browse result${count !== 1 ? 's' : ''}.`;
    }
    
    if (selectedProperty) {
        const address = buildAddress(selectedProperty);
        const isInResults = window.currentRecords.find(r => getPropertyId(r) === getPropertyId(selectedProperty));
        
        if (isInResults) {
            statusText += ` Focused on ${address}.`;
        } else {
            statusText += ` Focused property is outside current filters.`;
        }
    }
    
    statusDiv.innerText = statusText;
}

function highlightSelectedRow(index) {
    const select = document.getElementById("resultSelect");
    select.selectedIndex = index;
}

// ==========================
// SLOPE LAYER
// ==========================
async function loadSlopeLayer() {
    try {
        const response = await fetch('/static/slopes.geojson');
        const geojsonData = await response.json();
        
        slopeLayer = L.geoJSON(geojsonData, {
            style: {
                color: '#ff0000',
                weight: 1,
                fillColor: '#ff0000',
                fillOpacity: 0.3
            },
            onEachFeature: (feature, layer) => {
                layer.bindPopup(`<strong>Steep Slope</strong><br>GRIDCODE: ${feature.properties.GRIDCODE || '40'}<br>Slope: ≥40%`);
            }
        });
        
        console.log('Slope layer loaded successfully');
    } catch (error) {
        console.error('Error loading slope layer:', error);
    }
}

function toggleSlopeLayer() {
    const checkbox = document.getElementById('toggleSlopes');
    
    if (checkbox.checked) {
        if (slopeLayer) {
            slopeLayer.addTo(map);
        }
    } else {
        if (slopeLayer) {
            map.removeLayer(slopeLayer);
        }
    }
}