import assert from "node:assert/strict";
import { test } from "node:test";

import { NUMBER_RANGES, moveNote, numberOptions, numberRange, type NumberAd } from "./adsNumbers.ts";

const ad = (adId: string, phone: string | null): NumberAd => ({
  adId, name: `Ad ${adId}`, campaignId: "c", campaignName: "C", status: "ACTIVE", active: true, firstSpendDate: null, phone, mensajes: 0, gasto: 0,
});

test("ranges: Hoy, 7 días (default) and 30 días end today and are inclusive", () => {
  assert.deepEqual(NUMBER_RANGES.map((r) => r.id), ["hoy", "7", "30"]);
  assert.deepEqual(numberRange("hoy", "2026-11-27"), { from: "2026-11-27", to: "2026-11-27" });
  assert.deepEqual(numberRange("7", "2026-11-27"), { from: "2026-11-21", to: "2026-11-27" });
  assert.deepEqual(numberRange("30", "2026-11-27"), { from: "2026-10-29", to: "2026-11-27" });
});

test("moveNote lists the ads that would leave another number, and is null when nothing moves", () => {
  const ads = [ad("1", "3001234567"), ad("2", "3109998888"), ad("3", null)];
  assert.equal(moveNote(["1", "3"], ads, "3001234567"), null);
  const note = moveNote(["1", "2", "3"], ads, "3001234567");
  assert.match(note ?? "", /Ad 2/);
  assert.match(note ?? "", /310 999 8888/);
  assert.doesNotMatch(note ?? "", /Ad 1/);
  assert.match(note ?? "", /un anuncio solo puede tener un número/i);
});

test("numberOptions keeps unregistered numbers visible and marks them", () => {
  const opts = numberOptions([{ key: "3001234567", phone: "3001234567" }], ["3001234567", "3109998888"]);
  assert.deepEqual(opts.map((o) => [o.key, o.registered]), [["3001234567", true], ["3109998888", false]]);
  assert.match(opts[1].label, /310 999 8888 \(número no registrado\)/);
});
