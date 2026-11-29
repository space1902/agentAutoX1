import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SheetError, dayMonthToIso, fetchSheetCsv, isValidResult, matchesFlow, parseComprobantes, sheetCsvUrl, tabGidFromHtmlview } from './sheet.js';

const HEADER =
  '"Registrado el","Resultado","Teléfono cliente","Nombre cliente","Valor","Banco","Nombre pagador","Documento pagador","Nombre destinatario","Documento destinatario","Cuenta / llave destino","Cuenta identificada","Fecha comprobante","Respuesta IA","Error IA","Flujo","ID anuncio","URL anuncio","ID clic WhatsApp","","",""';

const row = (o) => {
  const cols = {
    reg: '30/09/2026 23:38:28', res: 'Pago válido', phone: '573001234567', name: 'Ana', valor: '15.000', bank: 'Nequi', payer: 'Ana P',
    date: '30/09/2026 10:56', flow: 'Bebidas - aporte', ad: '52552450147137', url: 'https://fb.me/x', ...o,
  };
  return `"${cols.reg}","${cols.res}","${cols.phone}","${cols.name}","${cols.valor}","${cols.bank}","${cols.payer}","","","","","","${cols.date}","","","${cols.flow}","${cols.ad}","${cols.url}","click",,,`;
};

const csv = (...rows) => [HEADER, ...rows].join('\r\n');

test('parseComprobantes maps columns by header name and ignores blank trailing headers', () => {
  const { rows } = parseComprobantes(csv(row({})));
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    registered: '30/09/2026 23:38:28',
    date: '2026-09-30',
    result: 'Pago válido',
    phone: '573001234567',
    clientName: 'Ana',
    payerName: 'Ana P',
    valor: 15000,
    sheetCountry: '',
    bank: 'Nequi',
    flow: 'Bebidas - aporte',
    adId: '52552450147137',
    adLossy: false,
    adUrl: 'https://fb.me/x',
  });
});

test('date comes from Fecha comprobante and falls back to Registrado el', () => {
  const { rows } = parseComprobantes(csv(row({ date: '' , reg: '1/10/2026 0:01:13' }), row({ date: '13/09/2026 19:08' })));
  assert.equal(rows[0].date, '2026-10-01');
  assert.equal(rows[1].date, '2026-09-13');
});

test('a voucher date after Registrado el is a misread receipt: the registration day wins; earlier dates are kept', () => {
  const { rows } = parseComprobantes(
    csv(
      row({ reg: '6/11/2026 19:34:43', date: '08/11/2026 17:45' }), // misread: payment cannot be after it was registered
      row({ reg: '6/11/2026 18:27:53', date: '01/11/2026 10:00' }), // real: paid on the 1st, sent on the 6th
      row({ reg: '', date: '08/11/2026 17:45' }), // nothing to compare with: keep the voucher date
    ),
  );
  assert.deepEqual(rows.map((r) => r.date), ['2026-11-06', '2026-11-01', '2026-11-08']);
});

test('rows with PRUEBA in result, name, payer or flow are ignored and counted', () => {
  const out = parseComprobantes(
    csv(
      row({ res: 'PRUEBA - borrar' }),
      row({ name: 'prueba maria' }),
      row({ payer: 'Cuenta Prueba' }),
      row({ flow: 'Bebidas prueba' }),
      row({}),
    ),
  );
  assert.equal(out.rows.length, 1);
  assert.equal(out.skippedTests, 4);
});

test('rows without any usable date are dropped', () => {
  const out = parseComprobantes(csv(row({ date: '', reg: '' }), row({})));
  assert.equal(out.rows.length, 1);
  assert.equal(out.skippedNoDate, 1);
});

test('payloads without value still load (they are review rows, not sales)', () => {
  const { rows } = parseComprobantes(csv(row({ res: 'payload_invalido', valor: '', ad: '', phone: '', bank: '' })));
  assert.equal(rows[0].valor, 0);
  assert.equal(rows[0].adId, '');
});

test('scientific notation ad ids are flagged as lossy and left empty', () => {
  const { rows } = parseComprobantes(csv(row({ ad: '5.2552E+13' })));
  assert.equal(rows[0].adId, '');
  assert.equal(rows[0].adLossy, true);
});

test('parseComprobantes fails with a friendly error on HTML or missing columns', () => {
  assert.throws(() => parseComprobantes('<!DOCTYPE html><html>login</html>'), SheetError);
  assert.throws(() => parseComprobantes('"a","b"\n1,2'), /columna/i);
  assert.throws(() => parseComprobantes(''), SheetError);
});

test('isValidResult compares ignoring case and accents', () => {
  assert.equal(isValidResult('Pago válido', 'Pago válido'), true);
  assert.equal(isValidResult('PAGO VALIDO', 'Pago válido'), true);
  assert.equal(isValidResult('Comprobante inválido', 'Pago válido'), false);
  assert.equal(isValidResult('', 'Pago válido'), false);
});

test('matchesFlow filters by prefix, empty prefix accepts all', () => {
  assert.equal(matchesFlow('Bebidas - aporte', 'Bebidas'), true);
  assert.equal(matchesFlow('bebidas - downsell', 'Bebidas'), true);
  assert.equal(matchesFlow('Barf Whats', 'Bebidas'), false);
  assert.equal(matchesFlow('Barf Whats', ''), true);
  assert.equal(matchesFlow('', 'Bebidas'), false);
});

test('sheetCsvUrl builds the public gviz export', () => {
  assert.equal(
    sheetCsvUrl('abc123', 'Comprobantes'),
    'https://docs.google.com/spreadsheets/d/abc123/gviz/tq?tqx=out%3Acsv&sheet=Comprobantes',
  );
  assert.match(sheetCsvUrl('abc123', 'Mi hoja'), /sheet=Mi%20hoja$/);
});

test('fetchSheetCsv returns text and maps HTTP failures to friendly errors', async () => {
  const ok = await fetchSheetCsv({ sheetId: 'abc123', tab: 'T', fetchImpl: async () => ({ ok: true, status: 200, text: async () => 'a,b' }) });
  assert.equal(ok, 'a,b');
  await assert.rejects(
    fetchSheetCsv({ sheetId: 'abc123', tab: 'T', fetchImpl: async () => ({ ok: false, status: 404, text: async () => '' }) }),
    /No se pudo leer la hoja/,
  );
  await assert.rejects(
    fetchSheetCsv({ sheetId: 'abc123', tab: 'T', fetchImpl: async () => { throw new TypeError('fetch failed'); } }),
    /No se pudo leer la hoja/,
  );
});

test('the client (chat) name and the payer (voucher) name are read from their own columns', () => {
  const { rows } = parseComprobantes(csv(row({ name: 'Luis Chat', payer: 'Maria Titular' }), row({ reg: '01/10/2026 10:00:00', name: '', payer: '' })));
  assert.equal(rows[0].clientName, 'Luis Chat');
  assert.equal(rows[0].payerName, 'Maria Titular');
  assert.equal(rows[1].clientName, '');
  assert.equal(rows[1].payerName, '');
});

// A sheet with its own headers (like a sales sheet "VENTAS"): the mapping says which column is which field.
const CUSTOM = [
  '"NOMBRE","FECHA","TELÉFONO","PRODUCTO","PAGO RECIBIDO","BANCO","ID ANUNCIO","LINK ANUNCIO"',
  '"Ana","05/11/2026","573001112233","Curso","120.000","Nequi","52552450147137","https://fb.me/a"',
  '"Prueba","05/11/2026","573000000000","Curso","1.000","Nequi","",""',
  '"Luis","","573004445566","Curso","90.000","Bancolombia","",""',
].join('\n');
const CUSTOM_COLUMNS = {
  registered: 'FECHA', voucherDate: 'FECHA', result: 'PAGO RECIBIDO', valor: 'PAGO RECIBIDO', phone: 'Telefono',
  clientName: 'NOMBRE', payerName: 'NOMBRE', flow: 'PRODUCTO', bank: 'Banco', adId: 'ID anuncio', adUrl: 'LINK ANUNCIO',
};

test('a column mapping reads a sheet with its own headers (one column may serve two fields)', () => {
  const out = parseComprobantes(CUSTOM, { columns: CUSTOM_COLUMNS });
  assert.equal(out.rows.length, 1);
  assert.equal(out.skippedTests, 1);
  assert.equal(out.skippedNoDate, 1);
  const [r] = out.rows;
  assert.equal(r.date, '2026-11-05');
  assert.equal(r.valor, 120000);
  assert.equal(r.result, '120.000');
  assert.equal(r.phone, '573001112233', 'accents and case are ignored when matching headers');
  assert.equal(r.flow, 'Curso');
  assert.equal(r.adId, '52552450147137');
  assert.equal(r.adUrl, 'https://fb.me/a');
});

test('without a mapping the sheet still needs the default headers', () => {
  assert.throws(() => parseComprobantes(CUSTOM), (e) => e instanceof SheetError && /«(Valor|Resultado)»/.test(e.message));
});

test('a mapped column that is not in the sheet, or no date column, is explained', () => {
  assert.throws(() => parseComprobantes(CUSTOM, { columns: { ...CUSTOM_COLUMNS, valor: 'MONTO' } }), /«MONTO»/);
  assert.throws(() => parseComprobantes(CUSTOM, { columns: { ...CUSTOM_COLUMNS, registered: '', voucherDate: 'Nope' } }), /fecha/);
});

test('an empty flow column means every row counts, without requiring a Flujo header', () => {
  const out = parseComprobantes(CUSTOM, { columns: { ...CUSTOM_COLUMNS, flow: '' } });
  assert.equal(out.rows.length, 1);
  assert.equal(out.rows[0].flow, '');
});
test('day/month dates without a year take this year, or last year when that day has not come yet', () => {
  assert.equal(dayMonthToIso('7/11', '2026-11-07'), '2026-11-07');
  assert.equal(dayMonthToIso('25/12', '2026-11-07'), '2025-12-25');
  assert.equal(dayMonthToIso('31/02', '2026-11-07'), null);
  assert.equal(dayMonthToIso('7/11/2026', '2026-11-07'), null, 'full dates go through parseDateToIso');
});

test('a sales-only sheet: no result column and day/month dates', () => {
  const csv = [
    '"NOMBRE","FECHA","PRODUCTO","PAGO RECIBIDO","ID ANUNCIO"',
    '"Ana","7/11","Curso","120000","52552450147137"',
    '"Luis","6/11","Curso","",""',
    '"Eva","25/12","Curso","50000",""',
  ].join('\n');
  const columns = { ...CUSTOM_COLUMNS, result: '', valor: 'PAGO RECIBIDO' };
  const out = parseComprobantes(csv, { columns, validResult: 'Pago válido', today: '2026-11-07' });
  assert.deepEqual(out.rows.map((r) => [r.date, r.valor, r.result]), [
    ['2026-11-07', 120000, 'Pago válido'],
    ['2026-11-06', 0, ''],
    ['2025-12-25', 50000, 'Pago válido'],
  ]);
  assert.equal(out.rows.filter((r) => isValidResult(r.result, 'Pago válido')).length, 2);
});
test('tabGidFromHtmlview finds a tab by name (case and accents ignored, JS escapes decoded)', () => {
  const html = 'items.push({name: "VENTAS", pageUrl: "https:\\/\\/docs.google.com\\/spreadsheets\\/d\\/X\\/htmlview\\/sheet?headers\\x3dtrue&gid=1026439263", gid: "1"});'
    + 'items.push({name: "REVISI\\u00d3N TASA", pageUrl: "https:\\/\\/x\\/sheet?headers\\x3dtrue&gid=77"});';
  assert.equal(tabGidFromHtmlview(html, 'ventas'), '1026439263');
  assert.equal(tabGidFromHtmlview(html, 'Revision tasa'), '77');
  assert.equal(tabGidFromHtmlview(html, 'Otra'), null);
  assert.equal(tabGidFromHtmlview('', 'VENTAS'), null);
});

test('fetchSheetCsv exports the whole tab (ignoring the sheet filter) and falls back to gviz', async () => {
  const calls = [];
  const html = 'items.push({name: "VENTAS", pageUrl: "https:\\/\\/x\\/sheet?headers\\x3dtrue&gid=42"});';
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.endsWith('/htmlview')) return { ok: true, status: 200, text: async () => html };
    if (url.includes('/export?format=csv&gid=42')) return { ok: true, status: 200, text: async () => 'todas,las,filas' };
    return { ok: true, status: 200, text: async () => 'solo,filtradas' };
  };
  assert.equal(await fetchSheetCsv({ sheetId: 'abc123', tab: 'Ventas', fetchImpl }), 'todas,las,filas');
  assert.equal(calls.some((u) => u.includes('/gviz/')), false);
  assert.equal(await fetchSheetCsv({ sheetId: 'abc123', tab: 'No existe', fetchImpl }), 'solo,filtradas', 'unknown tab: gviz');
  const loginPage = async (url) => (url.includes('/gviz/') ? { ok: true, status: 200, text: async () => 'g,v' } : url.endsWith('/htmlview') ? { ok: true, status: 200, text: async () => html } : { ok: true, status: 200, text: async () => '<html>login' });
  assert.equal(await fetchSheetCsv({ sheetId: 'abc123', tab: 'VENTAS', fetchImpl: loginPage }), 'g,v', 'an HTML answer from the export falls back to gviz');
});

test('matchesFlow accepts several prefixes separated by commas', () => {
  assert.equal(matchesFlow('Navidad - aporte', 'Bebidas, Navidad'), true);
  assert.equal(matchesFlow('Bebidas MX - aporte', 'Bebidas, Navidad'), true);
  assert.equal(matchesFlow('Barf Whats', 'Bebidas, Navidad'), false);
  assert.equal(matchesFlow('Navidad - aporte', 'Bebidas,'), false, 'a trailing comma does not accept everything');
});
