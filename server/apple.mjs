/* ──────────────────────────────────────────────────────────────────────────
   Apple Health → the "apple" bucket of each day.

   Apple Health has no web API: the data only leaves the iPhone when an app
   there sends it. Two senders are understood:

   1. Health Auto Export (iOS app, "REST API" automation, JSON):
        { data: { metrics: [{ name, units, data: [...] }], workouts: [...] } }
   2. Anything simpler, e.g. an iOS Shortcut:
        { date: "2026-09-27", steps: 11240, activeKcal: 612, ... }
        { days: { "2026-09-27": { ... } } }   or an array of { date, ... }

   Only what js/sources.js allows from Apple is kept: steps, active
   calories, exercise minutes, weight and workouts. Food and sleep are
   manual-only on this site, so Apple's versions are dropped here and never
   stored. Every metric name that arrives is reported back — accepted or
   ignored — along with the fields each workout carried, so Settings can
   show exactly what your phone is sending.
   ────────────────────────────────────────────────────────────────────────── */
import { cleanApple, num, EARLY_SUMS } from "../js/sources.js";

const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/* ── Apple's timestamps ────────────────────────────────────────────────── */

/**
 * "2026-09-27 06:55:12 -0700" (Health Auto Export) or ISO. The wall-clock
 * date and time are read straight off the string — they are already in the
 * phone's local time, which is the day the person lived.
 */
export function parseStamp(s) {
  if (typeof s !== "string") return null;
  const m = s.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?/);
  if (!m) return null;
  const [, date, hh = "00", mm = "00", ss = "00", tz] = m;
  let ms = null, offset = null;
  if (tz) {
    const iso = `${date}T${hh}:${mm}:${ss}${tz === "Z" ? "Z" : tz.replace(/^([+-]\d{2}):?(\d{2})$/, "$1:$2")}`;
    const t = Date.parse(iso);
    ms = Number.isNaN(t) ? null : t;
    const o = tz === "Z" ? [0, 0, 0] : tz.match(/^([+-])(\d{2}):?(\d{2})$/).slice(1);
    offset = tz === "Z" ? 0 : (o[0] === "-" ? -1 : 1) * (Number(o[1]) * 60 + Number(o[2]));
  }
  return { date, hour: Number(hh), time: `${hh}:${mm}`, ms, offset, raw: s.trim() };
}

/** The wall-clock date and time of an instant in a time zone. */
function wallClock(ms, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), time: `${p.hour}:${p.minute}` };
}

/**
 * A stamp in UTC (Z or +0000) isn't your phone's own clock unless you live
 * on UTC — read as written, an evening in New York becomes the next day's
 * small hours. Those are re-read in your time zone. Any other offset is the
 * phone's own and kept as written: it's the day you lived, even travelling.
 */
export function localize(st, timeZone) {
  if (!st || !timeZone || st.ms == null || st.offset !== 0) return st;
  try {
    const w = wallClock(st.ms, timeZone);
    return w.date === st.date && w.time === st.time ? st : { ...st, ...w, converted: true };
  } catch {
    return st;
  }
}

/* ── Health Auto Export ────────────────────────────────────────────────── */

/** Metric names as the app writes them (and older spellings) → apple fields. */
const SUMS = {
  step_count: "steps",
  steps: "steps",
  active_energy: "activeKcal",
  active_energy_burned: "activeKcal",
  apple_exercise_time: "exerciseMin",
  exercise_time: "exerciseMin",
};
const WEIGHTS = new Set(["weight_body_mass", "body_mass", "weight"]);
/** Metrics with several readings a day: averaged (heart) or the latest kept (body fat). */
const AVERAGES = { resting_heart_rate: "restingHR", heart_rate_variability: "hrv", heart_rate_variability_sdnn: "hrv" };
const LATEST = { body_fat_percentage: "bodyFat", body_fat: "bodyFat" };

const qty = (x) => (typeof x === "number" ? num(x) : x && typeof x === "object" && !Array.isArray(x) ? num(x.qty) : undefined);
const unitsOf = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x.units : undefined);
const toKcal = (v, units) => (/^kj$/i.test(units || "") ? v / 4.184 : v);
const toPounds = (v, units) => (/^kg$/i.test(units || "") ? v * 2.20462262 : v);

/** One workout as the app sends it → the few fields worth keeping. */
export function parseWorkout(w, timeZone = null) {
  const st = localize(parseStamp(w?.start ?? w?.startDate ?? w?.date), timeZone);
  if (!st) return null;
  const en = localize(parseStamp(w.end ?? w.endDate), timeZone);
  let durationMin;
  if (st.ms != null && en?.ms != null && en.ms > st.ms) durationMin = (en.ms - st.ms) / 60000;
  else {
    const d = qty(w.duration);
    if (d !== undefined) durationMin = d > 300 ? d / 60 : d; // seconds in current exports, minutes in some old ones
  }
  let kcal = qty(w.activeEnergyBurned) ?? qty(w.activeEnergy);
  let kcalUnits = unitsOf(w.activeEnergyBurned) ?? unitsOf(w.activeEnergy);
  if (kcal === undefined && Array.isArray(w.activeEnergy)) {
    kcal = w.activeEnergy.reduce((s, e) => s + (num(e?.qty) ?? 0), 0) || undefined;
    kcalUnits = w.activeEnergy[0]?.units;
  }
  const type = String(w.name ?? w.workoutActivityType ?? w.type ?? "Workout").replace(/^HKWorkoutActivityType/, "").trim() || "Workout";
  return {
    type,
    start: `${st.date}T${st.time}`,
    end: en ? `${en.date}T${en.time}` : undefined,
    durationMin,
    kcal: kcal !== undefined ? toKcal(kcal, kcalUnits) : undefined,
    distance: qty(w.distance),
    distanceUnit: unitsOf(w.distance),
    avgHR: qty(w.avgHeartRate) ?? qty(w.heartRate?.avg) ?? qty(w.averageHeartRate),
    maxHR: qty(w.maxHeartRate) ?? qty(w.heartRate?.max),
    indoor: typeof w.isIndoor === "boolean" ? w.isIndoor : undefined,
  };
}

/**
 * One night from Health Auto Export's sleep_analysis (the aggregated form: a night per entry) →
 * { key: the date you woke, sleepBed, sleepWake, asleepMin }. Bedtime and wake are when sleep
 * started and ended (in bed, when that's all there is), in your time zone; asleepMin is the
 * Watch's estimate of time actually asleep, kept apart. Per-stage samples (no start and end) → null.
 */
export function parseNight(e, timeZone = null, units = "hr") {
  const st = localize(parseStamp(e?.sleepStart ?? e?.inBedStart), timeZone);
  const en = localize(parseStamp(e?.sleepEnd ?? e?.inBedEnd), timeZone);
  if (!st || !en || (st.ms != null && en.ms != null && (en.ms <= st.ms || en.ms - st.ms > 20 * 3600_000))) return null;
  const hrs = num(e.totalSleep ?? e.asleep ?? e.qty);
  const asleepMin = hrs === undefined ? undefined : Math.round(/^min/i.test(units || "") ? hrs : hrs * 60);
  return { key: en.date, sleepBed: st.time, sleepWake: en.time, asleepMin: asleepMin > 0 && asleepMin <= 1440 ? asleepMin : undefined, span: st.ms != null && en.ms != null ? en.ms - st.ms : 0 };
}

export function fromHealthAutoExport(payload, { timeZone = null, sleep = false } = {}) {
  const root = payload?.data ?? payload;
  // what came in, for Settings → Apple Health: date ranges, daily or hourly, raw timestamps, offsets
  const report = { accepted: {}, ignored: {}, workoutFields: {}, workouts: 0, samples: {}, rawWorkouts: [], offsets: {}, converted: 0, timeZone };
  const seen = (name, st, perDay) => {
    if (!st) return;
    if (st.offset != null) { const o = st.raw.match(/(Z|[+-]\d{2}:?\d{2})$/)?.[1] || "?"; report.offsets[o] = (report.offsets[o] || 0) + 1; }
    const m = (report.samples[name] ||= { points: 0, days: new Set(), first: st.raw, last: st.raw, grain: "day" });
    m.points += 1; m.days.add(st.date);
    if (st.raw < m.first) m.first = st.raw;
    if (st.raw > m.last) m.last = st.raw;
    if (perDay > 1 || st.time !== "00:00") m.grain = perDay > 1 ? "hour or finer" : "sample";
  };
  const sums = {}; // key → field → total
  const weights = {}; // key → { t, v }
  const workouts = {}; // key → [workout]
  const avgs = {}; // key → field → [values]
  const latest = {}; // key → field → { t, v }
  const early = {}; // key → field → [hour 0..5 amounts], for the day-start boundary
  const readings = {}; // key → [{ time, v }] every weigh-in, with its time
  const nights = {}; // key (the date you woke) → the longest night that ended that day (only when sleep is on)

  for (const metric of root?.metrics || []) {
    const name = String(metric?.name || "").toLowerCase();
    const count = Array.isArray(metric?.data) ? metric.data.length : 0;
    const field = SUMS[name];
    const isWeight = WEIGHTS.has(name);
    const avgField = AVERAGES[name], lastField = LATEST[name];
    if (avgField || lastField) {
      report.accepted[name] = (report.accepted[name] || 0) + count;
      const perDayA = {};
      for (const e of metric.data || []) { const st0 = parseStamp(e.date ?? e.startDate); if (st0) perDayA[st0.date] = (perDayA[st0.date] || 0) + 1; }
      for (const e of metric.data || []) {
        const st0 = parseStamp(e.date ?? e.startDate);
        seen(name, st0, st0 && perDayA[st0.date]);
        const st = st0 && (perDayA[st0.date] > 1 || st0.time !== "00:00") ? localize(st0, timeZone) : st0;
        if (st?.converted) report.converted += 1;
        let v = num(e.qty ?? e.Avg ?? e.avg);
        if (!st || v === undefined) continue;
        if (avgField) ((avgs[st.date] ||= {})[avgField] ||= []).push(v);
        else {
          if (v > 0 && v <= 1) v *= 100; // some exports send a fraction
          const t = st.ms ?? 0;
          const slot = (latest[st.date] ||= {});
          if (!slot[lastField] || t >= slot[lastField].t) slot[lastField] = { t, v };
        }
      }
      continue;
    }
    // Sleep is yours to log; Apple's nights come in only when you've switched that on (Settings → Apple Health).
    if (name === "sleep_analysis" && sleep) {
      let used = 0;
      for (const e of metric.data || []) {
        const n = parseNight(e, timeZone, metric.units);
        seen(name, parseStamp(e?.sleepEnd ?? e?.inBedEnd ?? e?.date), 1);
        if (!n || !KEY_RE.test(n.key)) continue;
        used += 1;
        if (!nights[n.key] || n.span > nights[n.key].span) nights[n.key] = n; // a nap doesn't replace the night
      }
      report[used ? "accepted" : "ignored"][name] = ((report[used ? "accepted" : "ignored"][name]) || 0) + count;
      continue;
    }
    if (!field && !isWeight) {
      report.ignored[name] = (report.ignored[name] || 0) + count;
      continue;
    }
    report.accepted[name] = (report.accepted[name] || 0) + count;
    // Readings all stamped midnight, one a day, are whole-day totals (they can't be split by
    // hour). If any day has several, or any reading another time, the export is hourly or
    // finer — so all of this metric's readings are, including a lone 12 AM reading for a
    // day that's only just begun (synced at 12:40 AM, it's the midnight hour, not the day).
    const perDay = {};
    for (const e of metric.data || []) { const st = parseStamp(e.date ?? e.startDate); if (st) perDay[st.date] = (perDay[st.date] || 0) + 1; }
    const hourlyExport = (metric.data || []).some((e) => { const st = parseStamp(e.date ?? e.startDate); return st && (perDay[st.date] > 1 || st.time !== "00:00"); });
    for (const e of metric.data || []) {
      const st0 = parseStamp(e.date ?? e.startDate);
      seen(name, st0, st0 && perDay[st0.date]);
      // a whole-day total keeps the date Apple gave it; hourly and single readings are placed by their time
      const granular = !!st0 && hourlyExport;
      const st = granular || isWeight ? localize(st0, timeZone) : st0;
      if (st?.converted) report.converted += 1;
      const v = num(e.qty ?? e.Avg ?? e.avg);
      if (!st || v === undefined) continue;
      if (isWeight) {
        const t = st.ms ?? 0;
        const lb = toPounds(v, metric.units);
        if (!weights[st.date] || t >= weights[st.date].t) weights[st.date] = { t, v: lb };
        (readings[st.date] ||= []).push({ time: st.time, v: lb });
      } else {
        const add = field === "activeKcal" ? toKcal(v, metric.units) : v;
        (sums[st.date] ||= {})[field] = (sums[st.date][field] || 0) + add;
        // Only an hourly export says how much came after midnight. A whole-day total can't,
        // so it sends no split and the one already stored from an hourly sync stays (the
        // ingest keeps it per field): re-sending a week grouped by day doesn't undo the
        // after-midnight move.
        if (granular) {
          const hours = ((early[st.date] ||= {})[field] ||= [0, 0, 0, 0, 0, 0]);
          if (st.hour < 6) hours[st.hour] += add;
        }
      }
    }
  }

  for (const w of root?.workouts || []) {
    for (const k of Object.keys(w || {})) report.workoutFields[k] = (report.workoutFields[k] || 0) + 1;
    const p = parseWorkout(w, timeZone);
    if (!p) continue;
    report.workouts += 1;
    const rs = parseStamp(w?.start ?? w?.startDate ?? w?.date);
    if (rs?.offset != null) { const o = rs.raw.match(/(Z|[+-]\d{2}:?\d{2})$/)?.[1] || "?"; report.offsets[o] = (report.offsets[o] || 0) + 1; }
    if (rs && localize(rs, timeZone)?.converted) report.converted += 1;
    report.rawWorkouts.push({ type: p.type, start: String(w?.start ?? w?.startDate ?? w?.date ?? ""), end: String(w?.end ?? w?.endDate ?? ""), filedAs: p.start });
    (workouts[p.start.slice(0, 10)] ||= []).push(p);
  }

  const days = {};
  const keys = new Set([...Object.keys(sums), ...Object.keys(weights), ...Object.keys(workouts), ...Object.keys(avgs), ...Object.keys(latest), ...Object.keys(nights)]);
  for (const key of keys) {
    if (!KEY_RE.test(key)) continue;
    const d = cleanApple({
      ...Object.fromEntries(Object.entries(avgs[key] || {}).map(([f, list]) => [f, list.reduce((s, x) => s + x, 0) / list.length])),
      ...Object.fromEntries(Object.entries(latest[key] || {}).map(([f, x]) => [f, x.v])),
      ...(sums[key] || {}),
      ...(weights[key] ? { weight: weights[key].v } : {}),
      ...(readings[key] ? { weightReadings: readings[key].sort((a, b) => a.time.localeCompare(b.time)) } : {}),
      ...(early[key] ? { earlyHours: early[key] } : {}),
      ...(workouts[key] ? { workouts: dedupe(workouts[key]) } : {}),
      ...(nights[key] ? { sleepBed: nights[key].sleepBed, sleepWake: nights[key].sleepWake, asleepMin: nights[key].asleepMin } : {}),
    });
    if (Object.keys(d).length) days[key] = d;
  }
  for (const m of Object.values(report.samples)) m.days = m.days.size;
  report.rawWorkouts = report.rawWorkouts.sort((a, b) => b.filedAs.localeCompare(a.filedAs)).slice(0, 6);
  return { days, report };
}

function dedupe(list) {
  const seen = new Map();
  for (const w of list) seen.set(`${w.start}|${w.type}`, w);
  return [...seen.values()].sort((a, b) => (a.start < b.start ? -1 : 1));
}

/* ── whole-day totals and your day-start hour ──────────────────────────── */

/**
 * Apple's day ends at midnight; yours ends at your day-start hour (3 AM by default). An
 * hourly export says how much of each day came after midnight. A whole-day total can't —
 * except when it arrives before your day-start hour: then everything in today's total so
 * far happened after midnight and before the boundary. That amount is recorded as
 * after-midnight hours (up to the hour it arrived), so applyDayBoundary moves it to the
 * day before and takes it off this one: counted once, on the day you were living.
 *
 * `day`: today's apple fields as this sync sent them; `stored`: the earlyHours already
 * kept for today; `hour`: the local hour now; `dayStart`: your day-start hour.
 * Returns earlyHours fields to keep, or null. A field this sync already split by hour is
 * left alone. Steps between the last sync before the boundary and the boundary itself stay
 * on the new day: late by a few minutes at worst, never counted twice.
 */
export function earlyFromTotals(day, stored, { hour, dayStart }) {
  if (!(dayStart > 0) || !(hour >= 0) || hour >= dayStart || hour > 5) return null;
  const out = {};
  for (const f of EARLY_SUMS) {
    const total = day?.[f];
    if (typeof total !== "number" || day.earlyHours?.[f]) continue;
    const hours = Array.from({ length: 6 }, (_, i) => Number(stored?.[f]?.[i]) || 0);
    const before = hours.slice(0, hour).reduce((s, v) => s + v, 0);
    hours[hour] = Math.max(0, Math.round((total - before) * 10) / 10);
    for (let i = hour + 1; i < 6; i++) hours[i] = 0; // a total so far can't have anything later in it
    out[f] = hours;
  }
  return Object.keys(out).length ? out : null;
}

/* ── entry point ───────────────────────────────────────────────────────── */

const GENERIC_ALIASES = { kcalActive: "activeKcal", active: "activeKcal", exercise: "exerciseMin", workout: "workoutFlag" };

/**
 * Any accepted payload → { days: { key: appleFields }, report }.
 * Throws on a shape it doesn't know.
 */
export function parseIngest(body, { timeZone = null, sleep = false } = {}) {
  if (!body || typeof body !== "object") throw new Error("Expected a JSON object");

  const hae = body.data && (Array.isArray(body.data.metrics) || Array.isArray(body.data.workouts));
  if (hae || Array.isArray(body.metrics)) return fromHealthAutoExport(body, { timeZone, sleep });

  const days = {};
  const report = { accepted: {}, ignored: {}, workoutFields: {}, workouts: 0 };
  const add = (key, raw) => {
    const k = typeof key === "string" ? parseStamp(key)?.date : null;
    if (!k || !KEY_RE.test(k) || !raw || typeof raw !== "object") return;
    const renamed = {};
    for (const [f, v] of Object.entries(raw)) {
      if (f === "date") continue;
      renamed[GENERIC_ALIASES[f] || f] = v;
    }
    if (Array.isArray(renamed.workouts)) renamed.workouts = renamed.workouts.map((w) => parseWorkout(w, timeZone)).filter(Boolean);
    const d = cleanApple(renamed);
    for (const f of Object.keys(renamed)) {
      const bucket = f in d ? report.accepted : report.ignored;
      bucket[f] = (bucket[f] || 0) + 1;
    }
    if (d.workouts) report.workouts += d.workouts.length;
    if (Object.keys(d).length) days[k] = { ...(days[k] || {}), ...d };
  };
  if (Array.isArray(body)) body.forEach((d) => add(d?.date, d));
  else if (body.days && typeof body.days === "object" && !Array.isArray(body.days)) {
    for (const [k, d] of Object.entries(body.days)) add(k, d);
  } else if (Array.isArray(body.days)) body.days.forEach((d) => add(d?.date, d));
  else if (body.date) add(body.date, body);
  else throw new Error("Unrecognised payload: send Health Auto Export JSON, or { date, steps, activeKcal, ... }");
  return { days, report };
}
