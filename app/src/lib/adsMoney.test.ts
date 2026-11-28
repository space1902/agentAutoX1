import assert from "node:assert/strict";
import { test } from "node:test";

import { PERF_DEFAULT, formatIn, groupAdsByCampaign, readPerfView, writePerfView, type MoneyAd } from "./adsMoney.ts";

const ad = (adId: string, campaignId: string, active: boolean, name = `Ad ${adId}`): MoneyAd => ({
  adId, name, campaignId, campaignName: `Camp ${campaignId}`, status: active ? "ACTIVE" : "ARCHIVED", active, firstSpendDate: null, moneyAccountId: null,
});

test("formatIn writes COP as $ and other currencies with their code", () => {
  assert.match(formatIn("COP", 1234567), /^\$\s?1\.234\.567$/);
  assert.equal(formatIn("MXN", 1235.4), "MXN $ 1.235");
  assert.match(formatIn("COP", -33000), /^-\$\s?33\.000$/);
});

test("formatIn shows an unknown amount as \"sin tasa\"", () => {
  assert.equal(formatIn("MXN", null), "sin tasa");
});

test("groupAdsByCampaign puts active campaigns first and hides archived ads unless asked", () => {
  const ads = [ad("1", "b", false), ad("2", "a", true), ad("3", "a", false), ad("4", "b", false)];
  const hidden = groupAdsByCampaign(ads, { showArchived: false, query: "" });
  assert.deepEqual(hidden.map((g) => [g.campaignId, g.ads.map((a) => a.adId), g.total, g.archived]), [["a", ["2"], 2, 1]]);
  const all = groupAdsByCampaign(ads, { showArchived: true, query: "" });
  assert.deepEqual(all.map((g) => [g.campaignId, g.ads.map((a) => a.adId)]), [["a", ["2", "3"]], ["b", ["1", "4"]]]);
});

test("groupAdsByCampaign filters by ad or campaign name, ignoring case and accents", () => {
  const ads = [ad("1", "a", true, "Video Promoción"), ad("2", "b", true, "Otro")];
  assert.deepEqual(groupAdsByCampaign(ads, { showArchived: true, query: "promocion" }).map((g) => g.campaignId), ["a"]);
  assert.deepEqual(groupAdsByCampaign(ads, { showArchived: true, query: "camp b" }).map((g) => g.campaignId), ["b"]);
});

test("the performance view is remembered, with a safe default when storage fails", () => {
  const mem = new Map<string, string>();
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  assert.equal(readPerfView(store), PERF_DEFAULT);
  writePerfView("cuentas", store);
  assert.equal(readPerfView(store), "cuentas");
  mem.set("ads.perfView", "basura");
  assert.equal(readPerfView(store), PERF_DEFAULT);
  const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  assert.equal(readPerfView(broken), PERF_DEFAULT);
  assert.doesNotThrow(() => writePerfView("pais", broken));
});
