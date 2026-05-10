const content = document.getElementById('reportContent');
const params = new URLSearchParams(window.location.search);
const payload = {
  address: params.get('address'),
  year: Number(params.get('year')),
  month: Number(params.get('month')),
  model: params.get('model')
};
function fmt(v){ return v === null || v === undefined || v === '' ? '—' : v; }
function row(label,value){ return `<div class="kv"><span>${label}</span><span>${fmt(value)}</span></div>`; }
function compCard(c){
  const q = new URLSearchParams({address:c.address || '', year:payload.year, month:payload.month, model:payload.model || ''});
  return `<a class="compReportCard" href="/?${q.toString()}">
    <div class="compAddr">${c.address || 'Comparable'}</div>
    <div class="compPrice">${c.estimated_price_display || 'Estimate N/A'}</div>
    <div class="compMeta">${c.house_size || '—'} sqft · ${c.bedrooms || '—'} bd/${c.bathrooms || '—'} ba${c.distance_mi !== null ? ' · ' + c.distance_mi + ' mi' : ''}</div>
  </a>`;
}
async function loadReport(){
  try{
    const res = await fetch('/api/price-estimate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const data = await res.json();
    if(!res.ok) throw new Error(data.error || 'Report failed');
    const e = data.estimate, f = data.facts, s = data.source_record;
    content.innerHTML = `
      <section class="reportHero">
        <h2>${e.address}</h2>
        <div class="reportPrice">${e.estimated_price_display}</div>
        <div class="reportRange">Estimated range: <strong>${e.low_estimate_display} - ${e.high_estimate_display}</strong></div>
      </section>

      <section class="reportCard">
        <div class="reportSectionTitle">Property Facts</div>
        <div class="factGridReport">
          <div><label>Bedrooms</label><strong>${fmt(f.bedrooms)}</strong></div>
          <div><label>Bathrooms</label><strong>${fmt(f.bathrooms)}</strong></div>
          <div><label>House Size</label><strong>${f.house_size ? Number(f.house_size).toLocaleString() + ' sqft' : '—'}</strong></div>
          <div><label>Lot Size</label><strong>${f.lot_size ? Number(f.lot_size).toLocaleString() + ' sqft' : '—'}</strong></div>
          <div><label>Year Built</label><strong>${fmt(f.yr_built)}</strong></div>
          <div><label>Parcel ID</label><strong>${fmt(e.parcelid)}</strong></div>
        </div>
      </section>

      <section class="reportCard">
        <div class="reportSectionTitle">Property Context</div>
        ${row('Condition', f.condition)}
        ${row('View', f.view)}
        ${row('Water Frontage', f.water_frontage)}
        ${row('Zone', s.zonecd || s.zonedsc)}
        ${row('Permit Count', s.permit_count)}
        ${row('Last Sale Amount', s.sale_amount ? '$' + Number(s.sale_amount).toLocaleString() : '—')}
        ${row('Last Sold Date', s.sold_date)}
      </section>

      <section class="reportCard">
        <div class="reportSectionTitle">Similar Houses</div>
        <div class="compReportGrid">
          ${(data.similar_houses || []).slice(0,3).map(c => compCard(c)).join('') || '<div class="emptyComps">No comparable homes available.</div>'}
        </div>
      </section>

      <section class="reportCard disclaimerCard">
        This report is based on AI model analysis using Mercer Island property, permit, spatial, and sale-history data. It is not an appraisal. Similar-house values are estimated by the selected model for the same valuation month/year; last known sales are not used as the displayed comp value.
      </section>`;
  }catch(err){
    content.innerHTML = `<section class="reportCard"><h2>Could not load report</h2><p>${err.message}</p></section>`;
  }
}
loadReport();
