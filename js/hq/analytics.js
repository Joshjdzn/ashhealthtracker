/* Ash HQ: life analytics (Sprint 11 §6, and the saved reports of §20). Pure and Node-importable.

   A library of metrics across departments, each read from the records it
   names, day by day. A day with nothing recorded is "no data" (null), never
   zero, unless the metric says otherwise and says why (a count of things
   done is 0 on a day you did none; a trip day is a trip day or not).
   Periods: a week, month, quarter or year against the one before or the
   same one a year earlier, a custom range, or a named period of your life.
   Comparisons say when there's too little data to compare. Side-by-side
   looks at two metrics on the same days are descriptive only: they never
   say one causes the other. There is no overall score. */

import { addDays, daysBetween, weekdayOf, dayKey } from "./recur.js";
import { entryMinutes, eventsBetween } from "./time.js";
import { habitMet, habitScheduled } from "./goals.js";

const round1 = (n) => Math.round(n * 10) / 10;
const list = (lib, kind) => (lib?.[`${kind}s`] || []).filter((r) => !r.archived);

/** Every day from a to b inclusive. */
export function daysIn(a, b) { const out = []; for (let k = a; k <= b && out.length < 3700; k = addDays(k, 1)) out.push(k); return out; }

/* ── the metric library ── */
// each: { label, dept, unit: min|h|count|money|days, agg: sum|avg, zero: why a missing day counts as 0 (or null), build(input, a, b) → { byDay: {k: v|null}, recs(k) } }
const timeBy = (pick) => (inp, a, b) => {
  const group = Object.fromEntries((inp.cats || []).map((c) => [c.id, c.group]));
  const byDay = {}, rec = {}, any = {};
  for (const e of list(inp.lib, "timeentry")) {
    if (e.isBreak || !e.start) continue;
    const k = dayKey(e.start); if (k < a || k > b) continue;
    any[k] = true;
    if (!pick(e, group[e.category])) continue;
    const m = entryMinutes(e, inp.now);
    byDay[k] = (byDay[k] || 0) + m; (rec[k] ||= []).push({ k: "timeentry", id: e.id, title: e.note || (inp.cats || []).find((c) => c.id === e.category)?.name || "Time entry", value: Math.round(m) });
  }
  for (const k of daysIn(a, b)) byDay[k] = byDay[k] != null ? Math.round(byDay[k]) : any[k] ? 0 : null; // a day with other time recorded is 0 here; a day with none is no data
  return { byDay, recs: (k) => rec[k] || [] };
};
const countBy = (items) => (inp, a, b) => {
  const byDay = {}, rec = {};
  for (const x of items(inp)) if (x.date >= a && x.date <= b) { byDay[x.date] = (byDay[x.date] || 0) + (x.n ?? 1); (rec[x.date] ||= []).push(x); }
  for (const k of daysIn(a, b)) byDay[k] = byDay[k] || 0;
  return { byDay, recs: (k) => rec[k] || [] };
};
const healthBy = (fn) => (inp, a, b) => {
  const byDay = {};
  for (const k of daysIn(a, b)) { const v = inp.src?.[fn]?.(k); byDay[k] = v == null ? null : v; }
  return { byDay, recs: () => [] };
};

export const METRICS = {
  "time.recorded": { label: "Time recorded", dept: "time", unit: "min", agg: "sum", zero: "Days with no time entries are no data, not idle.", build: timeBy(() => true) },
  "time.work": { label: "Work time", dept: "time", unit: "min", agg: "sum", zero: "Recorded work time; days with nothing recorded are no data.", build: timeBy((e, g) => g === "work") },
  "time.personal": { label: "Personal time", dept: "time", unit: "min", agg: "sum", zero: "Recorded personal time; days with nothing recorded are no data.", build: timeBy((e, g) => g === "personal") },
  "time.learning": { label: "Learning", dept: "mind", unit: "min", agg: "sum", zero: "Learning time entries and study sessions.", build: (inp, a, b) => {
    const t = timeBy((e) => e.category === "learning")(inp, a, b), rec = {};
    for (const s of list(inp.lib, "study")) if (s.date >= a && s.date <= b && s.minutes) { t.byDay[s.date] = (t.byDay[s.date] || 0) + s.minutes; (rec[s.date] ||= []).push({ k: "study", id: s.id, title: s.what || "Study session", value: s.minutes }); }
    return { byDay: t.byDay, recs: (k) => [...t.recs(k), ...(rec[k] || [])] };
  } },
  "time.entertainment": { label: "Entertainment", dept: "lifestyle", unit: "min", agg: "sum", zero: "Recorded entertainment time.", build: timeBy((e) => e.category === "entertainment") },
  "time.exercise": { label: "Exercise (time log)", dept: "health", unit: "min", agg: "sum", zero: "Exercise recorded in the time log.", build: timeBy((e) => e.category === "exercise") },
  "cal.scheduled": { label: "Scheduled on the calendar", dept: "time", unit: "min", agg: "sum", zero: "A day with nothing on the calendar counts as 0 scheduled.", build: (inp, a, b) => {
    const byDay = {}, rec = {};
    for (const o of eventsBetween(list(inp.lib, "event").filter((e) => e.status !== "cancelled"), a, b)) {
      const ev = o.ev, k = o.date; if (o.allDay || k < a || k > b || o.start == null) continue;
      const m = Math.max(0, Math.min(24 * 60, o.finish) - Math.max(0, o.start));
      byDay[k] = (byDay[k] || 0) + m; (rec[k] ||= []).push({ k: "event", id: ev.id, title: ev.title, value: m });
    }
    for (const k of daysIn(a, b)) byDay[k] = byDay[k] || 0;
    return { byDay, recs: (k) => rec[k] || [] };
  } },
  "sleep.hours": { label: "Sleep", dept: "health", unit: "h", agg: "avg", zero: "Nights you logged; unlogged nights are no data.", build: healthBy("sleepHours") },
  "reading.minutes": { label: "Reading", dept: "mind", unit: "min", agg: "sum", zero: "Days you logged reading; others are no data.", build: healthBy("readingMinutes") },
  "tasks.done": { label: "Tasks completed", dept: "time", unit: "count", agg: "sum", zero: "A day you finished none counts as 0.", build: countBy((inp) => list(inp.lib, "task").filter((t) => t.status === "done" && t.completedAt).map((t) => ({ date: dayKey(t.completedAt), k: "task", id: t.id, title: t.title }))) },
  "habits.met": { label: "Habits met", dept: "goals", unit: "count", agg: "sum", zero: "Only days a habit asked for; days it didn't ask for are no data.", build: (inp, a, b) => {
    const hs = list(inp.lib, "habit").filter((h) => !h.paused), byDay = {}, rec = {};
    for (const k of daysIn(a, b)) {
      const due = hs.filter((h) => habitScheduled(h, k) && !h.optional);
      if (!due.length || k > inp.today) { byDay[k] = null; continue; }
      const met = due.filter((h) => habitMet(h, k, inp.src) === true);
      byDay[k] = met.length; rec[k] = met.map((h) => ({ k: "habit", id: h.id, title: h.title }));
    }
    return { byDay, recs: (k) => rec[k] || [] };
  } },
  "social.moments": { label: "Time with people", dept: "people", unit: "count", agg: "sum", zero: "Moments you logged; a day with none counts as 0.", build: countBy((inp) => list(inp.lib, "interaction").filter((x) => !x.private).map((x) => ({ date: x.date, k: "interaction", id: x.id, title: x.title || x.type || "Moment" }))) },
  "money.spent": { label: "Personal spending", dept: "wealth", unit: "money", agg: "sum", zero: "Between your first and last transaction, a day with none counts as 0; outside that, no data.", build: (inp, a, b) => {
    const tx = list(inp.lib, "txn").filter((t) => !t.dupOf && !t.pairId && (!inp.cur || !t.accountId || (inp.curOf?.(t) || inp.cur) === inp.cur));
    const dates = tx.map((t) => t.date).sort(); const first = dates[0], last = dates.at(-1);
    const byDay = {}, rec = {};
    for (const t of tx) { if (t.date < a || t.date > b || t.kind !== "expense" || t.scope === "business") continue; const v = Math.abs(Number(t.amount) || 0); byDay[t.date] = (byDay[t.date] || 0) + v; (rec[t.date] ||= []).push({ k: "txn", id: t.id, title: t.merchant || t.category || "Spending", value: v }); }
    for (const k of daysIn(a, b)) byDay[k] = byDay[k] != null ? Math.round(byDay[k] * 100) / 100 : first && k >= first && k <= last ? 0 : null;
    return { byDay, recs: (k) => rec[k] || [] };
  } },
  "travel.away": { label: "Days travelling", dept: "travel", unit: "days", agg: "sum", zero: "A day on a booked or finished trip counts 1.", build: (inp, a, b) => {
    const byDay = {}, rec = {};
    for (const t of list(inp.lib, "trip")) { if (!t.start || !t.end || ["cancelled", "idea", "planning"].includes(t.status)) continue; for (const k of daysIn(t.start < a ? a : t.start, t.end > b ? b : t.end)) { byDay[k] = 1; (rec[k] ||= []).push({ k: "trip", id: t.id, title: t.name }); } }
    for (const k of daysIn(a, b)) byDay[k] = byDay[k] || 0;
    return { byDay, recs: (k) => rec[k] || [] };
  } },
  "projects.activity": { label: "Project progress", dept: "goals", unit: "count", agg: "sum", zero: "Milestones finished; a day with none counts as 0.", build: countBy((inp) => list(inp.lib, "project").flatMap((p) => (p.milestones || []).filter((m) => m.done && m.doneOn).map((m) => ({ date: m.doneOn, k: "project", id: p.id, title: `${p.title}: ${m.title}` })))) },
  "mind.mindful": { label: "Mindfulness", dept: "mind", unit: "min", agg: "sum", zero: "Sessions you logged; a day with none counts as 0.", build: countBy((inp) => list(inp.lib, "mindful").map((m) => ({ date: m.date, n: m.minutes, k: "mindful", id: m.id, title: m.kind || "Session", value: m.minutes }))) },
};
export const DEPT_ORDER = ["time", "health", "mind", "people", "wealth", "travel", "lifestyle", "goals"];

/* ── periods ── */
const monthStart = (k) => `${k.slice(0, 7)}-01`;
const addMonths = (k, n) => { const [y, m] = k.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 10); };
const lastDayOf = (k) => addDays(addMonths(monthStart(k), 1), -1);
/**
 * The period and what it's compared with. kind: week|month|quarter|year|custom|life; vs: prev|year (same period a year before).
 * → { cur: { a, b, label }, prev: { a, b, label } | null }. Periods end today at the latest; the comparison covers the same number of days.
 */
export function periodsFor(kind, today, { a = null, b = null, vs = "prev", name = "" } = {}) {
  let A, B, label;
  if (kind === "week") { A = addDays(today, -((weekdayOf(today) + 6) % 7)); B = addDays(A, 6); label = "This week"; }
  else if (kind === "month") { A = monthStart(today); B = lastDayOf(today); label = "This month"; }
  else if (kind === "quarter") { const m = Number(today.slice(5, 7)); A = `${today.slice(0, 4)}-${String(m - ((m - 1) % 3)).padStart(2, "0")}-01`; B = addDays(addMonths(A, 3), -1); label = "This quarter"; }
  else if (kind === "year") { A = `${today.slice(0, 4)}-01-01`; B = `${today.slice(0, 4)}-12-31`; label = "This year"; }
  else { A = a || addDays(today, -29); B = b || today; label = name || (kind === "life" ? "Life period" : "Custom range"); }
  const endB = B > today ? today : B;
  const len = daysBetween(A, endB);
  let prev = null;
  if (vs === "year") prev = { a: addDays(A, -365 - (isLeapSpan(A) ? 1 : 0)), b: addDays(endB, -365 - (isLeapSpan(A) ? 1 : 0)), label: "Same time a year before" };
  else if (vs === "prev") {
    if (kind === "month") { const pa = addMonths(A, -1); prev = { a: pa, b: addDays(pa, Math.min(len, daysBetween(pa, lastDayOf(pa)))), label: "Last month, same days" }; }
    else if (kind === "quarter") { const pa = addMonths(A, -3); prev = { a: pa, b: addDays(pa, len), label: "Last quarter, same days" }; }
    else if (kind === "year") { const pa = `${Number(A.slice(0, 4)) - 1}-01-01`; prev = { a: pa, b: addDays(pa, len), label: "Last year, same days" }; }
    else { prev = { a: addDays(A, -(len + 1)), b: addDays(A, -1), label: kind === "week" ? "Last week, same days" : "The days before" }; }
  }
  return { cur: { a: A, b: endB, label, full: B }, prev };
}
function isLeapSpan(k) { const y = Number(k.slice(0, 4)); const leap = (x) => (x % 4 === 0 && x % 100 !== 0) || x % 400 === 0; return k.slice(5) > "02-28" ? leap(y) : leap(y - 1); }

/* ── summaries, buckets, comparisons ── */
/** A metric over a range: total (sum) or average (avg), days with data, coverage. */
export function summarize(metricId, input, a, b) {
  const m = METRICS[metricId]; if (!m) return null;
  const s = m.build(input, a, b);
  const vals = daysIn(a, b).map((k) => s.byDay[k]);
  const known = vals.filter((v) => v != null);
  const total = known.reduce((x, v) => x + v, 0);
  return { id: metricId, m, byDay: s.byDay, recs: s.recs, days: vals.length, known: known.length, coverage: vals.length ? known.length / vals.length : 0,
    value: !known.length ? null : m.agg === "avg" ? round1(total / known.length) : round1(total), perDay: known.length ? round1(total / known.length) : null };
}
/** Group days into buckets (day|week|month) with a value and coverage each (null when the bucket has no data). */
export function buckets(sum, a, b, grain = "auto") {
  const days = daysIn(a, b);
  const g = grain === "auto" ? (days.length <= 31 ? "day" : days.length <= 120 ? "week" : "month") : grain;
  const keyOf = (k) => (g === "day" ? k : g === "week" ? addDays(k, -((weekdayOf(k) + 6) % 7)) : monthStart(k));
  const by = new Map();
  for (const k of days) { const bk = keyOf(k); const x = by.get(bk) || { key: bk, vals: [], days: 0 }; x.days += 1; if (sum.byDay[k] != null) x.vals.push(sum.byDay[k]); by.set(bk, x); }
  return { grain: g, list: [...by.values()].map((x) => ({ key: x.key, days: x.days, known: x.vals.length, value: !x.vals.length ? null : sum.m.agg === "avg" ? round1(x.vals.reduce((p, v) => p + v, 0) / x.vals.length) : round1(x.vals.reduce((p, v) => p + v, 0)) })) };
}
/**
 * This period against the other. comparable only when both have data on at least half their days; otherwise it says so.
 * Sums are compared per recorded day when coverage differs, so a half-recorded week isn't "down 50%".
 */
export function compare(metricId, input, periods) {
  const c = summarize(metricId, input, periods.cur.a, periods.cur.b);
  const p = periods.prev ? summarize(metricId, input, periods.prev.a, periods.prev.b) : null;
  if (!c) return null;
  if (!p) return { cur: c, prev: null, comparable: false, why: "Nothing to compare with." };
  if (c.coverage < 0.5 || p.coverage < 0.5 || c.value == null || p.value == null) return { cur: c, prev: p, comparable: false, why: c.value == null || p.value == null ? "One of the periods has no data." : "Too few days with data to compare fairly." };
  const basis = c.m.agg === "sum" && Math.abs(c.coverage - p.coverage) > 0.15 ? "per recorded day" : c.m.agg === "avg" ? "average" : "total";
  const cv = basis === "per recorded day" ? c.perDay : c.value, pv = basis === "per recorded day" ? p.perDay : p.value;
  const delta = round1(cv - pv);
  return { cur: c, prev: p, comparable: true, basis, delta, pct: pv ? Math.round((delta / Math.abs(pv)) * 100) : null };
}
/**
 * Two metrics on the same days, described: on days with more X, Y averaged … vs … on days with less. Needs 10 days with
 * both; says it doesn't show cause.
 */
export function sideBySide(xId, yId, input, a, b) {
  const X = summarize(xId, input, a, b), Y = summarize(yId, input, a, b);
  if (!X || !Y) return null;
  const both = daysIn(a, b).filter((k) => X.byDay[k] != null && Y.byDay[k] != null).map((k) => ({ k, x: X.byDay[k], y: Y.byDay[k] }));
  const note = "Side by side only: this doesn't show that one causes the other.";
  if (both.length < 10) return { n: both.length, enough: false, note, why: `Only ${both.length} day${both.length === 1 ? " has" : "s have"} both; at least 10 are needed.` };
  const xs = both.map((d) => d.x).sort((p, q) => p - q), med = xs[Math.floor(xs.length / 2)];
  const hi = both.filter((d) => d.x > med), lo = both.filter((d) => d.x <= med);
  if (!hi.length || !lo.length) return { n: both.length, enough: false, note, why: `${X.m.label} hardly changed over these days.` };
  const avg = (arr) => round1(arr.reduce((p, d) => p + d.y, 0) / arr.length);
  return { n: both.length, enough: true, note, median: med, high: { days: hi.length, y: avg(hi) }, low: { days: lo.length, y: avg(lo) }, x: X.m, y: Y.m };
}
/** A calendar heatmap: weeks (Monday first) × 7 days with values, for the range. */
export function heatmap(sum, a, b) {
  const start = addDays(a, -((weekdayOf(a) + 6) % 7));
  const weeks = [];
  for (let w = start; w <= b; w = addDays(w, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => { const k = addDays(w, i); return k < a || k > b ? null : { k, v: sum.byDay[k] ?? null }; }));
  const vals = Object.values(sum.byDay).filter((v) => v != null && v > 0).sort((p, q) => p - q);
  const q = (f) => vals.length ? vals[Math.min(vals.length - 1, Math.floor(f * vals.length))] : 0;
  return { weeks, levels: [q(0.25), q(0.5), q(0.75)], max: vals.at(-1) || 0 };
}
/** How values spread (days with data only): bins with counts. */
export function distribution(sum, bins = 8) {
  const vals = Object.values(sum.byDay).filter((v) => v != null);
  if (!vals.length) return { bins: [], n: 0 };
  const lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) return { bins: [{ from: lo, to: hi, n: vals.length }], n: vals.length };
  const w = (hi - lo) / bins;
  const out = Array.from({ length: bins }, (_, i) => ({ from: round1(lo + i * w), to: round1(lo + (i + 1) * w), n: 0 }));
  for (const v of vals) out[Math.min(bins - 1, Math.floor((v - lo) / w))].n += 1;
  return { bins: out, n: vals.length };
}
/** A saved report, cleaned (only known metrics, a known range kind, at most 6 metrics). */
export function cleanReport(r = {}) {
  const kinds = ["week", "month", "quarter", "year", "custom", "life"], vizs = ["trend", "bars", "heatmap", "distribution"];
  const metrics = [...new Set((Array.isArray(r.metrics) ? r.metrics : []).filter((id) => METRICS[id]))].slice(0, 6);
  if (!metrics.length) return null;
  const k = /^\d{4}-\d{2}-\d{2}$/;
  return { id: String(r.id || "").slice(0, 40) || `rp${Date.now().toString(36)}`, name: String(r.name || "Report").slice(0, 80), metrics, kind: kinds.includes(r.kind) ? r.kind : "month", vs: r.vs === "year" ? "year" : r.vs === "none" ? "none" : "prev",
    a: k.test(r.a || "") ? r.a : null, b: k.test(r.b || "") ? r.b : null, viz: vizs.includes(r.viz) ? r.viz : "trend", grain: ["auto", "day", "week", "month"].includes(r.grain) ? r.grain : "auto",
    every: ["weekly", "monthly"].includes(r.every) ? r.every : "" }; // Sprint 11: a notification when the week or month it covers is over
}

/* ── Sprint 11 §20: reports you can export, print, share and have on a schedule ── */

/** Metrics built from a private group: left out of a shared copy unless you include them. */
export const METRIC_GROUP = { "money.spent": "finance", "social.moments": "relationships", "travel.away": "travel" };
export const shareableMetrics = (ids, includePrivate = false) => ids.filter((id) => METRICS[id] && (includePrivate || !METRIC_GROUP[id]));

export const csvCell = (v) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`; // a spreadsheet never runs a cell as a formula
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** One row a day, one column per metric. A day with no data is an empty cell, never 0. */
export function reportCSV(ids, input, a, b) {
  const sums = ids.filter((id) => METRICS[id]).map((id) => summarize(id, input, a, b));
  const unitOf = (u) => (u === "money" ? input.cur || "money" : u);
  const head = ["date", ...sums.map((s) => `${s.m.label} (${unitOf(s.m.unit)})`)];
  const rows = daysIn(a, b).map((k) => [k, ...sums.map((s) => s.byDay[k] ?? null)]);
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
/** The figures a report shows, one row per metric: this period, how much of it has data, and the comparison. */
export function reportSummary(ids, input, periods) {
  return ids.filter((id) => METRICS[id]).map((id) => {
    const c = compare(id, input, periods);
    return { id, label: c.cur.m.label, unit: c.cur.m.unit, agg: c.cur.m.agg, group: METRIC_GROUP[id] || null, value: c.cur.value, known: c.cur.known, days: c.cur.days,
      comparable: c.comparable, delta: c.comparable ? c.delta : null, pct: c.comparable ? c.pct : null, basis: c.basis || null, why: c.comparable ? null : c.why };
  });
}
/** When a recurring report is due, and the period it covers: the week (Mon–Sun) or month just finished. */
export function reportDue(every, today) {
  if (every === "weekly" && weekdayOf(today) === 1) return { a: addDays(today, -7), b: addDays(today, -1) };
  if (every === "monthly" && today.slice(8) === "01") { const b = addDays(today, -1); return { a: `${b.slice(0, 7)}-01`, b }; }
  return null;
}
