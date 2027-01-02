/* Sprint 12: weather from Open-Meteo (https://open-meteo.com), free and without an account or key.

   - Off until the owner switches it on (hq.weather.on); the routes answer 409 { off: true } until then.
   - Only coordinates the owner chose (a home place, a trip's destination), rounded to 2 decimals (about a kilometre).
     No live location: the site's Permissions-Policy keeps geolocation off altogether.
   - Requests go through netguard (https on 443, public addresses, no redirects, time and size limits). The hosts are
     fixed here; nothing the owner types becomes part of an address except a search word, which is URL-encoded.
   - Answers are cached in memory for an hour per place, and the last good answer is kept for up to a day: when the
     service is down, the last forecast is returned marked stale, with the time it was fetched. With nothing cached,
     the answer is { status: "unavailable" } with a reason. Nothing is ever made up.
   - Forecasts cover 16 days; further ahead there's simply no forecast yet (the page says when it will appear). */
import { guardedFetch } from "./netguard.mjs";

const FORECAST = "https://api.open-meteo.com/v1/forecast";
const GEOCODE = "https://geocoding-api.open-meteo.com/v1/search";
const TTL = 60 * 60 * 1000, KEEP = 24 * 60 * 60 * 1000;
const round = (v) => Math.round(Number(v) * 100) / 100;

export function createWeather({ fetchImpl = guardedFetch({ timeoutMs: 10_000, maxBytes: 400_000 }), now = () => Date.now(), maxEntries = 64 } = {}) {
  const cache = new Map(); // "lat,lng" → { at, data }
  const inflight = new Map();

  async function fetchForecast(lat, lng) {
    const q = new URLSearchParams({ latitude: String(lat), longitude: String(lng), daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,uv_index_max", timezone: "auto", forecast_days: "16" });
    const r = await fetchImpl(`${FORECAST}?${q}`, { headers: { accept: "application/json" } });
    if (!r.ok) throw Object.assign(new Error(r.status === 429 ? "The weather service is busy. Try again later." : `The weather service answered ${r.status}.`), { status: r.status });
    const j = await r.json();
    const d = j?.daily;
    if (!d || !Array.isArray(d.time) || !d.time.length) throw new Error("The weather service's answer had no forecast in it.");
    const at = (k, i) => (Array.isArray(d[k]) && Number.isFinite(d[k][i]) ? d[k][i] : null);
    const days = d.time.slice(0, 16).map((date, i) => ({ date: String(date).slice(0, 10), code: at("weather_code", i), hi: at("temperature_2m_max", i), lo: at("temperature_2m_min", i), rain: at("precipitation_probability_max", i), precip: at("precipitation_sum", i), wind: at("wind_speed_10m_max", i), uv: at("uv_index_max", i) }))
      .filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.date) && (x.hi != null || x.lo != null || x.code != null)); // a day with nothing forecast yet is left out, not shown as zeros
    return { status: "ok", source: "Open-Meteo", tz: typeof j.timezone === "string" ? j.timezone.slice(0, 60) : null, fetchedAt: new Date(now()).toISOString(), days };
  }

  /** The forecast for a place (rounded). → { status: "ok", days, fetchedAt, stale? } | { status: "unavailable", reason } */
  async function forecast(lat, lng) {
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng)) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return { status: "unavailable", reason: "That place has no usable coordinates." };
    const la = round(lat), lo = round(lng), key = `${la},${lo}`;
    const hit = cache.get(key);
    if (hit && now() - hit.at < TTL) return hit.data;
    if (inflight.has(key)) return inflight.get(key);
    const p = fetchForecast(la, lo).then((data) => {
      cache.delete(key); cache.set(key, { at: now(), data });
      while (cache.size > maxEntries) cache.delete(cache.keys().next().value);
      return data;
    }).catch((e) => {
      if (hit && now() - hit.at < KEEP) return { ...hit.data, stale: true, reason: e.message };
      return { status: "unavailable", reason: e.message || "The weather service couldn't be reached." };
    }).finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  }

  /** Find a place by name (for choosing a home place or a trip's destination). → [{ name, region, country, lat, lng, tz }] */
  async function search(q) {
    const name = String(q || "").trim().slice(0, 80);
    if (name.length < 2) return [];
    const r = await fetchImpl(`${GEOCODE}?${new URLSearchParams({ name, count: "6", language: "en", format: "json" })}`, { headers: { accept: "application/json" } });
    if (!r.ok) throw Object.assign(new Error(`The place search answered ${r.status}.`), { status: 502 });
    const j = await r.json();
    return (Array.isArray(j?.results) ? j.results : []).slice(0, 6).filter((x) => Number.isFinite(x?.latitude) && Number.isFinite(x?.longitude))
      .map((x) => ({ name: String(x.name || "").slice(0, 120), region: String(x.admin1 || "").slice(0, 120), country: String(x.country || "").slice(0, 80), code: String(x.country_code || "").slice(0, 4), lat: round(x.latitude), lng: round(x.longitude), tz: String(x.timezone || "").slice(0, 60) }));
  }

  return { forecast, search, _cache: cache };
}
