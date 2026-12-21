/* ──────────────────────────────────────────────────────────────────────────
   Which day your weeks start on — Monday (the default) or Sunday — set in
   Settings → Dashboard defaults. Everything weekly goes by it: "this week"
   on every page, the weekly calorie budget, the training plan's week and
   its streak, weekly targets and charts, the calendars, and the weekly
   notifications.

   No imports, so any module can use it (metrics.js and training.js each
   import the other). The page and the server each set it from your saved
   preference before reading anything weekly.
   ────────────────────────────────────────────────────────────────────────── */

/** 1 = Monday, 0 = Sunday (JavaScript's getDay() numbering). */
export const WEEK_STARTS = [1, 0];
export const DEFAULT_WEEK_START = 1;
let startDay = DEFAULT_WEEK_START;

export function setWeekStart(d) {
  const n = Number(d);
  if (WEEK_STARTS.includes(n)) startDay = n;
}
export const getWeekStart = () => startDay;

const parse = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const keyOf = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;

/** The first day of the week `key` (YYYY-MM-DD) is in: the Monday or Sunday on or before it. */
export function weekStartOf(key) {
  const d = parse(key);
  d.setDate(d.getDate() - ((d.getDay() - startDay + 7) % 7));
  return keyOf(d);
}

/** A Sunday-first list of 7 (names, letters…) in your week's order. */
export const inWeekOrder = (sundayFirst) => [...sundayFirst.slice(startDay), ...sundayFirst.slice(0, startDay)];
