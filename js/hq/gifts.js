/* Ash HQ: gifts (Sprint 11 §13.2). Pure and Node-importable.

   Gifts you give and receive: the idea, who it's for, the occasion, a budget,
   what it cost, where it's up to (idea, planned, bought, wrapped, given),
   delivery from a linked purchase, and notes. Ideas come from what you wrote
   on the person's record (their gift ideas and their interests), each
   labelled with its source, never from the kind of relationship. Gifts
   already given aren't suggested again. Private to you: nothing here is
   shared, sent or scored. */

import { upcomingFor, INTEREST_FIELDS } from "./people.js";
import { addDays, daysBetween } from "./recur.js";

export const GIFT_OCCASIONS = { birthday: "Birthday", anniversary: "Anniversary", holiday: "Holiday", wedding: "Wedding", graduation: "Graduation", baby: "New baby", "thank-you": "Thank you", housewarming: "Housewarming", "just because": "Just because", other: "Other" };
export const GIFT_STEPS = ["idea", "planned", "bought", "wrapped", "given"];
export const GIFT_STATUS = { idea: "Idea", planned: "Planned", bought: "Bought", wrapped: "Wrapped", given: "Given", received: "Received", dropped: "Dropped" };
const low = (s) => String(s || "").trim().toLowerCase();
// the people's interests a gift could draw on (what you recorded; never inferred)
const GIFT_FIELDS = new Set(["books", "music", "hobbies", "foods", "drinks", "colors", "activities", "sports", "travel", "games", "movies", "shows"]);

/** The next status along the way (given is the end; received and dropped don't move). */
export const nextStep = (s) => { const i = GIFT_STEPS.indexOf(s); return i >= 0 && i < GIFT_STEPS.length - 1 ? GIFT_STEPS[i + 1] : null; };

/** Delivery as a linked purchase reports it (only what the purchase record says). */
export function deliveryOf(g, purchases = []) {
  const p = g.purchaseId ? purchases.find((x) => x.id === g.purchaseId) : null;
  if (p) return { state: p.status, source: "purchase", returnBy: p.returnBy || null };
  return g.delivery ? { state: g.delivery, source: "you noted" } : null;
}

/**
 * Occasions coming up for people you know, with where the gift for each is up to.
 * → [{ p, kind, label, date, days, gifts, state: none|idea|planned|bought|wrapped|given, budget, cost }]
 */
export function occasionsAhead(people = [], gifts = [], today, days = 90) {
  const out = [];
  for (const p of people) {
    if (p.archived) continue;
    for (const x of upcomingFor(p, today, days)) {
      if (!["birthday", "anniversary", "date"].includes(x.kind)) continue;
      const kind = x.kind === "date" ? "other" : x.kind;
      const mine = gifts.filter((g) => !g.archived && g.dir !== "received" && g.status !== "dropped" && (g.people || []).includes(p.id)
        && ((g.occasionDate && Math.abs(daysBetween(g.occasionDate, x.date)) <= 14) || (!g.occasionDate && g.occasion === kind && g.status !== "given")));
      const rank = (s) => GIFT_STEPS.indexOf(s);
      const best = mine.reduce((a, g) => (rank(g.status) > rank(a) ? g.status : a), "none");
      out.push({ p, kind, label: x.label, date: x.date, days: daysBetween(today, x.date), gifts: mine, state: mine.length ? best : "none",
        budget: mine.reduce((a, g) => a + (g.budget || 0), 0) || null, cost: mine.some((g) => g.cost != null) ? mine.reduce((a, g) => a + (g.cost || 0), 0) : null });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Every gift to or from a person: gift records and moments logged with a gift. Newest first. → [{ date, dir, item, cost, occasion, src, id }] */
export function giftHistory(personId, gifts = [], interactions = []) {
  const out = [];
  for (const g of gifts) if (!g.archived && (g.people || []).includes(personId) && (g.status === "given" || g.dir === "received" || g.status === "received")) out.push({ date: g.givenOn || g.occasionDate || null, dir: g.dir === "received" || g.status === "received" ? "received" : "given", item: g.title, cost: g.cost ?? null, currency: g.currency || "", occasion: g.occasion || "", src: "gift", id: g.id });
  for (const x of interactions) if (!x.archived && x.gift?.item && (x.people || []).includes(personId)) out.push({ date: x.date, dir: x.gift.dir || "given", item: x.gift.item, cost: x.gift.cost ?? null, currency: "", occasion: "", src: "interaction", id: x.id });
  return out.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
}

/**
 * Ideas for one person: what you wrote as gift ideas, idea records, then suggestions drawn from their recorded interests
 * (each with its source). Anything they've already been given is left out. → [{ text, source, kind: noted|idea|suggestion, id? }]
 */
export function ideasFor(p, gifts = [], interactions = [], max = 8) {
  const given = giftHistory(p.id, gifts, interactions).filter((h) => h.dir === "given").map((h) => low(h.item));
  const already = (t) => given.some((g) => g && (g.includes(low(t)) || low(t).includes(g)));
  const out = [], seen = new Set();
  const add = (x, about = x.text) => { const k = low(x.text); if (!k || seen.has(k) || already(about)) return; seen.add(k); out.push(x); };
  for (const g of gifts) if (!g.archived && g.status === "idea" && g.dir !== "received" && (g.people || []).includes(p.id)) add({ text: g.title, source: g.fromPref ? `From their ${g.fromPref}` : "Your idea", kind: "idea", id: g.id });
  for (const t of p.gifts || []) add({ text: t, source: "On their record", kind: "noted" });
  for (const [f, label] of INTEREST_FIELDS) {
    if (!GIFT_FIELDS.has(f)) continue;
    const titled = ["movies", "shows", "books", "music", "games"].includes(f);
    for (const v of (p[f] || []).slice(0, 2)) if (out.length < max) add({ text: titled ? `Something related to “${v}”` : `Something to do with ${String(v).toLowerCase()}`, source: `They like it (${label.toLowerCase()})`, kind: "suggestion", pref: label.toLowerCase() }, titled ? v : undefined); // a title already given ("Arrival poster") isn't suggested again; a broad interest can be
  }
  return out.slice(0, max);
}

/** Recorded spending on gifts you gave between two days (inclusive), by occasion and in total; only recorded costs count. */
export function giftSpend(gifts = [], from = "0000-01-01", to = "9999-12-31") {
  const given = gifts.filter((g) => { const d = String(g.givenOn || g.occasionDate || ""); return !g.archived && g.status === "given" && g.dir !== "received" && d && d >= from && d <= to; });
  const withCost = given.filter((g) => g.cost != null);
  const by = {};
  for (const g of withCost) by[g.occasion || "other"] = (by[g.occasion || "other"] || 0) + g.cost;
  return { n: given.length, costed: withCost.length, total: withCost.reduce((a, g) => a + g.cost, 0), byOccasion: by, currency: withCost[0]?.currency || "" };
}

/** Gifts in progress (planned, bought, wrapped), soonest occasion first, each with whether it's over its budget. */
export function inProgress(gifts = [], today) {
  return gifts.filter((g) => !g.archived && ["planned", "bought", "wrapped"].includes(g.status) && g.dir !== "received")
    .map((g) => ({ g, over: g.budget != null && g.cost != null && g.cost > g.budget, days: g.occasionDate ? daysBetween(today, g.occasionDate) : null, late: !!(g.occasionDate && g.occasionDate < today) }))
    .sort((a, b) => String(a.g.occasionDate || "9999").localeCompare(String(b.g.occasionDate || "9999")));
}

/** A new gift record's prefill for an occasion (status planned). */
export const planFor = (o) => ({ title: "", people: [o.p.id], occasion: o.kind, occasionDate: o.date, status: "planned", dir: "give" });
export { addDays };
