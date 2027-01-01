/* ──────────────────────────────────────────────────────────────────────────
   How the calendar looks and groups things (Sprint 07, milestones 41–42):
   pure functions, shared with tests.

   - Category colours and icons: your own colour for a category wins; then a
     default for each built-in category; then its group's colour. Colour is
     never the only cue: every category also has an icon and its name.
   - Colour by category (Ash HQ's layer) or by calendar (the colour of the
     Google calendar an event lives in). This is presentation only: nothing
     is written back to Google.
   - Personal / work / everything: from the event's category group.
   - All-day rows: tasks due and home tasks are grouped when there are
     several, and a day shows a few items with "+N more" for the rest.
     Nothing is dropped; grouped items open in full.
   - A day's summary: planned time, meetings, free time in working hours and
     the longest free stretch (planned, never time spent).
   ────────────────────────────────────────────────────────────────────────── */

/** Built-in categories: colour and icon. Chosen to stay distinct in both themes. */
export const CAT_DEFAULTS = {
  strategic: { color: "#5B8DEF", ico: "target" },
  operational: { color: "#3FB0D9", ico: "bolt" },
  meetings: { color: "#8E7CF0", ico: "people" },
  admin: { color: "#98A2B6", ico: "file" },
  learning: { color: "#B48CF2", ico: "book" },
  exercise: { color: "#F2766B", ico: "dumbbell" },
  personal: { color: "#3FC79A", ico: "sun" },
  relationships: { color: "#EE7BB3", ico: "handshake" },
  household: { color: "#4FBFB4", ico: "home" },
  travel: { color: "#A3CC4F", ico: "plane" },
  entertainment: { color: "#F5A54A", ico: "music" },
  rest: { color: "#7C9CD6", ico: "moon" },
};
export const GROUP_STYLE = {
  work: { color: "#72BBFF", ico: "briefcase" },
  growth: { color: "#B09EFF", ico: "book" },
  health: { color: "#FF8A7A", ico: "pulse" },
  personal: { color: "#62D4AE", ico: "sun" },
};
/** Things that aren't events, by kind. */
export const KIND_STYLE = {
  task: { color: "#FFA466", ico: "tasks", label: "Task" },
  chore: { color: "#62D4AE", ico: "home", label: "Home task" },
  renewal: { color: "#62D4AE", ico: "file", label: "Renewal" },
  bill: { color: "#E7C56A", ico: "receipt", label: "Bill" },
  money: { color: "#E7C56A", ico: "coins", label: "Money" },
  trip: { color: "#A3CC4F", ico: "plane", label: "Trip" },
  reservation: { color: "#A3CC4F", ico: "ticket", label: "Booking" },
  date: { color: "#F0A9CF", ico: "star", label: "Date" },
  milestone: { color: "#FFA466", ico: "target", label: "Milestone" },
  block: { color: "#8A91A1", ico: "clock", label: "Time block" },
};
const DEFAULT_EVENT = { color: "#72BBFF", ico: "calendar" };

const norm = (s) => String(s ?? "").trim().toLowerCase();
/** The category an event names (by id or by name), from your list. */
export function catOf(hq, key) {
  const k = norm(key);
  if (!k) return null;
  return (hq?.time?.categories || []).find((c) => norm(c.id) === k || norm(c.name) === k) || null;
}
/** A category's colour, icon and name: yours, else the built-in default, else its group's. */
export function catStyle(hq, key) {
  const c = catOf(hq, key);
  if (!c) return key ? { ...DEFAULT_EVENT, name: String(key), id: null, group: null, custom: true } : { ...DEFAULT_EVENT, name: "", id: null, group: null };
  const d = CAT_DEFAULTS[c.id] || GROUP_STYLE[c.group] || DEFAULT_EVENT;
  return { color: c.color || d.color, ico: d.ico, name: c.name, id: c.id, group: c.group || null };
}

/** The category for display: the event's own, else the first of your naming rules (hq.calendar.rules) its title contains. */
export function ruleCategory(hq, ev) {
  if (ev?.category) return ev.category;
  const t = String(ev?.title || "").toLowerCase();
  if (!t) return "";
  const rule = (hq?.calendar?.rules || []).find((r) => r.m && t.includes(String(r.m).toLowerCase()));
  return rule ? rule.c : "";
}

/**
 * An event's colour and icon.
 * colorBy "category" (default): the category's colour; an event with no category keeps a colour of its own, else the default.
 * colorBy "calendar": the colour of the calendar it came from (a Google calendar's, via calColor), else as above.
 */
export function eventStyle(hq, ev, { colorBy = "category", calColor = null } = {}) {
  const key = ruleCategory(hq, ev);
  const cs = catStyle(hq, key);
  const fromCal = colorBy === "calendar" && calColor ? calColor(ev) : null;
  const color = fromCal || (key && catOf(hq, key) ? cs.color : ev?.color || cs.color);
  return { color, ico: cs.ico, cat: cs.name, group: cs.group };
}

/** Which side of life an event belongs to: "work" for a work-group category, otherwise "personal". */
export const scopeOf = (hq, ev) => (catStyle(hq, ruleCategory(hq, ev)).group === "work" ? "work" : "personal");
/**
 * Keep the items a scope shows. Events follow their category; tasks count as work only when their area says so;
 * everything personal-side (home tasks, dates, trips, money) is personal. "all" keeps everything.
 */
export function inScope(hq, it, scope = "all") {
  if (scope === "specular") return !!it.specular || (it.kind === "event" && isSpecular(hq, it.rec));
  if (scope !== "work" && scope !== "personal") return true;
  let side;
  if (it.kind === "event") side = scopeOf(hq, it.rec);
  else if (it.kind === "task") side = /work|business|job/i.test(String(it.rec?.area || it.rec?.context || it.rec?.category || "")) ? "work" : "personal";
  else if (it.kind === "block") side = /work|focus|deep/i.test(String(it.sub || it.title || "")) ? "work" : "personal";
  else side = "personal";
  return side === scope;
}

/**
 * One day's all-day items, tidied: when there are more than `groupAt` tasks due (or home tasks) they become one
 * group item; then the first `max` show and the rest are counted. max 0 = show all.
 * → { shown: [item | group], hidden: n, groups: [{ key, kind, label, items }] }
 */
export function tidyAllDay(items, { max = 3, groupAt = 2 } = {}) {
  const rest = [], groups = [];
  const taskDue = items.filter((i) => i.kind === "task" && i.due), chores = items.filter((i) => i.kind === "chore");
  const grouped = new Set();
  if (taskDue.length > groupAt) { groups.push({ key: "g-tasks", kind: "task", group: true, label: `${taskDue.length} tasks due`, items: taskDue }); for (const i of taskDue) grouped.add(i); }
  if (chores.length > groupAt) { groups.push({ key: "g-chores", kind: "chore", group: true, label: `${chores.length} home tasks`, items: chores }); for (const i of chores) grouped.add(i); }
  for (const i of items) if (!grouped.has(i)) rest.push(i);
  // events and trips first, then the groups, then everything else in its order
  const rank = (i) => (i.kind === "event" ? 0 : i.kind === "trip" || i.kind === "reservation" ? 1 : i.group ? 2 : 3);
  const all = [...rest, ...groups].sort((x, y) => rank(x) - rank(y));
  if (!max || all.length <= max) return { shown: all, hidden: 0, groups };
  // "+1 more" takes the same room as the item it hides, so show it instead
  const keep = all.length === max + 1 ? max + 1 : max;
  return { shown: all.slice(0, keep), hidden: all.length - keep, groups };
}

const fmtMin = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`);
/**
 * A day's shape from timed items (minutes): planned time, meetings, first and last, free time inside the working
 * window and its longest stretch. Empty days say so; nothing is guessed.
 * items: [{ s, f, kind, rec }]; work: { s, f } or null (not a working day).
 */
export function daySummary(items, work = null, { isMeeting = () => false } = {}) {
  const timed = items.filter((i) => i.s != null && i.f != null && i.f > i.s && !i.block && i.rec?.status !== "cancelled" && !i.rec?.transparent);
  if (!timed.length) return { empty: true, planned: 0, meetings: 0, free: work ? work.f - work.s : null, longest: work ? { s: work.s, f: work.f } : null, first: null, last: null };
  // merge overlaps so planned time isn't counted twice
  const spans = timed.map((i) => [i.s, Math.min(1440, i.f)]).sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [s, f] of spans) { const l = merged.at(-1); if (l && s <= l[1]) l[1] = Math.max(l[1], f); else merged.push([s, f]); }
  const planned = merged.reduce((n, [s, f]) => n + (f - s), 0);
  let free = null, longest = null;
  if (work) {
    free = 0;
    let cur = work.s;
    const gap = (a, b) => { if (b > a) { free += b - a; if (!longest || b - a > longest.f - longest.s) longest = { s: a, f: b }; } };
    for (const [s, f] of merged) { if (f <= work.s || s >= work.f) continue; gap(cur, Math.max(cur, Math.min(s, work.f))); cur = Math.max(cur, Math.min(f, work.f)); }
    gap(cur, work.f);
  }
  return { empty: false, planned, meetings: timed.filter((i) => i.kind === "event" && isMeeting(i.rec)).length, free, longest, first: merged[0][0], last: merged.at(-1)[1], text: fmtMin };
}

/** Planned minutes by category over some timed items (events only), biggest first: [{ name, color, ico, min }]. */
export function allocation(hq, items) {
  const by = new Map();
  for (const i of items) {
    if (i.kind !== "event" || i.s == null || i.f == null || i.rec?.transparent) continue;
    const st = catStyle(hq, ruleCategory(hq, i.rec));
    const k = st.name || "No category";
    const cur = by.get(k) || { name: k, color: st.name ? st.color : "#8A91A1", ico: st.ico, min: 0 };
    cur.min += Math.max(0, Math.min(1440, i.f) - i.s);
    by.set(k, cur);
  }
  return [...by.values()].filter((x) => x.min > 0).sort((a, b) => b.min - a.min);
}

/** Gaps of at least `min` minutes between timed items in a day: [{ s, f }] (for "free" lines in the agenda). */
export function gaps(items, min = 120, window = { s: 7 * 60, f: 21 * 60 }) {
  const spans = items.filter((i) => i.s != null && i.f != null && !i.block).map((i) => [Math.max(window.s, i.s), Math.min(window.f, i.f)]).filter(([s, f]) => f > s).sort((a, b) => a[0] - b[0]);
  const out = [];
  let cur = null;
  for (const [s, f] of spans) {
    if (cur != null && s - cur >= min) out.push({ s: cur, f: s });
    cur = cur == null ? f : Math.max(cur, f);
  }
  if (cur != null && window.f - cur >= min) out.push({ s: cur, f: window.f, last: true }); // free after the last thing
  return out;
}

/** Density modes: pixels per hour in the day and week grids. */
export const DENSITY = { compact: 36, cozy: 48, roomy: 64 };


/* ── Sprint 08 ───────────────────────────────────────────────────────────── */

/**
 * The hours worth showing: from an hour before the earliest timed item (or the start of your working day) to an
 * hour after the latest, whole hours, at least eight. items: [{ s, f }] in minutes; work: { workStart, workEnd }.
 */
export function autoHours(items = [], work = {}, { pad = 60, min = 8 } = {}) {
  const toM = (t, d) => (typeof t === "string" && /^\d{2}:\d{2}$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : d);
  let a = toM(work.workStart, 9 * 60), b = toM(work.workEnd, 17 * 60 + 30);
  for (const i of items) { if (i.s == null || i.f == null) continue; a = Math.min(a, i.s); b = Math.max(b, i.f); }
  let from = Math.max(0, Math.floor((a - pad) / 60)), to = Math.min(24, Math.ceil((b + pad) / 60));
  while (to - from < min) { if (from > 0) from -= 1; if (to - from < min && to < 24) to += 1; if (from === 0 && to === 24) break; }
  return { from, to };
}

const KEYWORDS = [
  [/\b(gym|run|running|workout|training|yoga|pilates|swim|cycling|hike|tennis|padel|climb|lift)\b/i, "Exercise"],
  [/\b(meeting|call|sync|standup|stand-up|1:1|one-on-one|review|interview|demo|check-in|huddle|retro)\b/i, "Meetings"],
  [/\b(dentist|doctor|physio|therapy|checkup|check-up|clinic|appointment|haircut|barber)\b/i, "Health"],
  [/\b(dinner|lunch|brunch|drinks|coffee with|date night|birthday|party|wedding)\b/i, "Relationships"],
  [/\b(flight|train|airport|check-in|hotel|trip)\b/i, "Travel"],
  [/\b(deep work|focus|write|writing|plan|planning|strategy)\b/i, "Strategic work"],
  [/\b(invoice|taxes|bank|admin|paperwork|renew|bills?)\b/i, "Admin"],
  [/\b(clean|laundry|groceries|repair|plumber|electrician)\b/i, "Household"],
  [/\b(course|class|lesson|lecture|study|read)\b/i, "Learning"],
];
const normT = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9: ]+/g, " ").replace(/\s+/g, " ").trim();
/**
 * A category for a title you're typing, with why: your naming rules first, then your own past events with the same
 * or a similar title (three in four agreeing), then common words. Only categories you have. → { cat, why } | null
 */
export function suggestCategory(title, { hq, events = [] } = {}) {
  const t = normT(title);
  if (t.length < 3) return null;
  const have = new Set((hq?.time?.categories || []).map((c) => c.name));
  const ok = (c) => c && (have.size === 0 || have.has(c));
  const rule = (hq?.calendar?.rules || []).find((r) => r.m && t.includes(String(r.m).toLowerCase()));
  if (rule && ok(rule.c)) return { cat: rule.c, why: `your rule for “${rule.m}”` };
  const first = t.split(" ").slice(0, 2).join(" ");
  const counts = new Map(); let n = 0;
  for (const e of events) {
    if (!e.category || e.archived) continue;
    const et = normT(e.title);
    if (et === t || (first.length >= 4 && et.startsWith(first))) { counts.set(e.category, (counts.get(e.category) || 0) + 1); n += 1; }
  }
  if (n >= 2) { const [c, k] = [...counts].sort((x, y) => y[1] - x[1])[0]; if (k / n >= 0.75 && ok(c)) return { cat: c, why: `like ${k} of your past events named like this` }; }
  for (const [re, c] of KEYWORDS) if (re.test(t) && ok(c)) return { cat: c, why: `the word “${t.match(re)[0]}”` };
  return null;
}

/** When you usually do this kind of thing: the start times you've used most for a category (at least twice). → ["07:00", …] */
export function usualTimes(cat, events = [], { today = "", days = 120, max = 2 } = {}) {
  if (!cat) return [];
  const since = today ? (() => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - days); return d.toISOString().slice(0, 10); })() : "";
  const counts = new Map();
  for (const e of events) {
    if (e.archived || e.allDay || !e.startTime || (e.category || "") !== cat) continue;
    if (since && e.start && e.start < since && !e.recur) continue;
    counts.set(e.startTime, (counts.get(e.startTime) || 0) + (e.recur ? 2 : 1)); // a repeating event shows a habit
  }
  return [...counts].filter(([, k]) => k >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(([t]) => t);
}

/**
 * A Specular commitment (the business, kept in Specular HQ): from the calendars, categories or words you chose in
 * View options. Only marks it: nothing is copied to or from Specular HQ.
 */
export function isSpecular(hq, ev) {
  const sp = hq?.calendar?.specular;
  if (!ev || !sp) return false;
  if ((sp.calendars || []).length && ev.gcal && sp.calendars.includes(String(ev.gcal).split("|")[1])) return true;
  if ((sp.categories || []).length && ev.category && sp.categories.includes(ev.category)) return true;
  const t = String(ev.title || "").toLowerCase();
  return (sp.keywords || []).some((k) => k && new RegExp(`\\b${String(k).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(t));
}
