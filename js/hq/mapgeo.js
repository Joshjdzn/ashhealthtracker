/* Sprint 12: the map, the pure part (Node-importable, tested in test/s12maps.test.js).

   The map is drawn by Ash HQ itself: a public-domain world outline (vendor/map/world-110m.json) in the Natural Earth
   projection, with your places as pins. No tiles, no map service, no location. A place is pinned only when you (or
   the place search you chose) gave it coordinates; nothing is placed by guessing from its name.

   Visited countries come from your own records: places you marked visited or favourite (or with visits), and trips
   that are done or under way. Each counts once, with where it came from. */

const RAD = Math.PI / 180;

/** Natural Earth projection (Šavrič et al.): lng/lat in degrees → [x, y] with y pointing down, about [-2.7..2.7, -1.4..1.4]. */
export function project(lng, lat) {
  const l = lng * RAD, p = lat * RAD, p2 = p * p, p4 = p2 * p2;
  const x = l * (0.8707 - 0.131979 * p2 + p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4)));
  const y = p * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4)));
  return [x, -y];
}

/** The whole world's frame, with Antarctica left out (lat -58..84). */
export const WORLD = (() => { const [x0] = project(-180, 0), [x1] = project(180, 0), [, y0] = project(0, 84), [, y1] = project(0, -58); return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; })();

/** A frame around some points (projected), padded, never smaller than `min` degrees across, kept to the map's shape. */
export function fit(points, { pad = 0.25, minDeg = 6, aspect = WORLD.w / WORLD.h } = {}) {
  const pts = points.filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng));
  if (!pts.length) return { ...WORLD };
  const xy = pts.map((p) => project(p.lng, p.lat));
  let x0 = Math.min(...xy.map((p) => p[0])), x1 = Math.max(...xy.map((p) => p[0])), y0 = Math.min(...xy.map((p) => p[1])), y1 = Math.max(...xy.map((p) => p[1]));
  const min = minDeg * RAD * 0.87;
  let w = Math.max(x1 - x0, min), h = Math.max(y1 - y0, min / aspect);
  w *= 1 + pad * 2; h *= 1 + pad * 2;
  if (w / h > aspect) h = w / aspect; else w = h * aspect;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const box = { x: cx - w / 2, y: cy - h / 2, w, h };
  return box.w >= WORLD.w ? { ...WORLD } : box;
}

/** An SVG path for a country's rings (flat [lng*s, lat*s, …] lists). Precision follows the frame's size. */
export function countryPath(rings, scale = 10, digits = 3) {
  let d = "";
  for (const r of rings) {
    for (let i = 0; i < r.length; i += 2) {
      const [x, y] = project(r[i] / scale, r[i + 1] / scale);
      // a ring cut at the 180° meridian (Fiji, Russia) jumps from one edge of the map to the other: lift the pen there
      const jump = i && Math.abs(r[i] - r[i - 2]) > 180 * scale;
      d += `${!i || jump ? "M" : "L"}${x.toFixed(digits)} ${y.toFixed(digits)}`;
    }
    d += "Z";
  }
  return d;
}

/** Does a ring list's bounding box touch the frame? (skips drawing countries far outside a zoomed map) */
export function touches(rings, box, scale = 10) {
  for (const r of rings) for (let i = 0; i < r.length; i += 2) {
    const [x, y] = project(r[i] / scale, r[i + 1] / scale);
    if (x >= box.x - 0.05 && x <= box.x + box.w + 0.05 && y >= box.y - 0.05 && y <= box.y + box.h + 0.05) return true;
  }
  return false;
}

/* ── country names: what people (and the place search) write → the outline's name ── */
const ALIAS = {
  "united states": "United States of America", usa: "United States of America", us: "United States of America", "u.s.": "United States of America", "u.s.a.": "United States of America", america: "United States of America",
  uk: "United Kingdom", "u.k.": "United Kingdom", england: "United Kingdom", scotland: "United Kingdom", wales: "United Kingdom", "northern ireland": "United Kingdom", "great britain": "United Kingdom", britain: "United Kingdom",
  "czech republic": "Czechia", "bosnia and herzegovina": "Bosnia and Herz.", "dominican republic": "Dominican Rep.", "central african republic": "Central African Rep.",
  "democratic republic of the congo": "Dem. Rep. Congo", "dr congo": "Dem. Rep. Congo", "congo-kinshasa": "Dem. Rep. Congo", "republic of the congo": "Congo", "congo-brazzaville": "Congo",
  "north macedonia": "Macedonia", eswatini: "eSwatini", swaziland: "eSwatini", "ivory coast": "Côte d'Ivoire", "cote d'ivoire": "Côte d'Ivoire", "south sudan": "S. Sudan",
  "equatorial guinea": "Eq. Guinea", "western sahara": "W. Sahara", "solomon islands": "Solomon Is.", "falkland islands": "Falkland Is.", holland: "Netherlands", "the netherlands": "Netherlands",
  korea: "South Korea", "republic of korea": "South Korea", "korea, republic of": "South Korea", uae: "United Arab Emirates", türkiye: "Turkey", turkiye: "Turkey", burma: "Myanmar", "east timor": "Timor-Leste",
  "russian federation": "Russia", "viet nam": "Vietnam", "lao pdr": "Laos", "iran, islamic republic of": "Iran", "syrian arab republic": "Syria", "the bahamas": "Bahamas", "the gambia": "Gambia",
};
const norm = (s) => String(s || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
/** The outline's name for what was written ("USA" → "United States of America"), or the written name (trimmed) if unknown. */
export function countryName(s, known = null) {
  const n = norm(s);
  if (!n) return "";
  const a = ALIAS[n] || ALIAS[String(s).trim().toLowerCase()];
  if (a) return a;
  if (known) { const hit = known.find((k) => norm(k) === n); if (hit) return hit; }
  return String(s).trim().replace(/\b\w/g, (c) => c.toUpperCase());
}

/** The countries your records say you've been to: [{ name, from: ["place:…", "trip:…"], drawn }] sorted by name. */
export function visitedCountries({ places = [], trips = [], today = "" } = {}, known = null) {
  const out = new Map();
  const add = (name, from) => { const n = countryName(name, known); if (!n) return; if (!out.has(n)) out.set(n, new Set()); out.get(n).add(from); };
  for (const p of places) {
    const been = p.status === "visited" || p.status === "favorite" || p.verified || (p.visits || []).length || (p.visited || []).length;
    if (been && p.country) add(p.country, `place:${p.id}`);
  }
  for (const t of trips) {
    const under = t.status === "active" || (t.start && t.start <= today && (!t.end || t.end >= today) && !["cancelled", "idea"].includes(t.status));
    if (t.status !== "done" && !under) continue;
    for (const d of t.destinations || []) if (d.country) add(d.country, `trip:${t.id}`);
  }
  const drawn = known ? new Set(known) : null;
  return [...out].map(([name, from]) => ({ name, from: [...from], drawn: drawn ? drawn.has(name) : null })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Places that can be pinned (coordinates given), with a pin kind for the legend. */
export const PIN_KIND = { favorite: "Favourite", visited: "Been there", wishlist: "Want to go", saved: "Saved" };
export const PIN_FILTERS = [["all", "All"], ["food", "Food and drink"], ["do", "Things to do"], ["stay", "Stays"], ["wishlist", "Want to go"], ["visited", "Been there"]];
const FOOD = ["food", "restaurant", "cafe", "bar"], DO = ["sight", "activity", "museum", "park", "venue", "shopping"], STAY = ["stay"];
export function pinsFor(places, filter = "all") {
  return places.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && !p.archived).filter((p) =>
    filter === "all" ? true : filter === "food" ? FOOD.includes(p.category) : filter === "do" ? DO.includes(p.category) : filter === "stay" ? STAY.includes(p.category)
      : filter === "wishlist" ? p.status === "wishlist" : filter === "visited" ? ["visited", "favorite"].includes(p.status) || p.verified : true)
    .map((p) => { const [x, y] = project(p.lng, p.lat); return { id: p.id, name: p.name, x, y, kind: p.status in PIN_KIND ? p.status : "saved", category: p.category || "other", lat: p.lat, lng: p.lng }; });
}
