import assert from "node:assert/strict";
import { test } from "node:test";

import { PERIODS, bucketLabel, categoryTotals, filterExpenses, frequencyLabel, type ExpenseItem } from "./finance.ts";

const item = (over: Partial<ExpenseItem>): ExpenseItem => ({
  id: "m1", kind: "manual", refId: 1, name: "Comisión", category: "Pagos y comisiones", date: "2026-11-09", amount: 500, currency: "COP", cop: 500, rateMissing: false, accountId: null, notes: "", ...over,
});

test("periods are Día, Semana and Mes", () => {
  assert.deepEqual(PERIODS.map((p) => p.id), ["day", "week", "month"]);
});

test("bucketLabel writes days as dd/mm, weeks by their Monday and months in Spanish", () => {
  assert.equal(bucketLabel("2026-11-05", "day"), "05/11");
  assert.equal(bucketLabel("2026-11-02", "week"), "Sem. 02/11");
  assert.equal(bucketLabel("2026-11", "month"), "nov. 2026");
  assert.equal(bucketLabel("2027-01", "month"), "ene. 2027");
});

test("frequencyLabel", () => {
  assert.deepEqual(["once", "monthly", "annual"].map(frequencyLabel), ["Único", "Mensual", "Anual"]);
});

test("filterExpenses by kind of line, category and account (null account = Sin cuenta)", () => {
  const list = [item({ id: "a", category: "Otros", accountId: 1 }), item({ id: "b", category: "Pagos y comisiones", accountId: null }), item({ id: "c", kind: "meta", category: "Publicidad", accountId: 1 })];
  assert.deepEqual(filterExpenses(list, { category: "", account: "" }).map((i) => i.id), ["a", "b", "c"]);
  assert.deepEqual(filterExpenses(list, { category: "Otros", account: "" }).map((i) => i.id), ["a"]);
  assert.deepEqual(filterExpenses(list, { category: "", account: "1" }).map((i) => i.id), ["a", "c"]);
  assert.deepEqual(filterExpenses(list, { category: "", account: "none" }).map((i) => i.id), ["b"]);
});

test("categoryTotals sums COP per category, biggest first, ignoring amounts without a rate", () => {
  const list = [item({ cop: 100, category: "Otros" }), item({ cop: 300, category: "Otros" }), item({ cop: 500, category: "Herramientas de IA" }), item({ cop: 0, rateMissing: true, category: "Otros" })];
  assert.deepEqual(categoryTotals(list), [["Herramientas de IA", 500], ["Otros", 400]]);
});
