'use strict';

// Bronnentelling: hoeveel Euronext-fondsen en Nasdaq 100-namen hebben adviezen met
// koersdoel in openbare bankbronnen? Alleen meten, niets tonen.
// Bronnen: Deutsche Bank MAR-PDF, Deutsche Bank Research per bedrijf, UBS per bedrijf.
// Resultaat in probe_results ('bronnen').
const db = require('./db');
const fmp = require('./lib/fmp');
const { fetchDeutscheRows, get, strip } = require('./bankProbe');

// Euronext-beurzen zoals FMP ze noemt, met RIC-achtervoegsel.
const EXCHANGES = [
  { ex: 'AMS', name: 'Amsterdam', ric: '.AS' },
  { ex: 'BRU', name: 'Brussel', ric: '.BR' },
  { ex: 'PAR', name: 'Parijs', ric: '.PA' },
  { ex: 'LIS', name: 'Lissabon', ric: '.LS' },
  { ex: 'MIL', name: 'Milaan', ric: '.MI' },
  { ex: 'OSL', name: 'Oslo', ric: '.OL' },
  { ex: 'ISE', name: 'Dublin', ric: '.I' },
];
const MIN_CAP = 100e6;
const DBR = 'https://research.db.com/Research/Disclosures/Company?ric=';
const UBS = 'https://research.ibb.ubs.com/openaccess/compliance/';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pool(items, size, fn) {
  let i = 0;
  const workers = Array.from({ length: size }, async () => {
    while (i < items.length) {
      const item = items[i++];
      try { await fn(item); } catch { /* volgende */ }
      await sleep(300);
    }
  });
  await Promise.all(workers);
}

const STOP = new Set(['nv', 'sa', 'se', 'plc', 'ag', 'spa', 'asa', 'ab', 'oyj', 'holding', 'holdings', 'group', 'groep', 'groupe', 'the', 'co', 'company', 'corp', 'corporation', 'inc', 'ltd', 'limited', 'class', 'a', 'b', 'ord', 'shs', 'cl', 'adr', 'and', 'et', 'cie', 'de', 'sca', 'nyrt', 'international', 'n', 'v', 's', 'koninklijke', 'royal']);
function normName(name) {
  return String(name || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[*.,()'’]/g, ' ').replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w)).join(' ');
}

// Universum: Euronext-aandelen vanaf 100 mln marktwaarde plus de Nasdaq 100, met ISIN.
async function universe(out) {
  const list = [];
  for (const e of EXCHANGES) {
    let rows = [];
    try {
      rows = await fmp.request('company-screener', { exchange: e.ex, isEtf: false, isFund: false, isActivelyTrading: true, marketCapMoreThan: MIN_CAP, limit: 5000 }, { ttl: 0, retries: 1 });
    } catch (err) { out.errors.push(`screener ${e.ex}: ${err.message}`); }
    rows = (Array.isArray(rows) ? rows : []).filter((r) => r && r.symbol);
    out.universe[e.name] = rows.length;
    for (const r of rows) list.push({ symbol: r.symbol, name: r.companyName, group: e.name, ric: e.ric, cap: r.marketCap });
  }
  const ndx = await db.many(`SELECT symbol, name FROM index_members WHERE index_key = 'nasdaq100'`);
  out.universe['Nasdaq 100'] = ndx.length;
  for (const r of ndx) list.push({ symbol: r.symbol, name: r.name, group: 'Nasdaq 100', ric: null });
  // ISIN en nette naam uit het profiel.
  await pool(list, 4, async (s) => {
    const p = await fmp.profile(s.symbol);
    if (p) { s.isin = p.isin || null; s.name = p.companyName || s.name; }
  });
  return list;
}

function tally(list, pred) {
  const t = {};
  for (const s of list) if (pred(s)) t[s.group] = (t[s.group] || 0) + 1;
  return t;
}

async function countDeutschePdf(list, out) {
  const res = { source: 'Deutsche Bank MAR-PDF' };
  try {
    const { pages, rows } = await fetchDeutscheRows();
    const byIsin = new Map();
    for (const r of rows) {
      if (!byIsin.has(r.isin)) byIsin.set(r.isin, []);
      byIsin.get(r.isin).push(r);
    }
    for (const s of list) s.dbPdf = s.isin && byIsin.has(s.isin) ? byIsin.get(s.isin).filter((r) => r.target).length : 0;
    Object.assign(res, {
      pages, rows: rows.length, withTarget: rows.filter((r) => r.target).length,
      withAnalyst: rows.filter((r) => r.analyst).length, companies: byIsin.size,
      fondsen: tally(list, (s) => s.dbPdf > 0),
      adviezen: list.reduce((a, s) => ((a[s.group] = (a[s.group] || 0) + s.dbPdf), a), {}),
      sample: rows.filter((r) => /^(NL|BE)/.test(r.isin) && r.target).slice(0, 25),
      unparsed: rows.filter((r) => !r.target).slice(0, 10),
    });
  } catch (err) { res.error = String(err.message).slice(0, 300); }
  out.sources.push(res);
}

const RIC_FIX = { 'PHIA.AS': 'PHG.AS', 'SHELL.AS': 'SHEL.AS', 'HEIA.AS': 'HEIN.AS', 'UNA.AS': 'ULVR.L', 'AD.AS': 'AD.AS' };
function ricFor(s) {
  if (s.group === 'Nasdaq 100') return [`${s.symbol}.OQ`, `${s.symbol}.O`];
  const base = s.symbol.replace(/\.[A-Z]+$/, '');
  const ric = `${base}${s.ric}`;
  return [RIC_FIX[s.symbol] || ric];
}

async function countDbResearch(list, out) {
  const res = { source: 'Deutsche Bank Research per bedrijf', sample: [] };
  await pool(list, 2, async (s) => {
    for (const ric of ricFor(s)) {
      const r = await get(DBR + encodeURIComponent(ric));
      if (r.status !== 200) continue;
      const text = strip(r.body);
      const tp = text.match(/Target Price[^0-9]{0,40}([\d.,]+)\s*([A-Z]{3})/i);
      const rating = text.match(/Rating for\s+([A-Za-z ]+?)\s+[a-z ]*as of\s+(\d{4}-[A-Za-z]{3}-\d{1,2})/);
      if (tp) {
        s.dbr = { ric, target: tp[1], ccy: tp[2], rating: rating ? rating[1] : null, date: rating ? rating[2] : null };
        if (res.sample.length < 30) res.sample.push({ symbol: s.symbol, name: s.name, ...s.dbr });
        return;
      }
    }
  });
  res.fondsen = tally(list, (s) => s.dbr);
  out.sources.push(res);
}

async function countUbs(list, out) {
  const res = { source: 'UBS per bedrijf', sample: [] };
  try {
    const entries = [];
    for (const letter of [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '9']) {
      const r = await get(`${UBS}browse${letter}_new.html`);
      for (const m of r.body.matchAll(/<a[^>]+href=["']([A-Za-z0-9]+_\d+_new\.html)["'][^>]*>([^<]+)<\/a>/g)) {
        entries.push({ href: m[1], name: m[2].trim(), covered: m[2].includes('*'), key: normName(m[2]) });
      }
      await sleep(300);
    }
    res.indexEntries = entries.length;
    res.covered = entries.filter((e) => e.covered).length;
    const byKey = new Map();
    for (const e of entries) if (!byKey.has(e.key)) byKey.set(e.key, e);
    const matched = list.filter((s) => byKey.has(normName(s.name)));
    res.nameMatches = tally(matched, () => true);
    await pool(matched, 2, async (s) => {
      const e = byKey.get(normName(s.name));
      const r = await get(UBS + e.href);
      const text = strip(r.body);
      const rows = [...text.matchAll(/(\d{4}-\d{2}-\d{2})\s+([\d.,]+)\s+([\d.,]+)\s+(Buy|Neutral|Sell|Not Rated|Suspended|Restricted|No Rating)/gi)];
      s.ubs = { href: e.href, rows: rows.length, last: rows.length ? rows[rows.length - 1].slice(1, 5) : null };
      if (res.sample.length < 30) res.sample.push({ symbol: s.symbol, name: s.name, ubsName: e.name, rows: rows.length, last: s.ubs.last, snippet: rows.length ? null : text.slice(0, 600) });
    });
    res.fondsen = tally(list, (s) => s.ubs && s.ubs.rows > 0);
    res.adviezen = list.reduce((a, s) => ((a[s.group] = (a[s.group] || 0) + ((s.ubs && s.ubs.rows) || 0)), a), {});
    res.recent = tally(list, (s) => s.ubs && s.ubs.last && s.ubs.last[0] >= '2026-06-01');
  } catch (err) { res.error = String(err.message).slice(0, 300); }
  out.sources.push(res);
}

async function runSourceCount() {
  const out = { started: new Date().toISOString(), universe: {}, sources: [], errors: [] };
  const list = await universe(out);
  out.withIsin = tally(list, (s) => s.isin);
  await countDeutschePdf(list, out);
  await countDbResearch(list, out);
  await countUbs(list, out);
  out.anySource = tally(list, (s) => s.dbPdf > 0 || s.dbr || (s.ubs && s.ubs.rows > 0));
  out.perStock = list.map((s) => ({ s: s.symbol, g: s.group, n: s.name, cap: s.cap, pdf: s.dbPdf || 0, dbr: s.dbr ? 1 : 0, ubs: s.ubs ? s.ubs.rows : 0 }));
  out.finished = new Date().toISOString();
  await db.query('INSERT INTO probe_results (name, result) VALUES ($1, $2)', ['bronnen', JSON.stringify(out)]);
  return { stocks: list.length, any: out.anySource };
}

async function maybeRunSourceCount() {
  const recent = await db.one(`SELECT 1 FROM probe_results WHERE name = 'bronnen' AND ran_at > now() - interval '20 hours'`);
  if (recent) return { skipped: true };
  return runSourceCount();
}

module.exports = { runSourceCount, maybeRunSourceCount, normName };
