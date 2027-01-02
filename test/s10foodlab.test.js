// Sprint 10 food, experiments and the radar (js/hq/foodlab.js): restaurants by place and by person, dining spend where
// costs were logged, a shopping list minus the pantry; experiments that observe (never claim cause) and refuse unsafe
// plans; a radar of saved items and record-based suggestions, each with a reason.
import { test } from "node:test";
import assert from "node:assert/strict";
import { restaurantsByPlace, placesWith, diningSpend, shoppingFromMenu, cookingStats, unsafeExperiment, experimentCompare, radarSaved, radarFromRecords } from "../js/hq/foodlab.js";

test("food: places by city and area, with whom, spend only where costs were logged, shopping minus the pantry", () => {
  const rs = [
    { id: "a", name: "Osteria Nove", city: "Oakland", area: "Temescal", status: "been", favorite: true, visits: [{ date: "2026-12-20", people: ["sam"], cost: 84, currency: "USD" }, { date: "2026-11-02", people: ["mom"] }] },
    { id: "b", name: "Taqueria", city: "Oakland", area: "Fruitvale", status: "been", visits: [{ date: "2026-12-28", people: ["sam", "priya"], cost: 32, currency: "USD" }] },
    { id: "c", name: "Tavern in Plaka", city: "Athens", status: "want" },
  ];
  const by = restaurantsByPlace(rs);
  assert.deepEqual(by.map((c) => c.city), ["Athens", "Oakland"]);
  assert.deepEqual(by[1].areas.map((a) => a.area), ["Fruitvale", "Temescal"]);
  assert.deepEqual(placesWith(rs, "sam").map((x) => [x.r.id, x.visits]), [["b", 1], ["a", 1]]);
  assert.deepEqual(diningSpend(rs, "2026-11-01", "2026-12-31"), { byCurrency: { USD: 116 }, counted: 2, uncounted: 1 });
  const menu = { days: [{ date: "2027-01-04", dish: "Pasta", ingredients: ["Tomatoes", "Basil", "Pasta"] }, { date: "2027-01-05", dish: "Salad", ingredients: ["tomatoes", "Feta"] }] };
  assert.deepEqual(shoppingFromMenu(menu, [{ name: "Pasta", status: "ok" }, { name: "Basil", status: "out" }]).map((x) => [x.name, x.for.length]), [["Basil", 1], ["Feta", 1], ["Tomatoes", 2]]);
  assert.deepEqual(cookingStats([{ date: "2026-12-01", dish: "Sourdough" }, { date: "2026-12-10", dish: "sourdough", again: true }, { date: "2026-12-05", dish: "Curry" }]).map((x) => [x.dish, x.n, x.again]), [["Sourdough", 2, true], ["Curry", 1, false]]);
});

test("experiments observe, never claim cause, and refuse unsafe plans", () => {
  for (const bad of ["Eat under 800 calories", "Water fast for 5 days", "No sleep for a weekend", "Stop taking my medication"]) assert.equal(unsafeExperiment(bad), true, bad);
  for (const ok of ["Walk after dinner", "No phone in bed", "Coffee only before noon"]) assert.equal(unsafeExperiment(ok), false, ok);
  const ex = { start: "2027-01-08", baselineDays: 7, checkins: [{ date: "2027-01-02", value: 6.5 }, { date: "2027-01-05", value: 6.9 }, { date: "2027-01-09", value: 7.4 }, { date: "2027-01-10", value: 7.2 }] };
  const c = experimentCompare(ex, "2027-01-12");
  assert.deepEqual([c.baseline.avg, c.baseline.n, c.during.avg, c.during.n, c.change], [6.7, 2, 7.3, 2, 0.6]);
  assert.match(c.note, /doesn't show cause/);
  const linked = experimentCompare({ start: "2027-01-08", baselineDays: 3 }, "2027-01-10", (k) => ({ "2027-01-06": 8000, "2027-01-09": 10000 })[k] ?? null);
  assert.deepEqual([linked.baseline.avg, linked.during.avg], [8000, 10000], "days with nothing are left out, not zero");
});

test("the radar: saved items with follow-ups, expired and stale info labelled; suggestions only from your records", () => {
  const s = radarSaved([{ id: "1", title: "Pottery course", status: "saved", deadline: "2027-01-20", checkedOn: "2026-12-30" }, { id: "2", title: "Concert", status: "followup", followUp: "2026-12-31" }, { id: "3", title: "Old sale", status: "saved", deadline: "2026-12-01", checkedOn: "2026-10-01" }, { id: "4", title: "Done thing", status: "done" }], "2027-01-01");
  assert.deepEqual(s.map((x) => x.o.id), ["2", "1", "3"]);
  assert.equal(s.find((x) => x.o.id === "3").expired, true); assert.equal(s.find((x) => x.o.id === "3").stale, true); assert.equal(s.find((x) => x.o.id === "1").stale, false);
  const r = radarFromRecords({ bridged: [{ id: "b", app: "entertainment-os", type: "release", payload: { title: "Season 2", date: "2027-01-10" } }], experiences: [{ id: "e", title: "Northern lights", kind: "bucket", status: "someday" }], trips: [{ id: "t", name: "Japan", status: "idea" }], restaurants: [{ id: "r", name: "Tavern", status: "want", city: "Athens" }] }, "2027-01-01");
  assert.deepEqual(r.map((x) => x.key), ["rel:b", "exp:e", "trip:t", "rest:r"]);
  assert.ok(r.every((x) => x.why), "every suggestion says why");
});
