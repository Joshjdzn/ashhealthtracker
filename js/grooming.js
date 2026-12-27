/* ──────────────────────────────────────────────────────────────────────────
   Skincare, hygiene & grooming: the routine, what each day needs, and how
   consistent you've been. Pure functions: no DOM, no storage, tested in Node.

   Where things live
     routine   meta "grooming": { v, start, items: [...] } (PUT /api/grooming).
               Until you change anything, DEFAULT_ROUTINE stands in.
     a day     manual.groom: { [itemId]: true | { skip: "reason" } | { times: ["13:10"] } }
               manual.look:  notes for the appearance check-in (skin, under-eye, …)
     products  items of kind "product" (the same list storage as saved foods)

   Each day's checklist is worked out from the routine, so it starts empty
   every day by itself and nothing old is ever deleted.

   An item's schedule (`sched`) is a list of { from, type, … }: an edit adds
   an entry from the day it's made, so past days keep the rules they had.
   Pausing or switching an item off adds an `off` period; removing one sets
   `removed` — its history stays. Schedule types:
     daily      every day
     days       chosen weekdays (0 = Sunday … 6 = Saturday)
     every      every min–max days: counts on the day you do it once `min`
                days have passed, and is due (a miss if not done) from `max`.
                Before the first time you log it, it counts from the routine's
                first day (or set `lastDone`)
     cycle      a finite treatment: once a day until `treatments` are done,
                for each cycle you start (item.cycles)
     asNeeded   never counted; can log times (sunscreen reapplication)
   `unlock: 14` holds an item back until 14 days of consistent basic
   skincare (12 of 14 days with every basic step done) — or `startOn`.

   Scoring: only required items scheduled that day count. Optional, paused,
   switched-off, waiting, unscheduled and skipped items never lower a score.
   A day with nothing checked or skipped is "not logged" and left out of
   percentages (missing is never zero, as everywhere on this site); today
   only counts what's already done.
   ────────────────────────────────────────────────────────────────────────── */
import { weekStartOf } from "./week.js";

/* ── dates (kept local so sources.js can import this file without a cycle) ── */
const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const parse = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d, 12); };
const keyOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (k, n) => { const d = parse(k); d.setDate(d.getDate() + n); return keyOf(d); };
const between = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
const weekday = (k) => parse(k).getDay();
const isKey = (v) => typeof v === "string" && KEY_RE.test(v);

/* ── structure ─────────────────────────────────────────────────────────── */

export const SECTIONS = [
  { id: "am", label: "Morning — before showering", short: "Morning" },
  { id: "shower", label: "During shower", short: "Shower" },
  { id: "post", label: "Morning — after showering", short: "After shower" },
  { id: "pm", label: "Evening — before bed", short: "Evening" },
];
export const SECTION_IDS = SECTIONS.map((s) => s.id);

export const CATEGORIES = [
  { id: "face", label: "Facial skincare" },
  { id: "dental", label: "Dental care" },
  { id: "hair", label: "Hair care" },
  { id: "shave", label: "Shaving" },
  { id: "body", label: "Body care" },
  { id: "lip", label: "Lip care" },
];
export const CATEGORY_IDS = CATEGORIES.map((c) => c.id);

export const SCHED_TYPES = ["daily", "days", "every", "cycle", "asNeeded"];
export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Retinol-style unlock: this many of the last UNLOCK_WINDOW days with every basic step done. */
export const UNLOCK_WINDOW = 14;
export const UNLOCK_NEED = 12;
/** For an unlock over `n` days, how many complete basic days it needs (12 of 14, scaled). */
export const unlockNeed = (n) => Math.max(1, Math.round((UNLOCK_NEED / UNLOCK_WINDOW) * n));

/**
 * Where an unlock stands before day `k`: complete basic-skincare days in the
 * window, how many it needs, and whether it's already unlocked.
 */
export function unlockProgress(walk, item, k) {
  if (!item.unlock || item.startOn) return null;
  const keys = Object.keys(walk.basic).filter((x) => x < k).sort().slice(-item.unlock);
  return { have: keys.filter((x) => walk.basic[x]).length, need: unlockNeed(item.unlock), window: item.unlock, unlockedOn: walk.unlockedOn[item.id] || null };
}

/* ── your routine, as you described it ─────────────────────────────────── */

const it = (id, section, name, detail, products, sched, extra = {}) => ({ id, section, name, detail, products, sched: [{ from: "", ...sched }], ...extra });
const DAILY = { type: "daily" };

export const DEFAULT_ITEMS = [
  it("floss_am", "am", "Waterpik Aquarius", "Water flossing", ["p_waterpik"], DAILY),
  it("mouthwash", "am", "GuruNanda mouthwash", "Rinse", ["p_mouthwash"], DAILY),
  it("brush_am", "am", "Electric toothbrush + toothpaste", "Fairywill + Crest 3D White Advanced · 2 minutes", ["p_toothbrush", "p_toothpaste"], DAILY),
  it("tongue", "am", "Body Axel tongue cleaner", "Tongue cleaning", ["p_tongue"], DAILY),

  it("shampoo", "shower", "Aussie shampoo", "Scheduled days", ["p_shampoo"], { type: "days", days: [3, 6] }),
  it("conditioner", "shower", "Aussie conditioner", "Scheduled days", ["p_conditioner"], { type: "days", days: [1, 3, 5, 6] }),
  it("bodywash", "shower", "Coconut body wash", "", ["p_bodywash"], DAILY),
  it("cleanser_am", "shower", "BASED Daily Facial Cleanser", "", ["p_cleanser"], DAILY, { basic: true }),
  it("shave", "shower", "Harry's razor + foaming shave gel", "As needed — during or right after the shower", ["p_razor", "p_shavegel"], { type: "every", min: 1, max: 3 }),

  it("aveeno", "post", "Aveeno body moisturizer", "", ["p_aveeno"], DAILY),
  it("undereye", "post", "BASED Under Eye Elixir", "", ["p_undereye"], DAILY),
  it("moist_am", "post", "BASED Daily Facial Moisturizer", "", ["p_moisturizer"], DAILY, { basic: true }),
  it("spf", "post", "La Roche-Posay Anthelios SPF 60", "Sunscreen", ["p_spf"], DAILY, { basic: true }),
  it("spf_re", "post", "Sunscreen reapplication", "Every 2 hours during prolonged time outdoors, as applicable", ["p_spf"], { type: "asNeeded", everyHours: 2 }),
  it("lip_spf", "post", "Aquaphor Lip Repair SPF 30", "", ["p_lipspf"], DAILY),
  it("styling", "post", "Hair styling products", "", ["p_styling"], { ...DAILY, optional: true }),
  it("brows", "post", "Eyebrow maintenance", "Every 14 days", [], { type: "every", min: 14, max: 14 }),

  it("floss_pm", "pm", "Waterpik Aquarius", "Second use of the day", ["p_waterpik"], { ...DAILY, optional: true }),
  it("brush_pm", "pm", "Electric toothbrush + toothpaste", "Fairywill + Crest 3D White Advanced · 2 minutes", ["p_toothbrush", "p_toothpaste"], DAILY),
  it("whitestrips", "pm", "Crest 3D Whitestrips Professional Effects", "30 minutes, once a day — check your box's instructions", ["p_whitestrips"], { type: "cycle", treatments: 20 }),
  it("cleanser_pm", "pm", "BASED Daily Facial Cleanser", "", ["p_cleanser"], DAILY, { basic: true }),
  it("retinol", "pm", "CeraVe Resurfacing Retinol Serum", "Scheduled days · twice a week to start", ["p_retinol"], { type: "days", days: [1, 4] }, { unlock: UNLOCK_WINDOW }),
  it("moist_pm", "pm", "BASED Daily Facial Moisturizer", "", ["p_moisturizer"], DAILY, { basic: true }),
  it("lip_pm", "pm", "Vaseline or plain Aquaphor", "Lip moisturizer", ["p_lipbalm"], DAILY),
  it("chin", "pm", "Chin tucks", "Posture · 2 sets of 10, 5-second holds", [], { ...DAILY, optional: true }),
];

export const DEFAULT_ROUTINE = { v: 1, start: "", items: DEFAULT_ITEMS };

const pr = (id, category, name, brand, extra = {}) => ({ id, category, name, brand, ...extra });
/** Your products, as you listed them. Prices and dates are yours to fill in. */
export const DEFAULT_PRODUCTS = [
  pr("p_cleanser", "face", "BASED Daily Facial Cleanser", "BASED"),
  pr("p_undereye", "face", "BASED Under Eye Elixir", "BASED"),
  pr("p_moisturizer", "face", "BASED Daily Facial Moisturizer", "BASED"),
  pr("p_spf", "face", "Anthelios SPF 60 sunscreen", "La Roche-Posay"),
  pr("p_retinol", "face", "Resurfacing Retinol Serum", "CeraVe"),
  pr("p_waterpik", "dental", "Aquarius water flosser", "Waterpik", { replaceEvery: 90, replaceWhat: "jet tip" }),
  pr("p_mouthwash", "dental", "Mouthwash", "GuruNanda"),
  pr("p_toothbrush", "dental", "Electric toothbrush", "Fairywill", { replaceEvery: 90, replaceWhat: "brush head" }),
  pr("p_toothpaste", "dental", "3D White Advanced toothpaste", "Crest"),
  pr("p_tongue", "dental", "Tongue cleaner", "Body Axel"),
  pr("p_whitestrips", "dental", "3D Whitestrips Professional Effects", "Crest"),
  pr("p_shampoo", "hair", "Shampoo", "Aussie"),
  pr("p_conditioner", "hair", "Conditioner", "Aussie"),
  pr("p_styling", "hair", "Hair styling products", ""),
  pr("p_razor", "shave", "Razor", "Harry's", { replaceWhat: "blade" }),
  pr("p_shavegel", "shave", "Foaming shave gel", "Harry's"),
  pr("p_bodywash", "body", "Coconut body wash", ""),
  pr("p_aveeno", "body", "Body moisturizer", "Aveeno"),
  pr("p_lipspf", "lip", "Lip Repair SPF 30", "Aquaphor"),
  pr("p_lipbalm", "lip", "Lip moisturizer (Vaseline or plain Aquaphor)", ""),
];

/* ── cleaning ──────────────────────────────────────────────────────────── */

const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const int = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function cleanSched(raw) {
  if (!raw || typeof raw !== "object" || !SCHED_TYPES.includes(raw.type)) return null;
  const out = { from: isKey(raw.from) ? raw.from : "", type: raw.type };
  if (raw.optional === true) out.optional = true;
  if (raw.type === "days") {
    const days = [...new Set((Array.isArray(raw.days) ? raw.days : []).map((d) => int(d, 0, 6)).filter((d) => d != null))].sort();
    if (!days.length) return null;
    out.days = days;
  }
  if (raw.type === "every") {
    const min = int(raw.min, 1, 365), max = int(raw.max, 1, 365);
    if (min == null) return null;
    out.min = min; out.max = Math.max(min, max ?? min);
  }
  if (raw.type === "cycle") out.treatments = int(raw.treatments, 1, 365) ?? 20;
  if (raw.type === "asNeeded") { const h = int(raw.everyHours, 1, 24); if (h) out.everyHours = h; }
  return out;
}

const cleanPeriods = (list, n = 50) => (Array.isArray(list) ? list : [])
  .filter((p) => p && isKey(p.from)).slice(0, n)
  .map((p) => ({ from: p.from, to: isKey(p.to) && p.to >= p.from ? p.to : "" }));

/** One routine item, checked. Null when it has no usable id, section, name or schedule. */
export function cleanItem(raw) {
  if (!raw || typeof raw !== "object" || !ID_RE.test(raw.id || "") || !SECTION_IDS.includes(raw.section)) return null;
  const name = str(raw.name, 80);
  const sched = (Array.isArray(raw.sched) ? raw.sched : []).slice(0, 60).map(cleanSched).filter(Boolean)
    .sort((a, b) => a.from.localeCompare(b.from));
  if (!name || !sched.length) return null;
  const out = { id: raw.id, section: raw.section, name, detail: str(raw.detail, 160), products: [], sched };
  out.products = [...new Set((Array.isArray(raw.products) ? raw.products : []).filter((p) => typeof p === "string" && ID_RE.test(p)))].slice(0, 6);
  if (raw.basic === true) out.basic = true;
  const off = cleanPeriods(raw.off);
  if (off.length) out.off = off;
  for (const k of ["added", "removed", "startOn", "lastDone"]) if (isKey(raw[k])) out[k] = raw[k];
  const unlock = int(raw.unlock, 1, 90);
  if (unlock) out.unlock = unlock;
  const cycles = (Array.isArray(raw.cycles) ? raw.cycles : []).filter((c) => c && isKey(c.start)).slice(0, 50)
    .map((c) => ({ start: c.start, stop: isKey(c.stop) && c.stop >= c.start ? c.stop : "" })).sort((a, b) => a.start.localeCompare(b.start));
  if (cycles.length) out.cycles = cycles;
  return out;
}

/** The saved routine, checked. Anything unusable falls back to the defaults. */
export function cleanRoutine(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.items)) return null;
  const seen = new Set();
  const items = raw.items.slice(0, 120).map(cleanItem).filter((x) => x && !seen.has(x.id) && seen.add(x.id));
  return { v: 1, start: isKey(raw.start) ? raw.start : "", items };
}

/** One day's checklist entries, checked: done, skipped (with an optional reason) or times applied. */
export function cleanGroomDay(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  for (const [id, v] of Object.entries(raw).slice(0, 150)) {
    if (!ID_RE.test(id)) continue;
    if (v === true) out[id] = true;
    else if (v && typeof v === "object" && typeof v.skip === "string") out[id] = { skip: str(v.skip, 120) };
    else if (v && typeof v === "object" && Array.isArray(v.times)) {
      const times = [...new Set(v.times.filter((t) => typeof t === "string" && TIME_RE.test(t)))].sort().slice(0, 24);
      if (times.length) out[id] = { times };
    }
  }
  return Object.keys(out).length ? out : null;
}

export const LOOK_FIELDS = [
  ["skin", "Skin texture"],
  ["underEye", "Under-eye darkness"],
  ["hair", "Hair growth"],
  ["shaving", "Shaving irritation"],
  ["notes", "General observations"],
];
/** The appearance check-in notes for a day. */
export function cleanLook(raw) {
  if (!raw || typeof raw !== "object") return null;
  const out = {};
  for (const [k] of LOOK_FIELDS) { const v = str(raw[k], 600); if (v) out[k] = v; }
  return Object.keys(out).length ? out : null;
}

/** A product in your inventory. */
export function cleanProduct(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = str(raw.name, 100);
  if (!name) return null;
  const id = ID_RE.test(raw.id || "") ? raw.id : `p_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const out = { id, name, brand: str(raw.brand, 60), category: CATEGORY_IDS.includes(raw.category) ? raw.category : "face" };
  if (isKey(raw.purchased)) out.purchased = raw.purchased;
  const price = Number(raw.price);
  if (raw.price !== "" && raw.price != null && Number.isFinite(price) && price >= 0 && price < 100000) out.price = Math.round(price * 100) / 100;
  const usage = str(raw.usage, 80);
  if (usage) out.usage = usage;
  const every = int(raw.replaceEvery, 1, 3650);
  if (every) out.replaceEvery = every;
  const what = str(raw.replaceWhat, 40);
  if (what) out.replaceWhat = what;
  if (isKey(raw.replacedOn)) out.replacedOn = raw.replacedOn;
  if (isKey(raw.replaceOn)) out.replaceOn = raw.replaceOn;
  const notes = str(raw.notes, 400);
  if (notes) out.notes = notes;
  if (raw.archived === true) out.archived = true;
  // The starting list is marked, so an otherwise empty site still counts as empty (backup recovery);
  // saving a product from the page drops the mark — from then on it's yours.
  if (raw.example === true) out.example = true;
  out.createdAt = typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString();
  return out;
}

/* ── one item on one day ───────────────────────────────────────────────── */

/** The schedule an item had on day `k` (the latest entry from on or before it). */
export function schedAt(item, k) {
  let s = item.sched[0];
  for (const e of item.sched) if (!e.from || e.from <= k) s = e;
  return s;
}
export const currentSched = (item) => item.sched[item.sched.length - 1];

const offOn = (item, k) => (item.off || []).some((p) => p.from <= k && (!p.to || k <= p.to));
const existsOn = (item, k) => (!item.added || item.added <= k) && (!item.removed || k < item.removed);

const entryState = (e) => ({
  done: e === true || (!!e && Array.isArray(e.times) && e.times.length > 0),
  skipped: !!e && typeof e === "object" && typeof e.skip === "string",
  reason: e && typeof e === "object" && typeof e.skip === "string" ? e.skip : "",
  times: e && Array.isArray(e.times) ? e.times : [],
});

export const isLogged = (groom) => !!groom && Object.keys(groom).length > 0;

/**
 * Walk the routine day by day from its start to `to`, so "every few days",
 * treatment cycles and unlocks know what came before. Each day:
 *   rows      one per item that exists that day:
 *             state  "required" · "optional" · "available" (in its window / as needed) ·
 *                    "unscheduled" · "off" (paused or switched off) · "waiting" (not unlocked yet)
 *             counted  whether it's in the day's score (required, not skipped — or done in its window)
 *   required / done / skipped, sections { id: { required, done } }, logged, complete
 */
export function walkRoutine(routine, days, to, { firstKey } = {}) {
  const items = routine.items;
  const byId = new Map(items.map((x) => [x.id, x]));
  const firstLogged = firstKey ?? Object.keys(days).filter((k) => isLogged(days[k]?.groom)).sort()[0];
  const start = [routine.start, firstLogged, to].filter(isKey).sort()[0];
  const last = {}; // item id → last day done
  const cycleDone = {}; // item id → { [cycle start]: { done, finishedOn } }
  const unlockedOn = {};
  const basicFlags = []; // rolling: was basic skincare complete each day
  const basicByDay = {};
  const out = {};
  for (let k = start; k <= to; k = addDays(k, 1)) {
    const groom = days[k]?.groom || {};
    const logged = isLogged(groom);
    const rows = [];
    for (const item of items) {
      if (!existsOn(item, k)) continue;
      const s = schedAt(item, k);
      const e = entryState(groom[item.id]);
      const row = { id: item.id, section: item.section, ...e, state: "unscheduled", counted: false, info: {} };
      let base = "unscheduled";
      if (s.type === "daily") base = "due";
      else if (s.type === "days") base = s.days.includes(weekday(k)) ? "due" : "unscheduled";
      else if (s.type === "asNeeded") { base = "asNeeded"; row.info.everyHours = s.everyHours || null; }
      else if (s.type === "every") {
        // Never logged: counted from the day it joined the routine (or the routine's first day),
        // as if done then — so it isn't overdue on day one. "Last done" in the editor sets it exactly.
        const lastDone = last[item.id] || item.lastDone || (item.added && item.added > start ? item.added : start);
        const since = between(lastDone, k);
        row.info = { last: last[item.id] || item.lastDone || null, next: addDays(lastDone, s.min), dueOn: addDays(lastDone, s.max), overdue: Math.max(0, since - s.max) };
        base = since >= s.max ? "due" : since >= s.min ? "window" : "unscheduled";
      } else if (s.type === "cycle") {
        const cyc = [...(item.cycles || [])].filter((c) => c.start <= k).at(-1);
        if (cyc) {
          const st = ((cycleDone[item.id] ||= {})[cyc.start] ||= { done: 0, finishedOn: null });
          const stopped = cyc.stop && k >= cyc.stop;
          row.info = { cycle: cyc.start, n: st.done + 1, of: s.treatments, doneSoFar: st.done };
          base = !stopped && st.done < s.treatments ? "due" : "unscheduled";
        }
      }
      // Waiting to unlock (retinol): a start date of your own, or enough consistent basic skincare.
      let waiting = false;
      if (base === "due" || base === "window") {
        if (item.startOn) waiting = k < item.startOn;
        else if (item.unlock && !unlockedOn[item.id]) {
          const u = unlockNeed(item.unlock);
          const have = basicFlags.slice(-item.unlock).filter(Boolean).length;
          if (have >= u && basicFlags.length >= item.unlock) unlockedOn[item.id] = k;
          else { waiting = true; Object.assign(row.info, { have, need: u, window: item.unlock }); }
        }
      }
      if (offOn(item, k)) row.state = "off";
      else if (waiting) row.state = "waiting";
      else if (base === "due") row.state = s.optional ? "optional" : "required";
      else if (base === "window" || base === "asNeeded") row.state = "available";
      row.counted = (row.state === "required" && !e.skipped) || (base === "window" && row.state === "available" && e.done && !s.optional);
      rows.push(row);
    }
    // What's done today feeds the next day's "every few days" and cycles.
    for (const r of rows) {
      if (!r.done) continue;
      last[r.id] = k;
      if (r.info.cycle && r.state !== "unscheduled") {
        const st = cycleDone[r.id][r.info.cycle];
        st.done += 1;
        if (st.done >= schedAt(byId.get(r.id), k).treatments) st.finishedOn = k;
      }
    }
    const counted = rows.filter((r) => r.counted);
    const sections = Object.fromEntries(SECTION_IDS.map((id) => [id, { required: 0, done: 0 }]));
    for (const r of counted) { sections[r.section].required += 1; if (r.done) sections[r.section].done += 1; }
    const required = counted.length, done = counted.filter((r) => r.done).length;
    const basicRows = rows.filter((r) => r.state === "required" && byId.get(r.id).basic);
    const basic = logged && basicRows.length > 0 && basicRows.every((r) => r.done);
    basicFlags.push(basic);
    basicByDay[k] = basic;
    out[k] = {
      key: k, rows, logged, required, done, skipped: rows.filter((r) => r.skipped && r.state === "required").length,
      sections, complete: logged && required > 0 && done === required,
    };
  }
  return { start, days: out, last, cycles: cycleDone, unlockedOn, basic: basicByDay };
}

/* ── scores ────────────────────────────────────────────────────────────── */

/**
 * Done ÷ required over a..b, logged days only. Today adds only what's
 * already done (it can help the score, never drag it down mid-day).
 */
export function adherence(walk, a, b, today) {
  const sections = Object.fromEntries(SECTION_IDS.map((id) => [id, { required: 0, done: 0 }]));
  const items = {};
  let required = 0, done = 0, logged = 0;
  for (let k = a; k <= b && k <= today; k = addDays(k, 1)) {
    const d = walk.days[k];
    if (!d || !d.logged) continue;
    logged += 1;
    for (const r of d.rows) {
      if (!r.counted || (k === today && !r.done)) continue;
      required += 1; sections[r.section].required += 1; (items[r.id] ||= { required: 0, done: 0 }).required += 1;
      if (r.done) { done += 1; sections[r.section].done += 1; items[r.id].done += 1; }
    }
  }
  const pct = (x) => (x.required ? x.done / x.required : null);
  for (const s of Object.values(sections)) s.pct = pct(s);
  for (const s of Object.values(items)) s.pct = pct(s);
  return { required, done, pct: required ? done / required : null, logged, sections, items };
}

/**
 * Current and longest run of complete days. A day you logged but didn't
 * finish ends a run; a day with nothing logged pauses it — up to two in a
 * row, a third ends it (the same rule as the goal streaks). A logged day
 * with nothing required (everything skipped) neither adds nor breaks.
 * Today only ever adds.
 */
export function streaks(walk, today) {
  const keys = Object.keys(walk.days).filter((k) => k <= today).sort();
  const GAP = 2;
  let best = 0, run = 0, gap = 0;
  const step = (k) => {
    const d = walk.days[k];
    if (d.complete) return "hit";
    if (k === today) return "skip";
    if (!d.logged) return "gap";
    return d.required > 0 ? "miss" : "skip";
  };
  for (const k of keys) {
    const s = step(k);
    if (s === "hit") { run += 1; gap = 0; } else if (s === "miss") { run = 0; gap = 0; } else if (s === "gap") { gap += 1; if (gap > GAP) run = 0; }
    best = Math.max(best, run);
  }
  let current = 0; gap = 0;
  for (let i = keys.length - 1; i >= 0; i--) {
    const s = step(keys[i]);
    if (s === "hit") { current += 1; gap = 0; } else if (s === "miss") break; else if (s === "gap") { gap += 1; if (gap > GAP) break; }
  }
  return { current, best: Math.max(best, current) };
}

/** This week (from your chosen first day), this calendar month, and today. */
export function summary(walk, today) {
  const month = `${today.slice(0, 8)}01`;
  const day = walk.days[today];
  return {
    today: day ? { required: day.required, done: day.done, pct: day.required ? day.done / day.required : null, sections: day.sections } : null,
    week: adherence(walk, weekStartOf(today), today, today),
    month: adherence(walk, month, today, today),
    last30: adherence(walk, addDays(today, -29), today, today),
    streak: streaks(walk, today),
  };
}

/* ── editing helpers (the page calls these, then saves the routine) ────── */

/** The routine with one item's schedule changed from `today` on (past days keep theirs). */
export function withSched(item, sched, today) {
  const entry = { ...sched, from: today };
  const prev = item.sched.filter((e) => !e.from || e.from < today);
  // A first edit on an item that had one undated entry keeps that as its history.
  return { ...item, sched: [...prev, entry] };
}

/** Pause from today until `until` (inclusive), or switch off with no end. */
export function pauseItem(item, today, until = "") {
  return { ...item, off: [...closeOff(item, today), { from: today, to: until && until >= today ? until : "" }] };
}
/** Back on from today. */
export function resumeItem(item, today) {
  const { off: _, ...rest } = item;
  const off = closeOff(item, today);
  return off.length ? { ...rest, off } : rest;
}
/** Periods before today, any still running ended yesterday; ones that start today or later dropped. */
const closeOff = (item, today) => (item.off || []).filter((p) => p.from < today)
  .map((p) => (!p.to || p.to >= today ? { ...p, to: addDays(today, -1) } : p));
export const isOffNow = (item, today) => offOn(item, today);
export const offUntil = (item, today) => (item.off || []).find((p) => p.from <= today && (!p.to || today <= p.to))?.to ?? null;

/** Remove an item from today. One added today (no history yet) goes completely. */
export function removeItem(routine, id, today) {
  return {
    ...routine,
    items: routine.items.flatMap((x) => (x.id !== id ? [x] : x.added === today ? [] : [{ ...x, removed: today }])),
  };
}

/** Move an item up or down among the visible items of its section. */
export function moveItem(routine, id, dir, today) {
  const items = [...routine.items];
  const i = items.findIndex((x) => x.id === id);
  if (i < 0) return routine;
  const sec = items[i].section;
  const visible = items.map((x, j) => [x, j]).filter(([x]) => x.section === sec && existsOn(x, today));
  const pos = visible.findIndex(([, j]) => j === i);
  const other = visible[pos + dir];
  if (!other) return routine;
  [items[i], items[other[1]]] = [items[other[1]], items[i]];
  return { ...routine, items };
}

export const newItemId = (name) => `${String(name || "item").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || "item"}_${Date.now().toString(36).slice(-5)}`;

/* ── words ─────────────────────────────────────────────────────────────── */

export function schedText(s) {
  if (!s) return "";
  switch (s.type) {
    case "daily": return "Every day";
    case "days": return s.days.length === 7 ? "Every day" : s.days.map((d) => WEEKDAY_SHORT[d]).join(", ");
    case "every": return s.min === s.max ? `Every ${s.max} day${s.max === 1 ? "" : "s"}` : `Every ${s.min}–${s.max} days`;
    case "cycle": return `Treatment cycle · ${s.treatments} days`;
    case "asNeeded": return s.everyHours ? `As needed · every ${s.everyHours}h when it applies` : "As needed";
    default: return "";
  }
}

/* ── products ──────────────────────────────────────────────────────────── */

/** When a product (or its brush head, tip, blade…) is next due to be replaced. */
export function replacement(p, today) {
  const due = p.replaceOn || (p.replaceEvery && (p.replacedOn || p.purchased) ? addDays(p.replacedOn || p.purchased, p.replaceEvery) : null);
  if (!due) return null;
  const left = between(today, due);
  return { due, left, state: left <= 0 ? "due" : left <= 14 ? "soon" : "ok" };
}

/** How often a product is used, from the routine steps that use it. */
export function usageOf(product, routine, today) {
  if (product.usage) return product.usage;
  const using = routine.items.filter((x) => x.products.includes(product.id) && existsOn(x, today));
  if (!using.length) return "";
  const daily = using.filter((x) => currentSched(x).type === "daily" && !currentSched(x).optional).length;
  const parts = [daily ? (daily === 1 ? "Once a day" : `${daily}× a day`) : ""];
  for (const x of using) {
    const s = currentSched(x);
    if (s.type === "daily" && !s.optional) continue;
    parts.push(s.type === "daily" ? "Optional, daily" : s.type === "asNeeded" ? "as needed" : schedText(s));
  }
  return parts.filter((t, i, a) => t && a.indexOf(t) === i).join(" · ");
}

/** Routine steps that use a product, by name. */
export const stepsUsing = (product, routine, today) => routine.items.filter((x) => x.products.includes(product.id) && existsOn(x, today));

export const itemExists = existsOn;
