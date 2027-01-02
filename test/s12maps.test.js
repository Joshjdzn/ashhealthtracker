// Sprint 12: the map. Projection and framing, country names matched to the outline, visited countries only from the
// owner's own records (with where each came from), pins only for places with coordinates, and the outline file
// served after sign-in, with no personal data in it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { project, WORLD, fit, countryPath, touches, countryName, visitedCountries, pinsFor } from "../js/hq/mapgeo.js";

const world = JSON.parse(readFileSync(new URL("../vendor/map/world-110m.json", import.meta.url), "utf8"));
const names = world.countries.map((c) => c.n);

test("the outline file: public-domain countries, no Antarctica, nothing personal", () => {
  assert.equal(world.v, 1); assert.match(world.source, /Natural Earth/);
  assert.ok(world.countries.length > 170);
  assert.ok(!names.includes("Antarctica"));
  assert.deepEqual(Object.keys(world.countries[0]).sort(), ["id", "n", "r"]);
  assert.ok(world.countries.every((c) => c.r.every((r) => r.length % 2 === 0 && r.every(Number.isInteger))));
});

test("projection: west is left, north is up, and the world frame holds every country", () => {
  const [lx, ly] = project(-9.14, 38.72), [tx, ty] = project(139.7, 35.7), [sx, sy] = project(151.2, -33.9);
  assert.ok(lx < tx && ly < sy && ty < sy);
  for (const c of world.countries) for (const r of c.r) for (let i = 0; i < r.length; i += 2) {
    const [x, y] = project(r[i] / 10, r[i + 1] / 10);
    assert.ok(x >= WORLD.x - 1e-9 && x <= WORLD.x + WORLD.w + 1e-9 && y >= WORLD.y - 0.01 && y <= WORLD.y + WORLD.h + 0.01, `${c.n} stays inside`);
  }
});

test("fit: no pins shows the world; one pin shows its region; far pins widen; the shape is kept", () => {
  assert.deepEqual(fit([]), WORLD);
  const one = fit([{ lat: 38.72, lng: -9.14 }]), [x, y] = project(-9.14, 38.72);
  assert.ok(one.w < 0.3 && x > one.x && x < one.x + one.w && y > one.y && y < one.y + one.h);
  const two = fit([{ lat: 38.72, lng: -9.14 }, { lat: 35.7, lng: 139.7 }]);
  assert.ok(two.w > 2);
  assert.ok(Math.abs(two.w / two.h - WORLD.w / WORLD.h) < 1e-9);
});

test("country paths and the zoomed-out skip", () => {
  const pt = world.countries.find((c) => c.n === "Portugal");
  assert.match(countryPath(pt.r), /^M-0\.1\d+ -0\.7\d+L/);
  assert.equal(touches(pt.r, fit([{ lat: 38.72, lng: -9.14 }])), true);
  assert.equal(touches(pt.r, fit([{ lat: 35.7, lng: 139.7 }])), false);
});

test("country names as people and the place search write them", () => {
  assert.equal(countryName("USA", names), "United States of America");
  assert.equal(countryName("United States", names), "United States of America");
  assert.equal(countryName("Scotland", names), "United Kingdom");
  assert.equal(countryName("portugal", names), "Portugal");
  assert.equal(countryName("Côte d'Ivoire", names), "Côte d'Ivoire");
  assert.equal(countryName("Türkiye", names), "Turkey");
  assert.equal(countryName("singapore", names), "Singapore", "not drawn at this scale, still named");
  assert.equal(countryName("", names), "");
  for (const v of ["United States of America", "United Kingdom", "Czechia", "Bosnia and Herz.", "Dem. Rep. Congo", "eSwatini", "S. Sudan", "Macedonia"]) assert.ok(names.includes(v), v);
});

test("visited countries come only from your records, each once, with where it came from", () => {
  const places = [
    { id: "p1", name: "A café", country: "Portugal", status: "visited" },
    { id: "p2", name: "Wish", country: "Japan", status: "wishlist" },
    { id: "p3", name: "Went", country: "USA", status: "saved", visits: [{ date: "2026-05-01" }] },
    { id: "p4", name: "Hawker", country: "Singapore", status: "favorite" },
  ];
  const trips = [
    { id: "t1", status: "done", destinations: [{ name: "Lisbon", country: "Portugal" }, { name: "Seville", country: "Spain" }] },
    { id: "t2", status: "planned", start: "2027-03-01", destinations: [{ name: "Kyoto", country: "Japan" }] },
    { id: "t3", status: "booked", start: "2026-12-30", end: "2027-01-04", destinations: [{ name: "Paris", country: "France" }] },
    { id: "t4", status: "cancelled", start: "2026-12-30", end: "2027-01-04", destinations: [{ name: "Rome", country: "Italy" }] },
  ];
  const v = visitedCountries({ places, trips, today: "2027-01-02" }, names);
  assert.deepEqual(v.map((x) => x.name), ["France", "Portugal", "Singapore", "Spain", "United States of America"]);
  assert.deepEqual(v.find((x) => x.name === "Portugal").from.sort(), ["place:p1", "trip:t1"]);
  assert.equal(v.find((x) => x.name === "Singapore").drawn, false);
  assert.equal(v.find((x) => x.name === "France").drawn, true, "a trip under way counts");
  assert.ok(!v.some((x) => x.name === "Japan" || x.name === "Italy"), "a wish or a planned or cancelled trip isn't a visit");
});

test("pins only for places with coordinates, filtered by what they are", () => {
  const places = [
    { id: "a", name: "Café", category: "cafe", status: "favorite", lat: 38.7, lng: -9.1 },
    { id: "b", name: "Museum", category: "museum", status: "wishlist", lat: 48.86, lng: 2.34 },
    { id: "c", name: "No position", category: "restaurant", status: "visited" },
    { id: "d", name: "Hotel", category: "stay", status: "visited", lat: 41.4, lng: 2.17 },
    { id: "e", name: "Old", category: "bar", lat: 1, lng: 1, archived: true },
  ];
  assert.deepEqual(pinsFor(places).map((p) => p.id), ["a", "b", "d"]);
  assert.deepEqual(pinsFor(places, "food").map((p) => p.id), ["a"]);
  assert.deepEqual(pinsFor(places, "do").map((p) => p.id), ["b"]);
  assert.deepEqual(pinsFor(places, "wishlist").map((p) => p.id), ["b"]);
  assert.deepEqual(pinsFor(places, "visited").map((p) => p.id), ["a", "d"]);
  assert.equal(pinsFor(places)[0].kind, "favorite");
});

test("the outline is served after sign-in only, cached, and nothing else in vendor/map is", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises"); const { tmpdir } = await import("node:os"); const { join, dirname } = await import("node:path"); const { fileURLToPath } = await import("node:url");
  const { openStore } = await import("../server/db.mjs"); const { createApp } = await import("../server/app.mjs");
  const dir = await mkdtemp(join(tmpdir(), "ash-s12map-"));
  const store = await openStore({ file: join(dir, "data.json") });
  const server = await createApp({ store, root: join(dirname(fileURLToPath(import.meta.url)), ".."), password: "a-password-for-tests", secret: "m".repeat(32), requireAuth: true, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false });
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  try {
    const anon = await fetch(`${base}/vendor/map/world-110m.json`, { redirect: "manual" });
    assert.notEqual(anon.status, 200, "not served without a session");
    const login = await fetch(`${base}/login`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: base }, body: "password=a-password-for-tests", redirect: "manual" });
    const cookie = (login.headers.getSetCookie?.() || [login.headers.get("set-cookie")]).filter(Boolean).map((c) => c.split(";")[0]).join("; ");
    assert.ok(cookie, "signed in");
    const r = await fetch(`${base}/vendor/map/world-110m.json`, { headers: { cookie } });
    assert.equal(r.status, 200); assert.match(r.headers.get("cache-control"), /max-age=604800/);
    assert.equal((await r.json()).countries.length, world.countries.length);
    assert.equal((await fetch(`${base}/vendor/map/README.md`, { headers: { cookie } })).status, 404);
    assert.equal((await fetch(`${base}/vendor/map/LICENSE-world-atlas.txt`, { headers: { cookie } })).status, 404);
  } finally { await server.shutdown(); await rm(dir, { recursive: true, force: true }); }
});

test("rings cut at the 180° meridian don't draw a line across the map", () => {
  const fiji = world.countries.find((c) => c.n === "Fiji"), d = countryPath(fiji.r);
  const segs = d.split(/(?=[ML])/).map((s) => ({ op: s[0], x: Number(s.slice(1).split(" ")[0]) }));
  for (let i = 1; i < segs.length; i++) if (segs[i].op === "L") assert.ok(Math.abs(segs[i].x - segs[i - 1].x) < 1, "no segment spans the map");
});
