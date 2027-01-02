/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: wardrobe logic (pure, tested in test/s10wardrobe.test.js).
   Cost per wear is price ÷ wears you recorded (an outfit's wear counts for
   each of its pieces); not worn yet is "not worn yet", never a number.
   "Haven't worn lately" is a fact about your records, never a verdict.
   A haircut rhythm is worked out from the dates you logged.
   ────────────────────────────────────────────────────────────────────────── */
import { toMinor, fromMinor } from "./money.js";
import { addDays, daysBetween } from "./recur.js";

export const CATEGORY = { top: ["Tops", "shirt"], bottom: ["Bottoms", "layers"], dress: ["Dresses", "shirt"], outerwear: ["Outerwear", "umbrella"], shoes: ["Shoes", "steps"], accessory: ["Accessories", "gem"], watch: ["Watches", "watch"], jewelry: ["Jewellery", "gem"], bag: ["Bags", "bag"], other: ["Other", "dots"] };
export const ORDER = Object.keys(CATEGORY);

/** The pieces a wear covers: its own list, else its outfit's. */
export const piecesOf = (w, outfits = []) => (w.items?.length ? w.items : outfits.find((o) => o.id === w.outfitId)?.items || []);

/** Per piece: { count, last } from recorded wears. */
export function wearCounts(wears = [], outfits = []) {
  const out = new Map();
  for (const w of wears) {
    if (w.archived) continue;
    for (const id of new Set(piecesOf(w, outfits))) { const e = out.get(id) || { count: 0, last: null }; e.count += 1; if (!e.last || w.date > e.last) e.last = w.date; out.set(id, e); }
  }
  return out;
}
/** Price over recorded wears. → { perWear, wears, basis: "price"|"no-price"|"not-worn" } */
export function costPerWear(g, counts, cur = "USD") {
  const c = counts.get(g.id)?.count || 0;
  const price = g.price != null ? toMinor(g.price, g.currency || cur) : null;
  if (price == null) return { perWear: null, wears: c, basis: "no-price" };
  if (!c) return { perWear: null, wears: 0, basis: "not-worn" };
  return { perWear: fromMinor(Math.round(price / c), g.currency || cur), wears: c, basis: "price", currency: g.currency || cur };
}
/** Pieces you own with no wear recorded in `days` (and owned at least that long, when the purchase date is known). */
export function notWornLately(garments = [], counts, today, days = 180) {
  const since = addDays(today, -days);
  return garments.filter((g) => !g.archived && (g.status || "owned") === "owned" && (!g.purchased || g.purchased <= since))
    .filter((g) => { const last = counts.get(g.id)?.last; return !last || last < since; })
    .map((g) => ({ g, last: counts.get(g.id)?.last || null }));
}
/** Wears by day for a month "YYYY-MM": { "YYYY-MM-DD": [wear] }. */
export function outfitCalendar(wears = [], month) {
  const out = {};
  for (const w of wears) if (!w.archived && w.date?.startsWith(month)) (out[w.date] ||= []).push(w);
  return out;
}
/** What you own, by category, and what it cost where you recorded a price (per currency, never mixed). */
export function wardrobeStats(garments = [], cur = "USD") {
  const owned = garments.filter((g) => !g.archived && (g.status || "owned") === "owned");
  const byCat = {};
  for (const g of owned) byCat[g.category || "other"] = (byCat[g.category || "other"] || 0) + 1;
  const spent = {}, priced = owned.filter((g) => g.price != null);
  for (const g of priced) { const c = g.currency || cur; spent[c] = (spent[c] || 0) + toMinor(g.price, c); }
  const wish = garments.filter((g) => !g.archived && g.status === "wishlist");
  return { owned: owned.length, byCat, spent: Object.fromEntries(Object.entries(spent).map(([c, m]) => [c, fromMinor(m, c)])), priced: priced.length, wishlist: wish.length };
}
/** How often you get a haircut, from the dates you logged: median days between the last few. Needs three. */
export function haircutRhythm(looks = [], today) {
  const cuts = looks.filter((l) => !l.archived && (l.kind || "haircut") === "haircut" && l.date <= today).map((l) => l.date).sort();
  const last = cuts.at(-1) || null;
  if (cuts.length < 3) return { last, sinceDays: last ? daysBetween(last, today) : null, everyDays: null, count: cuts.length };
  const gaps = cuts.slice(-6).map((d, i, a) => (i ? daysBetween(a[i - 1], d) : null)).filter((x) => x != null).sort((a, b) => a - b);
  const mid = gaps.length % 2 ? gaps[(gaps.length - 1) / 2] : Math.round((gaps[gaps.length / 2 - 1] + gaps[gaps.length / 2]) / 2);
  return { last, sinceDays: daysBetween(last, today), everyDays: mid, nextAround: addDays(last, mid), count: cuts.length, estimate: true };
}
/** Packing lines for an outfit on a trip: its pieces not already on the list (by name). */
export function packOutfit(trip, outfit, garments = []) {
  const have = new Set((trip?.packing || []).map((p) => String(p.text || "").toLowerCase().trim()));
  return (outfit?.items || []).map((id) => garments.find((g) => g.id === id)).filter(Boolean)
    .filter((g) => !have.has(g.name.toLowerCase().trim()))
    .map((g) => ({ text: g.name, group: "Clothing", qty: 1, note: `From the outfit “${outfit.name}”` }));
}
