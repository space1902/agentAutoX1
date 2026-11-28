import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { AdsError, runAdsCommand } from './ads-api.js';
import { saveConfig } from './config.js';
import { createStore, openStoreAt } from './store.js';

const acct = (over = {}) => ({ name: 'Bancolombia', country: 'CO', openingBalance: 1000, openingDate: '2026-11-01', paysMeta: false, ...over });

test('store: create, list, update and delete money accounts; deleting unassigns their ads', () => {
  const s = createStore();
  const a = s.createMoneyAccount(acct(), 10);
  const b = s.createMoneyAccount(acct({ name: 'Nequi' }), 11);
  assert.deepEqual(s.moneyAccounts().map((x) => [x.id, x.name, x.country, x.openingBalance, x.openingDate, x.paysMeta]), [[a, 'Bancolombia', 'CO', 1000, '2026-11-01', false], [b, 'Nequi', 'CO', 1000, '2026-11-01', false]]);
  assert.equal(s.updateMoneyAccount(a, { name: 'Banco', openingBalance: 5 }, 12), true);
  assert.equal(s.moneyAccounts()[0].name, 'Banco');
  assert.equal(s.moneyAccounts()[0].openingBalance, 5);
  assert.equal(s.updateMoneyAccount(999, { name: 'x' }, 12), false);

  s.assignAds(['111', '222', '333'], a);
  s.assignAds(['444'], b);
  assert.deepEqual(s.moneyAssignments(), { 111: a, 222: a, 333: a, 444: b });
  s.assignAds(['222'], null);
  assert.equal(s.moneyAssignments()['222'], undefined);

  assert.deepEqual(s.deleteMoneyAccount(a), { deleted: true, unassigned: 2 });
  assert.deepEqual(s.moneyAssignments(), { 444: b });
  assert.deepEqual(s.deleteMoneyAccount(a), { deleted: false, unassigned: 0 });
});

test('store: only one account can pay Meta; setting it moves the flag', () => {
  const s = createStore();
  const a = s.createMoneyAccount(acct({ paysMeta: true }), 1);
  const b = s.createMoneyAccount(acct({ name: 'Otra', paysMeta: true }), 2);
  assert.deepEqual(s.moneyAccounts().map((x) => [x.id, x.paysMeta]), [[a, false], [b, true]]);
  s.updateMoneyAccount(a, { paysMeta: true }, 3);
  assert.deepEqual(s.moneyAccounts().map((x) => [x.id, x.paysMeta]), [[a, true], [b, false]]);
});

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'money-'));
const ctx = () => {
  const dataDir = tmp();
  saveConfig(dataDir, { enabledCountries: ['CO', 'MX'], spendVatPct: 19 });
  const store = openStoreAt(dataDir);
  store.upsertAds([
    { adId: '11111', name: 'Video 1', createdTime: '2026-10-25T10:00:00-0500', effectiveStatus: 'ACTIVE', campaignId: 'c1', campaignName: 'CT01 Col', adsetId: 's', adsetName: 'S' },
    { adId: '22222', name: 'Video 2', createdTime: '2026-10-25T10:00:00-0500', effectiveStatus: 'ARCHIVED', campaignId: 'c1', campaignName: 'CT01 Col', adsetId: 's', adsetName: 'S' },
  ], 1);
  store.upsertInsights([{ date: '2026-11-02', adId: '11111', adName: 'Video 1', campaignId: 'c1', campaignName: 'CT01 Col', adsetId: 's', adsetName: 'S', gasto: 10000, impressions: 1, clicks: 1, mensajes: 1 }], 1);
  store.syncComprobantes([{ registered: '2026-11-02 10:00', date: '2026-11-02', result: 'Pago válido', phone: '573001234567', valor: 50000, bank: 'X', flow: 'Bebidas - aporte', adId: '11111', adLossy: false, adUrl: '' }], 1);
  store.close();
  return { dataDir, env: {}, now: () => Date.parse('2026-11-03T15:00:00Z') };
};
const run = (c, command, args = {}) => runAdsCommand(command, args, c);

test('commands: save, list and report money accounts end to end', async () => {
  const c = ctx();
  const created = await run(c, 'money-account-save', { name: ' Bancolombia ', country: 'CO', openingBalance: 100000, paysMeta: true });
  assert.equal(created.account.name, 'Bancolombia');
  assert.equal(created.account.openingDate, '2026-11-03'); // defaults to today
  assert.equal(created.account.currency, 'COP');
  const mx = await run(c, 'money-account-save', { name: 'Xpag', country: 'MX', openingBalance: 0, openingDate: '2026-11-01' });
  assert.equal(mx.account.currency, 'MXN');

  const listed = await run(c, 'money-accounts');
  assert.equal(listed.accounts.length, 2);
  assert.deepEqual(listed.ads.map((a) => [a.adId, a.active, a.moneyAccountId]), [['11111', true, null], ['22222', false, null]]);
  assert.deepEqual(listed.countries.map((x) => x.country), ['CO', 'MX']);

  const assigned = await run(c, 'money-assign', { adIds: ['11111'], accountId: mx.account.id });
  assert.equal(assigned.assigned, 1);
  const report = await run(c, 'money-report', { from: '2026-11-01', to: '2026-11-03' });
  const xp = report.accounts.find((a) => a.id === mx.account.id);
  assert.equal(xp.incomeRange.cop, 50000); // the payment is a CO sale (phone 57), so its COP value is untouched
  assert.equal(report.coverage.accountId, created.account.id);
  assert.equal(report.coverage.spend, 11900); // 10000 + 19 % IVA
  assert.equal(report.coverage.covers, false);

  // Deleting unassigns the ads.
  const del = await run(c, 'money-account-delete', { id: mx.account.id });
  assert.equal(del.unassigned, 1);
  assert.equal((await run(c, 'money-accounts')).ads[0].moneyAccountId, null);
});

test('commands: validation errors are in Spanish', async () => {
  const c = ctx();
  const bad = (args, re) => assert.rejects(run(c, 'money-account-save', args), (e) => e instanceof AdsError && re.test(e.message));
  await bad({ name: '', country: 'CO' }, /nombre/i);
  await bad({ name: 'X', country: 'PE' }, /país/i);
  await bad({ name: 'X', country: 'CO', openingBalance: 'abc' }, /saldo/i);
  await bad({ name: 'X', country: 'CO', openingDate: '2026-13-40' }, /fecha/i);
  await run(c, 'money-account-save', { name: 'Nequi', country: 'CO' });
  await bad({ name: 'nequi', country: 'CO' }, /ya existe/i);
  await assert.rejects(run(c, 'money-assign', { adIds: ['11111'], accountId: 999 }), /cuenta/i);
  await assert.rejects(run(c, 'money-assign', { adIds: ['x'], accountId: null }), /anuncio/i);
  await assert.rejects(run(c, 'money-account-delete', { id: 999 }), /No encuentro/);
  await assert.rejects(run(c, 'money-report', { from: 'x', to: 'y' }), /fechas/i);
});

test('commands: only one account pays Meta and updating keeps the rest of the fields', async () => {
  const c = ctx();
  const a = (await run(c, 'money-account-save', { name: 'A', country: 'CO', paysMeta: true })).account;
  const b = (await run(c, 'money-account-save', { name: 'B', country: 'CO', paysMeta: true })).account;
  const list = (await run(c, 'money-accounts')).accounts;
  assert.deepEqual(list.map((x) => [x.id, x.paysMeta]), [[a.id, false], [b.id, true]]);
  const upd = await run(c, 'money-account-save', { id: b.id, name: 'B2', country: 'CO', openingBalance: 7, openingDate: '2026-10-01', paysMeta: true });
  assert.deepEqual([upd.account.name, upd.account.openingBalance, upd.account.openingDate], ['B2', 7, '2026-10-01']);
});
