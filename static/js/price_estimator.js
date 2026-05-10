const map = L.map('map', { zoomControl: true }).setView([47.5707, -122.2221], 13);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors' }).addTo(map);

let selectedMarker = null;
let compLayer = L.layerGroup().addTo(map);
let lastEstimate = null;
let agentComps = [];
let agentAdjustments = [];

const addressInput = document.getElementById('addressInput');
const yearInput = document.getElementById('yearInput');
const monthInput = document.getElementById('monthInput');
const modelInput = document.getElementById('modelInput');
const estimateBtn = document.getElementById('estimateBtn');
const reportBtn = document.getElementById('reportBtn');
const gpsBtn = document.getElementById('gpsBtn');
const statusEl = document.getElementById('status');
const selectedAddress = document.getElementById('selectedAddress');
const estimateCard = document.getElementById('estimateCard');
const priceValue = document.getElementById('priceValue');
const priceRange = document.getElementById('priceRange');
const modelUsed = document.getElementById('modelUsed');
const quickFacts = document.getElementById('quickFacts');
const tabButtons = document.querySelectorAll('.topTab');
const historyView = document.getElementById('historyView');
const agentPricingView = document.getElementById('agentPricingView');
const agentAvmValue = document.getElementById('agentAvmValue');
const agentCompChecks = document.getElementById('agentCompChecks');
const blendEstimateBtn = document.getElementById('blendEstimateBtn');
const blendedTable = document.getElementById('blendedTable');
const agentAddressInput = document.getElementById('agentAddressInput');
const agentRunBtn = document.getElementById('agentRunBtn');
const agentAddCompInput = document.getElementById('agentAddCompInput');
const agentAddCompBtn = document.getElementById('agentAddCompBtn');
const adjustTextInput = document.getElementById('adjustTextInput');
const addAdjustmentBtn = document.getElementById('addAdjustmentBtn');
const adjustmentList = document.getElementById('adjustmentList');

for (let m = 1; m <= 12; m++) {
  const opt = document.createElement('option');
  opt.value = m;
  opt.textContent = String(m).padStart(2, '0');
  if (m === 6) opt.selected = true;
  monthInput.appendChild(opt);
}

function setStatus(text) { statusEl.textContent = text; }
function fmt(v) { return v === null || v === undefined || v === '' ? '—' : v; }
function money(v) { return Number.isFinite(Number(v)) ? `$${Math.round(Number(v)).toLocaleString()}` : '—'; }
function compactMoney(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  if (n >= 1000000) return `$${(n / 1000000).toFixed(2)}M`;
  return `$${Math.round(n / 1000)}K`;
}
function fact(label, value) { return `<div class="fact"><div class="factLabel">${label}</div><div class="factValue">${fmt(value)}</div></div>`; }

tabButtons.forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    tabButtons.forEach(b => b.classList.toggle('active', b === btn));
    historyView.classList.toggle('hidden', target !== 'history');
    historyView.classList.toggle('active', target === 'history');
    agentPricingView.classList.toggle('hidden', target !== 'agent');
    agentPricingView.classList.toggle('active', target === 'agent');
    setTimeout(() => map.invalidateSize(), 50);
  });
});

function renderAgentComps() {
  if (!agentComps.length) {
    agentCompChecks.innerHTML = 'Run AVM to see suggested houses.';
    return;
  }
  agentCompChecks.innerHTML = agentComps.map((c, i) => `
    <label class="agentCheck">
      <input type="checkbox" class="agentCompSelect" data-price="${c.estimated_price || ''}" ${i < 2 ? 'checked' : ''}>
      <div class="agentCheckText">${fmt(c.address)}<span>${compactMoney(c.estimated_price)} estimate · ${fmt(c.house_size)} sqft · ${fmt(c.bedrooms)} bd/${fmt(c.bathrooms)} ba</span></div>
      <button type="button" class="miniRemove" data-comp-index="${i}">-</button>
    </label>`).join('');
  document.querySelectorAll('[data-comp-index]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      agentComps.splice(Number(btn.dataset.compIndex), 1);
      renderAgentComps();
      showCompMarkers(agentComps);
    });
  });
}

function updateAgentPricing(data) {
  if (!data || !data.estimate) return;
  const e = data.estimate;
  agentComps = (data.similar_houses || []).slice(0, 3);
  agentAddressInput.value = e.address || addressInput.value;
  agentAvmValue.textContent = compactMoney(e.estimated_price);
  renderAgentComps();
  renderAdjustments();
  blendedTable.classList.add('hidden');
  blendedTable.innerHTML = '';
}

function renderAdjustments() {
  if (!agentAdjustments.length) {
    adjustmentList.textContent = 'No adjustments yet.';
    return;
  }
  adjustmentList.innerHTML = agentAdjustments.map((a, i) => `
    <div class="adjustItem"><span>${fmt(a.label)}</span><strong class="${a.value >= 0 ? 'plus' : 'minus'}">${a.value >= 0 ? '+' : ''}${money(a.value)}</strong><button type="button" class="miniRemove" data-adjust-index="${i}">-</button></div>`).join('');
  document.querySelectorAll('[data-adjust-index]').forEach(btn => {
    btn.addEventListener('click', () => {
      agentAdjustments.splice(Number(btn.dataset.adjustIndex), 1);
      renderAdjustments();
    });
  });
}

function generateBlendedEstimate() {
  if (!lastEstimate || !lastEstimate.estimate) return;
  const avm = Number(lastEstimate.estimate.estimated_price);
  const selected = Array.from(document.querySelectorAll('.agentCompSelect:checked'))
    .map(x => Number(x.dataset.price))
    .filter(Number.isFinite);
  const compEstimate = selected.length ? selected.reduce((a, b) => a + b, 0) / selected.length : NaN;
  const blendedBase = Number.isFinite(compEstimate) ? (avm * 0.65 + compEstimate * 0.35) : avm;
  const adjustmentTotal = agentAdjustments.reduce((sum, a) => sum + Number(a.value || 0), 0);
  const finalEstimate = blendedBase + adjustmentTotal;
  blendedTable.innerHTML = `
    <div class="blendRow"><span>AVM</span><strong>${compactMoney(avm)}</strong></div>
    <div class="blendRow"><span>Agent comps</span><strong>${Number.isFinite(compEstimate) ? compactMoney(compEstimate) : 'No comps selected'}</strong></div>
    <div class="blendRow"><span>Adjustments</span><strong>${adjustmentTotal >= 0 ? '+' : ''}${money(adjustmentTotal)}</strong></div>
    <div class="blendRow final"><span>Final blended</span><strong>${compactMoney(finalEstimate)}</strong></div>`;
  blendedTable.classList.remove('hidden');
}

function showCompMarkers(comps) {
  compLayer.clearLayers();
  (comps || []).slice(0, 5).forEach((c, i) => {
    if (!c.lat || !c.lon) return;
    const marker = L.circleMarker([c.lat, c.lon], {
      radius: 10,
      color: '#ffffff',
      weight: 3,
      fillColor: '#f59e0b',
      fillOpacity: 0.92
    }).addTo(compLayer);
    marker.bindTooltip(`${i + 1}. ${c.address || 'Comparable'}`);
    marker.on('click', () => {
      addressInput.value = c.address || '';
      highlightProperty(c, true);
      if (c.address) runEstimate();
    });
  });
}

async function loadModels() {
  const res = await fetch('/api/price-models');
  const data = await res.json();
  modelInput.innerHTML = '';
  (data.models || ['ridge_baseline']).forEach(m => {
    const opt = document.createElement('option');
    opt.value = m;
    opt.textContent = m;
    modelInput.appendChild(opt);
  });
}

function highlightProperty(p, keepZoom = false) {
  if (selectedMarker) map.removeLayer(selectedMarker);
  if (!p || !p.lat || !p.lon) return;
  selectedMarker = L.circleMarker([p.lat, p.lon], {
    radius: 15,
    color: '#ffffff',
    weight: 4,
    fillColor: '#2563eb',
    fillOpacity: 0.98
  }).addTo(map);
  selectedMarker.bindTooltip(p.address || 'Active house').openTooltip();
  if (!keepZoom) map.setView([p.lat, p.lon], 16);
}

async function selectNearestFromLatLon(lat, lon) {
  setStatus('Finding nearest property.');
  const res = await fetch(`/api/price-nearest?lat=${lat}&lon=${lon}`);
  const p = await res.json();
  if (!res.ok) throw new Error(p.error || 'No nearby property found');
  addressInput.value = p.address || '';
  selectedAddress.textContent = p.address || '';
  highlightProperty(p);
  if (p.address) await runEstimate();
}

async function fetchEstimate(address) {
  const res = await fetch('/api/price-estimate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address, year: Number(yearInput.value), month: Number(monthInput.value), model: modelInput.value })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Estimate failed');
  return data;
}

async function addAgentCompFromAddress(address) {
  if (!address) return;
  const data = await fetchEstimate(address);
  const f = data.facts;
  if (agentComps.some(c => String(c.address).toLowerCase() === String(data.estimate.address).toLowerCase())) {
    setStatus('That comp is already in the list.');
    return;
  }
  agentComps.push({
    address: data.estimate.address,
    estimated_price: data.estimate.estimated_price,
    house_size: f.house_size,
    bedrooms: f.bedrooms,
    bathrooms: f.bathrooms,
    lat: f.lat,
    lon: f.lon
  });
  renderAgentComps();
  showCompMarkers(agentComps);
}

function parseAdjustmentText(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const match = raw.match(/([+-]?\s*\$?\s*[\d,]+(?:\.\d+)?)\s*$/);
  if (!match) return null;
  const value = Number(match[1].replace(/[$,\s]/g, ''));
  if (!Number.isFinite(value)) return null;
  let label = raw.slice(0, match.index).trim();
  if (!label) label = value >= 0 ? 'Agent positive adjustment' : 'Agent negative adjustment';
  return { label, value };
}

async function runEstimate(addressOverride = null) {
  const address = (addressOverride || addressInput.value).trim();
  if (!address) { setStatus('Enter an address or tap the map.'); return; }
  setStatus('Estimating.');
  estimateBtn.disabled = true;
  try {
    const data = await fetchEstimate(address);
    lastEstimate = data;
    const e = data.estimate;
    const f = data.facts;
    addressInput.value = e.address || address;
    selectedAddress.textContent = e.address;
    priceValue.textContent = e.estimated_price_display;
    priceRange.textContent = `${e.low_estimate_display} - ${e.high_estimate_display}`;
    modelUsed.textContent = `Model: ${e.model_name} · ${String(e.valuation_month).padStart(2,'0')}/${e.valuation_year}`;
    quickFacts.innerHTML = [
      fact('Beds / Baths', `${fmt(f.bedrooms)} / ${fmt(f.bathrooms)}`),
      fact('House Size', f.house_size ? `${Number(f.house_size).toLocaleString()} sqft` : '—'),
      fact('Lot Size', f.lot_size ? `${Number(f.lot_size).toLocaleString()} sqft` : '—'),
      fact('Built', f.yr_built),
    ].join('');
    estimateCard.classList.remove('hidden');
    reportBtn.disabled = false;
    highlightProperty({ lat: f.lat, lon: f.lon, address: e.address }, true);
    showCompMarkers(data.similar_houses);
    updateAgentPricing(data);
    setStatus('Estimate ready. Blue marker is the active house; orange markers are similar houses.');
  } catch (err) {
    setStatus(err.message);
  } finally {
    estimateBtn.disabled = false;
  }
}

estimateBtn.addEventListener('click', () => runEstimate());
agentRunBtn.addEventListener('click', () => {
  const address = agentAddressInput.value.trim();
  if (address) runEstimate(address);
});
agentAddressInput.addEventListener('keydown', e => { if (e.key === 'Enter') agentRunBtn.click(); });
agentAddCompBtn.addEventListener('click', async () => {
  const address = agentAddCompInput.value.trim();
  if (!address) return;
  try {
    await addAgentCompFromAddress(address);
    agentAddCompInput.value = '';
  } catch (err) {
    setStatus(err.message);
  }
});
agentAddCompInput.addEventListener('keydown', e => { if (e.key === 'Enter') agentAddCompBtn.click(); });
addAdjustmentBtn.addEventListener('click', () => {
  const parsed = parseAdjustmentText(adjustTextInput.value);
  if (!parsed) {
    setStatus('Use a format like +6000, -2000, or New driveway +5000.');
    return;
  }
  agentAdjustments.push(parsed);
  adjustTextInput.value = '';
  renderAdjustments();
});
adjustTextInput.addEventListener('keydown', e => { if (e.key === 'Enter') addAdjustmentBtn.click(); });
blendEstimateBtn.addEventListener('click', generateBlendedEstimate);
addressInput.addEventListener('keydown', e => { if (e.key === 'Enter') runEstimate(); });
map.on('click', async e => {
  try {
    const res = await fetch(`/api/price-nearest?lat=${e.latlng.lat}&lon=${e.latlng.lng}`);
    const p = await res.json();
    if (!res.ok) throw new Error(p.error || 'No nearby property found');
    const agentActive = agentPricingView.classList.contains('active');
    if (agentActive) {
      await addAgentCompFromAddress(p.address);
      highlightProperty(p, true);
      setStatus('Added map-selected house as an agent comp.');
    } else {
      await selectNearestFromLatLon(e.latlng.lat, e.latlng.lng);
    }
  } catch (err) {
    setStatus(err.message);
  }
});

gpsBtn.addEventListener('click', () => {
  if (!navigator.geolocation) { setStatus('GPS is not available in this browser.'); return; }
  setStatus('Finding your location.');
  navigator.geolocation.getCurrentPosition(
    pos => selectNearestFromLatLon(pos.coords.latitude, pos.coords.longitude).catch(err => setStatus(err.message)),
    () => setStatus('Could not access GPS location.')
  );
});

reportBtn.addEventListener('click', () => {
  if (!lastEstimate) return;
  const params = new URLSearchParams({
    address: addressInput.value.trim(),
    year: yearInput.value,
    month: monthInput.value,
    model: modelInput.value
  });
  window.location.href = `/report?${params.toString()}`;
});

loadModels().then(() => {
  const params = new URLSearchParams(window.location.search);
  const qAddress = params.get('address');
  if (params.get('year')) yearInput.value = params.get('year');
  if (params.get('month')) monthInput.value = params.get('month');
  if (params.get('model')) modelInput.value = params.get('model');
  if (qAddress) {
    addressInput.value = qAddress;
    runEstimate();
  } else {
    setStatus('');
  }
}).catch(err => setStatus(err.message));
