// Sprint 11 §12, purchase research (js/hq/research.js): cost of ownership from entered values only (unknown stays
// unknown), price history you logged, a feature matrix where missing means not recorded, similar things you own (word
// match), where a decision stands, and the purchase and Home records you create yourself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ownershipCost, priceTrend, compareOptions, featuresOf, similarOwned, researchState, purchaseFrom, assetFrom } from "../js/hq/research.js";

const rec = { title: "Robot vacuum", category: "appliance", budget: 450, currency: "USD", decideBy: "2027-01-05", rationale: "Quiet and no subscription",
  options: [
    { name: "S7", price: 399, lifespanYears: 5, warrantyMonths: 24, features: ["Noise: 58 dB", "Mopping: yes", "App"], chosen: true },
    { name: "Pro", price: 520, lifespanYears: 6, subMonthly: 4, resale: 40, features: ["Noise: 52 dB", "mopping: Yes"] },
    { name: "Basic", features: ["Noise: 60 dB"] },
  ],
  prices: [{ date: "2026-12-01", option: "S7", price: 449 }, { date: "2026-12-20", option: "s7", price: 399, store: "Shop" }, { date: "2026-12-10", option: "S7", price: 420 }] };

test("research: cost of ownership only from what you entered", () => {
  assert.deepEqual(ownershipCost(rec.options[0]), { price: 399, subs: 0, resale: 0, total: 399, years: 5, perYear: 79.8, parts: [["Price", 399]], missing: [] });
  const pro = ownershipCost(rec.options[1]);
  assert.equal(pro.subs, 288); assert.equal(pro.total, 768); assert.equal(pro.perYear, 128);
  const none = ownershipCost(rec.options[2]);
  assert.equal(none.total, null); assert.equal(none.perYear, null); assert.deepEqual(none.missing, ["price", "lifespan"], "nothing is guessed");
  assert.equal(ownershipCost({ price: 100 }).perYear, null, "no lifespan, no yearly cost");
});

test("research: price history, comparison and a matrix where a gap is unknown", () => {
  const t = priceTrend(rec.prices, "S7");
  assert.deepEqual(t.obs.map((o) => o.price), [449, 420, 399]);
  assert.equal(t.lowest.price, 399); assert.equal(t.latest.store, "Shop"); assert.equal(t.change, -50);
  const c = compareOptions(rec);
  assert.deepEqual(c.rows.map((r) => [r.o.name, r.price, r.overBudget]), [["S7", 399, false], ["Pro", 520, true], ["Basic", null, false]]);
  assert.match(c.rows[0].priceFrom, /seen 2026-12-20 at Shop/);
  assert.equal(c.rows[1].priceFrom, "you entered");
  assert.equal(c.cheapest, "S7"); assert.equal(c.cheapestPerYear, "S7"); assert.equal(c.chosen, "S7");
  assert.deepEqual(c.matrix.map((m) => [m.key, m.cells]), [["Noise", ["58 dB", "52 dB", "60 dB"]], ["Mopping", ["yes", "Yes", null]], ["App", ["✓", null, null]]]);
  assert.deepEqual(featuresOf({ features: ["A: b: c"] }), [["A", "b: c"]]);
});

test("research: similar things you own, the decision state, and records you create yourself", () => {
  const sim = similarOwned(rec, { assets: [{ id: "a1", name: "Stick vacuum", brand: "Dyson" }, { id: "a2", name: "Fridge" }], purchases: [{ id: "p1", item: "Vacuum bags", status: "wishlist" }, { id: "p2", item: "Robot lawnmower" }] });
  assert.deepEqual(sim.map((x) => [x.kind, x.id, x.why]), [["asset", "a1", "shares “vacuum”"], ["purchase", "p2", "shares “robot”"]], "a wishlist entry isn't something you own");
  const s = researchState(rec, "2027-01-10");
  assert.equal(s.late, true); assert.equal(s.line, "Leaning towards S7"); assert.equal(s.days, -5);
  assert.equal(researchState({ ...rec, status: "bought" }, "2027-01-10").late, false);
  assert.deepEqual(purchaseFrom(rec, rec.options[0], "2027-01-10"), { item: "S7", merchant: "", date: "2027-01-10", amount: 399, currency: "USD", status: "ordered", notes: "Why: Quiet and no subscription" });
  assert.deepEqual(assetFrom(rec, rec.options[0], "2027-01-10"), { name: "S7", category: "appliance", brand: "", purchased: "2027-01-10", price: 399, warrantyUntil: "2029-01-10" });
});
