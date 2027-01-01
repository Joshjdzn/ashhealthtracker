/* Ash HQ: dashboards (Sprint 11 §19). Pure and Node-importable.
   Named boards of widgets beside the Overview, which stays exactly as it is
   (nothing here needs setting up). Each dashboard keeps a desktop layout and,
   once you change it on a phone, its own phone layout. A widget entry is
   { id, w (width in quarters, 1–4), p (an optional parameter, such as the
   metric a metric widget shows) }. Widget ids are checked against what's
   registered when drawn; an unknown one is skipped, never an error. Saved in
   HQ settings (`hq.dashboards`), cleaned here. */

export const MAX_DASHBOARDS = 12, MAX_WIDGETS = 24;
const ID_RE = /^[a-z][\w-]{0,39}$/;
const P_RE = /^[\w.:-]{0,40}$/;

/** Starting points. Widgets a template names but that aren't registered are skipped when drawn. */
export const DASH_TEMPLATES = {
  daily: { name: "Daily", blurb: "Today's agenda, priorities, habits and what needs you", widgets: [["brief", 4], ["agenda", 2], ["priorities", 2], ["habits", 1], ["hydration", 1], ["attention", 2], ["timeline", 2], ["quick", 4]] },
  financial: { name: "Financial", blurb: "Spending, bills, subscriptions, net worth and money owed", widgets: [["spending", 2], ["bills", 2], ["moneyalerts", 2], ["subscriptions", 1], ["networth", 1], ["owed", 1], ["loans", 1], ["metric", 2, "money.spent"]] },
  travel: { name: "Travel", blurb: "Upcoming trips and their bookings, with the calendar around them", widgets: [["travel", 2], ["agenda", 2], ["attention", 2], ["timeline", 2]] },
  projects: { name: "Projects", blurb: "Active projects, milestones, goals and focus time", widgets: [["projects", 2], ["goals", 2], ["focus", 1], ["priorities", 1], ["metric", 2, "time.work"]] },
  weekly: { name: "Weekly review", blurb: "Goals and habits, done so far, insights and the week's activity", widgets: [["progress", 2], ["accomplished", 2], ["insights", 2], ["timeline", 2], ["reflection", 2], ["metric", 2, "cal.scheduled"]] },
  health: { name: "Health", blurb: "Hydration, steps, sleep, nutrition and training", widgets: [["hydration", 2], ["steps", 1], ["sleep", 1], ["nutrition", 2], ["training", 2], ["metric", 2, "sleep.hours"]] },
  growth: { name: "Growth", blurb: "Goals, learning, reading and reflection", widgets: [["goals", 2], ["habits", 2], ["metric", 2, "time.learning"], ["metric", 2, "reading.minutes"], ["reflection", 2], ["lifemap", 2]] },
  business: { name: "Business awareness", blurb: "Selected business figures and Specular HQ's commitments, kept apart from personal money", widgets: [["business", 2], ["agenda", 2], ["metric", 2, "time.work"], ["attention", 2]] },
};

const clamp = (n, a, b, d) => (Number.isInteger(n) && n >= a && n <= b ? n : d);
const str = (v, n) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");

/** One layout: at most 24 entries; ids, widths and parameters checked; exact repeats dropped. */
export function cleanLayout(raw) {
  if (!Array.isArray(raw)) return null;
  const seen = new Set(), out = [];
  for (const x of raw) {
    if (!x || typeof x !== "object" || typeof x.id !== "string" || !ID_RE.test(x.id)) continue;
    const p = typeof x.p === "string" && P_RE.test(x.p) && x.p ? x.p : undefined;
    const key = `${x.id}~${p || ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: x.id, w: clamp(Number(x.w), 1, 4, 2), ...(p ? { p } : {}) });
    if (out.length >= MAX_WIDGETS) break;
  }
  return out;
}

/** The saved dashboards, checked. → [{ id, name, tmpl, layouts: { desktop, mobile|null } }] */
export function cleanDashboards(raw) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.list) ? raw.list : [];
  const out = [], ids = new Set();
  for (const d of list) {
    if (!d || typeof d !== "object" || typeof d.id !== "string" || !/^d[\w-]{1,30}$/.test(d.id) || ids.has(d.id)) continue;
    const desktop = cleanLayout(d.layouts?.desktop) || [];
    ids.add(d.id);
    out.push({ id: d.id, name: str(d.name, 40) || "Dashboard", tmpl: DASH_TEMPLATES[d.tmpl] ? d.tmpl : "", layouts: { desktop, mobile: cleanLayout(d.layouts?.mobile) } });
    if (out.length >= MAX_DASHBOARDS) break;
  }
  return out;
}

/** A new dashboard from a template key, or blank. */
export function newDashboard(tmpl, id, name = "") {
  const t = DASH_TEMPLATES[tmpl];
  return { id, name: str(name, 40) || t?.name || "New dashboard", tmpl: t ? tmpl : "", layouts: { desktop: t ? t.widgets.map(([wid, w, p]) => ({ id: wid, w, ...(p ? { p } : {}) })) : [], mobile: null } };
}

export const keyOf = (x) => `${x.id}~${x.p || ""}`;

/**
 * The layout to draw on this device: the phone's own once it has one, else the desktop's. Widgets not registered
 * (known: id → { sizes, dept }) or in a switched-off department drop out. On a phone a widget is full width, or
 * half when it can be.
 */
export function layoutFor(dash, { phone = false, known = {}, departments = {} } = {}) {
  const base = (phone && dash.layouts.mobile) || dash.layouts.desktop || [];
  return base.filter((x) => known[x.id] && departments[known[x.id].dept || "overview"] !== false).map((x) => {
    const sizes = known[x.id].sizes || [1, 2, 3, 4];
    const w = phone ? (x.w === 1 && sizes.includes(1) ? 1 : 4) : sizes.includes(x.w) ? x.w : sizes.includes(2) ? 2 : sizes[0];
    return { ...x, w };
  });
}

/* Edits return a new layout (the caller saves it for the device it was made on). */
export const moveIn = (list, key, dir) => {
  const i = list.findIndex((x) => keyOf(x) === key), j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const next = list.slice(); [next[i], next[j]] = [next[j], next[i]]; return next;
};
export const removeFrom = (list, key) => list.filter((x) => keyOf(x) !== key);
export const resizeIn = (list, key, w) => list.map((x) => (keyOf(x) === key ? { ...x, w: clamp(Number(w), 1, 4, x.w) } : x));
export const addTo = (list, id, w = 2, p = undefined) => {
  const x = { id, w: clamp(Number(w), 1, 4, 2), ...(p ? { p } : {}) };
  return list.some((y) => keyOf(y) === keyOf(x)) || list.length >= MAX_WIDGETS ? list : [...list, x];
};
/** Reorder to match keys (after a drag); anything missing from keys keeps its place at the end. */
export const reorder = (list, keys) => { const by = new Map(list.map((x) => [keyOf(x), x])); const out = keys.map((k) => by.get(k)).filter(Boolean); return [...out, ...list.filter((x) => !keys.includes(keyOf(x)))]; };
