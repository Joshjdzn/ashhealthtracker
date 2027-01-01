/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Travel additions (pure, tested in test/s10travel.test.js).

   - COUNTRY: a small reference of stable facts (currency code, main time
     zone, the emergency number, plug types and voltage, Schengen area),
     written by hand and labelled as reference to check, never live data.
     Entry rules change: suggestions point to official sources instead of
     stating requirements.
   - tripSuggestions: what's worth preparing for a trip that's coming up,
     from the trip's own records. Proposals only: each is added to the
     trip's preparation or packing by the owner, never automatically.
   - businessDuring: Specular HQ meetings and deadlines (bridged records)
     that land inside the trip's dates.
   - compareOptions: stays, flights and other options side by side, in the
     trip's currency where a rate was entered, missing rates said so.
   - Weather: there's no verified forecast source, so it's "unavailable",
     never guessed.
   ────────────────────────────────────────────────────────────────────────── */
import { addDays, daysBetween } from "./recur.js";
import { convert, toMinor, fromMinor } from "./money.js";

export const REFERENCE_CHECKED = "2026-12";
/** Stable reference facts, checked by hand (REFERENCE_CHECKED). Keyed by the name people type and ISO code. */
export const COUNTRY = {
  GR: { name: "Greece", currency: "EUR", tz: "Europe/Athens", emergency: "112", plugs: "C, F (230 V)", schengen: true, aliases: ["greece", "hellas", "athens", "santorini", "crete", "mykonos", "thessaloniki", "rhodes", "corfu", "naxos", "paros"] },
  PT: { name: "Portugal", currency: "EUR", tz: "Europe/Lisbon", emergency: "112", plugs: "C, F (230 V)", schengen: true, aliases: ["portugal", "lisbon", "porto", "madeira", "algarve", "azores"] },
  ES: { name: "Spain", currency: "EUR", tz: "Europe/Madrid", emergency: "112", plugs: "C, F (230 V)", schengen: true, aliases: ["spain", "madrid", "barcelona", "seville", "valencia", "mallorca", "ibiza"] },
  FR: { name: "France", currency: "EUR", tz: "Europe/Paris", emergency: "112", plugs: "C, E (230 V)", schengen: true, aliases: ["france", "paris", "nice", "lyon", "marseille", "bordeaux"] },
  IT: { name: "Italy", currency: "EUR", tz: "Europe/Rome", emergency: "112", plugs: "C, F, L (230 V)", schengen: true, aliases: ["italy", "rome", "milan", "florence", "venice", "naples", "amalfi", "sicily"] },
  DE: { name: "Germany", currency: "EUR", tz: "Europe/Berlin", emergency: "112", plugs: "C, F (230 V)", schengen: true, aliases: ["germany", "berlin", "munich", "hamburg", "frankfurt"] },
  NL: { name: "Netherlands", currency: "EUR", tz: "Europe/Amsterdam", emergency: "112", plugs: "C, F (230 V)", schengen: true, aliases: ["netherlands", "holland", "amsterdam", "rotterdam"] },
  GB: { name: "United Kingdom", currency: "GBP", tz: "Europe/London", emergency: "999 or 112", plugs: "G (230 V)", schengen: false, aliases: ["united kingdom", "uk", "england", "london", "scotland", "edinburgh", "wales"] },
  IE: { name: "Ireland", currency: "EUR", tz: "Europe/Dublin", emergency: "112 or 999", plugs: "G (230 V)", schengen: false, aliases: ["ireland", "dublin"] },
  MX: { name: "Mexico", currency: "MXN", tz: "America/Mexico_City", emergency: "911", plugs: "A, B (127 V)", schengen: false, aliases: ["mexico", "cancun", "mexico city", "tulum", "cabo"] },
  CA: { name: "Canada", currency: "CAD", tz: "America/Toronto", emergency: "911", plugs: "A, B (120 V)", schengen: false, aliases: ["canada", "toronto", "vancouver", "montreal"] },
  JP: { name: "Japan", currency: "JPY", tz: "Asia/Tokyo", emergency: "110 police, 119 fire and ambulance", plugs: "A, B (100 V)", schengen: false, aliases: ["japan", "tokyo", "kyoto", "osaka"] },
  US: { name: "United States", currency: "USD", tz: "America/New_York", emergency: "911", plugs: "A, B (120 V)", schengen: false, aliases: ["united states", "usa", "us"] },
};
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
/** The countries a trip visits, from its destinations (country, then city) or its destination text. Unknown places give nothing. */
export function countriesOf(trip) {
  const found = new Map();
  const test = (text) => {
    const n = norm(text);
    if (!n) return;
    for (const [code, c] of Object.entries(COUNTRY)) {
      if (n === code.toLowerCase() || c.aliases.some((a) => n === a || new RegExp(`(^|[^a-z])${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(n))) found.set(code, { code, ...c });
    }
  };
  for (const d of trip?.destinations || []) { test(d.country); if (!found.size) test(d.city || d.name); }
  if (!found.size) test(trip?.destination);
  return [...found.values()];
}

/** Specular HQ meetings, deadlines and production days (bridged records) inside the trip's dates. */
export function businessDuring(trip, bridged = []) {
  if (!trip?.start) return [];
  const a = trip.start, b = trip.end || trip.start;
  const out = [];
  for (const r of bridged) {
    if (r.app !== "specular-hq" || r.archived || r.deleted) continue;
    const p = r.payload || {};
    const day = (p.start || p.due || p.date || "").slice(0, 10);
    if (!day || day < a || day > b) continue;
    out.push({ id: r.id, day, title: p.title || "Business item", type: r.type, time: p.dueTime || (p.start || "").slice(11, 16) || null });
  }
  return out.sort((x, y) => (x.day + (x.time || "")).localeCompare(y.day + (y.time || "")));
}

/**
 * What's worth preparing for a trip, from its own records. Each suggestion can be added to preparation (or packing)
 * with one tap; it's never added for you, and it disappears once something equivalent is already there.
 * ctx: { today, homeCurrency, rates: { CUR: {...} }, docs, reservations, bridged, offlineSaved }
 * → [{ id, text, why, add: { to: "prep"|"packing", item }, source }]
 */
export function tripSuggestions(trip, ctx = {}) {
  const { today, homeCurrency = "USD", rates = {}, docs = [], reservations = [], bridged = [], offlineSaved = false } = ctx;
  if (!trip?.start || trip.status === "cancelled" || trip.status === "done" || (trip.end || trip.start) < today) return [];
  const has = (re) => [...(trip.prep || []).map((p) => p.title), ...(trip.packing || []).map((p) => p.text)].some((t) => re.test(t || ""));
  const out = [];
  const add = (id, text, why, to = "prep", extra = {}, source = "") => out.push({ id, text, why, add: { to, item: to === "prep" ? { title: text, ...extra } : { text, group: extra.group || "Electronics" } }, source });
  const cs = countriesOf(trip);
  const abroad = cs.some((c) => c.code !== "US");
  const daysOut = daysBetween(today, trip.start);
  if (abroad) {
    if (!has(/entry requirement|visa|etias|ees/i)) add("entry", "Check entry requirements on official sources", `Rules for ${cs.map((c) => c.name).join(", ")} can change. Check the destination government's and your own government's travel pages.`, "prep", { priority: "high", due: daysOut > 7 ? addDays(trip.start, -7) : today, cat: "documents" }, "Reminder");
    if (cs.some((c) => c.schengen) && !has(/passport/i)) {
      const need = addDays(trip.end || trip.start, 90);
      add("passport", `Check your passport is valid until at least ${need}`, "For the Schengen area, a passport is generally expected to be valid three months past the day you leave and issued within ten years. Confirm on official sources.", "prep", { priority: "high", auto: "passport", cat: "documents" }, "Reference");
    }
  }
  for (const c of cs) {
    if (c.currency !== homeCurrency && !rates[c.currency] && !has(new RegExp(`${c.currency}|exchange rate`, "i"))) add(`fx-${c.currency}`, `Add a ${c.currency} exchange rate`, `Costs in ${c.currency} can't be added up in ${homeCurrency} until you enter a rate (Wealth → Settings). Ash never looks one up for you.`, "prep", { cat: "money" }, "Your settings");
    if (c.code !== "US" && c.plugs && !c.plugs.startsWith("A, B") && !has(/adapter|plug/i)) add(`plug-${c.code}`, `Plug adapter (type ${c.plugs.split(" (")[0]})`, `${c.name} uses plug types ${c.plugs}. Reference, checked ${REFERENCE_CHECKED}.`, "packing", { group: "Electronics" }, "Reference");
  }
  const insured = docs.some((d) => !d.archived && /insurance/i.test(`${d.title || ""} ${d.category || ""}`) && (!d.tripId || d.tripId === trip.id));
  if (abroad && !insured && !has(/insurance/i)) add("insurance", "Decide on travel insurance and note the policy", "No travel insurance document is recorded. If you have cover (a card's or a policy), adding it keeps the number at hand.", "prep", { cat: "documents" }, "Your records");
  if (!(trip.emergency || []).length && !has(/emergency contact/i)) add("emergency", "Note emergency contacts for this trip", `Someone at home, your accommodation, and local numbers${cs.length ? ` (${cs.map((c) => `${c.name}: ${c.emergency}`).join("; ")})` : ""}.`, "prep", { cat: "safety" }, cs.length ? "Reference" : "Reminder");
  const biz = businessDuring(trip, bridged);
  if (biz.length && !has(/out of office|cover for|delegate/i)) add("biz", `Plan cover for ${biz.length} business item${biz.length === 1 ? "" : "s"} during the trip`, biz.slice(0, 3).map((x) => `${x.day}: ${x.title}`).join("; "), "prep", { priority: "high", cat: "work" }, "Specular HQ");
  if (!offlineSaved && daysOut <= 14 && !has(/offline/i)) add("offline", "Keep the itinerary offline on your phone", "Times and places stay readable with no signal (Ready to go → Keep offline).", "prep", { cat: "phone" }, "Ash HQ");
  const flights = reservations.filter((r) => r.tripId === trip.id && r.type === "flight" && r.status !== "cancelled");
  if (flights.length && !flights.some((r) => r.checkinOpens) && !has(/check.?in/i)) add("checkin", "Note when online check-in opens", "Usually 24–48 hours before departure, depending on the airline: add it to the booking so Ash can remind you.", "prep", { cat: "transport" }, "Reminder");
  return out;
}

/**
 * Options you're weighing (stays, flights…), grouped by kind, each in the trip's currency where a rate exists.
 * → [{ kind, items: [{ ...option, inTrip, missingRate, cheapest }], picked }]
 */
export function compareOptions(trip, rates = {}, cur = "USD") {
  const by = new Map();
  for (const o of trip?.options || []) {
    const c = o.currency || cur;
    const conv = o.price != null ? convert(Number(o.price), c, cur, rates) : null;
    const inTrip = conv && conv.amount != null ? conv.amount : null;
    const row = { ...o, inTrip, missingRate: o.price != null && inTrip == null, perNight: o.nights > 0 && inTrip != null ? fromMinor(Math.round(toMinor(inTrip, cur) / o.nights), cur) : null };
    if (!by.has(o.kind || "other")) by.set(o.kind || "other", []);
    by.get(o.kind || "other").push(row);
  }
  return [...by.entries()].map(([kind, items]) => {
    const priced = items.filter((x) => x.inTrip != null);
    const min = priced.length ? Math.min(...priced.map((x) => x.inTrip)) : null;
    return { kind, items: items.map((x) => ({ ...x, cheapest: min != null && priced.length > 1 && x.inTrip === min })).sort((a, b) => (Number(!!b.picked) - Number(!!a.picked)) || ((a.inTrip ?? Infinity) - (b.inTrip ?? Infinity))), picked: items.find((x) => x.picked) || null };
  });
}

/** Weather has no verified source connected: always unavailable, with why (so nothing is ever guessed). */
export const weatherStatus = () => ({ status: "unavailable", why: "No verified forecast source is connected, so Ash doesn't show weather. Check a forecast service closer to the date." });
