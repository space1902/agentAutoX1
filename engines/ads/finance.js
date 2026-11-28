// Finance: income per money account, expenses (services and tools, manual entries, Meta ads) and balances, bucketed by
// day / ISO week (Monday start) / month. Pure: the caller loads the data. Dates are 'YYYY-MM-DD' calendar days of the
// report timezone (Bogota), exactly like the rest of the ads engine. Recurring charges are computed, never stored.
import { buildAccountsReport } from './accounts.js';
import { pickRate } from './fx.js';
import { addDays, eachDate } from './time.js';

export const CATEGORIES = Object.freeze(['Publicidad', 'Herramientas de IA', 'WhatsApp y automatización', 'Pagos y comisiones', 'Otros']);
export const FREQUENCIES = Object.freeze(['once', 'monthly', 'annual']);
export const PERIODS = Object.freeze(['day', 'week', 'month']);
export const META_CATEGORY = 'Publicidad';

// ---------------------------------------------------------------- periods

// Monday of the ISO week of a date (the week key).
function mondayOf(date) {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((dow + 6) % 7));
}

export function bucketOf(date, period) {
  if (period === 'week') return mondayOf(date);
  if (period === 'month') return date.slice(0, 7);
  return date;
}

// Buckets covering from..to in order; the first and last are clipped to the range.
export function bucketList(from, to, period) {
  const out = [];
  for (const d of eachDate(from, to, 800)) {
    const key = bucketOf(d, period);
    const last = out[out.length - 1];
    if (last?.key === key) last.to = d;
    else out.push({ key, from: d, to: d });
  }
  return out;
}

// ---------------------------------------------------------------- recurring charges

const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate(); // month is 1-12
const pad = (n) => String(n).padStart(2, '0');

// Dates inside from..to on which a service is charged. Monthly: the billing day clamped to the month length; annual: the
// start date's month on the billing day; once: the start date. Never before the start date or after the end date.
export function chargeDates(service, from, to) {
  if (!service.active) return [];
  const start = service.startDate;
  const end = service.endDate || '9999-12-31';
  const day = service.billingDay || Number(start.slice(8, 10));
  const fits = (d) => d >= start && d <= end && d >= from && d <= to;
  if (service.frequency === 'once') return fits(start) ? [start] : [];
  const out = [];
  const startYear = Number(start.slice(0, 4));
  const startMonth = Number(start.slice(5, 7));
  const lastYear = Number(to.slice(0, 4));
  if (service.frequency === 'annual') {
    for (let y = startYear; y <= lastYear; y++) {
      const d = `${y}-${pad(startMonth)}-${pad(Math.min(day, daysInMonth(y, startMonth)))}`;
      if (fits(d)) out.push(d);
    }
    return out;
  }
  for (let y = startYear; y <= lastYear; y++) {
    for (let m = y === startYear ? startMonth : 1; m <= 12; m++) {
      const d = `${y}-${pad(m)}-${pad(Math.min(day, daysInMonth(y, m)))}`;
      if (d > to) return out;
      if (fits(d)) out.push(d);
    }
  }
  return out;
}

// ---------------------------------------------------------------- money in COP

// COP value of an amount in any currency on a day: COP is 1; else the live rate saved for that day (fx_rates), else the
// manual `financeRates` of the config, else the manual rate of a country with that currency. Unknown: flagged, not summed.
export function toCop(amount, currency, date, config, fxRates = {}) {
  const cur = String(currency || 'COP').toUpperCase();
  if (cur === 'COP') return { cop: amount, rateMissing: false };
  const live = pickRate(fxRates?.[cur], date);
  const manual = config.financeRates?.[cur];
  const country = Object.values(config.countries ?? {}).find((c) => c.currency === cur && c.rateToCop > 0)?.rateToCop;
  const found = live?.rate ?? (manual > 0 ? manual : country);
  return found > 0 ? { cop: amount * found, rateMissing: false } : { cop: 0, rateMissing: true };
}

// Every expense (service charge or manual entry) dated inside from..to, in COP, sorted by date.
export function expenseItems({ services = [], manual = [], from, to, config, fxRates = {} }) {
  const items = [];
  for (const s of services) {
    for (const date of chargeDates(s, from, to)) {
      items.push({ id: `s${s.id}:${date}`, kind: 'service', refId: s.id, name: s.name, category: s.category, date, amount: s.amount, currency: s.currency, ...toCop(s.amount, s.currency, date, config, fxRates), accountId: s.accountId ?? null, notes: s.notes ?? '' });
    }
  }
  for (const m of manual) {
    if (m.date < from || m.date > to) continue;
    items.push({ id: `m${m.id}`, kind: 'manual', refId: m.id, name: m.concept, category: m.category, date: m.date, amount: m.amount, currency: m.currency, ...toCop(m.amount, m.currency, m.date, config, fxRates), accountId: m.accountId ?? null, notes: m.notes ?? '' });
  }
  return items.sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date < b.date ? -1 : 1));
}

// ---------------------------------------------------------------- report

const matchesFilter = (filter, accountId) => filter === '' || (filter === 'none' ? accountId === null : filter === accountId);

export function buildFinanceReport({
  accounts = [], assignments = {}, comprobantes = [], insights = [], identities = {}, ads = {}, config, fxRates = {}, services = [], manual = [],
  from, to, today, period = 'month', accountId = '', accountMeta = {},
}) {
  const filter = accountId === '' || accountId === null || accountId === undefined ? '' : accountId === 'none' ? 'none' : Number(accountId);
  // Balances need every expense since the earliest opening date, the report only the ones in range.
  const start = [from, ...accounts.map((a) => a.openingDate)].sort()[0];
  const end = today > to ? today : to;
  const allItems = expenseItems({ services, manual, from: start, to: end, config, fxRates });
  const warnings = [];
  const missing = [...new Set(allItems.filter((i) => i.rateMissing).map((i) => i.currency))];
  for (const cur of missing) {
    warnings.push({ code: 'fx_missing_expense', currency: cur, message: `No hay tasa ${cur} → COP: los gastos en ${cur} no se suman. Defínela en Gastos → Servicios o espera a que se actualice la tasa.` });
  }

  const acc = buildAccountsReport({
    accounts, assignments, comprobantes, insights, identities, ads, config, fxRates, from, to, today, accountMeta,
    expenses: allItems.filter((i) => !i.rateMissing),
  });
  warnings.push(...acc.warnings);

  const payer = accounts.find((a) => a.paysMeta);
  const metaOwner = payer ? payer.id : null; // no paying account: the Meta line is "Sin cuenta"
  const metaShown = matchesFilter(filter, metaOwner);
  const inRangeItems = allItems.filter((i) => i.date >= from && i.date <= to && matchesFilter(filter, i.accountId));
  const buckets = bucketList(from, to, period).map((b) => ({ ...b, incomeCop: 0, metaCop: 0, expenseCop: 0, netCop: 0 }));
  const bucketByKey = new Map(buckets.map((b) => [b.key, b]));
  const at = (date) => bucketByKey.get(bucketOf(date, period));

  // Income: per account and per bucket (the same figures feed the Ingresos table and the totals).
  const incomeRow = (id, name, currency, country, days, native) => {
    const rows = buckets.map((b) => ({ key: b.key, native: 0, cop: 0, sales: 0 }));
    const byKey = new Map(rows.map((r) => [r.key, r]));
    for (const d of days) {
      const r = byKey.get(bucketOf(d.date, period));
      r.cop += d.incomeCop;
      r.sales += d.sales;
      r.native = r.native === null || (native ? d.incomeNative : d.incomeCop) === null ? null : r.native + (native ? d.incomeNative : d.incomeCop);
    }
    return { id, name, currency, country, buckets: rows, totalNative: rows.some((r) => r.native === null) ? null : rows.reduce((n, r) => n + r.native, 0), totalCop: rows.reduce((n, r) => n + r.cop, 0), totalSales: rows.reduce((n, r) => n + r.sales, 0) };
  };
  const incomeAccounts = acc.accounts.filter((a) => matchesFilter(filter, a.id)).map((a) => incomeRow(a.id, a.name, a.currency, a.country, a.daily, true));
  const noAccountShown = matchesFilter(filter, null);
  const incomeNone = incomeRow(null, 'Sin cuenta', 'COP', '', acc.noAccount.daily.map((d) => ({ ...d, incomeNative: d.incomeCop })), true);
  for (const row of [...incomeAccounts, ...(noAccountShown ? [incomeNone] : [])]) {
    row.buckets.forEach((r) => {
      at(r.key).incomeCop += r.cop;
    });
  }

  // Meta spend with IVA (read-only line) and the other expenses.
  const metaItems = [];
  if (metaShown) {
    for (const d of acc.metaDaily) {
      if (d.cop <= 0) continue;
      at(d.date).metaCop += d.cop;
      metaItems.push({ id: `meta:${d.date}`, kind: 'meta', refId: null, name: 'Publicidad Meta (con IVA)', category: META_CATEGORY, date: d.date, amount: d.cop, currency: 'COP', cop: d.cop, rateMissing: false, accountId: metaOwner, notes: '' });
    }
  }
  const byCategory = {};
  for (const i of inRangeItems) {
    if (i.rateMissing) continue;
    at(i.date).expenseCop += i.cop;
    byCategory[i.category] = (byCategory[i.category] ?? 0) + i.cop;
  }
  for (const b of buckets) b.netCop = b.incomeCop - b.metaCop - b.expenseCop;
  const sum = (k) => buckets.reduce((n, b) => n + b[k], 0);
  const totals = { incomeCop: sum('incomeCop'), metaCop: sum('metaCop'), expenseCop: sum('expenseCop'), byCategory };
  totals.netCop = totals.incomeCop - totals.metaCop - totals.expenseCop;

  const accountRows = acc.accounts.map((a) => ({
    ...a,
    netRangeCop: a.incomeRange.cop - a.expensesRange - (a.paysMeta ? a.spendRange : 0),
  }));

  return {
    range: { from, to }, period, today, accountFilter: filter, currency: config.currency, spendVatPct: acc.spendVatPct, categories: CATEGORIES,
    buckets, totals,
    accounts: accountRows, accountsTotal: acc.accountsTotal, coverage: acc.coverage,
    income: { accounts: incomeAccounts, noAccount: noAccountShown ? incomeNone : null },
    expenses: [...metaItems, ...inRangeItems].sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date < b.date ? 1 : -1)),
    warnings,
  };
}

