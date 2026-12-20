'use strict';

// Proefpagina Finnhub (/finnhub): haalt per ticker alle datasets uit het proefabonnement op,
// zodat we kunnen beoordelen wat Finnhub biedt naast FMP. Alleen server-side; de sleutel
// (FINNHUB_API_KEY) gaat als header mee en komt nooit in de HTML of in foutmeldingen.
const { TtlCache } = require('./cache');

const BASE = 'https://finnhub.io/api/v1';
const cache = new TtlCache(50);
const TTL = 15 * 60 * 1000;

// Tickers die het proefaccount mag opvragen.
const SYMBOLS = ['TSLA', 'AAPL', 'MSFT', 'NVDA', 'WMT', 'IBM', 'F', 'PFE', 'SPY', 'IVV', 'AVUV', 'BMW.DE', 'SAP.DE', 'AC.PA', 'MC.PA', 'WISE.L', 'BARC.L'];
const ETFS = new Set(['SPY', 'IVV', 'AVUV']);

const key = () => process.env.FINNHUB_API_KEY || '';

const day = (d) => d.toISOString().slice(0, 10);
const yearsAgo = (n) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - n); return d; };
const daysFrom = (n) => new Date(Date.now() + n * 86400000);

// De catalogus: groep, titel, pad en parameters. `dataset` verwijst naar de regel uit het aanbod.
function catalog(symbol) {
  const s = symbol;
  const region = /\.(DE|PA|L|AS|BR|MI|MC|SW)$/.test(s) ? 'EU' : 'NA';
  const t30 = { from: day(yearsAgo(30)), to: day(new Date()) };
  return [
    // Bedrijf
    { group: 'Bedrijf', id: 'profile2', title: 'Bedrijfsprofiel', dataset: 'Company profile', path: 'stock/profile2', params: { symbol: s } },
    { group: 'Bedrijf', id: 'profile', title: 'Bedrijfsprofiel (uitgebreid)', dataset: 'Company profile', path: 'stock/profile', params: { symbol: s } },
    { group: 'Bedrijf', id: 'executive', title: 'Bestuurders', dataset: 'Executives', path: 'stock/executive', params: { symbol: s } },
    { group: 'Bedrijf', id: 'peers', title: 'Vergelijkbare bedrijven', dataset: 'Peers', path: 'stock/peers', params: { symbol: s } },
    { group: 'Bedrijf', id: 'revbreak', title: 'Omzet per segment', dataset: 'Revenue breakdown & KPIs', path: 'stock/revenue-breakdown', params: { symbol: s } },
    { group: 'Bedrijf', id: 'revbreak2', title: 'Omzet per segment en KPI\'s', dataset: 'Revenue breakdown & KPIs', path: 'stock/revenue-breakdown2', params: { symbol: s } },
    { group: 'Bedrijf', id: 'sector', title: 'Sectorcijfers', dataset: 'Sector metrics', path: 'sector/metrics', params: { region } },

    // Fundamentele cijfers
    { group: 'Fundamentele cijfers', id: 'metric', title: 'Kerncijfers en ratio\'s', dataset: 'Basic financials', path: 'stock/metric', params: { symbol: s, metric: 'all' } },
    { group: 'Fundamentele cijfers', id: 'fin_ic', title: 'Winst-en-verliesrekening (jaar)', dataset: 'Financials: 30 years', path: 'stock/financials', params: { symbol: s, statement: 'ic', freq: 'annual' } },
    { group: 'Fundamentele cijfers', id: 'fin_bs', title: 'Balans (jaar)', dataset: 'Financials: 30 years', path: 'stock/financials', params: { symbol: s, statement: 'bs', freq: 'annual' } },
    { group: 'Fundamentele cijfers', id: 'fin_cf', title: 'Kasstroom (jaar)', dataset: 'Financials: 30 years', path: 'stock/financials', params: { symbol: s, statement: 'cf', freq: 'annual' } },
    { group: 'Fundamentele cijfers', id: 'fin_icq', title: 'Winst-en-verliesrekening (kwartaal)', dataset: 'Financials: 30 years', path: 'stock/financials', params: { symbol: s, statement: 'ic', freq: 'quarterly' } },
    { group: 'Fundamentele cijfers', id: 'fin_rep', title: 'Cijfers zoals gerapporteerd (SEC)', dataset: 'Financials: 30 years', path: 'stock/financials-reported', params: { symbol: s, freq: 'annual' } },
    { group: 'Fundamentele cijfers', id: 'eqs', title: 'Earnings quality score', dataset: 'Earnings quality score', path: 'stock/earnings-quality-score', params: { symbol: s, freq: 'annual' } },
    { group: 'Fundamentele cijfers', id: 'dividend', title: 'Dividenden', dataset: 'Dividends', path: 'stock/dividend', params: { symbol: s, ...t30 } },
    { group: 'Fundamentele cijfers', id: 'dividend2', title: 'Dividend (basis)', dataset: 'Dividends', path: 'stock/dividend2', params: { symbol: s } },
    { group: 'Fundamentele cijfers', id: 'mcap', title: 'Historische beurswaarde', dataset: 'Basic financials', path: 'stock/historical-market-cap', params: { symbol: s, ...t30 } },
    { group: 'Fundamentele cijfers', id: 'pricemetric', title: 'Koerskengetallen', dataset: 'Price metrics', path: 'stock/price-metric', params: { symbol: s } },

    // Eigendom en insiders
    { group: 'Eigendom en insiders', id: 'ownership', title: 'Grootaandeelhouders', dataset: 'Ownership/Insiders', path: 'stock/ownership', params: { symbol: s, limit: 50 } },
    { group: 'Eigendom en insiders', id: 'fundown', title: 'Fondsen met een belang', dataset: 'Ownership/Insiders', path: 'stock/fund-ownership', params: { symbol: s, limit: 50 } },
    { group: 'Eigendom en insiders', id: 'insiders', title: 'Insidertransacties', dataset: 'Ownership/Insiders', path: 'stock/insider-transactions', params: { symbol: s } },
    { group: 'Eigendom en insiders', id: 'insent', title: 'Insidersentiment (MSPR)', dataset: 'Ownership/Insiders', path: 'stock/insider-sentiment', params: { symbol: s, from: day(yearsAgo(20)), to: day(new Date()) } },

    // Nieuws en documenten
    { group: 'Nieuws en documenten', id: 'news', title: 'Bedrijfsnieuws (30 dagen)', dataset: 'Company news & Press Releases', path: 'company-news', params: { symbol: s, from: day(daysFrom(-30)), to: day(new Date()) } },
    { group: 'Nieuws en documenten', id: 'press', title: 'Persberichten', dataset: 'Company news & Press Releases', path: 'press-releases', params: { symbol: s } },
    { group: 'Nieuws en documenten', id: 'filings', title: 'SEC-filings', dataset: 'SEC Filings', path: 'stock/filings', params: { symbol: s } },

    // Analisten
    { group: 'Analisten', id: 'reco', title: 'Adviestrend', dataset: 'Recommendation trends', path: 'stock/recommendation', params: { symbol: s } },
    { group: 'Analisten', id: 'pt', title: 'Koersdoel (consensus)', dataset: 'Price target / Historical Target', path: 'stock/price-target', params: { symbol: s } },
    { group: 'Analisten', id: 'pt_hist', title: 'Koersdoel door de tijd', dataset: 'Price target / Historical Target', path: 'stock/historical-price-target', params: { symbol: s } },
    { group: 'Analisten', id: 'updown', title: 'Up- en downgrades', dataset: 'Upgrade/Downgrade', path: 'stock/upgrade-downgrade', params: { symbol: s, from: day(yearsAgo(30)), to: day(new Date()) } },
    { group: 'Analisten', id: 'eps_a', title: 'Winstverwachting per aandeel (jaar)', dataset: 'Estimates', path: 'stock/eps-estimate', params: { symbol: s, freq: 'annual' } },
    { group: 'Analisten', id: 'eps_q', title: 'Winstverwachting per aandeel (kwartaal)', dataset: 'Estimates', path: 'stock/eps-estimate', params: { symbol: s, freq: 'quarterly' } },
    { group: 'Analisten', id: 'rev_a', title: 'Omzetverwachting (jaar)', dataset: 'Estimates', path: 'stock/revenue-estimate', params: { symbol: s, freq: 'annual' } },
    { group: 'Analisten', id: 'ebitda_a', title: 'EBITDA-verwachting (jaar)', dataset: 'Estimates', path: 'stock/ebitda-estimate', params: { symbol: s, freq: 'annual' } },
    { group: 'Analisten', id: 'ebit_a', title: 'EBIT-verwachting (jaar)', dataset: 'Estimates', path: 'stock/ebit-estimate', params: { symbol: s, freq: 'annual' } },
    { group: 'Analisten', id: 'surprise', title: 'Winstverrassingen', dataset: 'Estimates', path: 'stock/earnings', params: { symbol: s, limit: 200 } },
    { group: 'Analisten', id: 'cal', title: 'Cijferkalender', dataset: 'Earnings calendar', path: 'calendar/earnings', params: { symbol: s, from: day(yearsAgo(5)), to: day(daysFrom(365)) } },

    // Koers
    { group: 'Koers', id: 'quote', title: 'Koers nu', dataset: 'Quote', path: 'quote', params: { symbol: s } },
    { group: 'Koers', id: 'candle', title: 'Dagkoersen (OHLC)', dataset: 'OHLC', path: 'stock/candle', params: { symbol: s, resolution: 'D', from: Math.floor(yearsAgo(30) / 1000), to: Math.floor(Date.now() / 1000) } },
    { group: 'Koers', id: 'split', title: 'Aandelensplitsingen', dataset: 'Splits', path: 'stock/split', params: { symbol: s, ...t30 } },
    // Opties (alleen VS): bestaat /stock/option-chain nog in dit abonnement en hoe vertraagd is het?
    ...(region === 'NA' && !ETFS.has(s) ? [
      { group: 'Opties', id: 'optchain', title: 'Optieketen (VS)', dataset: 'Option chain', path: 'stock/option-chain', params: { symbol: s } },
    ] : []),
    { group: 'Koers', id: 'ws', title: 'Live koersen (websocket)', dataset: 'Websockets (US only)', ws: true },

    // Extra (los te kopen)
    { group: 'Extra (meerprijs)', id: 'transcripts', title: 'Earnings call transcripts', dataset: 'Earnings call transcripts', path: 'stock/transcripts/list', params: { symbol: s } },
    ...(ETFS.has(s) ? [
      { group: 'Extra (meerprijs)', id: 'etf_profile', title: 'ETF-profiel', dataset: 'ETF', path: 'etf/profile', params: { symbol: s } },
      { group: 'Extra (meerprijs)', id: 'etf_hold', title: 'ETF-posities', dataset: 'ETF', path: 'etf/holdings', params: { symbol: s } },
      { group: 'Extra (meerprijs)', id: 'etf_sector', title: 'ETF per sector', dataset: 'ETF', path: 'etf/sector', params: { symbol: s } },
      { group: 'Extra (meerprijs)', id: 'etf_country', title: 'ETF per land', dataset: 'ETF', path: 'etf/country', params: { symbol: s } },
      { group: 'Extra (meerprijs)', id: 'etf_alloc', title: 'ETF-allocatie', dataset: 'ETF', path: 'etf/allocation', params: { symbol: s } },
    ] : []),
  ];
}

const scrub = (msg) => String(msg || '').split(key() || '\u0000').join('***').slice(0, 300);

async function call(ep) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(ep.params || {})) qs.set(k, String(v));
  const started = Date.now();
  const out = { status: 0, ms: 0, data: null, error: null, bytes: 0 };
  try {
    const res = await fetch(`${BASE}/${ep.path}?${qs}`, {
      headers: { Accept: 'application/json', 'X-Finnhub-Token': key() },
      signal: AbortSignal.timeout(25000),
    });
    out.status = res.status;
    const text = await res.text();
    out.bytes = text.length;
    try { out.data = JSON.parse(text); } catch { out.error = `Geen JSON (HTTP ${res.status}): ${text.slice(0, 120)}`; }
    if (!res.ok && !out.error) out.error = (out.data && (out.data.error || out.data.message)) || `HTTP ${res.status}`;
    else if (out.data && typeof out.data === 'object' && !Array.isArray(out.data) && out.data.error) out.error = out.data.error;
  } catch (err) {
    out.error = err.name === 'TimeoutError' ? 'Time-out na 25 s' : err.message;
  }
  out.ms = Date.now() - started;
  out.error = out.error ? scrub(out.error) : null;
  return out;
}

// Websocket: kort verbinden, abonneren en vijf seconden luisteren.
async function wsProbe(symbol) {
  const started = Date.now();
  if (typeof WebSocket === 'undefined') return { status: 0, ms: 0, data: null, error: 'Deze Node-versie heeft geen ingebouwde WebSocket', bytes: 0 };
  return new Promise((resolve) => {
    const msgs = [];
    let error = null;
    let ws;
    const done = () => {
      try { ws && ws.close(); } catch {}
      const trades = msgs.filter((m) => m.type === 'trade').flatMap((m) => m.data || []);
      const errs = msgs.filter((m) => m.type === 'error');
      if (errs.length && !error) error = errs.map((m) => m.msg).join('; ');
      resolve({ status: error ? 0 : 101, ms: Date.now() - started, error: error ? scrub(error) : null, bytes: JSON.stringify(msgs).length,
        data: { luisterSeconden: 5, berichten: msgs.length, trades: trades.slice(0, 50), types: [...new Set(msgs.map((m) => m.type))] } });
    };
    const timer = setTimeout(done, 5000);
    try {
      ws = new WebSocket(`wss://ws.finnhub.io?token=${encodeURIComponent(key())}`);
      ws.addEventListener('open', () => ws.send(JSON.stringify({ type: 'subscribe', symbol })));
      ws.addEventListener('message', (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
      ws.addEventListener('error', () => { error = error || 'Verbinding mislukt'; });
      ws.addEventListener('close', (e) => { if (!msgs.length && e.code !== 1000 && e.code !== 1005) error = error || `Gesloten (code ${e.code})`; });
    } catch (err) {
      error = err.message;
      clearTimeout(timer);
      done();
    }
  });
}

// ---------- Analyse: hoeveel regels en hoe ver terug ----------

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})/;
const TIME_KEYS = /^(t|datetime|timestamp|date)$|time$/i;

function scanDates(data) {
  let min = null;
  let max = null;
  let nodes = 0;
  const add = (iso) => {
    if (iso < '1950' || iso > '2100') return;
    if (!min || iso < min) min = iso;
    if (!max || iso > max) max = iso;
  };
  const unix = (n) => { if (n > 3e8 && n < 4.2e9) add(new Date(n * 1000).toISOString().slice(0, 10)); else if (n > 3e11 && n < 4.2e12) add(new Date(n).toISOString().slice(0, 10)); };
  const walk = (v, k) => {
    if (++nodes > 300000) return;
    if (typeof v === 'string') { const m = DATE_RE.exec(v); if (m) add(`${m[1]}-${m[2]}-${m[3]}`); return; }
    if (typeof v === 'number') {
      if (k && TIME_KEYS.test(k)) unix(v);
      else if (k === 'year' && v >= 1950 && v <= 2100) add(`${v}-12-31`);
      return;
    }
    if (Array.isArray(v)) { for (const x of v) walk(x, k); return; }
    if (v && typeof v === 'object') for (const [kk, x] of Object.entries(v)) walk(x, kk);
  };
  walk(data, null);
  return { min, max };
}

// Grootste lijst in het antwoord (top-level of één niveau diep), voor het aantal regels.
function mainArray(data) {
  if (Array.isArray(data)) return { key: null, arr: data };
  if (!data || typeof data !== 'object') return null;
  let best = null;
  for (const [k, v] of Object.entries(data)) {
    if (Array.isArray(v) && (!best || v.length > best.arr.length)) best = { key: k, arr: v };
  }
  return best;
}

const META = new Set(['symbol', 'cik', 'region', 'freq', 'currency', 'metricType', 'atDate']);

function isEmpty(data) {
  if (data == null) return true;
  if (Array.isArray(data)) return data.length === 0;
  if (typeof data === 'object') {
    if (data.s === 'no_data') return true;
    // Velden die alleen de vraag herhalen (symbool, cik, regio) tellen niet als data.
    const vals = Object.entries(data).filter(([k]) => !META.has(k)).map(([, v]) => v);
    if (!vals.length) return true;
    return vals.every((v) => v == null || v === '' || (Array.isArray(v) && !v.length) || (v && typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length));
  }
  return false;
}

function analyse(ep, r) {
  const today = day(new Date());
  let state = 'ok';
  if (r.error) state = /access|premium|subscription|not allowed|permission/i.test(r.error) || r.status === 403 || r.status === 401 ? 'geen toegang' : 'fout';
  else if (isEmpty(r.data) || (ep.ws && r.data && !r.data.berichten)) state = 'leeg';
  const ma = state === 'ok' ? mainArray(r.data) : null;
  const rows = ep.id === 'candle' && r.data && Array.isArray(r.data.t) ? r.data.t.length
    : ep.id === 'metric' && r.data && r.data.metric ? Object.keys(r.data.metric).length
      : ma ? ma.arr.length : state === 'ok' ? 1 : 0;
  const span = state === 'ok' && !ep.ws ? scanDates(ep.id === 'metric' ? r.data.series : r.data) : { min: null, max: null };
  const yearsBack = span.min ? Math.max(0, (Date.parse(today) - Date.parse(span.min)) / (365.25 * 86400000)) : null;
  const forward = span.max && span.max > today ? span.max : null;
  return { state, rows, span, yearsBack, forward };
}

// ---------- Weergave: generieke tabellen en sleutel/waarde-lijsten ----------

const isPrim = (v) => v == null || ['string', 'number', 'boolean'].includes(typeof v);

function tableFrom(arr, limit = 40) {
  const objs = arr.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
  if (!objs.length) return null;
  const cols = [];
  for (const o of objs.slice(0, 50)) for (const [k, v] of Object.entries(o)) if (isPrim(v) && !cols.includes(k)) cols.push(k);
  const nested = [];
  for (const o of objs.slice(0, 5)) for (const [k, v] of Object.entries(o)) if (!isPrim(v) && !nested.includes(k)) nested.push(k);
  return { cols: cols.slice(0, 12), hiddenCols: Math.max(0, cols.length - 12), nested, rows: objs.slice(0, limit), total: objs.length };
}

const push = (v, title, t) => { if (t) v.tables.push({ title, ...t }); };

function safeView(ep, data) {
  try { return view(ep, data); } catch (err) {
    console.warn('[finnhub] weergave mislukt', ep.id, err.message);
    return { kv: [], tables: [], chips: [], tiles: [], spark: null, note: 'Kon dit antwoord niet als tabel tonen; zie de ruwe JSON.' };
  }
}

function view(ep, data) {
  const v = { kv: [], tables: [], chips: [], tiles: [], spark: null, note: null };
  if (data == null || typeof data !== 'object') { if (data != null) v.kv.push(['waarde', data]); return v; }

  if (ep.id === 'quote') {
    v.tiles = [['Koers', data.c], ['Verschil', data.d], ['Verschil %', data.dp], ['Open', data.o], ['Hoog', data.h], ['Laag', data.l], ['Vorige slot', data.pc], ['Tijd', data.t]];
    return v;
  }
  if (ep.id === 'candle' && Array.isArray(data.t)) {
    const n = data.t.length;
    const rows = [];
    for (let i = n - 1; i >= Math.max(0, n - 30); i--) rows.push({ datum: data.t[i], open: data.o[i], hoog: data.h[i], laag: data.l[i], slot: data.c[i], volume: data.v[i] });
    push(v, 'Laatste 30 handelsdagen', tableFrom(rows, 30));
    // Weekslot voor een lijntje over de hele historie.
    const pts = [];
    for (let i = 0; i < n; i += 5) pts.push([data.t[i], data.c[i]]);
    if (n) pts.push([data.t[n - 1], data.c[n - 1]]);
    v.spark = pts;
    return v;
  }
  if (ep.id === 'metric') {
    const m = data.metric || {};
    const pick = [['Beurswaarde', 'marketCapitalization'], ['K/w (ttm)', 'peTTM'], ['K/b', 'pbAnnual'], ['Dividendrendement %', 'dividendYieldIndicatedAnnual'], ['ROE % (ttm)', 'roeTTM'], ['Brutomarge % (ttm)', 'grossMarginTTM'], ['Netto marge % (ttm)', 'netProfitMarginTTM'], ['Beta', 'beta'], ['52w hoog', '52WeekHigh'], ['52w laag', '52WeekLow'], ['Omzetgroei 5j %', 'revenueGrowth5Y'], ['WPA-groei 5j %', 'epsGrowth5Y']];
    v.tiles = pick.filter(([, k]) => m[k] != null).map(([l, k]) => [l, m[k]]);
    v.kv = Object.entries(m);
    const series = data.series || {};
    for (const freq of Object.keys(series)) {
      const rows = Object.entries(series[freq] || {}).map(([name, arr]) => {
        const a = Array.isArray(arr) ? arr : [];
        const periods = a.map((x) => x.period).filter(Boolean).sort();
        return { reeks: name, punten: a.length, van: periods[0] || '', tot: periods[periods.length - 1] || '', laatste: a[0] ? a[0].v : null };
      });
      push(v, `Historische reeksen (${freq === 'annual' ? 'jaar' : freq === 'quarterly' ? 'kwartaal' : freq})`, tableFrom(rows, 200));
    }
    return v;
  }
  if (ep.id === 'fin_rep' && Array.isArray(data.data)) {
    const rows = data.data.map((d) => ({ jaar: d.year, kwartaal: d.quarter, form: d.form, ingediend: d.filedDate, balansposten: (d.report && d.report.bs || []).length, resultaatposten: (d.report && d.report.ic || []).length, kasstroomposten: (d.report && d.report.cf || []).length }));
    push(v, 'Rapporten', tableFrom(rows, 60));
    const last = data.data[0] && data.data[0].report;
    if (last && Array.isArray(last.ic)) push(v, `Resultatenrekening ${data.data[0].year} zoals gerapporteerd`, tableFrom(last.ic, 60));
    return v;
  }

  if (Array.isArray(data)) {
    if (data.every(isPrim)) v.chips = data;
    else { const t = tableFrom(data); if (t) v.tables.push(t); }
    return v;
  }
  for (const [k, val] of Object.entries(data)) {
    if (isPrim(val)) v.kv.push([k, val]);
    else if (Array.isArray(val)) {
      if (val.every(isPrim)) v.chips.push(...val.map((x) => `${k}: ${x}`).slice(0, 60));
      else { const t = tableFrom(val); if (t) v.tables.push({ title: k, ...t }); }
    } else if (val && typeof val === 'object') {
      const prim = Object.entries(val).filter(([, x]) => isPrim(x));
      if (prim.length) v.tables.push({ title: k, kvRows: prim.slice(0, 80) });
    }
  }
  return v;
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const j = i++; out[j] = await fn(items[j]); }
  }));
  return out;
}

const RAW_MAX = 40000;

async function fetchAll(symbol, { fresh = false } = {}) {
  const ck = `fh:${symbol}`;
  if (!fresh) { const hit = cache.get(ck); if (hit) return hit; }
  const eps = catalog(symbol);
  const results = await pool(eps, 6, async (ep) => {
    const r = ep.ws ? await wsProbe(symbol) : await call(ep);
    const a = analyse(ep, r);
    let raw = '';
    try { raw = JSON.stringify(r.data, null, 1) || ''; } catch {}
    return {
      ...ep, params: ep.params ? Object.fromEntries(Object.entries(ep.params).filter(([k]) => k !== 'token')) : null,
      status: r.status, ms: r.ms, bytes: r.bytes, error: r.error, ...a,
      view: a.state === 'ok' ? safeView(ep, r.data) : null,
      raw: raw.length > RAW_MAX ? raw.slice(0, RAW_MAX) : raw, rawCut: raw.length > RAW_MAX,
      _data: a.state === 'ok' && ep.id !== 'fin_rep' ? r.data : null,
    };
  });
  // Volledige antwoorden (zonder het zware fin_rep) voor de aandeelpagina.
  const data = {};
  for (const r of results) { data[r.id] = r._data; delete r._data; }
  const out = { symbol, fetchedAt: new Date(), results, data };
  cache.set(ck, out, TTL);
  return out;
}

module.exports = { SYMBOLS, key, call, wsProbe, catalog, fetchAll, analyse, view, scanDates, isEmpty, mainArray };
