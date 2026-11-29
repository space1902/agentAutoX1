// Money accounts: where the payments of each ad land, per day, and whether the account that pays Meta covers the ad
// spend. Pure: the caller loads the data (stored accounts, ad assignments, payments, insights). A payment counts exactly
// like in the report (countsAsSale) and follows its ad (manual ad overrides are already applied by the store); spend is
// Meta's spend WITH IVA, the same figure the dashboard shows.
import { COUNTRY_NAMES, DEFAULT_COUNTRY_TOKENS, deriveCountry } from './country.js';
import { countrySettings, countsAsSale, economics, isMonitored } from './report.js';
import { scopeInsights } from './scope.js';
import { matchesFlow } from './sheet.js';
import { eachDate } from './time.js';

const money = (n) => `$${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
const sum = () => ({ native: 0, cop: 0, sales: 0 });
// Adds to a figure that becomes null (unknown) as soon as one term cannot be computed.
const plus = (total, term) => (total === null || term === null ? null : total + term);

export function buildAccountsReport({
  accounts = [], assignments = {}, comprobantes = [], insights = [], identities = {}, ads = {}, config, fxRates = {},
  from, to, today, country = '', accountMeta = {},
  // Expenses already converted to COP ({ date, cop, accountId }): subtracted from the balance of the account that pays them.
  expenses = [],
}) {
  const words = config.countryWords ?? DEFAULT_COUNTRY_TOKENS;
  const vatPct = Math.max(0, Number(config.spendVatPct ?? 0));
  const wanted = country && country !== 'all' ? country : '';
  const inRange = (d) => d >= from && d <= to;
  const identityOf = (adId) => (adId ? (identities[adId] ?? ads[adId] ?? null) : null);
  const campaignOf = (adId) => identityOf(adId)?.campaignName ?? '';

  // ---- spend with IVA per day (whole Meta account(s), converted to COP; unconvertible rows are reported)
  const known = Object.keys(accountMeta).length ? new Set(['', ...Object.keys(accountMeta)]) : null;
  const scoped = scopeInsights({ rows: insights.filter((r) => !known || known.has(r.accountId ?? '')), accountMeta, config, fxRates });
  const spendByDay = new Map();
  for (const r of scoped.rows) spendByDay.set(r.date, (spendByDay.get(r.date) ?? 0) + r.gasto * (1 + vatPct / 100));

  // ---- counted sales, each with its COP value and the account that receives it
  const sales = [];
  for (const c of comprobantes) {
    if (!matchesFlow(c.flow, config.flowPrefix) || !countsAsSale(c, config.validResult)) continue;
    if (c.adId && identityOf(c.adId) && !isMonitored(campaignOf(c.adId), config.campaignPrefix)) continue;
    const saleCountry = c.country || deriveCountry({ phone: c.phone, campaignName: campaignOf(c.adId), flow: c.flow }, words).country;
    const e = economics({ date: c.date, valor: c.valor }, config, saleCountry, fxRates);
    sales.push({
      date: c.date, country: saleCountry, currency: countrySettings(config, saleCountry, c.date, fxRates).currency,
      valorNative: c.valor, cop: e.valor, accountId: (c.adId && assignments[c.adId]) || null,
    });
  }

  const days = eachDate(from, to);
  const assignedCount = new Map();
  for (const id of Object.values(assignments)) assignedCount.set(id, (assignedCount.get(id) ?? 0) + 1);

  const stats = accounts.map((a) => {
    const here = countrySettings(config, a.country, today, fxRates);
    // Rate of the account currency on a day; null when it is unknown (a non-COP currency with no saved or manual rate).
    const rateOn = (date) => {
      const r = countrySettings(config, a.country, date, fxRates);
      return here.currency !== 'COP' && !r.rateSet ? null : r.rate;
    };
    const fromCop = (cop, date) => {
      const r = rateOn(date);
      return r === null || !(r > 0) ? null : cop / r;
    };
    // Same currency: the payment's own amount; otherwise its COP value converted with the account country's rate of that day.
    const nativeOf = (s) => (s.currency === here.currency ? s.valorNative : fromCop(s.cop, s.date));
    const incomeRange = sum();
    const incomeSinceOpening = sum();
    const daily = new Map(days.map((d) => [d, { date: d, incomeNative: 0, incomeCop: 0, sales: 0, spendCop: 0, spendNative: 0, expenseCop: 0 }]));
    for (const s of sales) {
      if (s.accountId !== a.id) continue;
      const native = nativeOf(s);
      if (s.date >= a.openingDate && s.date <= today) {
        incomeSinceOpening.native = plus(incomeSinceOpening.native, native);
        incomeSinceOpening.cop += s.cop;
        incomeSinceOpening.sales += 1;
      }
      if (inRange(s.date)) {
        incomeRange.native = plus(incomeRange.native, native);
        incomeRange.cop += s.cop;
        incomeRange.sales += 1;
        const d = daily.get(s.date);
        d.incomeNative = plus(d.incomeNative, native);
        d.incomeCop += s.cop;
        d.sales += 1;
      }
    }
    // Only the account that pays Meta carries the ad spend.
    let spendRange = 0;
    let spendSinceOpening = 0;
    if (a.paysMeta) {
      for (const [date, cop] of spendByDay) {
        const native = fromCop(cop, date);
        if (date >= a.openingDate && date <= today) spendSinceOpening = plus(spendSinceOpening, native);
        if (inRange(date)) {
          spendRange += cop;
          const d = daily.get(date);
          d.spendCop += cop;
          d.spendNative = plus(d.spendNative, native);
        }
      }
    }
    let expensesRange = 0;
    let expensesSinceOpening = 0;
    for (const e of expenses) {
      if (e.accountId !== a.id) continue;
      // In the account currency the expense's own amount is exact; any other currency goes through its COP value.
      if (e.date >= a.openingDate && e.date <= today) expensesSinceOpening = plus(expensesSinceOpening, e.currency === here.currency && Number.isFinite(e.amount) ? e.amount : fromCop(e.cop, e.date));
      if (inRange(e.date)) {
        expensesRange += e.cop;
        daily.get(e.date).expenseCop += e.cop;
      }
    }
    const known = [incomeSinceOpening.native, spendSinceOpening, expensesSinceOpening].every((v) => v !== null);
    const balance = known ? a.openingBalance + incomeSinceOpening.native - spendSinceOpening - expensesSinceOpening : null;
    return {
      id: a.id, name: a.name, country: a.country, countryName: COUNTRY_NAMES[a.country] ?? a.country, currency: here.currency,
      rateMissing: here.currency !== 'COP' && !here.rateSet,
      openingBalance: a.openingBalance, openingDate: a.openingDate, paysMeta: Boolean(a.paysMeta), adsCount: assignedCount.get(a.id) ?? 0,
      incomeRange, incomeSinceOpening, spendRange, spendSinceOpening, expensesRange, expensesSinceOpening,
      balance, balanceCop: balance === null || (here.currency !== 'COP' && !here.rateSet) ? null : balance * here.rate, negative: balance !== null && balance < 0,
      daily: [...daily.values()],
    };
  });

  // Meta coverage: always over every account, whatever the country filter (the paying account may be in another country).
  const payer = stats.find((s) => s.paysMeta);
  let coverage = null;
  if (payer) {
    const income = payer.incomeRange.cop;
    const spend = payer.spendRange;
    const difference = income - spend;
    const covers = difference >= 0;
    const others = stats.filter((s) => s !== payer).map((s) => ({ id: s.id, name: s.name, country: s.country, currency: s.currency, incomeNative: s.incomeRange.native, incomeCop: s.incomeRange.cop }));
    coverage = {
      accountId: payer.id, name: payer.name, spend, income, difference, covers,
      verdict: covers ? `Alcanza para pagar Meta (sobran ${money(difference)})` : `Faltan ${money(-difference)}: transfiere desde otra cuenta`,
      others, othersTotalCop: others.reduce((n, o) => n + o.incomeCop, 0),
    };
  }

  // Sales of ads without an assigned account (or without an ad at all): never lost, shown apart.
  const ids = new Set(accounts.map((a) => a.id));
  const noDaily = new Map(days.map((d) => [d, { date: d, incomeCop: 0, sales: 0 }]));
  const noIncome = { cop: 0, sales: 0 };
  for (const s of sales) {
    if (ids.has(s.accountId) || !inRange(s.date)) continue;
    if (wanted && (wanted === '-' ? s.country !== '' : s.country !== wanted)) continue;
    noIncome.cop += s.cop;
    noIncome.sales += 1;
    const d = noDaily.get(s.date);
    d.incomeCop += s.cop;
    d.sales += 1;
  }

  return {
    range: { from, to }, today, country: wanted, currency: config.currency, spendVatPct: vatPct,
    // Accounts that exist, whatever the country filter hides (the screen tells "no accounts yet" from "none in this country").
    accountsTotal: accounts.length,
    accounts: stats.filter((s) => !wanted || (wanted === '-' ? s.country === '' : s.country === wanted)),
    noAccount: { incomeRange: noIncome, daily: [...noDaily.values()] },
    coverage,
    // Meta spend with IVA per day of the range (COP), whoever pays it.
    metaDaily: days.map((d) => ({ date: d, cop: spendByDay.get(d) ?? 0 })),
    warnings: scoped.warnings,
  };
}
