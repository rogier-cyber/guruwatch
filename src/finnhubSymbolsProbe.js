// Eenmalige test: welke crypto- en forex/grondstoffensymbolen levert de Finnhub-proefsleutel,
// en krijgen we er koersen voor? Resultaat in probe_results ('finnhub-symbolen').
const db = require('./db');
const fh = require('./lib/finnhub');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path, params) {
  await wait(1200);
  const r = await fh.call({ path, params });
  return { status: r.status, error: r.error, data: r.data };
}

async function runFinnhubSymbolsProbe() {
  if (!fh.key()) return { skipped: 'geen sleutel' };
  const out = { crypto: {}, forex: {}, tests: {} };
  const ce = await get('crypto/exchange', {});
  out.cryptoExchanges = Array.isArray(ce.data) ? ce.data : ce;
  for (const ex of Array.isArray(ce.data) ? ce.data : []) {
    const r = await get('crypto/symbol', { exchange: ex });
    out.crypto[ex] = Array.isArray(r.data) ? r.data.map((x) => [x.symbol, x.displaySymbol, x.description]) : { status: r.status, error: r.error };
  }
  const fe = await get('forex/exchange', {});
  out.forexExchanges = Array.isArray(fe.data) ? fe.data : fe;
  for (const ex of Array.isArray(fe.data) ? fe.data : []) {
    const r = await get('forex/symbol', { exchange: ex });
    out.forex[ex] = Array.isArray(r.data) ? r.data.map((x) => [x.symbol, x.displaySymbol, x.description]) : { status: r.status, error: r.error };
  }
  const now = Math.floor(Date.now() / 1000);
  const tests = [
    ['quote BTC', 'quote', { symbol: 'BINANCE:BTCUSDT' }],
    ['quote goud', 'quote', { symbol: 'OANDA:XAU_USD' }],
    ['quote Brent', 'quote', { symbol: 'OANDA:BCO_USD' }],
    ['crypto profiel BTC', 'crypto/profile', { symbol: 'BTC' }],
    ['crypto candles BTC', 'crypto/candle', { symbol: 'BINANCE:BTCUSDT', resolution: 'D', from: now - 10 * 86400, to: now }],
    ['forex candles goud', 'forex/candle', { symbol: 'OANDA:XAU_USD', resolution: 'D', from: now - 10 * 86400, to: now }],
    ['forex rates USD', 'forex/rates', { base: 'USD' }],
  ];
  for (const [name, path, params] of tests) {
    const r = await get(path, params);
    out.tests[name] = { status: r.status, error: r.error, sample: JSON.stringify(r.data).slice(0, 3000) };
  }
  await db.query('INSERT INTO probe_results (name, result) VALUES ($1, $2)', ['finnhub-symbolen', JSON.stringify(out)]);
  return { crypto: Object.keys(out.crypto).length, forex: Object.keys(out.forex).length };
}

async function maybeRunFinnhubSymbolsProbe() {
  const recent = await db.one(`SELECT 1 FROM probe_results WHERE name = 'finnhub-symbolen' AND ran_at > now() - interval '20 hours'`);
  if (recent) return { skipped: true };
  return runFinnhubSymbolsProbe();
}

module.exports = { runFinnhubSymbolsProbe, maybeRunFinnhubSymbolsProbe };
