/* ──────────────────────────────────────────────────────────────────────────
   Checkpoints through the day — shared by hydration and steps, so both read
   the same way at a glance.

   A day's checkpoints are cumulative amounts by clock times, e.g. 1,000 ml
   by 12:00. Between them the expected amount rises in a straight line,
   starting from zero at `start` (your target wake time). Where you are
   against that line is "ahead", "on track" or "behind", with a tolerance
   so a small gap is still on track.

   This is guidance, never a score: checkpoints aren't hit or missed, only
   reached or not yet, and nothing here ever suggests making up a gap all
   at once — `catchUp` caps the pace it suggests (see `maxPerHour`).

   Times are minutes after midnight. After midnight but before your day
   ends (3 AM by default) it's still the day before: minutes run past 1440.
   ────────────────────────────────────────────────────────────────────────── */

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
export const fromMin = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** "4:35 PM" */
export const clock12 = (mins) => { const h = Math.floor(mins / 60) % 24, m = Math.round(mins % 60); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

/** Minutes into the day now, counting past midnight until the day-end hour. */
export function nowMinutes(now = new Date(), dayStartHour = 3) {
  const m = now.getHours() * 60 + now.getMinutes();
  return now.getHours() < dayStartHour ? m + 1440 : m;
}

/** Checkpoints sorted by time, each { t: minutes, amount, at: "HH:MM" }. */
export const sortPoints = (list) => (list || []).map((p) => ({ ...p, t: toMin(p.at) })).sort((a, b) => a.t - b.t);

/** What the line says you'd have by `min`: zero at `start`, through each checkpoint, flat after the last. */
export function expectedAt(points, min, start) {
  if (!points.length) return 0;
  let prevT = Math.min(start, points[0].t), prevA = 0;
  for (const p of points) {
    if (min <= p.t) return min <= prevT ? 0 : prevA + ((p.amount - prevA) * (min - prevT)) / Math.max(1, p.t - prevT);
    prevT = p.t; prevA = p.amount;
  }
  return points.at(-1).amount;
}

/**
 * Where you stand. `tol` is how far either side of the line still counts as
 * on track. Once the day's target is reached the status is "done".
 */
export function standing({ points, current, min, start, target, tol }) {
  const expected = expectedAt(points, min, start);
  const next = points.find((p) => p.t > min && p.amount > current) || null;
  const upcoming = points.find((p) => p.t > min) || null;
  const diff = current - expected;
  let status;
  if (target && current >= target) status = "done";
  else if (min < (points[0]?.t ?? 0) && min <= start) status = "early";
  else if (diff > tol) status = "ahead";
  else if (diff < -tol) status = "behind";
  else status = "on";
  return {
    expected, diff, status, next, upcoming,
    reached: points.map((p) => ({ ...p, reached: current >= p.amount, passed: min >= p.t })),
    pct: target ? current / target : null,
  };
}

/**
 * A gentle pace back to the line: what to add by the next checkpoint, capped
 * at `maxPerHour`. `capped` means the full gap would need more than that —
 * the page then says to spread it out rather than rush.
 */
export function catchUp({ next, current, min, maxPerHour }) {
  if (!next) return null;
  const need = Math.max(0, next.amount - current);
  const hours = Math.max(0.25, (next.t - min) / 60);
  const cap = maxPerHour * hours;
  return { need, by: next.t, suggest: Math.min(need, cap), capped: need > cap };
}
