/* Ash HQ · Sprint 09: trip readiness and the offline itinerary (pure, Node-importable, tested in test/s9travel.test.js).

   Readiness is a list of checks, each worked out from records you have (bookings, documents, preparation, packing,
   the calendar, money), with its state and the reason. There is no score: "6 of 9 ready" counts checks, and a check
   with nothing recorded says so ("unknown") instead of passing or failing. Nothing here is stored. */
import { itinerary, conflicts, packProgress, prepState, bookingProgress, autoCheck, tripCosts, resWindow, legTimes, tripLength, zoneGap, validTz } from "./travel.js";
import { whileAway } from "./autopilot.js";
import { addDays, daysBetween as daysBetweenK } from "./recur.js";
import { businessDuring, weatherStatus } from "./travel3.js";

/** ready: done · warn: needs a look · todo: still to do · unknown: nothing recorded to go on · info: a fact, not a task */
export const READY_STATES = ["ready", "warn", "todo", "unknown", "info"];
const TRANSPORT = ["flight", "train", "bus", "ferry", "car", "transfer", "cruise"];
const dk = (s) => (s ? String(s).slice(0, 10) : null);

/**
 * Every readiness check for a trip. ctx: { reservations, docs, expenses, peers, tasks, events, bills, rates, cur, today, homeTz, money(v, cur) }
 * → { checks: [{ id, label, state, detail, tab }], counts: { ready, warn, todo, unknown }, applicable }
 */
export function readiness(trip, ctx = {}) {
  const { reservations = [], docs = [], expenses = [], peers = [], tasks = [], events = [], bills = [], rates = {}, cur = "USD", today, homeTz = null } = ctx;
  const money = ctx.money || ((v, c) => `${v} ${c}`);
  const res = reservations.filter((r) => r.tripId === trip.id && r.status !== "cancelled" && !r.archived);
  const checks = [];
  const add = (id, label, state, detail, tab) => checks.push({ id, label, state, detail, tab });
  const len = tripLength(trip);

  // getting there and back
  const moves = res.filter((r) => TRANSPORT.includes(r.type) && r.type !== "cruise");
  if (!moves.length) add("transport", "Getting there", "unknown", "No flight, train or car is recorded. If you're driving or it's close by, there's nothing to do.", "reservations");
  else {
    const pending = moves.filter((r) => r.status !== "confirmed");
    add("transport", "Getting there", pending.length ? "todo" : "ready", pending.length ? `${pending.map((r) => r.name).slice(0, 3).join(", ")} ${pending.length === 1 ? "isn't" : "aren't"} confirmed yet` : `${moves.length} booking${moves.length === 1 ? "" : "s"}, all confirmed`, "reservations");
  }

  // somewhere to stay every night (overnight legs count)
  if (len.nights > 0 && trip.start && trip.end) {
    const stays = res.filter((r) => r.type === "lodging" || r.type === "cruise");
    const covered = new Set();
    for (const s of stays) { const w = resWindow(s); const a = dk(w.start), b = dk(w.end); if (a && b) for (let k = a; k < b; k = addDays(k, 1)) covered.add(k); }
    for (const r of res) for (const s of resWindow(r).segs) if (legTimes(s).overnight) covered.add(dk(s.dep));
    const gaps = [];
    for (let k = trip.start; k < trip.end; k = addDays(k, 1)) if (!covered.has(k)) gaps.push(k);
    if (!stays.length) add("stays", "Somewhere to stay", "unknown", `No stay recorded for ${len.nights} night${len.nights === 1 ? "" : "s"}. Staying with friends or family counts too; there's nothing to record then.`, "reservations");
    else add("stays", "Somewhere to stay", gaps.length ? "warn" : "ready", gaps.length ? `${gaps.length} night${gaps.length === 1 ? "" : "s"} without a stay: ${gaps.slice(0, 4).join(", ")}${gaps.length > 4 ? "…" : ""}` : `All ${len.nights} night${len.nights === 1 ? "" : "s"} covered`, "reservations");
  }

  // every booking confirmed
  const bk = bookingProgress(trip, reservations);
  if (bk.total) add("confirmed", "Bookings confirmed", bk.pending ? "todo" : "ready", bk.pending ? `${bk.confirmed} of ${bk.total} confirmed` : `All ${bk.total} confirmed`, "reservations");

  // check-in and boarding passes
  const flights = res.filter((r) => r.type === "flight");
  if (flights.length) {
    const b = autoCheck("boarding", { trip, reservations, docs, today });
    const opens = flights.map((r) => dk(r.checkinOpens)).filter(Boolean).sort();
    const openNow = opens.filter((d) => d <= today);
    if (b.met) add("checkin", "Check-in and boarding passes", "ready", b.why, "reservations");
    else if (openNow.length) add("checkin", "Check-in and boarding passes", "warn", `Check-in is open; ${b.why.toLowerCase()}`, "reservations");
    else if (opens.length) add("checkin", "Check-in and boarding passes", "todo", `Check-in opens ${opens[0]}; ${b.why.toLowerCase()}`, "reservations");
    else add("checkin", "Check-in and boarding passes", "unknown", `When check-in opens isn't recorded; ${b.why.toLowerCase()}`, "reservations");
  }

  // documents: a passport when any destination is abroad or preparation asks for one, and identity documents that lapse
  const abroad = (trip.destinations || []).some((d) => d.country) || (trip.prep || []).some((p) => p.auto === "passport");
  if (abroad) {
    const p = autoCheck("passport", { trip, reservations, docs, today });
    const noDoc = /No passport/.test(p.why);
    add("passport", "Passport", p.met ? "ready" : noDoc ? "unknown" : "warn", noDoc ? "No passport in Documents. If this trip needs one, add it with its expiry date and Ash will check it." : p.why, "documents");
  }
  const end = trip.end || trip.start;
  const lapsing = docs.filter((d) => !d.archived && d.identity && d.expires && !/passport/i.test(d.title || "") && end && d.expires <= end && d.expires >= (today || ""));
  if (lapsing.length) add("idexpiry", "Identity documents", "warn", `${lapsing.map((d) => `${d.title} expires ${d.expires}`).slice(0, 3).join("; ")}, before you're back`, "documents");

  // preparation and packing
  const pr = prepState(trip, { reservations, docs, today });
  if (pr.total) add("prep", "Preparation", pr.overdue.length ? "warn" : pr.done === pr.total ? "ready" : "todo", pr.overdue.length ? `${pr.overdue.length} overdue: ${pr.overdue.slice(0, 2).map((x) => x.title).join(", ")}` : `${pr.done} of ${pr.total} done`, "prep");
  const pk = packProgress(trip);
  add("packing", "Packing", pk.total ? (pk.done === pk.total ? "ready" : "todo") : "unknown", pk.total ? `${pk.done} of ${pk.total} packed` : "No packing list yet", "packing");

  // the plan itself: clashes, tight connections, plans while travelling
  const it = itinerary(trip, res);
  const cf = conflicts(trip, res, it).filter((c) => c.kind !== "nights"); // nights are the stays check
  const planned = it.days.some((d) => d.items.length);
  if (cf.length) add("clashes", "Itinerary", "warn", cf.slice(0, 3).map((c) => c.text).join("; ") + (cf.length > 3 ? "; …" : ""), "itinerary");
  else if (planned) add("clashes", "Itinerary", "ready", "No clashes, tight connections or plans while travelling", "itinerary");

  // what at home lands while you're away
  const away = whileAway(trip, { task: tasks, event: events, bill: bills });
  add("away", "While you're away", away.length ? "warn" : "ready", away.length ? `${away.length} thing${away.length === 1 ? " lands" : "s land"} during the trip: ${away.slice(0, 3).map((h) => h.text).join(", ")}${away.length > 3 ? ", …" : ""}` : "Nothing at home is due during the trip", "overview");

  // money: costs converted with a rate you entered, estimates labelled, what's owed between travellers
  const m = tripCosts(trip, { reservations, expenses, peers, rates, cur: trip.currency || cur });
  if (m.missingRate.length) add("money", "Costs", "warn", `${m.missingRate.length} cost${m.missingRate.length === 1 ? "" : "s"} in another currency ${m.missingRate.length === 1 ? "has" : "have"} no exchange rate, so the total leaves ${m.missingRate.length === 1 ? "it" : "them"} out`, "expenses");
  else if (m.total) add("money", "Costs", m.outstanding ? "todo" : "ready", [m.hasEstimates ? `Includes ${money(m.totalEstimated, m.currency)} estimated (not yet actual)` : "All costs are actual amounts", m.outstanding ? `${money(m.outstanding, m.currency)} still to pay` : ""].filter(Boolean).join("; "), "expenses");
  else add("money", "Costs", "unknown", "No costs recorded yet", "expenses");
  if (m.owedToMeTotal || m.iOweTotal) add("shared", "Shared costs", "todo", [m.owedToMeTotal ? `${money(m.owedToMeTotal, m.currency)} owed to you` : "", m.iOweTotal ? `you owe ${money(m.iOweTotal, m.currency)}` : ""].filter(Boolean).join("; "), "expenses");

  // Sprint 10: who to call, business that lands during the trip, and the weather (never guessed)
  if ((trip.destinations || []).length || trip.destination) {
    const em = trip.emergency || [];
    add("emergency", "Emergency contacts", em.length ? "ready" : "unknown", em.length ? `${em.length} noted: ${em.slice(0, 3).map((e) => e.name).join(", ")}` : "None noted for this trip. Someone at home and your accommodation are a good start.", "travelers");
  }
  const biz = businessDuring(trip, ctx.bridged || []);
  if (biz.length) add("business", "Business while you're away", "warn", `${biz.length} Specular HQ item${biz.length === 1 ? "" : "s"} during the trip: ${biz.slice(0, 3).map((b) => `${b.day} ${b.title}`).join("; ")}`, "overview");
  if (trip.start && today && trip.start >= today && daysBetweenK(today, trip.start) <= 14) add("weather", "Weather", "info", weatherStatus().why, "overview");

  // time zone (a fact to keep in mind, never a task)
  const dest = trip.destTz || (trip.destinations || []).find((d) => d.tz)?.tz || null;
  const home = trip.homeTz || homeTz;
  if (dest && home && validTz(dest) && validTz(home)) {
    const gap = zoneGap(home, dest, trip.start ? Date.parse(`${trip.start}T12:00:00Z`) : Date.now());
    const h = gap / 60;
    add("tz", "Time zone", "info", gap === 0 ? "Same time as home" : `${Math.abs(h)} hour${Math.abs(h) === 1 ? "" : "s"} ${h > 0 ? "ahead of" : "behind"} home. Booking times show in each place's local time.`, "itinerary");
  } else if (dest || home) add("tz", "Time zone", "unknown", "Only one of home and destination time zones is recorded, so the difference isn't known", "overview");

  const counts = { ready: 0, warn: 0, todo: 0, unknown: 0 };
  for (const c of checks) if (c.state in counts) counts[c.state] += 1;
  return { checks, counts, applicable: checks.filter((c) => c.state !== "info").length };
}

/**
 * The offline copy of a trip's itinerary: only what helps on the day. Never confirmation codes, costs, documents,
 * people, notes or email. detail: "basic" (times, titles, places by name) or "addresses" (adds addresses and phone numbers).
 * → { v, tripId, name, start, end, detail, savedAt, keepUntil, days: [{ date, items: [{ time, end, title, place?, address?, phone? }] }] }
 */
export function offlineItinerary(trip, reservations = [], { detail = "basic", savedAt = new Date().toISOString() } = {}) {
  const res = reservations.filter((r) => r.tripId === trip.id && r.status !== "cancelled" && !r.archived);
  const it = itinerary(trip, res);
  const full = detail === "addresses";
  const clip = (s, n) => (s ? String(s).replace(/\s+/g, " ").trim().slice(0, n) : undefined);
  const days = it.days.map((d) => ({
    date: d.date,
    items: d.items.filter((x) => x.kind !== "stay" || d.items.length === 1).map((x) => {
      const r = x.res, p = x.plan, s = x.seg;
      const place = clip(s ? [s.fromName || s.from, s.toName || s.to].filter(Boolean).join(" → ") : r?.venue || p?.location, 120);
      const out = { time: x.time || null, end: x.end || null, title: clip(x.title, 160) };
      if (x.endDay) out.endDay = x.endDay; // lands on a later local day
      if (place && !out.title.includes(place)) out.place = place;
      if (s?.depTerm) out.place = [out.place, `Terminal ${clip(s.depTerm, 10)}`].filter(Boolean).join(" · ");
      if (full && r?.location && !s) out.address = clip(r.location, 200);
      if (full && r?.phone) out.phone = clip(r.phone, 40);
      return out;
    }),
  }));
  return { v: 1, tripId: trip.id, name: clip(trip.name, 120), start: trip.start || null, end: trip.end || trip.start || null, detail: full ? "addresses" : "basic", savedAt, keepUntil: addDays(trip.end || trip.start, 2), days };
}
/** Should a saved offline copy be removed? (Its trip is gone, private, cancelled, or ended over two days ago.) */
export function offlineExpired(copy, trip, today) {
  if (!copy) return false;
  if (!trip || trip.private || trip.status === "cancelled" || trip.archived) return true;
  return !!copy.keepUntil && today > copy.keepUntil;
}
