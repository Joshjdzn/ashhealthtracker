// Ash HQ → Goals: habits that respect rest, goals measured from existing data, revisions that keep history.
import { test } from "node:test";
import assert from "node:assert/strict";
import { habitMet, habitScheduled, habitStatus, linkedValue, goalProgress, timeElapsed, quietGoals } from "../js/hq/goals.js";
import { R } from "../js/hq/registry.js";
import "../js/hq/goalsview.js";

const today = "2026-12-29"; // a Tuesday
const src = (extra = {}) => ({ days: {}, library: {}, ...extra });

test("a habit isn't asked for before it started, or on days it doesn't ask for", () => {
  const h = { freq: "weekdays", days: ["1", "3", "5"], start: "2026-12-01" };
  assert.equal(habitScheduled(h, "2026-11-30"), false, "before the start");
  assert.equal(habitScheduled(h, "2026-12-28"), true, "a Monday");
  assert.equal(habitScheduled(h, today), false, "a Tuesday isn't asked for");
});

test("missing data is unknown, not a miss; amounts must reach the target", () => {
  assert.equal(habitMet({ kind: "check", log: {} }, today, src()), null);
  assert.equal(habitMet({ kind: "check", log: { [today]: 1 } }, today, src()), true);
  assert.equal(habitMet({ kind: "duration", target: 20, link: "reading" }, today, src({ readingMinutes: () => 15 })), false);
  assert.equal(habitMet({ kind: "duration", target: 20, link: "reading" }, today, src({ readingMinutes: () => null })), null);
});

test("linked habits read other departments: meditation minutes, a journal entry, workouts", () => {
  const lib = { mindfuls: [{ date: today, minutes: 6 }, { date: today, minutes: 5 }], journals: [{ date: today }, { date: "2026-12-28", draft: true }] };
  assert.equal(linkedValue("meditation", today, src({ library: lib })), 11);
  assert.equal(linkedValue("journal", today, src({ library: lib })), 1);
  assert.equal(linkedValue("journal", "2026-12-28", src({ library: lib })), null, "a draft isn't an entry");
  assert.equal(linkedValue("workout", today, src({ days: { [today]: { workouts: [{}] } } })), 1);
  assert.equal(linkedValue("workout", today, src()), null, "no day logged: unknown");
});

test("optional and paused habits report what happened but get no rate", () => {
  const log = {}; for (let i = 1; i <= 10; i++) log[`2026-12-${String(i + 10).padStart(2, "0")}`] = 1;
  const base = { kind: "check", freq: "daily", start: "2026-11-01", log };
  assert.ok(habitStatus(base, today, src()).rate > 0);
  assert.equal(habitStatus({ ...base, optional: true }, today, src()).rate, null);
  assert.equal(habitStatus({ ...base, paused: true }, today, src()).rate, null);
});

test("a times-a-week habit is judged on whole weeks, not each day", () => {
  const log = { "2026-12-21": 1, "2026-12-23": 1, "2026-12-25": 1, "2026-12-14": 1 };
  const s = habitStatus({ kind: "check", freq: "perWeek", times: 3, start: "2026-11-01", log }, today, src());
  assert.equal(s.weekTarget, 3);
  assert.equal(s.due, 4);
  assert.equal(s.met, 1, "only the week with three");
});

test("goal progress: milestones, numbers you log, and linked numbers with the target they follow", () => {
  assert.deepEqual(goalProgress({ measure: "milestones", milestones: [{ done: true }, { done: false, title: "b" }] }, {}).frac, 0.5);
  const num = goalProgress({ measure: "number", startValue: 10, targetValue: 20, log: [{ date: "2026-12-01", value: 15 }] }, {});
  assert.equal(num.frac, 0.5);
  const down = goalProgress({ measure: "linked", link: "weight", startValue: 185, targetValue: 165 }, { linked: () => 175 });
  assert.equal(down.frac, 0.5, "a goal to go down works the same way");
  const sav = goalProgress({ measure: "linked", link: "savings" }, { linked: () => 15000, linkedTarget: () => 30000 });
  assert.equal(sav.frac, 0.5, "a savings link follows the savings goal's own target");
  assert.equal(goalProgress({ measure: "linked", link: "weight", targetValue: 165 }, { linked: () => null }).frac, null, "no data: no progress claimed");
});

test("time elapsed is context; quiet goals are ones untouched for three weeks", () => {
  assert.equal(timeElapsed({ start: "2026-12-01", target: "2026-12-31" }, "2026-12-16"), 0.5);
  assert.equal(timeElapsed({ start: "2026-12-01" }, today), null);
  assert.deepEqual(quietGoals([{ id: 1, status: "active", updatedAt: "2026-11-01T00:00:00Z" }, { id: 2, status: "active", updatedAt: "2026-12-20T00:00:00Z" }], today).map((g) => g.id), [1]);
});

test("changing a goal's target is recorded as a revision; nothing else is rewritten", () => {
  const prev = { title: "Weight", targetValue: 165, target: "2027-08-01", measure: "linked", status: "active", unit: "lb", revisions: [] };
  const next = R.hooks.goal({ ...prev, targetValue: 160, target: "2027-09-01" }, prev);
  assert.equal(next.revisions.length, 2);
  assert.match(next.revisions[0].note, /165 to 160 lb/);
  assert.match(next.revisions[1].note, /2027-08-01 to 2027-09-01/);
  assert.equal(R.hooks.goal({ ...prev, title: "Renamed" }, prev).revisions.length, 0, "a new title isn't a revision");
  assert.equal(R.hooks.goal(prev, null), prev, "a new goal has no history yet");
});
