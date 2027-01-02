// Sprint 10 goals: a hierarchy that survives loops and missing parents, commitments as a sum (never a ranking),
// and lessons kept from finished, paused and abandoned goals (js/hq/goals2.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { goalTree, flatTree, commitments, goalLessons } from "../js/hq/goals2.js";
import { cleanRecord, cleanHQ } from "../js/hq/records.js";

test("the hierarchy: vision at the top, subgoals under their parent, loops and missing parents don't lose anything", () => {
  const goals = [
    { id: "life", title: "A creative life", horizon: "lifetime", status: "active" },
    { id: "studio", title: "Studio runs without me on Fridays", horizon: "5-year", parent: "life", status: "active" },
    { id: "ops", title: "Hire an ops lead", horizon: "year", parent: "studio", status: "active" },
    { id: "a", title: "Loop A", horizon: "year", parent: "b", status: "active" }, { id: "b", title: "Loop B", horizon: "year", parent: "a", status: "active" },
    { id: "orphan", title: "Orphan", horizon: "month", parent: "gone", status: "active" },
    { id: "old", title: "Archived", status: "archived" },
  ];
  const flat = flatTree(goalTree(goals));
  assert.deepEqual(flat.map((x) => [x.goal.id, x.depth]), [["life", 0], ["studio", 1], ["ops", 2], ["a", 0], ["b", 0], ["orphan", 0]]);
  assert.equal(flat.length, 6, "nothing dropped except the archived goal");
});

test("commitments add up hours and budgets; over capacity is a number, not a judgement", () => {
  const goals = [{ id: "1", title: "Spanish", status: "active", hoursPerWeek: 3 }, { id: "2", title: "Marathon", status: "active", hoursPerWeek: 6, budget: 300 }, { id: "3", title: "Someday", status: "paused", hoursPerWeek: 10 }, { id: "4", title: "No hours", status: "active" }];
  const c = commitments(goals, 8, "USD");
  assert.equal(c.hours, 9); assert.equal(c.over, 1); assert.equal(c.unset, 1);
  assert.deepEqual(c.budgets, { USD: 300 });
  assert.equal(commitments(goals, null).over, 0, "without capacity nothing is 'over'");
  assert.equal(cleanHQ({ time: { goalHours: 8 } }).time.goalHours, 8);
});

test("lessons come from finished, paused and stopped goals; a stopped goal keeps its lessons and status", () => {
  const goals = [{ id: "a", title: "Sell prints", status: "abandoned", lessons: "The margins weren't there." }, { id: "b", title: "Run 10k", status: "completed", reflection: "Consistency beat intensity.", completedOn: "2026-05-01" }, { id: "c", title: "Active", status: "active", lessons: "not yet" }];
  assert.deepEqual(goalLessons(goals).map((x) => [x.goal.id, x.status]), [["b", "completed"], ["a", "abandoned"]]);
  const g = cleanRecord("goal", { title: "x", horizon: "vision", status: "abandoned", hoursPerWeek: 2.5, lessons: "y" });
  assert.equal(g.horizon, "vision"); assert.equal(g.status, "abandoned"); assert.equal(g.hoursPerWeek, 2.5);
  assert.equal(cleanRecord("goal", { title: "x", horizon: "quarter" }).horizon, "quarter", "existing horizons still valid");
});
