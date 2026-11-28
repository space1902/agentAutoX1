import assert from "node:assert/strict";
import { test } from "node:test";

import { parseMoneyInput, todayIn } from "./moneyInput.ts";

test("parseMoneyInput reads es-CO amounts: dots group thousands, a comma is the decimal mark", () => {
  const cases: [string, number][] = [
    ["15.000", 15000],
    ["1.500", 1500],
    ["1.500.000", 1500000],
    ["15000", 15000],
    ["4100,5", 4100.5],
    ["1.234,56", 1234.56],
    ["$ 20.000", 20000],
    ["$20.000", 20000],
    ["12,50", 12.5],
    ["0,5", 0.5],
    ["12.5", 12.5],
    ["4100.5", 4100.5],
    ["1,234.56", 1234.56],
    ["  7  ", 7],
    ["-1.500", -1500],
    ["0", 0],
    ["COP 3.000", 3000],
  ];
  for (const [input, expected] of cases) assert.equal(parseMoneyInput(input), expected, input);
});

test("parseMoneyInput refuses what is not a number", () => {
  for (const input of ["", "   ", "abc", "1.2.3", "12,5,5", "1..000", "--5", "$", "1.000,5,2", "5-"]) assert.equal(parseMoneyInput(input), null, input);
});

test("todayIn gives the calendar day of a timezone (Bogota by default), not the machine's", () => {
  // 2026-11-28 03:30 UTC is still the 27th in Bogota (UTC-5).
  const ms = Date.parse("2026-11-28T03:30:00Z");
  assert.equal(todayIn(ms), "2026-11-27");
  assert.equal(todayIn(ms, "UTC"), "2026-11-28");
  assert.equal(todayIn(Date.parse("2026-11-28T15:00:00Z")), "2026-11-28");
});
