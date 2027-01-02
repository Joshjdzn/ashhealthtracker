// Sprint 11 §18: the unified activity timeline. Built from existing records (nothing stored), across departments;
// journals never appear; private groups only when allowed; spending is one line per day; future items are planned,
// cancelled ones are absent; related items share a trip, people or the day; "on this day" shows lived highlights only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rangeOf, activityItems, filterActivity, groupActivity, relatedTo, onThisDay, sourceCounts } from "../js/hq/activity.js";

const today = "2027-01-06";
const d = {
  events: [
    { id: "e1", title: "Dentist", start: "2027-01-05", startTime: "10:00", endTime: "11:00" },
    { id: "e2", title: "Standup", start: "2027-01-04", startTime: "09:00", endTime: "09:15", recur: { freq: "weekdays", days: [1, 2, 3, 4, 5] } },
    { id: "e3", title: "Cancelled lunch", start: "2027-01-05", status: "cancelled" },
    { id: "e4", title: "Secret thing", start: "2027-01-05", private: true },
  ],
  txns: [
    { id: "x1", date: "2027-01-05", amount: -40, merchant: "Grocer" },
    { id: "x2", date: "2027-01-05", amount: -12.5, merchant: "Cafe" },
    { id: "x3", date: "2027-01-05", amount: -500, kind: "transfer" },
    { id: "x4", date: "2027-01-05", amount: 2000, kind: "income" },
  ],
  trips: [{ id: "t1", name: "Lisbon weekend", start: "2027-01-08", end: "2027-01-10", status: "booked" }, { id: "t0", name: "Old idea", start: "2027-01-07", status: "idea" }],
  reservations: [{ id: "r1", tripId: "t1", name: "Flight to Lisbon", type: "flight", start: "2027-01-08T07:30", travelers: ["me", "p1"] }],
  experiences: [{ id: "x9", title: "Concert", date: "2027-01-05", status: "done", people: ["p1"], highlight: true }, { id: "x8", title: "Never happened", date: "2027-01-03", status: "planned" }],
  interactions: [{ id: "i1", date: "2027-01-05", type: "meal", people: ["p1"], place: "Tasca" }],
  people: [{ id: "p1", name: "Sam Rivera", preferred: "Sam" }],
  goals: [{ id: "g1", title: "Run a 10K", status: "completed", completedOn: "2027-01-04" }],
  journals: [{ id: "j1", date: "2027-01-05", title: "Private thoughts" }],
  appointments: [{ id: "a1", date: "2027-01-07", reason: "Checkup", status: "planned" }],
  bridged: [{ id: "b1", app: "specular-hq", type: "deadline", category: "business.deadlines", payload: { title: "Pitch deck", due: "2027-01-07" } }, { id: "b2", app: "entertainment-os", type: "completed", category: "entertainment.completed", payload: { title: "A novel", completedAt: "2027-01-03" } }],
};

test("a week across departments, built from the records; journals never, cancelled never, future is planned", () => {
  const r = rangeOf("week", today);
  assert.deepEqual([r.from, r.to], ["2027-01-04", "2027-01-10"], "weeks start on Monday");
  const items = activityItems(d, { from: r.from, to: r.to, today, privateOk: true });
  const titles = items.map((x) => x.title);
  assert.ok(titles.includes("Dentist"));
  assert.equal(titles.filter((t) => t === "Standup").length, 5, "a weekday series shows each weekday");
  assert.ok(!titles.some((t) => /Cancelled|Never happened|Old idea|Private thoughts/.test(t)), "cancelled, ideas, unlived plans and journals are absent");
  const money = items.filter((x) => x.src === "money");
  assert.equal(money.length, 1, "one line per day");
  assert.equal(money[0].title, "$52.50 spent", "transfers and income aren't spending");
  assert.match(money[0].detail, /2 payments: Grocer, Cafe/);
  const trip = items.find((x) => x.src === "trip");
  assert.equal(trip.planned, true);
  assert.equal(items.find((x) => x.title === "Pitch deck").src, "business");
  assert.ok(items.find((x) => x.src === "people").title.includes("Sam"));
  assert.deepEqual(Object.keys(sourceCounts(items)).sort(), ["booking", "business", "event", "experience", "goal", "medical", "money", "people", "trip"]);
});

test("private groups and private records only when allowed", () => {
  const items = activityItems(d, { from: "2027-01-04", to: "2027-01-10", today, privateOk: false });
  const srcs = new Set(items.map((x) => x.src));
  for (const s of ["money", "trip", "booking", "experience", "people", "medical"]) assert.ok(!srcs.has(s), `${s} hidden`);
  assert.ok(!items.some((x) => x.title === "Secret thing"));
  assert.ok(srcs.has("event") && srcs.has("goal") && srcs.has("business"));
});

test("filters, grouping, zoom ranges and related items", () => {
  const items = activityItems(d, { from: "2027-01-01", to: "2027-01-31", today, privateOk: true });
  assert.ok(filterActivity(items, { sources: ["event"] }).every((x) => x.src === "event"));
  assert.ok(filterActivity(items, { highlights: true }).every((x) => x.highlight));
  assert.deepEqual(filterActivity(items, { q: "lisbon flight" }).map((x) => x.title), ["Flight to Lisbon"]);
  assert.deepEqual(filterActivity(items, { depts: ["travel"] }).map((x) => x.src).sort(), ["booking", "trip"]);
  assert.equal(groupActivity(items, "year")[0].key, "2027-01");
  assert.ok(groupActivity(items, "month").every((g) => g.items.every((x) => x.date === g.key)));
  const flight = items.find((x) => x.title === "Flight to Lisbon");
  assert.equal(relatedTo(flight, items)[0].title, "Lisbon weekend", "same trip first");
  const concert = items.find((x) => x.title === "Concert");
  assert.ok(relatedTo(concert, items).some((x) => x.src === "people"), "same person");
  assert.deepEqual(Object.values(rangeOf("month", "2027-02-14")).slice(2), ["2027-02-01", "2027-02-28", "2027-01-01", "2027-03-01"]);
  assert.deepEqual([rangeOf("year", "2027-06-01").from, rangeOf("year", "2027-06-01").to], ["2027-01-01", "2027-12-31"]);
  assert.equal(rangeOf("nonsense", "2027-01-06").zoom, "week");
});

test("on this day: lived highlights from earlier years only", () => {
  const past = { experiences: [{ id: "o1", title: "Climbed the peak", date: "2025-01-06", status: "done", highlight: true }, { id: "o2", title: "Ordinary day", date: "2024-01-06", status: "done" }], events: [{ id: "oe", title: "A meeting", start: "2026-01-06" }] };
  const m = onThisDay(past, today, { privateOk: true });
  assert.deepEqual(m.map((x) => [x.year, x.items.map((i) => i.title)]), [[2025, ["Climbed the peak"]]]);
  assert.deepEqual(onThisDay(past, today, { privateOk: false }), [], "experiences are in a private group");
});
