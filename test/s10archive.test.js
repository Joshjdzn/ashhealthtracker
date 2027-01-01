// Sprint 10 life archive: one timeline from existing records, revisited by year, person, place or theme; highlights only
// the ones you flagged; journals, private moments and future plans never appear (js/hq/lifearchive.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { archiveEntries, filterArchive, archiveYears, yearHighlights, peopleIn, bucketList } from "../js/hq/lifearchive.js";

const data = {
  experiences: [
    { id: "e1", title: "Cooking class", kind: "memory", status: "done", date: "2026-11-20", category: "friendship", people: ["sam"], place: "Little Kitchen", favorite: true, highlight: true },
    { id: "e2", title: "Half marathon", kind: "activity", status: "done", date: "2025-06-01", category: "achievement", place: "Riverside" },
    { id: "e3", title: "Sunrise hike", kind: "activity", status: "planned", date: "2027-01-06" },
    { id: "e4", title: "Northern lights", kind: "bucket", status: "someday" },
  ],
  trips: [{ id: "t1", name: "Colorado ski week", start: "2026-11-01", end: "2026-11-07", status: "done", destination: "Colorado", with: ["me", "priya"], wouldReturn: "yes" }, { id: "t2", name: "Future trip", start: "2027-03-01", end: "2027-03-05", status: "booked" }, { id: "t3", name: "Cancelled", start: "2026-05-01", status: "cancelled" }],
  interactions: [{ id: "i1", date: "2026-10-10", title: "Bouldering", people: ["sam", "priya"], highlight: true }, { id: "i2", date: "2026-10-12", title: "Private chat", people: ["sam"], highlight: true, private: true }, { id: "i3", date: "2026-10-13", title: "Coffee", people: ["sam"] }],
  goals: [{ id: "g1", title: "Save for a bike", status: "completed", completedOn: "2026-08-15" }, { id: "g2", title: "Learn Spanish", status: "active" }],
  journals: [{ id: "j1", date: "2026-11-01", body: "never in the archive" }],
};

test("the archive is built from what's recorded; future, cancelled, private and non-highlight moments stay out", () => {
  const all = archiveEntries(data, "2027-01-01");
  assert.deepEqual(all.map((e) => e.id), ["e1", "t1", "i1", "g1", "e2"]);
  assert.ok(!JSON.stringify(all).includes("never in the archive"), "journals are never part of it");
  assert.deepEqual(all.find((e) => e.id === "t1").people, ["priya"], "'me' isn't listed as a person");
  assert.equal(all.find((e) => e.id === "g1").title, "Reached: Save for a bike");
});

test("revisit by year, person, place or theme; highlights are only the ones you flagged", () => {
  const all = archiveEntries(data, "2027-01-01");
  assert.deepEqual(filterArchive(all, { year: "2026" }).map((e) => e.id), ["e1", "t1", "i1", "g1"]);
  assert.deepEqual(filterArchive(all, { person: "sam" }).map((e) => e.id), ["e1", "i1"]);
  assert.deepEqual(filterArchive(all, { place: "river" }).map((e) => e.id), ["e2"]);
  assert.deepEqual(filterArchive(all, { theme: "travel" }).map((e) => e.id), ["t1"]);
  assert.deepEqual(archiveYears(all).map((y) => [y.year, y.n]), [["2026", 4], ["2025", 1]]);
  assert.deepEqual(yearHighlights(all, "2025"), [], "nothing flagged: nothing picked for you");
  assert.deepEqual(peopleIn(all), [{ id: "sam", n: 2 }, { id: "priya", n: 2 }]);
  assert.deepEqual(bucketList(data.experiences).map((e) => e.id), ["e3", "e4"], "planned first, then someday");
});
