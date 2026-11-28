// Money accounts ("Cuentas"): types of the engine payloads and the small pure helpers the screens use.

export interface MoneyCountry {
  country: string;
  name: string;
  currency: string;
}

export interface MoneyAccount {
  id: number;
  name: string;
  country: string;
  countryName: string;
  currency: string;
  openingBalance: number;
  openingDate: string;
  paysMeta: boolean;
}

export interface MoneyAd {
  adId: string;
  name: string;
  campaignId: string;
  campaignName: string;
  status: string;
  active: boolean;
  firstSpendDate: string | null;
  moneyAccountId: number | null;
}

export interface MoneyAccountsData {
  accounts: MoneyAccount[];
  ads: MoneyAd[];
  countries: MoneyCountry[];
  today: string;
}

export interface MoneySaveInput {
  id?: number;
  name: string;
  country: string;
  openingBalance: number;
  openingDate: string;
  paysMeta: boolean;
}

export interface MoneyDay {
  date: string;
  /** null = unknown: the account currency has no exchange rate. */
  incomeNative: number | null;
  incomeCop: number;
  sales: number;
  spendCop: number;
  spendNative: number | null;
}

export interface MoneyAmounts {
  native: number | null;
  cop: number;
  sales: number;
}

export interface MoneyAccountStat {
  id: number;
  name: string;
  country: string;
  countryName: string;
  currency: string;
  rateMissing: boolean;
  openingBalance: number;
  openingDate: string;
  paysMeta: boolean;
  adsCount: number;
  incomeRange: MoneyAmounts;
  incomeSinceOpening: MoneyAmounts;
  /** Meta spend with IVA in COP (range) and in the account currency (since opening); 0 unless the account pays Meta. */
  spendRange: number;
  spendSinceOpening: number | null;
  /** null = unknown (no exchange rate for the account currency): the screens show "sin tasa". */
  balance: number | null;
  balanceCop: number | null;
  negative: boolean;
  daily: MoneyDay[];
}

export interface MoneyCoverage {
  accountId: number;
  name: string;
  spend: number;
  income: number;
  difference: number;
  covers: boolean;
  verdict: string;
  others: { id: number; name: string; country: string; currency: string; incomeNative: number | null; incomeCop: number }[];
  othersTotalCop: number;
}

export interface MoneyReport {
  range: { from: string; to: string };
  today: string;
  country: string;
  accounts: MoneyAccountStat[];
  accountsTotal: number;
  spendVatPct: number;
  noAccount: { incomeRange: { cop: number; sales: number }; daily: { date: string; incomeCop: number; sales: number }[] };
  coverage: MoneyCoverage | null;
  warnings: { code: string; message: string }[];
}

// ---------------------------------------------------------------- formatting

/** "$ 1.234.567" for COP, "MXN $ 1.235" for any other currency. */
export function formatIn(currency: string, value: number | null): string {
  if (value === null) return "sin tasa";
  const body = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(Math.abs(Math.round(value)));
  const sign = Math.round(value) < 0 ? "-" : "";
  return currency === "COP" || !currency ? `${sign}$${body}` : `${sign}${currency} $ ${body}`;
}

// ---------------------------------------------------------------- ads grouped by campaign

export interface CampaignGroup {
  campaignId: string;
  campaignName: string;
  ads: MoneyAd[];
  /** Ads of the campaign, shown or not. */
  total: number;
  /** Archived / paused ads hidden by the filter. */
  archived: number;
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Ads grouped by campaign (campaigns with an active ad first). Archived ads only when asked; `query` matches ad or campaign name. */
export function groupAdsByCampaign(ads: MoneyAd[], { showArchived, query }: { showArchived: boolean; query: string }): CampaignGroup[] {
  const q = fold(query.trim());
  const groups = new Map<string, CampaignGroup & { anyActive: boolean }>();
  for (const a of ads) {
    if (q && !fold(`${a.name} ${a.campaignName}`).includes(q)) continue;
    const key = a.campaignId || a.campaignName;
    const g = groups.get(key) ?? { campaignId: a.campaignId || a.campaignName, campaignName: a.campaignName, ads: [], total: 0, archived: 0, anyActive: false };
    g.total += 1;
    if (a.active) g.anyActive = true;
    if (a.active || showArchived) g.ads.push(a);
    else g.archived += 1;
    groups.set(key, g);
  }
  return [...groups.values()]
    .filter((g) => g.ads.length > 0)
    .sort((a, b) => Number(b.anyActive) - Number(a.anyActive) || a.campaignName.localeCompare(b.campaignName, "es", { numeric: true }))
    .map(({ anyActive: _anyActive, ...g }) => g);
}

// ---------------------------------------------------------------- remembered "Rendimiento" view

export type PerfView = "cuenta" | "pais" | "anuncio" | "cuentas";
export const PERF_VIEWS: { id: PerfView; label: string }[] = [
  { id: "cuenta", label: "Por cuenta" },
  { id: "pais", label: "Por país" },
  { id: "anuncio", label: "Por anuncio" },
  { id: "cuentas", label: "Cuentas" },
];
export const PERF_DEFAULT: PerfView = "anuncio";
const PERF_KEY = "ads.perfView";
type KeyValueStore = Pick<Storage, "getItem" | "setItem">;

function defaultStore(): KeyValueStore | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The last selected Rendimiento option of this viewer; storage can be missing or blocked, so every access is guarded. */
export function readPerfView(store: KeyValueStore | null = defaultStore()): PerfView {
  try {
    const v = store?.getItem(PERF_KEY);
    return PERF_VIEWS.some((p) => p.id === v) ? (v as PerfView) : PERF_DEFAULT;
  } catch {
    return PERF_DEFAULT;
  }
}

export function writePerfView(value: PerfView, store: KeyValueStore | null = defaultStore()): void {
  try {
    store?.setItem(PERF_KEY, value);
  } catch {
    // The choice just won't persist.
  }
}
