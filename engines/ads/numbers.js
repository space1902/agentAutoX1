// WhatsApp numbers <-> ads. An ad points to ONE number (as in Meta); a number can have many ads. The count is Meta's
// `mensajes` (conversations started that Meta attributes to the ads), not every WhatsApp message. Pure.
import { phoneKey } from '../warmup/registry.js';
import { scopeInsights } from './scope.js';

// Same key the registry uses ("57" + 10 digits = the 10 digits). null when it is not a plausible number (7-15 digits).
export function normalizeNumber(input) {
  const key = phoneKey(input);
  return key.length >= 7 && key.length <= 15 ? key : null;
}

// `assignments`: { adId: phoneKey }. Returns one entry per number with assigned ads (zeros when nothing happened in the
// range) and the same figures per ad. Spend is WITH IVA, converted to COP like the dashboard.
export function buildNumberReport({ assignments = {}, insights = [], config, fxRates = {}, from, to, accountMeta = {} }) {
  const inRange = insights.filter((r) => r.date >= from && r.date <= to && assignments[r.adId]);
  const vat = 1 + Math.max(0, Number(config.spendVatPct ?? 0)) / 100;
  const scoped = scopeInsights({ rows: inRange, accountMeta, config, fxRates });
  const byAd = {};
  const slot = (adId) => (byAd[adId] ??= { mensajes: 0, gasto: 0 });
  for (const r of inRange) slot(r.adId).mensajes += r.mensajes ?? 0;
  for (const r of scoped.rows) slot(r.adId).gasto += r.gasto * vat;
  const numbers = new Map();
  for (const [adId, key] of Object.entries(assignments)) {
    const n = numbers.get(key) ?? { key, adIds: [], mensajes: 0, gasto: 0 };
    n.adIds.push(adId);
    n.mensajes += byAd[adId]?.mensajes ?? 0;
    n.gasto += byAd[adId]?.gasto ?? 0;
    numbers.set(key, n);
  }
  for (const n of numbers.values()) n.adIds.sort();
  return { range: { from, to }, numbers: [...numbers.values()].sort((a, b) => a.key.localeCompare(b.key)), byAd, warnings: scoped.warnings };
}
