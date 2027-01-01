/* ──────────────────────────────────────────────────────────────────────────
   Sprint 11 §4: the life orchestrator (pure, tested in
   test/s11orchestrator.test.js). It reads across departments and says
   where things meet: a business deadline during a trip, goals asking for
   more hours than the calendar has, commitments before a big purchase,
   documents to prepare before going abroad, a friend overdue for a catch-up
   and a free evening to do it, a release on a free night, two events at
   once, the same task twice, an appointment that needs preparing.

   Every signal says what it rests on:
     confirmed   records you keep (an event, a booking, a deadline shared by
                 Specular HQ)
     estimate    your own estimates (task minutes, a goal's hours a week)
     suggestion  a possibility Ash HQ noticed (a free evening), yours to take
   Nothing is moved, booked or sent. Schedule proposals place flexible work
   in your free time in a few different ways; choosing one adds local
   calendar blocks only when you press Apply, and never touches an event
   from another calendar.
   ────────────────────────────────────────────────────────────────────────── */
import { dayAvailability } from "./schedule.js";
import { conflictsOn } from "./time.js";
import { nameScore } from "./links.js";

const addDays = (k, n) => { const d = new Date(`${k}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const weekday = (k) => new Date(`${k}T12:00:00Z`).getUTCDay();
const hm = (s) => { const [h, m] = String(s || "0:0").split(":").map(Number); return h * 60 + (m || 0); };
const rangeDays = (a, n) => Array.from({ length: n }, (_, i) => addDays(a, i));
const plural = (n, w, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;
const hours = (min) => Math.round((min / 60) * 10) / 10;
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Jan 7", with the year when it isn't this year's. */
const dt = (k, today) => (k ? `${MO[Number(k.slice(5, 7)) - 1]} ${Number(k.slice(8, 10))}${today && k.slice(0, 4) !== today.slice(0, 4) ? `, ${k.slice(0, 4)}` : ""}` : "");

/** Your working and personal windows for a day, from Settings → Time (personal time is outside work, 07:00–22:00). */
export function windowsOf(k, hqTime = {}) {
  const work = (hqTime.workDays || [1, 2, 3, 4, 5]).includes(weekday(k));
  const ws = hm(hqTime.workStart || "09:00"), we = hm(hqTime.workEnd || "17:30");
  const P0 = 7 * 60, P1 = 22 * 60;
  return work ? { work: [{ s: ws, f: we }], personal: [{ s: P0, f: ws }, { s: we, f: P1 }] } : { work: [], personal: [{ s: 9 * 60, f: 21 * 60 }] };
}
/** Free stretches of a day in a kind of window: [{ s, f }] (calendar events and protected blocks taken out). */
export function freeIn(events, k, kind, hqTime = {}, { away = false, minLen = 30 } = {}) {
  const out = [];
  for (const w of windowsOf(k, hqTime)[kind]) for (const seg of dayAvailability(events, k, w, { hqTime, away })) if (seg.state === "free" && seg.f - seg.s >= minLen) out.push({ s: seg.s, f: seg.f });
  return out;
}
const awayOn = (trips, k) => trips.some((t) => !t.archived && t.status !== "cancelled" && t.start && t.start <= k && (t.end || t.start) >= k);

/**
 * Where departments meet, newest concern first. Input (plain data):
 * { today, events, tasks, trips, bridged, goals, people, interactions, docs, bills, purchases, appointments, loans, hqTime, largeAt, cash }
 * → [{ id, kind, level: "attention" | "prepare" | "info", title, why, basis, evidence: [{ k, id, label }], href }]
 */
export function coordinate(d) {
  const { today, events = [], tasks = [], trips = [], bridged = [], goals = [], people = [], interactions = [], docs = [], bills = [], purchases = [], appointments = [], hqTime = {}, largeAt = 500, cash = null } = d;
  const out = [];
  const live = (xs) => xs.filter((x) => x && !x.archived);
  const upcomingTrips = live(trips).filter((t) => t.status !== "cancelled" && t.start && (t.end || t.start) >= today && t.start <= addDays(today, 60));

  // a) business commitments shared by Specular HQ that fall during a trip
  for (const t of upcomingTrips) {
    const end = t.end || t.start;
    const hits = bridged.filter((b) => !b.deleted && !b.hidden && b.app === "specular-hq" && ["deadline", "meeting", "commitment", "production"].includes(b.type) && (() => { const dt = String(b.payload?.due || b.payload?.date || b.payload?.start || "").slice(0, 10); return dt && dt >= t.start && dt <= end; })());
    if (hits.length) out.push({ id: `trip-biz:${t.id}`, kind: "conflict", level: "attention", title: `${plural(hits.length, "business commitment")} during ${t.name}`, why: hits.map((b) => `${b.payload?.title || b.type} (${dt(String(b.payload?.due || b.payload?.date || b.payload?.start).slice(0, 10), today)})`).join(", "), basis: "confirmed", evidence: [{ k: "trip", id: t.id, label: t.name }, ...hits.map((b) => ({ k: "bridged", id: b.id, label: b.payload?.title || b.type }))], href: `#/trip?id=${encodeURIComponent(t.id)}` });
    // your own timed events and tasks due while you're away
    const evs = events.filter((e) => !e.cancelled && e.status !== "cancelled" && !e.allDay && e.start >= t.start && e.start <= end && !/flight|hotel|check.?in|travel/i.test(e.title || ""));
    const due = live(tasks).filter((x) => x.status === "open" && x.type !== "idea" && x.due && x.due >= t.start && x.due <= end && x.tripId !== t.id);
    if (evs.length || due.length) out.push({ id: `trip-own:${t.id}`, kind: "conflict", level: "prepare", title: `While you're on ${t.name}: ${[evs.length ? plural(evs.length, "event") : "", due.length ? `${plural(due.length, "task")} due` : ""].filter(Boolean).join(" and ")}`, why: [...evs.map((e) => e.title), ...due.map((x) => x.title)].slice(0, 4).join(", "), basis: "confirmed", evidence: [...evs.map((e) => ({ k: "event", id: e.id, label: e.title })), ...due.map((x) => ({ k: "task", id: x.id, label: x.title }))].slice(0, 8), href: "#/calendar" });
  }

  // b) documents before going abroad: an identity document that expires before, or within six months after, the trip
  for (const t of upcomingTrips.filter((x) => x.international || (x.destinations || []).some((dd) => dd.country) || /international|abroad/i.test(x.purpose || ""))) {
    const end = t.end || t.start;
    const ids = live(docs).filter((x) => x.identity || /passport/i.test(x.title || ""));
    const short = ids.filter((x) => x.expires && x.expires < addDays(end, 183));
    if (!ids.length) out.push({ id: `trip-docs:${t.id}`, kind: "prepare", level: "prepare", title: `Passport for ${t.name}`, why: "No passport or ID is recorded in Documents. Many countries want six months left after you leave.", basis: "suggestion", evidence: [{ k: "trip", id: t.id, label: t.name }], href: "#/documents" });
    else for (const x of short) out.push({ id: `trip-doc:${t.id}:${x.id}`, kind: "prepare", level: "attention", title: x.expires < today ? `${x.title} has expired: renew before ${t.name}` : `${x.title} expires ${x.expires < end ? "before" : "soon after"} ${t.name}`, why: `${x.expires < today ? "It expired" : "It expires"} ${dt(x.expires, today)}; many countries want six months left after you leave.`, basis: "confirmed", evidence: [{ k: "doc", id: x.id, label: x.title }, { k: "trip", id: t.id, label: t.name }], href: "#/documents" });
  }

  // c) goals asking for more hours a week than your calendar has free (estimates against the calendar)
  const asked = live(goals).filter((g) => ["active", "planned"].includes(g.status || "active") && g.hoursPerWeek > 0);
  if (asked.length) {
    const need = asked.reduce((a, g) => a + g.hoursPerWeek * 60, 0);
    const week = rangeDays(today, 7);
    const free = week.reduce((a, k) => a + freeIn(events, k, "personal", hqTime, { away: awayOn(trips, k) }).reduce((b, x) => b + x.f - x.s, 0), 0);
    if (need > free) out.push({ id: "goal-hours", kind: "capacity", level: "attention", title: `Goals ask ${hours(need)} h this week; about ${hours(free)} h of personal time is free`, why: asked.map((g) => `${g.title}: ${g.hoursPerWeek} h`).join(", "), basis: "estimate", evidence: asked.map((g) => ({ k: "goal", id: g.id, label: g.title })), href: "#/orchestrate?t=capacity" });
  }

  // d) commitments before a large purchase you're considering
  const big = live(purchases).filter((p) => p.status === "wishlist" && Number(p.amount) >= largeAt);
  if (big.length) {
    const soon = live(bills).filter((b) => b.status === "active" && b.due && b.due >= today && b.due <= addDays(today, 30));
    const owed = soon.reduce((a, b) => a + (Number(b.amount) || 0), 0);
    for (const p of big) out.push({ id: `buy:${p.id}`, kind: "money", level: "info", title: `Before ${p.item}: ${soon.length ? `${plural(soon.length, "bill")} due in 30 days` : "no bills due in 30 days"}`, why: `${p.item} is ${p.amount}${p.currency ? ` ${p.currency}` : ""}; bills in the next 30 days add up to ${Math.round(owed)}${cash != null ? `; cash and savings you recorded: ${Math.round(cash)}` : ""}.`, basis: "confirmed", evidence: [{ k: "purchase", id: p.id, label: p.item }, ...soon.slice(0, 4).map((b) => ({ k: "bill", id: b.id, label: b.name }))], href: "#/purchases" });
  }

  // e) a friend overdue for a catch-up, and the next free evening (a suggestion)
  const overdue = live(people).filter((p) => p.contactEvery > 0).map((p) => {
    const last = interactions.filter((i) => !i.archived && (i.people || []).includes(p.id) && i.date <= today).map((i) => i.date).sort().at(-1) || null;
    return { p, last, gap: last ? daysBetween(last, today) : null };
  }).filter((x) => x.gap == null || x.gap >= x.p.contactEvery).sort((a, b) => (b.gap ?? 1e6) / b.p.contactEvery - (a.gap ?? 1e6) / a.p.contactEvery);
  if (overdue.length) {
    const evening = rangeDays(addDays(today, 1), 7).map((k) => ({ k, free: freeIn(events, k, "personal", hqTime, { away: awayOn(trips, k), minLen: 120 }).find((x) => x.f - Math.max(x.s, 17 * 60) >= 120) })).find((x) => x.free);
    const x = overdue[0];
    out.push({ id: `catchup:${x.p.id}`, kind: "social", level: "info", title: `Catch up with ${x.p.preferred || x.p.name.split(" ")[0]}`, why: `${x.last ? `Last together ${x.gap} days ago` : "No time together recorded yet"}; you wanted every ${x.p.contactEvery} days.${evening ? ` ${dt(evening.k, today)} evening looks free.` : ""}`, basis: "suggestion", evidence: [{ k: "person", id: x.p.id, label: x.p.name }], href: `#/person?id=${encodeURIComponent(x.p.id)}`, slot: evening ? { date: evening.k, s: Math.max(evening.free.s, 17 * 60) } : null });
  }

  // f) something from Entertainment OS on a free evening (releases and planned sessions)
  const rel = bridged.filter((b) => !b.deleted && !b.hidden && b.app === "entertainment-os" && ["release", "planned"].includes(b.type)).map((b) => ({ b, date: String(b.payload?.date || b.payload?.releaseDate || "").slice(0, 10) })).filter((x) => x.date && x.date >= today && x.date <= addDays(today, 7));
  for (const { b, date } of rel.slice(0, 2)) {
    const free = freeIn(events, date, "personal", hqTime, { away: awayOn(trips, date), minLen: 90 }).some((x) => x.f - Math.max(x.s, 18 * 60) >= 90);
    if (free) out.push({ id: `ent:${b.id}`, kind: "leisure", level: "info", title: `${b.payload?.title || "Something you follow"} on ${dt(date, today)}, a free evening`, why: "Shared by Entertainment OS; your calendar has nothing after 6 PM that day.", basis: "suggestion", evidence: [{ k: "bridged", id: b.id, label: b.payload?.title || "release" }], href: "#/ecosystem" });
  }

  // f2) Sprint 11 §24.3: a heavy business week ahead, from Specular HQ's own workload or forecast against the capacity
  // it states (or the weekly capacity you share with it). Only weeks starting within the next 3 weeks; an estimate.
  const weekOf = (b) => String(b.payload?.weekStart || "").slice(0, 10);
  const wl = bridged.filter((b) => !b.deleted && !b.hidden && b.app === "specular-hq" && ["workload", "forecast"].includes(b.type) && weekOf(b) >= addDays(today, -6) && weekOf(b) <= addDays(today, 21));
  const byWeek = new Map();
  for (const b of wl) { const w = weekOf(b); const cur = byWeek.get(w) || {}; if (b.type === "workload") cur.load = b; else cur.fc = b; byWeek.set(w, cur); }
  for (const [w, { load, fc }] of [...byWeek.entries()].sort()) {
    const cap = load?.payload?.capacityMinutes || (hqTime.capacityMin > 0 ? hqTime.capacityMin : 0);
    const planned = load?.payload?.plannedMinutes ?? null, forecast = fc?.payload?.forecastMinutes ?? null;
    const need = Math.max(planned ?? 0, forecast ?? 0);
    if (!cap || !need || need <= cap * 1.1) continue; // more than 10% over, or it isn't worth saying
    const src = need === planned ? "planned" : `forecast (${fc.payload.confidence || "unstated"} confidence)`;
    out.push({ id: `bizload:${w}`, kind: "capacity", level: "attention", title: `Week of ${dt(w, today)}: ${hours(need)} h of business work ${need === planned ? "planned" : "forecast"} against ${hours(cap)} h`, why: `From Specular HQ's ${src} workload. Worth protecting personal time that week, or moving something.`, basis: "estimate", evidence: [load, fc].filter(Boolean).map((b) => ({ k: "bridged", id: b.id, label: b.type === "workload" ? "Workload" : "Forecast" })), href: "#/ecosystem" });
  }

  // g) two events at once in the next week
  for (const k of rangeDays(today, 7)) {
    const c = conflictsOn(events, k);
    if (c.length) out.push({ id: `clash:${k}`, kind: "conflict", level: "attention", title: `${plural(c.length, "overlap")} on ${dt(k, today)}`, why: c.map((x) => `${x.a.ev.title} and ${x.b.ev.title} (${x.minutes} min)`).slice(0, 3).join("; "), basis: "confirmed", evidence: c.flatMap((x) => [x.a.ev, x.b.ev]).slice(0, 6).map((e) => ({ k: "event", id: e.id, label: e.title })), href: `#/calendar?v=day&d=${k}` });
  }

  // h) the same open task twice (words alike); nothing is merged for you
  const open = live(tasks).filter((x) => x.status === "open" && x.type !== "idea");
  const seen = new Set();
  for (let i = 0; i < open.length; i++) for (let j = i + 1; j < open.length; j++) {
    const a = open[i], b = open[j];
    if (seen.has(a.id) || seen.has(b.id)) continue;
    if (String(a.title).toLowerCase().trim() === String(b.title).toLowerCase().trim() || (nameScore(a.title, b.title) >= 0.85 && Math.min(a.title.length, b.title.length) > 8)) {
      seen.add(a.id); seen.add(b.id);
      out.push({ id: `dup:${a.id}:${b.id}`, kind: "duplicate", level: "info", title: `Two tasks look the same: “${a.title}”`, why: `“${a.title}” and “${b.title}”. Keep one, or both if they differ.`, basis: "suggestion", evidence: [{ k: "task", id: a.id, label: a.title }, { k: "task", id: b.id, label: b.title }], href: "#/tasks" });
    }
  }

  // i) appointments in the next three days: prepare
  const appts = [...live(appointments).filter((a) => a.date && a.date >= today && a.date <= addDays(today, 3) && a.status !== "cancelled").map((a) => ({ k: "appointment", id: a.id, title: a.title || a.kind || "Appointment", date: a.date, prep: a.prep })),
    ...events.filter((e) => e.start >= today && e.start <= addDays(today, 3) && /\b(appointment|dentist|doctor|haircut|interview|consultation|dmv|bank)\b/i.test(`${e.title} ${e.category || ""}`)).map((e) => ({ k: "event", id: e.id, title: e.title, date: e.start }))];
  for (const a of appts) out.push({ id: `prep:${a.k}:${a.id}`, kind: "prepare", level: "prepare", title: `Prepare for ${a.title} (${a.date === today ? "today" : dt(a.date, today)})`, why: a.prep ? a.prep : "Documents, questions and travel time: a preparation list can be started from Procedures.", basis: "confirmed", evidence: [{ k: a.k, id: a.id, label: a.title }], href: "#/appointments" });

  const rank = { attention: 0, prepare: 1, info: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

/**
 * Capacity for a horizon ("week", "month", "quarter"): free work and personal hours from the calendar (confirmed),
 * against what's asked of them (task estimates due in the span, goals' hours a week: estimates). Tradeoffs list what
 * doesn't fit, lowest priority first, instead of pretending everything can happen. → { days, free: { work, personal }, asked, items, over, tradeoffs }
 */
export function capacity(d, horizon = "week") {
  const { today, events = [], tasks = [], goals = [], trips = [], hqTime = {} } = d;
  const n = horizon === "quarter" ? 91 : horizon === "month" ? 30 : 7;
  const days = rangeDays(today, n);
  let work = 0, personal = 0;
  for (const k of days) { const away = awayOn(trips, k); work += freeIn(events, k, "work", hqTime, { away }).reduce((a, x) => a + x.f - x.s, 0); personal += freeIn(events, k, "personal", hqTime, { away }).reduce((a, x) => a + x.f - x.s, 0); }
  const end = days.at(-1);
  const PRI = { high: 0, medium: 1, normal: 1, low: 2 };
  const items = [
    ...tasks.filter((x) => !x.archived && x.status === "open" && x.type !== "idea" && x.estimateMin && (!x.due || x.due <= end)).map((x) => ({ k: "task", id: x.id, title: x.title, minutes: x.estimateMin, where: "work", due: x.due || null, pri: PRI[x.priority] ?? 1, basis: "estimate" })),
    ...goals.filter((g) => !g.archived && ["active", "planned"].includes(g.status || "active") && g.hoursPerWeek > 0).map((g) => ({ k: "goal", id: g.id, title: g.title, minutes: Math.round(g.hoursPerWeek * 60 * (n / 7)), where: "personal", due: g.target || null, pri: PRI[g.priority] ?? 1, basis: "estimate" })),
  ];
  const asked = { work: items.filter((x) => x.where === "work").reduce((a, x) => a + x.minutes, 0), personal: items.filter((x) => x.where === "personal").reduce((a, x) => a + x.minutes, 0) };
  const tradeoffs = [];
  for (const where of ["work", "personal"]) {
    let room = where === "work" ? work : personal;
    for (const x of items.filter((y) => y.where === where).sort((a, b) => a.pri - b.pri || String(a.due || "9999").localeCompare(String(b.due || "9999")))) {
      if (x.minutes <= room) room -= x.minutes; else tradeoffs.push({ ...x, short: x.minutes - Math.max(0, room), why: room > 0 ? `Only ${hours(room)} h of ${where} time left after higher priorities` : `No ${where} time left after higher priorities` }), (room = Math.max(0, room - x.minutes));
    }
  }
  return { horizon, days: n, free: { work, personal }, asked, items, over: { work: Math.max(0, asked.work - work), personal: Math.max(0, asked.personal - personal) }, tradeoffs: tradeoffs.sort((a, b) => b.pri - a.pri) };
}

/**
 * Schedule proposals: flexible items ({ id, title, minutes, due, where: "work" | "personal" | "any", prep, travel, pri })
 * placed in free time over `days` in three ways:
 *   soonest    everything as early as it fits, deadlines first
 *   balanced   spread out: at most two blocks a day, lighter days first
 *   evenings   evenings kept free: personal items before 6 PM (mornings, weekends), work items in work hours
 * Prep and travel minutes are added before an item. A day marked away (a trip) is skipped.
 * → [{ id, label, blocks: [{ itemId, title, date, s, f }], unplaced: [{ itemId, title, why }], late, switches, busiest }]
 */
export function proposeSchedules(items, d, { days = 7, start = null } = {}) {
  const { today, events = [], trips = [], hqTime = {}, nowMin = null } = d;
  const span = rangeDays(start || today, days);
  const order = [...items].sort((a, b) => String(a.due || "9999").localeCompare(String(b.due || "9999")) || (a.pri ?? 1) - (b.pri ?? 1));
  const plans = [
    { id: "soonest", label: "As soon as possible", perDay: 6, lightFirst: false, evenings: false },
    { id: "balanced", label: "Spread out", perDay: 2, lightFirst: true, evenings: false },
    { id: "evenings", label: "Evenings protected", perDay: 3, lightFirst: false, evenings: true },
  ];
  return plans.map((p) => {
    const free = Object.fromEntries(span.map((k) => {
      const away = awayOn(trips, k);
      const kinds = { work: freeIn(events, k, "work", hqTime, { away, minLen: 15 }), personal: freeIn(events, k, "personal", hqTime, { away, minLen: 15 }) };
      if (k === today && nowMin != null) for (const kind of ["work", "personal"]) kinds[kind] = kinds[kind].map((x) => ({ s: Math.max(x.s, Math.ceil((nowMin + 15) / 15) * 15), f: x.f })).filter((x) => x.f - x.s >= 15);
      if (p.evenings) kinds.personal = kinds.personal.map((x) => ({ s: x.s, f: Math.min(x.f, 18 * 60) })).filter((x) => x.f - x.s >= 15);
      return [k, kinds];
    }));
    const count = Object.fromEntries(span.map((k) => [k, 0]));
    const blocks = [], unplaced = [];
    for (const it of order) {
      const need = it.minutes + (it.prep || 0) + (it.travel || 0);
      const kinds = it.where === "any" ? (p.evenings ? ["work", "personal"] : ["personal", "work"]) : [it.where];
      const candidates = span.filter((k) => !it.due || k <= it.due).filter((k) => count[k] < p.perDay);
      const daysSorted = p.lightFirst ? [...candidates].sort((a, b) => count[a] - count[b] || a.localeCompare(b)) : candidates;
      let placed = null;
      for (const k of daysSorted) {
        for (const kind of kinds) {
          const seg = free[k][kind].find((x) => x.f - x.s >= need);
          if (seg) { placed = { date: k, s: seg.s, f: seg.s + need, kind }; seg.s += need + 15; break; }
        }
        if (placed) break;
      }
      if (placed) { count[placed.date] += 1; blocks.push({ itemId: it.id, title: it.title, date: placed.date, s: placed.s, f: placed.f, prep: it.prep || 0, travel: it.travel || 0 }); }
      else unplaced.push({ itemId: it.id, title: it.title, why: it.due && it.due < span[0] ? "Its deadline has passed" : `No free stretch of ${hours(need)} h${it.due ? ` before ${it.due}` : ""}${p.evenings && it.where === "personal" ? " before 6 PM" : ""}` });
    }
    blocks.sort((a, b) => a.date.localeCompare(b.date) || a.s - b.s);
    const perDay = {};
    for (const b of blocks) perDay[b.date] = (perDay[b.date] || 0) + (b.f - b.s);
    const busiest = Object.entries(perDay).sort((a, b) => b[1] - a[1])[0] || null;
    let switches = 0;
    for (const k of span) { const bs = blocks.filter((b) => b.date === k); switches += Math.max(0, bs.length - 1); }
    return { id: p.id, label: p.label, blocks, unplaced, late: unplaced.filter((u) => /deadline|before/.test(u.why)).length, switches, busiest: busiest ? { date: busiest[0], minutes: busiest[1] } : null };
  });
}
