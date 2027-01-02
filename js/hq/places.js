/* Ash HQ: the places library (Sprint 11 §9). Pure and Node-importable.

   One list of the places you know: the `place` records (Travel's
   destinations, now with everyday categories too) and Food's `restaurant`
   records, read where they already live. Nothing is copied between them.
   When a place and a restaurant have exactly the same name in the same city,
   they're shown as one entry; the records themselves are never merged.

   The map is a plot of the coordinates you entered, with no map tiles and no
   mapping service. Distances are straight lines between two recorded points.
   Nothing reads the device's location. Recommendations come only from your
   own records (ratings, tags, visits, companions, budget), each with its
   reasons. Opening hours and live details aren't known, and are never
   claimed. */

import { daysBetween } from "./recur.js";

// [label, icon, group]; keys in the first block predate Sprint 11 and keep their meaning
export const PLACE_CATS = {
  sight: ["Attraction", "pin", "see"], food: ["Food & drink", "utensils", "eat"], stay: ["Hotel or stay", "bed", "travel"],
  airport: ["Airport", "plane", "travel"], station: ["Station", "train", "travel"], car: ["Car rental", "car", "travel"],
  activity: ["Activity", "ticket", "do"], shopping: ["Shop", "bag", "do"], city: ["City", "map", "travel"], country: ["Country", "travel", "travel"],
  restaurant: ["Restaurant", "fork", "eat"], cafe: ["Café", "coffee", "eat"], bar: ["Bar", "music", "eat"],
  gym: ["Gym", "dumbbell", "do"], park: ["Park", "leaf", "see"], museum: ["Museum", "palette", "see"], venue: ["Entertainment venue", "film", "do"],
  work: ["Work-friendly", "laptop", "work"], study: ["Study spot", "book", "work"], social: ["Social", "people", "do"],
  other: ["Other", "dots", "other"],
};
export const PLACE_GROUPS = { eat: "Eat & drink", see: "See", do: "Do", work: "Work & study", travel: "Travel", other: "Other" };
export const PLACE_STATUS = { favorite: "Favourite", visited: "Been there", wishlist: "Want to visit", saved: "Saved" };
// suggestions only: an occasion is whatever you tag a place with
export const OCCASIONS = ["Quick bite", "Catch-up", "Celebration", "Date night", "Family", "Groups", "Solo", "Work session", "Outdoors", "Rainy day", "Late", "Weekend"];

const low = (s) => String(s || "").trim().toLowerCase();
const key = (name, city) => `${low(name).replace(/[^a-z0-9]+/g, " ").trim()}|${low(city)}`;

/** A place record's visits: the detailed entries first, then bare dates from `visited` not already among them. Newest first. */
export function visitsOf(p = {}) {
  const out = (p.visits || []).filter((v) => v?.date).map((v) => ({ date: v.date, people: v.people || [], note: v.note || "", cost: v.cost ?? null, currency: v.currency || "", rating: v.rating || 0 }));
  const have = new Set(out.map((v) => v.date));
  for (const d of p.visited || []) if (d && !have.has(d)) { out.push({ date: d, people: [], note: "", cost: null, currency: "", rating: 0 }); have.add(d); }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

/** Every place you know, in one shape: [{ k, id, name, cat, group, city, country, area, lat, lng, status, rating, price, tags, occasions, favItems, people, visits, last, tripIds, url, also, rec }] */
export function allPlaces(lib = {}) {
  const out = [];
  for (const p of lib.places || []) {
    if (p.archived) continue;
    const visits = visitsOf(p);
    out.push({ k: "place", id: p.id, name: p.name, cat: PLACE_CATS[p.category] ? p.category : "other", city: p.city || "", country: p.country || "", area: p.address || "",
      lat: p.lat ?? null, lng: p.lng ?? null, status: p.status || "saved", rating: p.rating || 0, price: p.price || null, tags: p.tags || [], occasions: p.occasions || [],
      favItems: p.favItems || [], people: p.personIds || [], visits, last: visits[0]?.date || null, tripIds: p.tripIds || [], url: p.url || "", also: [], rec: p });
  }
  const byKey = new Map(out.filter((x) => x.city).map((x) => [key(x.name, x.city), x]));
  for (const r of lib.restaurants || []) {
    if (r.archived) continue;
    const visits = (r.visits || []).filter((v) => v?.date).map((v) => ({ date: v.date, people: v.people || [], note: v.note || "", cost: v.cost ?? null, currency: v.currency || "", rating: 0 })).sort((a, b) => b.date.localeCompare(a.date));
    const status = r.favorite ? "favorite" : r.status === "been" ? "visited" : r.status === "want" ? "wishlist" : "saved";
    const twin = r.city ? byKey.get(key(r.name, r.city)) : null;
    if (twin) { // the same place saved twice: show it once, and keep both records as they are
      twin.also.push({ k: "restaurant", id: r.id });
      twin.visits = [...twin.visits, ...visits.filter((v) => !twin.visits.some((w) => w.date === v.date))].sort((a, b) => b.date.localeCompare(a.date));
      twin.last = twin.visits[0]?.date || null;
      twin.favItems = [...new Set([...twin.favItems, ...(r.dishes || [])])];
      if (!twin.price && r.price) twin.price = r.price;
      if (twin.cat === "food" || twin.cat === "other") twin.cat = "restaurant";
      continue;
    }
    out.push({ k: "restaurant", id: r.id, name: r.name, cat: "restaurant", city: r.city || "", country: "", area: r.area || "", lat: null, lng: null, status, rating: r.rating || 0, price: r.price || null,
      tags: [...(r.cuisine ? [r.cuisine] : []), ...(r.tags || [])], occasions: [], favItems: r.dishes || [], people: [], visits, last: visits[0]?.date || null, tripIds: r.tripId ? [r.tripId] : [], url: r.url || "", also: [], rec: r });
  }
  for (const x of out) x.group = PLACE_CATS[x.cat]?.[2] || "other";
  return out;
}

/** Filter by { group, cat, status, city, q } (q matches name, city, area, tags, favourite items). */
export function filterPlaces(list = [], { group = "", cat = "", status = "", city = "", q = "" } = {}) {
  const words = low(q).split(/\s+/).filter(Boolean);
  return list.filter((p) => (!group || p.group === group) && (!cat || p.cat === cat) && (!status || p.status === status) && (!city || low(p.city) === low(city))
    && words.every((w) => low([p.name, p.city, p.country, p.area, ...p.tags, ...p.occasions, ...p.favItems].join(" ")).includes(w)));
}

/** Cities with how many places each, most first. */
export function citiesOf(list = []) {
  const by = new Map();
  for (const p of list) if (p.city) { const c = by.get(low(p.city)) || { city: p.city, n: 0 }; c.n += 1; by.set(low(p.city), c); }
  return [...by.values()].sort((a, b) => b.n - a.n || a.city.localeCompare(b.city));
}

/** Straight-line distance in km between two recorded points (haversine). */
export function distanceKm(a, b) {
  if (a?.lat == null || a?.lng == null || b?.lat == null || b?.lng == null) return null;
  const R = 6371, rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Plot places with coordinates in a w×h box (equirectangular, corrected for latitude so a city isn't stretched), with padding.
 * → { pts: [{ x, y, p }], missing, spanKm } (missing: places without coordinates, listed rather than guessed)
 */
export function plotPlaces(list = [], w = 600, h = 360, pad = 28) {
  const has = list.filter((p) => p.lat != null && p.lng != null);
  const missing = list.length - has.length;
  if (!has.length) return { pts: [], missing, spanKm: 0 };
  const lats = has.map((p) => p.lat), lngs = has.map((p) => p.lng);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180) || 1e-6;
  const spanX = Math.max((maxLng - minLng) * k, 1e-4), spanY = Math.max(maxLat - minLat, 1e-4);
  const s = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanY);
  const ox = (w - spanX * s) / 2, oy = (h - spanY * s) / 2;
  const pts = has.map((p) => ({ x: Math.round((ox + (p.lng - minLng) * k * s) * 10) / 10, y: Math.round((h - oy - (p.lat - minLat) * s) * 10) / 10, p }));
  const spanKm = Math.round(distanceKm({ lat: minLat, lng: minLng }, { lat: maxLat, lng: maxLng }) || 0);
  return { pts, missing, spanKm };
}

/** A link that opens the place in the owner's own maps (only when they tap it; nothing is fetched). */
export function mapsLink(p) {
  if (p.lat != null && p.lng != null) return `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=17/${p.lat}/${p.lng}`;
  const q = [p.name, p.area, p.city, p.country].filter(Boolean).join(", ");
  return q ? `https://www.openstreetmap.org/search?query=${encodeURIComponent(q)}` : "";
}

/**
 * Where to go, from your own records only. want: { group, cat, occasion, budget (max price 1–4), city, near ({ lat, lng }),
 * radiusKm, people ([ids]), fresh (something new), today }. → [{ p, score, why: [..], note }] best first.
 * Places over budget or outside the city or radius are left out; an unknown price is kept and said so.
 */
export function recommendPlaces(list = [], want = {}, { names = {} } = {}) {
  const { group = "", cat = "", occasion = "", budget = 0, city = "", near = null, radiusKm = 5, people = [], fresh = false, today = "9999-12-31" } = want;
  const out = [];
  for (const p of list) {
    if ((group && p.group !== group) || (cat && p.cat !== cat)) continue;
    if (p.group === "travel" && !group && !cat) continue; // airports, stations and whole cities aren't somewhere to go tonight
    if (city && low(p.city) !== low(city)) continue;
    const km = near ? distanceKm(near, p) : null;
    if (near && (km == null || km > radiusKm)) continue;
    if (budget && p.price && p.price > budget) continue;
    const why = []; let score = 0;
    if (p.status === "favorite") { score += 3; why.push("A favourite"); }
    if (p.rating) { score += p.rating * 0.6; why.push(`You rated it ${p.rating}/5`); }
    if (occasion && [...p.occasions, ...p.tags].some((t) => low(t) === low(occasion))) { score += 3; why.push(`You tagged it “${occasion}”`); }
    const withThem = people.length ? p.visits.filter((v) => v.people.some((id) => people.includes(id))) : [];
    if (withThem.length) { const who = [...new Set(withThem.flatMap((v) => v.people.filter((id) => people.includes(id))))].map((id) => names[id]).filter(Boolean); score += 2; why.push(`You've been with ${who.join(" and ") || "them"} (${withThem.length}×)`); }
    else if (people.length && p.people.some((id) => people.includes(id))) { score += 1; why.push("Linked to who's coming"); }
    if (fresh) { if (p.status === "wishlist") { score += 6; why.push("On your want-to-visit list"); } else if (p.visits.length) score -= 3; }
    else if (p.visits.length >= 3) { score += 1; why.push(`${p.visits.length} visits`); }
    const ago = p.last ? daysBetween(p.last, today) : null;
    if (ago != null && ago >= 0 && ago <= 14) { score -= 1.5; why.push(`You were there ${ago === 0 ? "today" : ago === 1 ? "yesterday" : `${ago} days ago`}`); }
    if (km != null) { score += Math.max(0, 1 - km / radiusKm); why.push(`${km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`} in a straight line`); }
    if (budget && !p.price) why.push("Price not recorded");
    if (!why.length) why.push("Matches what you asked for");
    out.push({ p, score: Math.round(score * 100) / 100, why, note: "Opening hours aren't recorded here; check before you go." });
  }
  return out.sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name));
}

/** A place's story from your records: visits with who came, trips, and experiences whose place mentions it (labelled as a word match). */
export function placeStory(p, lib = {}) {
  const people = new Map((lib.persons || []).map((x) => [x.id, x]));
  const trips = (lib.trips || []).filter((t) => p.tripIds.includes(t.id));
  const name = low(p.name);
  const mentions = name.length >= 3 ? (lib.experiences || []).filter((e) => !e.archived && low(e.place).includes(name)).map((e) => ({ id: e.id, title: e.title, date: e.date || null, why: "mentions this place" })) : [];
  const visits = p.visits.map((v) => ({ ...v, who: v.people.map((id) => people.get(id)?.name).filter(Boolean) }));
  const company = new Map();
  for (const v of visits) for (const n of v.who) company.set(n, (company.get(n) || 0) + 1);
  const spent = visits.filter((v) => v.cost != null);
  return { visits, trips, mentions, company: [...company.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })), spent: spent.length ? { n: spent.length, currency: spent[0].currency } : null };
}

/** Add a visit to a place record (returns the patched record; the date also joins `visited`, which Travel reads). */
export function withVisit(rec, { date, people = [], note = "", cost = null, currency = "", rating = 0 }) {
  const visits = [...(rec.visits || []).filter((v) => v.date !== date), { date, ...(people.length ? { people } : {}), ...(note ? { note } : {}), ...(cost != null ? { cost, currency } : {}), ...(rating ? { rating } : {}) }].sort((a, b) => a.date.localeCompare(b.date));
  const visited = [...new Set([...(rec.visited || []), date])].sort();
  return { ...rec, visits, visited, status: rec.status === "wishlist" || rec.status === "saved" || !rec.status ? "visited" : rec.status };
}
