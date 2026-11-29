import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { runAdsCommand } from './ads-api.js';
import { saveConfig } from './config.js';
import { createStore, openStoreAt } from './store.js';

test('store: an ad belongs to one number; assigning moves it and reports where it came from', () => {
  const s = createStore();
  assert.deepEqual(s.assignAdNumbers(['111', '222'], '3001234567', 1), { moved: [] });
  assert.deepEqual(s.assignAdNumbers(['222', '333'], '3109998888', 2), { moved: [{ adId: '222', from: '3001234567' }] });
  assert.deepEqual(s.adNumbers(), { 111: '3001234567', 222: '3109998888', 333: '3109998888' });
  assert.deepEqual(s.assignAdNumbers(['333'], '3109998888', 3), { moved: [] }); // same number: not a move
  assert.equal(s.clearAdNumbers(['111', '999']), 1);
  assert.deepEqual(s.adNumbers(), { 222: '3109998888', 333: '3109998888' });
});

const ctx = () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'numbers-'));
  saveConfig(dataDir, { spendVatPct: 19 });
  const store = openStoreAt(dataDir);
  const ad = (adId, status) => ({ adId, name: `Video ${adId}`, createdTime: '2026-10-25T10:00:00-0500', effectiveStatus: status, campaignId: 'c1', campaignName: 'CT01 Col', adsetId: 's', adsetName: 'S' });
  store.upsertAds([ad('11111', 'ACTIVE'), ad('22222', 'ARCHIVED')], 1);
  store.upsertInsights([
    { date: '2026-11-02', adId: '11111', adName: 'Video 11111', campaignId: 'c1', campaignName: 'CT01 Col', adsetId: 's', adsetName: 'S', gasto: 10000, impressions: 1, clicks: 1, mensajes: 6 },
    { date: '2026-10-01', adId: '11111', adName: 'Video 11111', campaignId: 'c1', campaignName: 'CT01 Col', adsetId: 's', adsetName: 'S', gasto: 999, impressions: 1, clicks: 1, mensajes: 40 },
  ], 1);
  store.close();
  return { dataDir, env: {}, now: () => Date.parse('2026-11-03T15:00:00Z') };
};
const run = (c, command, args = {}) => runAdsCommand(command, args, c);

test('commands: assign, list with per-number totals, move and clear', async () => {
  const c = ctx();
  const a = await run(c, 'number-assign', { adIds: ['11111', '22222'], phone: '+57 300 123 4567' });
  assert.deepEqual([a.assigned, a.phone, a.moved], [2, '3001234567', []]);
  const list = await run(c, 'number-ads', { from: '2026-11-01', to: '2026-11-03' });
  assert.deepEqual(list.ads.map((x) => [x.adId, x.active, x.phone, x.mensajes, x.gasto]), [['11111', true, '3001234567', 6, 11900], ['22222', false, '3001234567', 0, 0]]);
  assert.deepEqual(list.numbers.map((n) => [n.key, n.adIds, n.mensajes, n.gasto]), [['3001234567', ['11111', '22222'], 6, 11900]]);
  const wide = await run(c, 'number-ads', { from: '2026-10-01', to: '2026-11-03' });
  assert.equal(wide.numbers[0].mensajes, 46);

  const moved = await run(c, 'number-assign', { adIds: ['22222'], phone: '3109998888' });
  assert.deepEqual(moved.moved, [{ adId: '22222', from: '3001234567' }]);
  const cleared = await run(c, 'number-clear', { adIds: ['11111'] });
  assert.equal(cleared.cleared, 1);
  assert.deepEqual((await run(c, 'number-ads', { from: '2026-11-01', to: '2026-11-03' })).numbers.map((n) => n.key), ['3109998888']);
});

test('commands: validation errors are in Spanish', async () => {
  const c = ctx();
  await assert.rejects(run(c, 'number-assign', { adIds: ['11111'], phone: '12' }), /número/i);
  await assert.rejects(run(c, 'number-assign', { adIds: [], phone: '3001234567' }), /anuncio/i);
  await assert.rejects(run(c, 'number-assign', { adIds: ['x'], phone: '3001234567' }), /anuncio/i);
  await assert.rejects(run(c, 'number-clear', { adIds: [] }), /anuncio/i);
  await assert.rejects(run(c, 'number-ads', { from: 'x', to: 'y' }), /fechas/i);
});
