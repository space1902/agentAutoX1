import assert from "node:assert/strict";
import { test } from "node:test";

import { nextSort, parseRegistered, sortVouchers, voucherTime, type SortableVoucher } from "./voucherSort.ts";

const v = (key: string, registered: string, valor: number, date = ""): SortableVoucher => ({ key, registered, valor, date });
const keys = (list: SortableVoucher[]) => list.map((x) => x.key);

test("parseRegistered reads padded and non-padded day-first dates with time", () => {
  assert.equal(parseRegistered("9/11/2026 21:16:46"), Date.UTC(2026, 10, 9, 21, 16, 46));
  assert.equal(parseRegistered("10/11/2026 8:23:30"), Date.UTC(2026, 10, 10, 8, 23, 30));
  assert.equal(parseRegistered("09/11/2026 08:03:05"), Date.UTC(2026, 10, 9, 8, 3, 5));
});

test("parseRegistered accepts a missing time or seconds", () => {
  assert.equal(parseRegistered("9/11/2026"), Date.UTC(2026, 10, 9));
  assert.equal(parseRegistered("9/11/2026 7:05"), Date.UTC(2026, 10, 9, 7, 5));
});

test("parseRegistered returns null for invalid input", () => {
  for (const bad of ["", "   ", "abc", "2026-11-09", "31/02/2026 10:00:00", "9/13/2026 10:00:00", "9/11/2026 25:00:00", "9/11/2026 10:61:00"]) {
    assert.equal(parseRegistered(bad), null, bad);
  }
  assert.equal(parseRegistered(undefined as unknown as string), null);
});

test("voucherTime falls back to the ISO day when registered is unreadable", () => {
  assert.equal(voucherTime({ registered: "", date: "2026-11-09" }), Date.UTC(2026, 10, 9));
  assert.equal(voucherTime({ registered: "x", date: "nope" }), null);
});

test("date sort takes the time of day into account", () => {
  const rows = [v("c", "10/11/2026 14:14:15", 1), v("a", "9/11/2026 21:16:46", 1), v("b", "10/11/2026 8:23:30", 1)];
  assert.deepEqual(keys(sortVouchers(rows, { key: "date", dir: "asc" })), ["a", "b", "c"]);
  assert.deepEqual(keys(sortVouchers(rows, { key: "date", dir: "desc" })), ["c", "b", "a"]);
});

test("valor sorts numerically, not as text", () => {
  const rows = [v("a", "", 9000), v("b", "", 100000), v("c", "", 25000)];
  assert.deepEqual(keys(sortVouchers(rows, { key: "valor", dir: "asc" })), ["a", "c", "b"]);
  assert.deepEqual(keys(sortVouchers(rows, { key: "valor", dir: "desc" })), ["b", "c", "a"]);
});

test("missing dates go last in both directions", () => {
  const rows = [v("x", "garbage", 1), v("a", "9/11/2026 1:00:00", 1), v("b", "10/11/2026 1:00:00", 1)];
  assert.deepEqual(keys(sortVouchers(rows, { key: "date", dir: "asc" })), ["a", "b", "x"]);
  assert.deepEqual(keys(sortVouchers(rows, { key: "date", dir: "desc" })), ["b", "a", "x"]);
});

test("non-finite valor goes last in both directions", () => {
  const rows = [v("x", "", Number.NaN), v("a", "", 1), v("b", "", 2)];
  assert.deepEqual(keys(sortVouchers(rows, { key: "valor", dir: "asc" })), ["a", "b", "x"]);
  assert.deepEqual(keys(sortVouchers(rows, { key: "valor", dir: "desc" })), ["b", "a", "x"]);
});

test("sorting is stable in both directions and does not mutate the input", () => {
  const rows = [v("a", "", 5), v("b", "", 5), v("c", "", 5), v("d", "", 1)];
  const copy = [...rows];
  assert.deepEqual(keys(sortVouchers(rows, { key: "valor", dir: "asc" })), ["d", "a", "b", "c"]);
  assert.deepEqual(keys(sortVouchers(rows, { key: "valor", dir: "desc" })), ["a", "b", "c", "d"]);
  assert.deepEqual(rows, copy);
});

test("no sort keeps the incoming order", () => {
  const rows = [v("b", "", 2), v("a", "", 1)];
  assert.deepEqual(keys(sortVouchers(rows, null)), ["b", "a"]);
});

test("nextSort starts descending and toggles on the same column", () => {
  assert.deepEqual(nextSort(null, "valor"), { key: "valor", dir: "desc" });
  assert.deepEqual(nextSort({ key: "valor", dir: "desc" }, "valor"), { key: "valor", dir: "asc" });
  assert.deepEqual(nextSort({ key: "valor", dir: "asc" }, "valor"), { key: "valor", dir: "desc" });
  assert.deepEqual(nextSort({ key: "valor", dir: "asc" }, "date"), { key: "date", dir: "desc" });
});
