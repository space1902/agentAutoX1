/** Sorting of the payments table: chronological (date AND time) and numeric, never string compares. */

export type VoucherSortKey = "date" | "valor";
export type SortDir = "asc" | "desc";
export interface VoucherSort {
  key: VoucherSortKey;
  dir: SortDir;
}
export interface SortableVoucher {
  /** ISO day, e.g. 2026-11-10. */
  date: string;
  /** Sheet timestamp, day-first: D/M/YYYY H:mm:ss (padding optional). */
  registered: string;
  valor: number;
}

/** Parses `D/M/YYYY[ H:mm[:ss]]` into UTC milliseconds (only used for ordering); null when unreadable. */
export function parseRegistered(text: string): number | null {
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*$/.exec(typeof text === "string" ? text : "");
  if (!m) return null;
  const [day, month, year, hour, minute, second] = [m[1], m[2], m[3], m[4] ?? "0", m[5] ?? "0", m[6] ?? "0"].map(Number);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return null;
  const ms = Date.UTC(year, month - 1, day, hour, minute, second);
  // Reject overflowed days such as 31/02.
  return new Date(ms).getUTCDate() === day ? ms : null;
}

/** Moment of a payment: the registered timestamp, or the ISO day (midnight) when that is unreadable. */
export function voucherTime(v: Pick<SortableVoucher, "registered" | "date">): number | null {
  const exact = parseRegistered(v.registered);
  if (exact !== null) return exact;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(v.date ?? "");
  if (!iso) return null;
  const ms = Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  return new Date(ms).getUTCDate() === Number(iso[3]) ? ms : null;
}

const valueOf = (v: SortableVoucher, key: VoucherSortKey): number | null => {
  const n = key === "date" ? voucherTime(v) : v.valor;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

/** New array ordered by the chosen column. Missing values go last in both directions; ties keep their order. `null` keeps the input order. */
export function sortVouchers<T extends SortableVoucher>(rows: T[], sort: VoucherSort | null): T[] {
  if (!sort) return [...rows];
  const factor = sort.dir === "asc" ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, value: valueOf(row, sort.key) }))
    .sort((a, b) => {
      if (a.value === null || b.value === null) return a.value === b.value ? a.index - b.index : a.value === null ? 1 : -1;
      return (a.value - b.value) * factor || a.index - b.index;
    })
    .map((x) => x.row);
}

/** Header click: a new column starts descending (newest / largest first); the same column toggles. */
export function nextSort(current: VoucherSort | null, key: VoucherSortKey): VoucherSort {
  if (current?.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  return { key, dir: "desc" };
}
