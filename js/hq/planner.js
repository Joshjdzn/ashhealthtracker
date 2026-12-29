/* ──────────────────────────────────────────────────────────────────────────
   The daily planning assistant: what a day holds and what could fit, from
   your calendar, task estimates and time log. Pure and explainable: every
   observation says what it's based on, and nothing here moves, books or
   changes anything (the page offers a button; you press it).

   The words keep their meaning everywhere:
     scheduled   time with events on the calendar (planned)
     available   work hours with nothing scheduled
     estimated   what your task estimates add up to (your guess, not a fact)
     recorded    time entries in the time log (what happened)
     unrecorded  work hours already past today with nothing recorded
   Scheduled time is never counted as time spent.
   ────────────────────────────────────────────────────────────────────────── */
import { eventsOn, freeWindows, conflictsOn, entryMinutes, localKey, blocksOn, isAction, timeTotals } from "./time.js";
import { addDays, toMin, fromMin, weekdayOf, daysBetween } from "./recur.js";

const PRI = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };
const sum = (l, f) => l.reduce((n, x) => n + (f(x) || 0), 0);

/** Open windows in work hours on day k (min 15 minutes), clipped to after `nowMin` on today. */
function openOn(events, k, hqTime, nowMin = null) {
  const w = freeWindows(events, k, hqTime.workStart, hqTime.workEnd, 15);
  return nowMin == null ? w : w.map((x) => ({ s: Math.max(x.s, nowMin), f: x.f })).filter((x) => x.f - x.s >= 15);
}
const isWorkday = (hqTime, k, plan) => hqTime.workDays.includes(weekdayOf(k)) && !plan?.off;

/**
 * day: the date to plan; today and nowMin (minutes into today) make "today"
 * count only what's still ahead. plans: { [date]: plan record } for days off.
 */
export function planDay({ events = [], tasks = [], entries = [], hqTime, categories = [], plans = {}, day, today, nowMin = null }) {
  const plan = plans[day];
  const workday = isWorkday(hqTime, day, plan);
  const ws = toMin(hqTime.workStart), we = toMin(hqTime.workEnd);
  const isToday = day === today;
  const ahead = isToday && nowMin != null ? Math.max(ws, Math.min(we, nowMin)) : null;

  // scheduled: events touching work hours (planned, not spent)
  const timed = eventsOn(events, day).filter((o) => !o.allDay && o.date === day);
  const scheduled = workday ? sum(timed, (o) => Math.max(0, Math.min(we, o.finish) - Math.max(ws, o.start))) : 0;
  const windows = workday ? openOn(events, day, hqTime, ahead) : [];
  const available = sum(windows, (w) => w.f - w.s);
  const focusWindows = windows.filter((w) => w.f - w.s >= 60);

  // the tasks the day is answerable for: due that day (and overdue, if it's today), actions only
  const due = tasks.filter((t) => isAction(t) && t.due && (t.due === day || (isToday && t.due < day)))
    .sort((a, b) => (PRI[a.priority] ?? 4) - (PRI[b.priority] ?? 4) || (a.due || "").localeCompare(b.due || ""));
  const estimated = sum(due, (t) => t.estimateMin);
  const unestimated = due.filter((t) => !t.estimateMin).length;

  // recorded: what the time log says for that day
  const rec = entries.filter((e) => !e.archived && !e.isBreak && localKey(e.start) === day);
  const recorded = sum(rec, (e) => entryMinutes(e));
  let unrecorded = null;
  if (isToday && workday && nowMin != null && nowMin > ws) {
    const past = Math.min(nowMin, we) - ws;
    unrecorded = Math.max(0, past - Math.min(past, recorded));
  }

  // what could fit: estimated tasks placed in order into the open windows (a suggestion, not a booking)
  const fits = [];
  const room = windows.map((w) => ({ ...w, left: w.f - w.s, at: w.s }));
  for (const t of due.filter((x) => x.estimateMin && !x.scheduledFor)) {
    const w = room.find((r) => r.left >= t.estimateMin);
    if (!w) continue;
    fits.push({ task: t, s: w.at, f: w.at + t.estimateMin });
    w.at += t.estimateMin; w.left -= t.estimateMin;
  }

  const notes = [];
  const add = (kind, text, basis, extra = {}) => notes.push({ kind, text, basis, ...extra });

  // conflicts and missing buffers
  for (const c of conflictsOn(events, day)) add("conflict", `“${c.a.ev.title}” and “${c.b.ev.title}” overlap by ${c.minutes} min.`, "calendar events");
  const sorted = timed.filter((o) => o.ev.status !== "tentative").sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1], b = sorted[i];
    if (b.start >= a.finish && b.start - a.finish < 5 && a.finish - a.start >= 30 && b.finish - b.start >= 30) add("buffer", `No break between “${a.ev.title}” and “${b.ev.title}” at ${fromMin(a.finish)}.`, "calendar events");
  }

  // load against open time
  if (workday && estimated && estimated > available) add("over", `Task estimates (${estimated} min) are more than the open time left (${available} min). Something may need to move or wait.`, "your estimates and calendar");
  if (unestimated) add("estimate", `${unestimated} task${unestimated === 1 ? "" : "s"} due ${isToday ? "now" : "that day"} ${unestimated === 1 ? "has" : "have"} no estimate, so ${unestimated === 1 ? "it isn't" : "they aren't"} in the numbers.`, "your tasks");
  if (workday && focusWindows.length) add("focus", `${focusWindows.length === 1 ? "One window" : `${focusWindows.length} windows`} of an hour or more for focused work: ${focusWindows.map((w) => `${fromMin(w.s)}–${fromMin(w.f)}`).join(", ")}.`, "open time in work hours");
  else if (workday && windows.length) add("focus", "No open hour for focused work; the open time is in short gaps.", "open time in work hours");
  const blocks = blocksOn(hqTime, day, plan).filter((b) => b.kind === "focus");
  for (const b of blocks) {
    const hit = timed.find((o) => o.start < b.f && o.finish > b.s);
    if (hit) add("block", `Your “${b.label}” block (${b.start}–${b.end}) has “${hit.ev.title}” in it.`, "time-block template and calendar");
  }

  // batching: several short tasks together
  const short = due.filter((t) => t.estimateMin && t.estimateMin <= 15);
  if (short.length >= 3) add("batch", `${short.length} short tasks (15 min or less) could be done in one sitting: ${short.slice(0, 4).map((t) => `“${t.title}”`).join(", ")}${short.length > 4 ? "…" : ""}.`, "your estimates");

  return { day, workday, off: plan?.off || "", scheduled, available, estimated, unestimated, recorded, unrecorded, windows, focusWindows, due, fits, notes };
}

/**
 * Deadlines at risk over the next `days`: for each day, the estimates due by
 * then against the open time between now and then. Only tasks with estimates
 * count; the rest are mentioned, not guessed.
 */
export function deadlineRisk({ events = [], tasks = [], hqTime, plans = {}, today, nowMin = null, days = 7 }) {
  const open = tasks.filter((t) => isAction(t) && t.due && t.due >= today && t.due <= addDays(today, days - 1) && t.estimateMin && !t.scheduledFor)
    .sort((a, b) => a.due.localeCompare(b.due));
  const out = [];
  let freeSoFar = 0, needSoFar = 0;
  for (let i = 0; i < days; i++) {
    const k = addDays(today, i);
    if (isWorkday(hqTime, k, plans[k])) freeSoFar += sum(openOn(events, k, hqTime, k === today ? nowMin : null), (w) => w.f - w.s);
    const dueNow = open.filter((t) => t.due === k);
    needSoFar += sum(dueNow, (t) => t.estimateMin);
    if (dueNow.length && needSoFar > freeSoFar) out.push({ day: k, tasks: dueNow, need: needSoFar, free: freeSoFar, short: needSoFar - freeSoFar });
  }
  return out;
}

/**
 * Work and personal time, recorded, over the last `days` (to today):
 * an observation, never a judgment. Null when there isn't enough recorded to say.
 */
export function workLifeBalance({ entries = [], categories = [], today, days = 7 }) {
  const t = timeTotals(entries, categories, addDays(today, -(days - 1)), today);
  if (t.n < 5) return null;
  const work = t.byGroup.work || 0, personal = (t.byGroup.personal || 0) + (t.byGroup.health || 0) + (t.byGroup.growth || 0);
  return { work, personal, unclassified: t.unclassified, total: t.total, days, daysRecorded: Object.keys(t.byDay).length };
}

/** Days until a date (for wording). */
export const daysUntil = (today, k) => daysBetween(today, k);
