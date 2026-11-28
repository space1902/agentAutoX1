import assert from "node:assert/strict";
import { test } from "node:test";

import { registeredLabel } from "./voucherTime.ts";

test("a payment registered on its own day shows just the time", () => {
  assert.equal(registeredLabel({ registered: "11/11/2026 9:25:21", date: "2026-11-11", lateRegistered: false }), "9:25");
});

test("a late-registered payment says when it was registered, so the time is not read as on its date", () => {
  assert.equal(registeredLabel({ registered: "12/11/2026 9:25:21", date: "2026-11-11", lateRegistered: true }), "registrado el 12/11 9:25");
  assert.equal(registeredLabel({ registered: "2026-11-12 09:25", date: "2026-11-11", lateRegistered: true }), "registrado el 12/11 09:25");
});

test("without a readable time there is no label", () => {
  assert.equal(registeredLabel({ registered: "", date: "2026-11-11" }), "");
});
