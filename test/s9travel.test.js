// Sprint 09: trip readiness (every check from records, no score, missing isn't failure) and the offline itinerary
// (only non-sensitive fields, removed when it should go).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readiness, offlineItinerary, offlineExpired } from "../js/hq/readiness.js";
import { readFile } from "node:fs/promises";

const today = "2027-03-01";
const trip = { id: "tr1", name: "Lisbon", start: "2027-03-10", end: "2027-03-14", status: "booked", currency: "USD", homeTz: "America/New_York", destTz: "Europe/Lisbon", destinations: [{ name: "Lisbon", country: "Portugal" }],
  prep: [{ title: "Book airport ride", due: "2027-02-27" }, { title: "Pack", auto: "pack" }], packing: [{ text: "Adapter", done: true }, { text: "Jacket" }] };
const out = { id: "r1", tripId: "tr1", type: "flight", name: "TP 204 out", status: "confirmed", confirmation: "ZX9Q7P", estimate: 600, currency: "USD", checkinOpens: "2027-03-09T08:00",
  segments: [{ carrier: "TAP", number: "204", from: "JFK", fromName: "New York JFK", to: "LIS", toName: "Lisbon", dep: "2027-03-10T18:00", depTz: "America/New_York", arr: "2027-03-11T06:30", arrTz: "Europe/Lisbon", depTerm: "1", seat: "14A" }] };
const hotel = { id: "r2", tripId: "tr1", type: "lodging", name: "Casa Azul", status: "tentative", start: "2027-03-11T15:00", end: "2027-03-13T11:00", location: "Rua Azul 12, Lisboa", phone: "+351 21 000 0000", actual: 420, currency: "EUR", confirmation: "HOTEL-778" };
const ctx = { reservations: [out, hotel], docs: [], tasks: [{ id: "t1", title: "Quarterly report", status: "open", due: "2027-03-12" }], events: [], bills: [{ id: "b1", name: "Rent", due: "2027-03-12", status: "active" }], rates: {}, cur: "USD", today };

test("readiness: each check is worked out from records, with its reason", () => {
  const r = readiness(trip, ctx);
  const by = Object.fromEntries(r.checks.map((c) => [c.id, c]));
  assert.equal(by.transport.state, "ready");
  assert.equal(by.stays.state, "warn");
  assert.equal(by.stays.detail, "1 night without a stay: 2027-03-13", "the night of the 10th is on the overnight flight");
  assert.equal(by.confirmed.state, "todo"); assert.match(by.confirmed.detail, /1 of 2 confirmed/);
  assert.equal(by.checkin.state, "todo"); assert.match(by.checkin.detail, /Check-in opens 2027-03-09/);
  assert.equal(by.passport.state, "unknown", "no passport recorded is 'not recorded', not a failure");
  assert.equal(by.prep.state, "warn"); assert.match(by.prep.detail, /overdue: Book airport ride/);
  assert.equal(by.packing.state, "todo"); assert.match(by.packing.detail, /1 of 2 packed/);
  assert.equal(by.away.state, "warn"); assert.match(by.away.detail, /Quarterly report/); assert.match(by.away.detail, /Rent due/);
  assert.equal(by.money.state, "warn", "the hotel is in euros with no rate entered");
  assert.match(by.money.detail, /no exchange rate/);
  assert.equal(by.tz.state, "info"); assert.match(by.tz.detail, /5 hours ahead of home/);
  assert.equal(r.applicable, r.checks.filter((c) => c.state !== "info").length);
  assert.equal(r.counts.ready + r.counts.warn + r.counts.todo + r.counts.unknown, r.applicable, "a count of checks, no score");
});

test("readiness: rates, passports and a complete trip", () => {
  const rates = { EUR: { rate: 1.1 } };
  const passport = { id: "d1", title: "Passport", identity: true, expires: "2030-01-01" };
  const license = { id: "d2", title: "Driving licence", identity: true, expires: "2027-03-12" };
  const full = { ...trip, prep: [{ title: "Book airport ride", done: true }], packing: [{ text: "Adapter", done: true }] };
  const h2 = { ...hotel, status: "confirmed", start: "2027-03-10T15:00", end: "2027-03-14T11:00" };
  const r = readiness(full, { ...ctx, reservations: [{ ...out, docIds: ["bp"] }, h2], docs: [passport, license, { id: "bp", category: "ticket", title: "Boarding pass" }], rates, tasks: [], bills: [] });
  const by = Object.fromEntries(r.checks.map((c) => [c.id, c]));
  assert.equal(by.passport.state, "ready"); assert.match(by.passport.detail, /six months/);
  assert.equal(by.idexpiry.state, "warn"); assert.match(by.idexpiry.detail, /Driving licence expires 2027-03-12/);
  assert.deepEqual([by.stays.state, by.confirmed.state, by.checkin.state], ["ready", "ready", "ready"], JSON.stringify(r.checks));
  assert.equal(by.money.state, "todo", "converted with the rate you entered; the flight isn't paid yet");
  assert.match(by.money.detail, /still to pay/);
  assert.match(by.money.detail, /estimated/, "the flight's estimate is labelled as estimated");
  assert.equal(by.away.state, "ready");
});

test("readiness: an empty trip isn't nagged or failed", () => {
  const r = readiness({ id: "tr2", name: "Somewhere", start: "2027-04-01", end: "2027-04-03" }, { today });
  const by = Object.fromEntries(r.checks.map((c) => [c.id, c]));
  assert.equal(by.transport.state, "unknown"); assert.match(by.transport.detail, /driving/);
  assert.equal(by.stays.state, "unknown"); assert.match(by.stays.detail, /friends or family/);
  assert.equal(by.money.state, "unknown");
  assert.ok(!by.passport && !by.checkin && !by.confirmed, "checks that don't apply aren't shown");
  assert.equal(r.counts.warn, 0);
});

test("offline itinerary keeps only what helps on the day", () => {
  const c = offlineItinerary(trip, [out, hotel], { detail: "basic", savedAt: "2027-03-01T10:00:00Z" });
  const s = JSON.stringify(c);
  for (const secret of ["ZX9Q7P", "HOTEL-778", "600", "420", "14A", "Rua Azul", "+351"]) assert.ok(!s.includes(secret), `left out: ${secret}`);
  assert.ok(s.includes("TAP 204") && s.includes("New York JFK → Lisbon") && s.includes("Terminal 1"));
  assert.equal(c.keepUntil, "2027-03-16", "removed two days after the trip");
  const leg = c.days.find((d) => d.date === "2027-03-10").items.find((x) => /TAP 204/.test(x.title));
  assert.deepEqual([leg.time, leg.end, leg.endDay], ["18:00", "06:30", "2027-03-11"], "an overnight leg says which day it lands");
  const full = JSON.stringify(offlineItinerary(trip, [out, hotel], { detail: "addresses" }));
  assert.ok(full.includes("Rua Azul 12") && full.includes("+351 21 000 0000"), "addresses and phones only when chosen");
  assert.ok(!full.includes("ZX9Q7P") && !full.includes("HOTEL-778") && !full.includes("420"), "never confirmation codes or costs");
  assert.ok(!offlineItinerary(trip, [{ ...hotel, tripId: "other" }]).days.some((d) => d.items.length), "another trip's bookings aren't included");
});

test("offline copy goes when it should", () => {
  const c = offlineItinerary(trip, [out]);
  assert.equal(offlineExpired(c, trip, "2027-03-16"), false);
  assert.equal(offlineExpired(c, trip, "2027-03-17"), true, "two days after the trip");
  assert.equal(offlineExpired(c, null, today), true, "trip deleted");
  assert.equal(offlineExpired(c, { ...trip, private: true }, today), true, "made private");
  assert.equal(offlineExpired(c, { ...trip, status: "cancelled" }, today), true, "cancelled");
});

test("the service worker caches no data and only falls back to the offline page when the network fails", async () => {
  const sw = await readFile(new URL("../sw.js", import.meta.url), "utf8");
  const files = sw.match(/SHELL_FILES = \[([^\]]*)\]/)[1];
  assert.equal(files.trim(), '"/js/offline.js"', "only the offline page's script is kept");
  assert.ok(!/cache\.put|caches\.open\([^)]*\)\.then\(\(c\) => c\.put/.test(sw), "nothing is put in a cache at runtime");
  assert.match(sw, /req\.mode === "navigate"\) \{ e\.respondWith\(fetch\(req\)\.catch\(offlinePage\)\)/, "pages always come from the network first");
  assert.ok(!/\/api\//.test(sw.replace(/\/\*[\s\S]*?\*\//g, "")), "API requests are never handled");
  assert.match(sw, /script-src 'self'/, "the offline page has its own content policy");
  const off = await readFile(new URL("../js/offline.js", import.meta.url), "utf8");
  assert.ok(!/fetch\(|XMLHttpRequest/.test(off), "the offline page makes no requests");
  assert.match(off, /keepUntil/, "it drops an expired copy itself");
});
