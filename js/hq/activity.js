/* Ash HQ: the unified activity timeline (Sprint 11 §18). Pure and Node-importable.
   One view across departments, built fresh from the records that already
   hold the facts. It stores nothing and copies nothing, and every item links
   to the record it came from.

   Rules:
   - Journals are never listed. Health is limited to medical records
     (appointments, results, vaccinations) and respects their privacy group.
   - Private groups (money, people, trips, documents, decisions, medical) are
     shown only when `privateOk` (the owner's "Private items in search"
     setting), and anything marked private only then too.
   - Spending is one line per day (the total out and how many payments), not
     a line per transaction.
   - Items from Specular HQ and Entertainment OS are received copies, labelled
     with their app; business summaries appear only if you receive them.
   - A future item is "planned", never done; a cancelled one isn't listed. */
import { eventsBetween } from "./time.js";
import { addDays, daysBetween } from "./recur.js";

export const SOURCES = {
  event: { label: "Calendar", dept: "time", ico: "calendar" },
  money: { label: "Money", dept: "wealth", ico: "wallet", group: "finance" },
  trip: { label: "Trips", dept: "travel", ico: "plane", group: "travel" },
  booking: { label: "Bookings", dept: "travel", ico: "ticket", group: "travel" },
  experience: { label: "Experiences", dept: "lifestyle", ico: "star", group: "relationships" },
  people: { label: "Time with people", dept: "people", ico: "users", group: "relationships" },
  project: { label: "Projects", dept: "goals", ico: "layers" },
  goal: { label: "Goals", dept: "goals", ico: "target" },
  learning: { label: "Learning", dept: "mind", ico: "book" },
  medical: { label: "Health records", dept: "health", ico: "steth", group: "medical" },
  doc: { label: "Documents", dept: "lifestyle", ico: "file", group: "documents" },
  decision: { label: "Decisions", dept: "mind", ico: "scale", group: "private" },
  entertainment: { label: "Entertainment OS", dept: "overview", ico: "play" },
  business: { label: "Specular HQ", dept: "overview", ico: "network" },
};
export const ZOOMS = ["day", "week", "month", "year"];

const isKey = (k) => typeof k === "string" && /^\d{4}-\d{2}-\d{2}$/.test(k);
const clip = (s, n = 160) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const moneyText = (n, cur = "USD") => { try { return new Intl.NumberFormat("en-US", { style: "currency", currency: cur, maximumFractionDigits: Math.abs(n) < 1000 ? 2 : 0 }).format(Math.abs(n)); } catch { return `${Math.abs(n).toFixed(2)} ${cur}`; } };
const enc = encodeURIComponent;
const ok = (r) => r && !r.archived && !r.deleted;

/** The date range a zoom shows around an anchor day. Weeks start on Monday. → { from, to, prev, next, zoom, anchor } */
export function rangeOf(zoom, anchor) {
  const z = ZOOMS.includes(zoom) ? zoom : "week";
  const a = isKey(anchor) ? anchor : "2027-01-01";
  let from, to, prev, next;
  if (z === "day") { from = to = a; prev = addDays(a, -1); next = addDays(a, 1); }
  else if (z === "week") {
    const wd = (new Date(`${a}T12:00:00Z`).getUTCDay() + 6) % 7;
    from = addDays(a, -wd); to = addDays(from, 6); prev = addDays(from, -7); next = addDays(from, 7);
  } else if (z === "month") {
    from = `${a.slice(0, 7)}-01`;
    const y = Number(a.slice(0, 4)), m = Number(a.slice(5, 7));
    to = `${a.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
    prev = `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, "0")}-01`;
    next = addDays(to, 1);
  } else { from = `${a.slice(0, 4)}-01-01`; to = `${a.slice(0, 4)}-12-31`; prev = `${Number(a.slice(0, 4)) - 1}-01-01`; next = `${Number(a.slice(0, 4)) + 1}-01-01`; }
  return { zoom: z, anchor: a, from, to, prev, next };
}

/**
 * Every item in [from, to] from the records given.
 * d: { events, txns, trips, reservations, experiences, interactions, people, projects, goals, studies, topics, docs,
 *      appointments, labresults, vaccinations, decisions, bridged }
 * → [{ id, src, date, end?, time?, title, detail, href, people: [ids], tripId?, highlight, planned, group }]
 */
export function activityItems(d, { from, to, today, cur = "USD", privateOk = false } = {}) {
  const out = [];
  const inR = (k) => isKey(k) && k >= from && k <= to;
  const allowed = (src, rec) => { const g = SOURCES[src]?.group; return (!g || privateOk) && (!rec?.private || privateOk); };
  const push = (src, rec, x) => { if (!allowed(src, rec)) return; out.push({ src, group: SOURCES[src].group || null, people: [], highlight: false, ...x, planned: x.planned ?? (x.date > today) }); };
  const personName = new Map((d.people || []).map((p) => [p.id, p.preferred || p.name]));

  // calendar: each occurrence in range (recurring ones included); events copied from other calendars say so
  for (const o of eventsBetween((d.events || []).filter((e) => ok(e)), from, to)) {
    if (!inR(o.date)) continue;
    push("event", o.ev, { id: `ev:${o.id}`, date: o.date, end: o.multi ? o.end : undefined, time: o.allDay ? null : o.ev.startTime || null, title: clip(o.ev.title, 200), detail: [o.ev.location, o.ev.feed ? `from ${o.ev.feed}` : ""].filter(Boolean).join(" · "), href: `#/calendar?v=day&d=${o.date}`, refId: o.ev.id });
  }
  // money: one line per day: what went out (spending only: transfers and card payments aren't spending)
  const byDay = new Map();
  for (const t of d.txns || []) {
    if (!ok(t) || !inR(t.date) || !(Number(t.amount) < 0) || ["transfer", "payment"].includes(t.kind)) continue;
    const x = byDay.get(t.date) || { out: 0, n: 0, top: new Map(), priv: false };
    x.out += -Number(t.amount); x.n++; x.priv ||= !!t.private;
    const m = t.merchant || t.category || "Other"; x.top.set(m, (x.top.get(m) || 0) + -Number(t.amount));
    byDay.set(t.date, x);
  }
  for (const [k, x] of byDay) {
    const top = [...x.top.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([m]) => m);
    push("money", { private: x.priv }, { id: `money:${k}`, date: k, title: `${moneyText(x.out, cur)} spent`, detail: `${x.n} payment${x.n === 1 ? "" : "s"}: ${top.join(", ")}${x.top.size > 3 ? "…" : ""}`, href: `#/transactions?m=${k.slice(0, 7)}`, basis: "recorded" });
  }
  // trips (their span) and bookings
  for (const t of d.trips || []) {
    if (!ok(t) || t.status === "cancelled" || t.status === "idea" || !isKey(t.start)) continue;
    const end = isKey(t.end) ? t.end : t.start;
    if (end < from || t.start > to) continue;
    push("trip", t, { id: `trip:${t.id}`, date: t.start < from ? from : t.start, end, title: clip(t.name, 200), detail: [t.destination, t.start < from ? `since ${t.start}` : "", daysBetween(t.start, end) ? `${daysBetween(t.start, end) + 1} days` : ""].filter(Boolean).join(" · "), href: `#/trip?id=${enc(t.id)}`, tripId: t.id, highlight: t.status === "done", planned: t.start > today });
  }
  for (const r of d.reservations || []) {
    const k = String(r.start || r.date || "").slice(0, 10);
    if (!ok(r) || r.status === "cancelled" || !inR(k)) continue;
    push("booking", r, { id: `res:${r.id}`, date: k, time: String(r.start || "").slice(11, 16) || null, title: clip(r.name, 200), detail: [r.type, r.provider].filter(Boolean).join(" · "), href: r.tripId ? `#/trip?id=${enc(r.tripId)}` : "#/travel", tripId: r.tripId || undefined, people: (r.travelers || []).filter((x) => x !== "me") });
  }
  // lived experiences and moments with people
  for (const e of d.experiences || []) {
    if (!ok(e) || !inR(e.date) || (e.status && e.status !== "done" && e.date <= today)) continue;
    push("experience", e, { id: `exp:${e.id}`, date: e.date, end: isKey(e.endDate) ? e.endDate : undefined, title: clip(e.title, 200), detail: [e.place, e.with].filter(Boolean).join(" · "), href: "#/archive", people: e.people || [], tripId: e.tripId || undefined, highlight: !!(e.highlight || e.favorite) });
  }
  for (const i of d.interactions || []) {
    if (!ok(i) || !inR(i.date)) continue;
    const names = (i.people || []).map((id) => personName.get(id)).filter(Boolean);
    push("people", i, { id: `int:${i.id}`, date: i.date, time: i.time || null, title: clip(i.title || `${i.type || "Time"} with ${names.join(", ") || "someone"}`, 200), detail: [names.join(", "), i.place].filter(Boolean).join(" · "), href: i.people?.[0] ? `#/person?id=${enc(i.people[0])}&tab=timeline` : "#/people", people: i.people || [], highlight: !!i.highlight });
  }
  // projects (start, finish, milestones) and goals (completed, milestones done)
  for (const p of d.projects || []) {
    if (!ok(p)) continue;
    if (inR(p.start)) push("project", p, { id: `pj:${p.id}:start`, date: p.start, title: `Started ${clip(p.title, 160)}`, detail: "Project", href: "#/projects" });
    if (p.status === "done" && inR(p.doneOn)) push("project", p, { id: `pj:${p.id}:done`, date: p.doneOn, title: `Finished ${clip(p.title, 160)}`, detail: "Project", href: "#/projects", highlight: true });
    for (const m of p.milestones || []) {
      const k = m.done ? m.doneOn : m.due;
      if (inR(k) && (m.done || k > today)) push("project", p, { id: `pj:${p.id}:${m.id || m.title}`, date: k, title: clip(m.title, 160), detail: `${m.done ? "Milestone reached" : "Milestone due"} · ${clip(p.title, 80)}`, href: "#/projects", planned: !m.done });
    }
  }
  for (const g of d.goals || []) {
    if (!ok(g)) continue;
    if (g.status === "completed" && inR(g.completedOn)) push("goal", g, { id: `goal:${g.id}`, date: g.completedOn, title: `Completed ${clip(g.title, 160)}`, detail: "Goal", href: "#/goals", highlight: true });
    for (const m of g.milestones || []) if (m.done && inR(m.doneOn)) push("goal", g, { id: `goal:${g.id}:${m.id || m.title}`, date: m.doneOn, title: clip(m.title, 160), detail: `Milestone · ${clip(g.title, 80)}`, href: "#/goals" });
  }
  // learning: study sessions (minutes added up per day and subject)
  const topic = new Map((d.topics || []).map((t) => [t.id, t.title || t.name]));
  const study = new Map();
  for (const s of d.studies || []) {
    if (!ok(s) || !inR(s.date)) continue;
    const key = `${s.date}|${s.topicId || s.what || ""}`;
    const x = study.get(key) || { date: s.date, min: 0, n: 0, what: topic.get(s.topicId) || s.what || "Study" };
    x.min += s.minutes || 0; x.n++; study.set(key, x);
  }
  for (const [key, x] of study) push("learning", null, { id: `study:${key}`, date: x.date, title: clip(x.what, 160), detail: `${x.min ? `${x.min} min` : ""}${x.n > 1 ? `${x.min ? " · " : ""}${x.n} sessions` : ""}` || "Study session", href: "#/learning" });
  // medical records (the medical privacy group)
  for (const a of d.appointments || []) if (ok(a) && a.status !== "cancelled" && inR(a.date)) push("medical", a, { id: `appt:${a.id}`, date: a.date, time: a.time || null, title: clip(a.reason || `${a.type || "Medical"} appointment`, 160), detail: "Appointment", href: "#/medical" });
  for (const l of d.labresults || []) if (ok(l) && inR(l.date)) push("medical", l, { id: `lab:${l.id}`, date: l.date, title: clip(l.test, 160), detail: "Result recorded", href: `#/medical?t=labs&test=${enc(l.test)}` });
  for (const v of d.vaccinations || []) if (ok(v) && inR(v.date)) push("medical", v, { id: `vac:${v.id}`, date: v.date, title: clip(v.name, 160), detail: "Vaccination", href: "#/medical?t=vaccines" });
  // documents: added, and expiring
  for (const doc of d.docs || []) {
    if (!ok(doc)) continue;
    const added = String(doc.createdAt || "").slice(0, 10);
    if (inR(added)) push("doc", doc, { id: `doc:${doc.id}:add`, date: added, title: clip(doc.title, 160), detail: "Document added", href: "#/documents" });
    if (inR(doc.expires)) push("doc", doc, { id: `doc:${doc.id}:exp`, date: doc.expires, title: clip(doc.title, 160), detail: doc.expires > today ? "Expires" : "Expired", href: "#/documents" });
  }
  // decisions (the day made, and the review date)
  for (const x of d.decisions || []) {
    if (!ok(x)) continue;
    if (inR(x.date)) push("decision", x, { id: `dec:${x.id}`, date: x.date, title: clip(x.title, 160), detail: x.chosen ? `Chose: ${clip(x.chosen, 80)}` : "Decision", href: "#/decisions" });
    if (inR(x.reviewOn) && x.status !== "reviewed") push("decision", x, { id: `dec:${x.id}:rev`, date: x.reviewOn, title: clip(x.title, 160), detail: "Review the outcome", href: "#/decisions", planned: true });
  }
  // received copies from other apps: entertainment you finished or planned; business deadlines, meetings and summaries
  for (const b of d.bridged || []) {
    if (!ok(b) || b.hidden || !b.payload) continue;
    const p = b.payload;
    if (b.app === "entertainment-os") {
      const k = String(p.completedAt || p.start || p.date || "").slice(0, 10);
      if (!inR(k) || !["completed", "activity", "release", "planned"].includes(b.type)) continue;
      push("entertainment", b, { id: `br:${b.id}`, date: k, title: clip(p.title, 160), detail: { completed: "Finished", activity: `${p.minutes ? `${p.minutes} min` : "Activity"}`, release: "Release", planned: "Planned" }[b.type], href: "#/ecosystem", ext: /^https:\/\//.test(p.url || "") ? p.url : null, highlight: b.type === "completed" });
    } else if (b.app === "specular-hq") {
      const k = String(p.due || p.date || p.start || (b.type === "workload" ? p.weekStart : "") || "").slice(0, 10);
      if (!inR(k) || !["deadline", "meeting", "commitment", "production", "workload"].includes(b.type)) continue;
      push("business", b, { id: `br:${b.id}`, date: k, title: b.type === "workload" ? `Business week: ${Math.round((p.plannedMinutes || 0) / 60)} h planned` : clip(p.title, 160), detail: { deadline: "Deadline", meeting: "Meeting", commitment: "Commitment", production: "Production", workload: "Summary" }[b.type] + (p.project ? ` · ${clip(p.project, 60)}` : ""), href: "#/ecosystem", ext: /^https:\/\//.test(p.url || "") ? p.url : null });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || String(a.time || "").localeCompare(String(b.time || "")) || a.title.localeCompare(b.title));
}

/** Filters: sources to show (none = all), departments, words, highlights only. */
export function filterActivity(items, { sources = [], depts = [], q = "", highlights = false } = {}) {
  const ws = String(q || "").toLowerCase().split(/\s+/).filter((w) => w.length >= 2);
  return items.filter((x) => (!sources.length || sources.includes(x.src)) && (!depts.length || depts.includes(SOURCES[x.src]?.dept)) && (!highlights || x.highlight)
    && (!ws.length || ws.every((w) => `${x.title} ${x.detail}`.toLowerCase().includes(w))));
}

/** Group for display: by day (day, week, month zooms) or by month (year zoom). → [{ key, items }] */
export function groupActivity(items, zoom) {
  const byKey = new Map();
  for (const x of items) { const k = zoom === "year" ? x.date.slice(0, 7) : x.date; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(x); }
  return [...byKey.entries()].map(([key, list]) => ({ key, items: list }));
}

/** Items that share a trip or a person with x, or fall on its day (x excluded), most related first. */
export function relatedTo(x, items, { max = 6 } = {}) {
  const score = (y) => (x.tripId && y.tripId === x.tripId ? 3 : 0) + (x.people || []).filter((p) => (y.people || []).includes(p)).length * 2 + (y.date === x.date ? 1 : 0);
  return items.filter((y) => y.id !== x.id).map((y) => ({ y, s: score(y) })).filter((r) => r.s > 0).sort((a, b) => b.s - a.s || a.y.date.localeCompare(b.y.date)).slice(0, max).map((r) => r.y);
}

/** "On this day" from earlier years: lived highlights only (experiences, finished trips, goals, projects). */
export function onThisDay(d, day, opts = {}) {
  const md = day.slice(5);
  const years = [];
  for (let y = Number(day.slice(0, 4)) - 1; y >= Number(day.slice(0, 4)) - 15; y--) {
    const k = `${y}-${md}`;
    if (!isKey(k) || k.slice(5) !== md) continue;
    const hits = activityItems(d, { ...opts, from: k, to: k, today: day }).filter((x) => x.highlight && ["experience", "trip", "goal", "project", "people", "entertainment"].includes(x.src));
    if (hits.length) years.push({ year: y, date: k, items: hits.slice(0, 3) });
  }
  return years;
}

/** Counts per source for the filter chips. */
export const sourceCounts = (items) => items.reduce((m, x) => ((m[x.src] = (m[x.src] || 0) + 1), m), {});
