/* Ash HQ: purchase research (Sprint 11 §12). Pure and Node-importable.

   Something you're considering: the options, a budget, prices you've seen
   (entered by you, with where and when: nothing is looked up), features,
   pros and cons, warranty, expected lifespan, subscriptions and resale, and
   why you chose. The cost of ownership is calculated only from what you
   entered and says so; a missing lifespan leaves the yearly cost unknown
   rather than guessed. Buying is always yours: "I bought it" records a
   purchase you made, and nothing is ever bought for you. */

import { daysBetween } from "./recur.js";

export const RESEARCH_STATUS = { researching: "Researching", shortlisted: "Shortlisted", decided: "Decided", bought: "Bought", dropped: "Not buying" };
const low = (s) => String(s || "").trim().toLowerCase();
const round2 = (n) => Math.round(n * 100) / 100;

/** "Key: value" lines → [[key, value]] (lines without a colon are a feature with no value). */
export function featuresOf(opt = {}) {
  return (opt.features || []).map((line) => { const i = String(line).indexOf(":"); return i > 0 ? [line.slice(0, i).trim(), line.slice(i + 1).trim()] : [String(line).trim(), "✓"]; }).filter(([k]) => k);
}

/**
 * What an option costs to own, from entered values only.
 * years: its lifespan, or the one given. → { price, subs, resale, total, years, perYear, parts: [..], missing: [..] }
 */
export function ownershipCost(opt = {}, years = null) {
  const y = years ?? opt.lifespanYears ?? null;
  const price = opt.price ?? null;
  const missing = [];
  if (price == null) missing.push("price");
  if (y == null) missing.push("lifespan");
  const subs = opt.subMonthly ? round2(opt.subMonthly * 12 * (y || 1)) : 0;
  const resale = opt.resale || 0;
  const total = price == null ? null : round2(price + subs - resale);
  const parts = price == null ? [] : [["Price", price], ...(opt.subMonthly ? [[`Subscription, ${y || 1} year${(y || 1) === 1 ? "" : "s"}`, subs]] : []), ...(resale ? [["Expected resale", -resale]] : [])];
  return { price, subs, resale, total, years: y, perYear: total != null && y ? round2(total / y) : null, parts, missing };
}

/** Price observations for one option (matched by name), oldest first, with the lowest, latest and change since the first. */
export function priceTrend(prices = [], name = "") {
  const obs = prices.filter((p) => p.price != null && p.date && (!name || low(p.option) === low(name))).sort((a, b) => a.date.localeCompare(b.date));
  if (!obs.length) return { obs, lowest: null, latest: null, change: null };
  const lowest = obs.reduce((a, p) => (p.price < a.price ? p : a), obs[0]);
  const latest = obs[obs.length - 1];
  return { obs, lowest, latest, change: obs.length > 1 ? round2(latest.price - obs[0].price) : null };
}

/**
 * The comparison: each option with its cost of ownership, budget check, latest seen price and features, and a
 * feature matrix with every key any option has (a missing cell means not recorded, never "no").
 */
export function compareOptions(rec = {}) {
  const opts = (rec.options || []).filter((o) => o.name);
  const rows = opts.map((o) => {
    const trend = priceTrend(rec.prices, o.name);
    const price = trend.latest?.price ?? o.price ?? null;
    const cost = ownershipCost({ ...o, price });
    return { o, price, priceFrom: trend.latest ? `seen ${trend.latest.date}${trend.latest.store ? ` at ${trend.latest.store}` : ""}` : o.price != null ? "you entered" : null, trend, cost,
      overBudget: rec.budget != null && price != null && price > rec.budget, feats: Object.fromEntries(featuresOf(o).map(([k, v]) => [low(k), { k, v }])) };
  });
  const keys = [];
  for (const r of rows) for (const [lk, { k }] of Object.entries(r.feats)) if (!keys.some((x) => x.lk === lk)) keys.push({ lk, k });
  const matrix = keys.map(({ lk, k }) => ({ key: k, cells: rows.map((r) => r.feats[lk]?.v ?? null), same: rows.length > 1 && rows.every((r) => r.feats[lk] && low(r.feats[lk].v) === low(rows[0].feats[lk]?.v)) }));
  const priced = rows.filter((r) => r.cost.perYear != null);
  const cheapestPerYear = priced.length > 1 ? priced.reduce((a, r) => (r.cost.perYear < a.cost.perYear ? r : a), priced[0]).o.name : null;
  const cheapest = rows.filter((r) => r.price != null).sort((a, b) => a.price - b.price)[0]?.o.name || null;
  return { rows, matrix, cheapest, cheapestPerYear, chosen: rows.find((r) => r.o.chosen)?.o.name || null };
}

/** Things you already own that sound similar (shared words in the name or category; labelled as a word match). */
export function similarOwned(rec = {}, lib = {}) {
  const words = new Set(`${rec.title || ""} ${rec.category || ""}`.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4));
  if (!words.size) return [];
  const out = [];
  const scan = (kind, arr, name, href) => { for (const r of arr || []) { if (r.archived || r.status === "wishlist") continue; const n = name(r); const hit = String(n || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => words.has(w)); if (hit.length) out.push({ kind, id: r.id, name: n, why: `shares “${hit[0]}”`, href }); } };
  scan("asset", lib.assets, (r) => [r.brand, r.name].filter(Boolean).join(" "), "#/home");
  scan("garment", lib.garments, (r) => r.name, "#/wardrobe");
  scan("collectible", lib.collectibles, (r) => r.name, "#/collections");
  scan("digital", lib.digitals, (r) => r.name, "#/digital");
  scan("purchase", lib.purchases, (r) => r.item, "#/purchases");
  return out.slice(0, 8);
}

/** Where a research item stands, in words, and whether a decision date has passed. */
export function researchState(rec = {}, today) {
  const n = (rec.options || []).length;
  const chosen = (rec.options || []).find((o) => o.chosen);
  const late = !!(rec.decideBy && rec.decideBy < today && !["bought", "dropped"].includes(rec.status));
  const line = rec.status === "bought" ? "Bought" : rec.status === "dropped" ? "Not buying" : chosen ? `Leaning towards ${chosen.name}` : n ? `${n} option${n === 1 ? "" : "s"} to compare` : "No options yet";
  return { n, chosen: chosen || null, late, line, days: rec.decideBy ? daysBetween(today, rec.decideBy) : null };
}

/** A purchase record for the option you bought (you press the button; nothing is bought for you). */
export function purchaseFrom(rec, opt, today) {
  return { item: opt.name || rec.title, merchant: opt.store || "", date: today, amount: opt.price ?? null, currency: opt.currency || rec.currency || "", status: "ordered", notes: rec.rationale ? `Why: ${String(rec.rationale).slice(0, 1500)}` : "" };
}
/** A Home item for it, when it's the kind of thing Home keeps. */
export function assetFrom(rec, opt, today) {
  return { name: opt.name || rec.title, category: ["appliance", "electronics", "furniture", "equipment", "vehicle"].includes(rec.category) ? rec.category : "other", brand: opt.brand || "", purchased: today, price: opt.price ?? undefined, ...(opt.warrantyMonths ? { warrantyUntil: addMonths(today, opt.warrantyMonths) } : {}) };
}
function addMonths(k, m) { const [y, mo, d] = k.split("-").map(Number); const t = new Date(Date.UTC(y, mo - 1 + m, d)); return t.toISOString().slice(0, 10); }
