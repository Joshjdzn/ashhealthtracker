/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: the memory engine (pure, tested in test/s10memory.test.js).
   Contextual recall from the records you already keep, through the links
   they already have (links.js REFS and `links`, people on a moment, the
   trip it was part of) plus place words you typed. There is no second
   database: every answer is read from the library on demand.

   Each memory says why it came up:
     linked    a reference field or link points at it (strong)
     with      the person is on it (an interaction, a visit, a trip)
     place     its place words contain the words asked about (weaker: it
               says "matched by words", because two "Springfield"s differ)
     same day  it happened the same day as the thing you're looking at
   Nothing is generated: titles and dates are the records' own.

   You decide what it may use: journals, medical records, your values and
   reviews are never drawn on; finance, documents and private decisions
   only if you switch them on; a connection you say isn't related stays
   hidden; a record you restrict never comes up anywhere.
   ────────────────────────────────────────────────────────────────────────── */
import { linksOf } from "./links.js";

/** Kinds memory never reads, whatever the settings. */
export const MEMORY_NEVER = new Set(["journal", "principle", "retro", "capture", "autolog", "medication", "labresult", "medhistory", "appointment", "provider", "vaccination", "screening", "mindful"]);
/** Kinds memory reads only if you switch them on (money, documents, private decisions). */
export const MEMORY_OPT_IN = new Set(["txn", "purchase", "doc", "decision", "expense", "loan", "peer"]);
/** The kinds that make moments, and how each is called. */
export const MEMORY_KINDS = { interaction: "Time together", experience: "Experiences", restaurant: "Restaurant visits", trip: "Trips", cook: "Cooking", event: "Calendar", reservation: "Bookings", note: "Notes", goal: "Goals reached", project: "Projects", place: "Saved places", purchase: "Purchases", txn: "Transactions", doc: "Documents", decision: "Decisions" };

/** Whether memory may read a kind: never-kinds never; opt-in kinds only when switched on; the rest unless switched off. */
export function mayUse(kind, settings = {}) {
  if (MEMORY_NEVER.has(kind) || !MEMORY_KINDS[kind]) return false;
  const v = settings.kinds?.[kind];
  return MEMORY_OPT_IN.has(kind) ? v === true : v !== false;
}

const words = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 1);
const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);

/**
 * Every moment in the library memory may read: { k, id, key, date, end, title, people: [ids], place, tripId, rec, sub }.
 * A restaurant gives one moment per visit; events bring people by the email you saved on them.
 */
export function moments(lib = {}, settings = {}, today = "9999-12-31") {
  const out = [];
  const restricted = new Set(settings.restricted || []);
  const emails = new Map((lib.persons || []).filter((p) => p.email).map((p) => [p.email.toLowerCase(), p.id]));
  const push = (k, r, m) => { if (!r || r.archived || restricted.has(`${k}:${r.id}`)) return; out.push({ k, id: r.id, key: `${k}:${r.id}${m.sub ? `#${m.sub}` : ""}`, rec: r, people: [], place: "", tripId: r.tripId || null, end: null, ...m }); };
  const use = (k) => mayUse(k, settings);
  if (use("interaction")) for (const r of lib.interactions || []) if (!r.private && r.date) push("interaction", r, { date: r.date, title: r.title || TYPE[r.type] || "Time together", people: arr(r.people), place: r.place || "" });
  if (use("experience")) for (const r of lib.experiences || []) if (r.date && (r.status === "done" || r.kind === "memory")) push("experience", r, { date: r.date, end: r.endDate || null, title: r.title, people: arr(r.people), place: r.place || "" });
  if (use("restaurant")) for (const r of lib.restaurants || []) (r.visits || []).forEach((v, i) => v.date && push("restaurant", r, { sub: String(i), date: v.date, title: r.name, people: arr(v.people), place: [r.area, r.city].filter(Boolean).join(", "), cost: v.cost ?? null, currency: v.currency || null }));
  if (use("trip")) for (const r of lib.trips || []) if (r.start && r.status !== "cancelled") push("trip", r, { date: r.start, end: r.end || null, title: r.name, people: arr(r.with).filter((x) => x !== "me"), place: [r.destination, ...(r.destinations || []).flatMap((d) => [d.name, d.city, d.country])].filter(Boolean).join(", "), tripId: r.id });
  if (use("cook")) for (const r of lib.cooks || []) if (r.date) push("cook", r, { date: r.date, title: r.dish, people: arr(r.people) });
  if (use("event")) for (const r of lib.events || []) if (r.start && !r.private && !r.cancelled) push("event", r, { date: r.start, title: r.title, place: r.location || "", people: (r.attendees || []).map((a) => emails.get(String(a.email || "").toLowerCase())).filter(Boolean) });
  if (use("reservation")) for (const r of lib.reservations || []) if (r.start && r.status !== "cancelled") push("reservation", r, { date: String(r.start).slice(0, 10), title: r.name, people: arr(r.travelers).filter((x) => x !== "me"), place: r.location || "" });
  if (use("note")) for (const r of lib.notes || []) push("note", r, { date: String(r.createdAt || "").slice(0, 10) || null, title: r.title }); // people on a note come through its links
  if (use("goal")) for (const r of lib.goals || []) if (r.completedOn) push("goal", r, { date: r.completedOn, title: `Reached: ${r.title}` });
  if (use("project")) for (const r of lib.projects || []) if (r.doneOn) push("project", r, { date: r.doneOn, title: `Finished: ${r.title}` });
  if (use("place")) for (const r of lib.places || []) push("place", r, { date: arr(r.visited).sort().at(-1) || null, title: r.name, place: [r.name, r.city, r.region, r.country].filter(Boolean).join(", ") });
  if (use("purchase")) for (const r of lib.purchases || []) if (r.date) push("purchase", r, { date: r.date, title: r.item, place: r.merchant || "" });
  if (use("txn")) for (const r of lib.txns || []) if (r.date && !r.dupOf) push("txn", r, { date: r.date, title: r.merchant || r.text || "Transaction", place: r.merchant || "" });
  if (use("doc")) for (const r of lib.docs || []) push("doc", r, { date: r.issued || String(r.createdAt || "").slice(0, 10) || null, title: r.title });
  if (use("decision")) for (const r of lib.decisions || []) if (r.date) push("decision", r, { date: r.date, title: r.title });
  // what hasn't happened yet isn't a memory (a saved place without a visit has no date and stays)
  return out.filter((m) => !m.date || m.date <= today);
}
const TYPE = { meeting: "Met up", call: "Call", message: "Messages", outing: "Outing", meal: "Meal", trip: "Trip", conversation: "Conversation", gift: "Gift", celebration: "Celebration", project: "Project together", event: "Event" };

const byDateDesc = (a, b) => String(b.date || "").localeCompare(String(a.date || "")) || a.title.localeCompare(b.title);
const hiddenIn = (settings, ctx) => new Set((settings.hidden || []).filter((h) => h.startsWith(`${ctx}|`)).map((h) => h.slice(ctx.length + 1)));

/**
 * Everything with a person: moments they're on (why "with") and records linked
 * to them (why "linked"), newest first, with the last time and the places you
 * went together. → { items, last, places: [{ place, n }], byKind: { k: n } }
 */
export function recallPerson(personId, lib = {}, settings = {}, today = "9999-12-31") {
  const hide = hiddenIn(settings, `person:${personId}`);
  const items = [];
  for (const m of moments(lib, settings, today)) {
    if (hide.has(`${m.k}:${m.id}`)) continue;
    if (m.people.includes(personId)) items.push({ ...m, why: "with" });
    else if (linksOf(m.k, m.rec).some((l) => l.k === "person" && l.id === personId)) items.push({ ...m, why: "linked" });
  }
  items.sort(byDateDesc);
  const places = new Map();
  for (const m of items) if (m.place) { const p = m.place.split(",")[0].trim(); places.set(p, (places.get(p) || 0) + 1); }
  const byKind = {};
  for (const m of items) byKind[m.k] = (byKind[m.k] || 0) + 1;
  return { items, last: items.find((m) => m.date && m.k !== "note" && m.k !== "place") || null, places: [...places.entries()].map(([place, n]) => ({ place, n })).sort((a, b) => b.n - a.n), byKind };
}

/**
 * A place by the words you type ("athens", "lisbon"): moments whose place
 * words (or trip name) contain every word, newest first, and the last time
 * you were there. Matches are labelled as word matches. → { items, last, trips, restaurants }
 */
export function recallPlace(query, lib = {}, settings = {}, today = "9999-12-31") {
  const q = words(query);
  if (!q.length) return { items: [], last: null, trips: [], restaurants: [] };
  const hide = hiddenIn(settings, `place:${q.join(" ")}`);
  const items = moments(lib, settings, today).filter((m) => {
    if (hide.has(`${m.k}:${m.id}`)) return false;
    const w = new Set(words(`${m.place} ${m.k === "trip" ? m.title : ""}`));
    return q.every((x) => w.has(x));
  }).map((m) => ({ ...m, why: "place" })).sort(byDateDesc);
  return { items, last: items.find((m) => m.date && m.k !== "place") || null, trips: items.filter((m) => m.k === "trip"), restaurants: items.filter((m) => m.k === "restaurant") };
}

/** Places you've written down most, as words to ask about: [{ place, n, last }]. */
export function placeList(lib = {}, settings = {}, today = "9999-12-31") {
  const by = new Map();
  for (const m of moments(lib, settings, today)) {
    for (const part of m.place.split(",").map((x) => x.trim()).filter((x) => x.length > 1 && !/^\d/.test(x))) {
      const key = part.toLowerCase();
      const x = by.get(key) || { place: part, n: 0, last: null };
      x.n += 1; if (m.date && (!x.last || m.date > x.last)) x.last = m.date;
      by.set(key, x);
    }
  }
  return [...by.values()].sort((a, b) => b.n - a.n || String(b.last).localeCompare(String(a.last))).slice(0, 24);
}

/** On this day in earlier years: moments whose date shares today's month and day. → [{ ...moment, yearsAgo }] */
export function onThisDay(lib = {}, settings = {}, today) {
  const md = today.slice(5), y = Number(today.slice(0, 4));
  return moments(lib, settings, today).filter((m) => m.date && m.date.slice(5) === md && m.date < today && m.k !== "txn")
    .map((m) => ({ ...m, yearsAgo: y - Number(m.date.slice(0, 4)), why: "same day" })).sort(byDateDesc);
}

/**
 * Around one record: what it links to and what links to it (linked), moments
 * that share its people (with) and the same day (same day). → { items } newest first, the record itself left out.
 */
export function around(kind, id, lib = {}, settings = {}, today = "9999-12-31") {
  const all = moments(lib, settings, today);
  const self = all.filter((m) => m.k === kind && m.id === id);
  const rec = self[0]?.rec || (lib[`${kind}s`] || []).find((r) => r.id === id);
  if (!rec) return { items: [] };
  const hide = hiddenIn(settings, `rec:${kind}:${id}`);
  const out = new Map();
  const add = (m, why) => { if (m.k === kind && m.id === id) return; if (hide.has(`${m.k}:${m.id}`)) return; const prev = out.get(m.key); const rank = { linked: 0, with: 1, "same day": 2 }; if (!prev || rank[why] < rank[prev.why]) out.set(m.key, { ...m, why }); };
  const mine = new Set(linksOf(kind, rec).map((l) => `${l.k}:${l.id}`));
  const people = new Set(self.flatMap((m) => m.people));
  const days = new Set(self.map((m) => m.date).filter(Boolean));
  for (const m of all) {
    if (mine.has(`${m.k}:${m.id}`) || linksOf(m.k, m.rec).some((l) => l.k === kind && l.id === id) || (kind === "trip" && m.tripId === id)) add(m, "linked");
    else if (m.people.some((p) => people.has(p))) add(m, "with");
    else if (m.date && days.has(m.date)) add(m, "same day");
  }
  return { items: [...out.values()].sort(byDateDesc) };
}

/** The key that hides one memory in one context (Settings → memory.hidden). */
export const hideKey = (context, m) => `${context}|${m.k}:${m.id}`;
