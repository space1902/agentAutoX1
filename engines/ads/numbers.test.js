import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mergeConfig } from './config.js';
import { buildNumberReport, normalizeNumber } from './numbers.js';

const config = mergeConfig({ spendVatPct: 10 });
const ins = (date, adId, gasto, mensajes, accountId = 'act_1') => ({ date, adId, adName: adId, campaignId: 'c', campaignName: 'C', adsetId: 's', adsetName: 'S', gasto, mensajes, country: '', accountId });
const base = {
  assignments: { A: '3001234567', B: '3001234567', C: '3109998888' },
  insights: [ins('2026-11-01', 'A', 1000, 5), ins('2026-11-02', 'A', 1000, 7), ins('2026-11-02', 'B', 2000, 3), ins('2026-11-02', 'C', 500, 2), ins('2026-11-02', 'Z', 900, 9), ins('2026-10-01', 'A', 100, 50)],
  config, fxRates: {}, from: '2026-11-01', to: '2026-11-02', accountMeta: {},
};

test('normalizeNumber uses the registry key: 57 + 10 digits is the same line as the 10 digits', () => {
  assert.equal(normalizeNumber('+57 300 123 4567'), '3001234567');
  assert.equal(normalizeNumber('3001234567'), '3001234567');
  assert.equal(normalizeNumber('52 55 1234 5678'), '525512345678');
  assert.equal(normalizeNumber('123'), null);
  assert.equal(normalizeNumber('1234567890123456'), null);
  assert.equal(normalizeNumber(''), null);
});

test('messages and spend (with IVA) are summed per number over the range, only for assigned ads', () => {
  const r = buildNumberReport(base);
  const n = r.numbers.find((x) => x.key === '3001234567');
  assert.deepEqual([n.adIds, n.mensajes, n.gasto], [['A', 'B'], 15, 4400]);
  const m = r.numbers.find((x) => x.key === '3109998888');
  assert.deepEqual([m.mensajes, m.gasto], [2, 550]);
  assert.equal(r.byAd.A.mensajes, 12);
  assert.equal(r.byAd.Z, undefined);
});

test('a number whose ads had no activity still shows with zeros; the range is inclusive', () => {
  const r = buildNumberReport({ ...base, from: '2026-11-03', to: '2026-11-04' });
  assert.deepEqual(r.numbers.map((n) => [n.key, n.mensajes, n.gasto]), [['3001234567', 0, 0], ['3109998888', 0, 0]]);
});

test('spend of unconvertible foreign accounts is left out and reported', () => {
  const r = buildNumberReport({ ...base, insights: [ins('2026-11-01', 'A', 5, 4, 'act_2')], accountMeta: { act_2: { name: 'USD', currency: 'USD', portfolioName: '' } } });
  assert.equal(r.warnings.length, 1);
  assert.equal(r.numbers[0].gasto, 0);
  assert.equal(r.numbers[0].mensajes, 4);
});
