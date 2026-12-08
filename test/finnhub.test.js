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
