// Eenmalige test: komen er na Amerikaanse beurstijd nog koersen en trades binnen bij Finnhub?
// Resultaat in probe_results ('finnhub-voorbeurs'; eerder 'finnhub-nabeurs').
const db = require('./db');
const fh = require('./lib/finnhub');

async function runExtHoursProbe() {
  if (!fh.key()) return { skipped: 'geen sleutel' };
  const at = Date.now();
  const out = { at: new Date(at).toISOString(), quotes: {}, ws: {} };
  for (const s of ['AAPL', 'MSFT', 'NVDA', 'TSLA']) {
    const r = await fh.call({ path: 'quote', params: { symbol: s } });
    out.quotes[s] = r.data ? { ...r.data, ageSec: r.data.t ? Math.round(at / 1000 - r.data.t) : null } : { status: r.status, error: r.error };
  }
  for (const s of ['AAPL', 'NVDA', 'TSLA']) {
    const r = await fh.wsProbe(s);
    const tr = (r.data && r.data.trades) || [];
    out.ws[s] = { error: r.error, berichten: r.data && r.data.berichten, trades: tr.length, first: tr[0] || null, last: tr[tr.length - 1] || null, lagMs: tr.length ? Date.now() - tr[tr.length - 1].t : null };
  }
  await db.query('INSERT INTO probe_results (name, result) VALUES ($1, $2)', ['finnhub-voorbeurs', JSON.stringify(out)]);
  return { ok: true };
}

async function maybeRunExtHoursProbe() {
  const recent = await db.one(`SELECT 1 FROM probe_results WHERE name = 'finnhub-voorbeurs' AND ran_at > now() - interval '20 hours'`);
  if (recent) return { skipped: true };
  return runExtHoursProbe();
}

module.exports = { runExtHoursProbe, maybeRunExtHoursProbe };
