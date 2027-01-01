// Sprint 10 Universal Capture 2.0 (js/hq/capture2.js): one line becomes proposals to review: a restaurant visit,
// a meal in People, the imported charge linked (never copied), the trip it happened on, an optional archive entry;
// duplicates caught first; unknown names listed, never guessed; people updates; a fallback to the single suggestion.
import { test } from "node:test";
import assert from "node:assert/strict";
import { planCapture, readAmount, readDay, readPeople, readVenue } from "../js/hq/capture2.js";

const T = "2027-01-01";
const people = [{ id: "sam", name: "Sam Rivera" }, { id: "priya", name: "Priya Shah", preferred: "Pri" }, { id: "mom", name: "Mom", relation: "mother" }];
const restaurants = [{ id: "r1", name: "Osteria Nove", city: "Oakland", visits: [{ date: "2026-12-20", people: ["sam"] }] }];

test("capture: amounts, days, people and venues read from plain words", () => {
  assert.deepEqual(readAmount("dinner $84.50 with Sam"), { amount: 84.5, currency: "USD", text: "$84.50" });
  assert.deepEqual(readAmount("lunch 30 eur").currency, "EUR");
  assert.equal(readAmount("€1,250 hotel").amount, 1250);
  assert.equal(readAmount("$30", "CAD").currency, "CAD");
  assert.equal(readAmount("nothing here"), null);
  assert.equal(readDay("dinner last night", T).date, "2026-12-31");
  assert.equal(readDay("lunch today", T).date, T);
  assert.equal(readDay("coffee", T).date, T);
  assert.deepEqual(readPeople("dinner with Sam and Pri at Osteria Nove", people), { ids: ["sam", "priya"], unknown: [] });
  assert.deepEqual(readPeople("drinks with Sam, Alex & mother last night", people), { ids: ["sam", "mom"], unknown: ["Alex"] });
  assert.equal(readVenue("dinner at osteria nove", restaurants).rec.id, "r1");
  assert.deepEqual(readVenue("lunch at Blue Door Cafe with Sam", restaurants), { name: "Blue Door Cafe", rec: null });
});

test("capture: a dinner becomes a visit, a meal in People, a linked charge and an optional archive entry", () => {
  const txns = [{ id: "t1", date: "2026-12-31", amount: -84, merchant: "OSTERIA NOVE OAKLAND" }, { id: "t2", date: "2026-12-31", amount: -12, merchant: "Coffee" }];
  const plan = planCapture("Dinner at Osteria Nove with Sam $84 last night", { people, restaurants, txns, trips: [], interactions: [] }, T);
  assert.equal(plan.kind, "dining");
  assert.deepEqual(plan.items.map((x) => [x.kind, x.action, x.on]), [["restaurant", "update", true], ["interaction", "create", true], ["txn", "link", true], ["experience", "create", false]]);
  assert.deepEqual(plan.items[0].fields.visit, { date: "2026-12-31", people: ["sam"], cost: 84, currency: "USD" });
  assert.equal(plan.items[1].fields.type, "meal");
  assert.equal(plan.items[2].fields.txnId, "t1");
  assert.ok(!plan.items.some((x) => x.kind === "expense"), "a charge that exists is linked, not copied");
  // a birthday dinner is one to remember
  const special = planCapture("Birthday dinner at Osteria Nove with Sam", { people, restaurants }, T);
  assert.equal(special.items.find((x) => x.kind === "experience").on, true);
});

test("capture: duplicates are caught, trips are found, new places and unknown names are said plainly", () => {
  const interactions = [{ id: "i1", date: "2026-12-20", type: "meal", people: ["sam"] }];
  const dup = planCapture("Dinner at Osteria Nove with Sam on Dec 20", { people, restaurants, interactions }, T);
  const visit = dup.items.find((x) => x.kind === "restaurant"), meal = dup.items.find((x) => x.kind === "interaction");
  assert.equal(visit.on, false); assert.ok(visit.dup);
  assert.equal(meal.on, false); assert.equal(meal.dup.id, "i1");
  const trips = [{ id: "tr1", name: "Athens & Naxos", start: "2026-12-28", end: "2027-01-03" }];
  const away = planCapture("Lunch at Taverna Kostas with Alex €42 yesterday", { people, restaurants, trips, txns: [] }, T, { base: "USD" });
  assert.deepEqual(away.items.map((x) => [x.kind, x.action]), [["restaurant", "create"], ["expense", "create"], ["experience", "create"]]);
  assert.equal(away.items[1].fields.tripId, "tr1");
  assert.equal(away.items[1].fields.currency, "EUR");
  assert.deepEqual(away.unknown, ["Alex"]);
  assert.equal(away.trip.name, "Athens & Naxos");
});

test("capture: people updates, and everything else falls back to the single suggestion", () => {
  let p = planCapture("Called Mom", { people, interactions: [] }, T);
  assert.equal(p.kind, "people");
  assert.deepEqual([p.items[0].fields.type, p.items[0].fields.people], ["call", ["mom"]]);
  p = planCapture("Sam's birthday is March 14", { people }, T);
  assert.deepEqual(p.items[0].fields, { personId: "sam", patch: { birthday: "03-14" } });
  p = planCapture("gift idea for Priya: a ceramics class", { people: [{ ...people[1], gifts: ["Tea"] }] }, T);
  assert.deepEqual(p.items[0].fields.patch.gifts, ["Tea", "a ceramics class"]);
  p = planCapture("buy oat milk", { people }, T);
  assert.equal(p.kind, "single");
  assert.equal(p.classic.kind, "shopping");
  // a dinner in the future is a plan, not a memory: the single suggestion handles it (an event)
  p = planCapture("Dinner at Osteria Nove with Sam Friday 7pm", { people, restaurants }, "2027-01-04");
  assert.ok(p.kind === "single" || p.items.every((x) => x.fields.date <= "2027-01-04" || x.fields.visit?.date <= "2027-01-04"));
});
