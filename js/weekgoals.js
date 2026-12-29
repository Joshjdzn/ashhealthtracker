/* ──────────────────────────────────────────────────────────────────────────
   Weekly goals: targets judged on the whole week instead of each day.

   A single day swings (water weight, a big dinner, a lazy Sunday) but a
   week evens it out. Each weekly goal is one of:
     total     steps, active calories, exercise minutes: added up over the week
     count     workout days in the week
     average   calories, protein, fiber, sleep: the mean of the days logged
     change    weight: this week's average weigh-in against last week's

   Every goal has a margin ("give or take"). Land inside it and the week
   counts as met. Reaching the target itself is "hit"; inside the margin
   is "near", which still counts. Calories are a band: within the margin
   either side of the target.

   The same rules as everywhere else hold. Missing is never zero: a total
   with fewer than TOTAL_MIN days of data can't be a miss, an average needs
   MIN.avg days, and the weight change needs MIN.weightWeek weigh-ins in
   both weeks. Food averages use complete food days only.

   Stored with your goals as `weekly: { [id]: { on, target, margin } }`.
   A goal you haven't saved yet follows your daily targets (7 × daily
   steps, your calorie target, …). The week starts on the day you chose in
   Settings (week.js). Shared by the browser and the server.
   ────────────────────────────────────────────────────────────────────────── */
import { METRICS, MIN, addDays, range, daysBetween, valueOf, averageOf, sleepMinutes, fmtDur } from "./metrics.js";
import { weekStartOf } from "./week.js";

export const WEEKLY_IDS = ["steps", "weight", "calories", "protein", "fiber", "active", "exercise", "workouts", "sleep"];
export const WEEKLY_ON_BY_DEFAULT = ["steps", "weight", "calories", "protein"];
/** A weekly total needs data on this many of its 7 days before falling short can count as a miss. */
export const TOTAL_MIN = 5;

const decimals = (step) => (String(step).split(".")[1] || "").length;
const roundTo = (x, step) => Number((Math.round(x / step) * step).toFixed(decimals(step)));
const plannedDays = (plan) => (plan?.days ? Object.values(plan.days).filter((t) => t && t !== "rest").length : 0);

/**
 * How each goal is counted. `step` is the input step and the rounding for
 * defaults; `day(d)` is one day's contribution (null = no data that day).
 */
export const WEEKLY = {
  steps: {
    label: "Steps", kind: "total", unit: "", per: "steps a week", step: 100, max: 1_000_000,
    target: (g) => roundTo(7 * g.steps, 500), margin: (t) => roundTo(t * 0.05, 500),
    day: (d) => valueOf("steps", d),
  },
  weight: {
    label: "Weight", kind: "change", unit: "lb", per: "lb a week", step: 0.05, max: 5,
    target: () => 1, margin: () => 0.25,
  },
  calories: {
    label: "Calories", kind: "average", band: true, unit: "kcal", per: "kcal a day, on average", step: 10, max: 10_000,
    target: (g) => roundTo(g.weeklyTarget > 0 ? g.weeklyTarget / 7 : g.kcalTarget, 10),
    margin: (_t, g) => roundTo(Math.max(25, (g.kcalHigh - g.kcalLow) / 2), 5),
    day: (d) => valueOf("calories", d),
  },
  protein: {
    label: "Protein", kind: "average", unit: "g", per: "g a day, on average", step: 1, max: 1000,
    target: (g) => g.protein, margin: () => 5, day: (d) => valueOf("protein", d),
  },
  fiber: {
    label: "Fiber", kind: "average", unit: "g", per: "g a day, on average", step: 1, max: 500,
    target: (g) => g.fiber, margin: () => 3, day: (d) => valueOf("fiber", d),
  },
  active: {
    label: "Active calories", short: "Active", kind: "total", unit: "kcal", per: "kcal a week", step: 10, max: 100_000,
    target: (g) => roundTo(7 * g.activeKcal, 50), margin: (t) => roundTo(t * 0.05, 50),
    day: (d) => valueOf("active", d),
  },
  exercise: {
    label: "Exercise", kind: "total", unit: "min", per: "min a week", step: 5, max: 10_080,
    target: (g) => roundTo(7 * g.exerciseMin, 5), margin: (t) => roundTo(t * 0.05, 5),
    day: (d) => valueOf("exercise", d),
  },
  workouts: {
    label: "Workouts", kind: "count", unit: "", per: "workout days a week", step: 1, max: 7,
    target: (g) => plannedDays(g.plan) || 4, margin: () => 0,
    // A day with anything logged and no workout is a known zero; a day with nothing is unknown.
    day: (d) => (d ? (d.workout === true ? 1 : 0) : null),
  },
  sleep: {
    label: "Sleep", kind: "average", unit: "h", per: "hours a night, on average", step: 0.25, max: 14,
    target: (g) => g.sleepHours, margin: () => 0.25,
    day: (d) => { const m = sleepMinutes(d); return m == null ? null : m / 60; },
  },
};

/** Losing or gaining: whichever way your goal weight lies from where you started. */
export const gaining = (g) => Number(g.goalWeight) > Number(g.startWeight);

/** The colour a weekly goal is drawn in: its metric's, workouts as Workout. */
export const weeklyColor = (id) => (METRICS[id === "workouts" ? "workout" : id] || METRICS.steps).color;

/** Every weekly goal with what it's set to: your saved numbers, or ones from your daily targets. */
export function weeklyGoalsOf(g) {
  const saved = g?.weekly && typeof g.weekly === "object" ? g.weekly : {};
  return WEEKLY_IDS.map((id) => {
    const def = WEEKLY[id];
    const s = saved[id];
    const own = !!s && s.target != null; // a number you set; otherwise it follows your daily targets
    const target = own ? s.target : def.target(g);
    const margin = own ? s.margin : Math.min(target, def.margin(target, g));
    const up = gaining(g);
    const way = id === "weight" ? { toward: up ? "gained" : "lost", away: up ? "lost" : "gained" } : {};
    const per = id === "weight" ? `lb ${way.toward} a week` : def.per;
    return { id, ...def, ...way, per, on: s ? !!s.on : WEEKLY_ON_BY_DEFAULT.includes(id), target, margin, custom: own };
  });
}

/** Saved weekly goals, checked. A goal with an unusable target is dropped, so it falls back to the defaults. */
export function cleanWeeklyGoals(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const id of WEEKLY_IDS) {
    const r = raw[id];
    if (!r || typeof r !== "object") continue;
    // On or off but no number of its own: it keeps following your daily targets.
    if (r.target == null) { if (typeof r.on === "boolean") out[id] = { on: r.on }; continue; }
    const def = WEEKLY[id];
    const d = decimals(def.step);
    const t = Number(r.target);
    if (!Number.isFinite(t) || t <= 0 || t > def.max) continue;
    const target = Number(t.toFixed(d));
    const m = Number(r.margin);
    const margin = Number.isFinite(m) && m >= 0 ? Number(Math.min(m, target).toFixed(d)) : 0;
    out[id] = { on: r.on === true, target, margin };
  }
  return out;
}

/**
 * Weekly goals as typed in the goals form, against what the form showed (`prev`,
 * your goals before this save): a row left at the number your daily targets gave
 * keeps following them — change the daily steps target and the weekly one moves
 * with it. Only a number you actually changed becomes your own.
 */
export function weeklyFromForm(rows, prev) {
  const shown = Object.fromEntries(weeklyGoalsOf(prev).map((x) => [x.id, x]));
  const out = {};
  for (const [id, r] of Object.entries(rows || {})) {
    const was = shown[id];
    if (!was) continue;
    const same = Number(r.target) === Number(was.target) && Number(r.margin) === Number(was.margin);
    const follows = same && (!was.custom || matchesDaily(id, r, prev));
    out[id] = follows ? { on: !!r.on } : { on: !!r.on, target: Number(r.target), margin: Number(r.margin) };
  }
  return out;
}
/** A saved number that is exactly what the daily targets give (saved before rows could follow) follows again. */
function matchesDaily(id, r, g) {
  const def = WEEKLY[id];
  const t = def.target(g);
  return Number(r.target) === t && Number(r.margin) === Math.min(t, def.margin(t, g));
}

/* ── one goal over one week ────────────────────────────────────────────── */

/**
 * One goal for the week starting `start`, as of `today`.
 *   value     the week's total / count / average / change so far (null without enough to say)
 *   status    "hit" · "near" (inside the margin: counts) · "miss" · "none" (not enough data) ·
 *             "pending" (this week, not settled yet)
 *   onTrack   this week only: true / false, or null when there's nothing to judge yet
 *   perDay    this week only: what each remaining day needs to land on the target
 *             (totals and averages; null when nothing's left or it's already reached)
 *   expected  totals this week: where an even pace would have you by the end of yesterday
 *   n         days (or weigh-ins this week) behind the value
 */
export function weekGoal(days, goal, g, start, today) {
  const end = addDays(start, 6);
  const current = today >= start && today <= end;
  const dayIndex = current ? daysBetween(start, today) : 7; // finished days in the week
  const daysLeft = 7 - dayIndex; // including today
  const keys = range(start, end);
  const { target, margin } = goal;
  const base = { id: goal.id, target, margin, current, dayIndex, daysLeft, value: null, n: 0, onTrack: null, perDay: null, expected: null, daily: [] };

  if (goal.kind === "change") {
    const upto = current ? today : end;
    const now = averageOf("weight", days, start, upto, MIN.weightWeek);
    const before = averageOf("weight", days, addDays(start, -7), addDays(start, -1), MIN.weightWeek);
    const sign = gaining(g) ? 1 : -1;
    const value = now.value != null && before.value != null ? sign * (now.value - before.value) : null;
    const out = {
      ...base, value, n: now.n, prevN: before.n, thisAvg: now.value, lastAvg: before.value,
      daily: keys.map((k) => ({ key: k, v: k <= today ? valueOf("weight", days[k]) : null })),
    };
    if (current) return { ...out, status: "pending", onTrack: value == null ? null : value >= target - margin };
    return { ...out, status: value == null ? "none" : value >= target ? "hit" : value >= target - margin ? "near" : "miss" };
  }

  const daily = keys.map((k) => ({ key: k, v: k <= today ? goal.day(days[k]) : null }));
  const got = daily.filter((x) => x.v != null);
  const sum = got.reduce((s, x) => s + x.v, 0);
  const n = got.length;

  if (goal.kind === "total" || goal.kind === "count") {
    const out = { ...base, value: n ? sum : null, n, daily };
    const total = n ? sum : 0;
    if (total >= target) return { ...out, status: "hit", onTrack: current ? true : null };
    if (current) {
      const expected = (target * dayIndex) / 7;
      const floor = ((target - margin) * dayIndex) / 7;
      const onTrack = goal.kind === "count" ? total >= Math.floor(floor) : total >= floor;
      const left = target - total;
      return { ...out, status: "pending", onTrack, expected, left, perDay: goal.kind === "count" ? null : left / daysLeft };
    }
    if (total >= target - margin) return { ...out, status: "near" };
    return { ...out, status: n >= TOTAL_MIN ? "miss" : "none" };
  }

  // average
  const avg = n ? sum / n : null;
  const out = { ...base, value: avg, n, daily };
  const inZone = (v) => (goal.band ? Math.abs(v - target) <= margin : v >= target - margin);
  if (current) {
    // Days still to come (and today, until it counts) are the ones that can move the average.
    const open = daily.filter((x) => x.key >= today && x.v == null).length;
    const perDay = open ? (target * (n + open) - sum) / open : null;
    return { ...out, status: "pending", onTrack: avg == null ? null : inZone(avg), open, perDay };
  }
  if (n < MIN.avg) return { ...out, status: "none" };
  if (goal.band) return { ...out, status: inZone(avg) ? "hit" : "miss", over: avg > target };
  return { ...out, status: avg >= target ? "hit" : avg >= target - margin ? "near" : "miss" };
}

/* ── the week, and the weeks before ────────────────────────────────────── */

const MET = new Set(["hit", "near"]);
export const isMet = (status) => MET.has(status);

/** Every goal you've switched on, for the week starting `start` (this week by default). */
export function weeklyGoals(days, g, today, start = weekStartOf(today)) {
  const end = addDays(start, 6);
  const list = weeklyGoalsOf(g).filter((x) => x.on).map((goal) => ({ ...goal, ...weekGoal(days, goal, g, start, today) }));
  const count = (f) => list.filter(f).length;
  return {
    start, end, current: today >= start && today <= end, dayIndex: Math.min(7, Math.max(0, daysBetween(start, today))),
    goals: list,
    met: count((x) => isMet(x.status)),
    missed: count((x) => x.status === "miss"),
    judged: count((x) => isMet(x.status) || x.status === "miss"),
    onTrack: count((x) => x.status === "pending" && x.onTrack === true),
    behind: count((x) => x.status === "pending" && x.onTrack === false),
    waiting: count((x) => (x.status === "pending" && x.onTrack == null) || x.status === "none"),
  };
}

/**
 * The last `weeks` finished weeks for each goal that's on, oldest first,
 * judged against today's targets. `met / judged` leaves out weeks without
 * enough data.
 */
export function weeklyGoalHistory(days, g, today, weeks = 8) {
  const first = weekStartOf(today);
  const starts = Array.from({ length: weeks }, (_, i) => addDays(first, -7 * (weeks - i)));
  const out = {};
  for (const goal of weeklyGoalsOf(g).filter((x) => x.on)) {
    const list = starts.map((s) => { const r = weekGoal(days, goal, g, s, today); return { start: s, status: r.status, value: r.value, n: r.n }; });
    const met = list.filter((x) => isMet(x.status)).length;
    const judged = list.filter((x) => isMet(x.status) || x.status === "miss").length;
    // Current run of met weeks, newest backwards; a week without data pauses it rather than ending it.
    let run = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      if (isMet(list[i].status)) run += 1;
      else if (list[i].status === "miss") break;
    }
    out[goal.id] = { weeks: list, met, judged, run };
  }
  return out;
}

/* ── words ─────────────────────────────────────────────────────────────── */

const num = (v, d = 0) => Number(v).toLocaleString("en-US", { maximumFractionDigits: d });

/** A goal's number with its unit. Targets keep the precision you typed; measured values are rounded. */
export function weeklyText(goal, v, { target = false } = {}) {
  if (v == null) return "—";
  switch (goal.id) {
    case "weight": return `${num(Math.abs(v), target ? 2 : 1)} lb`;
    case "sleep": return target ? `${num(v, 2)}h` : fmtDur(v * 60);
    case "workouts": return num(v, 0);
    default: {
      const n = num(v, target ? decimals(goal.step) : 0);
      return goal.unit === "g" ? `${n}g` : goal.unit ? `${n} ${goal.unit}` : n;
    }
  }
}

/** The week's result in a few words: "68,200 steps", "2,013 kcal a day", "0.9 lb lost". */
export function weeklyValueText(x, v = x.value) {
  if (v == null) return "not enough data";
  if (x.id === "weight") return `${weeklyText(x, v)} ${v >= 0 ? x.toward : x.away}`;
  if (x.id === "steps") return `${weeklyText(x, v)} steps`;
  if (x.id === "workouts") return `${v} workout day${v === 1 ? "" : "s"}`;
  if (x.kind === "average") return `${weeklyText(x, v)} ${x.id === "sleep" ? "a night" : "a day"}`;
  return weeklyText(x, v);
}
