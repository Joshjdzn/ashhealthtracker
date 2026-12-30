/* ──────────────────────────────────────────────────────────────────────────
   Goals and habits. A goal's progress comes from its milestones, numbers you
   log, or a number another department already keeps (weight, reading,
   savings…) — so nothing is entered twice. A habit can read existing data
   too: reading minutes, workouts, a complete grooming routine, focus time.

   Rest is not failure: optional and paused habits never count against you,
   days before a habit started aren't counted, and a weekly target is judged
   on the week, not each day.
   ────────────────────────────────────────────────────────────────────────── */
import { addDays, weekdayOf, daysBetween } from "./recur.js";

/* ── linked numbers ────────────────────────────────────────────────────── */

/**
 * What another department says for a habit on day k (null = no data).
 * src: { days (resolved health days), library, readingDay(k), groomComplete(k), hydration(k) }
 */
export function linkedValue(link, k, src) {
  const d = src.days?.[k];
  switch (link) {
    case "reading": return src.readingMinutes?.(k) ?? null;
    case "workout": return d ? ((d.workouts?.length || 0) + (d.workout ? 1 : 0) > 0 ? 1 : 0) : null;
    case "grooming": return src.groomComplete?.(k) ?? null;
    case "focus": return src.focusMinutes?.(k) ?? null;
    case "meditation": { const m = (src.library?.mindfuls || []).filter((s) => !s.archived && s.date === k).reduce((n, s) => n + s.minutes, 0); return m || null; }
    case "journal": return (src.library?.journals || []).some((j) => !j.archived && !j.draft && j.date === k) ? 1 : null;
    case "steps": return d?.steps ?? null;
    case "water": return src.waterMl?.(k) ?? null;
    case "sleep": return src.sleepHours?.(k) ?? null;
    default: return null;
  }
}

/** A habit's value on day k: its link if it has one, else what you logged. */
export function habitValue(h, k, src) {
  if (h.link) return linkedValue(h.link, k, src);
  const v = h.log?.[k];
  return v == null ? null : v;
}
/** Did the day meet the habit? (true / false / null = no data). */
export function habitMet(h, k, src) {
  const v = habitValue(h, k, src);
  if (v == null) return null;
  if (h.kind === "check") return v > 0;
  return v >= (h.target || 1);
}
/** Is a day one the habit asks for? (flexible weekly/monthly targets ask for no particular day). */
export function habitScheduled(h, k) {
  if (h.start && k < h.start) return false;
  if (h.freq === "weekdays") return (h.days || []).map(Number).includes(weekdayOf(k));
  return h.freq === "daily";
}

/**
 * How a habit is going: this week (for times-a-week habits), the last 28
 * days, and the current run of met days/weeks. Optional and paused habits
 * report what happened but aren't given a rate.
 */
export function habitStatus(h, today, src, weekStartDay = 1) {
  const metToday = habitMet(h, today, src);
  const ws = addDays(today, -((weekdayOf(today) - weekStartDay + 7) % 7));
  const weekDays = Array.from({ length: daysBetween(ws, today) + 1 }, (_, i) => addDays(ws, i));
  const weekMet = weekDays.filter((k) => habitMet(h, k, src)).length;
  let due = 0, met = 0;
  if (h.freq === "perWeek" || h.freq === "perMonth") {
    // judge whole periods: the last 4 complete weeks
    for (let w = 1; w <= 4; w++) {
      const a = addDays(ws, -7 * w);
      if (h.start && addDays(a, 6) < h.start) continue;
      const n = Array.from({ length: 7 }, (_, i) => addDays(a, i)).filter((k) => habitMet(h, k, src)).length;
      due += 1;
      if (n >= (h.freq === "perMonth" ? Math.ceil((h.times || 1) / 4.3) : h.times || 1)) met += 1;
    }
  } else {
    for (let i = 1; i <= 28; i++) {
      const k = addDays(today, -i);
      if (!habitScheduled(h, k)) continue;
      due += 1;
      if (habitMet(h, k, src)) met += 1;
    }
  }
  let run = 0;
  if (h.freq === "daily" || h.freq === "weekdays") {
    for (let i = metToday ? 0 : 1; i < 400; i++) {
      const k = addDays(today, -i);
      if (h.start && k < h.start) break;
      if (!habitScheduled(h, k)) continue;
      if (habitMet(h, k, src)) run += 1; else break;
    }
  }
  const counted = !h.optional && !h.paused;
  return {
    metToday, weekMet, weekTarget: h.freq === "perWeek" ? h.times || 1 : null,
    rate: counted && due ? met / due : null, met, due, run,
    scheduledToday: habitScheduled(h, today) || h.freq === "perWeek" || h.freq === "perMonth",
  };
}

/* ── goals ─────────────────────────────────────────────────────────────── */

/**
 * A goal's progress (frac 0–1, or null when there's nothing to measure yet).
 * src.linked(link) → current value of a linked number.
 */
export function goalProgress(g, src) {
  if (g.status === "completed") return { frac: 1, label: "Completed", current: null };
  switch (g.measure) {
    case "milestones": {
      const ms = g.milestones || [];
      if (!ms.length) return { frac: null, label: "No milestones yet", current: null };
      const done = ms.filter((m) => m.done).length;
      return { frac: done / ms.length, label: `${done} of ${ms.length} milestones`, current: done, next: ms.find((m) => !m.done) || null };
    }
    case "number": case "linked": {
      const linked = g.measure === "linked";
      const current = linked ? src.linked?.(g.link, g) ?? null : g.log?.length ? g.log[g.log.length - 1].value : g.startValue ?? null;
      if (g.targetValue == null && linked && src.linkedTarget?.(g.link) != null) g = { ...g, targetValue: src.linkedTarget(g.link) };
      if (current == null || g.targetValue == null) return { frac: null, label: current == null ? "No data yet" : `${current}${g.unit ? ` ${g.unit}` : ""}`, current };
      const u = g.unit ? ` ${g.unit}` : "";
      // Where it started: the value you gave, else the first one recorded (or the linked number on the start date).
      // A goal that counts up can start from zero; one that counts down (a debt, a weight) needs a real start.
      const first = linked ? src.linkedStart?.(g.link, g) ?? null : g.log?.length > 1 ? g.log[0].value : null;
      const start = g.startValue ?? first ?? (g.targetValue >= current ? 0 : null);
      if (start == null) return { frac: null, label: `${round(current)}${u} now, aiming for ${round(g.targetValue)}${u}`, current, target: g.targetValue, needsStart: true };
      const span = g.targetValue - start;
      const frac = span === 0 ? 1 : Math.max(0, Math.min(1, (current - start) / span));
      const down = span < 0;
      return { frac, label: down ? `${round(current)}${u} now · from ${round(start)} to ${round(g.targetValue)}${u}` : `${round(current)} of ${round(g.targetValue)}${u}`, current, start, target: g.targetValue, down };
    }
    case "done": default: return { frac: null, label: g.status === "active" ? "In progress" : cap(g.status), current: null };
  }
}
const round = (v) => (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString("en-US");
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");

/** Time elapsed toward a target date (to compare with progress — context, not a verdict). */
export function timeElapsed(g, today) {
  if (!g.start || !g.target || g.target <= g.start) return null;
  return Math.max(0, Math.min(1, daysBetween(g.start, today) / daysBetween(g.start, g.target)));
}

/** Goals that haven't had attention lately (no log, milestone or edit in `days`), for gentle context. */
export function quietGoals(goals, today, days = 21) {
  return (goals || []).filter((g) => !g.archived && g.status === "active").filter((g) => {
    const last = [g.updatedAt?.slice(0, 10), ...(g.log || []).map((l) => l.date), ...(g.milestones || []).map((m) => m.doneOn)].filter(Boolean).sort().at(-1);
    return last && daysBetween(last, today) >= days;
  });
}

/** What a linked number reads, in words. */
export const LINK_TEXT = { weight: "your weight log (7-day average)", "reading-total": "your reading log", "books-done": "books you've finished", savings: "your savings goal's balance", networth: "your recorded balances (net worth)", debt: "your card and loan balances", "focus-week": "your time log (focus hours this week)" };

/**
 * How a goal's progress is worked out, in one plain sentence, so a percentage is never a
 * mystery. Calculated values say what they're calculated from; a qualitative goal says it
 * has no percentage rather than pretending to one.
 */
export function explainProgress(g, src = {}) {
  const p = goalProgress(g, src);
  const u = g.unit ? ` ${g.unit}` : "";
  if (g.status === "completed") return `Marked complete${g.completedOn ? ` on ${g.completedOn}` : ""}.`;
  switch (g.measure) {
    case "milestones": {
      const ms = g.milestones || [];
      return ms.length ? `Calculated from milestones: ${ms.filter((m) => m.done).length} of ${ms.length} ticked off (${Math.round((p.frac || 0) * 100)}%).` : "Measured by milestones; add some and progress becomes the share ticked off.";
    }
    case "number": {
      const last = g.log?.length ? g.log[g.log.length - 1] : null;
      if (!last) return `Measured by a number you log${g.targetValue != null ? `, aiming for ${g.targetValue}${u}` : ""}. Nothing logged yet.`;
      return p.frac == null ? `From the numbers you log: the latest is ${last.value}${u} (${last.date}). Add a starting value to see a percentage.`
        : `Calculated from the numbers you log: ${last.value}${u} on ${last.date}, from ${p.start}${u} toward ${p.target}${u}.`;
    }
    case "linked": {
      const what = LINK_TEXT[g.link] || "a number another department keeps";
      if (p.current == null) return `Read from ${what}, which has nothing recorded yet. Nothing to enter here.`;
      return p.frac == null ? `Read from ${what}: ${p.label}. Add a starting value or a target for a percentage.` : `Calculated from ${what}: ${p.label}. Nothing to enter here; it updates as that does.`;
    }
    case "done": default: return "A qualitative goal: done or not, marked by you. It has no percentage, on purpose.";
  }
}
