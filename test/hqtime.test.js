// Ash HQ → Time: records, recurrence, tasks, the time log, leverage, the calendar and .ics import.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanRecord, cleanHQ, DEFAULT_HQ } from "../js/hq/records.js";
import { occurrences, nextAfter, routineState } from "../js/hq/recur.js";
import { eventsBetween, eventsOn, taskBuckets, completeTask, timeTotals, entryMinutes, leverageMath, leverageTotals, freeWindows, blocksOn, plannedMinutes } from "../js/hq/time.js";
import { calendarItems, lanes, eventColor } from "../js/hq/calitems.js";
import { parseICS, icsTime, icsRule } from "../js/hq/ics.js";

const iso = (k, hhmm) => new Date(`${k}T${hhmm}:00`).toISOString();
const ev = (o) => cleanRecord("event", { title: "E", status: "confirmed", ...o });
const task = (o) => cleanRecord("task", { title: "T", status: "open", type: "task", ...o });
const state = (lib, hq = {}) => ({ library: lib, hq: cleanHQ(hq) });

/* ── records ─────────────────────────────────────────────────────────────── */

test("an event needs a date; a task needs a title; unknown fields are dropped", () => {
  assert.equal(cleanRecord("event", { title: "No date" }), null);
  assert.equal(cleanRecord("task", { notes: "no title" }), null);
  const t = cleanRecord("task", { title: "Ok", sneaky: "<script>", priority: "nonsense" });
  assert.equal(t.title, "Ok");
  assert.equal(t.sneaky, undefined);
  assert.equal(t.priority, "none");
  assert.match(t.id, /^ta_/);
});

test("HQ settings: bad time blocks and categories are dropped, the rest fall back to defaults", () => {
  const hq = cleanHQ({ time: { blocks: [{ start: "10:00", end: "09:00", label: "Backwards" }, { start: "08:00", end: "09:00", days: [1, 9], label: "Ok" }], categories: [{ name: "No id" }] } });
  assert.equal(hq.time.blocks.length, 1);
  assert.deepEqual(hq.time.blocks[0].days, [1]);
  assert.deepEqual(hq.time.categories, DEFAULT_HQ.time.categories);
});

/* ── recurrence ──────────────────────────────────────────────────────────── */

test("weekly on chosen days, with an end date and skipped dates", () => {
  const rule = { freq: "weekly", interval: 1, days: [1, 3], until: "2026-12-23", skip: ["2026-12-09"] };
  assert.deepEqual(occurrences(rule, "2026-12-07", "2026-12-01", "2026-12-31"), ["2026-12-07", "2026-12-14", "2026-12-16", "2026-12-21", "2026-12-23"]);
  assert.equal(nextAfter(rule, "2026-12-07", "2026-12-23"), null, "nothing after the end date");
});

test("a home task that isn't due yet, or is paused, is never overdue", () => {
  const today = "2026-12-29";
  const notYet = routineState({ recur: { freq: "weekly", interval: 1, days: [4] }, start: "2026-12-31", done: [] }, today);
  assert.notEqual(notYet.state, "overdue");
  const paused = routineState({ recur: { freq: "daily", interval: 1 }, start: "2026-11-01", done: [], paused: true }, today);
  assert.equal(paused.state, "paused");
});

/* ── events ──────────────────────────────────────────────────────────────── */

test("events: repeats expand, multi-day events show on every day, cancelled ones don't show", () => {
  const events = [
    ev({ id: "standup", start: "2026-12-28", startTime: "09:30", endTime: "09:45", recur: { freq: "weekdays", days: [1, 2, 3, 4, 5] } }),
    ev({ id: "offsite", start: "2026-12-30", end: "2026-12-31", allDay: true }),
    ev({ id: "gone", start: "2026-12-29", startTime: "12:00", endTime: "13:00", status: "cancelled" }),
  ];
  const week = eventsBetween(events, "2026-12-28", "2027-01-03");
  assert.equal(week.filter((o) => o.ev.id === "standup").length, 5);
  assert.equal(week.some((o) => o.ev.id === "gone"), false);
  assert.equal(eventsOn(events, "2026-12-31").some((o) => o.ev.id === "offsite"), true, "second day of a two-day event");
  const s = week.find((o) => o.ev.id === "standup");
  assert.equal(s.start, 570);
  assert.equal(s.finish, 585);
});

test("an event with no end time is given an hour, never zero length", () => {
  const [o] = eventsBetween([ev({ start: "2026-12-29", startTime: "15:00" })], "2026-12-29", "2026-12-29");
  assert.equal(o.finish - o.start, 60);
});

test("planned minutes and open windows come from timed events only", () => {
  const events = [ev({ start: "2026-12-29", startTime: "10:00", endTime: "11:30", category: "Meetings" }), ev({ start: "2026-12-29", allDay: true, title: "Holiday-ish" })];
  assert.deepEqual(plannedMinutes(events, "2026-12-29"), { total: 90, byCat: { Meetings: 90 } });
  assert.deepEqual(freeWindows(events, "2026-12-29", "09:00", "12:00", 30), [{ s: 540, f: 600 }, { s: 690, f: 720 }]);
});

test("a day marked as travel or holiday sets the time-block template aside", () => {
  const hqTime = cleanHQ({ time: { blocks: [{ days: [2], start: "09:00", end: "11:00", label: "Focus", kind: "focus" }] } }).time;
  assert.equal(blocksOn(hqTime, "2026-12-29", null).length, 1);
  assert.equal(blocksOn(hqTime, "2026-12-29", { off: "travel" }).length, 0);
});

/* ── tasks ───────────────────────────────────────────────────────────────── */

test("task lists: ideas never go overdue, undated tasks wait in the inbox, done ones leave the open lists", () => {
  const today = "2026-12-29";
  const b = taskBuckets([
    task({ id: "a", due: "2026-12-20" }),
    task({ id: "b", due: today }),
    task({ id: "c", due: "2027-01-02" }),
    task({ id: "d" }),
    task({ id: "e", type: "idea", due: "2026-01-01" }),
    task({ id: "f", due: "2026-12-01", status: "done", completedAt: iso("2026-12-01", "10:00") }),
    task({ id: "g", due: "2026-12-01", status: "cancelled" }),
  ], today);
  assert.deepEqual(b.overdue.map((t) => t.id), ["a"]);
  assert.deepEqual(b.today.map((t) => t.id), ["b"]);
  assert.deepEqual(b.upcoming.map((t) => t.id), ["c"]);
  assert.deepEqual(b.inbox.map((t) => t.id), ["d"]);
  assert.deepEqual(b.ideas.map((t) => t.id), ["e"]);
  assert.deepEqual(b.done.map((t) => t.id), ["f"]);
});

test("completing a repeating task makes the next one; history keeps the completed one", () => {
  const t = task({ id: "w", due: "2026-12-25", recur: { freq: "weekly", interval: 1, days: [5] }, subtasks: [{ title: "x", done: true }] });
  const { done, next } = completeTask(t, "2026-12-29", "2026-12-29T10:00:00.000Z");
  assert.equal(done.status, "done");
  assert.equal(done.recur, undefined, "the completed copy no longer repeats");
  assert.equal(next.due, "2027-01-01", "next Friday after today, not the missed one");
  assert.equal(next.status, "open");
  assert.equal(next.id, undefined, "the next one is a new record");
  assert.equal(next.subtasks[0].done, false);
  const after = completeTask(task({ due: "2026-12-20", recur: { freq: "every", interval: 10, after: true } }), "2026-12-29").next;
  assert.equal(after.due, "2027-01-08", "N days after it's done counts from today");
});

/* ── the time log ────────────────────────────────────────────────────────── */

test("recorded time: breaks are counted apart, unclassified is shown, a running timer counts up to now", () => {
  const cats = DEFAULT_HQ.time.categories;
  const k = "2026-12-29";
  const entries = [
    { start: iso(k, "09:00"), end: iso(k, "10:30"), category: "strategic", focus: true },
    { start: iso(k, "10:30"), end: iso(k, "10:45"), isBreak: true },
    { start: iso(k, "11:00"), end: iso(k, "11:30") },
    { start: iso(k, "13:00"), category: "meetings" },
  ];
  const t = timeTotals(entries, cats, k, k, Date.parse(iso(k, "14:00")));
  assert.equal(t.total, 90 + 30 + 60);
  assert.equal(t.breaks, 15);
  assert.equal(t.focus, 90);
  assert.equal(t.unclassified, 30);
  assert.equal(t.byGroup.work, 150);
  assert.equal(entryMinutes({ start: iso(k, "13:00") }, Date.parse(iso(k, "13:20"))), 20);
});

test("a day with nothing recorded is zero recorded time, not a missing day turned into a number elsewhere", () => {
  const t = timeTotals([], DEFAULT_HQ.time.categories, "2026-12-29", "2026-12-29");
  assert.equal(t.total, 0);
  assert.deepEqual(t.byDay, {}, "no day appears that wasn't logged");
});

/* ── leverage ────────────────────────────────────────────────────────────── */

test("leverage estimates follow your numbers: times a week × minutes, 52 weeks a year", () => {
  const m = leverageMath({ perWeek: 2, minutes: 30, costMonthly: 100 });
  assert.equal(m.weekly, 60);
  assert.equal(m.yearly, 3120);
  assert.ok(Math.abs(m.monthly - 260) < 0.01);
  assert.ok(Math.abs(m.perHour - 100 / (260 / 60)) < 0.01);
  assert.equal(leverageMath({ oneTime: true, minutes: 120 }).weekly, 0, "a one-time job saves nothing weekly");
  const t = leverageTotals([{ status: "done", perWeek: 1, minutes: 60 }, { status: "idea", perWeek: 1, minutes: 30 }, { status: "kept", perWeek: 1, minutes: 99 }, { status: "in-progress", perWeek: 1, minutes: 10 }]);
  assert.deepEqual(t, { reclaimed: 60, potential: 30, inProgress: 10, n: 4 });
});

/* ── the calendar ────────────────────────────────────────────────────────── */

test("the calendar gathers events, tasks, trips and template blocks, and each source can be switched off", () => {
  const st = state({
    events: [ev({ id: "e1", start: "2026-12-29", startTime: "10:00", endTime: "11:00", category: "Meetings" })],
    tasks: [task({ id: "t1", due: "2026-12-30" }), task({ id: "t2", due: "2026-12-30", type: "idea" })],
    trips: [{ id: "tr", name: "Lisbon", start: "2026-12-31", end: "2027-01-02", status: "booked" }],
    plans: [{ id: "d-2026-12-29", date: "2026-12-29", off: "holiday" }],
  }, { time: { blocks: [{ days: [1, 2, 3, 4, 5], start: "08:00", end: "09:00", label: "Focus", kind: "focus" }] } });
  const all = calendarItems(st, "2026-12-28", "2027-01-03");
  assert.ok(all.some((i) => i.kind === "event" && i.s === 600));
  assert.equal(all.filter((i) => i.kind === "task").length, 1, "ideas aren't due, so they're not on the calendar");
  assert.equal(all.find((i) => i.kind === "trip").end, "2027-01-02");
  const blocks = all.filter((i) => i.kind === "block").map((i) => i.date);
  assert.ok(blocks.includes("2026-12-28") && !blocks.includes("2026-12-29"), "no template block on the holiday");
  const off = calendarItems(st, "2026-12-28", "2027-01-03", { ...st.hq.calendar.show, tasks: false, trips: false, blocks: false });
  assert.deepEqual([...new Set(off.map((i) => i.kind))], ["event"]);
  assert.equal(eventColor(st.hq, { category: "Meetings" }), "#72BBFF", "a work category's colour");
});

test("only one-off timed events can be dragged; repeating and imported ones open their form", () => {
  const st = state({ events: [
    ev({ id: "one", start: "2026-12-29", startTime: "10:00", endTime: "11:00" }),
    ev({ id: "rep", start: "2026-12-29", startTime: "12:00", endTime: "13:00", recur: { freq: "daily", interval: 1 } }),
    ev({ id: "imp", start: "2026-12-29", startTime: "14:00", endTime: "15:00", extId: "abc@x", feed: "Work" }),
  ] });
  const items = calendarItems(st, "2026-12-29", "2026-12-29");
  assert.deepEqual(items.filter((i) => i.drag).map((i) => i.id), ["one"]);
});

test("overlapping events share the width; separate ones get it all", () => {
  const out = lanes([{ s: 600, f: 660, k: "a" }, { s: 630, f: 700, k: "b" }, { s: 800, f: 830, k: "c" }]);
  const by = Object.fromEntries(out.map((x) => [x.k, x]));
  assert.equal(by.a.lanes, 2);
  assert.notEqual(by.a.lane, by.b.lane);
  assert.equal(by.c.lanes, 1);
});

/* ── .ics import ─────────────────────────────────────────────────────────── */

const ICS = [
  "BEGIN:VCALENDAR", "VERSION:2.0",
  "BEGIN:VEVENT", "UID:a@example", "SUMMARY:Design review\\, round 2", "DTSTART;TZID=Europe/Paris:20261230T090000", "DTEND;TZID=Europe/Paris:20261230T100000",
  "LOCATION:Room 4", "DESCRIPTION:Bring the\\nprototype", "BEGIN:VALARM", "TRIGGER:-PT15M", "SUMMARY:Alarm text", "END:VALARM", "END:VEVENT",
  "BEGIN:VEVENT", "UID:b@example", "SUMMARY:Team offsite", "DTSTART;VALUE=DATE:20270104", "DTEND;VALUE=DATE:20270106", "END:VEVENT",
  "BEGIN:VEVENT", "UID:c@example", "SUMMARY:Weekly sync with a very long", " folded title", "DTSTART:20261228T150000", "DTEND:20261228T153000", "RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270331", "END:VEVENT",
  "BEGIN:VEVENT", "UID:d@example", "SUMMARY:Odd pattern", "DTSTART:20261228T080000", "RRULE:FREQ=MONTHLY;BYDAY=2TU", "END:VEVENT",
  "BEGIN:VEVENT", "UID:e@example", "SUMMARY:Called off", "DTSTART:20261231T120000", "STATUS:CANCELLED", "END:VEVENT",
  "BEGIN:VEVENT", "SUMMARY:No start", "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

test(".ics import reads times, zones, all-day spans, folded lines and simple repeats; skips what it can't read", () => {
  const { events, skipped } = parseICS(ICS, "Work");
  assert.equal(skipped, 1, "the event with no start");
  const by = Object.fromEntries(events.map((e) => [e.extId, e]));
  assert.equal(by["a@example"].title, "Design review, round 2");
  assert.equal(by["a@example"].tz, "Europe/Paris");
  assert.equal(by["a@example"].startTime, "09:00");
  assert.equal(by["a@example"].notes, "Bring the\nprototype");
  assert.equal(by["b@example"].allDay, true);
  assert.equal(by["b@example"].end, "2027-01-05", "an all-day DTEND is the day after");
  assert.equal(by["c@example"].title, "Weekly sync with a very longfolded title");
  assert.deepEqual(by["c@example"].recur, { interval: 1, until: "2027-03-31", freq: "weekly", days: [1, 3] });
  assert.equal(by["d@example"].recur, undefined);
  assert.match(by["d@example"].notes, /only the first date/);
  assert.equal(by["e@example"].status, "cancelled");
  assert.ok(events.every((e) => e.feed === "Work"));
  // every imported event survives the record check
  for (const e of events) assert.ok(cleanRecord("event", e), e.title);
});

test(".ics times: UTC shows at local time, floating stays as written, dates are all-day", () => {
  assert.deepEqual(icsTime("20261230", { VALUE: "DATE" }), { date: "2026-12-30", time: null, tz: null });
  assert.deepEqual(icsTime("20261230T090000", {}), { date: "2026-12-30", time: "09:00", tz: null });
  const utc = icsTime("20261230T120000Z", {});
  const local = new Date(Date.UTC(2026, 11, 30, 12, 0));
  assert.equal(utc.time, `${String(local.getHours()).padStart(2, "0")}:${String(local.getMinutes()).padStart(2, "0")}`);
  assert.equal(icsRule("FREQ=DAILY;COUNT=5", "2026-12-30"), null, "a count isn't guessed at");
});
