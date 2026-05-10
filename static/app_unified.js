// ==========================
// IMPORTS
// ==========================
import { assessAduDadu } from './aduEngine.js';
import { estimateCost } from './costEstimator.js';

// ==========================
// GLOBAL STATE
// ==========================
let hasUserFiltered = false;
window.currentRecords = []; // Filtered results for display
let allRecords = []; // Full dataset for search (independent of filters)

let map;
let markersLayer;
let clusterGroup;
let heatLayer = null;
let slopeLayer = null;
let allFields = {}; // First-level fields (property + spatial + "Permits" category)
let permitFields = {}; // Second-level permit fields

let selectedProperty = null;
let selectedSource = null;
let selectedMarker = null;
let globalMaxSale = 0; // Store global max sale price for consistent heat map colors
let activeTab = 'property'; // Track active tab in property panel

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
        }
    });

    document.getElementById("addFilterBtn").addEventListener("click", addFilterRow);
    document.getElementById("applyFilterBtn").addEventListener("click", applyFilters);

    document.getElementById("searchButton").addEventListener("click", handleSearch);
    document.getElementById("addressInput").addEventListener("keypress", (e) => {
        if (e.key === "Enter") handleSearch();
    });

    document.getElementById("toggleSlopes").addEventListener("change", () => {
        toggleSlopeLayer();
        setTimeout(() => map.setView([47.5707, -122.2221], 13), 100);
    });
    document.getElementById("toggleCluster").addEventListener("change", () => {
        drawMarkers(window.currentRecords);
        setTimeout(() => map.setView([47.5707, -122.2221], 13), 100);
    });
    document.getElementById("toggleHeat").addEventListener("change", () => {
        drawMarkers(window.currentRecords);
        setTimeout(() => map.setView([47.5707, -122.2221], 13), 100);
    });
    document.getElementById("clearSelectionBtn").addEventListener("click", clearSelection);
    
    // Tab switching
    document.querySelectorAll('.property-tab').forEach(tab => {
        tab.addEventListener('click', function() {
            const tabName = this.dataset.tab;
            switchPropertyTab(tabName);
        });
    });
    // Cost Estimator button
    document.addEventListener('click', (e) => {
        if (e.target && e.target.id === 'costEstimatorBtn') {
            openCostEstimator();
        }
        if (e.target && (e.target.id === 'closeCostModal' || e.target.id === 'backFromCostModal')) {
            closeCostEstimator();
        }
        // Close modal when clicking outside
        if (e.target && e.target.id === 'costEstimatorModal') {
            closeCostEstimator();
        }
    });
    
    document.getElementById("clearResultsBtn").addEventListener("click", () => {
        console.log('Clear button clicked');
        
        // Clear the results list
        const select = document.getElementById("resultSelect");
        select.innerHTML = "";
        document.getElementById("browseStatus").textContent = "";
        
        // Clear any selected property
        clearSelection();
        
        // Clear all map layers
        markersLayer.clearLayers();
        clusterGroup.clearLayers();
        if (map.hasLayer(clusterGroup)) {
            map.removeLayer(clusterGroup);
        }
        if (heatLayer) {
            map.removeLayer(heatLayer);
            heatLayer = null;
        }
        
        // Reset state
        window.currentRecords = [];
        hasUserFiltered = false;
        
        console.log('Browse results cleared - map markers removed');
    });
    
    // Load slope layer
    loadSlopeLayer();

    // Load unified field labels
    await loadAllLabels();
    
    // Load all properties initially for search to work
    await loadAllProperties();
    
    // Add initial filter row
    addFilterRow();

    map.on("moveend", () => {
        // Don't redraw on moveend if heat mode is active (it clears the heat layer)
        const useHeat = document.getElementById("toggleHeat").checked;
        if (useHeat) {
            console.log('Skipping redraw on moveend because heat mode is active');
            return;
        }
        if (!hasUserFiltered) return;
        drawMarkers(window.currentRecords);
    });
});

// ==========================
// LOAD ALL PROPERTIES (INITIAL)
// ==========================
async function loadAllProperties() {
    try {
        // Use multi-filter with empty filters to get all properties
        const res = await fetch('/multi-filter', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ dataset: 'sfr', filters: [] })
        });
        const records = await res.json();
        
        // Store full dataset separately for search (never filtered)
        allRecords = records;
        window.currentRecords = records;
        console.log('Loaded', records.length, 'properties (full dataset for search)');
        
        // Calculate global max sale price for consistent heat map colors
        globalMaxSale = Math.max(...records.map(r => r['Sale Amount'] || 0));
        console.log('Global max sale price:', globalMaxSale.toLocaleString());
        
        // Don't draw markers yet, just populate for search
    } catch (e) {
        console.error('Failed to load properties:', e);
    }
}

// ==========================
// LOAD ALL LABELS
// ==========================
async function loadAllLabels() {
    try {
        const res = await fetch('/labels?dataset=all');
        const allLabels = await res.json();
        
        console.log('Raw labels from API:', allLabels);
        
        allLabels.forEach(item => {
            if (item.source === 'permit') {
                // Second-level permit fields
                permitFields[item.label] = {
                    column: item.column
                };
            } else {
                // First-level fields (property, spatial, permits_category)
                allFields[item.label] = {
                    column: item.column,
                    source: item.source
                };
            }
        });
        
        console.log('First-level fields:', Object.keys(allFields));
        console.log('Second-level permit fields:', Object.keys(permitFields));
        
    } catch (e) {
        console.error('Failed to load labels:', e);
    }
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

    // Field selector
    const select = document.createElement("select");
    select.className = "filter-field-select";
    
    // Add placeholder
    const placeholderOpt = document.createElement("option");
    placeholderOpt.value = "";
    placeholderOpt.textContent = "Select field...";
    select.appendChild(placeholderOpt);

    // Add first-level field labels (sorted)
    const sortedLabels = Object.keys(allFields).sort();
    sortedLabels.forEach(label => {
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
    input1.className = "filter-input";
    input2.className = "filter-input";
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
        
        if (!label) return;
        
        const fieldInfo = allFields[label];
        
        // Clear existing
        sliderDiv.innerHTML = "";
        valueLabel.textContent = "";
        input1.value = "";
        input2.value = "";
        input1.style.display = "none";
        input2.style.display = "none";
        
        if (fieldInfo.source === 'permits_category') {
            // Show second-level permit attribute selector
            const permitSelect = document.createElement("select");
            permitSelect.className = "permit-attribute-select";
            
            const permitPlaceholder = document.createElement("option");
            permitPlaceholder.value = "";
            permitPlaceholder.textContent = "Select permit attribute...";
            permitSelect.appendChild(permitPlaceholder);
            
            const sortedPermitLabels = Object.keys(permitFields).sort();
            sortedPermitLabels.forEach(pLabel => {
                const opt = document.createElement("option");
                opt.value = pLabel;
                opt.textContent = pLabel;
                permitSelect.appendChild(opt);
            });
            
            permitSelect.addEventListener("change", async () => {
                const permitLabel = permitSelect.value;
                if (!permitLabel) return;
                
                const permitFieldInfo = permitFields[permitLabel];
                const col = permitFieldInfo.column;
                
                // Clear previous slider/select before loading new one
                sliderDiv.innerHTML = "";
                sliderDiv.appendChild(permitSelect); // Re-add the permit selector
                
                // Now load values for this permit field
                const res = await fetch(`/range?dataset=permits&column=${col}`);
                const data = await res.json();
                
                valueLabel.textContent = "";
                
                if (data.min !== null && data.max !== null) {
                    // Numeric permit field
                    const slider = document.createElement("div");
                    slider.className = "noUi-target-wrapper";
                    
                    noUiSlider.create(slider, {
                        start: [data.min, data.max],
                        connect: true,
                        range: { 'min': data.min, 'max': data.max }
                    });

                    slider.noUiSlider.on('update', (values) => {
                        const v1 = Math.round(values[0]);
                        const v2 = Math.round(values[1]);
                        valueLabel.textContent = `${v1.toLocaleString()} - ${v2.toLocaleString()}`;
                        input1.value = v1;
                        input2.value = v2;
                    });

                    sliderDiv.appendChild(slider);
                    input1.style.display = "none";
                    input2.style.display = "none";
                } else {
                    // Text permit field
                    const res2 = await fetch(`/unique-values?dataset=permits&column=${col}`);
                    let list = await res2.json();

                    const selectBox = document.createElement("select");
                    selectBox.className = "filter-value-select";
                    
                    list.forEach(val => {
                        const opt = document.createElement("option");
                        opt.value = val;
                        opt.textContent = val;
                        selectBox.appendChild(opt);
                    });

                    selectBox.addEventListener("change", () => {
                        input1.value = selectBox.value;
                    });

                    if (list.length > 0) {
                        input1.value = list[0];
                    }

                    sliderDiv.appendChild(selectBox);
                }
                
                // Store permit column for filtering
                input1.setAttribute('data-permit-column', col);
            });
            
            sliderDiv.appendChild(permitSelect);
            
        } else {
            // Regular property/spatial field
            const col = fieldInfo.column;
            const dataset = 'sfr';
            
            const res = await fetch(`/range?dataset=${dataset}&column=${col}`);
            const data = await res.json();

            if (data.min !== null && data.max !== null) {
                // Numeric field with slider
                const slider = document.createElement("div");
                slider.className = "noUi-target-wrapper";
                
                noUiSlider.create(slider, {
                    start: [data.min, data.max],
                    connect: true,
                    range: { 'min': data.min, 'max': data.max }
                });

                slider.noUiSlider.on('update', (values) => {
                    const v1 = Math.round(values[0]);
                    const v2 = Math.round(values[1]);
                    valueLabel.textContent = `${v1.toLocaleString()} - ${v2.toLocaleString()}`;
                    input1.value = v1;
                    input2.value = v2;
                });

                sliderDiv.appendChild(slider);
            } else {
                // Text/categorical field
                const res2 = await fetch(`/unique-values?dataset=${dataset}&column=${col}`);
                let list = await res2.json();

                const selectBox = document.createElement("select");
                selectBox.className = "filter-value-select";
                
                list.forEach(val => {
                    const opt = document.createElement("option");
                    opt.value = val;
                    opt.textContent = val;
                    selectBox.appendChild(opt);
                });

                selectBox.addEventListener("change", () => {
                    input1.value = selectBox.value;
                });

                if (list.length > 0) {
                    input1.value = list[0];
                }

                sliderDiv.appendChild(selectBox);
            }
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
}

// ==========================
// APPLY FILTERS
// ==========================
async function applyFilters() {
    const filterRows = document.querySelectorAll("#filtersContainer > .filter-row");
    
    const propertyFilters = [];
    const permitFilters = [];
    
    filterRows.forEach(row => {
        const select = row.querySelector(".filter-field-select");
        const label = select?.value;
        
        if (!label) return;
        
        const fieldInfo = allFields[label];
        
        const input1 = row.querySelector(".filter-input");
        const input2 = row.querySelectorAll(".filter-input")[1];
        
        const v1 = input1?.value;
        const v2 = input2?.value;
        
        if (v1) {
            if (fieldInfo.source === 'permits_category') {
                // Permit filter
                const permitCol = input1.getAttribute('data-permit-column');
                if (permitCol) {
                    permitFilters.push({
                        col: permitCol,
                        operator: 'contains',
                        value: v1
                    });
                }
            } else {
                // Property/spatial filter
                propertyFilters.push({
                    col: fieldInfo.column,
                    v1: v1,
                    v2: v2 || v1
                });
            }
        }
    });
    
    // Send filter request
    const payload = {
        dataset: "sfr",
        filters: propertyFilters,
        permitFilters: permitFilters.length > 0 ? permitFilters : null
    };
    
    console.log('Applying filters:', payload);
    
    try {
        const res = await fetch('/multi-filter', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        
        const records = await res.json();
        
        window.currentRecords = records;
        hasUserFiltered = true;
        
        drawMarkers(records);
        populateResultsList(records);
        
        // Recenter map to show filtered results
        if (records.length > 0) {
            const bounds = L.latLngBounds(records.map(r => [r.Lat, r.Lon]));
            map.fitBounds(bounds, { padding: [50, 50] });
        }
        
        document.getElementById("browseStatus").textContent = 
            `Showing ${records.length.toLocaleString()} results`;
            
    } catch (e) {
        console.error('Filter error:', e);
        alert('Error applying filters');
    }
}

// ==========================
// DRAW MARKERS
// ==========================
function drawMarkers(records) {
    console.log('drawMarkers called with', records.length, 'records');
    
    markersLayer.clearLayers();
    clusterGroup.clearLayers();
    
    if (heatLayer) {
        map.removeLayer(heatLayer);
        heatLayer = null;
    }
    
    const useCluster = document.getElementById("toggleCluster").checked;
    const useHeat = document.getElementById("toggleHeat").checked;
    
    console.log('Toggle states - Cluster:', useCluster, 'Heat:', useHeat);
    
    if (useHeat) {
        console.log('Heat mode enabled, processing', records.length, 'records');
        
        // Check if heatLayer library is available
        if (typeof L.heatLayer === 'undefined') {
            console.error('L.heatLayer is not available! Check if leaflet.heat.js is loaded.');
            return;
        }
        
        // Use global max sale price for consistent colors across all filters
        const maxSale = globalMaxSale > 0 ? globalMaxSale : Math.max(...records.map(r => r['Sale Amount'] || 0));
        console.log('Using max sale for normalization:', maxSale.toLocaleString());
        console.log('Current filtered max:', Math.max(...records.map(r => r['Sale Amount'] || 0)).toLocaleString());
        
        const heatData = records
            .filter(r => r.Lat && r.Lon)
            .map(r => {
                const saleAmt = r['Sale Amount'] || 0;
                // Simple normalization: 0 to 1 based on global max
                const intensity = maxSale > 0 ? (saleAmt / maxSale) : 0;
                return [r.Lat, r.Lon, intensity];
            });
        
        console.log('Heat data points:', heatData.length);
        
        // Debug: show intensity for expensive properties
        const maxInFiltered = Math.max(...records.map(r => r['Sale Amount'] || 0));
        const maxIntensity = maxSale > 0 ? (maxInFiltered / maxSale) : 0;
        console.log(`Most expensive property: $${maxInFiltered.toLocaleString()} → intensity: ${maxIntensity.toFixed(3)}`);
        console.log(`$67M (max) → intensity: 1.000`);
        console.log(`$60M → intensity: ${(60000000 / maxSale).toFixed(3)}`);
        console.log(`$34M → intensity: ${(34000000 / maxSale).toFixed(3)}`);
        console.log(`Sample data point:`, heatData[0]);
        
        heatLayer = L.heatLayer(heatData, {
            radius: 35,
            blur: 25,
            max: 1.0,
            minOpacity: 0.7,
            gradient: {
                0.0: '#0000ff',   // Deep blue - lowest prices
                0.2: '#00ffff',   // Cyan
                0.4: '#00ff00',   // Green
                0.6: '#ffff00',   // Yellow
                0.8: '#ff8800',   // Orange
                1.0: '#ff0000'    // Bright red - highest prices
            }
        });
        
        heatLayer.addTo(map);
        
        console.log('Heat layer created and added. Checking if visible:', heatLayer._map !== null);
        return;
    }
    
    const targetLayer = useCluster ? clusterGroup : markersLayer;
    
    // Draw all blue circles first
    const orangeDots = [];
    
    records.forEach(record => {
        if (!record.Lat || !record.Lon) return;
        
        const address = record.Address || record['SiteAddr'] || 'N/A';
        const saleAmt = record['Sale Amount'] || 0;
        const bedrooms = record['Bedrooms'] || 0;
        const bathrooms = record['Bathrooms'] || 0;
        const permitCount = record.permit_count || 0;
        
        // Circle size based on sale amount (min 6, max 18)
        const radius = Math.min(18, Math.max(6, 6 + Math.sqrt(saleAmt / 100000)));
        
        // Circle marker with color
        const marker = L.circleMarker([record.Lat, record.Lon], {
            radius: radius,
            fillColor: '#3388ff',
            color: '#2266cc',
            weight: 2,
            opacity: 0.8,
            fillOpacity: 0.6
        });
        
        marker.bindPopup(`
            <b>${address}</b><br>
            $${saleAmt.toLocaleString()}<br>
            ${bedrooms} bed / ${bathrooms} bath<br>
            Permits: ${permitCount}
        `);
        
        marker.on('click', () => {
            selectProperty(record, 'map');
        });
        
        // Store record reference for search
        marker._propertyRecord = record;
        
        targetLayer.addLayer(marker);
        
        // Store orange dots to draw later (on top)
        if (permitCount > 0) {
            orangeDots.push({
                lat: record.Lat,
                lon: record.Lon,
                radius: Math.max(2, radius * 0.3)
            });
        }
    });
    
    // Draw all white dots on top
    orangeDots.forEach(dot => {
        const centerDot = L.circleMarker([dot.lat, dot.lon], {
            radius: dot.radius,
            fillColor: '#ffffff',
            color: '#ffffff',
            weight: 0,
            fillOpacity: 1
        });
        targetLayer.addLayer(centerDot);
    });
    
    if (useCluster) {
        map.addLayer(clusterGroup);
    }
}

// ==========================
// POPULATE RESULTS LIST
// ==========================
function populateResultsList(records) {
    const select = document.getElementById("resultSelect");
    select.innerHTML = "";
    
    records.forEach((record, i) => {
        const address = record.Address || record['SiteAddr'] || 'N/A';
        const option = document.createElement("option");
        option.value = i;
        option.textContent = address;
        select.appendChild(option);
    });
    
    select.addEventListener("change", () => {
        const idx = parseInt(select.value);
        if (!isNaN(idx) && records[idx]) {
            selectProperty(records[idx], 'results');
        }
    });
}

// ==========================
// GENERATE INSIGHTS
// ==========================
function generateInsights(property) {
    const currentYear = new Date().getFullYear();

    const slope = Number(property.slope ?? property.Slope ?? 0);
    const permitCount = Number(property.permit_count ?? property.Permits ?? property.permits?.length ?? 0);
    
    // Try to extract last permit year from permits array if available
    let lastPermitYear = 0;
    if (property.permits && Array.isArray(property.permits) && property.permits.length > 0) {
        // Try to parse dates from permits
        const years = property.permits.map(p => {
            const dateStr = p.Date || p.date || '';
            const year = parseInt(dateStr.split('/')[2] || dateStr.split('-')[0]);
            return isNaN(year) ? 0 : year;
        }).filter(y => y > 0);
        lastPermitYear = years.length > 0 ? Math.max(...years) : 0;
    }

    const recentPermit = lastPermitYear && lastPermitYear >= currentYear - 3;

    const signals = [];

    if (slope <= 5) {
        signals.push({
            type: "positive",
            text: "Flat lot — easier expansion potential"
        });
    } else if (slope <= 15) {
        signals.push({
            type: "neutral",
            text: "Moderate slope"
        });
    } else {
        signals.push({
            type: "warning",
            text: "Steep lot — possible build constraints"
        });
    }

    if (permitCount === 0) {
        signals.push({
            type: "warning",
            text: "No permit history found"
        });
    } else if (permitCount <= 1) {
        signals.push({
            type: "warning",
            text: "Limited permit history"
        });
    } else if (permitCount >= 5) {
        signals.push({
            type: "positive",
            text: "High permit activity"
        });
    }

    if (recentPermit) {
        signals.push({
            type: "positive",
            text: "Recent permit activity"
        });
    }

    let label = "Standard Property";
    let labelClass = "standard";

    if (recentPermit && slope <= 5) {
        label = "Move-in Ready";
        labelClass = "move-in-ready";
    } else if (!recentPermit && slope <= 10) {
        label = "Remodel Candidate";
        labelClass = "remodel-candidate";
    } else if (slope > 15) {
        label = "Potential Constraints";
        labelClass = "potential-constraints";
    }

    let confidence = "Low";

    if (permitCount >= 5 && lastPermitYear) {
        confidence = "High";
    } else if (permitCount >= 2) {
        confidence = "Medium";
    }

    let interpretation = "";
    let talkingPoint = "";

    if (label === "Move-in Ready") {
        interpretation =
            "This property shows signs of recent activity and has a build-friendly lot profile.";
        talkingPoint =
            "This property appears easier to position as updated, with fewer obvious land constraints.";
    } else if (label === "Remodel Candidate") {
        interpretation =
            "This property may offer future improvement potential, especially if the lot is relatively flat and permit activity is limited.";
        talkingPoint =
            "This could be positioned as a property with future upside, but permit history should be reviewed carefully.";
    } else if (label === "Potential Constraints") {
        interpretation =
            "This property may have physical site constraints that could affect expansion, remodeling, or redevelopment.";
        talkingPoint =
            "The lot characteristics may require extra diligence before discussing expansion potential.";
    } else {
        interpretation =
            "This property does not show a strong upgrade or constraint signal from the available data.";
        talkingPoint =
            "This looks like a standard property profile based on the current permit and slope data.";
    }

    return {
        label,
        labelClass,
        signals,
        interpretation,
        talkingPoint,
        confidence
    };
}

// ==========================
// SWITCH PROPERTY TAB
// ==========================
function switchPropertyTab(tabName) {
    activeTab = tabName;
    
    // Update tab buttons
    document.querySelectorAll('.property-tab').forEach(tab => {
        if (tab.dataset.tab === tabName) {
            tab.classList.add('active');
        } else {
            tab.classList.remove('active');
        }
    });
    
    // Update tab panes
    if (tabName === 'property') {
        document.getElementById('propertyTabContent').classList.add('active');
        document.getElementById('insightsTabContent').classList.remove('active');
    } else {
        document.getElementById('propertyTabContent').classList.remove('active');
        document.getElementById('insightsTabContent').classList.add('active');
    }
}

// ==========================
// SELECT PROPERTY
// ==========================
function selectProperty(record, source) {
    selectedProperty = record;
    selectedSource = source;
    
    const card = document.getElementById("selectedPropertyCard");
    
    const address = record.Address || record['SiteAddr'] || 'N/A';
    const saleAmt = record['Sale Amount'] || 0;
    const saleDate = record['Sold  Date'] || 'N/A';
    const bedrooms = record['Bedrooms'] || 0;
    const bathrooms = record['Bathrooms'] || 0;
    const lotSize = record['Lot Size'] || 0;
    const permitCount = record.permit_count || 0;
    const slope = Math.round(record['Slope'] || 0);
    
    // Check if property is in current filtered results
    const inFilteredResults = window.currentRecords.some(r => 
        r.ParcelId === record.ParcelId || 
        (r.Address === record.Address && r.Lat === record.Lat)
    );
    
    // Populate Property tab
    const propertyContent = document.getElementById('propertyTabContent');
    
    const filterBadge = inFilteredResults ? 
        `<div class="filter-status-badge in-results">✓ In filtered results</div>` :
        `<div class="filter-status-badge not-in-results">⚠️ Not in filtered results</div>`;
    
    propertyContent.innerHTML = `
        <div style="font-size:14px; font-weight:600; margin-bottom:12px; color:#333;">${address}</div>
        ${filterBadge}
        <div style="font-size:13px; color:#333; line-height:1.7;">
            <div style="margin-bottom:6px;">Last Sold ${saleDate}: $${saleAmt.toLocaleString()}</div>
            <div style="margin-bottom:6px;">${bedrooms} bed / ${bathrooms} bath</div>
            <div style="margin-bottom:6px;">Lot: ${lotSize.toLocaleString()} sq ft</div>
            <div style="margin-bottom:6px;">Slope: ${slope}%</div>
            <div>Permits: ${permitCount}</div>
        </div>
    `;
    
    // Generate and populate Agent Insights tab
    const insights = generateInsights(record);
    const insightsContent = document.getElementById('insightsTabContent');
    
    const signalsHtml = insights.signals.map(signal => 
        `<li class="insight-signal ${signal.type}">${signal.text}</li>`
    ).join('');
    
    insightsContent.innerHTML = `
        <div style="font-size:14px; font-weight:600; margin-bottom:12px; color:#333;">${address}</div>
        
        <div class="insight-label ${insights.labelClass}">🏷️ ${insights.label}</div>
        
        <div class="insight-section">
            <div class="insight-section-title">Key Signals</div>
            <ul class="insight-signals">${signalsHtml}</ul>
        </div>
        
        <div class="insight-section">
            <div class="insight-section-title">Interpretation</div>
            <div class="insight-text">${insights.interpretation}</div>
        </div>
        
        <div class="insight-section">
            <div class="insight-section-title">Client Talking Point</div>
            <div class="insight-text" style="font-style:italic;">"${insights.talkingPoint}"</div>
        </div>
        
        <div class="insight-section">
            <span class="insight-section-title" style="display:inline; margin-right:8px; margin-bottom:0;">Confidence Level:</span>
            <span class="insight-confidence">${insights.confidence}</span>
        </div>
    `;
    
    // Reset to Property tab when a new property is selected
    switchPropertyTab('property');
    
    card.style.display = "block";
    
    // Remove old selected marker if exists
    if (selectedMarker) {
        map.removeLayer(selectedMarker);
        selectedMarker = null;
    }
    
    // Add green circle marker for selected property
    if (record.Lat && record.Lon) {
        const radius = Math.min(18, Math.max(6, 6 + Math.sqrt(saleAmt / 100000)));
        
        selectedMarker = L.circleMarker([record.Lat, record.Lon], {
            radius: radius + 2,
            fillColor: '#00ff00',
            color: '#00aa00',
            weight: 3,
            opacity: 1,
            fillOpacity: 0.7
        }).addTo(map);
        
        // Add white dot if has permits
        if (permitCount > 0) {
            L.circleMarker([record.Lat, record.Lon], {
                radius: Math.max(2, radius * 0.3),
                fillColor: '#ffffff',
                color: '#ffffff',
                weight: 0,
                fillOpacity: 1
            }).addTo(map);
        }
        
        // Zoom to property
        map.setView([record.Lat, record.Lon], 16);
    }
    
    // Show ADU/DADU analysis for all property selections
    if (source === 'search' || source === 'results' || source === 'map') {
        showAduAnalysis(record);
    }
}

// ==========================
// ADU/DADU ANALYSIS
// ==========================
function showAduAnalysis(record) {
    const aduCard = document.getElementById('aduAnalysisCard');
    const aduContent = document.getElementById('aduAnalysisContent');
    
    // Map our data fields to what aduEngine expects
    const parcel = {
        ParcelID: record.ParcelId,
        zoning: record.ZoneCd,
        lotSizeSqft: record['Lot Size'] || 0,
        steepSlopeOverlapPct: record.Slope || 0,
        permits: {
            permit_count: record.permit_count || 0
        }
    };
    
    // Run ADU assessment
    const insight = assessAduDadu(parcel);
    
    const address = record.Address || record['SiteAddr'] || 'Property';
    
    // Build HTML
    const potentialClass = insight.potential.toLowerCase().replace(' ', '-');
    
    const flagsHtml = insight.flags.length > 0 ?
        insight.flags.map(flag => `<div class="adu-flag">${flag}</div>`).join('') :
        '';
    
    const reasonsHtml = insight.reasons.length > 0 ?
        insight.reasons.map(reason => `<div style="padding:3px 0; font-size:12px;">• ${reason}</div>`).join('') :
        '';
    
    aduContent.innerHTML = `
        <div style="font-size:13px; font-weight:600; margin-bottom:10px; color:#333;">${address}</div>
        
        <div class="adu-potential ${potentialClass}">🏡 ${insight.potential} Potential</div>
        
        <div class="adu-section">
            <div class="adu-section-title">Eligibility</div>
            <div class="adu-item ${insight.cityEligibility === 'Allowed' ? 'allowed' : 'not-allowed'}">
                ${insight.cityEligibility}
            </div>
            ${insight.cityEligibility === 'Allowed' ? `<div style="font-size:11px; color:#666; padding-left:16px; margin-top:4px;">Max ${insight.maxUnits} accessory units allowed</div>` : ''}
        </div>
        
        <div class="adu-section">
            <div class="adu-section-title">ADU</div>
            <div class="adu-item ${insight.adu.allowed ? 'allowed' : 'not-allowed'}">
                ${insight.adu.allowed ? 'Allowed' : 'Not Allowed'}
            </div>
            ${insight.adu.allowed ? `<div style="font-size:11px; color:#666; padding-left:16px;">Size: ${insight.adu.minSizeSqft}-${insight.adu.maxSizeSqft} sqft</div>` : ''}
        </div>
        
        <div class="adu-section">
            <div class="adu-section-title">DADU</div>
            <div class="adu-item ${insight.dadu.allowed ? 'allowed' : 'not-allowed'}">
                ${insight.dadu.allowed ? 'Appears Feasible' : 'May Be Constrained'}
            </div>
            <div style="font-size:11px; color:#666; padding-left:16px;">${insight.dadu.note}</div>
        </div>
        
        ${flagsHtml ? `
        <div class="adu-section">
            <div class="adu-section-title">Flags</div>
            ${flagsHtml}
        </div>
        ` : ''}
        
        <div class="adu-section">
            <div class="adu-section-title">Assessment Factors</div>
            ${reasonsHtml}
        </div>
        
        <div class="adu-disclaimer">${insight.disclaimer}</div>
    `;
    
    aduCard.style.display = 'block';
}

function hideAduAnalysis() {
    document.getElementById('aduAnalysisCard').style.display = 'none';
}

// ==========================
// COST ESTIMATOR
// ==========================
function openCostEstimator() {
    if (!selectedProperty) {
        alert('Please select a property first');
        return;
    }
    
    const modal = document.getElementById('costEstimatorModal');
    const content = document.getElementById('costEstimatorContent');
    
    // Map property data
    const parcel = {
        lotSizeSqft: selectedProperty['Lot Size'] || 0,
        steepSlopeOverlapPct: selectedProperty.Slope || 0
    };
    
    // Get cost estimates for both DADU and ADU
    const daduEstimate = estimateCost(parcel, 'DADU');
    const aduEstimate = estimateCost(parcel, 'ADU');
    
    const address = selectedProperty.Address || selectedProperty['SiteAddr'] || 'Property';
    
    // Build breakdown HTML
    const buildBreakdownHtml = (breakdown) => {
        return `
            <div class="cost-item">
                <span class="cost-item-label">${breakdown.designPermits.label}</span>
                <span class="cost-item-value">$${(breakdown.designPermits.min/1000).toFixed(0)}K - $${(breakdown.designPermits.max/1000).toFixed(0)}K</span>
            </div>
            <div class="cost-item">
                <span class="cost-item-label">${breakdown.foundation.label}</span>
                <span class="cost-item-value">$${(breakdown.foundation.min/1000).toFixed(0)}K - $${(breakdown.foundation.max/1000).toFixed(0)}K</span>
            </div>
            <div class="cost-item">
                <span class="cost-item-label">${breakdown.structure.label}</span>
                <span class="cost-item-value">$${(breakdown.structure.min/1000).toFixed(0)}K - $${(breakdown.structure.max/1000).toFixed(0)}K</span>
            </div>
            <div class="cost-item">
                <span class="cost-item-label">${breakdown.utilities.label}</span>
                <span class="cost-item-value">$${(breakdown.utilities.min/1000).toFixed(0)}K - $${(breakdown.utilities.max/1000).toFixed(0)}K</span>
            </div>
            <div class="cost-item">
                <span class="cost-item-label">${breakdown.interior.label}</span>
                <span class="cost-item-value">$${(breakdown.interior.min/1000).toFixed(0)}K - $${(breakdown.interior.max/1000).toFixed(0)}K</span>
            </div>
        `;
    };
    
    // Build drivers HTML
    const driversHtml = daduEstimate.drivers.map(driver => 
        `<div class="cost-driver ${driver.type}">${driver.text}</div>`
    ).join('');
    
    content.innerHTML = `
        <div style="font-size:16px; font-weight:600; margin-bottom:16px; color:#333;">${address}</div>
        
        <!-- DADU Estimate -->
        <div class="cost-section">
            <div class="cost-section-title">🏡 Detached ADU (DADU)</div>
            <div class="cost-summary">
                <div style="font-size:14px; color:#666;">Estimated Build Cost</div>
                <div class="cost-range">$${(daduEstimate.cost.low/1000).toFixed(0)}K - $${(daduEstimate.cost.high/1000).toFixed(0)}K</div>
                <div style="font-size:13px; color:#888;">Typical: ~$${(daduEstimate.cost.mid/1000).toFixed(0)}K</div>
            </div>
            
            <div style="margin-bottom:16px;">
                <div style="font-weight:600; font-size:13px; margin-bottom:8px; color:#666;">Cost Breakdown</div>
                ${buildBreakdownHtml(daduEstimate.breakdown)}
            </div>
        </div>
        
        <!-- ADU Estimate -->
        <div class="cost-section">
            <div class="cost-section-title">🏠 Attached ADU (AADU)</div>
            <div class="cost-summary">
                <div style="font-size:14px; color:#666;">Estimated Build Cost</div>
                <div class="cost-range">$${(aduEstimate.cost.low/1000).toFixed(0)}K - $${(aduEstimate.cost.high/1000).toFixed(0)}K</div>
                <div style="font-size:13px; color:#888;">Typical: ~$${(aduEstimate.cost.mid/1000).toFixed(0)}K</div>
            </div>
        </div>
        
        <!-- Cost Drivers -->
        <div class="cost-section">
            <div class="cost-section-title">Cost Drivers</div>
            ${driversHtml}
        </div>
        
        <!-- Timeline -->
        <div class="cost-section">
            <div class="cost-section-title">Timeline</div>
            <div class="cost-item">
                <span class="cost-item-label">Design + Permit + Construction</span>
                <span class="cost-item-value">${daduEstimate.timeline.min}-${daduEstimate.timeline.max} months</span>
            </div>
        </div>
        
        <!-- Rental Potential -->
        <div class="cost-section">
            <div class="cost-section-title">Rental Potential (DADU)</div>
            <div class="cost-item">
                <span class="cost-item-label">Monthly Rental Income</span>
                <span class="cost-item-value">~$${daduEstimate.rental.monthlyMid.toLocaleString()}/month</span>
            </div>
            <div class="cost-item">
                <span class="cost-item-label">Annual Income</span>
                <span class="cost-item-value">~$${daduEstimate.rental.annual.toLocaleString()}/year</span>
            </div>
            <div class="cost-item">
                <span class="cost-item-label">Estimated Payback</span>
                <span class="cost-item-value">${daduEstimate.roi.paybackYears} years</span>
            </div>
            <div style="font-size:12px; color:#666; margin-top:8px; padding-left:4px;">
                ${daduEstimate.roi.note}
            </div>
        </div>
        
        <!-- Disclaimer -->
        <div class="cost-disclaimer">
            <strong>⚠️ Disclaimer:</strong> ${daduEstimate.disclaimer}
        </div>
    `;
    
    modal.style.display = 'flex';
}

function closeCostEstimator() {
    document.getElementById('costEstimatorModal').style.display = 'none';
}

// ==========================
// CLEAR SELECTION
// ==========================
function clearSelection() {
    selectedProperty = null;
    selectedSource = null;
    
    // Remove green marker
    if (selectedMarker) {
        map.removeLayer(selectedMarker);
        selectedMarker = null;
    }
    
    document.getElementById("selectedPropertyCard").style.display = "none";
    document.getElementById("resultSelect").selectedIndex = -1;
    
    // Hide ADU analysis panel
    hideAduAnalysis();
}

// ==========================
// LOAD SLOPE LAYER
// ==========================
async function loadSlopeLayer() {
    try {
        const res = await fetch('/slopes-geojson');
        const geojson = await res.json();
        
        slopeLayer = L.geoJSON(geojson, {
            style: {
                color: '#ff7800',
                weight: 1,
                opacity: 0.4,
                fillOpacity: 0.2
            }
        });
        
        console.log('Slope layer loaded');
    } catch (e) {
        console.error('Failed to load slope layer:', e);
    }
}

function toggleSlopeLayer() {
    if (!slopeLayer) return;
    
    if (document.getElementById("toggleSlopes").checked) {
        map.addLayer(slopeLayer);
    } else {
        map.removeLayer(slopeLayer);
    }
}

// ==========================
// SEARCH
// ==========================
async function handleSearch() {
    const address = document.getElementById("addressInput").value;
    const status = document.getElementById("searchStatus");
    
    if (!address) {
        status.textContent = "Enter an address";
        return;
    }
    
    status.textContent = "Searching...";
    
    try {
        const res = await fetch(`/geocode?address=${encodeURIComponent(address)}`);
        const data = await res.json();
        
        if (data.error) {
            status.textContent = "Not found";
            return;
        }
        
        map.setView([data.lat, data.lon], 16);
        
        // Find closest property to searched address (search full dataset, not filtered)
        let closestRecord = null;
        let minDistance = Infinity;
        
        console.log('Searching in full dataset:', allRecords.length, 'records (independent of filters)');
        
        allRecords.forEach(record => {
            if (!record.Lat || !record.Lon) return;
            
            const distance = Math.sqrt(
                Math.pow(record.Lat - data.lat, 2) + 
                Math.pow(record.Lon - data.lon, 2)
            );
            
            if (distance < minDistance) {
                minDistance = distance;
                closestRecord = record;
            }
        });
        
        console.log('Closest property:', closestRecord?.Address, 'distance:', minDistance);
        
        // Select the closest property if found within reasonable distance
        if (closestRecord && minDistance < 0.01) { // ~1km threshold
            // Check if it's in filtered results
            const inFiltered = window.currentRecords.some(r => 
                r.ParcelId === closestRecord.ParcelId || 
                (r.Address === closestRecord.Address && r.Lat === closestRecord.Lat)
            );
            console.log('Property in current filtered results:', inFiltered);
            
            selectProperty(closestRecord, 'search');
            status.textContent = inFiltered ? "Found!" : "Found (not in filtered results)";
        } else if (closestRecord) {
            // Show distance if property found but too far
            status.textContent = `Closest: ${Math.round(minDistance * 111000)}m away - ${closestRecord.Address || 'N/A'}`;
        } else {
            status.textContent = "Found location (no property)";
        }
        
        setTimeout(() => status.textContent = "", 2000);
    } catch (e) {
        status.textContent = "Error";
    }
}
