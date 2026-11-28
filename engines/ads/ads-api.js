// Command layer of the ads engine (used by ads-cli.js and the tests). The Meta token is read ONLY from the
// AGENTAUTO_META_TOKEN environment variable; it is never stored, logged or returned.
import { ACCOUNT_RE, SelectionError, accountsOf, allTokens, parseAccountsArg, redactAll, slugify, targetsFor, tokenFor } from './portfolios.js';
import { DEFAULT_CONFIG, ConfigError, adsDir, ensureMigrated, loadConfig, saveConfig } from './config.js';
import { MetaApi, friendlyMetaError } from './meta-api.js';
import { ScopeError, accountMetaOf, foreignCurrencyAccounts, parseNamePrefixes } from './scope.js';
import { fetchAccount } from './meta-data.js';
import { fxSummary, refreshFxRates, resolveRate } from './fx.js';
import { HoursError, parseHoursArg } from './hours.js';
import { buildReport, isMonitored } from './report.js';
import { buildAccountsReport } from './accounts.js';
import { CATEGORIES, FREQUENCIES, PERIODS, buildFinanceReport, expenseItems } from './finance.js';
import { buildNumberReport, normalizeNumber } from './numbers.js';
import { COUNTRY_NAMES } from './country.js';
import { isInactiveStatus } from './metrics.js';
import { existsSync } from 'node:fs';
import { AlertsConfigError, ALERTS_DEFAULTS, loadAlertsConfig, saveAlertsConfig } from './monitor/alerts-config.js';
import { monitorDbPath, readWaStatus } from './monitor/runner.js';
import { createStore as createMonitorStore } from './monitor/store.js';
import { runTick } from './tick.js';
import { computeChanges } from './budget.js';
import { buildBudgetPlan, collectChanges, planDataStart } from './budget-plan.js';
import { probeActivities } from './activities.js';
import { buildTracking, raisesByAd } from './tracking.js';
import { openStoreAt } from './store.js';
import { DEFAULT_TIMEZONE, historyInfo, redact, runAutoSync, runSync } from './sync.js';
import { addDays, daysBetween, isIsoDate, localParts } from './time.js';

export const TOKEN_ENV = 'AGENTAUTO_META_TOKEN';
const MAX_RANGE_DAYS = 370;
// 'ct' is the legacy name of the campaign grouping (the report never merges campaigns by CT code anymore).
const GROUPS = ['campaign', 'ct', 'ad'];
const COMMANDS = ['sync', 'report', 'vouchers', 'status', 'test-token', 'config-get', 'config-set', 'tick', 'decisions', 'decision-status', 'alerts-config-get', 'alerts-config-set', 'alerts-recent', 'wa-status', 'tracking', 'comprobante-country', 'comprobante-ad', 'comprobante-value', 'comprobante-accept', 'comprobante-reject', 'budget-plan', 'activities-probe', 'fx-refresh', 'portfolio-add', 'account-add', 'number-ads', 'number-assign', 'number-clear', 'finance-report', 'finance-service-save', 'finance-service-delete', 'finance-expense-save', 'finance-expense-delete', 'money-accounts', 'money-account-save', 'money-account-delete', 'money-assign', 'money-report'];
const MAX_VALUE_OVERRIDE = 100_000_000;
const DECISION_STATUSES = ['pending', 'done', 'ignored'];

export class AdsError extends Error {}

const MAX_MONEY_BALANCE = 1e12;
const MAX_ASSIGN = 5000;

// Every monitored ad known to the database (Meta ad list plus ads seen only in insights), active ones first.
function adCatalog(store, config) {
  const identities = store.identities();
  const rows = new Map();
  for (const [adId, ad] of Object.entries(store.adsWithFirstSpend())) {
    const id = identities[adId];
    rows.set(adId, { adId, name: ad.name || id?.adName || `Anuncio ${adId}`, campaignId: ad.campaignId || id?.campaignId || '', campaignName: ad.campaignName || id?.campaignName || '', status: ad.effectiveStatus || '', firstSpendDate: ad.firstSpendDate ?? null });
  }
  for (const [adId, id] of Object.entries(identities)) {
    if (!rows.has(adId)) rows.set(adId, { adId, name: id.adName || `Anuncio ${adId}`, campaignId: id.campaignId, campaignName: id.campaignName, status: '', firstSpendDate: null });
  }
  return [...rows.values()]
    .filter((a) => isMonitored(a.campaignName, config.campaignPrefix))
    .map((a) => ({ ...a, active: Boolean(a.status) && !isInactiveStatus(a.status) }))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.campaignName.localeCompare(b.campaignName, 'es', { numeric: true }) || a.name.localeCompare(b.name, 'es', { numeric: true }));
}

function parseAdIds(args) {
  const adIds = Array.isArray(args?.adIds) ? args.adIds.map(String) : [];
  if (!adIds.length || adIds.length > MAX_ASSIGN || !adIds.every((id) => /^\d{5,25}$/.test(id))) throw new AdsError('Los anuncios no son válidos.');
  return adIds;
}

const MAX_AMOUNT = 1e12;

// Shared fields of a service / manual expense: amount, currency, account, notes.
function parseMoneyFields(args, { accounts }) {
  const amount = typeof args.amount === 'number' || typeof args.amount === 'string' ? Number(args.amount) : NaN;
  if (args.amount === '' || args.amount === null || args.amount === undefined || !Number.isFinite(amount) || amount < 0 || amount > MAX_AMOUNT) throw new AdsError('El monto debe ser un número mayor o igual a 0.');
  const currency = String(args.currency ?? 'COP').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new AdsError('La moneda debe tener 3 letras (COP, USD, MXN...).');
  const rawAccount = args.accountId === undefined || args.accountId === null || args.accountId === '' ? null : Number(args.accountId);
  if (rawAccount !== null && !accounts.some((a) => a.id === rawAccount)) throw new AdsError('No encuentro esa cuenta.');
  const notes = String(args.notes ?? '').trim();
  if (notes.length > 500) throw new AdsError('Las notas pueden tener hasta 500 caracteres.');
  const category = String(args.category ?? '');
  if (!CATEGORIES.includes(category)) throw new AdsError('Elige una categoría de la lista.');
  return { amount, currency, accountId: rawAccount, notes, category };
}

function parseId(args) {
  const id = args.id === undefined || args.id === null || args.id === '' ? null : Number(args.id);
  if (id !== null && (!Number.isInteger(id) || id <= 0)) throw new AdsError('El registro no es válido.');
  return id;
}

function parseService(args, ctx) {
  const name = String(args.name ?? '').trim();
  if (!name || name.length > 80) throw new AdsError('El servicio necesita un nombre de hasta 80 caracteres.');
  const f = parseMoneyFields(args, ctx);
  if (!FREQUENCIES.includes(args.frequency)) throw new AdsError('La frecuencia debe ser única, mensual o anual.');
  const startDate = String(args.startDate ?? '');
  if (!isIsoDate(startDate)) throw new AdsError('La fecha de inicio debe tener el formato AAAA-MM-DD.');
  const endDate = args.endDate === undefined || args.endDate === null ? '' : String(args.endDate);
  if (endDate && !isIsoDate(endDate)) throw new AdsError('La fecha de fin debe tener el formato AAAA-MM-DD o quedar vacía.');
  if (endDate && endDate < startDate) throw new AdsError('La fecha de fin debe ser posterior a la de inicio.');
  const billingDay = args.billingDay === undefined || args.billingDay === null || args.billingDay === '' ? Number(startDate.slice(8, 10)) : Number(args.billingDay);
  if (!Number.isInteger(billingDay) || billingDay < 1 || billingDay > 31) throw new AdsError('El día de cobro debe estar entre 1 y 31.');
  return { id: parseId(args), name, ...f, frequency: args.frequency, startDate, endDate, billingDay, active: args.active !== false && args.active !== 'false' };
}

function parseExpense(args, ctx) {
  const concept = String(args.concept ?? '').trim();
  if (!concept || concept.length > 120) throw new AdsError('El gasto necesita un concepto de hasta 120 caracteres.');
  const date = String(args.date ?? '');
  if (!isIsoDate(date)) throw new AdsError('La fecha debe tener el formato AAAA-MM-DD.');
  return { id: parseId(args), concept, date, ...parseMoneyFields(args, ctx) };
}

// A money account as the UI sees it: the currency follows the config of its country.
function moneyAccountView(a, config) {
  return { ...a, countryName: COUNTRY_NAMES[a.country] ?? a.country, currency: config.countries?.[a.country]?.currency ?? 'COP' };
}

// Validates the payload of money-account-save against the stored accounts; `today` fills in the opening date.
function parseMoneyAccount(args, { config, accounts, today }) {
  const id = args.id === undefined || args.id === null || args.id === '' ? null : Number(args.id);
  if (id !== null && (!Number.isInteger(id) || id <= 0)) throw new AdsError('La cuenta no es válida.');
  const name = String(args.name ?? '').trim();
  if (!name || name.length > 60) throw new AdsError('La cuenta necesita un nombre de hasta 60 caracteres.');
  if (accounts.some((a) => a.id !== id && a.name.toLowerCase() === name.toLowerCase())) throw new AdsError(`Ya existe una cuenta llamada «${name}».`);
  const country = String(args.country ?? '').trim().toUpperCase();
  // A new account needs an enabled country; an existing one may keep its own even if it was disabled later.
  const keeps = id !== null && accounts.some((a) => a.id === id && a.country === country);
  if (!keeps && !(config.enabledCountries ?? []).includes(country)) throw new AdsError('Elige un país de los habilitados en la configuración de Anuncios.');
  const balance = args.openingBalance === undefined || args.openingBalance === null || args.openingBalance === '' ? 0 : Number(args.openingBalance);
  if (!Number.isFinite(balance) || Math.abs(balance) > MAX_MONEY_BALANCE) throw new AdsError('El saldo inicial debe ser un número.');
  const openingDate = args.openingDate === undefined || args.openingDate === null || args.openingDate === '' ? today : String(args.openingDate);
  if (!isIsoDate(openingDate)) throw new AdsError('La fecha de apertura debe tener el formato AAAA-MM-DD.');
  return { id, name, country, openingBalance: balance, openingDate, paysMeta: args.paysMeta === true || args.paysMeta === 'true' };
}

// ["--from", "2026-10-01", "--stdin"] -> { from: "2026-10-01", stdin: true }
export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

function checkRange({ from, to }) {
  if (!isIsoDate(from) || !isIsoDate(to)) throw new AdsError('Las fechas deben tener el formato AAAA-MM-DD.');
  if (from > to || daysBetween(from, to) > MAX_RANGE_DAYS) throw new AdsError(`El rango de fechas no es válido (máximo ${MAX_RANGE_DAYS} días).`);
}

// Config countries with the live rate (latest saved) as rateToCop where the country follows it: what the SQL views use.
function effectiveCountries(config, fxRates) {
  return Object.fromEntries(
    Object.entries(config.countries).map(([code, c]) => {
      const r = resolveRate(config, code, '9999-12-31', fxRates);
      return [code, r.mode === 'auto' ? { ...c, rateToCop: r.rate } : c];
    }),
  );
}

const accountTimezone = (store) => store.getKv('account')?.timezone || DEFAULT_TIMEZONE;

// Spanish text for a failed account lookup (never includes a token: MetaApi already scrubbed the message).
function friendlyAccountError(error) {
  const code = error?.code;
  if (code === 100 || code === 803 || error?.status === 404) {
    return 'No encuentro esa cuenta publicitaria en Meta, o este portafolio no tiene permiso para verla. Revisa el número y que la cuenta esté asignada al usuario del sistema de este portafolio.';
  }
  return friendlyMetaError(error);
}

// Selection / filter arguments of sync, report and vouchers; invalid values become AdsError (Spanish message).
function scopeArgs(args, config) {
  try {
    return { selection: parseAccountsArg(args.accounts, config), names: parseNamePrefixes(args.name) };
  } catch (error) {
    if (error instanceof SelectionError || error instanceof ScopeError) throw new AdsError(error.message);
    throw error;
  }
}

function uniqueSlug(config, name) {
  const taken = new Set(config.portfolios.map((p) => p.id));
  if (taken.size === 0) return 'principal'; // the first portfolio keeps the original token entry
  const base = slugify(name);
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base.slice(0, 37)}-${n}`;
  return slug;
}

export async function runAdsCommand(command, args, { dataDir, env = process.env, fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  if (!COMMANDS.includes(command)) throw new AdsError(`Comando de anuncios no permitido: ${command}.`);
  const token = String(env[TOKEN_ENV] ?? '').trim();

  ensureMigrated(dataDir);
  if (command === 'config-get') return { config: loadConfig(dataDir), defaults: DEFAULT_CONFIG };
  if (command === 'config-set') {
    try {
      return { config: saveConfig(dataDir, args ?? {}) };
    } catch (error) {
      if (error instanceof ConfigError) throw new AdsError(error.message);
      throw error;
    }
  }

  if (command === 'alerts-config-get') return { config: loadAlertsConfig(dataDir), defaults: ALERTS_DEFAULTS };
  if (command === 'alerts-config-set') {
    try {
      return { config: saveAlertsConfig(dataDir, args ?? {}) };
    } catch (error) {
      if (error instanceof AlertsConfigError) throw new AdsError(error.message);
      throw error;
    }
  }
  if (command === 'wa-status') return readWaStatus(dataDir);
  if (command === 'alerts-recent') {
    if (!existsSync(monitorDbPath(dataDir))) return { alerts: [], pausedUntil: null };
    const monitorStore = createMonitorStore(monitorDbPath(dataDir));
    try {
      return { alerts: monitorStore.recentAlerts(60), pausedUntil: monitorStore.getKv('pausedUntil') };
    } finally {
      monitorStore.close();
    }
  }

  const config = loadConfig(dataDir);
  const tokens = allTokens(env, config);
  const everyToken = [...Object.values(tokens), token];

  // Token check of one portfolio: who the token belongs to and which ad accounts it can see (to offer them as quick picks).
  if (command === 'test-token') {
    const slug = String(args.portfolio ?? '').trim() || (config.portfolios.some((p) => p.id === 'principal') ? 'principal' : (config.portfolios[0]?.id ?? 'principal'));
    const portfolioToken = tokenFor(env, slug);
    if (!portfolioToken) throw new AdsError('Falta el token de Meta de este portafolio. Pégalo en la configuración de Anuncios.');
    const api = new MetaApi({ token: portfolioToken, version: config.graphVersion, fetchImpl, now });
    try {
      const me = await api.get('/me', { fields: 'id,name' });
      let accounts = [];
      try {
        const rows = await api.getAll('/me/adaccounts', { fields: 'id,name,currency,timezone_name,account_status', limit: 100 });
        accounts = rows.filter((r) => ACCOUNT_RE.test(String(r.id ?? ''))).map((r) => ({ id: r.id, name: r.name ?? '', currency: r.currency ?? '', timezone: r.timezone_name ?? '', status: r.account_status ?? null }));
      } catch {
        /* listing is a nicety: a token that can read /me but not list accounts is still valid */
      }
      return { portfolio: slug, name: me.name ?? '', id: String(me.id ?? ''), accounts };
    } catch (error) {
      throw new AdsError(redactAll(friendlyMetaError(error), everyToken));
    }
  }

  // Creates a portfolio (its token is stored by the app, never here). Returns the slug the token entry is derived from.
  if (command === 'portfolio-add') {
    const name = String(args.name ?? '').trim();
    if (!name) throw new AdsError('El portafolio necesita un nombre.');
    const id = uniqueSlug(config, name);
    try {
      const saved = saveConfig(dataDir, { portfolios: [...config.portfolios, { id, name, accounts: [] }] });
      return { portfolio: { id, name: saved.portfolios.find((p) => p.id === id).name }, config: saved };
    } catch (error) {
      if (error instanceof ConfigError) throw new AdsError(error.message);
      throw error;
    }
  }

  // Adds an ad account to a portfolio ONLY after Meta confirms the portfolio's token can read it; nothing is saved otherwise.
  if (command === 'account-add') {
    const portfolio = config.portfolios.find((p) => p.id === String(args.portfolio ?? ''));
    if (!portfolio) throw new AdsError('No encuentro ese portafolio.');
    const raw = String(args.account ?? '').trim();
    const id = /^\d+$/.test(raw) ? `act_${raw}` : raw;
    if (!ACCOUNT_RE.test(id)) throw new AdsError('La cuenta publicitaria debe verse como act_1234567890.');
    const owner = config.portfolios.find((p) => p.accounts.some((a) => a.id === id));
    if (owner) throw new AdsError(`Esa cuenta ya está en tu configuración (portafolio «${owner.name}»).`);
    const portfolioToken = tokenFor(env, portfolio.id);
    if (!portfolioToken) throw new AdsError(`Falta el token de Meta del portafolio «${portfolio.name}». Pégalo antes de agregar cuentas.`);
    let info;
    try {
      info = await fetchAccount(new MetaApi({ token: portfolioToken, version: config.graphVersion, fetchImpl, now }), id);
    } catch (error) {
      throw new AdsError(redactAll(friendlyAccountError(error), everyToken));
    }
    const account = { id, name: String(args.name ?? '').trim() || info.name || id, currency: info.currency || '', timezone: info.timezone || '' };
    try {
      const saved = saveConfig(dataDir, { portfolios: config.portfolios.map((p) => (p.id === portfolio.id ? { ...p, accounts: [...p.accounts, account] } : p)) });
      const store = openStoreAt(dataDir);
      try {
        store.setAccountInfo(id, { name: info.name || account.name, timezone: account.timezone || DEFAULT_TIMEZONE, currency: account.currency || config.currency });
      } finally {
        store.close();
      }
      return { account: saved.portfolios.find((p) => p.id === portfolio.id).accounts.find((a) => a.id === id), accountStatus: info.status, config: saved };
    } catch (error) {
      if (error instanceof ConfigError) throw new AdsError(error.message);
      throw error;
    }
  }

  const store = openStoreAt(dataDir);
  try {
    // Views for the Analista see the live rate (latest saved) wherever the country follows it.
    const fxRates = store.fxRates();
    store.setCountryRates(effectiveCountries(config, fxRates));
    store.setSpendVat(config.spendVatPct);
    store.setExcludedAccounts(foreignCurrencyAccounts(config, store));
    // Live exchange rates: fetched on each data refresh (the app calls this; there is no background polling). Needs no
    // token; a failed fetch keeps the last saved rate and is reported in `errors`.
    if (command === 'fx-refresh') {
      const tz = accountTimezone(store);
      const date = localParts(now(), tz).date;
      const result = await refreshFxRates({ store, config, today: date, fetchImpl, now, extraCurrencies: [...store.financeServices().map((s) => s.currency), ...store.financeExpenses().map((e) => e.currency)] });
      const saved = store.fxRates();
      store.setCountryRates(effectiveCountries(config, saved));
      return { ...result, today: date, fx: fxSummary(config, saved, date) };
    }
    if (command === 'sync' && (args.auto === true || args.auto === 'true')) {
      return await runAutoSync({ store, config, token, tokens, targets: targetsFor(config, scopeArgs(args, config).selection), fetchImpl, now });
    }
    if (command === 'sync') {
      checkRange(args);
      return await runSync({ store, config, token, tokens, targets: targetsFor(config, scopeArgs(args, config).selection), from: args.from, to: args.to, fetchImpl, now });
    }

    if (command === 'tick') {
      const result = await runTick({ store, config, token, tokens, fetchImpl, now, force: args.force === true || args.force === 'true' });
      // The Analista measures the real outcome of its recommendations once a day. It never blocks or breaks the tick.
      try {
        const { runDailyLearning } = await import('../agent/learning-daily.js');
        result.learning = runDailyLearning({ dataDir, now: now() });
      } catch (error) {
        result.learning = { error: String(error?.message ?? error) };
      }
      return result;
    }
    if (command === 'decisions') {
      return { decisions: store.decisions(), activitiesOk: store.getKv('activitiesOk'), lastSnapshot: store.getKv('lastSnapshot'), lifecycle: config.lifecycle };
    }
    if (command === 'decision-status') {
      const id = Number(args.id);
      if (!Number.isInteger(id) || id <= 0 || !DECISION_STATUSES.includes(args.status)) throw new AdsError('La decisión o el estado no son válidos.');
      if (!store.setDecisionStatus(id, args.status, now())) throw new AdsError('No encuentro esa decisión.');
      return { id, status: args.status };
    }

    if (command === 'comprobante-country') {
      if (!/^[0-9a-f]{20}$/.test(String(args.key ?? '')) || !/^([A-Z]{2})?$/.test(String(args.code === true ? '' : (args.code ?? '')))) {
        throw new AdsError('El comprobante o el país no son válidos.');
      }
      store.setCountryOverride(args.key, args.code === true ? '' : (args.code ?? ''), now());
      return { key: args.key, country: args.code === true ? '' : (args.code ?? '') };
    }
    // Assign the ad of a payment whose sheet row did not capture it (--ad with no value removes it). Only the local
    // database changes; the sheet is never written. The ad must be one Meta already reported, to catch typos.
    if (command === 'comprobante-ad') {
      const adId = args.ad === true ? '' : String(args.ad ?? '');
      if (!/^[0-9a-f]{20}$/.test(String(args.key ?? '')) || !/^(\d{5,25})?$/.test(adId)) throw new AdsError('El comprobante o el anuncio no son válidos.');
      if (adId && !store.db.prepare('SELECT 1 FROM ads WHERE ad_id = ? UNION SELECT 1 FROM insights WHERE ad_id = ? LIMIT 1').get(adId, adId)) {
        throw new AdsError(`No encuentro el anuncio ${adId} en tus cuentas; sincroniza primero o revisa el ID.`);
      }
      if (!store.setAdOverride(args.key, adId, now())) throw new AdsError('Ese comprobante no está guardado.');
      return { key: args.key, adId };
    }
    // Correct the amount of a payment (--valor with no value removes the correction). A positive whole number up to
    // 100,000,000, in the same unit as the sheet. Only the local database changes; the sheet is never written.
    if (command === 'comprobante-value') {
      if (!/^[0-9a-f]{20}$/.test(String(args.key ?? ''))) throw new AdsError('El comprobante no es válido.');
      const raw = args.valor === undefined || args.valor === true ? '' : String(args.valor).trim();
      let valor = null;
      if (raw !== '') {
        valor = /^\d{1,9}$/.test(raw) ? Number(raw) : NaN;
        if (!Number.isInteger(valor) || valor < 1 || valor > MAX_VALUE_OVERRIDE) throw new AdsError('El monto debe ser un número entero positivo de hasta 100.000.000.');
      }
      if (!store.setValueOverride(args.key, valor, now())) throw new AdsError('No encuentro ese comprobante.');
      return { key: args.key, valor };
    }
    // Accept (or undo with --undo) a payment by hand. Only the local database changes; the sheet is never written.
    if (command === 'comprobante-accept') {
      if (!/^[0-9a-f]{20}$/.test(String(args.key ?? ''))) throw new AdsError('El comprobante no es válido.');
      const accepted = !(args.undo === true || args.undo === 'true');
      // A discarded payment must be restored first (comprobante-reject --undo): accepting never silently overrides it.
      if (accepted && store.isRejected(args.key)) throw new AdsError('Ese comprobante está descartado. Restáuralo antes de validarlo.');
      if (!store.setAccepted(args.key, accepted, now())) throw new AdsError('No encuentro ese comprobante.');
      return { key: args.key, accepted };
    }
    // Discard (or restore with --undo) a payment by hand: it stops counting everywhere. Local database only.
    if (command === 'comprobante-reject') {
      if (!/^[0-9a-f]{20}$/.test(String(args.key ?? ''))) throw new AdsError('El comprobante no es válido.');
      const rejected = !(args.undo === true || args.undo === 'true');
      if (!store.setRejected(args.key, rejected, now())) throw new AdsError('No encuentro ese comprobante.');
      return { key: args.key, rejected };
    }
    if (command === 'activities-probe') {
      if (!token) throw new AdsError('Falta el token de Meta.');
      const since = args.since && isIsoDate(args.since) ? args.since : '2026-10-01';
      try {
        return await probeActivities({ api: new MetaApi({ token, version: config.graphVersion, fetchImpl, now }), config, since });
      } catch (error) {
        throw new AdsError(redact(friendlyMetaError(error), token));
      }
    }

    const timezone = accountTimezone(store);
    const today = localParts(now(), timezone).date;
    // ---- WhatsApp number of each ad (one number per ad, many ads per number). The count is Meta's `mensajes`.
    if (command === 'number-ads') {
      checkRange(args ?? {});
      const numbers = store.adNumbers();
      const report = buildNumberReport({ assignments: numbers, insights: store.insightsBetween(args.from, args.to), config, fxRates, from: args.from, to: args.to, accountMeta: accountMetaOf(config, store) });
      const known = new Set();
      const adsList = adCatalog(store, config).map((a) => {
        known.add(a.adId);
        return { ...a, phone: numbers[a.adId] ?? null, mensajes: report.byAd[a.adId]?.mensajes ?? 0, gasto: report.byAd[a.adId]?.gasto ?? 0 };
      });
      return { range: report.range, today, ads: adsList, numbers: report.numbers, warnings: report.warnings };
    }
    if (command === 'number-assign') {
      const adIds = parseAdIds(args);
      const phone = normalizeNumber(args.phone);
      if (!phone) throw new AdsError('El número debe tener entre 7 y 15 dígitos (para Colombia, 10 dígitos que empiecen por 3).');
      const { moved } = store.assignAdNumbers(adIds, phone, now());
      return { assigned: adIds.length, phone, moved };
    }
    if (command === 'number-clear') return { cleared: store.clearAdNumbers(parseAdIds(args)) };

    // ---- finance: income, expenses (services, manual, Meta) and balances per money account
    if (command === 'finance-report') {
      checkRange(args ?? {});
      const period = args.period ?? 'month';
      if (!PERIODS.includes(period)) throw new AdsError('El periodo debe ser día, semana o mes.');
      const accounts = store.moneyAccounts();
      const start = [args.from, ...accounts.map((a) => a.openingDate)].sort()[0];
      const end = today > args.to ? today : args.to;
      const services = store.financeServices();
      const manualAll = store.financeExpenses();
      const report = buildFinanceReport({
        accounts, assignments: store.moneyAssignments(), comprobantes: store.comprobantesBetween(start, end), insights: store.insightsBetween(start, end),
        identities: store.identities(), ads: store.adsMap(), config, fxRates, accountMeta: accountMetaOf(config, store),
        services, manual: manualAll, from: args.from, to: args.to, today, period, accountId: args.accountId ?? '',
      });
      return {
        ...report,
        accountList: accounts.map((a) => moneyAccountView(a, config)),
        services,
        manual: manualAll.filter((m) => m.date >= args.from && m.date <= args.to),
        rates: config.financeRates ?? {},
        countries: (config.enabledCountries ?? []).map((code) => ({ country: code, name: COUNTRY_NAMES[code] ?? code, currency: config.countries?.[code]?.currency ?? 'COP' })),
        fx: fxSummary(config, fxRates, args.to),
      };
    }
    if (command === 'finance-service-save') {
      const p = parseService(args ?? {}, { accounts: store.moneyAccounts() });
      const id = store.saveFinanceService(p, now());
      if (id === null) throw new AdsError('No encuentro ese servicio.');
      return { service: store.financeServices().find((x) => x.id === id) };
    }
    if (command === 'finance-service-delete') {
      const id = Number(args?.id);
      if (!Number.isInteger(id) || !store.deleteFinanceService(id)) throw new AdsError('No encuentro ese servicio.');
      return { id };
    }
    if (command === 'finance-expense-save') {
      const p = parseExpense(args ?? {}, { accounts: store.moneyAccounts() });
      const id = store.saveFinanceExpense(p, now());
      if (id === null) throw new AdsError('No encuentro ese gasto.');
      return { expense: store.financeExpenses().find((x) => x.id === id) };
    }
    if (command === 'finance-expense-delete') {
      const id = Number(args?.id);
      if (!Number.isInteger(id) || !store.deleteFinanceExpense(id)) throw new AdsError('No encuentro ese gasto.');
      return { id };
    }

    // ---- money accounts: where the payments of each ad land (stored apart from the sheet)
    if (command === 'money-accounts') {
      const stored = store.moneyAccounts();
      const assignments = store.moneyAssignments();
      const adsList = adCatalog(store, config).map((a) => ({ ...a, moneyAccountId: assignments[a.adId] ?? null }));
      return {
        accounts: stored.map((a) => moneyAccountView(a, config)),
        ads: adsList,
        countries: (config.enabledCountries ?? []).map((code) => ({ country: code, name: COUNTRY_NAMES[code] ?? code, currency: config.countries?.[code]?.currency ?? 'COP' })),
        today,
      };
    }
    if (command === 'money-account-save') {
      const p = parseMoneyAccount(args ?? {}, { config, accounts: store.moneyAccounts(), today });
      let id = p.id;
      if (id === null) id = store.createMoneyAccount(p, now());
      else if (!store.updateMoneyAccount(id, p, now())) throw new AdsError('No encuentro esa cuenta.');
      return { account: moneyAccountView(store.moneyAccounts().find((a) => a.id === id), config) };
    }
    if (command === 'money-account-delete') {
      const id = Number(args?.id);
      const result = Number.isInteger(id) && id > 0 ? store.deleteMoneyAccount(id) : { deleted: false };
      if (!result.deleted) throw new AdsError('No encuentro esa cuenta.');
      return { id, unassigned: result.unassigned };
    }
    // Points ads at a money account (accountId null/absent = unassign them).
    if (command === 'money-assign') {
      const adIds = Array.isArray(args?.adIds) ? args.adIds.map(String) : [];
      if (!adIds.length || adIds.length > MAX_ASSIGN || !adIds.every((id) => /^\d{5,25}$/.test(id))) throw new AdsError('Los anuncios no son válidos.');
      const accountId = args.accountId === undefined || args.accountId === null || args.accountId === '' ? null : Number(args.accountId);
      if (accountId !== null && !store.moneyAccounts().some((a) => a.id === accountId)) throw new AdsError('No encuentro esa cuenta.');
      store.assignAds(adIds, accountId);
      return { assigned: adIds.length, accountId };
    }
    if (command === 'money-report') {
      checkRange(args ?? {});
      if (args.country && !/^(all|-|[A-Z]{2})$/.test(args.country)) throw new AdsError('El país debe ser un código de 2 letras o «all».');
      const accounts = store.moneyAccounts();
      // Balances run from each account's opening date, so the data must reach back to the earliest one.
      const start = [args.from, ...accounts.map((a) => a.openingDate)].sort()[0];
      const end = today > args.to ? today : args.to;
      return buildAccountsReport({
        accounts,
        assignments: store.moneyAssignments(),
        comprobantes: store.comprobantesBetween(start, end),
        insights: store.insightsBetween(start, end),
        identities: store.identities(),
        ads: store.adsMap(),
        config, fxRates, accountMeta: accountMetaOf(config, store),
        expenses: expenseItems({ services: store.financeServices(), manual: store.financeExpenses(), from: start, to: end, config, fxRates }).filter((i) => !i.rateMissing),
        from: args.from, to: args.to, today, country: args.country ?? '',
      });
    }

    const budgetChanges = () => computeChanges({ histories: store.budgetHistories(), events: store.budgetEvents() });
    if (command === 'tracking') {
      return buildTracking({ insights: store.insightsBetween(addDays(today, -60), today), ads: store.adsWithFirstSpend(), changes: budgetChanges(), config, today });
    }
    // Budget timeline + suggested next budget per campaign. Reads stored data only (no Meta request, nothing is changed).
    if (command === 'budget-plan') {
      checkRange(args);
      if (args.country && args.country !== true && !/^(all|-|[A-Z]{2})$/.test(args.country)) throw new AdsError('El país debe ser un código de 2 letras o «all».');
      const scope = scopeArgs(args, config);
      const events = store.budgetEvents();
      const histories = store.budgetHistories();
      const start = planDataStart({ changes: collectChanges({ events, histories }), from: args.from, today, life: config.lifecycle });
      return buildBudgetPlan({
        insights: store.insightsBetween(start, today),
        comprobantes: store.comprobantesBetween(start, today),
        identities: store.identities(),
        ads: store.adsWithFirstSpend(),
        config,
        fxRates,
        accountMeta: accountMetaOf(config, store),
        accounts: scope.selection,
        names: scope.names,
        country: args.country === true ? '' : (args.country ?? ''),
        events,
        histories,
        today,
        from: args.from,
        to: args.to,
      });
    }
    if (command === 'status') {
      return {
        // True when ANY portfolio has a token; the per-portfolio presence is listed apart (never the values).
        tokenPresent: Boolean(token) || Object.keys(tokens).length > 0,
        portfolios: config.portfolios.map((p) => ({ id: p.id, tokenPresent: Boolean(tokens[p.id]) })),
        lastSync: store.getKv('lastSync') ?? { meta: null, sheet: null, metaError: null, sheetError: null },
        counts: store.counts(),
        account: store.getKv('account'),
        history: historyInfo(store),
        today,
        dbPath: `${adsDir(dataDir)}/ads.db`,
      };
    }

    // vouchers: the payments list of any range (the Comprobantes card has its own dates). Same rules as the report, but
    // without Meta data, so it is cheap.
    if (command === 'vouchers') {
      checkRange(args);
      if (args.country && args.country !== true && !/^(all|-|[A-Z]{2})$/.test(args.country)) throw new AdsError('El país debe ser un código de 2 letras o «all».');
      const scope = scopeArgs(args, config);
      const { comprobantes, reviewCount, range, notes } = buildReport({
        insights: [],
        comprobantes: store.comprobantesBetween(args.from, args.to),
        identities: store.identities(),
        ads: scope.selection.all && !scope.names.length ? {} : store.adsMap(),
        accounts: scope.selection,
        names: scope.names,
        accountMeta: accountMetaOf(config, store),
        config,
        fxRates,
        from: args.from,
        to: args.to,
        group: 'campaign',
        today,
        country: args.country === true ? '' : (args.country ?? ''),
      });
      return { range, comprobantes, reviewCount, notes };
    }

    // report
    checkRange(args);
    if (args.country && args.country !== true && !/^(all|-|[A-Z]{2})$/.test(args.country)) throw new AdsError('El país debe ser un código de 2 letras o «all».');
    const group = args.group ?? 'campaign';
    if (!GROUPS.includes(group)) throw new AdsError('La agrupación debe ser campaign o ad.');
    const scope = scopeArgs(args, config);
    let hours;
    try {
      hours = parseHoursArg(args.hours);
    } catch (error) {
      if (error instanceof HoursError) throw new AdsError(error.message);
      throw error;
    }
    // Insights and identities stay unfiltered here: the report needs every account to know which ad a payment belongs to.
    const report = buildReport({
      accounts: scope.selection,
      names: scope.names,
      accountMeta: accountMetaOf(config, store),
      insights: store.insightsBetween(args.from, args.to),
      hourlyInsights: store.hourlyBetween(args.from, args.to),
      comprobantes: store.comprobantesBetween(args.from, args.to),
      identities: store.identities(),
      ads: store.adsWithFirstSpend(),
      config,
      fxRates,
      from: args.from,
      to: args.to,
      group,
      today,
      hours,
      country: args.country === true ? '' : (args.country ?? ''),
      splitCountry: args.split === true || args.split === 'true',
      raises: raisesByAd({ insights: store.insightsBetween(addDays(today, -60), today), changes: budgetChanges(), today }),
    });
    return {
      ...report,
      today,
      timezone,
      history: historyInfo(store),
      lastSync: store.getKv('lastSync') ?? { meta: null, sheet: null, metaError: null, sheetError: null },
      settings: { campaignPrefix: config.campaignPrefix, flowPrefix: config.flowPrefix, validResult: config.validResult, autoRefreshMinutes: config.autoRefreshMinutes },
    };
  } finally {
    store.close();
  }
}
