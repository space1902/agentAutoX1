// Country of a sale or a campaign. Pure.
//  - Sale: the customer's phone prefix first (real column "Teléfono cliente", digits with country code), then the
//    country of the matched ad's campaign, then a country name inside the flow. The method is reported.
//  - Campaign: country tokens inside the campaign name ("Col", "MX", "Ven"...), configurable.
import { normalizeText } from './parse.js';

export const COUNTRY_NAMES = Object.freeze({
  CO: 'Colombia', MX: 'México', VE: 'Venezuela', PE: 'Perú', EC: 'Ecuador', US: 'Estados Unidos', CL: 'Chile', AR: 'Argentina',
  BR: 'Brasil', BO: 'Bolivia', PY: 'Paraguay', UY: 'Uruguay', PA: 'Panamá', CR: 'Costa Rica', GT: 'Guatemala', SV: 'El Salvador',
  HN: 'Honduras', NI: 'Nicaragua', CU: 'Cuba', DO: 'República Dominicana', ES: 'España', XX: 'Otros países',
});

// Calling code -> ISO country. "1" covers the US/Canada numbering plan (treated as US).
const PREFIXES = {
  57: 'CO', 52: 'MX', 58: 'VE', 51: 'PE', 593: 'EC', 56: 'CL', 54: 'AR', 55: 'BR', 591: 'BO', 595: 'PY', 598: 'UY', 507: 'PA',
  506: 'CR', 502: 'GT', 503: 'SV', 504: 'HN', 505: 'NI', 53: 'CU', 34: 'ES', 1: 'US',
};

export const DEFAULT_COUNTRY_TOKENS = Object.freeze({
  CO: ['col', 'colombia', 'co'],
  MX: ['mx', 'mex', 'mexico'],
  VE: ['ve', 'ven', 'venezuela'],
  PE: ['pe', 'peru'],
  EC: ['ec', 'ecu', 'ecuador'],
  US: ['us', 'usa', 'eeuu'],
});

// Pseudo-country that groups every country the user has not enabled (only when "incluir otros países" is on).
export const OTHER_COUNTRIES = 'XX';

// Which country a view shows a datum under: its own code when enabled, "XX" when other countries are included,
// null when it must be left out. Data without a country is never left out (it is not a "non-enabled" country).
export function scopeCountry(code, config) {
  if (!code) return '';
  const enabled = config.enabledCountries ?? ['CO'];
  if (enabled.includes(code)) return code;
  return config.includeOtherCountries ? OTHER_COUNTRIES : null;
}

export function countryFromPhone(value) {
  // "1742835249367@lid" is a WhatsApp internal id, not a phone number: its digits say nothing about the country.
  if (String(value ?? '').includes('@')) return '';
  let digits = String(value ?? '').replace(/\D/g, '').replace(/^00/, '');
  if (digits.length < 8) return '';
  // A bare Colombian mobile (10 digits, starts with 3).
  if (digits.length === 10 && digits.startsWith('3')) digits = `57${digits}`;
  for (const len of [3, 2, 1]) {
    const country = PREFIXES[digits.slice(0, len)];
    if (country) return digits.length >= 8 && digits.length <= 15 ? country : '';
  }
  return '';
}

export function campaignCountry(name, tokens = DEFAULT_COUNTRY_TOKENS) {
  const words = normalizeText(name).split(/[^a-z0-9]+/).filter(Boolean);
  for (const [country, list] of Object.entries(tokens ?? {})) {
    if (list.some((token) => words.includes(normalizeText(token)))) return country;
  }
  return '';
}

export function flowCountry(flow) {
  const text = normalizeText(flow);
  for (const [country, name] of Object.entries(COUNTRY_NAMES)) if (text.includes(normalizeText(name))) return country;
  return '';
}

// Country written in the sheet: a code ("CO"), a word of the country list ("COL", "MEX") or a name ("Colombia").
export function sheetCountryCode(value, tokens = DEFAULT_COUNTRY_TOKENS) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const code = text.toUpperCase();
  if (/^[A-Z]{2}$/.test(code) && COUNTRY_NAMES[code]) return code;
  return campaignCountry(text, tokens) || flowCountry(text);
}

// The sheet's own country column wins (the person who registered the sale knows it); then the phone prefix, the ad's
// campaign name and the flow.
export function deriveCountry({ sheetCountry, phone, campaignName, flow }, tokens = DEFAULT_COUNTRY_TOKENS) {
  const bySheet = sheetCountryCode(sheetCountry, tokens);
  if (bySheet) return { country: bySheet, source: 'hoja' };
  const byPhone = countryFromPhone(phone);
  if (byPhone) return { country: byPhone, source: 'telefono' };
  const byCampaign = campaignCountry(campaignName, tokens);
  if (byCampaign) return { country: byCampaign, source: 'campana' };
  const byFlow = flowCountry(flow);
  if (byFlow) return { country: byFlow, source: 'flujo' };
  return { country: '', source: '' };
}
