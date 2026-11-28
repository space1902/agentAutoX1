import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildAccountsReport } from './accounts.js';
import { mergeConfig } from './config.js';

const config = mergeConfig({ spendVatPct: 10, enabledCountries: ['CO', 'MX'], countries: { MX: { rateToCop: 50, autoRate: false } } });
const ins = (date, adId, gasto, accountId = 'act_1') => ({ date, adId, adName: `Ad ${adId}`, campaignId: 'c1', campaignName: 'CT01 Col', adsetId: 's', adsetName: 'S', gasto, mensajes: 1, country: '', accountId });
const pay = (date, phone, valor, adId, over = {}) => ({
  key: `${date}-${phone}`, registered: `${date} 10:00`, date, result: 'Pago válido', phone, valor, bank: 'X', flow: 'Bebidas - aporte',
  adId, adLossy: false, adUrl: '', country: '', countrySource: '', gone: false, accepted: false, rejected: false, ...over,
});
const co = (id, over = {}) => ({ id, name: `Cuenta ${id}`, country: 'CO', openingBalance: 0, openingDate: '2026-11-01', paysMeta: false, ...over });
const base = {
  accounts: [co(1, { name: 'Bancolombia', paysMeta: true, openingBalance: 100000 }), co(2, { name: 'Xpag', country: 'MX', openingBalance: 500 })],
  assignments: { A: 1, B: 2 },
  insights: [ins('2026-11-01', 'A', 10000), ins('2026-11-02', 'A', 20000), ins('2026-10-30', 'A', 99999)],
  comprobantes: [
    pay('2026-11-01', '573001', 50000, 'A'),
    pay('2026-11-02', '573002', 30000, 'A'),
    pay('2026-11-02', '525512345678', 100, 'B'),
    pay('2026-10-30', '573004', 7000, 'A'), // before the opening date
  ],
  identities: {},
  ads: {},
  config,
  fxRates: {},
  from: '2026-11-01',
  to: '2026-11-02',
  today: '2026-11-03',
  accountMeta: {},
};
const run = (over = {}) => buildAccountsReport({ ...base, ...over });
const byId = (r, id) => r.accounts.find((a) => a.id === id);

test('income of an account sums the sales of its assigned ads, in its currency and in COP', () => {
  const r = run();
  const bank = byId(r, 1);
  assert.deepEqual([bank.incomeRange.native, bank.incomeRange.cop, bank.incomeRange.sales], [80000, 80000, 2]);
  const xpag = byId(r, 2);
  assert.equal(xpag.currency, 'MXN');
  assert.deepEqual([xpag.incomeRange.native, xpag.incomeRange.cop], [100, 5000]);
});

test('sales before the opening date do not count since opening', () => {
  const r = run({ from: '2026-10-30' });
  const bank = byId(r, 1);
  assert.equal(bank.incomeRange.native, 87000); // the range includes the 30th
  assert.equal(bank.incomeSinceOpening.native, 80000); // the account only started on the 1st
});

test('balance = opening + income since opening - Meta spend with IVA (only for the account that pays Meta)', () => {
  const r = run();
  // spend since 2026-11-01: (10000 + 20000) * 1.10 = 33000; the day before opening is ignored
  assert.equal(byId(r, 1).spendSinceOpening, 33000);
  assert.equal(byId(r, 1).balance, 100000 + 80000 - 33000);
  assert.equal(byId(r, 2).spendSinceOpening, 0);
  assert.equal(byId(r, 2).balance, 500 + 100);
  assert.equal(byId(r, 1).negative, false);
});

test('a negative balance is flagged', () => {
  const r = run({ accounts: [co(1, { paysMeta: true, openingBalance: 0 })], comprobantes: [] });
  assert.equal(byId(r, 1).balance, -33000);
  assert.equal(byId(r, 1).negative, true);
});

test('only valid, accepted and live payments count', () => {
  const r = run({
    comprobantes: [
      pay('2026-11-01', '1', 1000, 'A', { result: 'Comprobante inválido' }),
      pay('2026-11-01', '2', 2000, 'A', { result: 'Comprobante inválido', accepted: true }),
      pay('2026-11-01', '3', 4000, 'A', { rejected: true }),
      pay('2026-11-01', '4', 8000, 'A', { gone: true }),
      pay('2026-11-01', '5', 16000, 'A', { flow: 'Otro flujo' }),
      pay('2026-11-01', '6', 32000, 'A'),
    ],
  });
  assert.equal(byId(r, 1).incomeRange.native, 34000);
});

test('payments of unassigned ads or without an ad go to "Sin cuenta"', () => {
  const r = run({ comprobantes: [...base.comprobantes, pay('2026-11-02', '9', 5000, 'Z'), pay('2026-11-02', '8', 700, '')] });
  assert.deepEqual([r.noAccount.incomeRange.cop, r.noAccount.incomeRange.sales], [5700, 2]);
  assert.equal(r.noAccount.daily.find((d) => d.date === '2026-11-02').incomeCop, 5700);
});

test('Meta coverage compares spend with IVA against the income of the paying account', () => {
  const short = run();
  assert.equal(short.coverage.accountId, 1);
  assert.deepEqual([short.coverage.spend, short.coverage.income, short.coverage.difference], [33000, 80000, 47000]);
  assert.equal(short.coverage.covers, true);
  assert.match(short.coverage.verdict, /Alcanza para pagar Meta/);
  assert.deepEqual(short.coverage.others.map((o) => [o.id, o.incomeCop]), [[2, 5000]]);
  assert.equal(short.coverage.othersTotalCop, 5000);

  const poor = run({ comprobantes: [pay('2026-11-01', '1', 10000, 'A'), pay('2026-11-02', '2', 100, 'B')] });
  assert.equal(poor.coverage.covers, false);
  assert.equal(poor.coverage.difference, -23000);
  assert.match(poor.coverage.verdict, /Faltan \$23\.000: transfiere desde otra cuenta/);
});

test('daily breakdown lists every day of the range with income and spend', () => {
  const bank = byId(run(), 1);
  assert.deepEqual(bank.daily.map((d) => [d.date, d.incomeNative, d.incomeCop, d.sales, d.spendCop]), [
    ['2026-11-01', 50000, 50000, 1, 11000],
    ['2026-11-02', 30000, 30000, 1, 22000],
  ]);
  const xpag = byId(run(), 2);
  assert.deepEqual(xpag.daily.map((d) => [d.date, d.incomeNative, d.incomeCop, d.spendCop]), [['2026-11-01', 0, 0, 0], ['2026-11-02', 100, 5000, 0]]);
});

test('without a paying account there is no coverage; without accounts the report is empty', () => {
  assert.equal(run({ accounts: [co(1)] }).coverage, null);
  const empty = run({ accounts: [], assignments: {} });
  assert.deepEqual(empty.accounts, []);
  assert.equal(empty.accountsTotal, 0);
  assert.equal(run().accountsTotal, 2);
  assert.equal(run({ country: 'MX' }).accountsTotal, 2); // the filter hides accounts but they still exist
  assert.equal(empty.coverage, null);
  assert.equal(empty.noAccount.incomeRange.sales, 3); // the 3 payments inside the range
});

test('the country filter limits the listed accounts and the unassigned bucket, never the coverage', () => {
  const r = run({ country: 'MX', comprobantes: [...base.comprobantes, pay('2026-11-02', '525512340000', 300, 'Z'), pay('2026-11-02', '573001230000', 900, 'Z')] });
  assert.deepEqual(r.accounts.map((a) => a.id), [2]);
  assert.equal(r.noAccount.incomeRange.cop, 300 * 50); // only the Mexican sale
  assert.equal(r.coverage.accountId, 1);
});

test('spend of foreign-currency Meta accounts is converted; unconvertible spend is reported, not mixed', () => {
  const accountMeta = { act_2: { name: 'USD acct', currency: 'USD', portfolioName: '' } };
  const r = run({ insights: [ins('2026-11-01', 'A', 5, 'act_2')], accountMeta });
  assert.equal(r.warnings.length, 1);
  assert.equal(byId(r, 1).spendSinceOpening, 0);
});

test('a sale from another country is converted into the currency of the account that receives it', () => {
  // Mexican payment (MXN) whose ad is assigned to the Colombian account: 100 MXN = 5000 COP.
  const r = run({ assignments: { A: 1, B: 1 } });
  assert.equal(byId(r, 1).incomeRange.cop, 85000);
  assert.equal(byId(r, 1).incomeRange.native, 85000);
});

test('a non-COP account without an exchange rate reports unknown figures instead of wrong numbers', () => {
  const noRate = mergeConfig({ spendVatPct: 10, enabledCountries: ['CO', 'MX'] }); // MX has no manual rate and there is no live rate
  const mx = { id: 2, name: 'Xpag', country: 'MX', openingBalance: 500, openingDate: '2026-11-01', paysMeta: false };
  // a payment of its own currency needs no conversion: the native figures are exact
  const own = run({ config: noRate, accounts: [mx], assignments: { B: 2 }, comprobantes: [pay('2026-11-02', '525512345678', 100, 'B')] });
  assert.equal(byId(own, 2).rateMissing, true);
  assert.equal(byId(own, 2).balance, 600);
  // a Colombian payment assigned to it cannot be expressed in MXN without a rate
  const foreign = run({ config: noRate, accounts: [mx], assignments: { A: 2 }, comprobantes: [pay('2026-11-02', '573001', 5000, 'A')] });
  const a = byId(foreign, 2);
  assert.deepEqual([a.balance, a.balanceCop, a.incomeRange.native, a.incomeSinceOpening.native, a.negative], [null, null, null, null, false]);
  assert.equal(a.incomeRange.cop, 5000);
  assert.equal(a.daily.find((d) => d.date === '2026-11-02').incomeNative, null);
  // the account that pays Meta needs the rate to subtract the COP spend
  const payer = run({ config: noRate, accounts: [{ ...mx, paysMeta: true }], assignments: {}, comprobantes: [] });
  assert.equal(byId(payer, 2).balance, null);
  assert.equal(byId(payer, 2).spendSinceOpening, null);
});

test('an expense in the account currency is subtracted at its native amount, not through COP', () => {
  const mx = { id: 2, name: 'Xpag', country: 'MX', openingBalance: 100, openingDate: '2026-11-01', paysMeta: false };
  const r = run({ accounts: [mx], assignments: {}, comprobantes: [], expenses: [{ date: '2026-11-02', cop: 999, amount: 10, currency: 'MXN', accountId: 2 }] });
  assert.equal(byId(r, 2).balance, 90);
  const viaCop = run({ accounts: [mx], assignments: {}, comprobantes: [], expenses: [{ date: '2026-11-02', cop: 500, amount: 5, currency: 'USD', accountId: 2 }] });
  assert.equal(byId(viaCop, 2).balance, 90); // 500 COP / 50
});
