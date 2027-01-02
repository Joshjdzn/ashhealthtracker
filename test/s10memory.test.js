// Sprint 10 memory engine (js/hq/memory.js): recall by person, place, day and record from the records you keep;
// every memory says why it came up; journals and medical records are never read; money and documents only if
// switched on; hidden connections and restricted records stay out; nothing in the future is a memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { moments, mayUse, recallPerson, recallPlace, placeList, onThisDay, around, hideKey } from "../js/hq/memory.js";

const T = "2027-01-01";
const lib = {
  persons: [{ id: "sam", name: "Sam Rivera", email: "sam@example.com" }, { id: "priya", name: "Priya Shah" }],
  interactions: [
    { id: "i1", date: "2026-12-20", type: "meal", people: ["sam"], place: "Osteria Nove, Oakland" },
    { id: "i2", date: "2026-11-02", type: "call", people: ["sam", "priya"] },
    { id: "i3", date: "2026-10-01", type: "meal", people: ["sam"], private: true },
    { id: "i4", date: "2027-02-01", type: "meal", people: ["sam"] },
  ],
  restaurants: [{ id: "r1", name: "Osteria Nove", city: "Oakland", area: "Temescal", visits: [{ date: "2026-12-20", people: ["sam"], cost: 84 }, { date: "2025-06-01", people: ["priya"] }] }],
  trips: [{ id: "t1", name: "Lisbon long weekend", destination: "Lisbon, Portugal", start: "2026-01-01", end: "2026-01-04", with: ["me", "sam"] }],
  experiences: [{ id: "e1", title: "Fado night", status: "done", date: "2026-01-02", place: "Lisbon", tripId: "t1" }, { id: "e2", title: "Someday", status: "someday", date: "2026-03-01" }],
  events: [{ id: "ev1", title: "Lunch", start: "2026-12-20", attendees: [{ email: "SAM@example.com" }] }],
  journals: [{ id: "j1", date: "2026-12-20", title: "About Sam", body: "private" }],
  medications: [{ id: "m1", name: "Something", started: "2026-12-20" }],
  txns: [{ id: "x1", date: "2026-12-20", amount: -84, merchant: "OSTERIA NOVE", tripId: "t1" }],
  notes: [{ id: "n1", title: "Sam's book ideas", createdAt: "2026-12-01T10:00:00Z", links: [{ k: "person", id: "sam" }] }],
};

test("memory: what it may read, and moments from the library", () => {
  assert.equal(mayUse("journal", { kinds: { journal: true } }), false, "journals never");
  assert.equal(mayUse("medication", {}), false);
  assert.equal(mayUse("txn", {}), false, "money only if switched on");
  assert.equal(mayUse("txn", { kinds: { txn: true } }), true);
  assert.equal(mayUse("trip", { kinds: { trip: false } }), false);
  const ms = moments(lib, {}, T);
  const kinds = new Set(ms.map((m) => m.k));
  assert.ok(!kinds.has("journal") && !kinds.has("medication") && !kinds.has("txn"));
  assert.ok(!ms.some((m) => m.id === "i3"), "private moments are left out");
  assert.ok(!ms.some((m) => m.id === "i4"), "the future isn't a memory");
  assert.ok(!ms.some((m) => m.id === "e2"), "a someday idea isn't a memory");
  assert.equal(ms.filter((m) => m.k === "restaurant").length, 2, "one moment per visit");
  assert.deepEqual(ms.find((m) => m.k === "event").people, ["sam"], "event attendees by the email you saved");
});

test("memory: recall by person and by place, each with its reason", () => {
  const r = recallPerson("sam", lib, {}, T);
  assert.deepEqual(r.items.map((m) => [m.k, m.id, m.why]).slice(0, 3), [["event", "ev1", "with"], ["interaction", "i1", "with"], ["restaurant", "r1", "with"]]);
  assert.ok(r.items.some((m) => m.k === "note" && m.why === "linked"));
  assert.ok(r.items.some((m) => m.k === "trip" && m.id === "t1"));
  assert.equal(r.last.date, "2026-12-20");
  assert.equal(r.places[0].place, "Osteria Nove");
  const hidden = recallPerson("sam", lib, { hidden: [hideKey("person:sam", { k: "event", id: "ev1" })] }, T);
  assert.ok(!hidden.items.some((m) => m.id === "ev1"), "a connection you hid stays hidden");
  const restricted = recallPerson("sam", lib, { restricted: ["trip:t1"] }, T);
  assert.ok(!restricted.items.some((m) => m.id === "t1"), "a restricted record never comes up");
  const p = recallPlace("lisbon", lib, {}, T);
  assert.deepEqual(p.items.map((m) => m.id), ["e1", "t1"]);
  assert.ok(p.items.every((m) => m.why === "place"));
  assert.equal(p.last.id, "e1");
  assert.equal(recallPlace("oakland", lib, {}, T).restaurants.length, 2);
  assert.deepEqual(recallPlace("  ", lib, {}, T).items, []);
  assert.ok(placeList(lib, {}, T).some((x) => x.place === "Oakland" && x.n >= 2));
});

test("memory: on this day and around a record", () => {
  const otd = onThisDay(lib, {}, T);
  assert.deepEqual(otd.map((m) => [m.id, m.yearsAgo]), [["t1", 1]]);
  const a = around("trip", "t1", lib, {}, T);
  assert.equal(a.items.find((m) => m.id === "e1").why, "linked", "the experience on the trip");
  assert.ok(a.items.some((m) => m.id === "i1" && m.why === "with"), "moments with the same people");
  assert.ok(!a.items.some((m) => m.k === "txn"), "money stays out unless switched on");
  const withMoney = around("trip", "t1", lib, { kinds: { txn: true } }, T);
  assert.equal(withMoney.items.find((m) => m.k === "txn").why, "linked");
  assert.deepEqual(around("trip", "nope", lib, {}, T).items, []);
});
