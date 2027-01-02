// Sprint 10 Time Machine and review stories (js/hq/timemachine.js): months, quarters and years; every line marked
// recorded, reconstructed or missing (never zero); private moments left out; the story built from the facts with
// fixed sentences; your own lessons quoted; a snapshot frozen with a review and what changed since.
import { test } from "node:test";
import assert from "node:assert/strict";
import { periodOf, periodFacts, storyOf, snapshotOf, sinceSnapshot } from "../js/hq/timemachine.js";

const T = "2027-01-01";

test("time machine: periods by month, quarter and year", () => {
  assert.deepEqual(periodOf("2026-11", T), { kind: "month", id: "2026-11", start: "2026-11-01", end: "2026-11-30", label: "November 2026", prev: "2026-10", next: "2026-12", partial: false, future: false });
  const q = periodOf("2026-Q1", T);
  assert.deepEqual([q.start, q.end, q.prev, q.next, q.label], ["2026-01-01", "2026-03-31", "2025-Q4", "2026-Q2", "Q1 2026"]);
  const y = periodOf("2027", T);
  assert.deepEqual([y.kind, y.partial, y.future], ["year", true, false]);
  assert.equal(periodOf("2024-02", T).end, "2024-02-29");
  assert.equal(periodOf("nonsense", T).id, "2027-01");
  assert.equal(periodOf("2026-13", T).id, "2027-01");
  assert.equal(periodOf("2027-03", T).future, true);
  assert.equal(periodOf("2026-12", T).next, "2027-01");
});

const input = {
  flow: { income: 5200, spending: 3100, net: 2100, n: 42 },
  worth: { start: { total: 40000, asOf: "2026-10-28" }, end: { total: 42500, asOf: "2026-11-29" } },
  goals: [{ id: "g1", title: "Read 24 books", completedOn: "2026-11-20", lessons: "Shorter books count too.", updatedAt: "2026-11-20T10:00:00Z" }, { id: "g2", title: "Run a 10k", start: "2026-11-03" }, { id: "g3", title: "Later", completedOn: "2026-12-05" }],
  trips: [{ id: "t1", name: "Lisbon", destination: "Portugal", start: "2026-10-29", end: "2026-11-03" }, { id: "t2", name: "Cancelled", start: "2026-11-10", status: "cancelled" }],
  experiences: [{ id: "e1", title: "Jazz night", status: "done", date: "2026-11-14", highlight: true }, { id: "e2", title: "Someday", status: "someday", date: "2026-11-15" }],
  interactions: [{ id: "i1", date: "2026-11-02", type: "meal", people: ["p1"] }, { id: "i2", date: "2026-11-09", type: "call", people: ["p1", "p2"] }, { id: "i3", date: "2026-11-10", type: "meal", people: ["p3"], private: true }],
  decisions: [{ id: "d1", title: "Switch gyms", chosen: "Yes", date: "2026-11-05", status: "reviewed", lessons: "Check the hours first.", reviewOn: "2026-11-25" }, { id: "d2", title: "Open", date: "2026-11-06" }],
  projects: [{ id: "x1", title: "Shelves", status: "done", doneOn: "2026-11-18", milestones: [{ title: "Cut", done: true, doneOn: "2026-11-10" }] }],
  books: [{ title: "Piranesi", status: "done", finished: "2026-11-12" }],
  bridged: [{ category: "entertainment.completed", payload: { title: "A series", completedAt: "2026-11-21" } }, { category: "entertainment.completed", hidden: true, payload: { title: "Hidden", completedAt: "2026-11-22" } }],
  principles: [{ kind: "lesson", text: "Rest is part of the plan.", date: "2026-11-30", from: "A long month" }],
  health: (k) => (k === "2026-11-05" ? { steps: 8000, sleep: 7, workout: true } : k === "2026-11-06" ? { steps: 10000, sleep: null, workout: false } : null),
  time: { total: 600, byCat: [{ name: "Deep work", minutes: 400 }, { name: "Admin", minutes: 200 }] },
  names: (id) => ({ p1: "Sam", p2: "Priya", p3: "Secret" }[id]),
  cur: (v) => `$${Math.round(v)}`,
};

test("time machine: facts by section, each marked, private moments left out, missing never zero", () => {
  const p = periodOf("2026-11", T), f = periodFacts(input, p, T);
  const sec = (id) => f.sections.find((s) => s.id === id);
  assert.equal(sec("money").lines[0].text, "$5200 in and $3100 out, from 42 transactions");
  assert.equal(sec("money").lines[2].basis, "reconstructed");
  assert.match(sec("money").lines[2].note, /2026-10-28 and 2026-11-29/);
  assert.equal(sec("goals").lines[0].text, "Reached Read 24 books");
  assert.ok(sec("goals").lines.some((l) => l.text === "Started Run a 10k"));
  assert.equal(sec("health").n, 2);
  assert.ok(sec("health").lines.some((l) => l.text === "9,000 steps a day on average, over the 2 days with steps"));
  assert.ok(sec("health").lines.some((l) => /7\.0 hours of sleep on average, over 1 night recorded/.test(l.text)));
  assert.equal(sec("experiences").n, 1);
  assert.equal(sec("travel").n, 1, "the trip that overlaps counts; the cancelled one doesn't");
  assert.equal(sec("travel").lines[0].text, "Lisbon (Portugal), Oct 29 – Nov 3");
  assert.equal(sec("people").lines[0].text, "2 moments with 2 people logged, 1 in person");
  assert.ok(!JSON.stringify(sec("people")).includes("Secret"));
  assert.equal(sec("entertainment").lines[0].text, "Finished A series");
  assert.equal(sec("projects").n, 2);
  assert.equal(sec("decisions").lines[0].text, "Decided: Switch gyms");
  assert.equal(sec("learning").lines[0].text, "Finished Piranesi");
  assert.match(sec("time").lines[0].text, /^10 hours recorded, most on Deep work and Admin$/);
  assert.deepEqual(f.words.map((w) => w.text), ["Check the hours first.", "Shorter books count too.", "Rest is part of the plan."]);
  // an empty month: every section says it wasn't recorded, nothing reads as zero
  const empty = periodFacts({ health: () => null }, periodOf("2026-06", T), T);
  assert.ok(empty.sections.every((s) => s.status === "missing"));
  assert.ok(!JSON.stringify(empty).match(/\b0 (steps|hours|transactions)/));
  assert.equal(empty.sections.find((s) => s.id === "money").lines[0].basis, "missing");
});

test("time machine: the story, snapshots and what changed since", () => {
  const p = periodOf("2026-11", T), f = periodFacts(input, p, T), st = storyOf(f);
  assert.equal(st.title, "Month in review: November 2026");
  assert.equal(st.parts[0].text, "In November 2026: $5200 in and $3100 out, from 42 transactions.");
  assert.ok(st.parts.every((x) => x.basis === "confirmed" || x.basis === "reconstructed"));
  assert.equal(st.parts.find((x) => x.text.startsWith("Net worth")).basis, "reconstructed");
  assert.deepEqual(st.missing, []);
  const emptyStory = storyOf(periodFacts({ health: () => null }, periodOf("2026-06", T), T));
  assert.equal(emptyStory.parts.length, 0);
  assert.equal(emptyStory.missing.length, 11);
  const snap = snapshotOf(f, "2026-12-01T10:00:00Z");
  assert.equal(snap.period, "2026-11");
  assert.equal(snap.n.travel, 1);
  assert.deepEqual(sinceSnapshot(snap, f), []);
  const later = periodFacts({ ...input, experiences: [...input.experiences, { id: "e3", title: "Museum", status: "done", date: "2026-11-28" }] }, p, T);
  assert.deepEqual(sinceSnapshot(snap, later), [{ id: "experiences", title: "Experiences", then: 1, now: 2 }]);
  assert.deepEqual(sinceSnapshot(null, f), []);
});
