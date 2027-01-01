// Sprint 10 Travel: reference facts, trip suggestions (proposals only), business during a trip, options compared,
// weather never guessed, and readiness additions (js/hq/travel3.js, js/hq/readiness.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { countriesOf, tripSuggestions, businessDuring, compareOptions, weatherStatus, COUNTRY } from "../js/hq/travel3.js";
import { readiness } from "../js/hq/readiness.js";
import { cleanRecord } from "../js/hq/records.js";

// a January trip to Greece, as the owner might have it: dates and a destination, no bookings invented
const greece = Object.freeze({ id: "tg", name: "Greece", destination: "Athens, Greece", start: "2027-01-12", end: "2027-01-17", status: "planned", currency: "USD", prep: [], packing: [] });
const bridged = [
  { id: "b1", app: "specular-hq", type: "meeting", payload: { title: "Production sync", start: "2027-01-13T15:00" } },
  { id: "b2", app: "specular-hq", type: "deadline", payload: { title: "Final cut due", due: "2027-01-20" } },
  { id: "b3", app: "entertainment-os", type: "release", payload: { title: "A show", date: "2027-01-14" } },
];

test("countries come from the trip's own words; unknown places give nothing (no guessing)", () => {
  assert.deepEqual(countriesOf(greece).map((c) => c.code), ["GR"]);
  assert.deepEqual(countriesOf({ destinations: [{ name: "Naxos" }] }).map((c) => c.code), ["GR"]);
  assert.deepEqual(countriesOf({ destinations: [{ name: "Lisbon", country: "Portugal" }, { name: "Madrid", country: "Spain" }] }).map((c) => c.code), ["PT", "ES"]);
  assert.deepEqual(countriesOf({ destination: "Somewhere new" }), []);
  assert.deepEqual(countriesOf({ destination: "Perugia" }), [], "a word containing 'us' isn't the United States");
  for (const c of Object.values(COUNTRY)) { assert.match(c.currency, /^[A-Z]{3}$/); assert.ok(c.tz.includes("/")); assert.ok(c.emergency); }
});

test("the Greece trip gets useful, honest suggestions, and none of them changes the trip", () => {
  const before = JSON.stringify(greece);
  const s = tripSuggestions(greece, { today: "2027-01-01", homeCurrency: "USD", rates: {}, docs: [], reservations: [], bridged });
  const ids = s.map((x) => x.id);
  assert.deepEqual(ids, ["entry", "passport", "fx-EUR", "plug-GR", "insurance", "emergency", "biz", "offline"]);
  assert.match(s.find((x) => x.id === "passport").text, /2027-04-17/, "three months after the day you leave");
  assert.equal(s.find((x) => x.id === "entry").add.item.due, "2027-01-05", "a week before");
  assert.equal(s.find((x) => x.id === "plug-GR").add.to, "packing");
  assert.match(s.find((x) => x.id === "biz").why, /2027-01-13: Production sync/);
  assert.ok(!s.find((x) => x.id === "biz").why.includes("Final cut"), "a deadline after the trip isn't during it");
  assert.ok(s.every((x) => !/reservation|booked|confirmation/i.test(x.text)), "no bookings are invented");
  assert.equal(JSON.stringify(greece), before, "suggestions are proposals only");
  // each disappears once something like it is on the lists
  const prepped = { ...greece, prep: [{ title: "Check entry requirements" }, { title: "Passport valid?" }, { title: "Add a EUR exchange rate" }], packing: [{ text: "Plug adapter" }], emergency: [{ name: "Mom" }] };
  assert.deepEqual(tripSuggestions(prepped, { today: "2027-01-01", homeCurrency: "USD", rates: {}, docs: [{ title: "Travel insurance policy" }], bridged: [], offlineSaved: true }).map((x) => x.id), []);
  // a rate already entered, a finished, cancelled or past trip: nothing to suggest
  assert.ok(!tripSuggestions(greece, { today: "2027-01-01", rates: { EUR: { rate: 1.08 } } }).some((x) => x.id === "fx-EUR"));
  for (const t of [{ ...greece, status: "done" }, { ...greece, status: "cancelled" }]) assert.deepEqual(tripSuggestions(t, { today: "2027-01-01" }), []);
  assert.deepEqual(tripSuggestions(greece, { today: "2027-02-01" }), []);
});

test("business during a trip comes from Specular HQ only, inside the dates", () => {
  assert.deepEqual(businessDuring(greece, bridged).map((b) => [b.id, b.day, b.time]), [["b1", "2027-01-13", "15:00"]]);
  assert.deepEqual(businessDuring({ start: null }, bridged), []);
});

test("options compare in the trip's currency; a missing rate is said, never guessed; one pick per kind is the editor's job", () => {
  const trip = { currency: "USD", options: [
    { id: "o1", kind: "stay", name: "Plaka flat", price: 600, currency: "EUR", nights: 5 },
    { id: "o2", kind: "stay", name: "Hotel", price: 700, currency: "USD", nights: 5, picked: true },
    { id: "o3", kind: "stay", name: "Villa", price: 400, currency: "EUR", nights: 5 },
    { id: "o4", kind: "flight", name: "Direct", price: 900, currency: "USD" },
  ] };
  const none = compareOptions(trip, {}, "USD");
  const stays = none.find((g) => g.kind === "stay");
  assert.equal(stays.picked.id, "o2");
  assert.deepEqual(stays.items.map((x) => [x.id, x.missingRate]), [["o2", false], ["o1", true], ["o3", true]]);
  const withRate = compareOptions(trip, { EUR: { rate: 1.1 } }, "USD").find((g) => g.kind === "stay");
  assert.deepEqual(withRate.items.map((x) => [x.id, x.inTrip, x.cheapest]), [["o2", 700, false], ["o3", 440, true], ["o1", 660, false]]);
  assert.equal(withRate.items.find((x) => x.id === "o3").perNight, 88);
  assert.equal(compareOptions(trip, {}, "USD").find((g) => g.kind === "flight").items[0].cheapest, false, "one priced option isn't 'lowest'");
  const rec = cleanRecord("trip", { name: "x", options: [{ kind: "stay", name: "A", price: 10, picked: true }], emergency: [{ name: "Mom", phone: "+1 555" }] });
  assert.equal(rec.options[0].picked, true); assert.equal(rec.emergency[0].phone, "+1 555");
});

test("readiness: emergency contacts, business while away, and weather that is never guessed", () => {
  const r = readiness(greece, { today: "2027-01-01", bridged, reservations: [], docs: [] });
  const by = Object.fromEntries(r.checks.map((c) => [c.id, c]));
  assert.equal(by.emergency.state, "unknown");
  assert.equal(by.business.state, "warn");
  assert.equal(by.weather.state, "info"); assert.match(by.weather.detail, /No verified forecast source/);
  assert.equal(weatherStatus().status, "unavailable");
  const r2 = readiness({ ...greece, emergency: [{ name: "Mom" }] }, { today: "2026-12-01", bridged: [] });
  const by2 = Object.fromEntries(r2.checks.map((c) => [c.id, c]));
  assert.equal(by2.emergency.state, "ready");
  assert.equal(by2.business, undefined); assert.equal(by2.weather, undefined, "weather only mentioned close to the trip");
});
