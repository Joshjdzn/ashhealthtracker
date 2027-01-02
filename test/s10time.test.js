// Sprint 10 time: 168 hours with every minute counted once, "not recorded" never called free, planned vs recorded,
// a heatmap, context switches and fuller days (js/hq/time2.js). Times are local, like the rest of the calendar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { week168, plannedVsRecorded, weekHeatmap, contextSwitches, fullerDays } from "../js/hq/time2.js";

const ws = "2027-01-04"; // a Monday
const iso = (k, hm) => new Date(`${k}T${hm}:00`).toISOString();
const events = [
  { id: "e1", start: "2027-01-04", startTime: "09:00", endTime: "12:00", category: "Work" },
  { id: "e2", start: "2027-01-04", startTime: "11:00", endTime: "13:00", category: "Work" }, // overlaps e1: counted once
  { id: "e3", start: "2027-01-05", startTime: "18:00", endTime: "19:00", category: "Fitness" },
  { id: "e4", start: "2027-01-06", allDay: true, category: "Travel" }, // all-day: not hours
  { id: "e5", start: "2027-01-07", startTime: "08:00", endTime: "20:00", category: "Work" },
];
const entries = [{ id: "t1", start: iso("2027-01-04", "10:00"), end: iso("2027-01-04", "11:30"), category: "Deep work" }, { id: "t2", start: iso("2027-01-04", "13:00"), end: iso("2027-01-04", "13:30"), category: "Admin" }];
const bridged = [{ id: "b1", app: "specular-hq", type: "meeting", payload: { start: iso("2027-01-05", "15:00"), end: iso("2027-01-05", "15:45") } }, { id: "b2", app: "entertainment-os", type: "enttime", payload: { date: "2027-01-06", minutes: 95 } }];

test("every minute is counted once; what's left is 'not recorded', and sleep is only what you logged", () => {
  const w = week168({ events, entries, bridged, sleepByDay: { "2027-01-04": 450, "2027-01-05": 420 }, weekStart: ws });
  assert.equal(w.layers.recorded, 120, "90 + 30 minutes of time log");
  assert.equal(w.layers.scheduled, 240 - 90 + 60 + 720, "Mon 9–13 minus the 90 recorded inside it, Tue 60, Thu 12 h; all-day isn't hours");
  assert.equal(w.layers.business, 45);
  assert.equal(w.layers.sleep, 870);
  assert.equal(w.layers.entertainment, 95, "reported by Entertainment OS, kept apart");
  const sum = w.layers.recorded + w.layers.scheduled + w.layers.business + w.layers.sleep + w.layers.unrecorded;
  assert.equal(sum, 10080, "168 hours, no more, no less");
  assert.ok(!("free" in w.layers), "there's no 'free' layer");
  assert.equal(w.sleepDays, 2);
});

test("planned vs recorded by category, context switches, fuller days and the heatmap", () => {
  const w = week168({ events, entries, bridged, weekStart: ws });
  const pvr = plannedVsRecorded(w);
  assert.deepEqual(pvr.find((x) => x.cat === "Work"), { cat: "Work", planned: 870, recorded: 0 });
  assert.equal(pvr.find((x) => x.cat === "Deep work").recorded, 90);
  const cs = contextSwitches({ events, entries, weekStart: ws });
  assert.equal(cs[0].switches, 3, "Mon: Work → Deep work → Work → Admin (back to back)");
  assert.equal(cs[2].blocks, 0, "an all-day event has no timed blocks");
  assert.deepEqual(fullerDays(w, "09:00", "17:30").map((d) => [d.date, d.over]), [["2027-01-07", 210]]);
  const heat = weekHeatmap({ events, entries, weekStart: ws, weeks: 1 });
  assert.equal(heat[0][9], 60); assert.equal(heat[0][14], 0); assert.equal(heat[3][19], 60);
});
