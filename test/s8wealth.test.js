// Sprint 08 Wealth: milestones you can see on a savings goal, and the pace behind "reaching it around".
// Calculated from stored contributions; nothing here guesses a balance or a rate.
import { test } from "node:test";
import assert from "node:assert/strict";
import { milestoneTrack } from "../js/hq/wealth2.js";
import { goalEta } from "../js/hq/money.js";

const today = "2027-01-01";

test("no target, no track", () => {
  assert.deepEqual(milestoneTrack({ target: 0 }, 10, today), { marks: [], next: null, pace: null, eta: null });
  assert.deepEqual(milestoneTrack(null, 10, today).marks, []);
});

test("without your own milestones the track marks a quarter, a half, three quarters and the target", () => {
  const t = milestoneTrack({ target: 1000 }, 600, today);
  assert.deepEqual(t.marks.map((m) => m.at), [250, 500, 750, 1000]);
  assert.deepEqual(t.marks.map((m) => m.reached), [true, true, false, false]);
  assert.equal(t.marks.at(-1).title, "Target");
  assert.equal(t.next.at, 750);
  assert.equal(t.next.left, 150);
});

test("your own milestones replace the defaults, sorted, and ones above the target are left out", () => {
  const t = milestoneTrack({ target: 5000, milestones: [{ title: "Half", amount: 2500 }, { title: "First grand", amount: 1000 }, { title: "Too far", amount: 9000 }] }, 1200, today);
  assert.deepEqual(t.marks.map((m) => m.title), ["First grand", "Half", "Target"]);
  assert.equal(t.marks[0].own, true);
  assert.equal(t.next.title, "Half");
  assert.equal(t.next.left, 1300);
});

test("a milestone you ticked counts as reached even before the balance gets there", () => {
  const t = milestoneTrack({ target: 1000, milestones: [{ title: "Deposit paid", amount: 400, done: true }] }, 100, today);
  assert.equal(t.marks[0].reached, true);
  assert.equal(t.next.title, "Target");
});

test("an unknown balance is not zero: nothing is reached and nothing says how much is left", () => {
  const t = milestoneTrack({ target: 1000 }, null, today);
  assert.ok(t.marks.every((m) => !m.reached));
  assert.equal(t.next.left, null);
  assert.equal(t.eta, null);
});

test("pace is the last 90 days of contributions, a month's worth; future and older ones don't count", () => {
  const g = { target: 3000, contributions: [
    { date: "2026-12-15", amount: 300 }, { date: "2026-11-15", amount: 300 }, { date: "2026-10-15", amount: 300 },
    { date: "2026-06-01", amount: 5000 }, // older than 90 days
    { date: "2027-02-01", amount: 900 }, // not yet happened
  ] };
  const t = milestoneTrack(g, 1200, today);
  assert.equal(t.pace, 300);
  assert.ok(t.eta > today, "the date is in the future");
});

test("no recent contributions means no pace and no date, never a made-up one", () => {
  const t = milestoneTrack({ target: 3000, contributions: [{ date: "2025-01-01", amount: 100 }] }, 200, today);
  assert.equal(t.pace, null);
  assert.equal(t.eta, null);
});

test("a reached goal has no next mark and no date to reach it", () => {
  const t = milestoneTrack({ target: 1000, contributions: [{ date: "2026-12-01", amount: 100 }] }, 1000, today);
  assert.equal(t.next, null);
  assert.equal(t.eta, null);
});

test("the what-if arithmetic: more a month is never later, and with no amount there's no date", () => {
  const base = goalEta(24100, 30000, 1000, today), more = goalEta(24100, 30000, 1250, today);
  assert.equal(base.months, 6);
  assert.equal(more.months, 5);
  assert.ok(more.date <= base.date);
  assert.equal(goalEta(100, 1000, 0, today).date, null);
  assert.equal(goalEta(1000, 1000, 0, today).done, true);
});
