import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { AdsError, runAdsCommand } from './ads-api.js';
import { saveConfig } from './config.js';
import { createStore, openStoreAt } from './store.js';

const svc = (over = {}) => ({ name: 'ChatGPT', category: 'Herramientas de IA', amount: 20, currency: 'USD', frequency: 'monthly', startDate: '2026-11-03', endDate: '', billingDay: 3, accountId: null, active: true, notes: '', ...over });
const exp = (over = {}) => ({ date: '2026-11-09', concept: 'Comisión', category: 'Pagos y comisiones', amount: 500, currency: 'COP', accountId: null, notes: '', ...over });

test('store: services and manual expenses round trip; deleting a money account unlinks them', () => {
  const s = createStore();
  const acct = s.createMoneyAccount({ name: 'Banco', country: 'CO', openingBalance: 0, openingDate: '2026-11-01', paysMeta: false }, 1);
  const a = s.saveFinanceService({ ...svc(), accountId: acct }, 1);
  const b = s.saveFinanceExpense({ ...exp(), accountId: acct }, 1);
  assert.deepEqual(s.financeServices().map((x) => [x.id, x.name, x.accountId, x.active, x.billingDay]), [[a, 'ChatGPT', acct, true, 3]]);
  assert.equal(s.saveFinanceService({ ...svc(), id: a, name: 'Claude', active: false }, 2), a);
  assert.deepEqual(s.financeServices().map((x) => [x.name, x.active]), [['Claude', false]]);
  assert.deepEqual(s.financeExpenses().map((x) => [x.id, x.concept, x.accountId]), [[b, 'Comisión', acct]]);
  s.deleteMoneyAccount(acct);
  assert.equal(s.financeServices()[0].accountId, null);
  assert.equal(s.financeExpenses()[0].accountId, null);
  assert.equal(s.deleteFinanceService(a), true);
  assert.equal(s.deleteFinanceService(a), false);
  assert.equal(s.deleteFinanceExpense(b), true);
});

const ctx = () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'finance-'));
  saveConfig(dataDir, { enabledCountries: ['CO', 'MX'], spendVatPct: 19, financeRates: { USD: 4000 } });
  const store = openStoreAt(dataDir);
  store.upsertAds([{ adId: '11111', name: 'Video 1', createdTime: '2026-10-25T10:00:00-0500', effectiveStatus: 'ACTIVE', campaignId: 'c1', campaignName: 'CT01 Col', adsetId: 's', adsetName: 'S' }], 1);
  store.upsertInsights([{ date: '2026-11-02', adId: '11111', adName: 'Video 1', campaignId: 'c1', campaignName: 'CT01 Col', adsetId: 's', adsetName: 'S', gasto: 10000, impressions: 1, clicks: 1, mensajes: 1 }], 1);
  store.syncComprobantes([{ registered: '2026-11-02 10:00', date: '2026-11-02', result: 'Pago válido', phone: '573001234567', valor: 50000, bank: 'X', flow: 'Bebidas - aporte', adId: '11111', adLossy: false, adUrl: '' }], 1);
  store.close();
  return { dataDir, env: {}, now: () => Date.parse('2026-11-03T15:00:00Z') };
};
const run = (c, command, args = {}) => runAdsCommand(command, args, c);

test('commands: create accounts, services and expenses, then read the report', async () => {
  const c = ctx();
  const bank = (await run(c, 'money-account-save', { name: 'Bancolombia', country: 'CO', openingBalance: 100000, openingDate: '2026-11-01', paysMeta: true })).account;
  await run(c, 'money-assign', { adIds: ['11111'], accountId: bank.id });
  const s = await run(c, 'finance-service-save', svc({ accountId: bank.id }));
  assert.equal(s.service.name, 'ChatGPT');
  await run(c, 'finance-expense-save', exp({ date: '2026-11-02', accountId: bank.id }));
  const r = await run(c, 'finance-report', { from: '2026-11-01', to: '2026-11-03', period: 'day' });
  assert.deepEqual([r.totals.incomeCop, r.totals.metaCop, r.totals.expenseCop], [50000, 11900, 80000 + 500]); // 20 USD * 4000 on the 3rd
  assert.equal(r.accounts[0].balance, 100000 + 50000 - 11900 - 80500);
  assert.equal(r.services.length, 1);
  assert.equal(r.manual.length, 1);
  assert.deepEqual(r.rates, { USD: 4000 });
  assert.deepEqual(r.countries.map((x) => x.country), ['CO', 'MX']);
  assert.equal(r.expenses.some((e) => e.kind === 'meta'), true);
  const one = await run(c, 'finance-report', { from: '2026-11-01', to: '2026-11-03', period: 'month', accountId: String(bank.id) });
  assert.equal(one.buckets.length, 1);

  await run(c, 'finance-service-delete', { id: s.service.id });
  assert.equal((await run(c, 'finance-report', { from: '2026-11-01', to: '2026-11-03' })).services.length, 0);
  // The money report (Anuncios tab) also subtracts the expenses of the account.
  const money = await run(c, 'money-report', { from: '2026-11-01', to: '2026-11-03' });
  assert.equal(money.accounts[0].balance, 100000 + 50000 - 11900 - 500);
});

test('commands: validation errors are in Spanish', async () => {
  const c = ctx();
  const bad = (cmd, args, re) => assert.rejects(run(c, cmd, args), (e) => e instanceof AdsError && re.test(e.message));
  await bad('finance-service-save', svc({ name: '' }), /nombre/i);
  await bad('finance-service-save', svc({ category: 'Nada' }), /categoría/i);
  await bad('finance-service-save', svc({ amount: -1 }), /monto/i);
  await bad('finance-service-save', svc({ currency: 'dólares' }), /moneda/i);
  await bad('finance-service-save', svc({ frequency: 'weekly' }), /frecuencia/i);
  await bad('finance-service-save', svc({ startDate: '2026-13-01' }), /fecha/i);
  await bad('finance-service-save', svc({ endDate: '2026-10-01' }), /posterior/i);
  await bad('finance-service-save', svc({ billingDay: 40 }), /día de cobro/i);
  await bad('finance-service-save', svc({ accountId: 99 }), /cuenta/i);
  await bad('finance-expense-save', exp({ concept: '' }), /concepto/i);
  await bad('finance-expense-save', exp({ date: 'x' }), /fecha/i);
  await bad('finance-service-delete', { id: 99 }, /No encuentro/);
  await bad('finance-expense-delete', { id: 99 }, /No encuentro/);
  await bad('finance-report', { from: '2026-11-01', to: '2026-11-03', period: 'year' }, /periodo/i);
  await bad('finance-report', { from: 'x', to: 'y' }, /fechas/i);
});

test('commands: an existing account keeps a no-longer-enabled country; booleans are not amounts', async () => {
  const c = ctx();
  const mx = (await run(c, 'money-account-save', { name: 'Xpag', country: 'MX' })).account;
  saveConfig(c.dataDir, { enabledCountries: ['CO'] });
  const again = await run(c, 'money-account-save', { id: mx.id, name: 'Xpag 2', country: 'MX', openingBalance: 5 });
  assert.equal(again.account.country, 'MX');
  await assert.rejects(run(c, 'money-account-save', { name: 'Otra', country: 'MX' }), /país/i);
  await assert.rejects(run(c, 'money-account-save', { id: mx.id, name: 'Xpag 2', country: 'PE' }), /país/i);
  await assert.rejects(run(c, 'finance-expense-save', exp({ amount: true })), /monto/i);
  await assert.rejects(run(c, 'finance-service-save', svc({ amount: [5] })), /monto/i);
});
