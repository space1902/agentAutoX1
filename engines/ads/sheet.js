// Payments sheet ("Comprobantes"): download as CSV through the public gviz export and normalize the rows.
import { DEFAULT_SHEET_COLUMNS, REQUIRED_SHEET_COLUMNS } from './config.js';
import { cleanAdId, normalizeText, parseCsv, parseDateToIso, parseMoney } from './parse.js';

export class SheetError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SheetError';
    this.code = 'SHEET';
  }
}

// Header name per field (matched ignoring case and accents): the configured mapping over the defaults.
// An empty name means the field is not in the sheet.
export function columnNames(columns) {
  const merged = { ...DEFAULT_SHEET_COLUMNS, ...(columns ?? {}) };
  const out = {};
  for (const field of Object.keys(DEFAULT_SHEET_COLUMNS)) {
    const name = String(merged[field] ?? '').trim();
    out[field] = { label: name, key: normalizeText(name) };
  }
  return out;
}

// The value is always required; the result and the flow only when they are mapped. No result column = every row with a
// value is a sale (a sheet that only lists sales); no flow column = every row counts.
const FIELD_LABEL = { result: 'Resultado', valor: 'Valor', flow: 'Flujo' };
const requiredFields = (names) => [...REQUIRED_SHEET_COLUMNS, ...['result', 'flow'].filter((f) => names[f].key)];

const pad2 = (n) => String(n).padStart(2, '0');
const localIso = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

// "7/11" (day/month, no year), as a sales sheet often writes it: this year, or last year if that day has not come yet.
export function dayMonthToIso(value, today = localIso(new Date())) {
  const m = /^(\d{1,2})\/(\d{1,2})$/.exec(String(value ?? '').trim());
  if (!m) return null;
  const year = Number(today.slice(0, 4));
  for (const y of [year, year - 1]) {
    const iso = parseDateToIso(`${m[1]}/${m[2]}/${y}`);
    if (!iso) return null;
    if (iso <= today) return iso;
  }
  return null;
}
const sheetDate = (value, today) => parseDateToIso(value) ?? dayMonthToIso(value, today);

export function sheetCsvUrl(sheetId, tab) {
  const query = `tqx=${encodeURIComponent('out:csv')}&sheet=${encodeURIComponent(tab)}`;
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq?${query}`;
}

const unreadable = (detail) =>
  new SheetError(`No se pudo leer la hoja de pagos${detail ? ` (${detail})` : ''}. Revisa que esté compartida con «cualquier persona con el enlace» y que el ID y la pestaña sean correctos.`);

const sheetBase = (sheetId) => `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}`;

// The gviz export only returns the rows the sheet's active filter shows (a sales sheet filtered to one day or one
// product would lose every other sale). The CSV export of a tab returns every row whatever the filter, but it needs
// the tab's gid: read it from the public htmlview page, which lists each tab as {name, pageUrl ...gid=N}.
const unescapeJs = (s) => s.replace(/\\x([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\(.)/g, '$1');

export function tabGidFromHtmlview(html, tab) {
  const want = normalizeText(tab);
  for (const m of String(html ?? '').matchAll(/items\.push\(\{name: "((?:[^"\\]|\\.)*)", pageUrl: "((?:[^"\\]|\\.)*)"/g)) {
    if (normalizeText(unescapeJs(m[1])) !== want) continue;
    const gid = /[?&]gid=(-?\d+)/.exec(unescapeJs(m[2]))?.[1];
    if (gid) return gid;
  }
  return null;
}

async function fetchFullTabCsv({ sheetId, tab, fetchImpl }) {
  try {
    const page = await fetchImpl(`${sheetBase(sheetId)}/htmlview`, { redirect: 'follow' });
    if (!page?.ok) return null;
    const gid = tabGidFromHtmlview(await page.text(), tab);
    if (!gid) return null;
    const response = await fetchImpl(`${sheetBase(sheetId)}/export?format=csv&gid=${gid}`, { headers: { Accept: 'text/csv' }, redirect: 'follow' });
    if (!response?.ok) return null;
    const text = await response.text();
    return text.trimStart().startsWith('<') ? null : text;
  } catch {
    return null;
  }
}

export async function fetchSheetCsv(options) {
  return (await fetchSheetCsvInfo(options)).csv;
}

// `complete` is false when only the gviz export answered: it may be missing the rows the sheet's filter hides, so a
// row absent from it must not be taken as removed from the sheet.
export async function fetchSheetCsvInfo({ sheetId, tab, fetchImpl = globalThis.fetch }) {
  const full = await fetchFullTabCsv({ sheetId, tab, fetchImpl });
  if (full !== null) return { csv: full, complete: true };
  // Fallback: the gviz export (filtered rows only).
  let response;
  try {
    response = await fetchImpl(sheetCsvUrl(sheetId, tab), { headers: { Accept: 'text/csv' }, redirect: 'follow' });
  } catch {
    throw unreadable('sin conexión');
  }
  if (!response.ok) throw unreadable(`HTTP ${response.status}`);
  return { csv: await response.text(), complete: false };
}

// Rows of the sheet as plain objects. PRUEBA (test) rows are dropped; rows without any date are dropped.
// With no result column, a row with a value gets `validResult` as its result (it is a sale) and a row without one gets ''.
export function parseComprobantes(csvText, { columns, validResult = '', today } = {}) {
  const names = columnNames(columns);
  const head = String(csvText ?? '').trimStart().slice(0, 200).toLowerCase();
  if (!head) throw unreadable('la hoja llegó vacía');
  if (head.startsWith('<') || head.includes('<html')) throw unreadable('Google pidió iniciar sesión');

  const table = parseCsv(csvText);
  if (!table.length) throw unreadable('la hoja llegó vacía');
  const headers = table[0].map((h) => normalizeText(h));
  const index = {};
  for (const [field, { key }] of Object.entries(names)) index[field] = key ? headers.findIndex((h) => h === key) : -1;
  for (const field of requiredFields(names)) {
    if (!names[field].key) throw new SheetError(`Falta indicar qué columna de la hoja es «${FIELD_LABEL[field]}». Revisa las columnas en Anuncios → Configuración.`);
    if (index[field] === -1) throw new SheetError(`La hoja no tiene la columna «${names[field].label}». Revisa la pestaña y las columnas en Anuncios → Configuración.`);
  }
  if (index.voucherDate === -1 && index.registered === -1) {
    throw new SheetError('La hoja necesita al menos una columna de fecha. Revisa las columnas en Anuncios → Configuración.');
  }
  const cell = (r, field) => (index[field] >= 0 ? String(r[index[field]] ?? '').trim() : '');

  const rows = [];
  let skippedTests = 0;
  let skippedNoDate = 0;
  for (const r of table.slice(1)) {
    const valor = parseMoney(cell(r, 'valor'));
    const result = index.result >= 0 ? cell(r, 'result') : (valor > 0 ? String(validResult ?? '') : '');
    const flow = cell(r, 'flow');
    if ([result, flow, cell(r, 'clientName'), cell(r, 'payerName')].some((v) => normalizeText(v).includes('prueba'))) {
      skippedTests++;
      continue;
    }
    const voucherDay = sheetDate(cell(r, 'voucherDate'), today);
    const registeredDay = sheetDate(cell(r, 'registered'), today);
    // A payment cannot happen after it was registered: a later voucher date is a misread receipt, so the registration
    // day wins. Earlier voucher dates are real (paid one day, sent another) and are kept.
    const date = voucherDay && registeredDay && voucherDay > registeredDay ? registeredDay : (voucherDay ?? registeredDay);
    if (!date) {
      skippedNoDate++;
      continue;
    }
    const rawAd = cell(r, 'adId');
    const adId = cleanAdId(rawAd);
    rows.push({
      registered: cell(r, 'registered'),
      date,
      result,
      phone: cell(r, 'phone'),
      clientName: cell(r, 'clientName'),
      payerName: cell(r, 'payerName'),
      valor,
      sheetCountry: cell(r, 'country'),
      bank: cell(r, 'bank'),
      flow,
      adId,
      adLossy: Boolean(rawAd) && !adId,
      adUrl: cell(r, 'adUrl'),
    });
  }
  return { rows, skippedTests, skippedNoDate };
}

export const isValidResult = (result, validResult) => {
  const a = normalizeText(result);
  return a !== '' && a === normalizeText(validResult);
};

// `prefix` may list several products separated by commas ("Bebidas, Navidad"); empty accepts every flow.
export const matchesFlow = (flow, prefix) => {
  const prefixes = String(prefix ?? '').split(',').map(normalizeText).filter(Boolean);
  if (!prefixes.length) return true;
  const f = normalizeText(flow);
  return prefixes.some((p) => f.startsWith(p));
};
