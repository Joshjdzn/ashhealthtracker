/* ──────────────────────────────────────────────────────────────────────────
   Time: the arithmetic behind the calendar, tasks, the time log, planning
   and leverage. Pure functions of records and dates — shared by the page,
   the server's reminders and the tests.

   Scheduled time and recorded time are never mixed up: an event or a time
   block says what was planned; only time entries say what happened.
   ────────────────────────────────────────────────────────────────────────── */
import { occurrences, addDays, daysBetween, weekdayOf, toMin, fromMin, isKey, nextAfter, dayKey } from "./recur.js";

/* ── events ────────────────────────────────────────────────────────────── */

/**
 * Minutes between the event's own time zone and this device's on a date,
 * so an event entered in another zone shows at the right local time.
 */
export function tzShift(tz, key, here = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  if (!tz || tz === here) return 0;
  try {
    const at = new Date(`${key}T12:00:00Z`);
    const off = (zone) => {
      const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(at).map((x) => [x.type, x.value]));
      return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - at.getTime()) / 60000;
    };
    return off(here) - off(tz);
  } catch { return 0; }
}

/**
 * Every occurrence of every event between a and b (inclusive):
 * [{ id, ev, date, end, start: minutes|null, finish: minutes|null, allDay, multi }]
 * sorted by date then start. Cancelled events are left out.
 */
export function eventsBetween(events, a, b) {
  const out = [];
  for (const ev of events || []) {
    if (ev.archived || ev.status === "cancelled" || !isKey(ev.start)) continue;
    // a one-off event outside the window is ruled out by comparing dates as text, before any date arithmetic
    // (Sprint 09: with thousands of events this check is most of the work on every draw)
    if (!ev.recur && (ev.start > b || (ev.end && ev.end > ev.start ? ev.end : ev.start) < a)) continue;
    const span = ev.end && ev.end > ev.start ? daysBetween(ev.start, ev.end) : 0;
    // a multi-day event that started before `a` still shows
    for (const date of occurrences(ev.recur, ev.start, addDays(a, -span), b)) {
      const shift = ev.allDay ? 0 : tzShift(ev.tz, date);
      const s = ev.allDay || !ev.startTime ? null : toMin(ev.startTime) + shift;
      let f = ev.allDay || !ev.endTime ? null : toMin(ev.endTime) + shift;
      if (s != null && (f == null || f <= s)) f = s + 60;
      const end = addDays(date, span);
      out.push({ id: `${ev.id}@${date}`, ev, date, end, start: s, finish: f, allDay: !!ev.allDay || s == null, multi: span > 0 });
    }
  }
  return out.sort((x, y) => x.date.localeCompare(y.date) || (x.start ?? -1) - (y.start ?? -1));
}

/** Occurrences that touch day k (multi-day events included). */
export const eventsOn = (events, k) => eventsBetween(events, k, k).filter((o) => o.date <= k && o.end >= k);

/* ── one occurrence of a repeating event ───────────────────────────────── */

const SERIES_ONLY = ["id", "recur", "createdAt", "updatedAt", "extId", "of", "ofDate"];
/**
 * Change one occurrence on its own: the series leaves `date` out, and a
 * one-off event takes its place (with `patch` applied: a new time, a new
 * title…). Returns { series, single } — neither is saved here.
 */
export function detachOccurrence(series, date, patch = {}) {
  const span = series.end && series.end > series.start ? daysBetween(series.start, series.end) : 0;
  const single = Object.fromEntries(Object.entries(series).filter(([k]) => !SERIES_ONLY.includes(k)));
  Object.assign(single, { start: date, end: span ? addDays(date, span) : undefined, of: series.id, ofDate: date }, patch);
  const skip = [...new Set([...(series.recur?.skip || []), date])].sort();
  return { series: { ...series, recur: { ...series.recur, skip } }, single };
}
/** Leave one occurrence out of a series (it never happened, or it's cancelled this once). */
export function skipOccurrence(series, date) {
  return { ...series, recur: { ...series.recur, skip: [...new Set([...(series.recur?.skip || []), date])].sort() } };
}
/** Move a whole series by `days` and/or to new times (the rule moves with its first date). */
export function shiftSeries(series, days = 0, startTime, endTime) {
  const span = series.end && series.end > series.start ? daysBetween(series.start, series.end) : 0;
  const start = addDays(series.start, days);
  const recur = series.recur?.freq === "weekly" && series.recur.days?.length && days
    ? { ...series.recur, days: [...new Set(series.recur.days.map((d) => (((d + days) % 7) + 7) % 7))].sort() } : series.recur;
  return { ...series, start, end: span ? addDays(start, span) : series.end, recur, ...(startTime ? { startTime } : {}), ...(endTime ? { endTime } : {}) };
}

/** Timed events that overlap another on day k: [{ a, b, minutes }] (all-day and cancelled ones aside). */
export function conflictsOn(events, k) {
  const timed = eventsOn(events, k).filter((o) => !o.allDay && o.date === k && o.ev.status !== "tentative");
  const out = [];
  for (let i = 0; i < timed.length; i++) for (let j = i + 1; j < timed.length; j++) {
    const a = timed[i], b = timed[j];
    const m = Math.min(a.finish, b.finish) - Math.max(a.start, b.start);
    if (m > 0) out.push({ a, b, minutes: m });
  }
  return out;
}

/* ── tasks ─────────────────────────────────────────────────────────────── */

export const isOpen = (t) => t && !t.archived && t.status === "open";
export const isAction = (t) => isOpen(t) && t.type !== "idea";

/** Tasks sorted into the lists the page shows. Ideas never go overdue. */
export function taskBuckets(tasks, today) {
  const open = (tasks || []).filter(isOpen);
  const actions = open.filter((t) => t.type !== "idea");
  const pr = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };
  const sort = (l) => l.sort((x, y) => (x.due || "9999").localeCompare(y.due || "9999") || (pr[x.priority] ?? 4) - (pr[y.priority] ?? 4) || (x.dueTime || "99").localeCompare(y.dueTime || "99"));
  return {
    inbox: sort(actions.filter((t) => !t.due && !t.scheduledFor)),
    today: sort(actions.filter((t) => t.due === today || (t.scheduledFor || "").slice(0, 10) === today)),
    overdue: sort(actions.filter((t) => t.due && t.due < today)),
    upcoming: sort(actions.filter((t) => t.due && t.due > today)),
    scheduled: sort(actions.filter((t) => t.scheduledFor)),
    ideas: open.filter((t) => t.type === "idea").sort((x, y) => y.createdAt.localeCompare(x.createdAt)),
    done: (tasks || []).filter((t) => !t.archived && t.status === "done").sort((x, y) => (y.completedAt || "").localeCompare(x.completedAt || "")),
    cancelled: (tasks || []).filter((t) => !t.archived && t.status === "cancelled"),
    archived: (tasks || []).filter((t) => t.archived),
  };
}

/**
 * Completing a task: it's marked done; a repeating one also makes its next
 * occurrence (a fixed schedule continues from its due date; "after it's
 * done" counts from today). Returns { done, next }.
 */
export function completeTask(t, today, nowIso = new Date().toISOString()) {
  const done = { ...t, status: "done", completedAt: nowIso };
  if (!t.recur) return { done, next: null };
  let due = null;
  if (t.recur.freq === "every" && t.recur.after) due = addDays(today, t.recur.interval || 1);
  else due = nextAfter(t.recur, t.due || today, t.due && t.due > today ? t.due : today) || null;
  if (t.recur.until && due && due > t.recur.until) return { done, next: null };
  const { id, createdAt, updatedAt, completedAt, ...rest } = t;
  const next = { ...rest, status: "open", due, subtasks: (t.subtasks || []).map((s) => ({ ...s, done: false })) };
  delete next.completedAt;
  return { done: { ...done, recur: undefined, recurredTo: true }, next };
}

/* ── time entries ──────────────────────────────────────────────────────── */

/** An entry's minutes (a running one counts up to now). */
export function entryMinutes(e, now = Date.now()) {
  const s = Date.parse(e.start), f = e.end ? Date.parse(e.end) : now;
  return Number.isFinite(s) && Number.isFinite(f) && f > s ? (f - s) / 60000 : 0;
}
/** The calendar date an instant falls on (where it sits on the calendar). Totals use dayKey: the day you lived, which runs to your day-start hour. */
export const localKey = (isoStr) => { const d = new Date(isoStr); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const running = (entries) => (entries || []).find((e) => !e.end && !e.archived) || null;

/**
 * Recorded time between a and b (local dates, inclusive):
 * { total, byCat: {id: min}, byGroup: {work,…}, byDay: {key: min}, focus, breaks, unclassified, n }
 * Breaks are counted apart and left out of the total.
 */
export function timeTotals(entries, cats, a, b, now = Date.now()) {
  const group = Object.fromEntries((cats || []).map((c) => [c.id, c.group]));
  const out = { total: 0, byCat: {}, byGroup: {}, byDay: {}, focus: 0, breaks: 0, unclassified: 0, n: 0 };
  for (const e of entries || []) {
    if (e.archived) continue;
    const k = dayKey(e.start);
    if (k < a || k > b) continue;
    const m = entryMinutes(e, now);
    if (e.isBreak) { out.breaks += m; continue; }
    out.n += 1;
    out.total += m;
    out.byDay[k] = (out.byDay[k] || 0) + m;
    if (e.focus) out.focus += m;
    if (!e.category || !group[e.category]) { out.unclassified += m; continue; }
    out.byCat[e.category] = (out.byCat[e.category] || 0) + m;
    out.byGroup[group[e.category]] = (out.byGroup[group[e.category]] || 0) + m;
  }
  return out;
}

/** Ids of entries that overlap another entry (a double-counted stretch of time). */
export function entryOverlaps(entries, now = Date.now()) {
  const list = (entries || []).filter((e) => !e.archived && !e.isBreak).map((e) => ({ id: e.id, s: Date.parse(e.start), f: e.end ? Date.parse(e.end) : now })).filter((x) => x.f > x.s).sort((a, b) => a.s - b.s);
  const out = new Set();
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length && list[j].s < list[i].f; j++) { out.add(list[i].id); out.add(list[j].id); }
  return out;
}

/**
 * Calendar events on day k that have ended (by nowMin, if k is today) and that
 * no time entry covers: offered to be recorded, never recorded by themselves.
 * Scheduled isn't spent: you confirm each one.
 */
export function unrecordedEvents(events, entries, k, nowMin = null, today = k) {
  const dayEntries = (entries || []).filter((e) => !e.archived && localKey(e.start) === k);
  const toMinutes = (iso) => { const d = new Date(iso); return d.getHours() * 60 + d.getMinutes(); };
  return eventsOn(events, k).filter((o) => !o.allDay && o.date === k && o.ev.status !== "tentative" && (k < today || (nowMin != null && o.finish <= nowMin)))
    .filter((o) => !dayEntries.some((e) => e.eventId === o.ev.id || (toMinutes(e.start) < o.finish && (e.end ? toMinutes(e.end) : 1440) > o.start)));
}

/** Tasks finished between a and b with an estimate and time recorded against them: { task, estimate, recorded }. */
export function estimateVsRecorded(tasks, entries, a, b) {
  const byTask = {};
  for (const e of entries || []) if (!e.archived && e.taskId) byTask[e.taskId] = (byTask[e.taskId] || 0) + entryMinutes(e);
  return (tasks || []).filter((t) => t.status === "done" && t.completedAt && dayKey(t.completedAt) >= a && dayKey(t.completedAt) <= b && t.estimateMin && byTask[t.id])
    .map((t) => ({ task: t, estimate: t.estimateMin, recorded: Math.round(byTask[t.id]) }));
}

/* ── planned time ──────────────────────────────────────────────────────── */

/** Your time-block template for a day, unless the day is marked off (travel, holiday, rest…). */
export function blocksOn(hqTime, k, plan) {
  if (plan?.off) return [];
  const wd = weekdayOf(k);
  return (hqTime?.blocks || []).filter((b) => b.days.includes(wd)).map((b) => ({ ...b, s: toMin(b.start), f: toMin(b.end) }));
}

/** Minutes of planned events on day k, by category name (all-day events aren't time). */
export function plannedMinutes(events, k) {
  const out = { total: 0, byCat: {} };
  for (const o of eventsOn(events, k)) {
    if (o.allDay || o.start == null || o.date !== k) continue;
    const m = Math.max(0, Math.min(1440, o.finish) - Math.max(0, o.start));
    out.total += m;
    const c = o.ev.category || "Uncategorised";
    out.byCat[c] = (out.byCat[c] || 0) + m;
  }
  return out;
}

/**
 * The open windows in a working day: work hours minus timed events.
 * [{ s, f }] in minutes, each at least `min` long.
 */
export function freeWindows(events, k, startHHMM, endHHMM, min = 30) {
  const ws = toMin(startHHMM), we = toMin(endHHMM);
  if (ws == null || we == null || we <= ws) return [];
  const busy = eventsOn(events, k).filter((o) => !o.allDay && o.start != null).map((o) => [Math.max(ws, o.start), Math.min(we, o.finish)]).filter(([s, f]) => f > s).sort((x, y) => x[0] - y[0]);
  const out = [];
  let cur = ws;
  for (const [s, f] of busy) { if (s - cur >= min) out.push({ s: cur, f: s }); cur = Math.max(cur, f); }
  if (we - cur >= min) out.push({ s: cur, f: we });
  return out;
}

/* ── leverage ──────────────────────────────────────────────────────────── */

const WEEKS_PER_MONTH = 52 / 12;
/**
 * The time an opportunity takes, and could give back — estimates from your
 * own numbers. { weekly, monthly, yearly (minutes), cost: { monthly, yearly, once } }
 */
export function leverageMath(l) {
  const weekly = l.oneTime ? 0 : (l.perWeek || 0) * (l.minutes || 0);
  return {
    weekly, monthly: weekly * WEEKS_PER_MONTH, yearly: weekly * 52, once: l.oneTime ? l.minutes || 0 : 0,
    cost: { monthly: l.costMonthly || 0, yearly: (l.costMonthly || 0) * 12, once: l.costOnce || 0 },
    perHour: weekly > 0 && l.costMonthly ? l.costMonthly / ((weekly * WEEKS_PER_MONTH) / 60) : null,
  };
}
/** Time already reclaimed (done) and still on the table (ideas, evaluating, in progress). */
export function leverageTotals(list) {
  const out = { reclaimed: 0, potential: 0, inProgress: 0, n: 0 };
  for (const l of list || []) {
    if (l.archived) continue;
    out.n += 1;
    const w = leverageMath(l).weekly;
    if (l.status === "done") out.reclaimed += w;
    else if (l.status === "in-progress") out.inProgress += w;
    else if (l.status !== "kept") out.potential += w;
  }
  return out;
}

/**
 * Recorded hours by leverage class (each category's `cls`), week by week for
 * `weeks` weeks ending with the week of `today` (weeks start Monday):
 * [{ a, byClass: {cls: min}, total, unclassed }]. Recorded time only.
 */
export function hoursByClass(entries, cats, today, weeks = 8) {
  const cls = Object.fromEntries((cats || []).map((c) => [c.id, c.cls || null]));
  const ws = addDays(today, -((weekdayOf(today) + 6) % 7));
  const out = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const a = addDays(ws, -7 * i), b = addDays(a, 6);
    const w = { a, byClass: {}, total: 0, unclassed: 0 };
    for (const e of entries || []) {
      if (e.archived || e.isBreak) continue;
      const k = dayKey(e.start);
      if (k < a || k > b) continue;
      const m = entryMinutes(e);
      w.total += m;
      const c = cls[e.category];
      if (c) w.byClass[c] = (w.byClass[c] || 0) + m; else w.unclassed += m;
    }
    out.push(w);
  }
  return out;
}

/**
 * Recorded and focus minutes per week (Monday starts), oldest first, for the
 * weekly chart. A week with no entries at all is null, not 0: nothing was
 * recorded, which says nothing about how the week was spent. Breaks are left
 * out; a running timer counts up to now. Weeks after today aren't listed.
 */
export function weeklyHours(entries, today, weeks = 12, now = Date.now()) {
  const ws = addDays(today, -((weekdayOf(today) + 6) % 7));
  const out = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const a = addDays(ws, -7 * i), b = addDays(a, 6);
    let total = 0, focus = 0, n = 0;
    for (const e of entries || []) {
      if (e.archived || e.isBreak) continue;
      const k = dayKey(e.start);
      if (k < a || k > b) continue;
      const m = entryMinutes(e, now);
      n += 1; total += m;
      if (e.focus) focus += m;
    }
    out.push({ a, n, total: n ? total : null, focus: n ? focus : null, partial: b > today });
  }
  return out;
}

export { toMin, fromMin, addDays, weekdayOf, daysBetween };
