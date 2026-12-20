// Proef: hoe vers is de Finnhub-optieketen? Slaat per run een samenvatting op in probe_results
// ('finnhub-opties'): structuur, aantal expiraties/contracten, nieuwste tijdstempels en de aandelenkoers.
// Draait na het opstarten en elk halfuur tijdens Amerikaanse beurstijd, zodat we EOD van 15 min vertraagd kunnen onderscheiden.
const db = require('./db');
const fh = require('./lib/finnhub');
const fo = require('./lib/finnhubOptions');

function usMarketOpen(d = new Date()) {
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false;
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return m >= 14 * 60 + 30 && m <= 21 * 60; // ruim: 9:30-16:00 New York (winter)
}

async function runOptionsProbe() {
  if (!fh.key()) return { skipped: 'geen sleutel' };
  const out = { at: new Date().toISOString(), marketOpen: usMarketOpen(), symbols: {} };
  for (const s of ['AAPL', 'TSLA']) {
    const r = await fo.fetchChain(s, { fresh: true });
    const sum = fo.summarize(r, s);
    const q = await fh.call({ path: 'quote', params: { symbol: s } });
    sum.stockQuote = q.data ? { c: q.data.c, t: q.data.t, ageSec: q.data.t ? Math.round(Date.now() / 1000 - q.data.t) : null } : { error: q.error };
    delete sum.expiryDates; // lang; eerste paar is genoeg
    sum.firstExpiries = fo.expiries(r.data).slice(0, 6).map((e) => e.date);
    out.symbols[s] = sum;
  }
  await db.query('INSERT INTO probe_results (name, result) VALUES ($1, $2)', ['finnhub-opties', JSON.stringify(out)]);
  return { ok: true };
}

async function maybeRunOptionsProbe({ boot = false } = {}) {
  if (!boot && !usMarketOpen()) return { skipped: 'beurs dicht' };
  const recent = await db.one(`SELECT 1 FROM probe_results WHERE name = 'finnhub-opties' AND ran_at > now() - interval '25 minutes'`);
  if (recent) return { skipped: true };
  return runOptionsProbe();
}

module.exports = { runOptionsProbe, maybeRunOptionsProbe, usMarketOpen };
