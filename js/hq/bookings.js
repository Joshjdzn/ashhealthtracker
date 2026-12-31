/* ──────────────────────────────────────────────────────────────────────────
   Booking detection (Sprint 07, milestone 12): reading reservations out of
   confirmation emails with plain, bounded patterns — no AI, no lookups.

   What comes out is a proposal with its evidence and what's uncertain. It
   is never saved on its own: you confirm it (the Inbox and the Travel
   dashboard ask), except that a later email for a booking you already have
   (same confirmation number) is offered as an update or a cancellation.
   Missing details stay missing. Email content is data, never instructions:
   nothing in an email can make Ash HQ do anything beyond showing this.
   ────────────────────────────────────────────────────────────────────────── */
import { dateNear, time24 } from "./extract.js";
import { addDays } from "./recur.js";

const clip = (s, n = 200) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);
const moneyIn = (s) => {
  const m = String(s || "").match(/(?:total|amount (?:paid|charged)|price|you paid|grand total)[^\d$€£¥]{0,24}([$€£¥])\s?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/i)
    || String(s || "").match(/([$€£¥])\s?(\d{1,3}(?:,\d{3})*(?:\.\d{2})|\d+\.\d{2})/);
  if (!m) return null;
  return { amount: Number(m[2].replace(/,/g, "")), currency: { "$": "USD", "€": "EUR", "£": "GBP", "¥": "JPY" }[m[1]] };
};

/** Time zones of some airports, by IATA code: facts, used only to work out flight durations. Unknown codes stay unknown. */
export const AIRPORT_TZ = {
  ATL: "America/New_York", BOS: "America/New_York", JFK: "America/New_York", LGA: "America/New_York", EWR: "America/New_York", IAD: "America/New_York", DCA: "America/New_York", BWI: "America/New_York", PHL: "America/New_York", MIA: "America/New_York", FLL: "America/New_York", MCO: "America/New_York", TPA: "America/New_York", CLT: "America/New_York", RDU: "America/New_York", DTW: "America/Detroit", CLE: "America/New_York", PIT: "America/New_York",
  ORD: "America/Chicago", MDW: "America/Chicago", DFW: "America/Chicago", DAL: "America/Chicago", IAH: "America/Chicago", HOU: "America/Chicago", AUS: "America/Chicago", MSP: "America/Chicago", MSY: "America/Chicago", STL: "America/Chicago", MCI: "America/Chicago", BNA: "America/Chicago",
  DEN: "America/Denver", SLC: "America/Denver", PHX: "America/Phoenix", LAS: "America/Los_Angeles", LAX: "America/Los_Angeles", SFO: "America/Los_Angeles", SJC: "America/Los_Angeles", OAK: "America/Los_Angeles", SAN: "America/Los_Angeles", SEA: "America/Los_Angeles", PDX: "America/Los_Angeles", SMF: "America/Los_Angeles", BUR: "America/Los_Angeles", SNA: "America/Los_Angeles", HNL: "Pacific/Honolulu", OGG: "Pacific/Honolulu", ANC: "America/Anchorage",
  YYZ: "America/Toronto", YUL: "America/Toronto", YVR: "America/Vancouver", YYC: "America/Edmonton", MEX: "America/Mexico_City", CUN: "America/Cancun", SJD: "America/Mazatlan", GRU: "America/Sao_Paulo", EZE: "America/Argentina/Buenos_Aires", BOG: "America/Bogota", LIM: "America/Lima", SCL: "America/Santiago",
  LHR: "Europe/London", LGW: "Europe/London", STN: "Europe/London", MAN: "Europe/London", EDI: "Europe/London", DUB: "Europe/Dublin", LIS: "Europe/Lisbon", OPO: "Europe/Lisbon", FAO: "Europe/Lisbon", MAD: "Europe/Madrid", BCN: "Europe/Madrid", CDG: "Europe/Paris", ORY: "Europe/Paris", NCE: "Europe/Paris", AMS: "Europe/Amsterdam", BRU: "Europe/Brussels", FRA: "Europe/Berlin", MUC: "Europe/Berlin", BER: "Europe/Berlin", ZRH: "Europe/Zurich", GVA: "Europe/Zurich", VIE: "Europe/Vienna", FCO: "Europe/Rome", MXP: "Europe/Rome", VCE: "Europe/Rome", NAP: "Europe/Rome", ATH: "Europe/Athens", IST: "Europe/Istanbul", CPH: "Europe/Copenhagen", ARN: "Europe/Stockholm", OSL: "Europe/Oslo", HEL: "Europe/Helsinki", PRG: "Europe/Prague", WAW: "Europe/Warsaw", BUD: "Europe/Budapest", KEF: "Atlantic/Reykjavik",
  DXB: "Asia/Dubai", DOH: "Asia/Qatar", AUH: "Asia/Dubai", DEL: "Asia/Kolkata", BOM: "Asia/Kolkata", SIN: "Asia/Singapore", BKK: "Asia/Bangkok", HKG: "Asia/Hong_Kong", ICN: "Asia/Seoul", NRT: "Asia/Tokyo", HND: "Asia/Tokyo", KIX: "Asia/Tokyo", PEK: "Asia/Shanghai", PVG: "Asia/Shanghai", TPE: "Asia/Taipei", MNL: "Asia/Manila", CGK: "Asia/Jakarta", DPS: "Asia/Makassar", KUL: "Asia/Kuala_Lumpur",
  SYD: "Australia/Sydney", MEL: "Australia/Melbourne", BNE: "Australia/Brisbane", PER: "Australia/Perth", AKL: "Pacific/Auckland", CAI: "Africa/Cairo", JNB: "Africa/Johannesburg", CPT: "Africa/Johannesburg", NBO: "Africa/Nairobi", CMN: "Africa/Casablanca", RAK: "Africa/Casablanca",
};

const DT_PAT = "([a-z]{3,9}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?)";
const TM_PAT = "(\\d{1,2}:\\d{2}\\s*[ap]\\.?m\\.?)";
const at = (date, time) => (date ? `${date}T${time || "00:00"}` : undefined);

/**
 * What kind of message this is about a booking: a new one, a change or a cancellation.
 * Cancellations are recognised by plain wording; a "change" by schedule-change wording.
 */
export function changeKind(text) {
  const t = String(text || "").slice(0, 4000);
  if (/\b(has been|was|is now|have been)\s+cancel+ed\b|\bcancel+ation (?:is )?confirmed\b|\byour (?:booking|reservation|trip) (?:is )?cancel+ed\b/i.test(t)) return "cancelled";
  if (/\bschedule change\b|\b(has|have) (?:been )?changed\b|\bupdated (?:itinerary|reservation|booking)\b|\bnew (?:departure|flight) time\b|\bchange to your (?:booking|reservation|flight)\b/i.test(t)) return "changed";
  return "new";
}

/**
 * Proposals from one email: [{ type, name, provider, confirmation, segments?, start, end, location, guests, amount, currency,
 *   change, confidence, uncertain: [what's missing or unclear], evidence: [short phrases], fromMail }]
 */
export function bookingsFrom({ id = null, subject = "", text = "", from = {}, date } = {}) {
  const all = `${subject}\n${text}`.slice(0, 30000);
  const provider = clip(from.name, 80) || null;
  // a confirmation code has a digit, or is written in capitals ("QX7K2P", "HM-88123"): "Confirmation" itself isn't one
  let conf = null;
  const confRe = /(confirmation|booking|reservation|record locator|reference)\s*(?:code|number|no\.?|#|ref)?\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9-]{4,15})\b/gi;
  for (let c, n = 0; (c = confRe.exec(all)) && n < 50; n++) {
    const v = c[2];
    if ((/\d/.test(v) || v === v.toUpperCase()) && !/^(CONFIRMED|NUMBER|DETAILS|BOOKING)$/i.test(v)) { conf = v.toUpperCase(); break; }
    confRe.lastIndex = c.index + c[1].length; // the rejected word may itself start the real one ("confirmation Confirmation code: …")
  }
  const change = changeKind(all);
  const pay = moneyIn(all);
  const out = [];
  const base = (o) => ({ provider, confirmation: conf, change, fromMail: id, amount: pay?.amount ?? null, currency: pay?.currency ?? null, ...o });

  // flights: every "Flight XX 123 from AAA to BBB" line, each with its own times when the email gives them
  const flRe = /flight\s+([A-Z0-9]{2})\s?(\d{1,4})\s+from\s+([A-Z]{3})\s+to\s+([A-Z]{3})([^\n]*(?:\n(?!\s*flight\s)[^\n]*){0,3})/gi;
  const segs = [];
  let m;
  while ((m = flRe.exec(all)) && segs.length < 8) {
    const tail = m[5] || "";
    const dep = tail.match(new RegExp(`depart(?:s|ure|ing)?:?\\s+(?:on\\s+)?${DT_PAT}[^\\n]*?(?:at\\s+)?${TM_PAT}`, "i"));
    const arr = tail.match(new RegExp(`arriv(?:es|al|ing)?:?\\s+(?:on\\s+)?${DT_PAT}[^\\n]*?(?:at\\s+)?${TM_PAT}`, "i"));
    const d1 = dep ? dateNear(dep[1], date) : null, d2 = arr ? dateNear(arr[1], date) : null;
    const from3 = m[3].toUpperCase(), to3 = m[4].toUpperCase();
    segs.push({ carrier: m[1].toUpperCase(), number: m[2], from: from3, to: to3, dep: at(d1, dep && time24(dep[2])), arr: at(d2, arr && time24(arr[2])), depTz: AIRPORT_TZ[from3], arrTz: AIRPORT_TZ[to3] });
  }
  if (segs.length) {
    const uncertain = [];
    if (segs.some((s) => !s.dep)) uncertain.push("a departure time");
    if (segs.some((s) => !s.arr)) uncertain.push("an arrival time");
    if (segs.some((s) => !s.depTz || !s.arrTz)) uncertain.push("an airport's time zone");
    if (!conf) uncertain.push("the confirmation number");
    if (!pay) uncertain.push("the price");
    // a return leg: the last segment heads back to where the first one left
    if (segs.length > 1 && segs.at(-1).to === segs[0].from) segs.at(-1).dir = "return";
    for (let i = 1; i < segs.length; i++) if (!segs[i].dir) segs[i].dir = segs[i].from === segs[i - 1].to ? "connect" : "leg";
    segs[0].dir = "out";
    out.push(base({ type: "flight", name: `${segs[0].from} → ${segs.find((s) => s.dir !== "connect" && s.dir !== "return" && s.to !== segs[0].from)?.to || segs[0].to}${segs.some((s) => s.dir === "return") ? " return" : ""}`, segments: segs, start: segs[0].dep, end: segs.at(-1).arr, confidence: 1 - uncertain.length * 0.12, uncertain, evidence: segs.map((s) => `${s.carrier}${s.number} ${s.from}–${s.to}`) }));
  }

  // stays: check-in / check-out
  const ci = all.match(new RegExp(`check-?in:?\\s+(?:on\\s+)?(?:[a-z]+,?\\s+)?${DT_PAT}(?:[^\\n.]*?(?:after|from|at)?\\s*${TM_PAT})?`, "i"));
  const co = all.match(new RegExp(`check-?out:?\\s+(?:on\\s+)?(?:[a-z]+,?\\s+)?${DT_PAT}(?:[^\\n.]*?(?:before|by|until|at)?\\s*${TM_PAT})?`, "i"));
  if (ci && dateNear(ci[1], date)) {
    const prop = all.match(/(?:your (?:stay|reservation|booking) at|you're staying at|welcome to|property:?)\s+([^\n.,!]{3,80})/i)?.[1];
    const guests = Number(all.match(/(\d{1,2})\s+(?:guests?|adults?)/i)?.[1]) || null;
    const addr = all.match(/address:?\s+([^\n]{6,140})/i)?.[1];
    const airbnb = /airbnb/i.test(`${from.name} ${from.email} ${subject}`);
    const uncertain = [];
    if (!co) uncertain.push("the checkout date");
    if (!prop) uncertain.push("the property's name");
    if (!pay) uncertain.push("the price");
    out.push(base({ type: "lodging", subtype: airbnb ? "airbnb" : "hotel", name: clip(prop || provider || "Stay", 120), start: at(dateNear(ci[1], date), ci[2] ? time24(ci[2]) : undefined), end: co ? at(dateNear(co[1], date), co[2] ? time24(co[2]) : undefined) : undefined, checkIn: ci[2] ? time24(ci[2]) : undefined, checkOut: co?.[2] ? time24(co[2]) : undefined, guests, location: addr ? clip(addr, 200) : undefined, confidence: 1 - uncertain.length * 0.15, uncertain, evidence: [clip(ci[0], 80), co ? clip(co[0], 80) : null].filter(Boolean) }));
  }

  // trains (and buses): "Train 9612 from Lisbon Santa Apolónia to Porto Campanhã, departs Mar 3 at 9:00 AM"
  const tr = all.match(new RegExp(`\\b(train|bus|coach)\\s+(?:no\\.?\\s*)?([A-Z0-9]{1,6})?\\s*from\\s+([^\\n,]{2,60}?)\\s+to\\s+([^\\n,]{2,60}?)[,.\\s]+(?:[^\\n]*?)depart(?:s|ure)?:?\\s+(?:on\\s+)?${DT_PAT}[^\\n]*?(?:at\\s+)?${TM_PAT}`, "i"));
  if (tr) {
    const arr = all.match(new RegExp(`arriv(?:es|al)?:?\\s+(?:on\\s+)?${DT_PAT}[^\\n]*?(?:at\\s+)?${TM_PAT}`, "i"));
    const d1 = dateNear(tr[5], date);
    out.push(base({ type: tr[1].toLowerCase() === "train" ? "train" : "bus", name: `${clip(tr[3], 40)} → ${clip(tr[4], 40)}`, segments: [{ carrier: provider || undefined, number: tr[2] || undefined, fromName: clip(tr[3], 60), toName: clip(tr[4], 60), dep: at(d1, time24(tr[6])), arr: arr ? at(dateNear(arr[1], date), time24(arr[2])) : undefined, dir: "out" }], start: at(d1, time24(tr[6])), confidence: arr ? 0.85 : 0.7, uncertain: [arr ? null : "the arrival time", "the stations' time zone", conf ? null : "the confirmation number"].filter(Boolean), evidence: [clip(tr[0], 90)] }));
  }

  // rental cars: "Pick-up: Mar 3, 10:00 AM, Lisbon Airport" / "Return: Mar 6, 10:00 AM"
  const pu = all.match(new RegExp(`pick-?\\s?up:?\\s+(?:on\\s+)?${DT_PAT}[^\\n]*?${TM_PAT}(?:[,\\s]+(?:at\\s+)?([^\\n]{3,80}))?`, "i"));
  const ret = all.match(new RegExp(`(?:return|drop-?\\s?off):?\\s+(?:on\\s+)?${DT_PAT}[^\\n]*?${TM_PAT}(?:[,\\s]+(?:at\\s+)?([^\\n]{3,80}))?`, "i"));
  if (pu && /\b(car|rental|vehicle|hire)\b/i.test(all)) {
    const cls = all.match(/(?:car|vehicle) (?:class|type|group):?\s+([^\n]{3,60})/i)?.[1];
    out.push(base({ type: "car", name: clip(`${provider || "Rental car"}${cls ? ` · ${cls}` : ""}`, 120), vehicleClass: cls ? clip(cls, 60) : undefined, start: at(dateNear(pu[1], date), time24(pu[2])), end: ret ? at(dateNear(ret[1], date), time24(ret[2])) : undefined, location: pu[3] ? clip(pu[3], 120) : undefined, confidence: ret ? 0.85 : 0.65, uncertain: [ret ? null : "the return time", pay ? null : "the price"].filter(Boolean), evidence: [clip(pu[0], 90)] }));
  }

  // tables: "reservation for 2 at Taberna X on Mar 4 at 8:30 PM"
  const rs = all.match(new RegExp(`(?:table|reservation|booking) for (\\d{1,2})(?: people| guests)? at\\s+([^\\n]{2,60}?)\\s+on\\s+(?:[a-z]+,?\\s+)?${DT_PAT}\\s+at\\s+${TM_PAT}`, "i"));
  if (rs) out.push(base({ type: "dining", name: clip(rs[2], 80), venue: clip(rs[2], 80), guests: Number(rs[1]), start: at(dateNear(rs[3], date), time24(rs[4])), confidence: 0.9, uncertain: [], evidence: [clip(rs[0], 100)] }));

  // tickets: "2 tickets for <event> on Mar 5 at 7:00 PM"
  const tk = all.match(new RegExp(`(\\d{1,2})\\s+tickets?\\s+(?:for|to)\\s+([^\\n]{2,80}?)\\s+on\\s+(?:[a-z]+,?\\s+)?${DT_PAT}(?:\\s+at\\s+${TM_PAT})?`, "i"));
  if (tk) {
    const venue = all.match(/venue:?\s+([^\n]{3,80})/i)?.[1];
    out.push(base({ type: /concert|live|tour\b/i.test(tk[2]) ? "concert" : "event", name: clip(tk[2], 100), venue: venue ? clip(venue, 80) : undefined, tickets: `${tk[1]} ticket${tk[1] === "1" ? "" : "s"}`, start: at(dateNear(tk[3], date), tk[4] ? time24(tk[4]) : undefined), confidence: tk[4] ? 0.85 : 0.65, uncertain: [tk[4] ? null : "the start time", venue ? null : "the venue"].filter(Boolean), evidence: [clip(tk[0], 100)] }));
  }
  // a cancellation with only a confirmation number still matters: it points at a booking you have
  if (!out.length && change === "cancelled" && conf) out.push(base({ type: "other", name: clip(subject, 120), confidence: 0.6, uncertain: ["which booking it is, beyond the confirmation number"], evidence: [clip(subject, 100)] }));
  return out;
}

/**
 * What to do with a proposal, given what you already have:
 * → { action: "create" | "update" | "cancel" | "same" | "review", existing, trip, tripWhy, why: [reasons] }
 * Same confirmation number = the same booking (update it, cancel it, or it's a duplicate email).
 * The trip is suggested from the dates (within two days of a trip); you can always pick another.
 */
export function proposalPlan(p, { reservations = [], trips = [] } = {}) {
  const norm = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const existing = p.confirmation ? reservations.find((r) => norm(r.confirmation) === norm(p.confirmation) && (r.type === p.type || p.type === "other")) : null;
  const day = (p.start || "").slice(0, 10);
  const trip = existing ? trips.find((t) => t.id === existing.tripId) : trips.filter((t) => t.status !== "cancelled" && t.start && day && day >= addDays(t.start, -2) && day <= addDays(t.end || t.start, 2)).sort((a, b) => a.start.localeCompare(b.start))[0] || null;
  const why = [];
  if (existing) {
    if (p.change === "cancelled") return { action: existing.status === "cancelled" ? "same" : "cancel", existing, trip, why: ["Same confirmation number", "The email says it's cancelled"] };
    const changed = diffFields(existing, p);
    if (!changed.length) return { action: "same", existing, trip, why: ["Same confirmation number", "Nothing new in this email"] };
    return { action: "update", existing, trip, changed, why: ["Same confirmation number", p.change === "changed" ? "The email describes a change" : "Some details differ"] };
  }
  if (p.change === "cancelled") return { action: "review", existing: null, trip, why: ["A cancellation for a booking that isn't in Ash HQ"] };
  if (trip) why.push(`Its dates fall within ${trip.name}`);
  if (p.uncertain?.length) why.push(`Not stated: ${p.uncertain.join(", ")}`);
  return { action: p.confidence >= 0.75 && trip ? "create" : "review", existing: null, trip, tripWhy: trip ? `Dates within ${trip.name}` : null, why };
}
/** Fields an email changes on a booking you have (only what the email states; nothing it doesn't mention is cleared). */
export function diffFields(rec, p) {
  const out = [];
  for (const k of ["start", "end", "location", "guests", "checkIn", "checkOut"]) if (p[k] != null && p[k] !== rec[k]) out.push({ k, from: rec[k] ?? null, to: p[k] });
  if (p.amount != null && p.amount !== (rec.actual ?? rec.estimate)) out.push({ k: "actual", from: rec.actual ?? null, to: p.amount });
  if (p.segments?.length) {
    const key = (s) => `${s.carrier}${s.number}|${s.dep}|${s.arr}`;
    if (p.segments.map(key).join() !== (rec.segments || []).map(key).join()) out.push({ k: "segments", from: (rec.segments || []).length, to: p.segments.length });
  }
  return out;
}
/** The reservation record a confirmed proposal becomes (or the patch for an existing one). */
export function toReservation(p, { tripId, me = "me", subject = "" } = {}) {
  return {
    tripId, type: p.type === "other" ? "other" : p.type, name: p.name, provider: p.provider || undefined, confirmation: p.confirmation || undefined,
    status: p.change === "cancelled" ? "cancelled" : "confirmed", payment: p.amount != null ? "paid" : "unpaid",
    segments: p.segments?.map((s) => ({ ...s })), start: p.start, end: p.end, startTz: p.segments?.[0]?.depTz, endTz: p.segments?.at(-1)?.arrTz,
    location: p.location, venue: p.venue, guests: p.guests || undefined, checkIn: p.checkIn, checkOut: p.checkOut, subtype: p.subtype, vehicleClass: p.vehicleClass, tickets: p.tickets,
    actual: p.amount ?? undefined, currency: p.currency || undefined, paidBy: me, travelers: [me],
    prov: { via: "mail", ref: p.fromMail || undefined, label: subject ? `From “${String(subject).slice(0, 80)}”` : "From an email", conf: Math.max(0, Math.min(1, +(p.confidence || 0).toFixed(2))) },
    notes: p.uncertain?.length ? `Not in the email: ${p.uncertain.join(", ")}.` : undefined,
  };
}
