/* Sprint 07 addendum: the calendar's colours, layers, grouping and summaries (calstyle.js), bookings and money
   dates on the calendar (calitems.js), and the calendar settings the server keeps (records.js). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanHQ } from "../js/hq/records.js";
import { catStyle, eventStyle, ruleCategory, inScope, tidyAllDay, daySummary, allocation, gaps, CAT_DEFAULTS } from "../js/hq/calstyle.js";
import { calendarItems, resItems } from "../js/hq/calitems.js";

const hqOf = (x = {}) => cleanHQ(x);
const state = (lib, hq = {}) => ({ library: lib, hq: cleanHQ(hq) });

test("category colours: yours first, then the built-in default, then the group; every category has an icon too", () => {
  const hq = hqOf();
  assert.equal(catStyle(hq, "meetings").color, CAT_DEFAULTS.meetings.color, "by id");
  assert.equal(catStyle(hq, "Meetings").color, CAT_DEFAULTS.meetings.color, "by name, any case");
  assert.equal(catStyle(hq, "Exercise").ico, "dumbbell");
  const mine = hqOf({ time: { categories: [{ id: "exercise", name: "Exercise", group: "health", color: "#123456" }, { id: "piano", name: "Piano", group: "growth" }] } });
  assert.equal(catStyle(mine, "Exercise").color, "#123456", "your colour wins");
  assert.equal(catStyle(mine, "Piano").color, "#B09EFF", "a category of your own takes its group's colour");
  assert.equal(catStyle(mine, "Piano").ico, "book");
  assert.equal(catStyle(mine, "").name, "", "no category");
});

test("colour by category or by calendar, and naming rules for events that aren't yours to edit", () => {
  const hq = hqOf({ calendar: { rules: [{ m: "standup", c: "Meetings" }, { m: "", c: "Rest" }, { m: "x".repeat(200), c: "Rest" }] } });
  assert.equal(hq.calendar.rules.length, 2, "empty rules are dropped");
  assert.equal(hq.calendar.rules[1].m.length, 60, "and long ones trimmed");
  const g = { title: "Daily Standup", gcal: "c|cal|e1", color: "#FF0000" };
  assert.equal(ruleCategory(hq, g), "Meetings", "a rule names it by its title");
  assert.equal(ruleCategory(hq, { ...g, category: "Admin" }), "Admin", "an event's own category always wins");
  assert.equal(eventStyle(hq, g).color, CAT_DEFAULTS.meetings.color, "by category (the rule's)");
  assert.equal(eventStyle(hq, g, { colorBy: "calendar", calColor: () => "#00AA00" }).color, "#00AA00", "by calendar: the Google calendar's colour");
  assert.equal(eventStyle(hq, { title: "Lunch", color: "#ABCDEF" }).color, "#ABCDEF", "no category: an event keeps a colour of its own");
});

test("personal, work or everything", () => {
  const hq = hqOf();
  const ev = (category) => ({ kind: "event", rec: { category } });
  assert.equal(inScope(hq, ev("Meetings"), "work"), true);
  assert.equal(inScope(hq, ev("Meetings"), "personal"), false);
  assert.equal(inScope(hq, ev("Relationships"), "personal"), true);
  assert.equal(inScope(hq, ev(""), "personal"), true, "no category counts as personal");
  assert.equal(inScope(hq, { kind: "bill" }, "work"), false, "money dates are personal");
  assert.equal(inScope(hq, ev("Meetings"), "all"), true);
});

test("all-day rows: several tasks due become one group, a few items show, the rest are counted, nothing is lost", () => {
  const t = (i) => ({ key: `t${i}`, kind: "task", due: true, title: `Task ${i}` });
  const items = [t(1), t(2), t(3), { key: "e", kind: "event", title: "Holiday" }, { key: "b", kind: "bill", title: "Rent" }, { key: "c", kind: "chore", title: "Bins" }];
  const r = tidyAllDay(items, { max: 2 });
  assert.equal(r.groups.length, 1, "three tasks due: grouped (one home task isn't)");
  assert.equal(r.groups[0].items.length, 3);
  assert.equal(r.shown[0].kind, "event", "events first");
  assert.equal(r.shown.length + r.hidden, 4, "event, group, bill, chore: all accounted for");
  assert.equal(tidyAllDay(items, { max: 0 }).hidden, 0, "max 0 shows everything");
  assert.equal(tidyAllDay([t(1), t(2), t(3)], { max: 2 }).hidden, 0, "+1 more would take the same room, so the last one shows");
});

test("a day's shape: overlaps aren't counted twice, free time is inside working hours, an empty day says so", () => {
  const items = [{ s: 540, f: 600, kind: "event", rec: { attendees: [{ email: "a@b.c" }] } }, { s: 570, f: 630, kind: "event", rec: {} }, { s: 780, f: 840, kind: "event", rec: { transparent: true } }, { s: 900, f: 960, kind: "event", rec: { status: "cancelled" } }];
  const d = daySummary(items, { s: 540, f: 1020 }, { isMeeting: (ev) => (ev.attendees || []).length > 0 });
  assert.equal(d.planned, 90, "9:00–10:30 merged; free-time and cancelled events don't count");
  assert.equal(d.meetings, 1);
  assert.equal(d.free, 480 - 90);
  assert.deepEqual(d.longest, { s: 630, f: 1020 });
  const e = daySummary([], { s: 540, f: 1020 });
  assert.equal(e.empty, true);
  assert.equal(e.free, 480);
  assert.equal(daySummary([], null).free, null, "not a working day: no free time claimed");
});

test("planned time by category, and free gaps for the agenda (including after the last thing)", () => {
  const hq = hqOf();
  const a = allocation(hq, [{ kind: "event", s: 540, f: 600, rec: { category: "Meetings" } }, { kind: "event", s: 600, f: 720, rec: { category: "Strategic work" } }, { kind: "task", s: 800, f: 900, rec: {} }, { kind: "event", s: 900, f: 960, rec: { category: "Meetings", transparent: true } }]);
  assert.deepEqual(a.map((x) => [x.name, x.min]), [["Strategic work", 120], ["Meetings", 60]], "events only; shown-as-free left out");
  const g = gaps([{ s: 540, f: 600 }, { s: 780, f: 840 }], 120, { s: 420, f: 1260 });
  assert.deepEqual(g, [{ s: 600, f: 780 }, { s: 840, f: 1260, last: true }]);
  assert.deepEqual(gaps([], 120), [], "an empty day has no gaps to announce");
});

test("bookings on the calendar: a flight leg in your own clock, a stay across its nights, a car's pick-up and drop-off", () => {
  const tz = process.env.TZ;
  process.env.TZ = "America/Los_Angeles";
  try {
    const flight = { id: "r1", type: "flight", name: "SFO ⇄ LIS", segments: [{ carrier: "SA", number: "100", from: "SFO", to: "LIS", dep: "2027-03-10T18:00", depTz: "America/Los_Angeles", arr: "2027-03-11T13:30", arrTz: "Europe/Lisbon" }] };
    const [leg] = resItems(flight);
    assert.equal(leg.date, "2027-03-10");
    assert.equal(leg.s, 18 * 60);
    assert.match(leg.title, /SA 100: SFO → LIS/);
    assert.match(leg.sub, /Arrives 03-11/, "an overnight flight says when it lands");
    const stay = resItems({ id: "r2", type: "lodging", name: "Apartment", start: "2027-03-11T16:00", startTz: "Europe/Lisbon", end: "2027-03-15T11:00", endTz: "Europe/Lisbon", checkIn: "16:00" });
    assert.equal(stay.length, 1);
    assert.equal(stay[0].s, null, "a stay is all-day");
    assert.equal(stay[0].end, "2027-03-14", "the nights, not the check-out morning");
    const car = resItems({ id: "r3", type: "car", name: "Compact", start: "2027-03-12T10:00", end: "2027-03-14T10:00" });
    assert.deepEqual(car.map((x) => x.title.split(":")[0]), ["Pick up", "Drop off"]);
    assert.equal(car[0].s, 600, "no time zone: the time as written");
  } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
});

test("money dates and bookings are calendar layers you can switch off; cancelled bookings stay off", () => {
  const st = state({
    reservations: [{ id: "r1", type: "activity", name: "Tile workshop", start: "2027-01-02T10:00", status: "confirmed" }, { id: "r2", type: "activity", name: "Cancelled tour", start: "2027-01-02T12:00", status: "cancelled" }],
    accounts: [{ id: "c1", name: "Rewards card", type: "credit", dueDay: 2, minPay: 35, currency: "USD" }],
    loans: [{ id: "l1", name: "Car help", dir: "lent", status: "active", payment: 250, firstDue: "2026-12-02", perYear: 12, currency: "USD" }],
    bills: [{ id: "b1", name: "FilmBox", kind: "subscription", status: "trial", trialEnds: "2027-01-01", due: "2027-01-01", amount: 8.99, recur: { freq: "monthly", interval: 1 } }],
  }, { wealth: { expected: [{ title: "Client invoice", date: "2027-01-03", amount: 1200 }] } });
  const all = calendarItems(st, "2026-12-28", "2027-01-03");
  const kinds = (k) => all.filter((i) => i.kind === k);
  assert.deepEqual(kinds("reservation").map((i) => i.title), ["Tile workshop"]);
  assert.equal(kinds("reservation")[0].estimatedEnd, true, "no end time given: the length is a stated estimate");
  const money = kinds("money");
  assert.ok(money.some((m) => /Rewards card payment due/.test(m.title) && /Minimum/.test(m.sub)), "a card's due date, as a minimum");
  assert.ok(money.some((m) => /Car help: repayment due to you/.test(m.title) && m.date === "2027-01-02"), "a loan you gave: money expected in");
  assert.ok(money.some((m) => /free trial ends/.test(m.title)), "a trial's end");
  assert.ok(money.some((m) => /Client invoice/.test(m.title) && /Expected in/.test(m.sub)), "expected income is labelled as expected");
  const off = calendarItems(st, "2026-12-28", "2027-01-03", { ...st.hq.calendar.show, money: false, reservations: false });
  assert.equal(off.filter((i) => i.kind === "money" || i.kind === "reservation").length, 0);
});

test("calendar display settings are cleaned, and old settings keep working", () => {
  const d = hqOf();
  assert.deepEqual([d.calendar.density, d.calendar.colorBy, d.calendar.allDayMax, d.calendar.scope, d.calendar.shade], ["cozy", "category", 3, "all", true]);
  assert.equal(d.calendar.show.reservations, true);
  assert.equal(d.calendar.show.money, true);
  const x = hqOf({ calendar: { density: "huge", colorBy: "rainbow", allDayMax: 999, scope: "boss", shade: false, view: { desktop: "3day" }, show: { money: false } } });
  assert.deepEqual([x.calendar.density, x.calendar.colorBy, x.calendar.allDayMax, x.calendar.scope, x.calendar.shade], ["cozy", "category", 20, "all", false]);
  assert.equal(x.calendar.view.desktop, "3day");
  assert.equal(x.calendar.show.money, false);
  assert.equal(x.calendar.show.tasks, true, "a source you never touched keeps its default");
});

test("briefings: a trip and money dates appear only when there's something recorded, and expected money says so", async () => {
  const { travelSection, moneyDatesSection, morningBriefing } = await import("../js/hq/briefing.js");
  const hq = hqOf({ wealth: { expected: [{ title: "Client invoice", date: "2027-01-04", amount: 1200 }] } });
  assert.equal(travelSection({ today: "2027-01-01", trips: [], hq }), null, "no trips: no travel section");
  assert.equal(moneyDatesSection({ today: "2027-01-01", hq: hqOf(), bills: [], accounts: [], loans: [] }), null, "nothing money-dated recorded: no section");
  const trips = [{ id: "t1", name: "Lisbon", start: "2027-01-10", end: "2027-01-14", status: "booked" }];
  const reservations = [{ id: "r1", tripId: "t1", type: "lodging", name: "Apartment", status: "confirmed", start: "2027-01-10T16:00", end: "2027-01-14T11:00", cancelBy: "2027-01-05" }, { id: "r2", tripId: "t1", type: "activity", name: "Tour", status: "pending", start: "2027-01-11T10:00" }];
  const t = travelSection({ today: "2027-01-01", trips, reservations, hq });
  assert.equal(t.items[0].text, "Lisbon in 9 days");
  assert.equal(t.items[1].text, "1 of 2 bookings confirmed");
  assert.ok(t.items.some((i) => i.tag === "deadline" && /Free cancellation/.test(i.text)), "a deadline this week");
  const on = travelSection({ today: "2027-01-11", trips, reservations, hq });
  assert.equal(on.title, "On your trip");
  assert.match(on.items[0].text, /^Day 2 of 5/);
  assert.ok(on.items.some((i) => /10 AM Tour/.test(i.text)), "today's booking with its time");
  const m = moneyDatesSection({ today: "2027-01-01", hq, bills: [], accounts: [{ id: "c", name: "Card", type: "credit", dueDay: 3, minPay: 35 }], loans: [] });
  assert.equal(m.status, "ok");
  assert.ok(m.items.some((i) => /Card payment due/.test(i.text) && /minimum/.test(i.text)));
  assert.ok(m.items.some((i) => /Client invoice/.test(i.text) && i.tag === "expected"), "expected income is tagged expected");
  const mb = morningBriefing({ today: "2027-01-11", nowMin: 480, hq, events: [], tasks: [], bills: [], renewals: [], trips, reservations, days: {}, g: {} });
  assert.equal(mb[1].id, "travel", "a trip comes right after the schedule");
});
