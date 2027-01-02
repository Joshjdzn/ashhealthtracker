// Sprint 12: weather. The pure rules (words for codes, units, freshness, what a forecast can cover, packing and
// outdoor suggestions) and the server: off until switched on, coordinates rounded, fixed hosts only, cached, and an
// honest "unavailable" (or the last forecast, marked stale) when the service doesn't answer. Nothing is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { codeText, unitsFor, temp, freshness, coverage, daysIn, tripSpot, packingHints, outfitHint, outdoorNote, cleanForecast } from "../js/hq/weather.js";
import { createWeather } from "../server/weather.mjs";
import { cleanHQ } from "../js/hq/records.js";

test("codes, units and freshness", () => {
  assert.equal(codeText(0).text, "Clear"); assert.equal(codeText(63).text, "Rain"); assert.equal(codeText(95).ico, "bolt"); assert.equal(codeText(12345).text, "Unknown");
  assert.equal(unitsFor({ wealth: { currency: "USD" }, weather: { units: "auto" } }), "imperial");
  assert.equal(unitsFor({ wealth: { currency: "EUR" }, weather: { units: "auto" } }), "metric");
  assert.equal(unitsFor({ wealth: { currency: "USD" }, weather: { units: "metric" } }), "metric");
  assert.equal(temp(20, "imperial"), "68°"); assert.equal(temp(20.4, "metric"), "20°"); assert.equal(temp(null, "metric"), "–", "missing is shown as missing, never 0");
  const now = Date.parse("2027-01-02T12:00:00Z");
  assert.deepEqual(freshness("2027-01-02T11:40:00Z", now), { text: "Updated 20 min ago", stale: false });
  assert.equal(freshness("2027-01-02T04:00:00Z", now).stale, true);
  assert.equal(freshness(null, now).stale, true);
});

test("a forecast covers 16 days; further ahead it says when it will appear", () => {
  assert.deepEqual(coverage("2027-01-05", "2027-01-09", "2027-01-02"), { status: "ok", from: "2027-01-05", to: "2027-01-09" });
  assert.deepEqual(coverage("2027-01-10", "2027-01-25", "2027-01-02"), { status: "partial", from: "2027-01-10", to: "2027-01-17" });
  assert.deepEqual(coverage("2027-03-01", "2027-03-05", "2027-01-02"), { status: "later", opensOn: "2027-02-14" });
  assert.deepEqual(coverage("2026-12-20", "2026-12-24", "2027-01-02"), { status: "past" });
  assert.deepEqual(coverage("2026-12-30", "2027-01-04", "2027-01-02"), { status: "ok", from: "2027-01-02", to: "2027-01-04" }, "a trip under way starts today");
  assert.deepEqual(coverage(null, null, "2027-01-02"), { status: "nodates" });
});

test("a trip's place comes from a destination's saved place with coordinates, nothing guessed", () => {
  const places = [{ id: "p1", name: "Lisbon", lat: 38.72, lng: -9.14 }, { id: "p2", name: "Nowhere" }];
  assert.deepEqual(tripSpot({ destinations: [{ name: "Sintra", placeId: "p2" }, { name: "Lisbon", placeId: "p1" }] }, places), { name: "Lisbon", lat: 38.72, lng: -9.14, placeId: "p1" });
  assert.equal(tripSpot({ destinations: [{ name: "Lisbon" }] }, places), null);
  assert.equal(tripSpot({}, places), null);
});

test("packing and outdoor suggestions say why, and skip what's already packed", () => {
  const days = [{ date: "2027-01-05", code: 61, hi: 14, lo: 6, rain: 80, uv: 2 }, { date: "2027-01-06", code: 1, hi: 15, lo: 7, rain: 10, uv: 3 }];
  const h = packingHints(days, []);
  assert.deepEqual(h.map((x) => x.text), ["Umbrella or rain jacket", "Warm layer"]);
  assert.match(h[0].why, /1 of 2 days/);
  assert.deepEqual(packingHints(days, [{ text: "Rain jacket" }, { text: "Fleece" }]), []);
  const hot = packingHints([{ date: "2027-07-01", code: 0, hi: 31, lo: 22, rain: 0, uv: 8 }], []).map((x) => x.text);
  assert.deepEqual(hot, ["Sunscreen", "Sun hat"]);
  assert.deepEqual(packingHints([], []), []);
  assert.equal(outdoorNote({ code: 95 }).tone, "poor");
  assert.equal(outdoorNote({ code: 61, rain: 80 }).tone, "poor");
  assert.equal(outdoorNote({ code: 1, rain: 10, hi: 22 }).tone, "good");
  assert.equal(outdoorNote({ code: 0, rain: 0, hi: 35 }).text, "Very hot: plan shade and breaks");
  assert.equal(outfitHint({ hi: 8, code: 61, rain: 90 }), "A warm jacket, with a rain jacket or umbrella");
  assert.equal(outfitHint(null), "");
});

test("a forecast answer is checked before it's shown; daysIn picks the range", () => {
  assert.equal(cleanForecast({ status: "unavailable", reason: "x" }), null);
  assert.equal(cleanForecast({ status: "ok", days: [{ date: "bad" }] }), null);
  const fc = cleanForecast({ status: "ok", fetchedAt: "2027-01-02T10:00:00Z", days: [{ date: "2027-01-02", code: 1, hi: "12", lo: null }, { date: "2027-01-03", code: 2, hi: 13, lo: 5 }] });
  assert.equal(fc.days[0].hi, 12); assert.equal(fc.days[0].lo, null, "missing stays missing");
  assert.deepEqual(daysIn(fc, "2027-01-03", "2027-01-09").map((d) => d.date), ["2027-01-03"]);
});

test("weather settings: off by default, home rounded to about a kilometre", () => {
  assert.deepEqual(cleanHQ({}).weather, { on: false, units: "auto", home: null });
  assert.deepEqual(cleanHQ({ weather: { on: true, units: "imperial", home: { name: "Austin", lat: 30.26715, lng: -97.74306 } } }).weather, { on: true, units: "imperial", home: { name: "Austin", lat: 30.27, lng: -97.74 } });
  assert.equal(cleanHQ({ weather: { home: { lat: 200, lng: 0 } } }).weather.home, null);
});

const answer = (days = 3) => ({ timezone: "Europe/Lisbon", daily: { time: Array.from({ length: days }, (_, i) => `2027-01-0${i + 2}`), weather_code: [61, 1, 3].slice(0, days), temperature_2m_max: [14, 15, 16].slice(0, days), temperature_2m_min: [7, 8, 9].slice(0, days), precipitation_probability_max: [80, 10, null].slice(0, days), precipitation_sum: [5, 0, 0].slice(0, days), wind_speed_10m_max: [20, 10, 12].slice(0, days), uv_index_max: [2, 3, 3].slice(0, days) } });
const okRes = (j) => ({ ok: true, status: 200, json: async () => j });

test("the server asks only Open-Meteo, with rounded coordinates, and caches for an hour", async () => {
  const seen = []; let t = Date.parse("2027-01-02T10:00:00Z");
  const wx = createWeather({ fetchImpl: async (u) => { seen.push(u); return okRes(answer()); }, now: () => t });
  const a = await wx.forecast(38.722345, -9.139337);
  assert.equal(a.status, "ok"); assert.equal(a.days.length, 3); assert.equal(a.days[2].rain, null, "a missing value stays missing");
  assert.equal(a.fetchedAt, "2027-01-02T10:00:00.000Z");
  const u = new URL(seen[0]);
  assert.equal(u.origin, "https://api.open-meteo.com");
  assert.equal(u.searchParams.get("latitude"), "38.72"); assert.equal(u.searchParams.get("longitude"), "-9.14");
  await wx.forecast(38.7249, -9.1401); // same rounded spot
  assert.equal(seen.length, 1, "cached");
  t += 61 * 60_000; await wx.forecast(38.72, -9.14);
  assert.equal(seen.length, 2, "fetched again after an hour");
  assert.equal((await wx.forecast(999, 0)).status, "unavailable");
});

test("when the service fails: the last forecast, marked stale, or an honest unavailable", async () => {
  let t = Date.parse("2027-01-02T10:00:00Z"), fail = false;
  const wx = createWeather({ fetchImpl: async () => (fail ? { ok: false, status: 503, json: async () => ({}) } : okRes(answer())), now: () => t });
  await wx.forecast(1, 2);
  fail = true; t += 2 * 60 * 60_000;
  const s = await wx.forecast(1, 2);
  assert.equal(s.status, "ok"); assert.equal(s.stale, true); assert.equal(s.fetchedAt, "2027-01-02T10:00:00.000Z", "keeps the time it was really fetched");
  const none = await wx.forecast(5, 5);
  assert.deepEqual(Object.keys(none).sort(), ["reason", "status"]); assert.equal(none.status, "unavailable");
  const empty = createWeather({ fetchImpl: async () => okRes({ daily: { time: [] } }) });
  assert.equal((await empty.forecast(1, 1)).status, "unavailable", "an empty answer isn't a forecast");
});

test("place search sends only the words typed, to the geocoding host", async () => {
  const seen = [];
  const wx = createWeather({ fetchImpl: async (u) => { seen.push(u); return okRes({ results: [{ name: "Lisbon", admin1: "Lisbon", country: "Portugal", country_code: "PT", latitude: 38.71667, longitude: -9.13333, timezone: "Europe/Lisbon" }, { name: "No coords" }] }); } });
  const r = await wx.search("Lisbon & more");
  assert.equal(new URL(seen[0]).origin, "https://geocoding-api.open-meteo.com");
  assert.equal(new URL(seen[0]).searchParams.get("name"), "Lisbon & more");
  assert.deepEqual(r, [{ name: "Lisbon", region: "Lisbon", country: "Portugal", code: "PT", lat: 38.72, lng: -9.13, tz: "Europe/Lisbon" }]);
  assert.deepEqual(await wx.search("x"), []);
});

test("the weather routes answer 409 until weather is on, then forecast through the outside fetch only", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises"); const { tmpdir } = await import("node:os"); const { join, dirname } = await import("node:path"); const { fileURLToPath } = await import("node:url");
  const { openStore } = await import("../server/db.mjs"); const { createApp } = await import("../server/app.mjs");
  const dir = await mkdtemp(join(tmpdir(), "ash-s12wx-"));
  const store = await openStore({ file: join(dir, "data.json") });
  const calls = [];
  const server = await createApp({ store, root: join(dirname(fileURLToPath(import.meta.url)), ".."), password: "", secret: "w".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false,
    outsideFetch: async (u) => { calls.push(u); return new URL(u).hostname.startsWith("geocoding") ? okRes({ results: [{ name: "Austin", country: "United States", latitude: 30.267, longitude: -97.743 }] }) : okRes(answer()); } });
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  try {
    const off = await fetch(`${base}/api/weather?lat=30.27&lng=-97.74`);
    assert.equal(off.status, 409); assert.equal((await off.json()).off, true);
    assert.equal((await fetch(`${base}/api/weather/search?q=Austin`)).status, 409);
    assert.equal(calls.length, 0, "nothing reaches the outside while weather is off");
    const hq = cleanHQ({}); hq.weather.on = true;
    assert.equal((await fetch(`${base}/api/hq`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(hq) })).status, 200);
    const fc = await (await fetch(`${base}/api/weather?lat=30.2671&lng=-97.7431`)).json();
    assert.equal(fc.status, "ok"); assert.equal(fc.days.length, 3);
    assert.equal(new URL(calls[0]).searchParams.get("latitude"), "30.27");
    const sr = await (await fetch(`${base}/api/weather/search?q=Austin`)).json();
    assert.equal(sr.results[0].name, "Austin");
    assert.ok(calls.every((u) => /^https:\/\/(api|geocoding-api)\.open-meteo\.com\//.test(u)), "only Open-Meteo's two hosts");
  } finally { await server.shutdown(); await rm(dir, { recursive: true, force: true }); }
});

test("every widget the Overview tray offers can be kept in a saved layout (regression: later widgets were dropped)", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { CC_WIDGETS } = await import("../js/hq/records.js");
  const dir = new URL("../js/hq/", import.meta.url);
  const ids = new Set();
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    const src = readFileSync(new URL(f, dir), "utf8");
    for (const m of src.matchAll(/R\.widgets\.([a-z]+) = \{([^\n]*)/g)) if (!/dashOnly: true/.test(m[2])) ids.add(m[1]);
  }
  assert.ok(ids.has("weather") && ids.has("timeline"));
  const missing = [...ids].filter((id) => !CC_WIDGETS.includes(id));
  assert.deepEqual(missing, [], `widgets a layout would drop: ${missing.join(", ")}`);
  const l = cleanHQ({ overview: { layouts: { desktop: [{ id: "weather", w: 2 }, { id: "timeline", w: 2 }, { id: "bogus", w: 2 }] } } }).overview.layouts.desktop;
  assert.deepEqual(l.map((x) => x.id), ["weather", "timeline"]);
});

test("suggestions speak in your units", () => {
  const d = [{ date: "2027-01-05", code: 1, hi: 10, lo: 2, rain: 0 }];
  assert.equal(packingHints(d, [], "imperial")[0].why, "Lows down to 36°F");
  assert.equal(packingHints(d, [], "metric")[0].why, "Lows down to 2°C");
});
