// The day ends at 3 AM, not midnight: "today", and Apple Health's
// after-midnight data, both count toward the day you were living.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDayBoundary, resolveDay } from "../js/sources.js";
import { todayKey, setDayStart } from "../js/metrics.js";
import { localNow } from "../server/notify.mjs";
import { mealForTime } from "../js/nutrition.js";

const Z = [0, 0, 0, 0, 0, 0];
const apple = (a) => ({ manual: {}, apple: a });

test("before 3 AM it's still yesterday; at 3 AM the new day starts", () => {
  setDayStart(3);
  assert.equal(todayKey(new Date(2026, 11, 2, 1, 30)), "2026-12-01");
  assert.equal(todayKey(new Date(2026, 11, 2, 2, 59)), "2026-12-01");
  assert.equal(todayKey(new Date(2026, 11, 2, 3, 0)), "2026-12-02");
  setDayStart(0);
  assert.equal(todayKey(new Date(2026, 11, 2, 1, 30)), "2026-12-02");
  setDayStart(3);
});

test("the server agrees, in your time zone — and the clock time stays the clock's", () => {
  const at = Date.parse("2026-12-02T06:30:00Z"); // 1:30 AM in New York
  const l = localNow("America/New_York", at, 3);
  assert.equal(l.key, "2026-12-01");
  assert.equal(l.minutes, 90);
  assert.equal(localNow("America/New_York", Date.parse("2026-12-02T08:05:00Z"), 3).key, "2026-12-02");
});

test("steps and calories from midnight to 3 AM move to the day before", () => {
  const raw = {
    "2026-12-01": apple({ steps: 9000, activeKcal: 500, earlyHours: { steps: [200, 0, 0, 0, 0, 0], activeKcal: Z } }),
    "2026-12-02": apple({ steps: 5550, activeKcal: 300, earlyHours: { steps: [600, 900, 0, 50, 0, 0], activeKcal: [40, 20, 0, 0, 0, 0] } }),
  };
  const r = applyDayBoundary(raw, 3);
  assert.equal(r["2026-12-01"].apple.steps, 9000 - 200 + 1500);
  assert.equal(r["2026-12-01"].apple.activeKcal, 560);
  assert.equal(r["2026-12-02"].apple.steps, 5550 - 1500, "the 3:10 AM steps stay");
  assert.equal(r["2026-11-30"].apple.steps, 200, "Dec 1's own after-midnight steps go to Nov 30");
  const total = (o) => Object.values(o).reduce((s, d) => s + (d.apple.steps || 0), 0);
  assert.equal(total(r), total(raw), "nothing is lost or counted twice");
  assert.equal(resolveDay(r["2026-12-01"], "2026-12-01").steps, 10300);
});

test("whole-day totals (no hourly detail) stay on their date", () => {
  const raw = { "2026-12-02": apple({ steps: 8000, earlyHours: { steps: Z } }), "2026-12-01": apple({ steps: 7000 }) };
  const r = applyDayBoundary(raw, 3);
  assert.equal(r["2026-12-01"].apple.steps, 7000);
  assert.equal(r["2026-12-02"].apple.steps, 8000);
});

test("a workout that starts at 12:40 AM belongs to the day before", () => {
  const w = (start) => ({ type: "Traditional Strength Training", start, durationMin: 60, id: `${start}|x` });
  const raw = {
    "2026-12-01": apple({ workouts: [w("2026-12-01T18:00")] }),
    "2026-12-02": apple({ workouts: [w("2026-12-02T00:40"), w("2026-12-02T17:30")] }),
  };
  const r = applyDayBoundary(raw, 3);
  assert.deepEqual(r["2026-12-01"].apple.workouts.map((x) => x.start), ["2026-12-01T18:00", "2026-12-02T00:40"]);
  assert.deepEqual(r["2026-12-02"].apple.workouts.map((x) => x.start), ["2026-12-02T17:30"]);
});

test("a 1 AM weigh-in only fills a day that had none; the morning weigh-in keeps its day", () => {
  const raw = {
    "2026-12-01": apple({ weight: 170.4, weightReadings: [{ time: "07:05", v: 170.4 }] }),
    "2026-12-02": apple({ weight: 171.6, weightReadings: [{ time: "01:10", v: 171.6 }, { time: "07:00", v: 170.1 }] }),
    "2026-11-29": apple({ weight: 172, weightReadings: [{ time: "00:50", v: 172 }] }),
  };
  const r = applyDayBoundary(raw, 3);
  assert.equal(r["2026-12-01"].apple.weight, 170.4, "Dec 1 keeps its morning weigh-in");
  assert.equal(r["2026-12-02"].apple.weight, 170.1, "Dec 2 keeps its 7 AM weigh-in, not the 1 AM one");
  assert.equal(r["2026-11-28"].apple.weight, 172, "a day with no weigh-in takes the one from just after midnight");
  assert.equal(r["2026-11-29"].apple.weight, undefined, "and it isn't counted twice");
});

test("with the day ending at midnight nothing moves; hand-logged data never moves", () => {
  const raw = { "2026-12-02": { manual: { kcal: 400, lifts: [] }, apple: { steps: 900, earlyHours: { steps: [900, 0, 0, 0, 0, 0] } } } };
  assert.equal(applyDayBoundary(raw, 0), raw);
  const r = applyDayBoundary(raw, 3);
  assert.equal(r["2026-12-02"].manual.kcal, 400);
  assert.equal(r["2026-12-01"].apple.steps, 900);
});

test("food logged after midnight defaults to a snack, not breakfast", () => {
  assert.equal(mealForTime(new Date(2026, 11, 2, 1, 15)), "snacks");
  assert.equal(mealForTime(new Date(2026, 11, 2, 7, 0)), "breakfast");
});

// ── Ash HQ follows the same day ─────────────────────────────────────────────
import { dayKey, dayMinutes, nowKey } from "../js/hq/recur.js";
import { timeTotals, weeklyHours, localKey } from "../js/hq/time.js";
import { ownerDay } from "../server/notify.mjs";

test("Ash HQ's today, journal and meditation dates, and minutes into the day follow your day-start hour", () => {
  setDayStart(3);
  const late = new Date(2026, 11, 2, 1, 30), morning = new Date(2026, 11, 2, 3, 0);
  assert.equal(dayKey(late), "2026-12-01");
  assert.equal(nowKey(late), "2026-12-01", "today's date for a journal entry or a meditation written at 1:30 AM");
  assert.equal(dayKey(morning), "2026-12-02");
  assert.equal(dayKey(late.toISOString()), "2026-12-01", "an ISO stamp works too");
  assert.equal(dayMinutes(late), 1530, "1:30 AM is 25:30 of the day before: its agenda is behind you");
  assert.equal(dayMinutes(morning), 180);
  setDayStart(0);
  assert.equal(dayKey(late), "2026-12-02", "with the day ending at midnight, the calendar date");
  assert.equal(dayMinutes(late), 90);
  setDayStart(3);
});

test("time recorded after midnight counts toward the day you were living; the calendar still shows its real date", () => {
  setDayStart(3);
  const at = (h, m = 0) => new Date(2026, 11, 2, h, m).toISOString(); // Wednesday Dec 2, local time
  const entries = [
    { id: "a", start: new Date(2026, 11, 1, 22, 0).toISOString(), end: new Date(2026, 11, 1, 23, 30).toISOString() },
    { id: "b", start: at(0, 30), end: at(1, 30) }, // a late session: still Tuesday
    { id: "c", start: at(9), end: at(10) }, // Wednesday morning
  ];
  const tue = timeTotals(entries, [], "2026-12-01", "2026-12-01"), wed = timeTotals(entries, [], "2026-12-02", "2026-12-02");
  assert.deepEqual([tue.total, wed.total], [150, 60]);
  assert.equal(localKey(entries[1].start), "2026-12-02", "on the calendar it sits on Wednesday at 12:30 AM");
  const wk = weeklyHours(entries, "2026-12-02", 1, Date.parse(at(12)));
  assert.equal(wk[0].total, 210, "every minute counted once in the week");
});

test("the server's dates: your time zone and day start, not its UTC clock", async () => {
  const meta = { notifySettings: { timeZone: "America/New_York" }, prefs: { dayStart: 3 } };
  const store = { getMeta: async (k) => meta[k] ?? null };
  // 9 PM in New York on Dec 1 is 2 AM UTC on Dec 2
  assert.equal((await ownerDay(store, Date.parse("2026-12-02T02:00:00Z"))).key, "2026-12-01");
  // 1:30 AM in New York on Dec 2 is still Dec 1 with a 3 AM day start
  assert.equal((await ownerDay(store, Date.parse("2026-12-02T06:30:00Z"))).key, "2026-12-01");
  assert.equal((await ownerDay(store, Date.parse("2026-12-02T08:00:00Z"))).key, "2026-12-02", "3 AM: the new day");
  meta.prefs = { dayStart: 0 };
  assert.equal((await ownerDay(store, Date.parse("2026-12-02T06:30:00Z"))).key, "2026-12-02");
  delete meta.notifySettings; meta.prefs = null;
  assert.equal((await ownerDay(store, Date.parse("2026-12-02T06:30:00Z"))).key, "2026-12-01", "no settings yet: New York and 3 AM");
});
