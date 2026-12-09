'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fh = require('../src/lib/finnhub');

test('finnhub: datums en lege antwoorden herkennen', () => {
  assert.deepStrictEqual(fh.scanDates({ data: [{ period: '2030-12-31' }, { period: '1996-12-31' }] }), { min: '1996-12-31', max: '2030-12-31' });
  assert.strictEqual(fh.scanDates({ t: [946684800] }).min, '2000-01-01');
  assert.ok(fh.isEmpty({}));
  assert.ok(fh.isEmpty({ data: [], symbol: '' }));
  assert.ok(fh.isEmpty({ s: 'no_data' }));
  assert.ok(!fh.isEmpty(['GM']));
});

test('finnhub: status uit foutmelding', () => {
  const ep = { id: 'x' };
  assert.strictEqual(fh.analyse(ep, { status: 403, error: "You don't have access to this resource." }).state, 'geen toegang');
  assert.strictEqual(fh.analyse(ep, { status: 200, data: [] }).state, 'leeg');
  const a = fh.analyse(ep, { status: 200, data: { data: [{ period: '2020-01-01' }, { period: '2021-01-01' }] } });
  assert.strictEqual(a.state, 'ok');
  assert.strictEqual(a.rows, 2);
});

test('finnhub: catalogus zet geen sleutel in parameters', () => {
  for (const ep of fh.catalog('TSLA')) assert.ok(!ep.params || !('token' in ep.params));
});

test('finnhub: antwoord met alleen symbool/cik en lege lijst is leeg (geen crash)', () => {
  assert.ok(fh.isEmpty({ cik: '', data: [], symbol: 'SAP.DE' }));
  assert.ok(fh.isEmpty({ data: [], region: 'EU' }));
  assert.ok(fh.isEmpty({ financials: null, symbol: 'SPY' }));
  const v = fh.view({ id: 'fin_rep' }, { cik: '1', data: [], symbol: 'X' });
  assert.ok(v.tables.every((t) => Array.isArray(t.cols) || t.kvRows));
});

test('finnhub-aandeelpagina: model en template werken met lege en ETF-data', async () => {
  const ejs = require('ejs');
  const path = require('path');
  const build = require('../src/lib/finnhubStock').build;
  const locals = (M) => ({ title: 't', M, fc: require('../src/lib/fhCharts'), symbols: fh.SYMBOLS, fetchedAt: new Date(), fmt: require('../src/lib/format'), charts: require('../src/lib/charts'), ui: require('../src/lib/ui'), viz: require('../src/lib/vizCharts'), path: '/x', query: {}, user: null, unread: 0 });
  const file = path.join(__dirname, '..', 'views', 'finnhub-stock.ejs');
  const empty = build({}, 'SAP.DE');
  assert.strictEqual(empty.name, 'SAP.DE');
  await ejs.renderFile(file, locals(empty));
  const etf = build({
    profile2: { name: 'SPDR S&P 500 ETF Trust', currency: 'USD' },
    etf_profile: { profile: { name: 'SPY', aum: 7.8e11, expenseRatio: 0.0945, etfCompany: 'SPDR' } },
    etf_hold: { holdings: [{ symbol: 'AAPL', name: 'APPLE', percent: 8.1 }], numberOfHoldings: 506 },
    etf_sector: { sectorExposure: [{ industry: 'IT', exposure: 35 }] },
    etf_country: { countryExposure: [{ country: 'US', exposure: 99 }] },
    etf_alloc: { data: { largeValue: 22, largeBlend: 39, largeGrowth: 19, midValue: 6, midBlend: 9, midGrowth: 4, smallValue: 0.4, smallBlend: 0.5, smallGrowth: 0.1 } },
    metric: { metric: {}, series: {} }, fin_ic: { financials: null }, sector: { data: [] },
  }, 'SPY');
  assert.ok(etf.isEtf);
  const html = await ejs.renderFile(file, locals(etf));
  assert.ok(html.includes('Over deze ETF'));
});

test('finnhub-aandeelpagina: koersdoelen laag/hoog en koersdoel door de tijd', async () => {
  const ejs = require('ejs');
  const path = require('path');
  const build = require('../src/lib/finnhubStock').build;
  const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10) + ' 00:00:00';
  const hist = Array.from({ length: 300 }, (_, i) => ({ lastUpdated: day((300 - i) * 4), numberAnalysts: 40, targetMean: 200 + i, targetMedian: 205 + i, targetLow: 100 + i, targetHigh: 300 + i }));
  hist.push({ lastUpdated: day(2000), targetMean: 50, targetLow: 40, targetHigh: 60 });
  const M = build({ quote: { c: 400, dp: 1 }, pt: { lastUpdated: day(1), numberAnalysts: 44, targetHigh: 600, targetLow: 120, targetMean: 352, targetMedian: 364 }, pt_hist: { symbol: 'TSLA', data: hist } }, 'TSLA');
  assert.ok(Math.abs(M.target.lowUp - (120 / 400 - 1)) < 1e-9);
  assert.ok(M.targetHist.length > 100 && M.targetHist.every((x) => x.t > Date.now() - 3.1 * 365 * 86400000));
  assert.ok(M.targetTrend && M.targetTrend.change > 0);
  const html = await ejs.renderFile(path.join(__dirname, '..', 'views', 'finnhub-stock.ejs'), { title: 't', M, fc: require('../src/lib/fhCharts'), symbols: fh.SYMBOLS, fetchedAt: new Date(), fmt: require('../src/lib/format'), charts: require('../src/lib/charts'), ui: require('../src/lib/ui'), viz: require('../src/lib/vizCharts'), path: '/x', query: {}, user: null, unread: 0 });
  assert.ok(html.includes('Laagste doel') && html.includes('Koersdoel door de tijd') && html.includes('tc-band'));
});
