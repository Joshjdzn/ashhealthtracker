// Sprint 10 wardrobe: cost per wear from recorded wears, "not worn lately" as a fact, an outfit calendar, haircut
// rhythm from logged dates, and packing an outfit without duplicating what's already on the list (js/hq/wardrobe.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { wearCounts, costPerWear, notWornLately, outfitCalendar, wardrobeStats, haircutRhythm, packOutfit, piecesOf } from "../js/hq/wardrobe.js";
import { cleanRecord } from "../js/hq/records.js";

const garments = [
  { id: "shirt", name: "Shirt", category: "top", price: 60, currency: "USD" },
  { id: "jeans", name: "Jeans", category: "bottom", price: 100, currency: "USD", purchased: "2025-01-01" },
  { id: "coat", name: "Coat", category: "outerwear", price: 300, currency: "USD", purchased: "2024-01-01" },
  { id: "tee", name: "Tee", category: "top" },
  { id: "wish", name: "Boots", category: "shoes", status: "wishlist", price: 200, currency: "USD" },
  { id: "eur", name: "Scarf", category: "accessory", price: 30, currency: "EUR" },
];
const outfits = [{ id: "o1", name: "Day", items: ["shirt", "jeans"] }];
const wears = [{ date: "2026-12-01", outfitId: "o1" }, { date: "2026-12-05", outfitId: "o1" }, { date: "2026-12-06", items: ["shirt", "tee"] }];

test("cost per wear comes from recorded wears; not worn yet and no price are said, never a number", () => {
  const c = wearCounts(wears, outfits);
  assert.deepEqual([c.get("shirt"), c.get("jeans"), c.get("tee")], [{ count: 3, last: "2026-12-06" }, { count: 2, last: "2026-12-05" }, { count: 1, last: "2026-12-06" }]);
  assert.deepEqual(costPerWear(garments[0], c), { perWear: 20, wears: 3, basis: "price", currency: "USD" });
  assert.deepEqual(costPerWear(garments[2], c), { perWear: null, wears: 0, basis: "not-worn" });
  assert.deepEqual(costPerWear(garments[3], c), { perWear: null, wears: 1, basis: "no-price" });
  assert.deepEqual(piecesOf(wears[2], outfits), ["shirt", "tee"], "a wear's own pieces win over an outfit");
});

test("not worn lately: owned long enough, nothing recorded in the window; wishlist pieces never count", () => {
  const c = wearCounts(wears, outfits);
  assert.deepEqual(notWornLately(garments, c, "2027-01-01", 180).map((x) => x.g.id), ["coat", "eur"]);
  const s = wardrobeStats(garments);
  assert.equal(s.owned, 5); assert.equal(s.wishlist, 1);
  assert.deepEqual(s.spent, { USD: 460, EUR: 30 }, "currencies are never mixed");
  assert.deepEqual(Object.keys(outfitCalendar(wears, "2026-12")), ["2026-12-01", "2026-12-05", "2026-12-06"]);
});

test("haircut rhythm needs three dates and is an estimate from your own log", () => {
  assert.equal(haircutRhythm([{ date: "2026-11-01" }, { date: "2026-12-01" }], "2027-01-01").everyDays, null);
  const r = haircutRhythm([{ date: "2026-09-01" }, { date: "2026-10-06" }, { date: "2026-11-10" }, { date: "2026-12-15" }, { date: "2026-12-20", kind: "nails" }], "2027-01-01");
  assert.equal(r.everyDays, 35); assert.equal(r.last, "2026-12-15"); assert.equal(r.nextAround, "2027-01-19"); assert.equal(r.sinceDays, 17); assert.equal(r.estimate, true);
});

test("packing an outfit adds only what isn't on the list; photos must be images made on the device", () => {
  const trip = { packing: [{ text: "shirt" }] };
  assert.deepEqual(packOutfit(trip, outfits[0], garments).map((x) => x.text), ["Jeans"]);
  assert.equal(cleanRecord("garment", { name: "x", photo: "data:image/jpeg;base64,AAAA" }).photo, "data:image/jpeg;base64,AAAA");
  assert.equal(cleanRecord("garment", { name: "x", photo: "https://elsewhere.example/p.jpg" }).photo, undefined, "outside images are refused");
  assert.ok(cleanRecord("wear", { date: "2027-01-01", outfitId: "o1" }));
  assert.equal(cleanRecord("wear", { outfitId: "o1" }), null, "a wear needs its date");
});
