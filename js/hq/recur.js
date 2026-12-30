/* ──────────────────────────────────────────────────────────────────────────
   Dates and recurrence for Ash HQ: calendar events, recurring tasks, home
   routines, renewals and bills all repeat the same ways.

   A rule (records.js cleanRecur):
     { freq: "daily"    interval }                 every N days
     { freq: "weekdays" days:[0-6] }               on those weekdays
     { freq: "weekly"   interval, days? }          every N weeks (on the anchor's weekday, or `days`)
     { freq: "monthly"  interval, day? }           every N months on a day (clamped to month end)
     { freq: "yearly"   interval }                 every N years on the anchor's date
     { freq: "months"   months:[1-12], day? }      seasonal: those months, on a day
     { freq: "every"    interval, after:true }     N days after it was last done (routines)
   plus until (last date), count (how many), skip (dates left out).

   The anchor is the record's own date (an event's start, a task's due date).
   Dates are local "YYYY-MM-DD" keys throughout; noon is used internally so a
   daylight-saving change never moves a day.
   ────────────────────────────────────────────────────────────────────────── */

export const parseKey = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d, 12); };
export const keyOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return keyOf(d); };
export const daysBetween = (a, b) => Math.round((parseKey(b) - parseKey(a)) / 86400000);
export const weekdayOf = (k) => parseKey(k).getDay();
export const monthDays = (y, m) => new Date(y, m + 1, 0).getDate(); // m is 0-based
export function addMonths(k, n, day) {
  const d = parseKey(k);
  const y = d.getFullYear(), m = d.getMonth() + n;
  const ty = y + Math.floor(m / 12), tm = ((m % 12) + 12) % 12;
  return keyOf(new Date(ty, tm, Math.min(day ?? d.getDate(), monthDays(ty, tm)), 12));
}
export const isKey = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
/*
   Your day doesn't end at midnight: until your day-start hour (3 AM by default,
   Settings → Dashboard → Your day ends at) it's still the day before, exactly as
   on the Health pages. metrics.setDayStart keeps this in step. Calendar dates
   (where an event or a time block sits on the calendar) stay real dates; this is
   for what you track: today's list, totals, journal and meditation dates.
*/
let dayStartHour = 3;
export const setTrackingDayStart = (h) => { if ([0, 1, 2, 3, 4, 5].includes(Number(h))) dayStartHour = Number(h); };
/** The day an instant counts toward (a Date, an ISO string or ms): 1 AM is still the day before. */
export const dayKey = (t = new Date()) => keyOf(new Date(new Date(t).getTime() - dayStartHour * 3600_000));
/** Minutes into that day, counted from its midnight: 1 AM after it is 1,500 (25:00). */
export const dayMinutes = (d = new Date()) => d.getHours() * 60 + d.getMinutes() + (d.getHours() < dayStartHour ? 1440 : 0);
/** Today as you live it (see dayKey). */
export const nowKey = (d = new Date()) => dayKey(d);
export const toMin = (hhmm) => (hhmm ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) : null);
export const fromMin = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(Math.round(m % 60)).padStart(2, "0")}`;

const MAX_STEPS = 5000;

/**
 * The dates a rule falls on between `from` and `to` (inclusive), starting
 * from `anchor`. Without a rule, just the anchor (if it's in range).
 */
export function occurrences(rule, anchor, from, to) {
  if (!isKey(anchor) || !isKey(from) || !isKey(to) || from > to) return [];
  if (!rule) return anchor >= from && anchor <= to ? [anchor] : [];
  const out = [];
  const skip = new Set(rule.skip || []);
  const until = rule.until && rule.until < to ? rule.until : to;
  let n = 0; // occurrences counted from the anchor (for `count`)
  const push = (k) => {
    n += 1;
    if (rule.count && n > rule.count) return false;
    if (k > until) return false;
    if (k >= from && !skip.has(k)) out.push(k);
    return true;
  };
  const iv = rule.interval || 1;
  switch (rule.freq) {
    case "daily": case "every": {
      // jump close to `from` rather than walking years of days
      let k = anchor;
      if (!rule.count && from > anchor) { const jumps = Math.floor(daysBetween(anchor, from) / iv); k = addDays(anchor, jumps * iv); n = jumps; }
      for (let i = 0; i < MAX_STEPS && k <= until; i++, k = addDays(k, iv)) if (!push(k)) break;
      break;
    }
    case "weekdays": case "weekly": {
      const days = rule.days?.length ? rule.days : [weekdayOf(anchor)];
      const step = rule.freq === "weekly" ? iv : 1;
      const weekStart = addDays(anchor, -weekdayOf(anchor));
      let w = weekStart;
      if (!rule.count && from > anchor) { const weeks = Math.floor(daysBetween(weekStart, from) / 7 / step) * step; w = addDays(weekStart, weeks * 7); }
      for (let i = 0; i < MAX_STEPS && w <= until; i++, w = addDays(w, 7 * step)) {
        let stop = false;
        for (const d of days) {
          const k = addDays(w, d);
          if (k < anchor) continue;
          if (!push(k)) { stop = true; break; }
        }
        if (stop) break;
      }
      break;
    }
    case "monthly": {
      const day = rule.day || parseKey(anchor).getDate();
      for (let i = 0; i < MAX_STEPS; i++) {
        const k = addMonths(anchor, i * iv, day);
        if (k > until) break;
        if (k < anchor) continue;
        if (!push(k)) break;
      }
      break;
    }
    case "yearly": {
      for (let i = 0; i < 300; i++) {
        const k = addMonths(anchor, i * 12 * iv, parseKey(anchor).getDate());
        if (k > until) break;
        if (!push(k)) break;
      }
      break;
    }
    case "months": {
      const months = rule.months?.length ? rule.months : [parseKey(anchor).getMonth() + 1];
      const day = rule.day || 1;
      const y0 = parseKey(anchor).getFullYear();
      for (let y = y0; y < y0 + 200; y++) {
        let stop = false;
        for (const m of months) {
          const k = keyOf(new Date(y, m - 1, Math.min(day, monthDays(y, m - 1)), 12));
          if (k < anchor) continue;
          if (k > until) { stop = true; break; }
          if (!push(k)) { stop = true; break; }
        }
        if (stop || `${y}-12-31` > until) break;
      }
      break;
    }
    default: break;
  }
  return out;
}

/** The first date the rule falls on strictly after `k` (or null). */
export function nextAfter(rule, anchor, k) {
  if (!rule) return anchor > k ? anchor : null;
  const from = addDays(k, 1);
  const hit = occurrences(rule, anchor, from, addDays(from, 800));
  return hit[0] || null;
}
/** The latest date the rule falls on at or before `k` (or null). */
export function lastOnOrBefore(rule, anchor, k, lookback = 800) {
  if (!rule) return anchor <= k ? anchor : null;
  const hit = occurrences(rule, anchor, addDays(k, -lookback), k);
  return hit.at(-1) || null;
}

/** A rule in words: "Every 2 weeks on Mon, Thu", "Monthly on the 15th". */
export function ruleText(rule, anchor) {
  if (!rule) return "Once";
  const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const iv = rule.interval || 1;
  const ord = (n) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
  let s;
  switch (rule.freq) {
    case "daily": s = iv === 1 ? "Every day" : `Every ${iv} days`; break;
    case "every": s = rule.after ? `${iv} day${iv === 1 ? "" : "s"} after it's done` : `Every ${iv} days`; break;
    case "weekdays": s = (rule.days || []).length === 5 && !rule.days.includes(0) && !rule.days.includes(6) ? "Weekdays" : `On ${(rule.days || []).map((d) => WD[d]).join(", ")}`; break;
    case "weekly": s = `${iv === 1 ? "Weekly" : `Every ${iv} weeks`}${rule.days?.length ? ` on ${rule.days.map((d) => WD[d]).join(", ")}` : anchor ? ` on ${WD[weekdayOf(anchor)]}` : ""}`; break;
    case "monthly": s = `${iv === 1 ? "Monthly" : `Every ${iv} months`} on the ${ord(rule.day || (anchor ? parseKey(anchor).getDate() : 1))}`; break;
    case "yearly": s = iv === 1 ? "Yearly" : `Every ${iv} years`; break;
    case "months": s = `In ${(rule.months || []).map((m) => MO[m - 1]).join(", ")}`; break;
    default: s = "Repeats";
  }
  if (rule.until) s += ` until ${rule.until}`;
  if (rule.count) s += ` · ${rule.count} times`;
  return s;
}

/* ── routines: is it due? ───────────────────────────────────────────────
   For anything with completions (home tasks, maintenance): due, overdue,
   coming up, done, paused, optional. Not-yet-due and paused are never
   "missed"; optional never counts against you. */

/**
 * rec: { recur?, due?, done?: [keys], skipped?: [keys], paused?, optional?, startOn?, createdAt? }
 * → { state: "due"|"overdue"|"upcoming"|"done"|"paused"|"asNeeded", dueOn, last, next, lateDays }
 */
export function routineState(rec, today) {
  const done = rec.done || [];
  const last = done.filter((k) => k <= today).at(-1) || null;
  const base = rec.startOn || (rec.createdAt ? rec.createdAt.slice(0, 10) : today);
  if (rec.paused) return { state: "paused", last };
  const r = rec.recur;
  if (!r) {
    if (!rec.due) return { state: "asNeeded", last };
    if (done.some((k) => k >= rec.due) || (done.length && !r)) return { state: "done", last, dueOn: rec.due };
    return rec.due < today ? { state: "overdue", dueOn: rec.due, last, lateDays: daysBetween(rec.due, today) }
      : rec.due === today ? { state: "due", dueOn: rec.due, last } : { state: "upcoming", dueOn: rec.due, last, next: rec.due };
  }
  if (r.freq === "every" && r.after) {
    const from = last || base;
    const dueOn = last ? addDays(last, r.interval || 1) : base;
    if (dueOn > today) return { state: "upcoming", dueOn, next: dueOn, last };
    return dueOn === today ? { state: "due", dueOn, last } : { state: "overdue", dueOn, last, lateDays: daysBetween(dueOn, today), since: from };
  }
  const anchor = rec.due || base;
  const occ = lastOnOrBefore(r, anchor, today);
  const skipped = new Set(rec.skipped || []);
  if (occ && !skipped.has(occ) && !done.some((k) => k >= occ)) {
    return occ === today ? { state: "due", dueOn: occ, last } : { state: "overdue", dueOn: occ, last, lateDays: daysBetween(occ, today) };
  }
  const next = nextAfter(r, anchor, today);
  return { state: done.includes(today) ? "done" : "upcoming", dueOn: next, next, last };
}

/**
 * How a recurring routine has gone over the last `days` days: occasions it
 * fell due (fixed schedules only), how many were done, times done in all.
 * Paused and optional routines aren't scored.
 */
export function routineStats(rec, today, days = 30) {
  const from = addDays(today, -(days - 1));
  const doneIn = (rec.done || []).filter((k) => k >= from && k <= today);
  if (rec.paused || rec.optional || !rec.recur || (rec.recur.freq === "every" && rec.recur.after)) return { times: doneIn.length, due: null, onTime: null };
  const anchor = rec.due || rec.startOn || (rec.createdAt ? rec.createdAt.slice(0, 10) : today);
  const occ = occurrences(rec.recur, anchor, from < anchor ? anchor : from, addDays(today, -1)); // today isn't over yet
  const skipped = new Set(rec.skipped || []);
  const counted = occ.filter((k) => !skipped.has(k));
  const all = [...(rec.done || [])].sort();
  let met = 0;
  counted.forEach((k, i) => {
    const nextOcc = counted[i + 1] || today;
    if (all.some((d) => d >= k && d <= nextOcc)) met += 1;
  });
  return { times: doneIn.length, due: counted.length, onTime: met };
}
