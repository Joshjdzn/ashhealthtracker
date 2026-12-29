/* ──────────────────────────────────────────────────────────────────────────
   Hydration: how much you've drunk against the day's target and its
   checkpoints. Pure functions, shared by the browser and the server.

   Where things live
     settings  goals.hydration (see DEFAULT_HYDRATION; null = the defaults)
     a day     manual.water: { [id]: { t: "HH:MM", ml } }
               manual.lytes: { [id]: { t, n (servings), name?, mg? (sodium), ml? } }
               manual.dayType: "training" | "rest" | "recovery" — your override for the day,
               shared with step tracking
   Everything is stored in millilitres; fl oz is only how it's shown.

   Training or rest: your override, else a workout logged that day, else
   the training plan (Settings → Training), else rest.

   Nothing here rewards drinking more: beyond the target counts the same
   as reaching it, checkpoints are guidance (checkpoints.js), and a gap is
   never to be made up quickly — suggestions are capped at MAX_ML_PER_HOUR.
   ────────────────────────────────────────────────────────────────────────── */
import { plannedFor } from "./training.js";
import { TIME_RE, sortPoints, standing, catchUp, toMin } from "./checkpoints.js";

export const ML_PER_OZ = 29.5735;
export const QUICK_ML = [250, 500, 750, 1000];
export const QUICK_OZ = [8, 16, 24, 32];
export const DAY_TYPES = ["training", "rest", "recovery"]; // recovery: a rest day you mark yourself (rest hydration, its own step target)
/** The fastest pace any suggestion will ever ask for. Well under what the body handles comfortably. */
export const MAX_ML_PER_HOUR = 500;

/*
 * Checkpoints are shares of the day's target (like steps), so they always lead to
 * whatever the target is: lower it and every checkpoint comes down with it. At the
 * default targets these are 500 / 1,000 / 1,500 / 2,500 / 3,000 / 3,500 ml on a
 * training day and 500 / 1,000 / 1,250 / 1,750 / 2,250 / 2,750 ml on a rest day.
 */
const cp = (pairs) => pairs.map(([at, pct]) => ({ at, pct }));
export const DEFAULT_HYDRATION = {
  unit: "ml",
  targets: { training: 3500, rest: 2750 },
  checkpoints: {
    training: cp([["10:30", 14.29], ["12:00", 28.57], ["14:00", 42.86], ["16:35", 71.43], ["19:00", 85.71], ["22:00", 100]]),
    rest: cp([["10:30", 18.18], ["12:00", 36.36], ["14:00", 45.45], ["16:35", 63.64], ["19:00", 81.82], ["22:00", 100]]),
  },
  bottles: [{ id: "bottle", name: "Water bottle", ml: 750 }],
  lytesTarget: 0, // servings a day; 0 = just track them
  reminders: false,
};

/* ── settings ──────────────────────────────────────────────────────────── */

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const num = (v, lo, hi) => { const n = Number(v); return v !== "" && v != null && Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");

/**
 * Checkpoints as { at, pct } — the share of the day's target by that time. Older
 * settings stored ml amounts: those become shares of the target they were saved
 * with (or of the largest amount, if they ran past it — a target lowered without
 * touching the checkpoints), so they keep their shape and end at the target.
 */
function cleanPoints(list, target) {
  if (!Array.isArray(list)) return null;
  const amounts = list.map((p) => (p && p.pct == null ? Number(p.amount) : NaN)).filter((n) => Number.isFinite(n) && n > 0);
  const basis = Math.max(Number(target) || 0, ...amounts, 1);
  const seen = new Set();
  const out = [];
  for (const p of list) {
    if (!p || !TIME_RE.test(p.at || "") || seen.has(p.at)) continue;
    let pct = p.pct != null ? num(p.pct, 0.01, 100) : null;
    if (p.pct == null) { const a = num(p.amount, 1, 10000); if (a != null) pct = Math.min(100, (a / basis) * 100); }
    if (pct == null) continue;
    seen.add(p.at);
    out.push({ at: p.at, pct: Math.round(pct * 100) / 100 });
  }
  out.sort((a, b) => a.at.localeCompare(b.at));
  return out.length ? out.slice(0, 12) : null;
}

/** A day's checkpoints in ml: each share of the target, to the nearest 25 ml; 100% is the target exactly. */
export function checkpointAmounts(points, target) {
  return (points || []).map((p) => ({
    at: p.at, pct: p.pct,
    amount: p.pct >= 100 ? target : Math.min(target, Math.max(25, Math.round(((p.pct / 100) * target) / 25) * 25)),
  }));
}

/** Your hydration settings, checked; anything missing or unusable falls back to the default. */
export function cleanHydration(raw) {
  if (!raw || typeof raw !== "object") return null;
  const d = DEFAULT_HYDRATION;
  const targets = {
    training: Math.round(num(raw.targets?.training, 250, 10000) ?? d.targets.training),
    rest: Math.round(num(raw.targets?.rest, 250, 10000) ?? d.targets.rest),
  };
  const out = {
    unit: raw.unit === "oz" ? "oz" : "ml",
    targets,
    checkpoints: {
      training: cleanPoints(raw.checkpoints?.training, targets.training) || d.checkpoints.training,
      rest: cleanPoints(raw.checkpoints?.rest, targets.rest) || d.checkpoints.rest,
    },
    bottles: (Array.isArray(raw.bottles) ? raw.bottles : d.bottles)
      .filter((b) => b && ID_RE.test(b.id || "") && str(b.name, 40) && num(b.ml, 30, 5000) != null).slice(0, 8)
      .map((b) => ({ id: b.id, name: str(b.name, 40), ml: Math.round(Number(b.ml)) })),
    lytesTarget: Math.round(num(raw.lytesTarget, 0, 20) ?? 0),
    reminders: raw.reminders === true,
  };
  return out;
}

/** The settings in force: yours (checked, older ml checkpoints read as shares), or the defaults. */
const checkedOnce = new WeakMap();
export function hydrationOf(g) {
  const s = g?.hydration;
  if (!s || typeof s !== "object") return DEFAULT_HYDRATION;
  let h = checkedOnce.get(s);
  if (!h) { h = cleanHydration(s) || DEFAULT_HYDRATION; checkedOnce.set(s, h); }
  return h;
}

/* ── a day's entries ───────────────────────────────────────────────────── */

/** Water entries for a day, checked: { [id]: { t, ml } }. */
export function cleanWaterDay(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  for (const [id, e] of Object.entries(raw).slice(0, 200)) {
    if (!ID_RE.test(id) || !e || typeof e !== "object" || !TIME_RE.test(e.t || "")) continue;
    const ml = num(e.ml, 1, 5000);
    if (ml != null) out[id] = { t: e.t, ml: Math.round(ml) };
  }
  return Object.keys(out).length ? out : null;
}

/** Electrolyte entries for a day: servings, and optionally a name, sodium (mg) and the fluid they came in. */
export function cleanLytesDay(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  for (const [id, e] of Object.entries(raw).slice(0, 50)) {
    if (!ID_RE.test(id) || !e || typeof e !== "object" || !TIME_RE.test(e.t || "")) continue;
    const n = num(e.n, 0.25, 20);
    if (n == null) continue;
    const x = { t: e.t, n: Math.round(n * 4) / 4 };
    const name = str(e.name, 40);
    if (name) x.name = name;
    const mg = num(e.mg, 1, 10000);
    if (mg != null) x.mg = Math.round(mg);
    const ml = num(e.ml, 1, 5000);
    if (ml != null) x.ml = Math.round(ml);
    out[id] = x;
  }
  return Object.keys(out).length ? out : null;
}

export const cleanDayType = (v) => (DAY_TYPES.includes(v) ? v : null);

/** Entries as lists, by time. */
export const entriesOf = (map) => Object.entries(map || {}).map(([id, e]) => ({ id, ...e })).sort((a, b) => a.t.localeCompare(b.t) || a.id.localeCompare(b.id));

/** Fluid drunk in a day (water plus whatever electrolytes came in). Null when nothing's logged. */
export function intakeOf(day) {
  const w = entriesOf(day?.water), l = entriesOf(day?.lytes);
  if (!w.length && !l.length) return null;
  return w.reduce((s, e) => s + e.ml, 0) + l.reduce((s, e) => s + (e.ml || 0), 0);
}
export const lytesOf = (day) => entriesOf(day?.lytes).reduce((s, e) => s + e.n, 0);

/** Training or rest, and why. */
export function dayTypeOf(day, g, k) {
  if (day?.dayType) return { type: day.dayType, why: "override" };
  if (day?.workout === true) return { type: "training", why: "workout" };
  const p = plannedFor(g?.plan, k);
  if (p) return { type: p === "rest" ? "rest" : "training", why: "plan" };
  return { type: "rest", why: "default" };
}

/* ── the day ───────────────────────────────────────────────────────────── */

/**
 * The day's hydration. Today also carries where you stand against the
 * checkpoints (`min` is minutes into the day) and, if behind, a gentle pace.
 */
export function hydrationDay(day, g, k, { isToday = false, min = 0 } = {}) {
  const h = hydrationOf(g);
  const dt = dayTypeOf(day, g, k);
  const kind = dt.type === "training" ? "training" : "rest"; // a recovery day drinks like a rest day
  const target = h.targets[kind];
  const points = sortPoints(checkpointAmounts(h.checkpoints[kind], target));
  const logged = intakeOf(day);
  const current = logged ?? 0;
  const out = {
    key: k, type: dt.type, why: dt.why, target, points, current, logged: logged != null,
    pct: target ? current / target : 0, met: current >= target, lytes: lytesOf(day),
    water: entriesOf(day?.water), lytesList: entriesOf(day?.lytes),
  };
  if (!isToday) return out;
  const start = toMin(g?.wakeTarget || "07:00");
  const st = standing({ points, current, min, start, target, tol: Math.max(150, target * 0.05) });
  return { ...out, ...st, catchUp: st.status === "behind" ? catchUp({ next: st.next, current, min, maxPerHour: MAX_ML_PER_HOUR }) : null };
}

/**
 * Days a..b (up to today). Days with nothing logged are left out of the
 * average and the rate — missing is never zero — and today only counts
 * once it's reached its target (until then it's still going).
 */
export function hydrationStats(days, g, a, b, today) {
  const rows = [];
  for (let k = a; k <= b; k = addDay(k, 1)) {
    if (k > today) break;
    const d = hydrationDay(days[k], g, k);
    rows.push(d);
  }
  const counted = rows.filter((d) => d.logged && (d.key < today || d.met));
  const n = counted.length;
  return {
    rows,
    logged: n,
    avg: n ? counted.reduce((s, d) => s + d.current, 0) / n : null,
    met: counted.filter((d) => d.met).length,
    rate: n ? counted.filter((d) => d.met).length / n : null,
    lytesAvg: n ? counted.reduce((s, d) => s + d.lytes, 0) / n : null,
  };
}

function addDay(k, n) {
  const [y, m, d] = k.split("-").map(Number);
  const x = new Date(y, m - 1, d + n, 12);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

/* ── units ─────────────────────────────────────────────────────────────── */

/** "1,250 ml" or "42 fl oz". */
export function volText(ml, unit, { bare = false } = {}) {
  if (ml == null) return "—";
  if (unit === "oz") { const oz = ml / ML_PER_OZ; return `${oz >= 100 ? Math.round(oz) : Math.round(oz * 10) / 10}${bare ? "" : " fl oz"}`; }
  return `${Math.round(ml).toLocaleString("en-US")}${bare ? "" : " ml"}`;
}
/** Units a drink can be typed in. Amounts are always stored in ml. */
export const VOL_UNITS = {
  ml: { label: "ml", ml: 1 },
  l: { label: "L", ml: 1000 },
  oz: { label: "fl oz", ml: ML_PER_OZ },
  cup: { label: "cups", ml: 236.588 },
};
const UNIT_WORDS = [
  [/^(ml|mls|millilit(er|re)s?)$/, "ml"],
  [/^(l|lt|ltr|lit(er|re)s?)$/, "l"],
  [/^(oz|ozs|fl\.?\s*oz|floz|(fluid\s+)?ounces?)$/, "oz"],
  [/^(c|cups?)$/, "cup"],
];

/** What you typed, in ml: a number in `unit` (ml, l, oz or cup). */
export const toMl = (v, unit) => Number(v) * (VOL_UNITS[unit]?.ml ?? 1);

/**
 * A typed amount → { value, unit, ml }, or null if it can't be read.
 * "16 oz", "16oz", "1.5 L", "1,5 l", "2 cups", "500 ml", "1,000 ml" — or a bare number,
 * read in `unit`. A unit written in the text wins over `unit`.
 */
export function parseVolume(text, unit = "ml") {
  const s = String(text ?? "").trim().toLowerCase()
    .replace(/(\d),(\d{3})(?!\d)/g, "$1$2") // 1,000 → 1000
    .replace(/(\d),(\d)/, "$1.$2"); // 1,5 → 1.5
  const m = s.match(/^(\d+(?:\.\d+)?|\.\d+)\s*([a-z][a-z.\s]*)?$/);
  if (!m) return null;
  let u = unit in VOL_UNITS ? unit : "ml";
  if (m[2]) {
    const word = m[2].trim().replace(/\s+/g, " ");
    const hit = UNIT_WORDS.find(([re]) => re.test(word));
    if (!hit) return null;
    u = hit[1];
  }
  const value = Number(m[1]);
  if (!(value > 0)) return null;
  return { value, unit: u, ml: value * VOL_UNITS[u].ml };
}

/** "= 473 ml" for 16 oz; "= 1,500 ml · 50.7 fl oz" for 1.5 L — the amount in the units you didn't type. */
export function convText(ml, from) {
  const parts = [];
  if (from !== "ml") parts.push(volText(ml, "ml"));
  if (from !== "oz") parts.push(volText(ml, "oz"));
  if (from === "ml" && ml >= 1000) parts.push(`${Math.round(ml / 10) / 100} L`);
  return `= ${parts.join(" · ")}`;
}
