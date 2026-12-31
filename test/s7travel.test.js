// Sprint 07, Travel: time zones, multi-segment flights, overnight journeys, the itinerary built from linked records,
// conflicts, preparation that ticks itself only for a real record, packing progress, trip money and history.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "../js/hq/travel.js";

const today = "2027-04-01";
const trip = { id: "tr_1", name: "Lisbon & Porto", start: "2027-05-01", end: "2027-05-08", status: "booked", currency: "USD", budget: 6000, budgetPersonal: 3000, with: ["p_k"],
  destinations: [{ id: "d1", name: "Lisbon", city: "Lisbon", country: "Portugal" }, { id: "d2", name: "Porto", city: "Porto", country: "Portugal" }],
  itinerary: [
    { id: "a1", date: "2027-05-02", time: "10:00", end: "12:00", title: "Tram 28", kind: "activity" },
    { id: "a2", date: "2027-05-02", time: "11:30", end: "13:00", title: "Pastéis tasting", kind: "meal" },
    { id: "a3", date: "2027-05-02", time: "11:00", end: "12:30", title: "Backup: museum", kind: "activity", alt: true },
    { id: "a4", title: "Sintra day trip", kind: "idea" },
  ],
  packing: [{ id: "k1", text: "Passport", group: "Essential documents", done: true, who: "me" }, { id: "k2", text: "Charger", group: "Electronics" }, { id: "k3", text: "Passport", group: "Essential documents", who: "p_k", done: true }],
  prep: [{ id: "q1", title: "Book flights", auto: "book:flight" }, { id: "q2", title: "Book stays", auto: "book:lodging" }, { id: "q3", title: "Check passport", auto: "passport" }, { id: "q4", title: "Work coverage", due: "2027-03-20" }],
};
const flight = { id: "re_f", tripId: "tr_1", type: "flight", name: "SFO ⇄ LIS", status: "confirmed", payment: "paid", estimate: 2400, actual: 2310, currency: "USD", paidBy: "me", split: { mode: "equal", among: ["me", "p_k"] }, travelers: ["me", "p_k"],
  segments: [
    { id: "s1", carrier: "UA", number: "1", from: "SFO", to: "EWR", dep: "2027-04-30T22:00", depTz: "America/Los_Angeles", arr: "2027-05-01T06:30", arrTz: "America/New_York", dir: "out" },
    { id: "s2", carrier: "TP", number: "202", from: "EWR", to: "LIS", dep: "2027-05-01T07:05", depTz: "America/New_York", arr: "2027-05-01T19:00", arrTz: "Europe/Lisbon", dir: "out" },
    { id: "s3", carrier: "TP", number: "235", from: "LIS", to: "SFO", dep: "2027-05-08T12:00", depTz: "Europe/Lisbon", arr: "2027-05-08T15:30", arrTz: "America/Los_Angeles", dir: "return" },
  ] };
const stay1 = { id: "re_h1", tripId: "tr_1", type: "lodging", name: "Casa Azul", status: "confirmed", start: "2027-05-01T15:00", end: "2027-05-05T11:00", estimate: 900, currency: "EUR" };
const stay2 = { id: "re_h2", tripId: "tr_1", type: "lodging", name: "Porto loft", status: "tentative", start: "2027-05-06T15:00", end: "2027-05-08T11:00", estimate: 400, currency: "EUR" };
const car = { id: "re_c", tripId: "tr_1", type: "car", name: "Compact car", status: "confirmed", start: "2027-05-05T10:00", end: "2027-05-07T10:00" };

test("time zones: local times stay local; durations need both zones; daylight saving is handled", () => {
  assert.equal(new Date(T.zonedToUtc("2027-05-01T19:00", "Europe/Lisbon")).toISOString(), "2027-05-01T18:00:00.000Z"); // summer time
  assert.equal(new Date(T.zonedToUtc("2027-01-15T19:00", "Europe/Lisbon")).toISOString(), "2027-01-15T19:00:00.000Z");
  assert.equal(T.zonedToUtc("2027-05-01T19:00", "Not/AZone"), null);
  assert.equal(T.zonedToUtc("2027-05-01T19:00", ""), null);
  assert.equal(T.utcToZoned(Date.UTC(2027, 4, 1, 18), "Europe/Lisbon"), "2027-05-01T19:00");
  assert.equal(T.zoneGap("America/Los_Angeles", "Europe/Lisbon", Date.UTC(2027, 4, 1)), 8 * 60);
  const red = T.legTimes(flight.segments[0]);
  assert.equal(red.minutes, 330); // 22:00 PT → 06:30 ET
  assert.equal(red.overnight, true); assert.equal(red.dayShift, 1);
  assert.equal(T.legTimes({ dep: "2027-05-01T10:00", arr: "2027-05-01T12:00" }).minutes, null, "no zones, no duration");
  assert.equal(T.legTimes({ dep: "2027-05-01T10:00", depTz: "Europe/Lisbon", arr: "2027-05-01T09:00", arrTz: "Europe/Lisbon" }).bad, true);
});

test("multi-segment bookings: window from the segments, a short connection is flagged, the return isn't a connection", () => {
  const w = T.resWindow(flight);
  assert.equal(w.start, "2027-04-30T22:00"); assert.equal(w.end, "2027-05-08T15:30");
  const c = T.connections(flight);
  assert.equal(c.length, 1);
  assert.equal(c[0].minutes, 35); assert.equal(c[0].short, true); assert.equal(c[0].at, "EWR");
  assert.equal(T.connections(flight, { minMinutes: 30 })[0].short, false);
});

test("the itinerary places reservations and plans on their local days; stays run across nights; ideas wait", () => {
  const it = T.itinerary(trip, [flight, stay1, stay2, car]);
  assert.equal(it.days.length, 8); assert.equal(it.nights, 7);
  const d1 = it.days[0].items.map((x) => x.title);
  assert.ok(d1.includes("TP 202 EWR → LIS")); assert.ok(d1.includes("UA 1 EWR") === false);
  assert.ok(d1.some((t) => t.startsWith("Check in · Casa Azul")));
  assert.ok(it.outside.some((x) => x.title.startsWith("UA 1 SFO → EWR")), "the red-eye leaves the day before the trip starts");
  assert.ok(it.days[2].items.some((x) => x.kind === "stay" && x.res.id === "re_h1"));
  assert.equal(it.ideas.length, 1);
  const d2 = it.days[1].items.filter((x) => x.kind === "plan").map((x) => x.time);
  assert.deepEqual(d2, ["10:00", "11:00", "11:30"]);
  assert.ok(it.days[4].items.some((x) => x.sub === "pickup"));
});

test("conflicts: overlapping plans and short connections are flagged; alternatives aren't; uncovered nights are counted", () => {
  const c = T.conflicts(trip, [flight, stay1, stay2, car]);
  const kinds = c.map((x) => x.kind);
  assert.ok(kinds.includes("overlap"));
  assert.ok(!c.some((x) => x.text.includes("Backup")), "an alternative never conflicts");
  assert.ok(kinds.includes("connection"));
  const nights = c.find((x) => x.kind === "nights");
  assert.deepEqual(nights.dates, ["2027-05-05"]); // 5th → 6th has no stay
  const noStays = T.conflicts(trip, [flight]);
  assert.ok(!noStays.some((x) => x.kind === "nights"), "a trip with no stays booked isn't nagged about nights");
});

test("old trips move into reservation records with stable ids", () => {
  const old = { id: "tr_old", name: "Old", reservations: [{ id: "i_1", kind: "lodging", title: "Inn", when: "Jun 3", ref: "X1" }, { id: "i_2", kind: "dining", title: "Dinner" }] };
  const a = T.migrateTrip(old), b = T.migrateTrip(old);
  assert.deepEqual(a.reservations.map((r) => r.id), b.reservations.map((r) => r.id));
  assert.equal(a.reservations[0].id, "mig_tr_old_i_1");
  assert.equal(a.reservations[0].confirmation, "X1"); assert.match(a.reservations[0].notes, /Jun 3/);
  assert.equal(a.needed, true);
  assert.equal(T.migrateTrip({ ...old, migratedAt: "2027-01-01T00:00:00Z" }).needed, false);
});

test("trip state, length and countdown", () => {
  assert.deepEqual(T.tripLength(trip), { days: 8, nights: 7 });
  assert.equal(T.countdown(trip, today), 30);
  assert.equal(T.tripState(trip, today), "booked");
  assert.equal(T.tripState(trip, "2027-05-03"), "active");
  assert.equal(T.tripState(trip, "2027-05-20"), "ended", "over but not marked complete: you decide");
  assert.equal(T.tripState({ ...trip, status: "done" }, "2027-05-20"), "done");
  const g = T.tripGroups([trip, { id: "i", name: "Idea", status: "idea" }, { id: "p", name: "Past", start: "2026-01-01", end: "2026-01-03", status: "done" }], today);
  assert.equal(g.upcoming.length, 1); assert.equal(g.ideas.length, 1); assert.equal(g.past.length, 1);
});

test("preparation ticks itself only for a real record, and says which", () => {
  const docs = [{ id: "dp", title: "Passport", identity: true, expires: "2027-09-01" }];
  const st = T.prepState(trip, { reservations: [flight, stay2], docs, today });
  const by = Object.fromEntries(st.items.map((x) => [x.id, x]));
  assert.equal(by.q1.met, true); assert.equal(by.q1.auto.by, "reservation:re_f");
  assert.equal(by.q2.met, false, "a tentative stay isn't booked");
  assert.equal(by.q3.met, false); assert.match(by.q3.auto.why, /six months/);
  assert.equal(by.q4.overdue, true);
  const ok = T.autoCheck("passport", { trip, docs: [{ id: "dp", title: "Passport", identity: true, expires: "2030-01-01" }], today });
  assert.equal(ok.met, true);
  assert.equal(T.autoCheck("passport", { trip, docs: [], today }).met, false);
  const p = T.packProgress(trip);
  assert.equal(p.done, 2); assert.equal(p.total, 3);
  assert.deepEqual(p.byWho.me, { done: 1, total: 1, frac: 1 });
  assert.equal(p.byGroup.Electronics.frac, 0);
});

test("trip money: estimates replaced by actuals, settlements don't change cost, missing rates reported", () => {
  const rates = { EUR: { rate: 1.1, asOf: "2027-03-01" } };
  const expenses = [{ id: "ex_d", tripId: "tr_1", title: "Dinner", actual: 120, currency: "EUR", paidBy: "p_k", split: { mode: "equal", among: ["me", "p_k"] } }];
  const peers = [{ id: "pe", tripId: "tr_1", person: "p_k", dir: "received", amount: 500, purpose: "reimbursement" }];
  const m = T.tripCosts(trip, { reservations: [flight, stay1, stay2, car], expenses, peers, rates });
  // 2310 + 990 + 440 + 132 = 3872 (car has no cost yet)
  assert.equal(m.total, 3872);
  assert.equal(m.hasEstimates, true);
  // the flight split: k owes 1155; dinner: I owe 66 → 1089 − 500 settled = 589
  assert.deepEqual(m.owedToMe, { p_k: 589 });
  assert.equal(m.perDay, 484);
  const noRate = T.tripCosts(trip, { reservations: [stay1], rates: {} });
  assert.deepEqual(noRate.missingRate, ["res:re_h1"]); assert.equal(noRate.total, 0);
});

test("templates fill due dates back from departure and skip what's there; suggestions explain themselves", () => {
  const kit = T.DEFAULT_KITS.find((k) => k.id === "kit_intl");
  const add = T.fromKit(kit, trip);
  assert.ok(!add.prep.some((p) => p.title === "Book flights") || !trip.prep.some((p) => p.title === "Book flights"));
  const pass = add.prep.find((p) => p.auto === "passport");
  assert.equal(pass.due, "2027-01-31");
  const pk = T.fromKit(T.DEFAULT_KITS.find((k) => k.id === "kit_pack"), trip);
  assert.ok(!pk.packing.some((p) => p.text === "Passport or ID" && trip.packing.some((q) => q.text === "Passport or ID")));
  assert.equal(pk.packing.find((p) => p.text === "Socks").qty, 8);
  const s = T.packSuggestions(trip, { reservations: [flight, car], home: "United States" });
  assert.ok(s.some((x) => x.text === "Plug adapter"));
  assert.ok(s.some((x) => x.text === "Driving licence" && /rental car/.test(x.why)));
  assert.ok(!s.some((x) => x.text === "Passport"), "already packed");
});

test("history: recorded visits from completed trips; self-reported places are kept apart", () => {
  const done = { ...trip, status: "done" };
  const s = T.travelStats([done, { id: "x", name: "Idea", status: "idea" }], { reservations: [flight], places: [{ id: "pl", name: "Japan", category: "country", status: "visited" }, { id: "pl2", name: "Portugal", category: "country", status: "visited" }], people: [{ id: "p_k", name: "Kim" }], today: "2027-06-01" });
  assert.equal(s.trips, 1); assert.equal(s.days, 8);
  assert.deepEqual(s.countries, ["Portugal"]); assert.deepEqual(s.selfCountries, ["Japan"]);
  assert.deepEqual(s.cities, ["Lisbon", "Porto"]);
  assert.equal(s.byYear["2027"], 2310);
  assert.equal(s.companions[0].name, "Kim");
});
