// Finanzas: payload types of the engine (finance-*) and the small pure helpers of the screens.
import type { MoneyAccount, MoneyAccountStat, MoneyCoverage } from "./adsMoney";

export type FinancePeriod = "day" | "week" | "month";
export const PERIODS: { id: FinancePeriod; label: string }[] = [
  { id: "day", label: "Día" },
  { id: "week", label: "Semana" },
  { id: "month", label: "Mes" },
];

export type Frequency = "once" | "monthly" | "annual";
export const FREQUENCIES: { id: Frequency; label: string }[] = [
  { id: "once", label: "Único" },
  { id: "monthly", label: "Mensual" },
  { id: "annual", label: "Anual" },
];
export const frequencyLabel = (f: string) => FREQUENCIES.find((x) => x.id === f)?.label ?? f;

export interface FinanceService {
  id: number;
  name: string;
  category: string;
  amount: number;
  currency: string;
  frequency: Frequency;
  startDate: string;
  endDate: string;
  billingDay: number;
  accountId: number | null;
  active: boolean;
  notes: string;
}

export interface ManualExpense {
  id: number;
  date: string;
  concept: string;
  category: string;
  amount: number;
  currency: string;
  accountId: number | null;
  notes: string;
}

/** One line of the Gastos list: a service charge, a manual entry or the read-only Meta spend of a day. */
export interface ExpenseItem {
  id: string;
  kind: "service" | "manual" | "meta";
  refId: number | null;
  name: string;
  category: string;
  date: string;
  amount: number;
  currency: string;
  cop: number;
  rateMissing: boolean;
  accountId: number | null;
  notes: string;
}

export interface FinanceBucket {
  key: string;
  from: string;
  to: string;
  incomeCop: number;
  metaCop: number;
  expenseCop: number;
  netCop: number;
}

export interface IncomeRow {
  id: number | null;
  name: string;
  currency: string;
  country: string;
  buckets: { key: string; native: number | null; cop: number; sales: number }[];
  totalNative: number | null;
  totalCop: number;
  totalSales: number;
}

export interface FinanceAccountStat extends MoneyAccountStat {
  expensesRange: number;
  expensesSinceOpening: number | null;
  netRangeCop: number;
}

export interface FinanceReport {
  range: { from: string; to: string };
  period: FinancePeriod;
  today: string;
  accountFilter: "" | "none" | number;
  categories: string[];
  spendVatPct: number;
  buckets: FinanceBucket[];
  totals: { incomeCop: number; metaCop: number; expenseCop: number; netCop: number; byCategory: Record<string, number> };
  accounts: FinanceAccountStat[];
  accountsTotal: number;
  coverage: MoneyCoverage | null;
  income: { accounts: IncomeRow[]; noAccount: IncomeRow | null };
  expenses: ExpenseItem[];
  warnings: { code: string; message: string }[];
  accountList: MoneyAccount[];
  /** Enabled countries (an account can be created in any of them). */
  countries: { country: string; name: string; currency: string }[];
  services: FinanceService[];
  manual: ManualExpense[];
  /** Manual COP rates by currency (config.financeRates). */
  rates: Record<string, number>;
}

export type ServiceInput = Omit<FinanceService, "id"> & { id?: number };
export type ExpenseInput = Omit<ManualExpense, "id"> & { id?: number };

const MONTHS = ["ene.", "feb.", "mar.", "abr.", "may.", "jun.", "jul.", "ago.", "sep.", "oct.", "nov.", "dic."];

/** Label of a bucket key: "05/11" (day), "Sem. 02/11" (week, by its Monday), "nov. 2026" (month). */
export function bucketLabel(key: string, period: FinancePeriod): string {
  if (period === "month") return `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
  const dm = `${key.slice(8, 10)}/${key.slice(5, 7)}`;
  return period === "week" ? `Sem. ${dm}` : dm;
}

/** Category and account filter of the Gastos list ("" = all, "none" = no account). */
export function filterExpenses(items: ExpenseItem[], f: { category: string; account: string }): ExpenseItem[] {
  return items.filter((i) => (!f.category || i.category === f.category) && (!f.account || (f.account === "none" ? i.accountId === null : String(i.accountId) === f.account)));
}

/** COP per category, biggest first; amounts without an exchange rate are not summed. */
export function categoryTotals(items: ExpenseItem[]): [string, number][] {
  const sums = new Map<string, number>();
  for (const i of items) if (!i.rateMissing) sums.set(i.category, (sums.get(i.category) ?? 0) + i.cop);
  return [...sums.entries()].sort((a, b) => b[1] - a[1]);
}
