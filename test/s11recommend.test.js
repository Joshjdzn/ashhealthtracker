// Sprint 11 §15/§16: cross-department suggestions with why, sources, effort and timing; feedback (helpful, not helpful,
// incorrect, not relevant, later, less/more often, never) that never hides something whose facts changed; learning off;
// and the Personalization Centre's summary of what was learned and how.
import { test } from "node:test";
import assert from "node:assert/strict";
import { crossRecs, applyFeedback, learnedSummary } from "../js/hq/recommend.js";

const T = "2027-01-10";
const lib = {
  admincases: [{ id: "c1", title: "Refund", status: "waiting", deadline: "2027-01-05" }],
  persons: [{ id: "p1", name: "Sam", birthday: "01-20" }, { id: "p2", name: "Priya", birthday: "07-01" }],
  gifts: [],
  accounts: [{ id: "a1", name: "Card", type: "credit", benefits: [{ id: "b1", name: "Streaming", value: 10, period: "monthly", uses: [] }] }],
  researchs: [{ id: "r1", title: "Vacuum", status: "shortlisted", decideBy: "2027-01-12", options: [] }],
  projects: [{ id: "pr", title: "Shed", status: "active", milestones: [{ title: "Order wood", due: "2027-01-13" }] }],
  places: [{ id: "pl", name: "Museum", status: "wishlist", category: "museum", city: "Oakland" }],
};

test("suggestions: from Sprint 11's systems, each with why, sources, effort and timing", () => {
  const recs = crossRecs({ lib, today: T, appts: [{ id: "ap", title: "Haircut", date: "2027-01-11", medical: false, prep: { done: 0, total: 2 } }], catchups: [{ p: { id: "p2", name: "Priya" } }], memories: [{ title: "First half marathon", yearsAgo: 2, k: "experience", id: "e1" }] });
  const ids = recs.map((r) => r.id);
  for (const id of ["cases", "appt-prep", "gift-occasion", "catchup", "research", "milestones", "place-idea", "memory"]) assert.ok(ids.includes(id), id);
  for (const r of recs) { assert.ok(r.why && r.sig && r.when && r.effort && r.type, r.id); }
  const g = recs.find((r) => r.id === "gift-occasion");
  assert.equal(g.title, "Sam's birthday is in 10 days"); assert.deepEqual(g.evidence, [{ k: "person", id: "p1", title: "Sam" }]);
  assert.equal(recs.find((r) => r.id === "appt-prep").when, "today");
  assert.ok(!ids.includes("benefits"), "a credit with most of its month left isn't pressing");
  assert.ok(crossRecs({ lib: { ...lib, accounts: [] }, today: "2027-01-25" }).length >= 0);
  const late = crossRecs({ lib, today: "2027-01-25" });
  assert.ok(late.some((r) => r.id === "benefits"), "a credit that ends within two weeks with value left is suggested");
});

test("feedback: dismissals hold until the facts change; less, more and never per kind; learning can be switched off", () => {
  const recs = [{ id: "cases", type: "cases", cat: "lifestyle", weight: 3, sig: "a" }, { id: "memory", type: "memory", cat: "lifestyle", weight: 0.5, sig: "m" }, { id: "owed", type: "owed", cat: "wealth", weight: 2, sig: "o" }];
  assert.deepEqual(applyFeedback(recs, { items: { cases: { s: "incorrect", sig: "a" } } }, T).map((r) => r.id), ["owed", "memory"]);
  assert.deepEqual(applyFeedback([{ ...recs[0], sig: "b" }], { items: { cases: { s: "incorrect", sig: "a" } } }, T).map((r) => r.id), ["cases"], "new facts, shown again");
  assert.deepEqual(applyFeedback(recs, { items: { owed: { s: "snoozed", until: "2027-01-12" } } }, T).map((r) => r.id), ["cases", "memory"]);
  assert.ok(!applyFeedback(recs, { freq: { memory: "less" } }, T).some((r) => r.id === "memory"), "less often drops the weak ones");
  assert.deepEqual(applyFeedback(recs, { freq: { memory: "more" } }, T).map((r) => r.id), ["cases", "memory", "owed"]);
  assert.ok(!applyFeedback(recs, { never: { owed: true } }, T).some((r) => r.id === "owed"));
  const useful = { items: { x: { s: "useful", cat: "wealth" }, y: { s: "useful", cat: "wealth" }, z: { s: "useful", cat: "wealth" }, w: { s: "useful", cat: "wealth" } } };
  assert.equal(applyFeedback(recs, useful, T)[0].id, "owed", "helpful feedback lifts its department");
  assert.equal(applyFeedback(recs, { ...useful, learning: false }, T)[0].id, "cases", "with learning off, feedback doesn't reorder");
  assert.ok(!applyFeedback(recs, { off: { lifestyle: true } }, T).some((r) => r.cat === "lifestyle"));
});

test("personalization: what was learned, how, with confidence; temporary things end", () => {
  const hq = { recs: { items: { a: { s: "useful", cat: "wealth", at: "2027-01-02" }, b: { s: "useful", cat: "wealth", at: "2027-01-05" }, c: { s: "irrelevant", cat: "wealth" }, d: { s: "snoozed", until: "2027-01-15" }, e: { s: "snoozed", until: "2027-01-01" } }, freq: { memory: "less" }, never: { "place-idea": true }, off: { health: true }, learning: true },
    mail: { vip: ["a@b.c"], muted: [], prio: {}, rules: [] }, modes: { active: "travel", until: "2027-01-20" } };
  const L = learnedSummary(hq, T);
  assert.deepEqual(L.inferred.map((x) => [x.cat, x.up, x.down, x.effect, x.confidence, x.last]), [["wealth", 2, 1, "shown higher", "medium", "2027-01-05"]]);
  assert.deepEqual(L.kinds.map((x) => x.choice), ["Less often", "Never", "Switched off"]);
  assert.deepEqual(L.temporary.map((x) => x.id), ["d", "mode:travel"], "an expired snooze isn't listed");
  assert.deepEqual(L.explicit.map((x) => x.what), ["1 important sender"]);
  assert.equal(learnedSummary({ recs: { learning: false, items: { a: { s: "useful", cat: "time" } } } }, T).inferred[0].active, false);
});
