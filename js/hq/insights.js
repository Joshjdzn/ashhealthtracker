/* ──────────────────────────────────────────────────────────────────────────
   The intelligence engine: what your records say across departments.

   Every result says what kind of statement it is:
     fact         something recorded ("12 workouts this month")
     calculation  arithmetic on recorded things ("8.5 h scheduled, 6 h recorded")
     estimate     arithmetic on your own estimates ("home tasks take ~3 h a week")
     pattern      two groups of days compared ("after 7 h+ sleep, 40 min more focus")
   and carries its date range, how many observations it rests on, how complete
   the data is, and the assumption behind it.

   Patterns are comparisons, never causes: the wording says "on days when…",
   not "because". A pattern is only shown when both groups have at least
   MIN_DAYS days and the difference is large next to the day-to-day spread
   (an effect size of at least MIN_EFFECT); weaker ones are counted as
   "checked, nothing clear" and not shown. Journals are never read here.
   ────────────────────────────────────────────────────────────────────────── */
import { addDays, daysBetween, weekdayOf } from "./recur.js";
import { localKey, entryMinutes, eventsOn, isAction } from "./time.js";
import { flowOf } from "./wealth.js";

export const MIN_DAYS = 5;
export const MIN_EFFECT = 0.4;

const mean = (l) => (l.length ? l.reduce((n, x) => n + x, 0) / l.length : null);
const sd = (l) => { const m = mean(l); return l.length > 1 ? Math.sqrt(l.reduce((n, x) => n + (x - m) ** 2, 0) / (l.length - 1)) : 0; };
const round = (v, dp = 0) => Math.round(v * 10 ** dp) / 10 ** dp;
const hours = (m) => `${round(m / 60, 1)} h`;
const mins = (m) => (m >= 90 ? hours(m) : `${Math.round(m)} min`);
/** A short fingerprint of what a result says, so a dismissed one comes back only if the numbers change. */
export const sigOf = (...v) => v.map((x) => (typeof x === "number" ? Math.round(x) : String(x))).join("|");

/**
 * Compare a value between days that meet a condition and days that don't.
 * days: [{ k, x (value or null), c (true/false/null) }]. Null means unknown and is left out.
 * → { yes: {n, mean}, no: {n, mean}, diff, effect, strong } or null.
 */
export function compareGroups(days) {
  const yes = days.filter((d) => d.c === true && d.x != null).map((d) => d.x);
  const no = days.filter((d) => d.c === false && d.x != null).map((d) => d.x);
  if (yes.length < MIN_DAYS || no.length < MIN_DAYS) return { yes: { n: yes.length }, no: { n: no.length }, strong: false, thin: true };
  const pooled = Math.sqrt((sd(yes) ** 2 + sd(no) ** 2) / 2) || 1;
  const diff = mean(yes) - mean(no);
  const effect = Math.abs(diff) / pooled;
  return { yes: { n: yes.length, mean: mean(yes) }, no: { n: no.length, mean: mean(no) }, diff, effect, strong: effect >= MIN_EFFECT };
}

/** The last n days ending today, oldest first. */
const lastDays = (today, n) => Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));

/**
 * Everything worth saying from your records, over the last `span` days.
 * data: { today, days (resolved Health days by key), sleepHours(k), entries, cats,
 *         events, tasks, trips, habits, habitOn(h,k) → { due, met }, chores, notes,
 *         txns, readingMin(k), hqTime }
 * → { items: [...], checked, shown }
 */
export function buildInsights(data, span = 90) {
  const { today } = data;
  const ks = lastDays(today, span);
  const range = [ks[0], today];
  const items = [];
  let checked = 0;
  const cats = Object.fromEntries((data.cats || []).map((c) => [c.id, c]));
  const entries = (data.entries || []).filter((e) => !e.archived && !e.isBreak);
  const byDay = (pred) => { const m = {}; for (const e of entries) { if (!pred(e)) continue; const k = localKey(e.start); m[k] = (m[k] || 0) + entryMinutes(e); } return m; };
  const focus = byDay((e) => e.focus);
  const work = byDay((e) => cats[e.category]?.group === "work");
  const personal = byDay((e) => ["personal", "health", "growth"].includes(cats[e.category]?.group));
  const recordedDay = byDay(() => true);
  const recordedDays = new Set(Object.keys(recordedDay));
  const tripDay = (k) => (data.trips || []).some((t) => !t.archived && t.status !== "cancelled" && t.status !== "idea" && t.start && t.start <= k && (t.end || t.start) >= k);

  const add = (it) => items.push({ range, ...it });
  const pattern = (o) => {
    checked += 1;
    const g = compareGroups(o.days);
    if (!g || !g.strong) return;
    add({ kind: "pattern", ...o.out(g), n: { yes: g.yes.n, no: g.no.n }, strength: Math.min(1, g.effect / 1.2), assumption: o.assumption, sig: sigOf(o.id, g.yes.mean, g.no.mean) });
  };

  // sleep and focus: focus recorded on days after a night of 7 h or more vs less
  pattern({
    id: "sleep-focus", assumption: "Only days with both a sleep record and some recorded time count; a day without a time log is unknown, not zero focus.",
    days: ks.map((k) => { const s = data.sleepHours?.(k); return { k, c: s == null ? null : s >= 7, x: recordedDays.has(k) ? focus[k] || 0 : null }; }),
    out: (g) => ({ id: "sleep-focus", cat: "health", title: g.diff > 0 ? "More focus after a full night's sleep" : "Less focus after a full night's sleep", text: `On days after 7 h or more of sleep you recorded ${mins(g.yes.mean)} of focus on average, against ${mins(g.no.mean)} after shorter nights.` }),
  });

  // workload and personal time: personal time recorded on heavy work days vs lighter ones
  const workVals = ks.map((k) => work[k]).filter((v) => v != null);
  const heavy = workVals.length >= MIN_DAYS * 2 ? [...workVals].sort((a, b) => a - b)[Math.floor(workVals.length * 0.66)] : null;
  if (heavy) pattern({
    id: "work-personal", assumption: "Only days with recorded time count; heavy means in your top third of work days by recorded work.",
    days: ks.map((k) => ({ k, c: recordedDays.has(k) ? (work[k] || 0) >= heavy : null, x: recordedDays.has(k) ? personal[k] || 0 : null })),
    out: (g) => ({ id: "work-personal", cat: "time", title: "Heavy work days leave less personal time", text: `On your heaviest work days (${hours(heavy)}+ of work recorded) you recorded ${mins(g.yes.mean)} of personal, health and learning time, against ${mins(g.no.mean)} on other days.` }),
  });

  // planned vs actual (a calculation): scheduled event time vs recorded time on workdays with both
  {
    const w = ks.filter((k) => data.hqTime?.workDays?.includes(weekdayOf(k)) && recordedDays.has(k));
    const sched = w.map((k) => eventsOn(data.events || [], k).filter((o) => !o.allDay && o.date === k).reduce((n, o) => n + (o.finish - o.start), 0));
    if (w.length >= MIN_DAYS && sched.some((x) => x > 0)) {
      const s = mean(sched), r = mean(w.map((k) => recordedDay[k] || 0));
      add({ id: "planned-actual", kind: "calculation", cat: "time", title: "Scheduled and recorded time", text: `On ${w.length} work days with a time log, ${hours(s)} a day was scheduled in your calendar and ${hours(r)} recorded. Scheduled time is a plan; only recorded time says what happened.`, n: { days: w.length }, strength: 0.4, assumption: "Days without a time log are left out.", sig: sigOf("pa", s, r) });
    }
  }

  // travel and routine: habits met on trip days vs at home
  if ((data.habits || []).length && ks.some(tripDay)) pattern({
    id: "travel-habits", assumption: "Only habits that were due count; optional and paused habits never count as missed.",
    days: ks.map((k) => { const r = (data.habits || []).map((h) => data.habitOn(h, k)).filter((x) => x && x.due); const due = r.length; return { k, c: tripDay(k), x: due ? r.filter((x) => x.met).length / due : null }; }),
    out: (g) => ({ id: "travel-habits", cat: "lifestyle", title: "Routines change when you travel", text: `On trip days ${Math.round(g.yes.mean * 100)}% of due habits were met, against ${Math.round(g.no.mean * 100)}% at home.` }),
  });

  // spending and travel: daily spending on trip days vs other days
  const spendDay = {};
  for (const t of data.txns || []) { if (t.archived) continue; const f = flowOf(t); if (f.out) spendDay[t.date] = (spendDay[t.date] || 0) + f.out; }
  const spendKnown = new Set(Object.keys(spendDay));
  if (spendKnown.size >= MIN_DAYS * 2 && ks.some(tripDay)) pattern({
    id: "travel-spend", assumption: "Only days with at least one transaction count (a day without any is unknown).",
    days: ks.map((k) => ({ k, c: tripDay(k), x: spendKnown.has(k) ? spendDay[k] : null })),
    out: (g) => ({ id: "travel-spend", cat: "wealth", title: "Spending on trip days", text: `On trip days you spent about ${round(g.yes.mean)} a day on average, against ${round(g.no.mean)} on other days with spending.` }),
  });

  // reading and learning: learning notes added in weeks with more reading
  if (data.readingMin) {
    const weeks = [];
    for (let i = 0; i < Math.floor(span / 7); i++) {
      const a = addDays(today, -7 * (i + 1) + 1), z = addDays(a, 6);
      const days = Array.from({ length: 7 }, (_, j) => addDays(a, j));
      const read = days.map((k) => data.readingMin(k)).filter((x) => x != null);
      const notes = (data.notes || []).filter((n) => n.createdAt && n.createdAt.slice(0, 10) >= a && n.createdAt.slice(0, 10) <= z).length;
      weeks.push({ read: read.length >= 3 ? read.reduce((n, x) => n + x, 0) : null, notes });
    }
    const known = weeks.filter((w) => w.read != null);
    const med = known.length >= 6 ? [...known.map((w) => w.read)].sort((a, b) => a - b)[Math.floor(known.length / 2)] : null;
    if (med != null) {
      checked += 1;
      const hi = known.filter((w) => w.read > med).map((w) => w.notes), lo = known.filter((w) => w.read <= med).map((w) => w.notes);
      if (hi.length >= 3 && lo.length >= 3 && Math.abs(mean(hi) - mean(lo)) >= 1) add({ id: "read-learn", kind: "pattern", cat: "mind", title: "Reading and learning notes", text: `In weeks with more reading (over ${mins(med)}) you added ${round(mean(hi), 1)} learning notes on average, against ${round(mean(lo), 1)} in other weeks.`, n: { weeks: known.length }, strength: 0.5, assumption: "Weeks with fewer than 3 days of reading records are left out.", sig: sigOf("rl", mean(hi), mean(lo)) });
    }
  }

  // chores (an estimate): what recurring home tasks take a week, from your own minute estimates
  {
    const done = (data.chores || []).filter((c) => !c.archived && c.minutes).map((c) => ({ c, n: (c.done || []).filter((k) => k >= addDays(today, -27) && k <= today).length }));
    const total = done.reduce((n, x) => n + x.n * x.c.minutes, 0);
    if (total) add({ id: "chores-time", kind: "estimate", cat: "lifestyle", title: "Time going to home tasks", text: `Home tasks you ticked off in the last 4 weeks add up to about ${hours(total / 4)} a week, from the minutes you estimated for each.`, n: { tasks: done.filter((x) => x.n).length }, strength: 0.3, range: [addDays(today, -27), today], assumption: "Your own per-task estimates; actual time isn't recorded.", sig: sigOf("ch", total) });
  }

  // goals and habits (a calculation): habits linked to a goal, how often they were met
  for (const g of data.goals || []) {
    if (g.status !== "active") continue;
    const hs = (data.habits || []).filter((h) => h.goalId === g.id);
    if (!hs.length) continue;
    const last28 = lastDays(today, 28);
    const r = hs.flatMap((h) => last28.map((k) => data.habitOn(h, k))).filter((x) => x && x.due);
    if (r.length < MIN_DAYS) continue;
    const rate = r.filter((x) => x.met).length / r.length;
    add({ id: `goal-habits:${g.id}`, kind: "calculation", cat: "goals", title: `Habits behind “${g.title}”`, text: `The ${hs.length === 1 ? "habit" : `${hs.length} habits`} linked to it ${hs.length === 1 ? "was" : "were"} met ${Math.round(rate * 100)}% of the times ${hs.length === 1 ? "it was" : "they were"} due in the last 4 weeks.`, n: { due: r.length }, strength: 0.35, range: [last28[0], today], assumption: "Days a habit wasn't due, and optional or paused habits, aren't counted.", sig: sigOf("gh", g.id, rate * 100) });
  }

  // completeness: how much of the span has the data the patterns need
  const completeness = { sleep: ks.filter((k) => data.sleepHours?.(k) != null).length / span, time: recordedDays.size ? ks.filter((k) => recordedDays.has(k)).length / span : 0, money: ks.filter((k) => spendKnown.has(k)).length / span };
  return { items: items.sort((a, b) => b.strength - a.strength), checked, shown: items.filter((x) => x.kind === "pattern").length, completeness, range };
}

/* ── recommendations: suggestions you can expand, dismiss, snooze, rate or switch off ── */

/**
 * Which recommendations to show, given what you've said about them before.
 * state: hq.recs = { items: { [id]: { s: "dismissed"|"snoozed"|"useful"|"irrelevant", until, sig } }, off: { [cat]: true } }
 * A dismissed or irrelevant one stays away while its numbers (sig) are the same;
 * a snoozed one comes back on its date; a switched-off kind never shows.
 * Kinds you've marked irrelevant more than useful drop to the bottom.
 */
export function visibleRecs(recs, state, today) {
  const st = state || { items: {}, off: {} };
  const score = {};
  for (const [id, v] of Object.entries(st.items || {})) {
    const cat = recs.find((r) => r.id === id)?.cat || v.cat;
    if (!cat) continue;
    score[cat] = (score[cat] || 0) + (v.s === "useful" ? 1 : v.s === "irrelevant" ? -1 : 0);
  }
  return recs.filter((r) => {
    if (st.off?.[r.cat]) return false;
    const v = st.items?.[r.id];
    if (!v) return true;
    if (v.s === "snoozed") return !(v.until && v.until > today);
    if (v.s === "dismissed" || v.s === "irrelevant") return v.sig !== r.sig;
    return true;
  }).sort((a, b) => (score[b.cat] || 0) - (score[a.cat] || 0) || (b.weight || 0) - (a.weight || 0));
}

/** Days until a date, for wording. */
export const daysUntil = (today, k) => daysBetween(today, k);
/** Tasks open past their date (for recommendations). */
export const overdue = (tasks, today) => (tasks || []).filter((t) => isAction(t) && t.due && t.due < today);
