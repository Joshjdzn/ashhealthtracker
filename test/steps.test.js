// Step targets by day: 10K / 12K / 15K or your own, different on training,
// rest and recovery days and on chosen weekdays, with history kept; checkpoints
// scale to the target; walking time at your pace; gentle when behind.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_GOALS, goalStatus, streak } from "../js/metrics.js";
import { stepPlanOf, stepTarget, withTargets, stepsDay, stepsStats, cleanStepPlan, DEFAULT_STEP_CHECKPOINTS, MAX_WALK_MIN_PER_HOUR } from "../js/steps.js";
import { hydrationDay } from "../js/hydration.js";
import { toMin } from "../js/checkpoints.js";
import { RULES } from "../server/notify-rules.mjs";

const plan = { days: { mon: "push", tue: "rest", wed: "pull", thu: "rest", fri: "legs", sat: "cardio", sun: "rest" } };
const MON = "2026-12-21", TUE = "2026-12-22", SUN = "2026-12-27";
const at = toMin;

test("no plan: every day's target is the Steps goal, exactly as before", () => {
  const g = { ...DEFAULT_GOALS };
  assert.equal(stepTarget(g, {}, MON).target, 10000);
  assert.ok(stepPlanOf(g).implicit);
  assert.equal(goalStatus("steps", { key: MON, steps: 10200 }, g), "hit");
  assert.equal(goalStatus("steps", { key: MON, steps: 9000 }, g), "miss");
});

test("checkpoints scale with the target: 15 / 25 / 70 / 85 / 100 %", () => {
  const amounts = (target) => stepsDay({}, { ...DEFAULT_GOALS, steps: target }, MON).points.map((p) => p.amount);
  assert.deepEqual(amounts(10000), [1500, 2500, 7000, 8500, 10000]);
  assert.deepEqual(amounts(12000), [1800, 3000, 8400, 10200, 12000]);
  assert.deepEqual(amounts(15000), [2250, 3750, 10500, 12750, 15000]);
  assert.deepEqual(DEFAULT_STEP_CHECKPOINTS.map((p) => p.at), ["12:00", "14:00", "16:35", "19:00", "22:00"]);
});

test("the day's target: your override, else that weekday, else training/rest, else the base — and history is kept", () => {
  let g = { ...DEFAULT_GOALS, plan };
  g = { ...g, stepPlan: withTargets(g, { base: 12000, training: 15000, rest: 10000, recovery: 7500, days: { sun: 8000 } }, MON) };
  assert.deepEqual(stepTarget(g, {}, MON), { target: 15000, why: "training", type: "training" });
  assert.equal(stepTarget(g, {}, TUE).target, 10000); // planned rest
  assert.equal(stepTarget(g, {}, SUN).target, 8000); // Sunday's own
  assert.equal(stepTarget(g, { dayType: "recovery" }, MON).target, 7500); // marked a recovery day
  assert.equal(stepTarget(g, { dayType: "rest" }, SUN).target, 10000); // your override beats the weekday
  assert.equal(stepTarget(g, { workout: true }, TUE).target, 15000); // trained on a rest day
  // Before the change: the old target (the Steps goal) still applies.
  assert.equal(stepTarget(g, {}, "2026-12-14").target, 10000);
  // A second change later keeps both; one the same day replaces it.
  const g2 = { ...g, stepPlan: withTargets(g, { base: 10000 }, "2026-12-28") };
  assert.equal(g2.stepPlan.history.length, 3);
  assert.equal(stepTarget(g2, {}, MON).target, 15000);
  assert.equal(stepTarget(g2, {}, "2026-12-28").target, 10000);
  assert.equal(withTargets(g2, { base: 11000 }, "2026-12-28").history.length, 3);
  // The daily Steps goal follows it.
  assert.equal(goalStatus("steps", { key: MON, steps: 13000 }, g), "miss");
  assert.equal(goalStatus("steps", { key: TUE, steps: 10500 }, g), "hit");
  // Recovery days drink like rest days.
  assert.equal(hydrationDay({ dayType: "recovery" }, g, MON).target, 2750);
});

test("where you stand, how long a walk to the next checkpoint, and never a long make-up walk", () => {
  const g = { ...DEFAULT_GOALS, steps: 10000 };
  const d = stepsDay({ steps: 5200 }, g, MON, { isToday: true, min: at("15:30") });
  assert.equal(d.upcoming.at, "16:35");
  assert.deepEqual([d.toNext, d.walkMin], [1800, 18]); // 1,800 steps at 100 a minute
  assert.equal(d.status, "on"); // the line says ~5,113 at 3:30
  const behind = stepsDay({ steps: 2000 }, g, MON, { isToday: true, min: at("16:20") });
  assert.equal(behind.status, "behind");
  assert.ok(behind.catchUp.capped);
  assert.ok(behind.catchUp.suggest <= 100 * MAX_WALK_MIN_PER_HOUR); // at most ~20 minutes' walking an hour
  const done = stepsDay({ steps: 10400 }, g, MON, { isToday: true, min: at("18:00") });
  assert.deepEqual([done.status, done.walkMin], ["done", 0]);
});

test("stats and streaks: days without steps left out; today counts once it's met", () => {
  const g = { ...DEFAULT_GOALS, steps: 10000 };
  const days = { "2026-12-14": { steps: 11000 }, "2026-12-15": { steps: 9000 }, "2026-12-17": { steps: 12500 }, "2026-12-18": { steps: 4000 } };
  const s = stepsStats(days, g, "2026-12-14", "2026-12-20", "2026-12-18");
  assert.deepEqual([s.logged, s.met, s.total, Math.round(s.avg)], [3, 2, 32500, 10833]);
  const resolved = Object.fromEntries(Object.entries(days).map(([k, v]) => [k, { ...v, key: k }]));
  assert.deepEqual(streak("steps", resolved, g, "2026-12-18"), { current: 1, best: 1 });
});

test("cleaning the plan", () => {
  const p = cleanStepPlan({ history: [{ from: "2026-12-21", base: "12000", days: { sun: 8000, xyz: 5 } }, { from: "", base: 10000 }, { base: 1 }], checkpoints: [{ at: "19:00", pct: 85 }, { at: "12:00", pct: 15 }, { at: "12:00", pct: 50 }, { at: "9:00", pct: 5 }], pace: 300, reminders: true });
  assert.deepEqual(p.history, [{ from: "", base: 10000 }, { from: "2026-12-21", base: 12000, days: { sun: 8000 } }]);
  assert.deepEqual(p.checkpoints, [{ at: "12:00", pct: 15 }, { at: "19:00", pct: 85 }]);
  assert.deepEqual([p.pace, p.reminders], [100, true]);
  assert.equal(cleanStepPlan({ history: [] }), null);
});

test("step reminders: off unless switched on; a short walk, never a make-up session", () => {
  const rule = RULES.find((r) => r.id === "reminder.steps");
  const run = (g, steps, min) => { const out = []; rule.run({ days: { [MON]: { steps } }, today: MON, min, g }, { emit: (x) => out.push(x), cancel: () => {} }); return out; };
  const g = { ...DEFAULT_GOALS, steps: 10000 };
  assert.equal(run(g, 3000, at("16:40")).length, 0);
  const on = { ...g, stepPlan: { ...stepPlanOf(g), implicit: undefined, reminders: true } };
  const r = run(on, 3000, at("16:40"));
  assert.equal(r.length, 1);
  assert.match(r[0].body, /15-minute walk when it suits — no need to make it all up at once/);
  assert.equal(run(on, 7500, at("16:40")).length, 0);
});
