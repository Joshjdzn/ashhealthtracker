/* ──────────────────────────────────────────────────────────────────────────
   Step targets and checkpoints: spread walking through the day rather than
   one long session. Pure functions, shared by the browser and the server.

   Settings live in goals.stepPlan (null = none: every day's target is the
   Steps goal from Settings → Goals, with the default checkpoints):
     history      [{ from, base, training?, rest?, recovery?, days: { mon: n, … } }]
                  — a change adds an entry from that day, so past days keep
                  the target they had ("historical target changes")
     checkpoints  [{ at: "HH:MM", pct }] — cumulative share of the day's target
     pace         steps a minute (100), for walking time
     reminders    optional checkpoint nudges

   The day's target: if you've set the day yourself (rest or recovery — the
   same override hydration uses), that type's target; else that weekday's
   target if you set one; else training / rest from your plan; else the
   base. The daily Steps goal, its streak and the dashboard ring all use it.

   Like hydration, checkpoints are guidance only: being behind never asks
   for a long catch-up walk — the walking it suggests is capped at
   MAX_WALK_MIN_PER_HOUR, beyond that it says to spread it out.
   ────────────────────────────────────────────────────────────────────────── */
import { dayTypeOf } from "./hydration.js";
import { TIME_RE, sortPoints, standing, catchUp, toMin } from "./checkpoints.js";

export const PRESETS = [10000, 12000, 15000];
export const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export const MAX_WALK_MIN_PER_HOUR = 20;
export const DEFAULT_PACE = 100;
export const DEFAULT_STEP_CHECKPOINTS = [
  { at: "12:00", pct: 15 }, { at: "14:00", pct: 25 }, { at: "16:35", pct: 70 }, { at: "19:00", pct: 85 }, { at: "22:00", pct: 100 },
];

const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const n = (v, lo, hi) => { const x = Number(v); return v !== "" && v != null && Number.isFinite(x) && x >= lo && x <= hi ? Math.round(x) : null; };
const weekdayKey = (k) => { const [y, m, d] = k.split("-").map(Number); return WEEKDAY_KEYS[new Date(y, m - 1, d, 12).getDay()]; };

function cleanEntry(e) {
  if (!e || typeof e !== "object") return null;
  const base = n(e.base, 500, 100000);
  if (base == null) return null;
  const out = { from: KEY_RE.test(e.from || "") ? e.from : "", base };
  for (const t of ["training", "rest", "recovery"]) { const v = n(e[t], 500, 100000); if (v != null) out[t] = v; }
  const days = {};
  for (const d of WEEKDAY_KEYS) { const v = n(e.days?.[d], 500, 100000); if (v != null) days[d] = v; }
  if (Object.keys(days).length) out.days = days;
  return out;
}

/** Your step plan, checked. Null when it has no usable target. */
export function cleanStepPlan(raw) {
  if (!raw || typeof raw !== "object") return null;
  const seen = new Set();
  const history = (Array.isArray(raw.history) ? raw.history : []).map(cleanEntry).filter((e) => e && !seen.has(e.from) && seen.add(e.from))
    .sort((a, b) => a.from.localeCompare(b.from)).slice(-200);
  if (!history.length) return null;
  const pts = (Array.isArray(raw.checkpoints) ? raw.checkpoints : []).filter((p) => p && TIME_RE.test(p.at) && n(p.pct, 1, 100) != null);
  const at = new Set();
  const checkpoints = pts.filter((p) => !at.has(p.at) && at.add(p.at)).map((p) => ({ at: p.at, pct: n(p.pct, 1, 100) })).sort((a, b) => a.at.localeCompare(b.at)).slice(0, 12);
  return {
    history,
    checkpoints: checkpoints.length ? checkpoints : DEFAULT_STEP_CHECKPOINTS,
    pace: n(raw.pace, 40, 200) ?? DEFAULT_PACE,
    reminders: raw.reminders === true,
  };
}

/** The plan in force: yours, or one made from the Steps goal. */
export function stepPlanOf(g) {
  if (g?.stepPlan?.history?.length) return { pace: DEFAULT_PACE, reminders: false, checkpoints: DEFAULT_STEP_CHECKPOINTS, ...g.stepPlan };
  return { history: [{ from: "", base: g?.steps ?? 10000 }], checkpoints: DEFAULT_STEP_CHECKPOINTS, pace: DEFAULT_PACE, reminders: false, implicit: true };
}

/** The targets that applied on day k. */
export function entryAt(plan, k) {
  let e = plan.history[0];
  for (const x of plan.history) if (!x.from || x.from <= k) e = x;
  return e;
}

/** The day's step target, and why it's that. */
export function stepTarget(g, day, k) {
  const plan = stepPlanOf(g);
  const e = entryAt(plan, k);
  const dt = dayTypeOf(day, g, k);
  const typeTarget = (t) => (t === "recovery" ? e.recovery ?? e.rest : e[t]) ?? null;
  if (dt.why === "override") return { target: typeTarget(dt.type) ?? e.base, why: dt.type, type: dt.type, override: true };
  const wd = e.days?.[weekdayKey(k)];
  if (wd) return { target: wd, why: "weekday", type: dt.type };
  const t = typeTarget(dt.type);
  return t ? { target: t, why: dt.type, type: dt.type } : { target: e.base, why: "base", type: dt.type };
}

/** A plan with new targets from `today` on (the same day's earlier change replaced). */
export function withTargets(g, entry, today) {
  const plan = stepPlanOf(g);
  const { implicit, ...rest } = plan;
  const history = plan.history.filter((x) => !x.from || x.from < today);
  return { ...rest, history: [...history, { ...entry, from: today }] };
}

/** The day's steps against its target and checkpoints; today also says where you stand. */
export function stepsDay(day, g, k, { isToday = false, min = 0 } = {}) {
  const plan = stepPlanOf(g);
  const t = stepTarget(g, day, k);
  const current = day?.steps ?? null;
  const points = sortPoints(plan.checkpoints.map((p) => ({ at: p.at, amount: Math.round((t.target * p.pct) / 100), pct: p.pct })));
  const out = {
    key: k, target: t.target, why: t.why, type: t.type, override: !!t.override, points, current: current ?? 0, logged: current != null,
    src: day?.src?.steps || null, met: current != null && current >= t.target, pct: current != null ? current / t.target : 0, pace: plan.pace,
  };
  if (!isToday) return out;
  const start = toMin(g?.wakeTarget || "07:00");
  const st = standing({ points, current: out.current, min, start, target: t.target, tol: Math.max(300, t.target * 0.05) });
  const toNext = st.upcoming && out.current < st.upcoming.amount ? st.upcoming.amount - out.current : 0;
  return {
    ...out, ...st,
    walkMin: toNext ? Math.ceil(toNext / plan.pace) : 0, toNext,
    catchUp: st.status === "behind" ? catchUp({ next: st.next, current: out.current, min, maxPerHour: plan.pace * MAX_WALK_MIN_PER_HOUR }) : null,
  };
}

const addDay = (k, d) => { const [y, m, x] = k.split("-").map(Number); const t = new Date(y, m - 1, x + d, 12); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };

/**
 * Days a..b up to today: average steps, total, and how often the target was
 * reached. Days without a step count are left out; today counts once it's
 * reached its target.
 */
export function stepsStats(days, g, a, b, today) {
  const rows = [];
  for (let k = a; k <= b && k <= today; k = addDay(k, 1)) rows.push(stepsDay(days[k], g, k));
  const counted = rows.filter((d) => d.logged && (d.key < today || d.met));
  const c = counted.length;
  return {
    rows, logged: c,
    avg: c ? counted.reduce((s, d) => s + d.current, 0) / c : null,
    total: counted.reduce((s, d) => s + d.current, 0),
    met: counted.filter((d) => d.met).length,
    rate: c ? counted.filter((d) => d.met).length / c : null,
  };
}

/** "12K", "10,500" */
export const stepsShort = (v) => (v % 1000 === 0 ? `${v / 1000}K` : Math.round(v).toLocaleString("en-US"));
