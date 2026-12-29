/* ──────────────────────────────────────────────────────────────────────────
   Lifestyle arithmetic: home routines (via recur.routineState), maintenance
   intervals, supplies, renewals, trips and important dates. Pure functions.

   Not-due, paused and optional are never "missed".
   ────────────────────────────────────────────────────────────────────────── */
import { routineState, routineStats, occurrences, addDays, daysBetween, isKey, nextAfter } from "./recur.js";

/** Every home task with its state today, sorted: overdue, due, then coming up. */
export function choresToday(chores, today) {
  const rank = { overdue: 0, due: 1, upcoming: 2, asNeeded: 3, done: 4, paused: 5 };
  return (chores || []).filter((c) => !c.archived).map((c) => ({ c, s: routineState(c, today) }))
    .sort((x, y) => rank[x.s.state] - rank[y.s.state] || (x.s.dueOn || "9999").localeCompare(y.s.dueOn || "9999") || x.c.title.localeCompare(y.c.title));
}
/** Due now: required ones count; optional ones are listed apart. */
export function choreSummary(chores, today) {
  const all = choresToday(chores, today);
  const due = all.filter((x) => (x.s.state === "due" || x.s.state === "overdue") && !x.c.optional);
  const doneToday = (chores || []).filter((c) => (c.done || []).includes(today)).length;
  const s30 = (chores || []).filter((c) => !c.archived).map((c) => routineStats(c, today, 30));
  const dueN = s30.reduce((n, s) => n + (s.due || 0), 0), met = s30.reduce((n, s) => n + (s.onTime || 0), 0);
  return { all, due, overdue: due.filter((x) => x.s.state === "overdue"), doneToday, rate30: dueN ? met / dueN : null, dueN, met };
}

/** Maintenance tasks on assets, with when each is next due. */
export function maintenanceDue(assets, today) {
  const out = [];
  for (const a of assets || []) {
    if (a.archived) continue;
    for (const t of a.tasks || []) {
      if (!t.everyDays) continue;
      const next = t.last ? addDays(t.last, t.everyDays) : today;
      out.push({ a, t, next, late: daysBetween(next, today) });
    }
  }
  return out.sort((x, y) => x.next.localeCompare(y.next));
}
/** Warranties ending within `days`. */
export const warrantiesEnding = (assets, today, days = 60) => (assets || []).filter((a) => !a.archived && a.warrantyUntil && a.warrantyUntil >= today && daysBetween(today, a.warrantyUntil) <= days);

/** Supplies to buy: on the list, out, low, or past their usual life. */
export function shoppingList(supplies, today) {
  return (supplies || []).filter((s) => !s.archived).map((s) => {
    const dueOn = s.purchased && s.everyDays ? addDays(s.purchased, s.everyDays) : null;
    const reason = s.onList ? "on the list" : s.status === "out" ? "out" : s.status === "low" ? "running low" : dueOn && dueOn <= today ? "usually runs out about now" : null;
    return { s, reason, dueOn };
  }).filter((x) => x.reason);
}

/** A renewal's next due date (repeating ones roll forward once their date passes and they're marked done). */
export function renewalDue(r, today) {
  if (r.status !== "active" || !isKey(r.due)) return null;
  return r.due;
}
/** Renewals and obligations due within `days` (and anything already past). */
export function renewalsSoon(renewals, today, days = 45) {
  return (renewals || []).filter((r) => !r.archived && r.status === "active" && r.due)
    .map((r) => ({ r, due: r.due, inDays: daysBetween(today, r.due), remindFrom: addDays(r.due, -(r.remindDays ?? 14)) }))
    .filter((x) => x.inDays <= days || x.remindFrom <= today).sort((a, b) => a.due.localeCompare(b.due));
}
/** Marking a repeating renewal done moves it to its next date; a one-off is closed. */
export function renewDone(r, today) {
  if (!r.recur) return { ...r, status: "done" };
  const next = nextAfter(r.recur, r.due || today, r.due || today);
  return next ? { ...r, due: next } : { ...r, status: "done" };
}

/** Trips: the next (or current) one, upcoming, past. */
export function tripsView(trips, today) {
  const live = (trips || []).filter((t) => !t.archived && t.status !== "cancelled");
  const current = live.find((t) => t.start && t.start <= today && (t.end || t.start) >= today) || null;
  const upcoming = live.filter((t) => t.start && t.start > today).sort((a, b) => a.start.localeCompare(b.start));
  const ideas = live.filter((t) => !t.start || t.status === "idea");
  const past = live.filter((t) => t.start && (t.end || t.start) < today).sort((a, b) => b.start.localeCompare(a.start));
  return { current, next: current || upcoming[0] || null, upcoming, past, ideas };
}
/** Days of travel (for planning exceptions and the calendar). */
export function travelDays(trips) {
  const set = new Set();
  for (const t of trips || []) {
    if (t.archived || t.status === "cancelled" || t.status === "idea" || !t.start) continue;
    for (let k = t.start; k <= (t.end || t.start); k = addDays(k, 1)) set.add(k);
  }
  return set;
}

/** The next time a "MM-DD" or "YYYY-MM-DD" date comes round on or after today. */
export function nextAnnual(md, today) {
  if (!md) return null;
  const m = /^(?:(\d{4})-)?(\d{2})-(\d{2})$/.exec(md);
  if (!m) return null;
  const y = Number(today.slice(0, 4));
  for (const yr of [y, y + 1]) {
    const k = `${yr}-${m[2]}-${m[3]}`;
    if (k >= today && isKey(k)) return { date: k, years: m[1] ? yr - Number(m[1]) : null };
  }
  return null;
}
/** Birthdays and anniversaries within `days`. */
export function datesSoon(people, today, days = 30) {
  const out = [];
  for (const p of people || []) {
    if (p.archived) continue;
    for (const [field, label] of [["birthday", "Birthday"], ["anniversary", "Anniversary"]]) {
      const n = nextAnnual(p[field], today);
      if (n && daysBetween(today, n.date) <= days) out.push({ p, label, date: n.date, years: n.years, inDays: daysBetween(today, n.date) });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export { routineState, routineStats, occurrences };
