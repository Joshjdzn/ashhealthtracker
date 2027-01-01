/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: People 3.0, the logic (pure; tested in test/s10people.test.js).

   A private, evolving memory of the people in your life: who they are to
   you (several things at once, each with its own time span), what they've
   shared, what you want to ask or do, and the moments you've had together.

   What this never does: score, rank or rate relationships; guess
   personalities, moods or intentions; make "you're neglecting…" claims.
   Catch-up suggestions exist only for people you gave a rhythm to, and are
   worded as an offer, not a debt. Prep for a conversation lists facts you
   recorded (with their date and where they came from), separately from
   suggestions and from what isn't known.
   ────────────────────────────────────────────────────────────────────────── */

const DAY = 86_400_000;
const keyDate = (k) => Date.parse(`${k}T12:00:00Z`);
export const daysBetween = (a, b) => Math.round((keyDate(b) - keyDate(a)) / DAY);
export const addDays = (k, n) => new Date(keyDate(k) + n * DAY).toISOString().slice(0, 10);

export const REL_LABEL = { friend: "Friend", "best friend": "Best friend", family: "Family", partner: "Partner", ex: "Ex", colleague: "Colleague", client: "Client", mentor: "Mentor", mentee: "Mentee", neighbour: "Neighbour", acquaintance: "Acquaintance", other: "Other" };
export const IN_PERSON = new Set(["meeting", "outing", "meal", "trip", "celebration", "event", "project"]);
export const TYPE_LABEL = { meeting: "Met up", call: "Call", message: "Messages", outing: "Outing", meal: "Meal", trip: "Trip", conversation: "Conversation", gift: "Gift", celebration: "Celebration", project: "Project", event: "Event", other: "Moment" };
export const INTEREST_FIELDS = [["movies", "Movies"], ["shows", "Shows"], ["games", "Games"], ["books", "Books"], ["music", "Music"], ["hobbies", "Hobbies"], ["restaurants", "Restaurants"], ["foods", "Food"], ["drinks", "Drinks"], ["colors", "Colours"], ["activities", "Activities"], ["sports", "Sports"], ["travel", "Travel"]];

/** Age from a birthday ("YYYY-MM-DD"); null when the year isn't known ("MM-DD"). */
export function ageOf(birthday, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday || "")) return null;
  let a = Number(today.slice(0, 4)) - Number(birthday.slice(0, 4));
  if (today.slice(5) < birthday.slice(5)) a -= 1;
  return a >= 0 && a < 130 ? a : null;
}
/** The next time a yearly date ("MM-DD" or "YYYY-MM-DD") comes round, today included. Feb 29 falls on Feb 28 in other years. */
export function nextYearly(md, today) {
  const m = String(md || "").match(/(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(today.slice(0, 4));
  const on = (yr) => { let d = `${yr}-${m[1]}-${m[2]}`; if (m[1] === "02" && m[2] === "29" && new Date(`${d}T12:00:00Z`).getUTCMonth() !== 1) d = `${yr}-02-28`; return d; };
  const a = on(y);
  return a >= today ? a : on(y + 1);
}

/** Who someone is to you now, and who they were: current classifications first. */
export function relationsOf(p, today) {
  const rows = (p?.relations || []).filter((r) => r && r.type);
  const now = rows.filter((r) => (!r.since || r.since <= today) && (!r.until || r.until >= today));
  const past = rows.filter((r) => r.until && r.until < today);
  const order = ["partner", "best friend", "family", "friend", "ex", "mentor", "mentee", "colleague", "client", "neighbour", "acquaintance", "other"];
  now.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  if (!rows.length && p?.relation) return { now: [{ type: "other", label: p.relation }], past: [] }; // before Sprint 10: one free-text relation
  return { now: now.map((r) => ({ ...r, label: REL_LABEL[r.type] || r.type })), past: past.map((r) => ({ ...r, label: REL_LABEL[r.type] || r.type })) };
}
export const relationLine = (p, today) => relationsOf(p, today).now.map((r) => r.label).join(" · ");

/** Interactions that include a person, newest first. */
export const interactionsWith = (personId, interactions = []) => interactions.filter((x) => !x.archived && (x.people || []).includes(personId)).sort((a, b) => (b.date + (b.time || "")).localeCompare(a.date + (a.time || "")));

/** When you last saw them in person and last were in touch at all (from interactions you recorded; past only). */
export function lastContact(personId, interactions, today) {
  const mine = interactionsWith(personId, interactions).filter((x) => x.date <= today);
  const seen = mine.find((x) => IN_PERSON.has(x.type));
  return { seen: seen || null, touch: mine[0] || null };
}

/**
 * Catch-up offers: only people you gave a rhythm to (contactEvery), whose last recorded contact is older than it.
 * Someone with no recorded contact but a rhythm gets a gentle "no catch-up recorded yet". Never a score or a ranking;
 * ordered by how long it's been relative to the rhythm you chose. → [{ p, last, days, every, text }]
 */
export function catchUps(people, interactions, today) {
  const out = [];
  for (const p of people) {
    if (p.archived || !p.contactEvery) continue;
    const { touch } = lastContact(p.id, interactions, today);
    if (!touch) { out.push({ p, last: null, days: null, every: p.contactEvery, text: "No catch-up recorded yet" }); continue; }
    const days = daysBetween(touch.date, today);
    if (days >= p.contactEvery) out.push({ p, last: touch, days, every: p.contactEvery, text: `Last in touch ${days < 14 ? `${days} days` : days < 60 ? `${Math.round(days / 7)} weeks` : `${Math.round(days / 30)} months`} ago` });
  }
  return out.sort((a, b) => (b.days == null ? 1e9 : b.days / b.every) - (a.days == null ? 1e9 : a.days / a.every));
}

/** Everything dated about someone that's coming up: birthday, anniversary, their own dates, plans, promises, follow-up. */
export function upcomingFor(p, today, days = 30) {
  const until = addDays(today, days), out = [];
  const yearly = (label, md, kind) => { const d = nextYearly(md, today); if (d && d <= until) out.push({ date: d, label, kind, years: /^\d{4}/.test(md) ? Number(d.slice(0, 4)) - Number(md.slice(0, 4)) : null }); };
  if (p.birthday) yearly("Birthday", p.birthday, "birthday");
  if (p.anniversary) yearly("Anniversary", p.anniversary, "anniversary");
  for (const x of p.dates || []) if (x.date) yearly(x.label, x.date, "date");
  for (const x of p.plans || []) if (!x.done && x.date && x.date >= today && x.date <= until) out.push({ date: x.date, label: x.text, kind: "plan" });
  for (const x of p.promises || []) if (!x.done && x.due && x.due <= until) out.push({ date: x.due, label: `You said you'd: ${x.text}`, kind: "promise", overdue: x.due < today });
  if (p.followUp && p.followUp <= until) out.push({ date: p.followUp, label: "Follow up", kind: "followup", overdue: p.followUp < today });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Before you see someone: what you know, with where it came from and when. Items: { text, kind: "fact" | "note" |
 * "suggestion" | "unknown", source, date, href }. Facts are things you recorded; notes are your free text; suggestions
 * are offered (clearly labelled); unknowns say what isn't recorded rather than guessing.
 */
export function prepFor(p, { interactions = [], events = [], trips = [], people = [], me = {}, today }) {
  const sec = [];
  const push = (id, title, items) => { if (items.length) sec.push({ id, title, items }); };
  const mine = interactionsWith(p.id, interactions).filter((x) => x.date <= today);
  const { seen, touch } = lastContact(p.id, interactions, today);
  const last = [];
  if (seen) last.push({ text: `${TYPE_LABEL[seen.type] || "Saw them"}${seen.title ? `: ${seen.title}` : ""}${seen.place && !String(seen.title || "").toLowerCase().includes(String(seen.place).toLowerCase()) ? ` at ${seen.place}` : ""}`, kind: "fact", source: "Your timeline", date: seen.date });
  if (touch && touch !== seen) last.push({ text: `Last in touch: ${TYPE_LABEL[touch.type] || "contact"}${touch.title ? ` (${touch.title})` : ""}`, kind: "fact", source: "Your timeline", date: touch.date });
  if (!touch) last.push({ text: "No time together recorded yet", kind: "unknown", source: "Your timeline" });
  push("last", "Last time", last);
  push("updates", "What they've shared recently", (p.updates || []).slice().sort((a, b) => String(b.on || "").localeCompare(String(a.on || ""))).slice(0, 5).map((u) => ({ text: u.text, kind: "fact", source: "You noted", date: u.on || null })));
  const coming = upcomingFor(p, today, 30).map((x) => ({ text: `${x.label}${x.years ? ` (${x.years})` : ""}`, kind: "fact", source: x.kind === "promise" || x.kind === "plan" || x.kind === "followup" ? "You noted" : "Their dates", date: x.date }));
  const name = (p.name || "").toLowerCase();
  for (const ev of events) {
    if (ev.archived || ev.status === "cancelled" || !ev.start || ev.start < today || ev.start > addDays(today, 30)) continue;
    const withThem = (ev.attendees || []).some((a) => p.email && a.email?.toLowerCase() === p.email.toLowerCase()) || (name && name.length > 2 && String(ev.title || "").toLowerCase().includes(name.split(" ")[0]));
    if (withThem) coming.push({ text: ev.title, kind: "fact", source: "Your calendar", date: ev.start, href: "#/calendar" });
  }
  for (const t of trips) if ((t.with || []).includes(p.id) && t.end >= today && t.status !== "cancelled") coming.push({ text: `Trip: ${t.name}`, kind: "fact", source: "Travel", date: t.start, href: `#/trip?id=${encodeURIComponent(t.id)}` });
  push("coming", "Coming up", coming.sort((a, b) => String(a.date).localeCompare(String(b.date))).slice(0, 6));
  push("ask", "You wanted to ask", (p.questions || []).filter((q) => !q.done).slice(0, 6).map((q) => ({ text: q.text, kind: "note", source: "You noted", date: q.on || null })));
  push("promises", "You said you'd", (p.promises || []).filter((x) => !x.done).slice(0, 5).map((x) => ({ text: x.text, kind: "note", source: "You noted", date: x.due || null, overdue: !!(x.due && x.due < today) })));
  push("plans", "Plans you talked about", (p.plans || []).filter((x) => !x.done).slice(0, 5).map((x) => ({ text: x.text, kind: "note", source: "You noted", date: x.date || null })));
  // shared interests: theirs that match yours (what you told Ash HQ you like), plainly matched, no inference
  const mineSet = new Set((me.interests || []).map((s) => String(s).toLowerCase().trim()).filter(Boolean));
  const shared = [];
  for (const [f, label] of INTEREST_FIELDS) for (const v of p[f] || []) if (mineSet.has(String(v).toLowerCase().trim())) shared.push({ text: `${v} (${label.toLowerCase()})`, kind: "fact", source: "Their interests and yours" });
  if (!shared.length && (p.topics || []).length) for (const tp of p.topics.slice(0, 4)) shared.push({ text: tp, kind: "note", source: "Topics you noted" });
  push("shared", "Things you have in common", shared.slice(0, 6));
  const mem = mine.filter((x) => x.notes || x.highlight).slice(0, 3).map((x) => ({ text: `${x.title || TYPE_LABEL[x.type]}: ${String(x.notes || "").slice(0, 160)}`, kind: "fact", source: "Your timeline", date: x.date }));
  push("memories", "Memories", mem);
  if (p.remember?.length) push("remember", "Remember", p.remember.slice(0, 5).map((r) => ({ text: r.text, kind: "note", source: "You noted", date: r.on || null })));
  // one suggestion at most, clearly labelled, from recorded facts only
  const sug = [];
  const openQ = (p.questions || []).find((q) => !q.done);
  if (openQ) sug.push({ text: `Maybe ask: ${openQ.text}`, kind: "suggestion", source: "From your questions" });
  else if ((p.updates || []).length) { const u = p.updates.slice().sort((a, b) => String(b.on || "").localeCompare(String(a.on || "")))[0]; sug.push({ text: `Maybe ask how this went: ${u.text}`, kind: "suggestion", source: "From what they shared", date: u.on || null }); }
  push("suggest", "Suggestion", sug);
  return sec;
}

/** Circles: your own groups (tags), then current relationship types, each with its people. → [{ id, label, people }] */
export function circlesOf(people, today) {
  const by = new Map();
  const add = (id, label, p) => { if (!by.has(id)) by.set(id, { id, label, people: [] }); if (!by.get(id).people.includes(p)) by.get(id).people.push(p); };
  for (const p of people) {
    if (p.archived) continue;
    for (const c of p.circles || []) add(`c:${c.toLowerCase()}`, /[A-Z]/.test(c) ? c : c.charAt(0).toUpperCase() + c.slice(1), p);
    for (const r of relationsOf(p, today).now) add(`r:${r.type}`, r.label, p);
  }
  // a relationship type that's also one of your circles ("Family") shows once, as the circle
  for (const id of [...by.keys()]) if (id.startsWith("r:")) { const c = by.get(`c:${by.get(id).label.toLowerCase()}`); if (c) { for (const p of by.get(id).people) if (!c.people.includes(p)) c.people.push(p); by.delete(id); } }
  return [...by.values()].sort((a, b) => (a.id.startsWith("c:") === b.id.startsWith("c:") ? b.people.length - a.people.length : a.id.startsWith("c:") ? -1 : 1));
}

/** Connections between people you know: their ties, and people who share a circle. → [{ a, b, rel, kind }] */
export function edgesOf(people) {
  const ids = new Set(people.map((p) => p.id));
  const out = [], seen = new Set();
  for (const p of people) for (const t of p.ties || []) {
    if (!ids.has(t.person) || t.person === p.id) continue;
    const k = [p.id, t.person].sort().join("|");
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ a: p.id, b: t.person, rel: t.rel || "knows", kind: "tie" });
  }
  return out;
}

/**
 * A map layout that doesn't rank anyone: you in the middle, each circle a sector, people evenly placed in it on one
 * ring (distance means nothing). Deterministic, so the map doesn't jump between draws. → { nodes, edges, sectors }
 */
export function mapLayout(people, today, { w = 720, h = 520, circle = null } = {}) {
  const live = people.filter((p) => !p.archived);
  const groups = circlesOf(live, today);
  const primary = new Map();
  for (const g of groups) for (const p of g.people) if (!primary.has(p.id)) primary.set(p.id, g.id);
  const sectorsUsed = groups.filter((g) => [...primary.values()].includes(g.id));
  const none = live.filter((p) => !primary.has(p.id));
  const sectors = [...sectorsUsed.map((g) => ({ id: g.id, label: g.label, people: g.people.filter((p) => primary.get(p.id) === g.id) })), ...(none.length ? [{ id: "none", label: "Not in a circle", people: none }] : [])];
  const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 56;
  const total = Math.max(1, sectors.reduce((a, s) => a + s.people.length, 0));
  let angle = -Math.PI / 2;
  const nodes = [], secs = [];
  for (const s of sectors) {
    const span = (s.people.length / total) * Math.PI * 2;
    const ppl = s.people.slice().sort((a, b) => a.name.localeCompare(b.name));
    ppl.forEach((p, i) => {
      const a = angle + span * ((i + 0.5) / ppl.length);
      const ring = ppl.length > 10 && i % 2 ? R * 0.72 : R; // two staggered rings only to avoid overlap
      nodes.push({ id: p.id, name: p.name, x: Math.round(cx + Math.cos(a) * ring), y: Math.round(cy + Math.sin(a) * ring), sector: s.id, dim: !!circle && !(circlesOf([p], today).some((g) => g.id === circle)), fav: !!p.favorite });
    });
    secs.push({ id: s.id, label: s.label, a0: angle, a1: angle + span, lx: Math.round(cx + Math.cos(angle + span / 2) * (R - 52)), ly: Math.round(cy + Math.sin(angle + span / 2) * (R - 52) + 4), n: s.people.length });
    angle += span;
  }
  return { nodes, edges: edgesOf(live), sectors: secs, cx, cy, R };
}

/** Interests two or more people share (for a group plan). → [{ value, field, people }] */
export function sharedAmong(group) {
  const by = new Map();
  for (const p of group) for (const [f] of INTEREST_FIELDS) for (const v of p[f] || []) {
    const k = `${f}|${String(v).toLowerCase().trim()}`;
    if (!by.has(k)) by.set(k, { value: v, field: f, people: [] });
    if (!by.get(k).people.includes(p)) by.get(k).people.push(p);
  }
  return [...by.values()].filter((x) => x.people.length >= 2).sort((a, b) => b.people.length - a.people.length);
}

/** Open follow-ups across everyone: questions, promises, plans and follow-up dates (for Plans & follow-ups). */
export function openItems(people, today) {
  const out = [];
  for (const p of people) {
    if (p.archived) continue;
    for (const x of p.promises || []) if (!x.done) out.push({ p, kind: "promise", text: x.text, date: x.due || null, id: x.id, overdue: !!(x.due && x.due < today) });
    for (const x of p.plans || []) if (!x.done) out.push({ p, kind: "plan", text: x.text, date: x.date || null, id: x.id });
    if (p.followUp) out.push({ p, kind: "followup", text: "Follow up", date: p.followUp, overdue: p.followUp < today });
  }
  return out.sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
}

/** Gift ideas with the occasion that's next (birthday or another yearly date), for gift planning. */
export function giftPlan(people, today, days = 90) {
  return people.filter((p) => !p.archived && (p.gifts || []).length).map((p) => ({ p, next: upcomingFor(p, today, days).find((x) => ["birthday", "anniversary", "date"].includes(x.kind)) || null, ideas: p.gifts }))
    .sort((a, b) => (a.next?.date || "9999").localeCompare(b.next?.date || "9999"));
}
