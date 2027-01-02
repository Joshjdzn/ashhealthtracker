// Sprint 11 §13.2, gifts (js/hq/gifts.js): occasions ahead with where the gift is up to, ideas from what you recorded
// (with their source, never from the relationship type, never repeating a gift already given), history from gift records
// and logged moments, recorded spend only, and progress with budgets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { occasionsAhead, ideasFor, giftHistory, giftSpend, inProgress, nextStep, deliveryOf, planFor } from "../js/hq/gifts.js";

const T = "2027-01-10";
const sam = { id: "sam", name: "Sam", birthday: "01-22", gifts: ["Coffee subscription", "Climbing day pass"], hobbies: ["Climbing"], movies: ["Arrival"], relations: [{ type: "partner" }] };
const mom = { id: "mom", name: "Mom", birthday: "02-01" };
const gifts = [
  { id: "g1", title: "Camera strap", people: ["sam"], occasion: "birthday", occasionDate: "2027-01-22", status: "bought", budget: 60, cost: 70, currency: "USD", purchaseId: "pu1" },
  { id: "g2", title: "Climbing day pass", people: ["sam"], status: "given", givenOn: "2026-06-01", cost: 25, occasion: "just because" },
  { id: "g3", title: "Mug", dir: "received", status: "received", people: ["sam"], givenOn: "2026-12-20" },
  { id: "g4", title: "Old idea", people: ["sam"], status: "dropped" },
];
const interactions = [{ id: "i1", date: "2026-03-03", people: ["sam"], gift: { dir: "given", item: "Arrival poster", cost: 30 } }];

test("gifts: occasions ahead show where each gift is up to", () => {
  const o = occasionsAhead([sam, mom], gifts, T, 30);
  assert.deepEqual(o.map((x) => [x.p.id, x.kind, x.state]), [["sam", "birthday", "bought"], ["mom", "birthday", "none"]]);
  assert.equal(o[0].days, 12); assert.equal(o[0].budget, 60); assert.equal(o[0].cost, 70);
  assert.deepEqual(planFor(o[1]), { title: "", people: ["mom"], occasion: "birthday", occasionDate: "2027-02-01", status: "planned", dir: "give" });
});

test("gifts: ideas come from the record with their source, skip what was given, and ignore the relationship type", () => {
  const ideas = ideasFor(sam, gifts, interactions);
  assert.deepEqual(ideas.map((x) => x.text), ["Coffee subscription", "Something to do with climbing"], "the day pass and the Arrival poster were already given");
  assert.equal(ideas[0].source, "On their record");
  assert.equal(ideas[1].source, "They like it (hobbies)");
  const same = ideasFor({ ...sam, relations: [{ type: "colleague" }] }, gifts, interactions);
  assert.deepEqual(same, ideas, "the kind of relationship changes nothing");
  assert.deepEqual(ideasFor({ id: "x", name: "X" }, [], []), []);
});

test("gifts: history, recorded spend, progress and delivery", () => {
  const h = giftHistory("sam", gifts, interactions);
  assert.deepEqual(h.map((x) => [x.item, x.dir, x.src]), [["Mug", "received", "gift"], ["Climbing day pass", "given", "gift"], ["Arrival poster", "given", "interaction"]]);
  const s = giftSpend([...gifts, { id: "g5", title: "Book", status: "given", givenOn: "2026-08-01" }], "2026-01-01", "2026-12-31");
  assert.deepEqual([s.n, s.costed, s.total], [2, 1, 25], "a gift without a cost isn't counted as free");
  const p = inProgress(gifts, T);
  assert.deepEqual(p.map((x) => [x.g.id, x.over, x.days]), [["g1", true, 12]]);
  assert.equal(nextStep("bought"), "wrapped"); assert.equal(nextStep("given"), null); assert.equal(nextStep("received"), null);
  assert.deepEqual(deliveryOf(gifts[0], [{ id: "pu1", status: "shipped" }]), { state: "shipped", source: "purchase", returnBy: null });
  assert.deepEqual(deliveryOf({ delivery: "ordered" }), { state: "ordered", source: "you noted" });
  assert.equal(deliveryOf({}), null);
});
