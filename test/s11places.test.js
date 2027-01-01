// Sprint 11 §9, the places library (js/hq/places.js): one list from Travel's places and Food's restaurants without
// copying or merging records, filters, a tile-free plot of entered coordinates, straight-line distances, suggestions from
// your own records with reasons, a place's story, and logging a visit that Travel still reads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { allPlaces, visitsOf, filterPlaces, citiesOf, plotPlaces, distanceKm, mapsLink, recommendPlaces, placeStory, withVisit, PLACE_CATS } from "../js/hq/places.js";
import { cleanRecord } from "../js/hq/records.js";

const lib = {
  places: [
    { id: "p1", name: "Coffee & Co", category: "cafe", city: "Oakland", lat: 37.838, lng: -122.262, status: "visited", occasions: ["Work session"], visited: ["2027-01-02"], visits: [{ date: "2027-01-05", people: ["sam"] }] },
    { id: "p2", name: "Ridge Park", category: "park", city: "Oakland", lat: 37.8105, lng: -122.17, status: "favorite", rating: 5, occasions: ["Outdoors"] },
    { id: "p3", name: "Kyoto", category: "city", country: "Japan", status: "wishlist" },
    { id: "p4", name: "Old place", category: "sight", archived: true },
  ],
  restaurants: [
    { id: "r1", name: "coffee & co", city: "oakland", status: "been", dishes: ["Flat white"], visits: [{ date: "2027-01-08", people: ["priya"], cost: 6, currency: "USD" }] },
    { id: "r2", name: "Osteria", city: "Oakland", status: "been", favorite: true, rating: 5, price: 3, visits: [{ date: "2027-01-07", people: ["sam"] }] },
    { id: "r3", name: "Tavern", city: "Athens", status: "want", price: 2 },
  ],
  persons: [{ id: "sam", name: "Sam Rivera" }, { id: "priya", name: "Priya Shah" }],
  experiences: [{ id: "e1", title: "Morning run", place: "Ridge Park trail", date: "2026-12-01" }],
};

test("places: one list from both kinds; an exact twin shows once and neither record is changed", () => {
  const before = JSON.stringify(lib);
  const all = allPlaces(lib);
  assert.deepEqual(all.map((p) => `${p.k}:${p.id}`), ["place:p1", "place:p2", "place:p3", "restaurant:r2", "restaurant:r3"]);
  const coffee = all[0];
  assert.deepEqual(coffee.also, [{ k: "restaurant", id: "r1" }]);
  assert.deepEqual(coffee.visits.map((v) => v.date), ["2027-01-08", "2027-01-05", "2027-01-02"], "visits from both, the bare date included once");
  assert.deepEqual(coffee.favItems, ["Flat white"]);
  assert.equal(all[3].status, "favorite"); assert.equal(all[4].status, "wishlist");
  assert.equal(JSON.stringify(lib), before, "nothing is copied into or merged between records");
  assert.deepEqual(visitsOf({ visited: ["2026-05-01"], visits: [{ date: "2026-05-01", note: "x" }] }).length, 1);
});

test("places: filters, cities, a plot without tiles and straight-line distances", () => {
  const all = allPlaces(lib);
  assert.deepEqual(filterPlaces(all, { group: "eat" }).map((p) => p.id), ["p1", "r2", "r3"]);
  assert.deepEqual(filterPlaces(all, { q: "flat white" }).map((p) => p.id), ["p1"]);
  assert.deepEqual(filterPlaces(all, { city: "athens" }).map((p) => p.id), ["r3"]);
  assert.deepEqual(citiesOf(all)[0], { city: "Oakland", n: 3 });
  const m = plotPlaces(all, 600, 300, 20);
  assert.equal(m.pts.length, 2); assert.equal(m.missing, 3, "places without coordinates are counted, never guessed");
  for (const { x, y } of m.pts) { assert.ok(x >= 20 && x <= 580); assert.ok(y >= 20 && y <= 280); }
  assert.ok(m.pts.find((x) => x.p.id === "p1").x < m.pts.find((x) => x.p.id === "p2").x, "west is left");
  assert.equal(plotPlaces([all[0]]).pts.length, 1, "a single point still plots");
  const km = distanceKm(lib.places[0], lib.places[1]);
  assert.ok(km > 7.5 && km < 9, `about 8 km, got ${km}`);
  assert.equal(distanceKm(lib.places[0], lib.places[2]), null);
  assert.match(mapsLink(lib.places[0]), /^https:\/\/www\.openstreetmap\.org\/\?mlat=37\.838&mlon=-122\.262/);
  assert.match(mapsLink({ name: "Kyoto", country: "Japan" }), /search\?query=Kyoto%2C%20Japan$/);
});

test("places: suggestions use only your records, say why, respect budget, city and distance", () => {
  const all = allPlaces(lib), names = { sam: "Sam Rivera", priya: "Priya Shah" };
  const r = recommendPlaces(all, { group: "eat", city: "Oakland", people: ["sam"], today: "2027-01-30" }, { names });
  assert.equal(r[0].p.id, "r2");
  assert.ok(r[0].why.includes("A favourite") && r[0].why.some((w) => /Sam Rivera/.test(w)));
  assert.match(r[0].note, /Opening hours aren't recorded/);
  assert.ok(!recommendPlaces(all, { budget: 2, group: "eat" }).some((x) => x.p.id === "r2"), "over budget is left out");
  assert.ok(recommendPlaces(all, { budget: 2, group: "eat" }).find((x) => x.p.id === "p1").why.includes("Price not recorded"));
  assert.deepEqual(recommendPlaces(all, { fresh: true, group: "eat" })[0].p.id, "r3", "somewhere new favours the want-to-visit list");
  assert.ok(!recommendPlaces(all, {}).some((x) => x.p.id === "p3"), "cities and airports aren't suggested as somewhere to go tonight");
  const near = recommendPlaces(all, { near: { lat: 37.838, lng: -122.262 }, radiusKm: 2 });
  assert.deepEqual(near.map((x) => x.p.id), ["p1"]);
  assert.match(near[0].why.at(-1), /m in a straight line/);
  const recent = recommendPlaces(all, { group: "eat", today: "2027-01-09" }).find((x) => x.p.id === "r2");
  assert.ok(recent.why.includes("You were there 2 days ago"));
});

test("places: a place's story, logging a visit, and the schema keeps older categories", () => {
  const all = allPlaces(lib);
  const s = placeStory(all[0], lib);
  assert.deepEqual(s.company, [{ name: "Priya Shah", n: 1 }, { name: "Sam Rivera", n: 1 }].sort((a, b) => b.n - a.n || 0));
  assert.deepEqual(placeStory(all[1], lib).mentions.map((m) => [m.title, m.why]), [["Morning run", "mentions this place"]]);
  const v = withVisit(lib.places[2], { date: "2027-01-09", people: ["sam"], note: "Finally" });
  assert.equal(v.status, "visited", "a want-to-visit place becomes visited");
  assert.deepEqual(v.visited, ["2027-01-09"], "Travel's list of dates gets the visit too");
  assert.deepEqual(withVisit(lib.places[1], { date: "2027-01-09" }).status, "favorite", "a favourite stays a favourite");
  assert.equal(withVisit(v, { date: "2027-01-09", note: "again" }).visits.length, 1, "one visit per day");
  for (const cat of ["sight", "food", "stay", "airport", "station", "car", "activity", "shopping", "city", "country", "other", "cafe", "gym", "work"]) {
    assert.ok(PLACE_CATS[cat]); assert.equal(cleanRecord("place", { name: "X", category: cat }).category, cat);
  }
  const c = cleanRecord("place", { name: "X", price: 3, occasions: ["Solo"], visits: [{ date: "2027-01-01", people: ["sam"], rating: 4 }] });
  assert.equal(c.price, 3); assert.deepEqual(c.visits[0].people, ["sam"]);
});
