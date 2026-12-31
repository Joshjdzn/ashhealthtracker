/* ──────────────────────────────────────────────────────────────────────────
   Travel arithmetic (Sprint 07, milestones 3–14). Pure functions, tested in
   test/s7travel.test.js; the pages (travelview.js) only draw what these say.

   Honest by construction:
     - local times stay local, each with its own time zone; a duration is
       worked out only when both ends have a zone (otherwise it's missing,
       never guessed);
     - no live flight status, coordinates, distances or prices are made up;
     - preparation ticks itself only when a record really satisfies it (a
       confirmed flight satisfies "Book flights"), and says which record;
     - old trips (before Sprint 07) keep their lists; their reservations are
       copied into reservation records with stable ids, so running the
       move twice can't make duplicates.
   ────────────────────────────────────────────────────────────────────────── */
import { addDays, daysBetween } from "./recur.js";
import { tripMoney, toMinor, fromMinor } from "./money.js";

/* ── reservation types ── */
export const RES_TYPES = {
  flight: { label: "Flight", ico: "plane", color: "#7FB2FF", group: "transport" },
  lodging: { label: "Stay", ico: "bed", color: "#C9A2FF", group: "stay" },
  train: { label: "Train", ico: "train", color: "#62D4AE", group: "transport" },
  bus: { label: "Bus", ico: "bus", color: "#8FD3C1", group: "transport" },
  ferry: { label: "Ferry", ico: "ship", color: "#6CCBDB", group: "transport" },
  cruise: { label: "Cruise", ico: "ship", color: "#5AB4E0", group: "stay" },
  car: { label: "Rental car", ico: "car", color: "#F0B35E", group: "transport" },
  transfer: { label: "Airport ride", ico: "car", color: "#E7C56A", group: "transport" },
  activity: { label: "Activity", ico: "ticket", color: "#B5DB6E", group: "do" },
  attraction: { label: "Attraction", ico: "ticket", color: "#9ED06A", group: "do" },
  dining: { label: "Restaurant", ico: "fork", color: "#FF9E8A", group: "eat" },
  concert: { label: "Concert", ico: "music", color: "#F0A9CF", group: "do" },
  event: { label: "Event", ico: "ticket", color: "#FFB27A", group: "do" },
  other: { label: "Other", ico: "file", color: "#A9B2C3", group: "other" },
};
export const SEGMENTED = new Set(["flight", "train", "bus", "ferry", "cruise"]);
export const TRIP_STATUS = { idea: "Idea", planned: "Planned", booked: "Booked", active: "In progress", done: "Completed", cancelled: "Cancelled" };
export const PACK_GROUPS = ["Essential documents", "Clothing", "Toiletries", "Grooming", "Electronics", "Health and supplements", "Weather gear", "Activities", "Miscellaneous"];
export const EXPENSE_CATS = ["Flights", "Accommodation", "Public transport", "Rental car", "Rides and transfers", "Fuel", "Parking", "Food and drinks", "Activities", "Shopping", "Tickets", "Insurance", "Travel fees", "Miscellaneous"];
/** The expense category a reservation's cost falls under. */
export const catOfRes = (type) => ({ flight: "Flights", lodging: "Accommodation", cruise: "Accommodation", train: "Public transport", bus: "Public transport", ferry: "Public transport", car: "Rental car", transfer: "Rides and transfers", dining: "Food and drinks", activity: "Activities", attraction: "Activities", concert: "Tickets", event: "Tickets" }[type] || "Miscellaneous");

/* ── time zones ── */
const fmtCache = new Map();
function partsIn(tz, ms) {
  let f = fmtCache.get(tz);
  if (!f) { f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }); fmtCache.set(tz, f); }
  const o = {};
  for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
  return Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour % 24, +o.minute, +o.second);
}
export const validTz = (tz) => { if (!tz || typeof tz !== "string") return false; try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; } };
/** "2027-05-01T17:30" in "Europe/Lisbon" → epoch ms, or null when the zone isn't known (never assumed). */
export function zonedToUtc(local, tz) {
  if (!local || !validTz(tz)) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let off = partsIn(tz, guess) - guess;
  let t = guess - off;
  const off2 = partsIn(tz, t) - t; // a second pass settles daylight-saving edges
  if (off2 !== off) t = guess - off2;
  return t;
}
/** Epoch ms → "YYYY-MM-DDTHH:MM" in a zone. */
export function utcToZoned(ms, tz) {
  if (ms == null || !validTz(tz)) return null;
  return new Date(partsIn(tz, ms)).toISOString().slice(0, 16);
}
/** The hours between two zones at an instant ("+8h", "−5h 30m"), for "local and home time". */
export function zoneGap(tzA, tzB, ms = Date.now()) {
  if (!validTz(tzA) || !validTz(tzB)) return null;
  return Math.round((partsIn(tzB, ms) - partsIn(tzA, ms)) / 60000);
}

/** One journey leg: when it leaves and lands (UTC when both zones are known), how long, and whether it lands on a later local day. */
export function legTimes(seg) {
  const dep = zonedToUtc(seg?.dep, seg?.depTz), arr = zonedToUtc(seg?.arr, seg?.arrTz);
  const minutes = dep != null && arr != null ? Math.round((arr - dep) / 60000) : null;
  const dayShift = seg?.dep && seg?.arr ? daysBetween(seg.dep.slice(0, 10), seg.arr.slice(0, 10)) : 0;
  return { dep, arr, minutes: minutes != null && minutes >= 0 ? minutes : null, bad: minutes != null && minutes < 0, dayShift, overnight: dayShift > 0 };
}
/** When a reservation starts and ends, from its segments if it has them. */
export function resWindow(r) {
  const segs = (r?.segments || []).filter((s) => s.dep);
  if (segs.length) {
    const sorted = segs.slice().sort((a, b) => (zonedToUtc(a.dep, a.depTz) ?? 0) - (zonedToUtc(b.dep, b.depTz) ?? 0) || a.dep.localeCompare(b.dep));
    const first = sorted[0], last = sorted.at(-1);
    return { start: first.dep, startTz: first.depTz || r.startTz, end: last.arr || null, endTz: last.arrTz || r.endTz, segs: sorted };
  }
  return { start: r?.start || null, startTz: r?.startTz, end: r?.end || null, endTz: r?.endTz, segs: [] };
}
/** Connections between segments of one booking: [{ at, minutes, short, why }]. Short = under `minMinutes` (a stated rule, not an airline's). */
export function connections(r, { minMinutes = 45 } = {}) {
  const segs = resWindow(r).segs;
  const out = [];
  for (let i = 1; i < segs.length; i++) {
    const a = segs[i - 1], b = segs[i];
    if (a.dir === "out" && b.dir === "return") continue; // the return trip, not a connection
    const arr = zonedToUtc(a.arr, a.arrTz), dep = zonedToUtc(b.dep, b.depTz);
    if (arr == null || dep == null) { if (a.to && a.to === b.from) out.push({ at: a.to, minutes: null, short: false, why: "Connection time unknown: a time zone is missing" }); continue; }
    const min = Math.round((dep - arr) / 60000);
    if (min > 24 * 60) continue; // a stopover of more than a day isn't a connection
    out.push({ at: a.to || b.from || "", minutes: min, short: min < minMinutes, why: min < 0 ? "The next leg leaves before this one lands" : min < minMinutes ? `Only ${min} minutes to connect` : "" });
  }
  return out;
}

/* ── trips ── */
/** Days and nights, from the trip's dates. */
export function tripLength(t) {
  if (!t?.start) return { days: null, nights: null };
  const end = t.end && t.end >= t.start ? t.end : t.start;
  const n = daysBetween(t.start, end);
  return { days: n + 1, nights: n };
}
/** How a trip reads today: its stored status, except a planned or booked trip shows as in progress while its dates are on. */
export function tripState(t, today) {
  if (!t) return null;
  if (t.status === "cancelled" || t.status === "done" || t.status === "idea") return t.status;
  if (t.start && t.start <= today && (t.end || t.start) >= today) return "active";
  if (t.status === "active" && t.end && t.end < today) return "ended";
  if (t.start && (t.end || t.start) < today) return "ended"; // over, not marked complete yet (you decide)
  return t.status || "planned";
}
export const countdown = (t, today) => (t?.start && t.start > today ? daysBetween(today, t.start) : null);
/** Upcoming, in progress, past and ideas, by date. */
export function tripGroups(trips, today) {
  const live = (trips || []).filter((t) => !t.archived);
  const st = (t) => tripState(t, today);
  return {
    active: live.filter((t) => st(t) === "active"),
    upcoming: live.filter((t) => ["planned", "booked"].includes(st(t))).sort((a, b) => (a.start || "9999").localeCompare(b.start || "9999")),
    ideas: live.filter((t) => st(t) === "idea"),
    past: live.filter((t) => ["done", "ended"].includes(st(t))).sort((a, b) => (b.start || "").localeCompare(a.start || "")),
    cancelled: live.filter((t) => st(t) === "cancelled"),
  };
}

/** Old trip lists → reservation records with stable ids (run it twice, get the same records). */
export function migrateTrip(trip) {
  const TYPE = { flight: "flight", lodging: "lodging", car: "car", train: "train", event: "event", dining: "dining", other: "other" };
  const reservations = (trip?.reservations || []).map((r) => ({
    id: `mig_${trip.id}_${r.id}`.slice(0, 60), tripId: trip.id, type: TYPE[r.kind] || "other", name: r.title,
    confirmation: r.ref || undefined, notes: [r.when ? `When: ${r.when}` : "", r.notes || ""].filter(Boolean).join("\n") || undefined,
    status: "confirmed", payment: "unpaid", prov: { via: "manual", label: "Moved from the trip's old list" },
  }));
  return { reservations, needed: reservations.length > 0 && !trip.migratedAt };
}

/* ── the itinerary ── */
const hm = (dt) => (dt && dt.length >= 16 ? dt.slice(11, 16) : null);
const dk = (dt) => (dt ? dt.slice(0, 10) : null);
const toMin = (t) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);
/**
 * Day by day: every date of the trip, with the reservations and plans on it (in local time at each place), stays
 * shown across their nights, and the ideas that aren't on a day yet.
 * → { days: [{ date, n, items: [{ key, kind: "res"|"plan"|"stay", time, end, title, res?, plan? }] }], ideas, outside }
 */
export function itinerary(trip, reservations = [], { home = null } = {}) {
  const len = tripLength(trip);
  const dates = [];
  if (trip?.start) for (let k = trip.start, i = 1; k <= (trip.end && trip.end >= trip.start ? trip.end : trip.start); k = addDays(k, 1), i++) dates.push({ date: k, n: i, items: [] });
  const byDate = new Map(dates.map((d) => [d.date, d]));
  const outside = [];
  const place = (date, item) => { const d = byDate.get(date); if (d) d.items.push(item); else outside.push({ date, ...item }); };
  for (const r of reservations.filter((x) => x.status !== "cancelled" && !x.archived)) {
    const w = resWindow(r);
    if (r.type === "lodging" || r.type === "cruise") {
      const a = dk(w.start), b = dk(w.end);
      if (a) place(a, { key: `${r.id}:in`, kind: "res", sub: "checkin", time: hm(w.start) || r.checkIn || null, title: `Check in · ${r.name}`, res: r });
      if (a && b) for (let k = addDays(a, 1); k < b; k = addDays(k, 1)) place(k, { key: `${r.id}:${k}`, kind: "stay", time: null, title: `Staying at ${r.name}`, res: r });
      if (b) place(b, { key: `${r.id}:out`, kind: "res", sub: "checkout", time: hm(w.end) || r.checkOut || null, title: `Check out · ${r.name}`, res: r });
      continue;
    }
    if (r.type === "car") {
      if (dk(w.start)) place(dk(w.start), { key: `${r.id}:pick`, kind: "res", sub: "pickup", time: hm(w.start), title: `Pick up · ${r.name}`, res: r });
      if (dk(w.end)) place(dk(w.end), { key: `${r.id}:drop`, kind: "res", sub: "return", time: hm(w.end), title: `Return · ${r.name}`, res: r });
      continue;
    }
    if (w.segs.length) {
      for (const s of w.segs) place(dk(s.dep), { key: `${r.id}:${s.id || s.dep}`, kind: "res", sub: "leg", time: hm(s.dep), end: hm(s.arr), endDay: s.arr && dk(s.arr) !== dk(s.dep) ? dk(s.arr) : null, title: `${[s.carrier, s.number].filter(Boolean).join(" ") || RES_TYPES[r.type]?.label || "Trip"} ${s.from || ""}${s.to ? ` → ${s.to}` : ""}`.trim(), res: r, seg: s });
      continue;
    }
    if (dk(w.start)) place(dk(w.start), { key: r.id, kind: "res", time: hm(w.start), end: dk(w.end) === dk(w.start) ? hm(w.end) : null, title: r.name, res: r });
  }
  const ideas = [];
  for (const p of trip?.itinerary || []) {
    if (!p.date) { ideas.push(p); continue; }
    const end = p.end || (p.time && p.dur ? fromMins(toMin(p.time) + p.dur) : null);
    place(p.date, { key: `plan:${p.id}`, kind: "plan", time: p.time || null, end, title: p.title, plan: p });
  }
  for (const d of dates) d.items.sort((a, b) => (a.kind === "stay") - (b.kind === "stay") || (a.time || "99:99").localeCompare(b.time || "99:99") || a.title.localeCompare(b.title));
  return { days: dates, ideas, outside, length: len.days, nights: len.nights, home };
}
const fromMins = (m) => (m == null ? null : `${String(Math.floor((m % 1440) / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);

/**
 * Problems worth a look, each with its reason: overlapping plans on a day, a short or impossible connection,
 * nights without a place to stay, and plans while you're in transit. Alternatives and ideas are left out.
 */
export function conflicts(trip, reservations = [], it = itinerary(trip, reservations)) {
  const out = [];
  for (const d of it.days) {
    const timed = d.items.filter((x) => x.kind !== "stay" && x.time && x.end && !x.plan?.alt && x.plan?.status !== "skipped" && !x.endDay);
    for (let i = 0; i < timed.length; i++) for (let j = i + 1; j < timed.length; j++) {
      const a = timed[i], b = timed[j];
      if (toMin(a.time) < toMin(b.end) && toMin(b.time) < toMin(a.end)) out.push({ kind: "overlap", date: d.date, keys: [a.key, b.key], text: `${a.title} and ${b.title} overlap` });
    }
    // a plan inside a leg's travel time (same day)
    const legs = d.items.filter((x) => x.sub === "leg" && x.time);
    for (const p of d.items.filter((x) => x.kind === "plan" && x.time && !x.plan?.alt)) for (const l of legs) {
      const lEnd = l.endDay ? 1440 : toMin(l.end || l.time) ?? toMin(l.time);
      if (toMin(p.time) >= toMin(l.time) && toMin(p.time) < lEnd) out.push({ kind: "transit", date: d.date, keys: [l.key, p.key], text: `${p.title} is planned while you're travelling (${l.title})` });
    }
  }
  for (const r of reservations.filter((x) => x.status !== "cancelled")) for (const c of connections(r)) if (c.short || c.minutes == null) out.push({ kind: c.minutes == null ? "unknown" : "connection", keys: [r.id], text: `${r.name}: ${c.why}${c.at ? ` at ${c.at}` : ""}` });
  // nights with nowhere booked (only when at least one stay is booked, so an unplanned trip isn't nagged)
  const stays = reservations.filter((x) => (x.type === "lodging" || x.type === "cruise") && x.status !== "cancelled");
  if (stays.length && trip?.start && trip?.end && trip.end > trip.start) {
    const covered = new Set();
    for (const s of stays) { const w = resWindow(s); const a = dk(w.start), b = dk(w.end); if (a && b) for (let k = a; k < b; k = addDays(k, 1)) covered.add(k); }
    const gaps = [];
    for (let k = trip.start; k < trip.end; k = addDays(k, 1)) if (!covered.has(k)) gaps.push(k);
    const overnight = new Set(reservations.filter((r) => r.status !== "cancelled").flatMap((r) => resWindow(r).segs.filter((s) => legTimes(s).overnight).map((s) => dk(s.dep))));
    const real = gaps.filter((k) => !overnight.has(k));
    if (real.length) out.push({ kind: "nights", keys: [], dates: real, text: `${real.length} night${real.length === 1 ? "" : "s"} without a stay booked` });
  }
  return out;
}

/* ── progress ── */
/** Packing: overall, by category and by traveller (quantities count as one item each; "packed" is ticked). */
export function packProgress(trip) {
  const items = trip?.packing || [];
  const frac = (l) => (l.length ? l.filter((x) => x.done).length / l.length : null);
  const by = (key, fb) => { const m = {}; for (const x of items) (m[x[key] || fb] ||= []).push(x); return Object.fromEntries(Object.entries(m).map(([k, l]) => [k, { done: l.filter((x) => x.done).length, total: l.length, frac: frac(l) }])); };
  return { done: items.filter((x) => x.done).length, total: items.length, frac: frac(items), byGroup: by("group", "Miscellaneous"), byWho: by("who", "Everyone") };
}
/** What a preparation item's auto rule says, given the records: → { met, by: "reservation:id" | null, why } */
export function autoCheck(rule, { trip, reservations = [], docs = [], today }) {
  if (!rule) return null;
  const live = reservations.filter((r) => r.status !== "cancelled" && r.tripId === trip.id);
  const conf = (types) => live.find((r) => types.includes(r.type) && r.status === "confirmed");
  if (rule.startsWith("book:")) {
    const types = { flight: ["flight"], lodging: ["lodging", "cruise"], transport: ["train", "bus", "ferry", "car", "transfer"], car: ["car"] }[rule.slice(5)] || [rule.slice(5)];
    const r = conf(types);
    return r ? { met: true, by: `reservation:${r.id}`, why: `${r.name} is confirmed` } : { met: false, by: null, why: "No confirmed booking yet" };
  }
  if (rule === "confirm") {
    const t = live.filter((r) => r.status !== "confirmed");
    return { met: live.length > 0 && !t.length, by: null, why: live.length ? (t.length ? `${t.length} not confirmed` : "All confirmed") : "No bookings yet" };
  }
  if (rule === "pack") { const p = packProgress(trip); return { met: p.total > 0 && p.done === p.total, by: null, why: p.total ? `${p.done} of ${p.total} packed` : "Nothing on the list yet" }; }
  if (rule === "boarding") {
    const flights = live.filter((r) => r.type === "flight");
    const withPass = flights.filter((r) => (r.docIds || []).some((id) => docs.find((d) => d.id === id && ["ticket", "booking", "travel"].includes(d.category))));
    return { met: flights.length > 0 && withPass.length === flights.length, by: null, why: flights.length ? `${withPass.length} of ${flights.length} flights have a pass attached` : "No flights" };
  }
  if (rule === "passport") {
    const p = docs.find((d) => d.identity && /passport/i.test(d.title || ""));
    if (!p) return { met: false, by: null, why: "No passport in Documents" };
    if (!p.expires) return { met: false, by: `doc:${p.id}`, why: "Its expiry date isn't recorded" };
    const end = trip.end || trip.start || today;
    const six = addDays(end, 182);
    return p.expires >= six ? { met: true, by: `doc:${p.id}`, why: `Valid until ${p.expires}, over six months after you return` }
      : { met: false, by: `doc:${p.id}`, why: p.expires < end ? `It expires ${p.expires}, before the trip ends` : `It expires ${p.expires}: many countries ask for six months' validity, so check your destination's rule` };
  }
  return null;
}
/** Preparation with auto rules applied (never stored: a record that changes changes the answer). */
export function prepState(trip, ctx) {
  const items = (trip?.prep || []).map((p) => {
    const a = p.auto ? autoCheck(p.auto, { ...ctx, trip }) : null;
    return { ...p, met: p.done || !!a?.met, autoMet: !p.done && !!a?.met, auto: a, overdue: !p.done && !a?.met && p.due && ctx.today && p.due < ctx.today };
  });
  const done = items.filter((x) => x.met).length;
  return { items, done, total: items.length, frac: items.length ? done / items.length : null, overdue: items.filter((x) => x.overdue) };
}
/** Bookings: how many are confirmed, tentative or still to book (from preparation's book: rules). */
export function bookingProgress(trip, reservations = []) {
  const live = reservations.filter((r) => r.tripId === trip.id && r.status !== "cancelled" && !r.archived);
  const confirmed = live.filter((r) => r.status === "confirmed").length;
  return { total: live.length, confirmed, pending: live.length - confirmed, frac: live.length ? confirmed / live.length : null };
}
/** Upcoming deadlines for a trip: cancellation dates, balances due, preparation due dates. */
export function deadlines(trip, reservations = [], today, { docs = [] } = {}) {
  const out = [];
  for (const r of reservations.filter((x) => x.tripId === trip.id && x.status !== "cancelled")) {
    if (r.cancelBy && r.cancelBy >= today) out.push({ date: r.cancelBy, kind: "cancel", text: `Free cancellation ends · ${r.name}`, res: r.id });
    for (const p of r.payments || []) if (p.due && p.due >= today && !p.amount) out.push({ date: p.due, kind: "pay", text: `Payment due · ${r.name}`, res: r.id });
    if (r.payment === "deposit" || r.payment === "partial") { const due = (r.payments || []).map((p) => p.due).filter(Boolean).sort()[0]; if (due) out.push({ date: due, kind: "pay", text: `Balance due · ${r.name}`, res: r.id }); }
    if (r.checkinOpens && dk(r.checkinOpens) >= today) out.push({ date: dk(r.checkinOpens), kind: "checkin", text: `Check-in opens · ${r.name}`, res: r.id });
  }
  for (const p of trip.prep || []) {
    if (p.done || !p.due || p.due < addDays(today, -30)) continue;
    if (p.auto && autoCheck(p.auto, { trip, reservations, docs, today })?.met) continue; // a record already took care of it
    out.push({ date: p.due, kind: "prep", text: p.title, prep: p.id, overdue: p.due < today });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/* ── money for a trip ── */
/** The trip's money in its currency, from its shared expenses, reservations and peer payments (one source each). */
export function tripCosts(trip, { reservations = [], expenses = [], peers = [], rates = {}, cur } = {}) {
  const c = cur || trip.currency || "USD";
  const res = reservations.filter((r) => r.tripId === trip.id && !r.archived).map((r) => ({ ...r, category: catOfRes(r.type), estimate: r.estimate, actual: r.actual, paidBy: r.paidBy || "me", split: r.split || { mode: "payer", payer: r.paidBy || "me" } }));
  const ex = expenses.filter((e) => e.tripId === trip.id && !e.archived).map((e) => ({ ...e, paid: e.paid !== "due" && e.paid !== "planned" ? true : false, category: e.category, split: e.split ? { ...e.split, payer: e.paidBy || "me" } : { mode: "payer", payer: e.paidBy || "me" } }));
  const settlements = peers.filter((p) => p.tripId === trip.id && p.status !== "cancelled" && p.status !== "failed" && ["reimbursement", "shared"].includes(p.purpose)).map((p) => (p.dir === "received" ? { from: p.person, to: "me", amount: p.amount } : { from: "me", to: p.person, amount: p.amount }));
  const m = tripMoney({ expenses: ex, reservations: res, settlements, me: "me", cur: c, rates, budget: { combined: trip.budget, personal: trip.budgetPersonal } });
  const len = tripLength(trip);
  return { ...m, perDay: len.days && m.total != null ? fromMinor(Math.round(toMinor(m.total, c) / len.days), c) : null, settlements };
}

/* ── history ── */
/** Travel history in numbers. Visits from trips you marked complete count as recorded; places you ticked yourself are self-reported. */
export function travelStats(trips = [], { reservations = [], expenses = [], peers = [], places = [], people = [], rates = {}, cur = "USD", today } = {}) {
  const done = trips.filter((t) => !t.archived && (t.status === "done" || (t.end && t.end < today && t.status !== "cancelled" && t.status !== "idea")));
  const countries = new Map(), cities = new Map();
  for (const t of done) for (const d of t.destinations || []) {
    if (d.country) countries.set(d.country, (countries.get(d.country) || 0) + 1);
    if (d.city || d.name) cities.set(d.city || d.name, (cities.get(d.city || d.name) || 0) + 1);
  }
  const selfCountries = new Set(places.filter((p) => p.category === "country" && (p.status === "visited" || p.status === "favorite") && !p.verified).map((p) => p.name));
  let days = 0;
  const byYear = {}, byCat = {}, acc = [];
  let costM = 0, costN = 0, missing = 0;
  for (const t of done) {
    const l = tripLength(t); days += l.days || 0;
    const m = tripCosts(t, { reservations, expenses, peers, rates, cur });
    if (m.missingRate.length) missing += m.missingRate.length;
    const y = (t.start || "").slice(0, 4);
    if (y) byYear[y] = fromMinor((toMinor(byYear[y] || 0, cur) || 0) + (toMinor(m.total, cur) || 0), cur);
    for (const [k, v] of Object.entries(m.byCategory)) byCat[k] = fromMinor((toMinor(byCat[k] || 0, cur) || 0) + toMinor(v, cur), cur);
    if (m.total) { costM += toMinor(m.total, cur); costN++; }
    if (t.budget && m.total != null && !m.hasEstimates) acc.push({ id: t.id, name: t.name, budget: t.budget, actual: m.total, diff: fromMinor(toMinor(m.total, cur) - toMinor(t.budget, cur), cur) });
  }
  const companions = {};
  for (const t of done) for (const id of t.with || []) companions[id] = (companions[id] || 0) + 1;
  return {
    trips: done.length, days, countries: [...countries.keys()].sort(), selfCountries: [...selfCountries].filter((c) => !countries.has(c)).sort(), cities: [...cities.keys()].sort(),
    byYear, byCategory: byCat, avgTrip: costN ? fromMinor(Math.round(costM / costN), cur) : null, avgDay: days && costN ? fromMinor(Math.round(costM / days), cur) : null,
    accuracy: acc, companions: Object.entries(companions).sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ id, n, name: people.find((p) => p.id === id)?.name || "Someone" })),
    favorites: places.filter((p) => p.status === "favorite"), missingRates: missing,
  };
}

/* ── templates ── */
export const DEFAULT_KITS = [
  { id: "kit_intl", name: "International trip", type: "prep", tripType: "international", items: [
    { text: "Book flights", group: "Bookings", auto: "book:flight", before: 60, priority: "high" }, { text: "Book accommodation", group: "Bookings", auto: "book:lodging", before: 45, priority: "high" },
    { text: "Check passport validity", group: "Documents", auto: "passport", before: 90, priority: "high" }, { text: "Check entry requirements (visa, forms) for each country", group: "Documents", before: 45 },
    { text: "Travel insurance", group: "Documents", before: 30 }, { text: "Tell your bank and card issuers", group: "Money", before: 7 },
    { text: "Arrange work coverage", group: "Work", before: 14 }, { text: "Confirm all reservations", group: "Bookings", auto: "confirm", before: 7 },
    { text: "Download boarding passes", group: "Documents", auto: "boarding", before: 1 }, { text: "Finish packing", group: "Packing", auto: "pack", before: 1 },
  ] },
  { id: "kit_dom", name: "Domestic trip", type: "prep", tripType: "domestic", items: [
    { text: "Book flights or transport", group: "Bookings", auto: "book:transport", before: 30 }, { text: "Book accommodation", group: "Bookings", auto: "book:lodging", before: 21 },
    { text: "Arrange work coverage", group: "Work", before: 7 }, { text: "Confirm reservations", group: "Bookings", auto: "confirm", before: 3 }, { text: "Finish packing", group: "Packing", auto: "pack", before: 1 },
  ] },
  { id: "kit_road", name: "Road trip", type: "prep", tripType: "road", items: [
    { text: "Plan the route and stops", group: "Plan", before: 14 }, { text: "Book places to stay", group: "Bookings", auto: "book:lodging", before: 14 },
    { text: "Car check: tyres, oil, wipers", group: "Car", before: 3 }, { text: "Download offline maps", group: "Plan", before: 1 }, { text: "Finish packing", group: "Packing", auto: "pack", before: 1 },
  ] },
  { id: "kit_wknd", name: "Weekend away", type: "prep", tripType: "weekend", items: [
    { text: "Book a place to stay", group: "Bookings", auto: "book:lodging", before: 10 }, { text: "Reserve dinner", group: "Plans", before: 5 }, { text: "Finish packing", group: "Packing", auto: "pack", before: 0 },
  ] },
  { id: "kit_biz", name: "Business trip", type: "prep", tripType: "business", items: [
    { text: "Book flights", group: "Bookings", auto: "book:flight", before: 21 }, { text: "Book hotel near the venue", group: "Bookings", auto: "book:lodging", before: 21 },
    { text: "Set an out-of-office reply", group: "Work", before: 1 }, { text: "Arrange work coverage", group: "Work", before: 7 }, { text: "Keep receipts for expenses", group: "Money", before: 0 },
  ] },
  { id: "kit_pack", name: "Packing basics", type: "packing", tripType: "any", items: [
    { text: "Passport or ID", group: "Essential documents" }, { text: "Wallet and cards", group: "Essential documents" }, { text: "Phone charger", group: "Electronics" },
    { text: "Headphones", group: "Electronics" }, { text: "Toothbrush and toothpaste", group: "Toiletries" }, { text: "Medications", group: "Health and supplements" },
    { text: "Underwear", group: "Clothing", perDay: true }, { text: "Socks", group: "Clothing", perDay: true }, { text: "Sleepwear", group: "Clothing" },
  ] },
];
/** Items from a template for a trip: due dates counted back from departure; nothing it already has twice. */
export function fromKit(kit, trip) {
  const have = new Set([...(trip.prep || []).map((p) => p.title.toLowerCase()), ...(trip.packing || []).map((p) => p.text.toLowerCase())]);
  const items = (kit.items || []).filter((i) => !have.has(i.text.toLowerCase()));
  if (kit.type === "packing") return { packing: items.map((i) => ({ text: i.text, group: i.group || "Miscellaneous", qty: i.perDay && trip.start ? Math.min(14, tripLength(trip).days || 1) : i.qty || undefined, done: false })) };
  return { prep: items.map((i) => ({ title: i.text, cat: i.group, priority: i.priority || "normal", auto: i.auto, due: trip.start && i.before != null ? addDays(trip.start, -i.before) : undefined })) };
}
/**
 * A few packing suggestions from what the trip already says (never added on their own; you tick the ones you want).
 * → [{ text, group, why }]
 */
export function packSuggestions(trip, { reservations = [], groomItems = [], home = "" } = {}) {
  const out = [];
  const have = new Set((trip.packing || []).map((p) => p.text.toLowerCase()));
  const add = (text, group, why) => { if (!have.has(text.toLowerCase()) && !out.some((o) => o.text === text)) out.push({ text, group, why }); };
  const countries = (trip.destinations || []).map((d) => d.country).filter(Boolean);
  if (countries.some((c) => home && c.toLowerCase() !== home.toLowerCase())) { add("Passport", "Essential documents", "A destination is outside your home country"); add("Plug adapter", "Electronics", "Sockets may differ abroad"); }
  const live = reservations.filter((r) => r.tripId === trip.id && r.status !== "cancelled");
  if (live.some((r) => r.type === "flight")) add("Boarding passes (on your phone)", "Essential documents", "You have a flight booked");
  if (live.some((r) => r.type === "car")) add("Driving licence", "Essential documents", "You have a rental car booked");
  const len = tripLength(trip).days || 0;
  if (len >= 5) add("Laundry bag", "Miscellaneous", `${len} days away`);
  for (const g of groomItems.slice(0, 4)) add(g, "Grooming", "From your Appearance routine");
  return out;
}
