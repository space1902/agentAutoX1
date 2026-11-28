import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mergeConfig } from './config.js';
import { CATEGORIES, bucketList, bucketOf, buildFinanceReport, chargeDates, expenseItems, toCop } from './finance.js';

const config = mergeConfig({ spendVatPct: 10, enabledCountries: ['CO', 'MX'], countries: { MX: { rateToCop: 50, autoRate: false } }, financeRates: { USD: 4000 } });
const svc = (over = {}) => ({ id: 1, name: 'Leona', category: 'WhatsApp y automatización', amount: 100, currency: 'COP', frequency: 'monthly', startDate: '2026-01-15', endDate: '', billingDay: 15, accountId: null, active: true, notes: '', ...over });

test('categories are the fixed list', () => {
  assert.deepEqual(CATEGORIES, ['Publicidad', 'Herramientas de IA', 'WhatsApp y automatización', 'Pagos y comisiones', 'Otros']);
});

test('bucketOf: day, ISO week (Monday start) and month', () => {
  assert.equal(bucketOf('2026-11-05', 'day'), '2026-11-05');
  assert.equal(bucketOf('2026-11-05', 'week'), '2026-11-02'); // Thursday -> Monday
  assert.equal(bucketOf('2026-11-08', 'week'), '2026-11-02'); // Sunday belongs to the week that started on Monday the 2nd
  assert.equal(bucketOf('2026-11-09', 'week'), '2026-11-09');
  assert.equal(bucketOf('2027-01-01', 'week'), '2026-12-28');
  assert.equal(bucketOf('2026-11-05', 'month'), '2026-11');
});

test('bucketList covers the range in order, clipping the first and last bucket', () => {
  assert.deepEqual(bucketList('2026-11-05', '2026-11-18', 'week'), [
    { key: '2026-11-02', from: '2026-11-05', to: '2026-11-08' },
    { key: '2026-11-09', from: '2026-11-09', to: '2026-11-15' },
    { key: '2026-11-16', from: '2026-11-16', to: '2026-11-18' },
  ]);
  assert.deepEqual(bucketList('2026-10-30', '2026-11-02', 'month').map((b) => [b.key, b.from, b.to]), [['2026-10', '2026-10-30', '2026-10-31'], ['2026-11', '2026-11-01', '2026-11-02']]);
  assert.equal(bucketList('2026-11-01', '2026-11-03', 'day').length, 3);
});

test('monthly charges follow the billing day, clamped to the month length, between start and end', () => {
  assert.deepEqual(chargeDates(svc({ billingDay: 31, startDate: '2026-01-31' }), '2026-01-01', '2026-04-30'), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  assert.deepEqual(chargeDates(svc(), '2026-02-01', '2026-03-31'), ['2026-02-15', '2026-03-15']);
  // a charge before the start date is never generated
  assert.deepEqual(chargeDates(svc({ startDate: '2026-03-20', billingDay: 5 }), '2026-03-01', '2026-05-31'), ['2026-04-05', '2026-05-05']);
  assert.deepEqual(chargeDates(svc({ endDate: '2026-03-14' }), '2026-02-01', '2026-05-31'), ['2026-02-15']);
});

test('annual and one-off charges', () => {
  const yearly = svc({ frequency: 'annual', startDate: '2024-02-29', billingDay: 29 });
  assert.deepEqual(chargeDates(yearly, '2024-01-01', '2026-12-31'), ['2024-02-29', '2025-02-28', '2026-02-28']);
  const once = svc({ frequency: 'once', startDate: '2026-11-05' });
  assert.deepEqual(chargeDates(once, '2026-11-01', '2026-11-30'), ['2026-11-05']);
  assert.deepEqual(chargeDates(once, '2026-12-01', '2026-12-31'), []);
});

test('an inactive service generates nothing', () => {
  assert.deepEqual(chargeDates(svc({ active: false }), '2026-01-01', '2026-12-31'), []);
});

test('toCop: COP is 1, a saved live rate wins, then the manual finance rate, then a country rate; unknown is flagged', () => {
  assert.deepEqual(toCop(10, 'COP', '2026-11-01', config, {}), { cop: 10, rateMissing: false });
  assert.deepEqual(toCop(10, 'USD', '2026-11-01', config, {}), { cop: 40000, rateMissing: false });
  assert.deepEqual(toCop(10, 'USD', '2026-11-01', config, { USD: [{ date: '2026-11-01', rate: 4100 }] }), { cop: 41000, rateMissing: false });
  assert.deepEqual(toCop(10, 'MXN', '2026-11-01', config, {}), { cop: 500, rateMissing: false });
  assert.deepEqual(toCop(10, 'EUR', '2026-11-01', config, {}), { cop: 0, rateMissing: true });
});

test('expenseItems merges service charges and manual expenses, converted to COP', () => {
  const items = expenseItems({
    services: [svc({ amount: 10, currency: 'USD', accountId: 2 }), svc({ id: 2, name: 'Dominio', frequency: 'once', startDate: '2026-03-02', amount: 50000 })],
    manual: [{ id: 7, date: '2026-03-10', concept: 'Comisión de transferencia', category: 'Pagos y comisiones', amount: 1000, currency: 'COP', accountId: 1, notes: '' }],
    from: '2026-03-01', to: '2026-03-31', config, fxRates: {},
  });
  assert.deepEqual(items.map((i) => [i.date, i.kind, i.name, i.cop, i.accountId]), [
    ['2026-03-02', 'service', 'Dominio', 50000, null],
    ['2026-03-10', 'manual', 'Comisión de transferencia', 1000, 1],
    ['2026-03-15', 'service', 'Leona', 40000, 2],
  ]);
});

// ---- full report
const ins = (date, adId, gasto) => ({ date, adId, adName: adId, campaignId: 'c', campaignName: 'CT01 Col', adsetId: 's', adsetName: 'S', gasto, mensajes: 1, country: '', accountId: 'act_1' });
const pay = (date, phone, valor, adId) => ({ key: `${date}-${phone}`, registered: `${date} 10:00`, date, result: 'Pago válido', phone, valor, bank: 'X', flow: 'Bebidas - aporte', adId, adLossy: false, adUrl: '', country: '', countrySource: '', gone: false, accepted: false, rejected: false });
const accounts = [
  { id: 1, name: 'Bancolombia', country: 'CO', openingBalance: 100000, openingDate: '2026-11-01', paysMeta: true },
  { id: 2, name: 'Xpag', country: 'MX', openingBalance: 0, openingDate: '2026-11-01', paysMeta: false },
];
const input = {
  accounts, assignments: { A: 1, B: 2 },
  comprobantes: [pay('2026-11-01', '573001', 50000, 'A'), pay('2026-11-08', '573002', 30000, 'A'), pay('2026-11-09', '525512345678', 100, 'B'), pay('2026-11-09', '573009', 700, 'Z')],
  insights: [ins('2026-11-01', 'A', 10000), ins('2026-11-09', 'A', 20000)],
  identities: {}, ads: {}, config, fxRates: {},
  services: [svc({ id: 1, name: 'ChatGPT', category: 'Herramientas de IA', amount: 20000, currency: 'COP', startDate: '2026-11-03', billingDay: 3, accountId: 1 })],
  manual: [{ id: 1, date: '2026-11-09', concept: 'Comisión', category: 'Pagos y comisiones', amount: 500, currency: 'COP', accountId: 2, notes: '' }],
  from: '2026-11-01', to: '2026-11-15', today: '2026-11-16', period: 'week', accountId: '', accountMeta: {},
};

test('report: totals, categories, Meta apart and net result', () => {
  const r = buildFinanceReport(input);
  assert.equal(r.totals.incomeCop, 50000 + 30000 + 5000 + 700);
  assert.equal(r.totals.metaCop, 33000); // (10000 + 20000) * 1.10
  assert.equal(r.totals.expenseCop, 20000 + 500);
  assert.deepEqual(r.totals.byCategory, { 'Herramientas de IA': 20000, 'Pagos y comisiones': 500 });
  assert.equal(r.totals.netCop, 85700 - 33000 - 20500);
  assert.deepEqual(r.buckets.map((b) => [b.key, b.incomeCop, b.metaCop, b.expenseCop]), [
    ['2026-10-26', 50000, 11000, 0],
    ['2026-11-02', 30000, 0, 20000],
    ['2026-11-09', 5700, 22000, 500],
  ]);
});

test('report: balances subtract Meta (paying account) and the expenses assigned to each account', () => {
  const r = buildFinanceReport(input);
  const bank = r.accounts.find((a) => a.id === 1);
  assert.equal(bank.balance, 100000 + 80000 - 33000 - 20000);
  assert.equal(bank.expensesRange, 20000);
  const xpag = r.accounts.find((a) => a.id === 2);
  assert.equal(xpag.balance, 100 - 10); // 500 COP of expense = 10 MXN at 50
  assert.equal(r.coverage.accountId, 1);
});

test('report: the account filter limits income, expenses and the Meta line to that account', () => {
  const bank = buildFinanceReport({ ...input, accountId: 1 });
  assert.deepEqual([bank.totals.incomeCop, bank.totals.metaCop, bank.totals.expenseCop], [80000, 33000, 20000]);
  const xpag = buildFinanceReport({ ...input, accountId: 2 });
  assert.deepEqual([xpag.totals.incomeCop, xpag.totals.metaCop, xpag.totals.expenseCop], [5000, 0, 500]);
  const none = buildFinanceReport({ ...input, accountId: 'none' });
  assert.deepEqual([none.totals.incomeCop, none.totals.metaCop, none.totals.expenseCop], [700, 0, 0]);
});

test('report: Meta spend with no paying account belongs to "Sin cuenta"', () => {
  const r = buildFinanceReport({ ...input, accounts: accounts.map((a) => ({ ...a, paysMeta: false })), accountId: 'none' });
  assert.equal(r.totals.metaCop, 33000);
});

test('report: an amount in a currency without a rate is flagged and not summed', () => {
  const r = buildFinanceReport({ ...input, manual: [{ ...input.manual[0], amount: 5, currency: 'EUR' }] });
  assert.equal(r.warnings.some((w) => w.code === 'fx_missing_expense'), true);
  assert.equal(r.totals.expenseCop, 20000);
});

test('report: income table per account and bucket, with the unassigned bucket', () => {
  const r = buildFinanceReport(input);
  const bank = r.income.accounts.find((a) => a.id === 1);
  assert.deepEqual(bank.buckets.map((b) => [b.key, b.cop]), [['2026-10-26', 50000], ['2026-11-02', 30000], ['2026-11-09', 0]]);
  assert.equal(bank.totalCop, 80000);
  assert.deepEqual(r.income.noAccount.buckets.map((b) => b.cop), [0, 0, 700]);
});
