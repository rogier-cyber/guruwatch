'use strict';

// Proef: Finnhub-optieketen (/stock/option-chain) per expiratie en strike.
// Antwoordvorm niet officieel gedocumenteerd; we lezen daarom ruim en tonen wat er is.
const fh = require('./finnhub');
const { TtlCache } = require('./cache');

const cache = new TtlCache(4);
const TTL = 5 * 60 * 1000;

async function fetchChain(symbol, { fresh = false } = {}) {
  const k = symbol;
  if (!fresh) { const hit = cache.get(k); if (hit) return hit; }
  const r = await fh.call({ path: 'stock/option-chain', params: { symbol } });
  const out = { ...r, fetchedAt: new Date().toISOString() };
  if (!r.error) cache.set(k, out, TTL);
  return out;
}

// Zoek de lijst met expiraties, ook als die anders heet dan 'data'.
function expiries(data) {
  if (!data || typeof data !== 'object') return [];
  const arr = Array.isArray(data) ? data : (Array.isArray(data.data) ? data.data : (fh.mainArray(data) || {}).arr || []);
  return arr.filter((e) => e && typeof e === 'object').map((e) => {
    const opts = e.options || {};
    const calls = opts.CALL || opts.call || opts.calls || [];
    const puts = opts.PUT || opts.put || opts.puts || [];
    return { date: String(e.expirationDate || e.expiration || e.date || '').slice(0, 10), meta: e, calls, puts };
  });
}

// Tijdstempel van een contract (string of unix) naar ms.
function ts(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v > 3e11 ? v : v * 1000;
  const s = String(v);
  const d = new Date(/^\d{4}-\d{2}-\d{2} \d/.test(s) ? s.replace(' ', 'T') + 'Z' : s);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

const TIME_FIELDS = ['lastTradeDateTime', 'lastTradeDate', 'updatedAt', 'lastUpdate', 'timestamp', 't'];

function newestTimes(list) {
  const res = {};
  for (const f of TIME_FIELDS) {
    let max = null;
    for (const c of list) { const v = ts(c && c[f]); if (v && (!max || v > max)) max = v; }
    if (max) res[f] = new Date(max).toISOString();
  }
  return res;
}

// Samenvatting voor de proef: structuur, aantallen en hoe vers de koersen zijn.
function summarize(r, symbol) {
  const E = expiries(r.data);
  const all = E.flatMap((e) => [...e.calls, ...e.puts]);
  const top = r.data && typeof r.data === 'object' && !Array.isArray(r.data) ? Object.fromEntries(Object.entries(r.data).filter(([, v]) => !Array.isArray(v) && (v == null || typeof v !== 'object'))) : {};
  const near = E.find((e) => e.calls.length) || null;
  let sample = null;
  if (near) {
    const px = Number(top.lastTradePrice) || null;
    const sorted = px ? [...near.calls].sort((a, b) => Math.abs(a.strike - px) - Math.abs(b.strike - px)) : near.calls;
    sample = sorted[0] || null;
  }
  return {
    symbol, fetchedAt: r.fetchedAt || new Date().toISOString(), status: r.status, error: r.error, bytes: r.bytes,
    topKeys: r.data && typeof r.data === 'object' ? Object.keys(r.data) : [], top,
    expiries: E.length, expiryDates: E.map((e) => e.date), contracts: all.length,
    contractKeys: all[0] ? Object.keys(all[0]) : [], expiryKeys: E[0] ? Object.keys(E[0].meta).filter((k) => k !== 'options') : [],
    newest: newestTimes(all), sample,
  };
}

module.exports = { fetchChain, expiries, summarize, ts, newestTimes };
