// Live campaigns must show in the table even with no spend or payments in the range (flag noDelivery).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DEFAULT_CONFIG } from './config.js';
import { buildReport } from './report.js';

const CFG = { ...DEFAULT_CONFIG, spendVatPct: 0, campaignPrefix: 'all', enabledCountries: ['CO', 'MX'] };
const ins = (adId, campaignId, campaignName, gasto, country = 'MX') => ({
  date: '2026-11-13', adId, adName: `Ad ${adId}`, campaignId, campaignName, adsetId: 's', adsetName: 'S', gasto, mensajes: 3, country, accountId: 'act_1',
});
const insights = [ins('A', 'c1', 'CT 01 Mx 2 - ventas', 50000)];
const identities = { A: { adName: 'Ad A', campaignId: 'c1', campaignName: 'CT 01 Mx 2 - ventas', accountId: 'act_1' } };
const ad = (id, campaignId, campaignName, effectiveStatus, accountId = 'act_1') => ({ name: `Ad ${id}`, campaignId, campaignName, adsetName: 'S', effectiveStatus, accountId });
const ads = {
  A: ad('A', 'c1', 'CT 01 Mx 2 - ventas', 'ACTIVE'),
  B: ad('B', 'c2', 'CT 02 Mx 2 - ventas', 'ACTIVE'),
  C: ad('C', 'c3', 'CT 03 Col - ventas', 'ACTIVE'),
  D: ad('D', 'c4', 'CT 04 Mx 2 - ventas', 'PAUSED'),
  E: ad('E', 'c5', 'CT 05 Mx 2 - ventas', 'ARCHIVED'),
  F: ad('F', 'c6', 'CT 06 Mx 2 - ventas', 'IN_PROCESS', 'act_2'),
};
const run = (extra = {}) => buildReport({
  insights, comprobantes: [], identities, ads, config: CFG, from: '2026-11-13', to: '2026-11-13', today: '2026-11-13', ...extra,
});
const base = run({ ads: { A: ads.A } });

test('live campaign without spend appears with noDelivery and zero metrics; totals unchanged', () => {
  const r = run();
  const b = r.rows.find((x) => x.campaignId === 'c2');
  assert.ok(b, 'CT 02 listed');
  assert.equal(b.noDelivery, true);
  assert.equal(b.gasto, 0);
  assert.equal(b.ventas, 0);
  assert.equal(b.paused, false);
  assert.equal(b.label, 'CT 02 Mx 2 - ventas');
  assert.equal(r.rows.find((x) => x.campaignId === 'c1').noDelivery, undefined);
  assert.deepEqual(r.kpis, base.kpis);
  assert.equal(r.rows[0].campaignId, 'c1', 'spending campaign first');
});

test('paused and archived campaigns without spend stay hidden', () => {
  const ids = run().rows.map((x) => x.campaignId);
  assert.ok(!ids.includes('c4'));
  assert.ok(!ids.includes('c5'));
});

test('country filter is respected for zero rows', () => {
  const mx = run({ country: 'MX' }).rows.map((x) => x.campaignId);
  assert.ok(mx.includes('c2'));
  assert.ok(!mx.includes('c3'));
  const co = run({ country: 'CO' }).rows.map((x) => x.campaignId);
  assert.ok(co.includes('c3'));
  assert.ok(!co.includes('c2'));
});

test('account and name filters are respected for zero rows', () => {
  const acc = run({ accounts: { all: false, ids: ['act_1'] } }).rows.map((x) => x.campaignId);
  assert.ok(acc.includes('c2'));
  assert.ok(!acc.includes('c6'), 'other account left out');
  const only2 = run({ accounts: { all: false, ids: ['act_2'] } }).rows.map((x) => x.campaignId);
  assert.ok(only2.includes('c6'));
  assert.ok(!only2.includes('c2'));
  const named = run({ names: ['ct 02'] }).rows.map((x) => x.campaignId);
  assert.deepEqual(named, ['c2']);
});

test('hour window and ad grouping keep zero rows too', () => {
  const h = run({ hours: { start: 8, end: 14 } });
  assert.ok(h.rows.find((x) => x.campaignId === 'c2')?.noDelivery);
  const byAd = run({ group: 'ad' });
  const row = byAd.rows.find((x) => x.adId === 'B');
  assert.ok(row?.noDelivery);
  assert.equal(row.effectiveStatus, 'ACTIVE');
});

test('splitCountry keeps one zero row per campaign with its country', () => {
  const r = run({ splitCountry: true });
  const b = r.rows.find((x) => x.campaignId === 'c2');
  assert.equal(b.country, 'MX');
  assert.equal(b.noDelivery, true);
});
