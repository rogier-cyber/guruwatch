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
