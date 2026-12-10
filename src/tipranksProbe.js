'use strict';

// Test van de TipRanks-endpoints die FMP sinds juli 2026 aanbiedt.
// Vraagt per endpoint een paar VS- en Europese namen op en bewaart een samenvatting
// (aantal rijen, velden, vroegste/laatste datum, voorbeeldrijen) in probe_results.
// Draait eenmaal kort na het opstarten als er nog geen run van vandaag is.
const db = require('./db');
const fmp = require('./lib/fmp');

const US = ['AAPL', 'NVDA', 'KO'];
const EU = ['ASML.AS', 'ASML', 'ADYEN.AS', 'INGA.AS', 'SAP.DE', 'SIE.DE', 'MC.PA', 'SHEL.L', 'AZN.L', 'KBC.BR'];

const DATE_RE = /^\d{4}-\d{2}-\d{2}/;

function summarize(data) {
  const rows = Array.isArray(data) ? data : data && typeof data === 'object' ? (Array.isArray(data.data) ? data.data : [data]) : [];
  let min = null;
  let max = null;
  const keys = new Set();
  const tally = {};
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    for (const [k, v] of Object.entries(r)) {
      keys.add(k);
      if (typeof v === 'string' && DATE_RE.test(v) && /date/i.test(k)) {
        const d = v.slice(0, 10);
        if (!min || d < min) min = d;
        if (!max || d > max) max = d;
      }
      if (/currency|country|exchange/i.test(k) && typeof v === 'string') {
        tally[k] = tally[k] || {};
        tally[k][v] = (tally[k][v] || 0) + 1;
      }
    }
  }
  const named = rows.filter((r) => r && (r.analystName || r.analyst || r.name)).length;
  return { count: rows.length, keys: [...keys], min, max, named, tally, sample: rows.slice(0, 3) };
}

async function call(path, params) {
  try {
    const data = await fmp.request(path, params, { ttl: 0, retries: 1 });
    return { path, params, ok: true, ...summarize(data) };
  } catch (err) {
    return { path, params, ok: false, error: String(err.message).slice(0, 300) };
  }
}

async function runTipranksProbe() {
  const results = [];
  for (const s of [...US, ...EU]) {
    results.push(await call('tipranks-pit-symbol', { symbol: s }));
    results.push(await call('tipranks-pit-symbol', { symbol: s, nonadjusted: 'true' }));
    results.push(await call('tipranks-symbol-summary', { symbol: s }));
  }
  // Zoeken: historie en paginering (AAPL), het FMP-gat mrt 2023-feb 2024, en EU.
  for (let page = 0; page < 6; page++) results.push(await call('tipranks-search', { symbol: 'AAPL', page, limit: 1000 }));
  results.push(await call('tipranks-search', { symbol: 'AAPL', from: '2023-06-01', to: '2023-09-30' }));
  results.push(await call('tipranks-search', { symbol: 'NVDA', from: '2015-01-01', to: '2018-12-31' }));
  results.push(await call('tipranks-search', { symbol: 'ASML.AS' }));
  results.push(await call('tipranks-search', { symbol: 'SAP.DE' }));
  results.push(await call('tipranks-search', { symbol: 'SHEL.L' }));
  results.push(await call('tipranks-search', { from: '2026-12-01', to: '2026-12-09' }));
  results.push(await call('tipranks-analysts', {}));
  results.push(await call('tipranks-analysts', { page: 1 }));
  results.push(await call('tipranks-firm-summary', { firmName: 'Morgan Stanley' }));
  results.push(await call('tipranks-firm-summary', { firmName: 'ING' }));
  results.push(await call('tipranks-firm-summary', { firmName: 'Kepler Cheuvreux' }));
  results.push(await call('tipranks-firm-summary', { firmName: 'ABN AMRO' }));

  // Analist uit de eerste AAPL-rij: samenvatting en point-in-time per analist.
  const withUid = results.find((r) => r.ok && r.sample && r.sample.find((x) => x && x.expertUID));
  if (withUid) {
    const uid = withUid.sample.find((x) => x.expertUID).expertUID;
    results.push(await call('tipranks-analyst-summary', { expertUID: uid }));
    results.push(await call('tipranks-pit-analyst', { expertUID: uid }));
  }

  await db.query('INSERT INTO probe_results (name, result) VALUES ($1, $2)', ['tipranks', JSON.stringify(results)]);
  return { calls: results.length, ok: results.filter((r) => r.ok).length };
}

async function maybeRunTipranksProbe() {
  const recent = await db.one(`SELECT 1 FROM probe_results WHERE name = 'tipranks' AND ran_at > now() - interval '20 hours'`);
  if (recent) return { skipped: true };
  return runTipranksProbe();
}

module.exports = { runTipranksProbe, maybeRunTipranksProbe };
