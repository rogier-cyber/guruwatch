// Proef: wijken realtime Cboe Europe-koersen (via EODHD-websocket) af van Euronext?
// 1) Tijdens Euronext-handel elke 5 minuten: 8 seconden luisteren naar bied/laat en trades
//    voor ~25 Nederlandse en Belgische fondsen; snapshot in probe_results ('cboe-snapshot').
// 2) Na het slot: per snapshot de Euronext-minuutkoers van hetzelfde moment (FMP 1min) erbij
//    en per fonds het verschil in procenten; uitkomst in probe_results ('cboe-vergelijk').
const db = require('./db');
const config = require('./config');
const fmp = require('./lib/fmp');

const SYMBOLS = [
  // AEX
  'ASML.AS', 'SHELL.AS', 'INGA.AS', 'ADYEN.AS', 'HEIA.AS', 'PHIA.AS', 'AD.AS', 'WKL.AS', 'PRX.AS', 'ABN.AS',
  // AMX
  'BESI.AS', 'AKZA.AS', 'SBMO.AS', 'IMCD.AS', 'BAMNB.AS',
  // AScX en lokaal
  'SLIGR.AS', 'TOM2.AS', 'HEIJM.AS', 'KENDR.AS', 'BRNL.AS',
  'ACOMO.AS', 'NEDAP.AS', 'FAST.AS', 'AVTX.AS', 'FFARM.AS', 'HOLCO.AS', 'CTAC.AS',
  // Brussel
  'KBC.BR', 'ABI.BR', 'UCB.BR', 'SOLB.BR', 'BEKB.BR', 'EVS.BR', 'KIN.BR',
];

function euronextOpen(d = new Date()) {
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false;
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return m >= 8 * 60 + 5 && m <= 16 * 60 + 25; // 9:05-17:25 Amsterdam (winter)
}

function listen(feed, ms) {
  return new Promise((resolve) => {
    const msgs = [];
    let error = null;
    let ws;
    const done = () => { try { ws && ws.close(); } catch {} resolve({ msgs, error }); };
    const timer = setTimeout(done, ms);
    try {
      ws = new WebSocket(`wss://ws.eodhistoricaldata.com/ws/${feed}?api_token=${encodeURIComponent(config.eodhdKey)}`);
      ws.addEventListener('open', () => ws.send(JSON.stringify({ action: 'subscribe', symbols: SYMBOLS.join(',') })));
      ws.addEventListener('message', (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
      ws.addEventListener('error', () => { error = error || 'verbinding mislukt'; });
      ws.addEventListener('close', (e) => { if (e.code !== 1000 && e.code !== 1005 && !msgs.length) error = error || `gesloten (${e.code} ${e.reason || ''})`; });
    } catch (err) { error = err.message; clearTimeout(timer); done(); }
  });
}

async function snapshot() {
  if (!config.eodhdKey) return { skipped: 'geen EODHD-sleutel' };
  if (typeof WebSocket === 'undefined') return { skipped: 'geen WebSocket in Node' };
  const at = Date.now();
  // Na elkaar, niet tegelijk: EODHD telt symbolen over alle open verbindingen samen
  // (tegelijk gaf 'Symbols limit reached' op één van beide).
  const q = await listen('eu-quote', 20000);
  const t = await listen('eu', 12000);
  // De quote-stream stuurt alleen bij een wijziging; neem daarom de laatst bekende quote mee
  // uit de vorige snapshot (met het tijdstip, zodat we de ouderdom kunnen meten).
  const prev = await db.one(`SELECT result FROM probe_results WHERE name = 'cboe-snapshot' AND ran_at > now() - interval '10 hours' ORDER BY ran_at DESC LIMIT 1`);
  const per = {};
  if (prev && prev.result && prev.result.symbols) {
    for (const [sym, v] of Object.entries(prev.result.symbols)) per[sym] = { ...v, carried: true };
  }
  for (const m of q.msgs) if (m && m.s) per[m.s] = { ...(per[m.s] || {}), bid: m.bp, ask: m.ap, bs: m.bs, as: m.as, qt: m.t, carried: false };
  for (const m of t.msgs) if (m && m.s && m.p != null) per[m.s] = { ...(per[m.s] || {}), last: m.p, tt: m.t };
  const out = { at: new Date(at).toISOString(), quoteMsgs: q.msgs.length, tradeMsgs: t.msgs.length, quoteError: q.error, tradeError: t.error,
    other: [...q.msgs, ...t.msgs].filter((m) => !m || !m.s).slice(0, 5), symbols: per };
  await db.query('INSERT INTO probe_results (name, result) VALUES ($1, $2)', ['cboe-snapshot', JSON.stringify(out)]);
  return { symbols: Object.keys(per).length, quoteMsgs: q.msgs.length, tradeMsgs: t.msgs.length, error: q.error || t.error || null };
}

const ymd = (d) => d.toISOString().slice(0, 10);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };

// Vergelijk de snapshots van één dag met de Euronext-minuutkoersen.
async function compare(day) {
  const rows = (await db.query(`SELECT result FROM probe_results WHERE name = 'cboe-snapshot' AND ran_at::date = $1 ORDER BY ran_at`, [day])).rows || [];
  if (!rows.length) return { skipped: 'geen snapshots', day };
  const res = { day, snapshots: rows.length, perSymbol: {} };
  // De tijdzone van FMP bepalen we één keer met het meest liquide fonds (ASML) en passen we overal toe.
  let globalOff = null;
  for (const sym of SYMBOLS) {
    let bars = [];
    try { bars = await fmp.request('historical-chart/1min', { symbol: sym, from: day, to: day }, { ttl: 0 }); } catch (err) { res.perSymbol[sym] = { error: err.message }; continue; }
    if (!Array.isArray(bars) || !bars.length) { res.perSymbol[sym] = { error: 'geen minuutkoersen' }; continue; }
    bars = bars.filter((b) => b && b.close).map((b) => ({ ...b, k: String(b.date).slice(0, 16) })).sort((a, b) => (a.k < b.k ? -1 : 1));
    // Laatste Euronext-minuutkoers op of vóór een moment (kleine fondsen handelen niet elke minuut).
    const lastAtOrBefore = (k) => { let lo = 0, hi = bars.length - 1, ans = null; while (lo <= hi) { const mid = (lo + hi) >> 1; if (bars[mid].k <= k) { ans = bars[mid]; lo = mid + 1; } else hi = mid - 1; } return ans; };
    // FMP geeft lokale beurstijd zonder zone; probeer UTC+0, +1 en +2 en neem de beste.
    let best = null;
    for (const off of (globalOff == null ? [0, 1, 2] : [globalOff])) {
      const diffs = [];
      let withQuote = 0, freshQuote = 0;
      for (const r of rows) {
        const s = r.result.symbols && r.result.symbols[sym];
        if (!s) continue;
        const mid = s.bid && s.ask ? (s.bid + s.ask) / 2 : null;
        const atMs = Date.parse(r.result.at);
        const quoteAgeMin = s.qt ? Math.round((atMs - s.qt) / 60000) : null;
        if (mid) { withQuote++; if (quoteAgeMin != null && quoteAgeMin <= 15) freshQuote++; }
        const cboe = mid || s.last;
        if (!cboe) continue;
        const t = new Date(atMs + off * 3600000);
        const b = lastAtOrBefore(`${ymd(t)} ${t.toISOString().slice(11, 16)}`);
        if (!b) continue;
        const enxAgeMin = Math.round((t.getTime() - Date.parse(b.k.replace(' ', 'T') + ':00Z')) / 60000);
        diffs.push({ pct: ((cboe - b.close) / b.close) * 100, cboe, enx: b.close, enxAgeMin, quoteAgeMin, at: r.result.at, spreadPct: mid ? ((s.ask - s.bid) / mid) * 100 : null });
      }
      if (!diffs.length) continue;
      const absMed = median(diffs.map((d) => Math.abs(d.pct)));
      if (!best || absMed < best.absMedian) best = {
        offsetH: off, n: diffs.length, snapshotsWithQuote: withQuote, snapshotsWithFreshQuote: freshQuote,
        absMedian: absMed, absMax: Math.max(...diffs.map((d) => Math.abs(d.pct))),
        worst: diffs.reduce((a, d) => (Math.abs(d.pct) > Math.abs(a.pct) ? d : a)),
        medianSpreadPct: median(diffs.map((d) => d.spreadPct).filter((x) => x != null)),
        maxSpreadPct: Math.max(0, ...diffs.map((d) => d.spreadPct).filter((x) => x != null)),
        medianEnxAgeMin: median(diffs.map((d) => d.enxAgeMin)),
      };
    }
    if (globalOff == null && best) { globalOff = best.offsetH; res.fmpOffsetH = globalOff; }
    const seen = rows.filter((r) => r.result.symbols && r.result.symbols[sym]).length;
    res.perSymbol[sym] = best ? { ...best, seenInSnapshots: seen } : { error: 'geen overlap', seenInSnapshots: seen };
  }
  await db.query('INSERT INTO probe_results (name, result) VALUES ($1, $2)', ['cboe-vergelijk', JSON.stringify(res)]);
  return { day, symbols: Object.keys(res.perSymbol).length };
}

async function maybeRun() {
  const now = new Date();
  if (euronextOpen(now)) {
    const recent = await db.one(`SELECT 1 FROM probe_results WHERE name = 'cboe-snapshot' AND ran_at > now() - interval '4 minutes'`);
    return recent ? { skipped: true } : snapshot();
  }
  const m = now.getUTCHours() * 60 + now.getUTCMinutes();
  if (now.getUTCDay() >= 1 && now.getUTCDay() <= 5 && m >= 16 * 60 + 45) {
    const day = ymd(now);
    const done = await db.one(`SELECT 1 FROM probe_results WHERE name = 'cboe-vergelijk' AND result->>'day' = $1`, [day]);
    if (!done) return compare(day);
  }
  return { skipped: 'buiten handelstijd' };
}

module.exports = { snapshot, compare, maybeRun, SYMBOLS };
