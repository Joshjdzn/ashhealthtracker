/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: where the week's 168 hours went (pure, tested in test/s10time.test.js).
   Layers, each minute counted once, in this order: recorded (your time log),
   scheduled (calendar events), business meetings (Specular HQ, linked),
   then sleep you logged (a total from bed and wake times) and whatever is
   left, which is "not recorded": never "free". Scheduled is never "done".
   Also: planned vs recorded by category, an hour-of-week heatmap, context
   switches per day, and days fuller than your working hours.
   ────────────────────────────────────────────────────────────────────────── */
import { addDays, parseKey } from "./recur.js";
import { eventsBetween } from "./time.js";

const WEEK = 7 * 1440;
/** Local midnight of a day key (parseKey gives noon, to be safe around clock changes). */
const midnight = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d).getTime(); };
/** Minutes from the start of day `a` (local) for an instant. */
const minOf = (iso, a) => Math.round((Date.parse(iso) - midnight(a)) / 60000);

/**
 * → { layers: { recorded, scheduled, business, sleep, entertainment, unrecorded } (minutes), byCat: { recorded: {cat: m}, scheduled: {cat: m} },
 *     days: [{ date, recorded, scheduled, business }], total: 10080 }
 * events: calendar events; entries: time entries { start, end, category }; bridged: linked records; sleepByDay: { date: minutes } (logged only)
 */
export function week168({ events = [], entries = [], bridged = [], sleepByDay = {}, weekStart, now = Date.now() } = {}) {
  const a = weekStart, b = addDays(a, 6);
  const grid = new Uint8Array(WEEK); // 0 none, 1 recorded, 2 scheduled, 3 business
  const byCat = { recorded: {}, scheduled: {} };
  const days = Array.from({ length: 7 }, (_, i) => ({ date: addDays(a, i), recorded: 0, scheduled: 0, business: 0 }));
  const paint = (s, e, code, cat, bucket) => {
    s = Math.max(0, s); e = Math.min(WEEK, e);
    for (let m = s; m < e; m++) if (!grid[m]) { grid[m] = code; if (bucket) bucket[cat] = (bucket[cat] || 0) + 1; }
  };
  for (const en of entries) {
    if (en.archived || !en.start) continue;
    const s = minOf(en.start, a), e = minOf(en.end || new Date(now).toISOString(), a);
    if (e <= 0 || s >= WEEK || e <= s) continue;
    paint(s, e, 1, en.category || en.project || "Other", byCat.recorded);
  }
  for (const o of eventsBetween(events, a, b)) {
    if (o.allDay || o.start == null || o.ev.transparent) continue;
    const di = Math.round((parseKey(o.date) - parseKey(a)) / 86400000);
    if (di < 0 || di > 6) continue;
    paint(di * 1440 + o.start, di * 1440 + (o.finish ?? o.start + 60), 2, o.ev.category || "Other", byCat.scheduled);
  }
  for (const r of bridged) {
    if (r.app !== "specular-hq" || r.type !== "meeting" || r.archived) continue;
    const p = r.payload || {}; if (!p.start) continue;
    const s = minOf(p.start, a), e = p.end ? minOf(p.end, a) : s + 60;
    paint(s, e, 3, "Business", null);
  }
  const count = [0, 0, 0, 0];
  for (let m = 0; m < WEEK; m++) { count[grid[m]] += 1; if (grid[m]) { const d = days[Math.floor(m / 1440)]; if (grid[m] === 1) d.recorded += 1; else if (grid[m] === 2) d.scheduled += 1; else d.business += 1; } }
  const sleep = days.reduce((x, d) => x + (Number(sleepByDay[d.date]) || 0), 0);
  const ent = bridged.filter((r) => r.app === "entertainment-os" && r.type === "enttime" && !r.archived && r.payload?.date >= a && r.payload?.date <= b).reduce((x, r) => x + (Number(r.payload.minutes) || 0), 0);
  const covered = count[1] + count[2] + count[3];
  return { layers: { recorded: count[1], scheduled: count[2], business: count[3], sleep: Math.min(sleep, WEEK - covered), entertainment: ent, unrecorded: Math.max(0, WEEK - covered - Math.min(sleep, WEEK - covered)) }, byCat, days, total: WEEK, sleepDays: days.filter((d) => sleepByDay[d.date] != null).length };
}

/** Planned (scheduled) vs recorded minutes per category: [{ cat, planned, recorded }] largest first. */
export function plannedVsRecorded(w) {
  const cats = new Set([...Object.keys(w.byCat.scheduled), ...Object.keys(w.byCat.recorded)]);
  return [...cats].map((cat) => ({ cat, planned: w.byCat.scheduled[cat] || 0, recorded: w.byCat.recorded[cat] || 0 })).sort((x, y) => (y.planned + y.recorded) - (x.planned + x.recorded));
}

/** Hour-of-week heatmap over the last `weeks` weeks ending with `weekStart`'s week: 7×24 average minutes scheduled or recorded. */
export function weekHeatmap({ events = [], entries = [], weekStart, weeks = 8, now = Date.now() } = {}) {
  const heat = Array.from({ length: 7 }, () => new Array(24).fill(0));
  for (let i = 0; i < weeks; i++) {
    const a = addDays(weekStart, -7 * i);
    const grid = new Uint8Array(WEEK);
    for (const en of entries) { if (en.archived || !en.start) continue; const s = Math.max(0, minOf(en.start, a)), e = Math.min(WEEK, minOf(en.end || new Date(now).toISOString(), a)); for (let m = s; m < e; m++) grid[m] = 1; }
    for (const o of eventsBetween(events, a, addDays(a, 6))) { if (o.allDay || o.start == null || o.ev.transparent) continue; const di = Math.round((parseKey(o.date) - parseKey(a)) / 86400000); if (di < 0 || di > 6) continue; for (let m = di * 1440 + o.start; m < Math.min(WEEK, di * 1440 + (o.finish ?? o.start + 60)); m++) grid[m] = 1; }
    for (let m = 0; m < WEEK; m++) if (grid[m]) heat[Math.floor(m / 1440)][Math.floor((m % 1440) / 60)] += 1;
  }
  return heat.map((row) => row.map((v) => Math.round(v / weeks)));
}

/** Context switches per day: how often the category changes between back-to-back blocks (gaps under 30 min). */
export function contextSwitches({ events = [], entries = [], weekStart } = {}) {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const k = addDays(weekStart, i);
    const blocks = [];
    for (const o of eventsBetween(events, k, k)) if (!o.allDay && o.start != null && o.date === k) blocks.push({ s: o.start, e: o.finish ?? o.start + 60, cat: o.ev.category || "Other" });
    for (const en of entries) { if (en.archived || !en.start || !en.end) continue; const s = minOf(en.start, k), e = minOf(en.end, k); if (s >= 0 && s < 1440) blocks.push({ s, e, cat: en.category || en.project || "Other" }); }
    blocks.sort((x, y) => x.s - y.s);
    let n = 0;
    for (let j = 1; j < blocks.length; j++) if (blocks[j].cat !== blocks[j - 1].cat && blocks[j].s - blocks[j - 1].e < 30) n += 1;
    out.push({ date: k, switches: n, blocks: blocks.length });
  }
  return out;
}
/** Days whose scheduled time is more than the working window you set (a fact about your calendar, not a judgement). */
export function fullerDays(w, workStart = "09:00", workEnd = "17:30") {
  const [h1, m1] = workStart.split(":").map(Number), [h2, m2] = workEnd.split(":").map(Number);
  const window = (h2 * 60 + m2) - (h1 * 60 + m1);
  return w.days.filter((d) => d.scheduled + d.business > window && window > 0).map((d) => ({ date: d.date, minutes: d.scheduled + d.business, over: d.scheduled + d.business - window }));
}
