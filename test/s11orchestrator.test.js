// Sprint 11 §4, the life orchestrator (js/hq/orchestrator.js): cross-department signals with their basis (confirmed,
// estimate, suggestion), capacity with honest tradeoffs, and schedule proposals that place flexible work in free
// time three ways without touching anything until applied.
import { test } from "node:test";
import assert from "node:assert/strict";
import { coordinate, capacity, proposeSchedules, freeIn, windowsOf } from "../js/hq/orchestrator.js";

const T = "2027-01-04"; // a Monday
const hqTime = { workDays: [1, 2, 3, 4, 5], workStart: "09:00", workEnd: "17:00" };

test("orchestrator: windows and free time come from the calendar and your hours", () => {
  assert.deepEqual(windowsOf(T, hqTime).work, [{ s: 540, f: 1020 }]);
  assert.deepEqual(windowsOf("2027-01-09", hqTime).work, [], "Saturday has no work window");
  const events = [{ id: "e1", title: "Standup", start: T, startTime: "09:00", endTime: "10:00" }];
  assert.deepEqual(freeIn(events, T, "work", hqTime), [{ s: 600, f: 1020 }]);
  assert.deepEqual(freeIn(events, T, "work", hqTime, { away: true }), [], "away on a trip: nothing free");
});

test("orchestrator: signals where departments meet, each with what it rests on", () => {
  const d = {
    today: T, hqTime,
    trips: [{ id: "t1", name: "Athens & Naxos", start: "2027-01-12", end: "2027-01-17", destinations: [{ name: "Athens", country: "Greece" }] }],
    bridged: [{ id: "b1", app: "specular-hq", type: "deadline", payload: { title: "Final cut due", due: "2027-01-14" } }, { id: "b2", app: "entertainment-os", type: "release", payload: { title: "Season 2", date: "2027-01-07" } }],
    events: [{ id: "e1", title: "Dentist appointment", start: "2027-01-05", startTime: "08:00", endTime: "08:30" }, { id: "e2", title: "Board call", start: "2027-01-13", startTime: "16:00", endTime: "17:00" }, { id: "e3", title: "Lunch", start: T, startTime: "12:00", endTime: "13:00" }, { id: "e4", title: "Review", start: T, startTime: "12:30", endTime: "13:30" }],
    docs: [{ id: "d1", title: "Passport", identity: true, expires: "2027-04-01" }],
    goals: [{ id: "g1", title: "Write a novel", hoursPerWeek: 70, status: "active" }],
    tasks: [{ id: "x1", title: "Renew car registration", status: "open" }, { id: "x2", title: "renew car registration", status: "open" }],
    people: [{ id: "p1", name: "Sam Rivera", contactEvery: 14 }],
    interactions: [{ id: "i1", date: "2026-12-01", people: ["p1"] }],
    purchases: [{ id: "u1", item: "New laptop", amount: 2200, status: "wishlist" }],
    bills: [{ id: "bl1", name: "Rent", amount: 1650, due: "2027-01-15", status: "active" }],
  };
  const s = coordinate(d);
  const by = (id) => s.find((x) => x.id.startsWith(id));
  assert.equal(by("trip-biz").basis, "confirmed");
  assert.match(by("trip-biz").title, /1 business commitment during Athens/);
  assert.match(by("trip-own").why, /Board call/);
  assert.match(by("trip-doc").title, /Passport expires soon after/);
  assert.equal(by("goal-hours").basis, "estimate");
  assert.equal(by("buy:u1").basis, "confirmed");
  assert.match(by("buy:u1").why, /1650/);
  assert.equal(by("catchup").basis, "suggestion");
  assert.match(by("catchup").why, /every 14 days/);
  assert.ok(!/\d{4}-\d{2}-\d{2}/.test(s.map((x) => x.title).join(" ")), "titles read as dates, not ISO strings");
  assert.ok(by("ent:b2"), "a release on a free evening");
  assert.match(by("clash").why, /Lunch and Review \(30 min\)/);
  assert.ok(by("dup:x1:x2"), "two tasks alike (nothing merged)");
  assert.ok(by("prep:event:e1"), "prepare for the dentist");
  assert.deepEqual([...new Set(s.map((x) => x.level))], ["attention", "prepare", "info"], "attention first");
  assert.deepEqual(coordinate({ today: T }), [], "nothing recorded: nothing said");
});

test("orchestrator: capacity shows tradeoffs instead of pretending everything fits", () => {
  const d = { today: T, hqTime, events: [], goals: [{ id: "g1", title: "Novel", hoursPerWeek: 60, priority: "low" }, { id: "g2", title: "Spanish", hoursPerWeek: 3, priority: "high" }], tasks: [{ id: "x1", title: "Taxes", estimateMin: 240, status: "open", due: "2027-01-08", priority: "high" }] };
  const c = capacity(d, "week");
  assert.equal(c.days, 7);
  assert.ok(c.free.work > 0 && c.free.personal > 0);
  assert.equal(c.asked.work, 240);
  assert.ok(c.over.personal > 0, "60 h of novel doesn't fit a week of evenings");
  assert.equal(c.tradeoffs[0].id, "g1", "the low-priority goal is what gives");
  assert.ok(!c.tradeoffs.some((x) => x.id === "g2"), "the high-priority goal fits");
  assert.equal(capacity(d, "quarter").days, 91);
});

test("orchestrator: three schedule proposals, prep and travel included, trips skipped, deadlines respected", () => {
  const items = [
    { id: "a", title: "Tax return", minutes: 120, due: "2027-01-05", where: "work", pri: 0 },
    { id: "b", title: "Call insurer", minutes: 30, where: "work", prep: 15 },
    { id: "c", title: "Spanish practice", minutes: 60, where: "personal" },
    { id: "d", title: "Too big", minutes: 900, due: "2027-01-05", where: "work" },
  ];
  const d = { today: T, hqTime, events: [{ id: "e1", title: "All morning", start: T, startTime: "09:00", endTime: "12:00" }], trips: [{ id: "t", name: "Away", start: "2027-01-06", end: "2027-01-08" }] };
  const props = proposeSchedules(items, d, { days: 7 });
  assert.deepEqual(props.map((p) => p.id), ["soonest", "balanced", "evenings"]);
  const soon = props[0];
  const tax = soon.blocks.find((b) => b.itemId === "a");
  assert.equal(tax.date, T); assert.equal(tax.s, 720, "after the busy morning");
  const call = soon.blocks.find((b) => b.itemId === "b");
  assert.equal(call.f - call.s, 45, "prep time is added before");
  assert.ok(soon.blocks.every((b) => b.date < "2027-01-06" || b.date > "2027-01-08"), "nothing placed while away");
  assert.deepEqual(soon.unplaced.map((u) => u.itemId), ["d"]);
  assert.match(soon.unplaced[0].why, /before 2027-01-05/);
  const ev = props[2].blocks.find((b) => b.itemId === "c");
  assert.ok(ev.f <= 18 * 60, "evenings protected: personal blocks end by 6 PM");
  const bal = props[1];
  const perDay = {};
  for (const b of bal.blocks) perDay[b.date] = (perDay[b.date] || 0) + 1;
  assert.ok(Object.values(perDay).every((n) => n <= 2), "spread out: at most two a day");
});
