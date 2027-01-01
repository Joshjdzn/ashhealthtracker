/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Universal Capture 2.0 (pure, tested in test/s10capture.test.js).
   One line in your own words becomes a short list of proposals to review
   before anything is created: "Dinner at Osteria Nove with Sam $84 last
   night" → a visit on Osteria Nove (with Sam, $84), a meal with Sam in
   People, the card charge it matches (linked, not copied), the trip it
   happened on, and, if you tick it, a dining experience for the archive.

   Deterministic first: words, amounts, dates, names you already have.
   Duplicates are caught before creation (a meal with the same people that
   day, a visit already logged, a charge already imported) and offered as
   a link instead. Names that aren't in People are listed, never guessed.
   Anything the planner can't read falls back to the single suggestion
   quick capture already makes (nlparse.js). No AI is used.
   ────────────────────────────────────────────────────────────────────────── */
import { parseEvent, classifyCapture } from "./nlparse.js";
import { nameScore, matchTxns } from "./links.js";
import { addDays } from "./recur.js";

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayText = (k) => `${MO[Number(k.slice(5, 7)) - 1]} ${Number(k.slice(8, 10))}`;
const moneyText = (a) => { try { return new Intl.NumberFormat("en-US", { style: "currency", currency: a.currency, maximumFractionDigits: Number.isInteger(a.amount) ? 0 : 2 }).format(a.amount); } catch { return `${a.currency} ${a.amount}`; } };
const SYM = { "$": "USD", "€": "EUR", "£": "GBP", "¥": "JPY" };
const WORD_CUR = { usd: "USD", dollars: "USD", eur: "EUR", euros: "EUR", gbp: "GBP", pounds: "GBP", jpy: "JPY", yen: "JPY" };
const MEALS = ["breakfast", "brunch", "lunch", "dinner", "drinks", "coffee", "supper"];
const SPECIAL = /\b(birthday|anniversary|celebrat\w*|amazing|incredible|unforgettable|best (meal|dinner|night)|first time|proposal|graduation)\b/i;
const STOP = /\s+(?:at|on|for|in|last|yesterday|today|tonight|this|\$|€|£|¥|\d)\b|[.;!?]|$/i;

/** An amount in the text: { amount, currency } or null. "$" is your currency when it's a dollar currency. */
export function readAmount(text, base = "USD") {
  const m = /([$€£¥])\s?(\d{1,7}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)|(\d{1,7}(?:[.,]\d{1,2})?)\s?(usd|eur|gbp|jpy|dollars|euros|pounds|yen)\b/i.exec(text);
  if (!m) return null;
  const raw = (m[2] || m[3]).replace(/,(?=\d{3}\b)/g, "").replace(",", ".");
  const amount = Number(raw);
  if (!(amount > 0)) return null;
  const currency = m[1] ? (m[1] === "$" && /^(USD|CAD|AUD|NZD|SGD|HKD|MXN)$/.test(base) ? base : SYM[m[1]]) : WORD_CUR[m[4].toLowerCase()];
  return { amount, currency, text: m[0] };
}

/** The day it happened: "last night", "yesterday", "tonight", a weekday or a date; else today. → { date, said } */
export function readDay(text, today) {
  const s = text.toLowerCase();
  if (/\b(last night|yesterday)\b/.test(s)) return { date: addDays(today, -1), said: /last night/.test(s) ? "last night" : "yesterday" };
  if (/\b(tonight|today|this (morning|afternoon|evening))\b/.test(s)) return { date: today, said: "today" };
  const p = parseEvent(text, today);
  const dated = p.found.some((f) => !/^\d+ min$/.test(f) && !/^\d{1,2}(:\d\d)? ?[AP]M/i.test(f));
  if (dated && p.date) {
    // a bare weekday means the last one (captures are mostly about what happened), unless a time says it's ahead
    let d = p.date;
    if (d > today && p.startTime == null && /\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b/i.test(s) && !/\bnext\b/i.test(s)) d = addDays(d, -7);
    // a month and day with no year, months ahead, is last year's ("on Dec 20" written on Jan 1)
    if (d > today && p.startTime == null && !/\b\d{4}\b/.test(s) && d > addDays(today, 150)) d = `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;
    return { date: d, said: p.found.find((f) => !/^\d+ min$/.test(f)) || "", time: p.startTime ?? null };
  }
  return { date: today, said: "", time: p.startTime ?? null };
}

/** People named after "with": matched to yours by full name, preferred name or first name. → { ids, unknown: [names] } */
export function readPeople(text, people = []) {
  const m = /\bwith\s+(.+)/i.exec(text);
  if (!m) return { ids: [], unknown: [] };
  const tail = m[1], stop = STOP.exec(tail);
  const names = tail.slice(0, stop ? stop.index : tail.length).split(/\s*(?:,|\band\b|&|\+)\s*/i).map((x) => x.trim().replace(/^(my|the)\s+/i, "")).filter(Boolean);
  const ids = [], unknown = [];
  for (const n of names) {
    const low = n.toLowerCase();
    const hit = people.find((p) => p.name?.toLowerCase() === low) || people.find((p) => p.preferred?.toLowerCase() === low)
      || people.filter((p) => p.name?.toLowerCase().split(/\s+/)[0] === low).sort((a, b) => a.name.length - b.name.length)[0]
      || people.find((p) => (p.relation || "").toLowerCase() === low);
    if (hit) { if (!ids.includes(hit.id)) ids.push(hit.id); } else if (/^[A-Za-z][\w'-]{0,30}( [A-Z][\w'-]{0,30})?$/.test(n)) unknown.push(n);
  }
  return { ids, unknown };
}

/** The venue: a restaurant you already have whose name appears in the text, else the capitalised words after "at". */
export function readVenue(text, restaurants = []) {
  const low = ` ${text.toLowerCase()} `;
  const known = restaurants.filter((r) => r.name && low.includes(` ${r.name.toLowerCase()}`)).sort((a, b) => b.name.length - a.name.length)[0];
  if (known) return { name: known.name, rec: known };
  const m = /\b(?:at|@)\s+((?:the\s+)?[A-Z0-9][\w'&.-]*(?:\s+(?:[A-Z0-9][\w'&.-]*|&|de|del|la|le|of|the))*)/.exec(text);
  if (!m) return null;
  const name = m[1].replace(/\s+(?:with|on|for)$/i, "").trim();
  // a fuzzy match to one you have ("Osteria 9" vs "Osteria Nove" stays separate unless the names are close)
  const close = restaurants.map((r) => ({ r, s: nameScore(r.name, name) })).filter((x) => x.s >= 0.8).sort((a, b) => b.s - a.s)[0];
  return close ? { name: close.r.name, rec: close.r, fuzzy: true } : { name, rec: null };
}

/**
 * The proposals for one captured line. Data (yours, already loaded):
 *   { people, restaurants, trips, interactions, txns, currency }
 * → { kind: "dining" | "people" | "single", items: [{ id, kind, action, title, detail, why, on, dup, fields }], unknown, classic }
 * action: "create" a record, "update" one you have (add a visit), or "link" (point at what exists, copy nothing).
 */
export function planCapture(text, data = {}, today, { base = data.currency || "USD" } = {}) {
  const raw = String(text || "").trim();
  const classic = classifyCapture(raw, today);
  if (!raw) return { kind: "single", items: [], unknown: [], classic };
  const low = raw.toLowerCase();
  const amount = readAmount(raw, base), day = readDay(raw, today), who = readPeople(raw, data.people || []);
  const meal = MEALS.find((w) => new RegExp(`\\b${w}\\b`).test(low)) || null;
  const venue = readVenue(raw, data.restaurants || []);
  const trip = (data.trips || []).find((t) => !t.archived && t.status !== "cancelled" && t.start && t.start <= day.date && (t.end || t.start) >= day.date) || null;
  const items = [];
  let n = 0;
  const add = (x) => items.push({ id: `p${++n}`, on: true, dup: null, ...x });
  const inFuture = day.date > today;

  // dining: a meal word or a venue, in the past or today
  if ((meal || (venue && (amount || who.ids.length))) && venue && !inFuture) {
    const title = `${meal ? meal[0].toUpperCase() + meal.slice(1) : "Meal"} at ${venue.name}`;
    const visit = { date: day.date, people: who.ids, ...(amount ? { cost: amount.amount, currency: amount.currency } : {}) };
    const dupVisit = venue.rec ? (venue.rec.visits || []).find((v) => v.date === day.date) : null;
    add({ kind: "restaurant", action: venue.rec ? "update" : "create", title: venue.rec ? `Add a visit to ${venue.name}` : `Add ${venue.name} to your places`, detail: [dayText(day.date), amount ? moneyText(amount) : ""].filter(Boolean).join(" · "),
      why: venue.rec ? (venue.fuzzy ? `Close to “${venue.rec.name}”, a restaurant you have` : `“${venue.name}” is one of your restaurants`) : `You wrote “at ${venue.name}”`,
      dup: dupVisit ? { kind: "restaurant", id: venue.rec.id, title: `A visit on ${dayText(day.date)} is already logged` } : null, on: !dupVisit,
      fields: { restaurantId: venue.rec?.id || null, name: venue.name, visit, tripId: trip?.id || null } });
    if (who.ids.length) {
      const dupMeal = (data.interactions || []).find((i) => !i.archived && i.date === day.date && (i.people || []).some((p) => who.ids.includes(p)) && ["meal", "outing", "meeting"].includes(i.type));
      add({ kind: "interaction", action: "create", title: `${title} in People`, detail: dayText(day.date), why: "You named who you were with", dup: dupMeal ? { kind: "interaction", id: dupMeal.id, title: dupMeal.title || "A meal that day is already logged" } : null, on: !dupMeal,
        fields: { date: day.date, type: "meal", title, people: who.ids, place: venue.name, tripId: trip?.id || null } });
    }
    if (amount) {
      // a charge already imported is linked, never copied (the strongest candidate, and only a clear one)
      const best = matchTxns({}, data.txns || [], { amount: amount.amount, currency: amount.currency, date: day.date, name: venue.name, window: 4 })[0];
      const t = best && best.score >= 0.6 ? (data.txns || []).find((x) => x.id === best.id) : null;
      if (t) add({ kind: "txn", action: "link", title: `Link the charge: ${t.merchant || t.text || "transaction"} on ${dayText(t.date)}`, detail: moneyText({ amount: Math.abs(t.amount), currency: amount.currency }), why: best.why.join(", "), fields: { txnId: t.id } });
      else if (trip) add({ kind: "expense", action: "create", title: `Add to ${trip.name}'s spending`, detail: moneyText(amount), why: `${dayText(day.date)} is during ${trip.name}`, fields: { title, date: day.date, actual: amount.amount, currency: amount.currency, paidBy: "me", paid: "paid", tripId: trip.id, category: "food", split: { mode: "payer" } } });
    }
    add({ kind: "experience", action: "create", title: `Keep it in your life archive`, detail: title, why: SPECIAL.test(raw) ? "Sounds like one to remember" : "Only if it's one to remember", on: SPECIAL.test(raw),
      fields: { title, status: "done", kind: "memory", category: "restaurant", date: day.date, people: who.ids, place: venue.name, tripId: trip?.id || null, highlight: SPECIAL.test(raw) } });
    if (trip) items.forEach((x) => { if (x.fields.tripId) x.trip = trip.name; });
    return { kind: "dining", items, unknown: who.unknown, classic, day, amount, trip: trip ? { id: trip.id, name: trip.name } : null };
  }

  // people updates: called/texted/met someone; someone's birthday; a gift idea
  const bday = /^(.+?)(?:'s|s')\s+birthday\s+(?:is\s+)?(?:on\s+)?(.+)$/i.exec(raw);
  if (bday) {
    const p = readPeople(`with ${bday[1]}`, data.people || []);
    const d = parseEvent(bday[2], today);
    if (p.ids.length === 1 && d.date) {
      const person = (data.people || []).find((x) => x.id === p.ids[0]);
      add({ kind: "person", action: "update", title: `Set ${person.name}'s birthday to ${d.date.slice(5)}`, detail: person.birthday ? `was ${person.birthday}` : "", why: "You wrote whose birthday it is", fields: { personId: person.id, patch: { birthday: d.date.slice(5) } } });
      return { kind: "people", items, unknown: [], classic };
    }
  }
  const gift = /^gift idea (?:for\s+)?(.+?)\s*[:,-]\s*(.+)$/i.exec(raw);
  if (gift) {
    const p = readPeople(`with ${gift[1]}`, data.people || []);
    if (p.ids.length === 1) {
      const person = (data.people || []).find((x) => x.id === p.ids[0]);
      add({ kind: "person", action: "update", title: `Add a gift idea for ${person.name}`, detail: gift[2], why: "You wrote “gift idea for”", fields: { personId: person.id, patch: { gifts: [...new Set([...(person.gifts || []), gift[2].trim()])] } } });
      return { kind: "people", items, unknown: [], classic };
    }
  }
  const contact = /^(called|phoned|rang|texted|messaged|video called|facetimed|saw|met up with|met|caught up with|had coffee with)\s+(.+)$/i.exec(raw);
  if (contact && !inFuture) {
    const p = readPeople(`with ${contact[2]}`, data.people || []);
    if (p.ids.length) {
      const verb = contact[1].toLowerCase();
      const type = /call|phon|rang|facetim/.test(verb) ? "call" : /text|messag/.test(verb) ? "message" : "meeting";
      const dup = (data.interactions || []).find((i) => !i.archived && i.date === day.date && i.type === type && (i.people || []).some((x) => p.ids.includes(x)));
      add({ kind: "interaction", action: "create", title: `${type === "call" ? "A call" : type === "message" ? "Messages" : "Time together"} with ${p.ids.map((id) => (data.people || []).find((x) => x.id === id)?.name).join(", ")}`, detail: dayText(day.date), why: `You wrote “${contact[1]}”`, dup: dup ? { kind: "interaction", id: dup.id, title: "Already logged that day" } : null, on: !dup,
        fields: { date: day.date, type, people: p.ids, title: raw.slice(0, 200) } });
      return { kind: "people", items, unknown: p.unknown, classic };
    }
  }

  return { kind: "single", items: [], unknown: who.unknown, classic };
}
