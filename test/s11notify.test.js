// Sprint 11 §17, notification classes (js/hq/notifyclass.js): seven classes from priority, category and type; the source
// in words; grouping that folds repeats of one type on one day. Delivery rules are unchanged.
import { test } from "node:test";
import assert from "node:assert/strict";
import { classOf, sourceOf, groupByClass, NOTIFY_CLASSES } from "../js/hq/notifyclass.js";

test("notifications: classes, sources and grouping", () => {
  assert.equal(Object.keys(NOTIFY_CLASSES).length, 7);
  const cases = [
    [{ priority: "critical", category: "system", type: "security.login" }, "immediate"],
    [{ priority: "important", category: "money", type: "money.bill.due" }, "deadline"],
    [{ priority: "important", category: "travel", type: "travel.checkin" }, "prep"],
    [{ priority: "reminder", category: "hq", type: "hq.habit" }, "routine"],
    [{ priority: "info", category: "automation", type: "autopilot.proposals" }, "action"],
    [{ priority: "info", category: "insights", type: "insight.pattern" }, "optional"],
    [{ priority: "info", category: "achievements", type: "achievement" }, "info"],
  ];
  for (const [n, c] of cases) assert.equal(classOf(n), c, JSON.stringify(n));
  assert.equal(sourceOf({ category: "travel", type: "travel.checkin" }), "Travel");
  assert.equal(sourceOf({ category: "hq", type: "briefing.morning" }), "Ash HQ · briefing");
  const g = groupByClass([
    { id: "1", priority: "reminder", type: "hq.habit", createdAt: "2027-01-10T08:00:00Z" },
    { id: "2", priority: "reminder", type: "hq.habit", createdAt: "2027-01-10T18:00:00Z" },
    { id: "3", priority: "critical", type: "security.login", createdAt: "2027-01-10T09:00:00Z" },
    { id: "4", priority: "reminder", type: "hq.habit", createdAt: "2027-01-09T08:00:00Z" },
  ]);
  assert.deepEqual(g.map((x) => [x.cls, x.items.map((i) => [i.id, i.more || 0])]), [["immediate", [["3", 0]]], ["routine", [["1", 1], ["4", 0]]]]);
});
