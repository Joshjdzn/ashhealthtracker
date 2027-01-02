/* Sprint 12: weather, the pure part (Node-importable, tested in test/s12weather.test.js).

   Forecasts come from Open-Meteo through the server (server/weather.mjs), only when you switch weather on, and only
   for places you chose: your home place and your trips' destinations. Never your live location.

   Everything here works on what the server returned. A forecast has a date it was fetched, and it's shown with that
   freshness; when there's no forecast (off, too far ahead, the service didn't answer) it says so and shows nothing
   invented. Suggestions (packing, what to wear, outdoor plans) are only suggestions, with their reason beside them. */

/** WMO weather codes (the ones Open-Meteo returns) → words and an icon. */
const WMO = [
  [[0], "Clear", "sun"], [[1], "Mostly clear", "sun"], [[2], "Partly cloudy", "cloud"], [[3], "Overcast", "cloud"],
  [[45, 48], "Fog", "cloud"], [[51, 53, 55, 56, 57], "Drizzle", "droplet"], [[61, 63, 66], "Rain", "droplet"], [[65, 67], "Heavy rain", "droplet"],
  [[71, 73, 77], "Snow", "cloud"], [[75], "Heavy snow", "cloud"], [[80, 81], "Showers", "droplet"], [[82], "Heavy showers", "droplet"],
  [[85, 86], "Snow showers", "cloud"], [[95], "Thunderstorms", "bolt"], [[96, 99], "Thunderstorms with hail", "bolt"],
];
export function codeText(code) {
  const hit = WMO.find(([cs]) => cs.includes(Number(code)));
  return hit ? { text: hit[1], ico: hit[2] } : { text: "Unknown", ico: "cloud" };
}
export const wet = (code) => [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(Number(code));
export const snowy = (code) => [71, 73, 75, 77, 85, 86].includes(Number(code));

/** "metric" or "imperial": your choice, or (auto) °F where the money is in US dollars. */
export const unitsFor = (hq) => (hq?.weather?.units === "metric" || hq?.weather?.units === "imperial" ? hq.weather.units : hq?.wealth?.currency === "USD" ? "imperial" : "metric");
export const temp = (c, units) => (c == null || !Number.isFinite(Number(c)) ? "–" : units === "imperial" ? `${Math.round(Number(c) * 9 / 5 + 32)}°` : `${Math.round(Number(c))}°`);
export const windText = (kmh, units) => (kmh == null ? "" : units === "imperial" ? `${Math.round(kmh / 1.609)} mph` : `${Math.round(kmh)} km/h`);

/** How old a forecast is: { text, stale } (stale after 6 hours: shown, but said). */
export function freshness(fetchedAt, now = Date.now()) {
  const t = Date.parse(fetchedAt || "");
  if (!Number.isFinite(t)) return { text: "not fetched", stale: true };
  const m = Math.max(0, Math.round((now - t) / 60000));
  const text = m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
  return { text: `Updated ${text}`, stale: m > 360 };
}

const addDays = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const HORIZON = 16; // Open-Meteo forecasts 16 days ahead (today included)

/** Which of a date range a forecast can cover: { status: "ok" | "partial" | "later" | "past" | "nodates", from, to, opensOn }. */
export function coverage(start, end, today, horizon = HORIZON) {
  if (!start) return { status: "nodates" };
  const last = addDays(today, horizon - 1), e = end && end >= start ? end : start;
  if (e < today) return { status: "past" };
  if (start > last) return { status: "later", opensOn: addDays(start, -(horizon - 1)) };
  const from = start < today ? today : start, to = e > last ? last : e;
  return { status: e > last ? "partial" : "ok", from, to };
}

/** The forecast's days within [from, to]. */
export const daysIn = (fc, from, to) => (fc?.days || []).filter((d) => d.date >= from && d.date <= to);

/** Where a trip's weather comes from: the first destination whose place has coordinates. → { name, lat, lng } | null. */
export function tripSpot(trip, places = []) {
  for (const d of trip?.destinations || []) {
    const p = d.placeId && places.find((x) => x.id === d.placeId);
    if (p && Number.isFinite(p.lat) && Number.isFinite(p.lng)) return { name: d.name || p.name, lat: p.lat, lng: p.lng, placeId: p.id };
  }
  return null;
}

/** Packing suggestions from a trip's forecast: [{ text, group, why }]; nothing already on the list (case-insensitive). */
export function packingHints(days, packing = [], units = "metric") {
  const deg = (c) => `${temp(c, units)}${units === "imperial" ? "F" : "C"}`;
  if (!days?.length) return [];
  const have = (re) => packing.some((p) => re.test(p.text || ""));
  const out = [];
  const rainy = days.filter((d) => (d.rain ?? 0) >= 50 || wet(d.code));
  if (rainy.length && !have(/umbrella|rain ?(jacket|coat|shell)|poncho/i)) out.push({ text: "Umbrella or rain jacket", group: "Clothes", why: `Rain likely on ${rainy.length} of ${days.length} day${days.length === 1 ? "" : "s"}` });
  const lo = Math.min(...days.map((d) => d.lo ?? Infinity));
  if (lo <= 8 && !have(/warm (layer|jacket)|fleece|sweater|jumper|coat|down jacket/i)) out.push({ text: "Warm layer", group: "Clothes", why: `Lows down to ${deg(lo)}` });
  if (days.some((d) => snowy(d.code)) && !have(/boots|snow/i)) out.push({ text: "Waterproof boots", group: "Clothes", why: "Snow in the forecast" });
  const hi = Math.max(...days.map((d) => d.hi ?? -Infinity));
  const uv = Math.max(...days.map((d) => d.uv ?? 0));
  if ((hi >= 27 || uv >= 6) && !have(/sun ?(screen|cream|block)|spf|sunscreen/i)) out.push({ text: "Sunscreen", group: "Toiletries", why: uv >= 6 ? `UV index up to ${Math.round(uv)}` : `Highs up to ${deg(hi)}` });
  if (hi >= 27 && !have(/sun ?hat|cap\b|hat\b/i)) out.push({ text: "Sun hat", group: "Clothes", why: `Highs up to ${deg(hi)}` });
  return out;
}

/** What to wear, as a suggestion for one day (no judgements, just the weather). */
export function outfitHint(d) {
  if (!d) return "";
  const feel = d.hi ?? d.lo;
  const base = feel == null ? "" : feel >= 27 ? "Light, breathable clothes" : feel >= 20 ? "Light layers" : feel >= 12 ? "A light jacket or sweater" : feel >= 4 ? "A warm jacket" : "A winter coat, hat and gloves";
  const extra = snowy(d.code) ? "waterproof boots" : (d.rain ?? 0) >= 50 || wet(d.code) ? "a rain jacket or umbrella" : (d.uv ?? 0) >= 6 ? "sunglasses and sunscreen" : "";
  return [base, extra].filter(Boolean).join(", with ");
}

/** A note for outdoor plans on one day: { tone: "good" | "watch" | "poor", text }. */
export function outdoorNote(d) {
  if (!d) return null;
  if ([95, 96, 99].includes(Number(d.code))) return { tone: "poor", text: "Thunderstorms: keep an indoor option" };
  if ((d.rain ?? 0) >= 70 || [65, 67, 82].includes(Number(d.code))) return { tone: "poor", text: `Rain likely (${d.rain ?? "high"}%): keep an indoor option` };
  if ((d.wind ?? 0) >= 50) return { tone: "watch", text: "Very windy" };
  if ((d.hi ?? 0) >= 33) return { tone: "watch", text: "Very hot: plan shade and breaks" };
  if ((d.rain ?? 0) >= 40) return { tone: "watch", text: `Some chance of rain (${d.rain}%)` };
  if ((d.hi ?? 99) <= 0) return { tone: "watch", text: "Below freezing" };
  return { tone: "good", text: "Good for outdoor plans" };
}

/** Check one forecast answer from the server: → { days, fetchedAt, source } or null (never half-trusted). */
export function cleanForecast(x) {
  if (!x || x.status !== "ok" || !Array.isArray(x.days)) return null;
  const n = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  const days = x.days.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d?.date || "")).map((d) => ({ date: d.date, code: n(d.code), hi: n(d.hi), lo: n(d.lo), rain: n(d.rain), precip: n(d.precip), wind: n(d.wind), uv: n(d.uv) }));
  return days.length ? { days, fetchedAt: x.fetchedAt || null, source: x.source || "Open-Meteo", stale: x.stale === true } : null;
}
