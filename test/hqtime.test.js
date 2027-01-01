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
  assert.equal(eventColor(st.hq, { category: "Meetings" }), "#8E7CF0", "the Meetings category's own default colour (Sprint 07: each built-in category has one)");
  assert.equal(eventColor(st.hq, { category: "Something new" }), "#72BBFF", "a category that isn't in your list: the default event colour");
});

test("your own timed events can be dragged (a repeating one asks: this one or the series); imported and subscribed ones can't", () => {
  const st = state({ events: [
    ev({ id: "one", start: "2026-12-29", startTime: "10:00", endTime: "11:00" }),
    ev({ id: "rep", start: "2026-12-29", startTime: "12:00", endTime: "13:00", recur: { freq: "daily", interval: 1 } }),
    ev({ id: "imp", start: "2026-12-29", startTime: "14:00", endTime: "15:00", extId: "abc@x", feed: "Work" }),
    ev({ id: "ev_sabc123_x", start: "2026-12-29", startTime: "16:00", endTime: "17:00", extId: "z@x", feed: "Work", sub: "abc123" }),
  ] });
  const items = calendarItems(st, "2026-12-29", "2026-12-29");
  assert.deepEqual(items.filter((i) => i.drag).map((i) => i.id), ["one", "rep"]);
  assert.deepEqual(items.filter((i) => i.readOnly).map((i) => i.id), ["ev_sabc123_x"]);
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
  assert.deepEqual(icsRule("FREQ=DAILY;COUNT=5", "2026-12-30"), { interval: 1, count: 5, freq: "daily" }, "a count is kept (recur.js counts from the first date)");
  assert.equal(icsRule("FREQ=MONTHLY;BYSETPOS=-1;BYDAY=FR", "2026-12-30"), null, "rules beyond what's supported aren't guessed at");
});

test("one occurrence of a repeating event can change on its own; the series skips that date and nothing else", async () => {
  const { detachOccurrence, skipOccurrence, shiftSeries, conflictsOn, eventsBetween } = await import("../js/hq/time.js");
  const series = { id: "ser", title: "Standup", start: "2026-12-28", startTime: "09:00", endTime: "09:15", recur: { freq: "weekdays", days: [1, 2, 3, 4, 5] }, createdAt: "2026-12-01T00:00:00Z" };
  const { series: s2, single } = detachOccurrence(series, "2026-12-30", { startTime: "10:00", endTime: "10:15" });
  assert.deepEqual(s2.recur.skip, ["2026-12-30"]);
  assert.equal(single.id, undefined, "a new record");
  assert.equal(single.recur, undefined);
  assert.equal(single.of, "ser");
  assert.equal(single.startTime, "10:00");
  const days = eventsBetween([s2, { ...single, id: "one" }], "2026-12-28", "2027-01-01");
  assert.deepEqual(days.map((o) => `${o.date} ${o.ev.id}`), ["2026-12-28 ser", "2026-12-29 ser", "2026-12-30 one", "2026-12-31 ser", "2027-01-01 ser"]);
  assert.deepEqual(skipOccurrence(series, "2026-12-29").recur.skip, ["2026-12-29"]);
  const moved = shiftSeries({ ...series, recur: { freq: "weekly", days: [1, 3] } }, 1, "09:30", "09:45");
  assert.deepEqual(moved.recur.days, [2, 4], "weekly days move with the series");
  assert.equal(moved.start, "2026-12-29");
  // overlaps are found among timed events only
  const clash = conflictsOn([series, { id: "b", title: "Call", start: "2026-12-29", startTime: "09:10", endTime: "09:40" }, { id: "c", title: "Trip", start: "2026-12-29", allDay: true }], "2026-12-29");
  assert.equal(clash.length, 1);
  assert.equal(clash[0].minutes, 5);
});

test("the planning assistant keeps scheduled, available, estimated and recorded apart, and only suggests", async () => {
  const { planDay, deadlineRisk, workLifeBalance } = await import("../js/hq/planner.js");
  const hqTime = { workDays: [1, 2, 3, 4, 5], workStart: "09:00", workEnd: "17:00", blocks: [{ days: [2], start: "09:00", end: "11:00", label: "Deep work", kind: "focus" }] };
  const day = "2026-12-29"; // a Tuesday
  const events = [
    { id: "a", title: "Standup", start: day, startTime: "09:30", endTime: "10:00" },
    { id: "b", title: "Client", start: day, startTime: "10:00", endTime: "11:00" },
    { id: "c", title: "Review", start: day, startTime: "10:30", endTime: "11:30" },
  ];
  const tasks = [
    { id: "t1", title: "Write brief", status: "open", due: day, estimateMin: 90, priority: "high" },
    { id: "t2", title: "Email A", status: "open", due: day, estimateMin: 10 },
    { id: "t3", title: "Email B", status: "open", due: day, estimateMin: 10 },
    { id: "t4", title: "Email C", status: "open", due: day, estimateMin: 15 },
    { id: "t5", title: "Call bank", status: "open", due: day },
    { id: "t6", title: "Idea", status: "open", due: day, type: "idea", estimateMin: 500 },
  ];
  const p = planDay({ events, tasks, hqTime, day, today: day, nowMin: null });
  assert.equal(p.scheduled, 150, "scheduled sums event time in work hours (30 + 60 + 60: overlap counted per event)");
  assert.equal(p.available, 30 + 330, "9:00–9:30 and 11:30–17:00 are open");
  assert.equal(p.estimated, 125, "ideas never count");
  assert.equal(p.unestimated, 1);
  assert.equal(p.recorded, 0);
  assert.ok(p.notes.some((n) => n.kind === "conflict" && /Client.*Review/.test(n.text)));
  assert.ok(p.notes.some((n) => n.kind === "buffer"), "back-to-back with no break");
  assert.ok(p.notes.some((n) => n.kind === "block" && /Deep work/.test(n.text)), "a focus block with a meeting in it");
  assert.ok(p.notes.some((n) => n.kind === "batch"));
  assert.ok(p.notes.every((n) => n.basis), "every observation says what it's based on");
  assert.equal(p.fits[0].task.id, "t1", "highest priority first");
  assert.equal(p.fits[0].s, 690, "placed in the first window long enough (11:30)");
  // a day off: nothing planned against it
  const off = planDay({ events, tasks, hqTime, day, today: day, plans: { [day]: { off: "holiday" } } });
  assert.equal(off.workday, false);
  assert.equal(off.available, 0);
  // risk: 9 hours of estimates due tomorrow with a full day of meetings
  const risk = deadlineRisk({ events: [{ id: "m", title: "Offsite", start: "2026-12-30", startTime: "09:00", endTime: "17:00" }], tasks: [{ id: "x", title: "Big report", status: "open", due: "2026-12-30", estimateMin: 600 }], hqTime, today: day, nowMin: 16 * 60 });
  assert.equal(risk.length, 1);
  assert.equal(risk[0].free, 60, "only the hour left today is open");
  assert.equal(workLifeBalance({ entries: [], categories: [], today: day }), null, "not enough recorded: nothing said");
});

test("weeklyHours: a week with nothing recorded is missing, not zero", async () => {
  const { weeklyHours } = await import("../js/hq/time.js");
  const at = (d, h) => new Date(`${d}T${String(h).padStart(2, "0")}:00:00`).toISOString();
  const e = (id, d, h1, h2, extra = {}) => ({ id, start: at(d, h1), end: at(d, h2), ...extra });
  const entries = [
    e("a", "2026-12-28", 9, 12, { focus: true }), // this week (Mon 28th)
    e("b", "2026-12-29", 9, 10),
    e("c", "2026-12-14", 9, 11),                    // two weeks back
    e("brk", "2026-12-14", 12, 13, { isBreak: true }),
    e("old", "2026-12-07", 9, 10, { archived: true }),
  ];
  const w = weeklyHours(entries, "2026-12-29", 4, Date.parse("2026-12-29T18:00:00"));
  assert.deepEqual(w.map((x) => x.a), ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
  assert.equal(w[0].total, null, "only an archived entry: nothing recorded");
  assert.equal(w[1].total, 120, "breaks are left out");
  assert.equal(w[2].total, null);
  assert.equal(w[2].focus, null);
  assert.equal(w[3].total, 240);
  assert.equal(w[3].focus, 180);
  assert.equal(w[3].partial, true);
  assert.equal(w[1].partial, false);
});
