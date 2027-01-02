// Weekly goals: a total, an average or the week's weight change, each with a
// margin. Inside the margin the week still counts; missing days are never zero.
import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_GOALS, addDays } from "../js/metrics.js";
import { setWeekStart } from "../js/week.js";
import { weeklyGoalsOf, cleanWeeklyGoals, weekGoal, weeklyGoals, weeklyGoalHistory, WEEKLY_IDS } from "../js/weekgoals.js";
import { RULES } from "../server/notify-rules.mjs";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";

afterEach(() => setWeekStart(1));

const g = { ...DEFAULT_GOALS };
const goal = (id, over = {}) => ({ ...weeklyGoalsOf(g).find((x) => x.id === id), ...over });
// Mon 12/14/2026 → Sun 12/20 is a finished week; Mon 12/21 → Sun 12/27 is this week.
const LAST = "2026-12-14", THIS = "2026-12-21";
const fill = (start, values, make) => Object.fromEntries(values.map((v, i) => [addDays(start, i), v]).filter(([, v]) => v != null).map(([k, v]) => [k, make(v)]));
const food = (kcal, protein = 150) => ({ kcal, protein, carbs: 200, fat: 60, foodDone: true });

test("defaults follow your daily targets; four goals start on", () => {
  const list = weeklyGoalsOf(g);
  assert.deepEqual(list.map((x) => x.id), WEEKLY_IDS);
  assert.deepEqual(list.filter((x) => x.on).map((x) => x.id), ["steps", "weight", "calories", "protein"]);
  const by = Object.fromEntries(list.map((x) => [x.id, [x.target, x.margin]]));
  assert.deepEqual(by.steps, [70000, 3500]);
  assert.deepEqual(by.weight, [1, 0.25]);
  assert.deepEqual(by.calories, [2000, 100]);
  assert.deepEqual(by.protein, [150, 5]);
  assert.deepEqual(by.sleep, [7, 0.25]);
  assert.deepEqual(by.workouts, [4, 0]);

  // A weekly calorie target, a plan and a goal weight above the start all show through.
  const plan = { days: { mon: "push", tue: "pull", wed: "rest", thu: "legs", fri: "cardio", sat: "any", sun: "rest" } };
  const other = weeklyGoalsOf({ ...g, weeklyTarget: 14700, plan, startWeight: 140, goalWeight: 155 });
  const of = (id) => other.find((x) => x.id === id);
  assert.equal(of("calories").target, 2100);
  assert.equal(of("workouts").target, 5);
  assert.equal(of("weight").per, "lb gained a week");
  assert.equal(of("weight").custom, false);
});

test("saved weekly goals win, and are checked on the way in", () => {
  const weekly = cleanWeeklyGoals({
    steps: { on: true, target: 72000, margin: 2000 },
    protein: { on: true, target: 145.4, margin: 999 }, // margin can't exceed the target; whole grams
    sleep: { on: "yes", target: 7.5, margin: -1 }, // only `true` switches on; a negative margin is none
    calories: { on: true, target: 0 }, // unusable: falls back to the default
    weight: { on: true, target: 9 }, // over the max
    evil: { on: true, target: 1 },
  });
  assert.deepEqual(weekly, {
    steps: { on: true, target: 72000, margin: 2000 },
    protein: { on: true, target: 145, margin: 145 },
    sleep: { on: false, target: 7.5, margin: 0 },
  });
  const list = weeklyGoalsOf({ ...g, weekly });
  const of = (id) => list.find((x) => x.id === id);
  assert.deepEqual([of("steps").target, of("steps").margin, of("steps").custom], [72000, 2000, true]);
  assert.equal(of("sleep").on, false);
  assert.deepEqual([of("calories").target, of("calories").on, of("calories").custom], [2000, true, false]);
  assert.deepEqual(cleanWeeklyGoals("nope"), {});
  assert.deepEqual(cleanWeeklyGoals([1, 2]), {});
});

test("weekly goals keep following your daily targets until you give one a number of your own", async () => {
  const { weeklyFromForm } = await import("../js/weekgoals.js");
  const shown = Object.fromEntries(weeklyGoalsOf(g).map((x) => [x.id, { on: x.on, target: x.target, margin: x.margin }]));
  // saving the goals form without touching weekly steps: it's stored as "on", not as 70,000
  const saved = cleanWeeklyGoals(weeklyFromForm({ ...shown, steps: { ...shown.steps, on: false }, protein: { on: true, target: 145, margin: 5 } }, g));
  assert.deepEqual(saved.steps, { on: false });
  assert.deepEqual(saved.protein, { on: true, target: 145, margin: 5 }); // changed: yours
  // lower the daily steps target: weekly steps follow, your protein number stays
  const after = weeklyGoalsOf({ ...g, steps: 8000, protein: 160, weekly: saved });
  const of = (id) => after.find((x) => x.id === id);
  assert.deepEqual([of("steps").target, of("steps").margin, of("steps").on, of("steps").custom], [56000, 3000, false, false]);
  assert.deepEqual([of("protein").target, of("protein").custom], [145, true]);
  // weekly numbers saved before rows could follow, still equal to what the daily targets give, follow again
  const old = cleanWeeklyGoals({ steps: { on: true, target: 70000, margin: 3500 } });
  const resaved = cleanWeeklyGoals(weeklyFromForm({ steps: { on: true, target: 70000, margin: 3500 } }, { ...g, weekly: old }));
  assert.deepEqual(resaved.steps, { on: true });
});

test("a finished week's steps: hit, near (inside the margin), miss, or not enough data", () => {
  const steps = goal("steps");
  const judge = (vals) => weekGoal(fill(LAST, vals, (s) => ({ steps: s })), steps, g, LAST, THIS);
  assert.equal(judge([10000, 10000, 10000, 10000, 10000, 10000, 10000]).status, "hit");
  const near = judge([11200, 11200, 11200, 11200, 11200, 11200, null]);
  assert.deepEqual([near.status, near.value, near.n], ["near", 67200, 6]);
  assert.equal(judge([11000, 11000, 11000, 11000, 11000, 11000, null]).status, "miss"); // 66,000 < 66,500
  // Four days synced: falling short isn't a miss, it's not enough to say.
  const thin = judge([9000, 9000, 9000, 9000, null, null, null]);
  assert.deepEqual([thin.status, thin.value, thin.n], ["none", 36000, 4]);
  // …but reaching it on fewer days still counts.
  assert.equal(judge([20000, 20000, 20000, 11000, null, null, null]).status, "hit");
});

test("averages: complete food days only, calories within the margin either side", () => {
  const cal = goal("calories"), pro = goal("protein");
  const days = { ...fill(LAST, [1900, 2150, 2050, 1980], (k) => food(k)), [addDays(LAST, 5)]: { kcal: 900, protein: 40 } }; // a half-logged day
  const r = weekGoal(days, cal, g, LAST, THIS);
  assert.deepEqual([r.status, r.value, r.n], ["hit", 2020, 4]);
  const high = weekGoal(fill(LAST, [2200, 2150, 2100], (k) => food(k)), cal, g, LAST, THIS);
  assert.deepEqual([high.status, high.over], ["miss", true]);
  const low = weekGoal(fill(LAST, [1800, 1850, 1900], (k) => food(k)), cal, g, LAST, THIS);
  assert.deepEqual([low.status, low.over], ["miss", false]); // under the band isn't better
  // Protein: 146 average is inside 150 ± 5; 140 isn't; two days aren't enough.
  assert.equal(weekGoal(fill(LAST, [150, 142, 146], (p) => food(2000, p)), pro, g, LAST, THIS).status, "near");
  assert.equal(weekGoal(fill(LAST, [150, 150, 155], (p) => food(2000, p)), pro, g, LAST, THIS).status, "hit");
  assert.equal(weekGoal(fill(LAST, [140, 140, 140], (p) => food(2000, p)), pro, g, LAST, THIS).status, "miss");
  assert.equal(weekGoal(fill(LAST, [160, 160], (p) => food(2000, p)), pro, g, LAST, THIS).status, "none");
});

test("weight: this week's average weigh-in against last week's", () => {
  const w = goal("weight");
  const PREV = addDays(LAST, -7);
  const with_ = (thisWeek) => ({ ...fill(PREV, [180.4, 180, 179.6], (x) => ({ weight: x })), ...fill(LAST, thisWeek, (x) => ({ weight: x })) });
  const near = weekGoal(with_([179.3, 179.1, 178.9]), w, g, LAST, THIS);
  assert.equal(near.status, "near");
  assert.ok(Math.abs(near.value - 0.9) < 1e-9);
  assert.equal(weekGoal(with_([179.1, 178.9, 178.7]), w, g, LAST, THIS).status, "hit");
  assert.equal(weekGoal(with_([179.8, 179.5, 179.2]), w, g, LAST, THIS).status, "miss");
  assert.equal(weekGoal(with_([179, 178.5]), w, g, LAST, THIS).status, "none"); // two weigh-ins
  // Gaining: the same numbers read the other way.
  const up = weeklyGoalsOf({ ...g, startWeight: 140, goalWeight: 155 }).find((x) => x.id === "weight");
  assert.equal(weekGoal(with_([181.2, 181, 180.8]), up, { ...g, startWeight: 140, goalWeight: 155 }, LAST, THIS).status, "hit");
});

test("this week: pace for totals, what each remaining day needs for averages", () => {
  const today = addDays(THIS, 2); // Wednesday: two days done, five left including today
  const days = {
    ...fill(THIS, [12000, 9000, 3000], (s) => ({ steps: s })),
  };
  days[THIS] = { ...days[THIS], ...food(2000, 160) };
  days[addDays(THIS, 1)] = { ...days[addDays(THIS, 1)], ...food(2100, 130) };
  days[today] = { ...days[today], kcal: 600, protein: 40 }; // today, still being logged
  const s = weekGoal(days, goal("steps"), g, THIS, today);
  assert.deepEqual([s.status, s.value, s.daysLeft, s.onTrack], ["pending", 24000, 5, true]);
  assert.equal(s.perDay, 46000 / 5);
  assert.equal(s.expected, 20000);
  const p = weekGoal(days, goal("protein"), g, THIS, today);
  assert.deepEqual([p.status, p.value, p.n, p.open, p.onTrack], ["pending", 145, 2, 5, true]);
  assert.equal(p.perDay, (150 * 7 - 290) / 5);
  // Already past the weekly total on Wednesday: settled.
  const big = weekGoal(fill(THIS, [30000, 30000, 12000], (x) => ({ steps: x })), goal("steps"), g, THIS, today);
  assert.equal(big.status, "hit");
  // Behind: 8,000 steps after two days.
  assert.equal(weekGoal(fill(THIS, [4000, 4000], (x) => ({ steps: x })), goal("steps"), g, THIS, today).onTrack, false);

  const all = weeklyGoals(days, g, today);
  assert.equal(all.start, THIS);
  assert.deepEqual(all.goals.map((x) => x.id), ["steps", "weight", "calories", "protein"]);
  assert.equal(all.dayIndex, 2);
  assert.equal(all.onTrack, 3); // steps, calories (2,050 so far), protein
  assert.equal(all.waiting, 1); // weight: no weigh-ins
});

test("history: the last finished weeks, and a run that a week without data only pauses", () => {
  const steps = goal("steps");
  const days = {};
  // Oldest → newest, ending with the week before this one.
  const weeks = [[9000, 6], [10000, 7], [10500, 7], null, [9600, 7]];
  weeks.forEach((w, i) => {
    if (!w) return;
    const start = addDays(THIS, -7 * (weeks.length - i));
    for (let d = 0; d < w[1]; d++) days[addDays(start, d)] = { steps: w[0] };
  });
  const h = weeklyGoalHistory(days, { ...g, weekly: { steps: { on: true, target: 70000, margin: 3500 } } }, addDays(THIS, 1), 5).steps;
  // 54,000 on six days · 70,000 · 73,500 · no data · 67,200 (inside 70,000 − 3,500)
  assert.deepEqual(h.weeks.map((x) => x.status), ["miss", "hit", "hit", "none", "near"]);
  assert.deepEqual([h.met, h.judged, h.run], [3, 4, 3]);
});

test("the week follows your chosen first day", () => {
  setWeekStart(0);
  const r = weeklyGoals({}, g, "2026-12-23");
  assert.equal(r.start, "2026-12-20");
  assert.equal(r.end, "2026-12-26");
  assert.equal(r.dayIndex, 3);
});

test("the start-of-week notification sums up last week's goals", async () => {
  const rule = RULES.find((r) => r.id === "goals.week");
  assert.ok(rule, "goals.week rule exists");
  const days = fill(LAST, [10000, 10000, 10000, 10000, 10000, 10000, 10000], (s) => ({ steps: s }));
  [2000, 2050, 1990].forEach((k, i) => Object.assign(days[addDays(LAST, i)], food(k, 140)));
  const emitted = [];
  const n = { emit: (x) => emitted.push(x), cancel: () => {} };
  const settings = { digestTime: "08:00" };
  rule.run({ days, g, today: THIS, local: { weekday: 1, minutes: 9 * 60 }, settings }, n);
  assert.equal(emitted.length, 1);
  assert.match(emitted[0].title, /2 of 3 weekly goals/);
  assert.equal(emitted[0].body, "Met: Steps (70,000 steps), Calories (2,013 kcal a day). Missed: Protein (140g a day). Not enough data: Weight.");
  assert.equal(emitted[0].key, `goals:week:${LAST}`);
  emitted.length = 0;
  rule.run({ days, g, today: addDays(THIS, 1), local: { weekday: 2, minutes: 9 * 60 }, settings }, n); // not the first day
  rule.run({ days: {}, g, today: THIS, local: { weekday: 1, minutes: 9 * 60 }, settings }, n); // nothing to judge
  assert.equal(emitted.length, 0);
});

/* ── saved with your goals ── */

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir, store, server, base;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-wg-"));
  store = await openStore({ file: join(dir, "db.json") });
  server = await createApp({ store, root, password: "", secret: "s".repeat(32), ingestToken: "", requireAuth: false });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await server.shutdown(); // stops the timers, then closes the store (Sprint 12: no write can land while the folder is removed)
  await rm(dir, { recursive: true, force: true });
});

test("weekly goals save with your goals, and a page without them keeps them", async () => {
  const put = async (body) => (await (await fetch(`${base}/api/goals`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json()).goals;
  const a = await put({ ...DEFAULT_GOALS, weekly: { steps: { on: true, target: 75000, margin: 5000 }, sleep: { on: true, target: 7.5, margin: 0.25 }, bad: 1 } });
  assert.deepEqual(a.weekly, { steps: { on: true, target: 75000, margin: 5000 }, sleep: { on: true, target: 7.5, margin: 0.25 } });
  const { weekly, ...older } = DEFAULT_GOALS;
  const b = await put({ ...older, protein: 160 });
  assert.equal(b.protein, 160);
  assert.deepEqual(b.weekly, a.weekly);
  const c = await put({ ...DEFAULT_GOALS, weekly: {} });
  assert.deepEqual(c.weekly, {}); // cleared: back to following the daily targets
});
