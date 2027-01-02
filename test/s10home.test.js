// Sprint 10 home and vehicles: rooms gather what's recorded (nothing entered twice); vehicles from logged readings,
// fill-ups and service; distance-based maintenance with an estimated date only when there's enough data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { roomsView, lastReading, distPerDay, vehicleDue, fuelStats } from "../js/hq/homeplus.js";
import { cleanRecord } from "../js/hq/records.js";

test("rooms gather things, due tasks, maintenance, supplies and warranties by area; unassigned go to Elsewhere", () => {
  const today = "2027-01-10";
  const rooms = roomsView(["Kitchen", "Garage"], {
    assets: [{ id: "a1", name: "Dishwasher", area: "Kitchen", warrantyUntil: "2027-02-01", tasks: [{ title: "Filter", everyDays: 30, last: "2026-12-01" }] }, { id: "a2", name: "Lamp" }, { id: "v", name: "Car", category: "vehicle", area: "Garage" }],
    chores: [{ id: "c1", title: "Wipe counters", area: "Kitchen", due: "2027-01-09" }],
    supplies: [{ id: "s1", name: "Dish soap", area: "Kitchen", status: "low" }, { id: "s2", name: "Bulbs", status: "out" }],
    today,
  });
  assert.deepEqual(rooms.map((r) => r.name), ["Kitchen", "Garage", "Elsewhere"]);
  const k = rooms[0];
  assert.deepEqual([k.assets.length, k.chores.length, k.maintenance.length, k.supplies.length, k.warranties.length], [1, 1, 1, 1, 1]);
  assert.equal(rooms[1].assets.length, 0, "vehicles have their own page");
  assert.deepEqual(rooms[2].assets.map((a) => a.id), ["a2"]);
  assert.deepEqual(rooms[2].supplies.map((b) => b.s.id), ["s2"]);
});

const car = { id: "v", name: "Car", category: "vehicle", distUnit: "mi", volUnit: "gal",
  odometer: [{ date: "2026-09-12", reading: 31200 }, { date: "2027-01-08", reading: 34650 }],
  fuel: [{ date: "2026-11-11", cost: 48.2, volume: 11.1, odometer: 32900 }, { date: "2026-12-10", cost: 46.9, volume: 10.8, odometer: 33760 }, { date: "2027-01-05", cost: 50.3, volume: 11.4, odometer: 34590 }],
  tasks: [{ title: "Oil change", everyDist: 5000, lastOdo: 30500 }, { title: "Rotation", everyDist: 7500, lastOdo: 28000 }, { title: "Wipers", everyDays: 365, last: "2026-03-01" }],
  regDue: "2027-02-27" };

test("readings, distance a day and fuel come only from what was logged", () => {
  assert.deepEqual(lastReading(car).latest, { date: "2027-01-08", reading: 34650 });
  assert.equal(Math.round(distPerDay(car) * 100) / 100, 29.24, "(34,650 − 31,200) / 118 days");
  assert.equal(distPerDay({ odometer: [{ date: "2027-01-01", reading: 1 }, { date: "2027-01-10", reading: 100 }] }), null, "under 30 days apart isn't enough");
  const f = fuelStats(car, "2027-01-01", "2027-01-31");
  assert.equal(f.fills, 1); assert.equal(f.spend, 50.3);
  assert.equal(f.economy, 76.1, "(34,590 − 32,900) / (10.8 + 11.4) = 76.13");
});

test("what's due: distance maintenance with an estimated date, reached items first, dates you entered", () => {
  const due = vehicleDue(car, "2027-01-10");
  const oil = due.find((x) => x.what === "Oil change"), rot = due.find((x) => x.what === "Rotation");
  assert.equal(oil.at, 35500); assert.equal(oil.left, 850); assert.equal(oil.estimate, true); assert.equal(oil.date, "2027-02-06");
  assert.equal(rot.left, 850); assert.equal(rot.late, false, "28,000 + 7,500 = 35,500 isn't reached at 34,650");
  const reached = vehicleDue({ ...car, tasks: [...car.tasks, { title: "Brake check", everyDist: 7500, lastOdo: 27000 }] }, "2027-01-10");
  assert.equal(reached[0].what, "Brake check", "anything reached comes first"); assert.equal(reached[0].late, true); assert.equal(reached[0].left, -150);
  assert.deepEqual(due.find((x) => x.what === "Registration"), { what: "Registration", date: "2027-02-27", basis: "date", late: false });
  assert.equal(vehicleDue({ tasks: [{ title: "Oil", everyDist: 5000, lastOdo: 100 }] }, "2027-01-10")[0].date, null, "no readings: no guessed date");
  const rec = cleanRecord("asset", { name: "Car", category: "vehicle", odometer: [{ date: "2027-01-01", reading: 10 }], fuel: [{ date: "2027-01-01", volume: 9.5 }], plate: "X" });
  assert.equal(rec.odometer[0].reading, 10); assert.equal(rec.plate, "X");
});
