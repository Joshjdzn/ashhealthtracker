/* ──────────────────────────────────────────────────────────────────────────
   Reading: a small daily habit, kept enjoyable. Minutes are all that count —
   every format the same, no pages, no pace.

   Where things live
     settings  goals.reading: { target (minutes), reminder: { on, time } }  (null = 15 min, no reminder)
     a day     manual.reading: { [id]: { min, format, book?, t?, note? } }  — one entry per session
     library   items of kind "book" (title, author, format, status, where you are,
               dates, rating, notes, quotes, an optional cover from the private photo store)

   The streak is days in a row at your target. A day or two without reading
   pauses it; a third ends it — a missed evening doesn't wipe out a habit.
   ────────────────────────────────────────────────────────────────────────── */

export const FORMATS = [
  { id: "book", label: "Physical book" },
  { id: "ebook", label: "E-book" },
  { id: "manga", label: "Manga" },
  { id: "comic", label: "Comics & graphic novels" },
  { id: "audio", label: "Audiobook" },
];
export const FORMAT_IDS = FORMATS.map((f) => f.id);
export const STATUSES = [
  { id: "reading", label: "Currently reading" },
  { id: "planned", label: "Planned" },
  { id: "paused", label: "Paused" },
  { id: "completed", label: "Completed" },
  { id: "dropped", label: "Dropped" },
];
export const STATUS_IDS = STATUSES.map((s) => s.id);
export const TARGETS = [15, 30, 45, 60];
export const DEFAULT_READING = { target: 15, reminder: { on: false, time: "21:00" } };

const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const num = (v, lo, hi) => { const x = Number(v); return v !== "" && v != null && Number.isFinite(x) && x >= lo && x <= hi ? x : null; };

/* ── settings, sessions, books ─────────────────────────────────────────── */

export function cleanReading(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    target: Math.round(num(raw.target, 1, 600) ?? DEFAULT_READING.target),
    reminder: { on: raw.reminder?.on === true, time: TIME_RE.test(raw.reminder?.time || "") ? raw.reminder.time : DEFAULT_READING.reminder.time },
  };
}
export const readingOf = (g) => (g?.reading ? { ...DEFAULT_READING, ...g.reading } : DEFAULT_READING);

/** A day's reading sessions, checked. */
export function cleanReadingDay(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  for (const [id, e] of Object.entries(raw).slice(0, 60)) {
    if (!ID_RE.test(id) || !e || typeof e !== "object") continue;
    const min = num(e.min, 1, 1440);
    if (min == null) continue;
    const x = { min: Math.round(min), format: FORMAT_IDS.includes(e.format) ? e.format : "book" };
    if (ID_RE.test(e.book || "")) x.book = e.book;
    if (TIME_RE.test(e.t || "")) x.t = e.t;
    const note = str(e.note, 300);
    if (note) x.note = note;
    out[id] = x;
  }
  return Object.keys(out).length ? out : null;
}

/** A book in your library. */
export function cleanBook(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = str(raw.title, 160);
  if (!title) return null;
  const out = {
    id: ID_RE.test(raw.id || "") ? raw.id : `bk_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    title, author: str(raw.author, 120),
    format: FORMAT_IDS.includes(raw.format) ? raw.format : "book",
    status: STATUS_IDS.includes(raw.status) ? raw.status : "planned",
  };
  const pos = str(raw.position, 80);
  if (pos) out.position = pos;
  for (const k of ["started", "finished"]) if (KEY_RE.test(raw[k] || "")) out[k] = raw[k];
  const rating = num(raw.rating, 1, 5);
  if (rating != null) out.rating = Math.round(rating * 2) / 2;
  const notes = str(raw.notes, 4000);
  if (notes) out.notes = notes;
  const quotes = (Array.isArray(raw.quotes) ? raw.quotes : []).map((q) => str(q, 600)).filter(Boolean).slice(0, 100);
  if (quotes.length) out.quotes = quotes;
  if (typeof raw.cover === "string" && /^ph_[\w-]{6,40}$/.test(raw.cover)) out.cover = raw.cover;
  out.createdAt = typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString();
  return out;
}

/* ── days ──────────────────────────────────────────────────────────────── */

export const sessionsOf = (day) => Object.entries(day?.reading || {}).map(([id, e]) => ({ id, ...e })).sort((a, b) => (a.t || "").localeCompare(b.t || "") || a.id.localeCompare(b.id));
export const minutesOf = (day) => sessionsOf(day).reduce((s, e) => s + e.min, 0);

export function readingDay(day, g, k) {
  const target = readingOf(g).target;
  const min = minutesOf(day);
  return { key: k, target, min, left: Math.max(0, target - min), met: min >= target, pct: target ? min / target : 0, sessions: sessionsOf(day) };
}

const addDay = (k, d) => { const [y, m, x] = k.split("-").map(Number); const t = new Date(y, m - 1, x + d, 12); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };

/**
 * Days a..b up to today: total minutes, average on days you read, days at
 * target, and minutes by format. Reading is something you do or don't,
 * so days are counted from your first session on; today counts once it's met.
 */
export function readingStats(days, g, a, b, today) {
  const first = Object.keys(days).filter((k) => days[k]?.reading).sort()[0];
  const byFormat = Object.fromEntries(FORMAT_IDS.map((f) => [f, 0]));
  const rows = [];
  let total = 0, readDays = 0, met = 0, counted = 0;
  for (let k = a; k <= b && k <= today; k = addDay(k, 1)) {
    const d = readingDay(days[k], g, k);
    rows.push(d);
    for (const s of d.sessions) byFormat[s.format] += s.min;
    total += d.min;
    if (d.min) readDays += 1;
    if (first && k >= first && (k < today || d.met)) { counted += 1; if (d.met) met += 1; }
  }
  return { rows, total, readDays, avg: readDays ? total / readDays : null, met, counted, rate: counted ? met / counted : null, byFormat };
}

/** Current and best run of days at target. A day or two without pauses it; a third ends it; today never breaks it. */
export function readingStreak(days, g, today) {
  const keys = Object.keys(days).filter((k) => days[k]?.reading && k <= today).sort();
  if (!keys.length) return { current: 0, best: 0 };
  const GAP = 2;
  const st = (k) => { const d = readingDay(days[k], g, k); return d.met ? "hit" : k === today ? "skip" : d.min ? "short" : "gap"; };
  let best = 0, run = 0, gap = 0;
  for (let k = keys[0]; k <= today; k = addDay(k, 1)) {
    const s = st(k);
    if (s === "hit") { run += 1; gap = 0; } else if (s === "gap" || s === "short") { gap += 1; if (gap > GAP) run = 0; }
    best = Math.max(best, run);
  }
  let current = 0; gap = 0;
  for (let k = today; k >= keys[0]; k = addDay(k, -1)) {
    const s = st(k);
    if (s === "hit") { current += 1; gap = 0; } else if (s === "gap" || s === "short") { gap += 1; if (gap > GAP) break; }
  }
  return { current, best: Math.max(best, current) };
}

/** Minutes spent on a book, across every day. */
export function bookMinutes(days, id) {
  let m = 0;
  for (const d of Object.values(days)) for (const e of Object.values(d?.reading || {})) if (e.book === id) m += e.min;
  return m;
}

/** "1h 25m", "40m" */
export const minText = (m) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${Math.round(m)}m`);

/* ── the timer (kept in this browser, so it survives a reload) ─────────── */

/** Elapsed ms of a timer { startedAt, acc, running }. */
export const timerMs = (t, now = Date.now()) => (t ? (t.acc || 0) + (t.running && t.startedAt ? now - t.startedAt : 0) : 0);
export const timerText = (ms) => { const s = Math.floor(ms / 1000); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(x).padStart(2, "0")}`; };
/** Minutes a stopped timer logs: rounded, at least one. */
export const timerMinutes = (ms) => Math.max(1, Math.round(ms / 60000));
