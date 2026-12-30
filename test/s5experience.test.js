// Sprint 05: the experience layer's logic — personal records only when genuinely earned,
// dashboard layouts that clean up after themselves, and the shared reservoir.
import { test } from "node:test";
import assert from "node:assert/strict";
import { newRecords } from "../js/liftstats.js";
import { cleanHQ, CC_WIDGETS } from "../js/hq/records.js";
import { reservoir } from "../js/checkpointview.js";

const lift = (exercise, ...sets) => ({ exercise, sets: sets.map(([reps, weight, unit = "lb"]) => ({ reps, weight, unit })) });

test("a personal record needs an earlier session to beat, and has to beat it", () => {
  const days = {
    "2026-12-01": { lifts: [lift("Bench press", [5, 165], [5, 165])] },
    "2026-12-08": { lifts: [lift("Bench press", [5, 175], [4, 175]), lift("Pull-up", [8, 0])] },
  };
  assert.deepEqual(newRecords(days, "2026-12-15", [lift("Bench press", [5, 180], [5, 175])]), [{ exercise: "Bench press", weighted: true, weight: 180, unit: "lb", reps: 5 }]);
  assert.deepEqual(newRecords(days, "2026-12-15", [lift("Bench press", [6, 175])]), [], "matching the best isn't a record");
  assert.deepEqual(newRecords(days, "2026-12-15", [lift("Squat", [5, 225])]), [], "a first session has nothing to beat");
  assert.deepEqual(newRecords(days, "2026-12-15", [lift("pull-up", [10, 0])]).map((r) => [r.weighted, r.reps]), [[false, 10]], "bodyweight: more reps, name matched loosely");
  assert.deepEqual(newRecords(days, "2026-12-05", [lift("Bench press", [5, 170])]), [{ exercise: "Bench press", weighted: true, weight: 170, unit: "lb", reps: 5 }], "an old day is compared only with what came before it");
  assert.deepEqual(newRecords(days, "2026-12-15", [lift("Bench press", [5, 82, "kg"])]).map((r) => r.unit), ["kg"], "82 kg beats 175 lb");
  assert.deepEqual(newRecords(days, "2026-12-15", [lift("Bench press", [5, 79, "kg"])]), [], "79 kg doesn't");
});

test("dashboard layouts keep only known widgets, once each, with a width of 1–4, per screen", () => {
  const hq = cleanHQ({ overview: { layouts: {
    desktop: [{ id: "hydration", w: 2 }, { id: "hydration", w: 1 }, { id: "nope", w: 2 }, { id: "steps", w: 9 }, "goals"],
    mobile: [{ id: "habits", w: 4 }],
  } } });
  assert.deepEqual(hq.overview.layouts.desktop, [{ id: "hydration", w: 2 }, { id: "steps", w: 1 }, { id: "goals", w: 1 }]);
  assert.deepEqual(hq.overview.layouts.mobile, [{ id: "habits", w: 4 }]);
  assert.deepEqual(cleanHQ({}).overview.layouts, { desktop: null, mobile: null }, "nothing saved: the recommended layout");
  assert.ok(CC_WIDGETS.includes("hydration") && CC_WIDGETS.includes("lifemap") && CC_WIDGETS.includes("capture"));
});

test("the reservoir's level is the share of the target, capped; other drinks sit on top of the water", () => {
  const html = reservoir({ current: 1500, target: 3000, drinks: 500, points: [{ amount: 1000 }, { amount: 2000 }, { amount: 3000 }] });
  assert.match(html, /--p:0\.500/);
  assert.match(html, /rv-drink" style="height:16\.7%"/, "a third of the water, of the half that's full");
  assert.equal((html.match(/rv-mark/g) || []).length, 2, "the target itself isn't a tick");
  assert.equal((html.match(/rv-mark on/g) || []).length, 1);
  assert.match(reservoir({ current: 5000, target: 3000 }), /--p:1\.000/, "more than the target looks the same as reaching it");
  assert.match(reservoir({ current: 0, target: 3000 }), /--p:0\.000/);
});

// ── the Life Map ───────────────────────────────────────────────────────────
import { buildMap, layoutMap, pathTo, searchMap, CORE_AREAS } from "../js/hq/lifemap.js";
import { explainProgress } from "../js/hq/goals.js";

const goals = [
  { id: "g1", title: "Run a half marathon", area: "fitness", horizon: "year", status: "active", measure: "milestones", milestones: [{ id: "m1", title: "10 km", done: true }, { id: "m2", title: "15 km" }], related: ["g3"] },
  { id: "g2", title: "Run 3 times a week", area: "fitness", horizon: "quarter", status: "active", parent: "g1", measure: "done" },
  { id: "g3", title: "Save an emergency fund", area: "wealth", horizon: "year", status: "active", measure: "number", startValue: 0, targetValue: 10000, unit: "USD", log: [{ date: "2026-12-01", value: 2500 }], dependsOn: ["g1"] },
  { id: "g4", title: "Old goal", area: "wealth", status: "archived", measure: "done" },
];
const habits = [{ id: "h1", title: "Stretch", area: "health", kind: "check" }, { id: "h2", title: "Long run", goalId: "g1", kind: "check" }];

test("the map holds only real records: areas, goals, subgoals, milestones, habits and their links", () => {
  const m = buildMap({ goals, habits, name: "Ash" });
  assert.equal(m.root.label, "Ash");
  assert.deepEqual(m.root.children.map((id) => id.slice(5)), CORE_AREAS.filter((a) => true).sort((a, b) => ["health", "fitness", "appearance", "mind", "learning", "relationships", "family", "wealth", "business", "time", "travel", "lifestyle", "recreation", "personal", "professional"].indexOf(a) - ["health", "fitness", "appearance", "mind", "learning", "relationships", "family", "wealth", "business", "time", "travel", "lifestyle", "recreation", "personal", "professional"].indexOf(b)), "core areas, in order; no empty extras");
  assert.deepEqual(m.nodes.get("goal:g2").parent, "goal:g1", "a subgoal hangs off its goal");
  assert.deepEqual(m.nodes.get("goal:g1").children, ["ms:g1:m1", "ms:g1:m2", "goal:g2", "habit:h2"]);
  assert.equal(m.nodes.get("habit:h1").parent, "area:health");
  assert.ok(!m.nodes.has("goal:g4"), "archived goals stay off the map");
  assert.equal(m.nodes.get("area:fitness").frac, 0.5, "an area's progress averages its measured goals only (the qualitative one has none)");
  assert.equal(m.nodes.get("area:wealth").frac, 0.25);
  assert.equal(m.nodes.get("area:travel").frac, null, "an empty area has no progress, not zero");
  assert.deepEqual(m.links.map((l) => `${l.kind}:${l.a}>${l.b}`), ["related:goal:g1>goal:g3", "depends:goal:g3>goal:g1"]);
  assert.deepEqual(pathTo(m, "ms:g1:m2"), ["root", "area:fitness", "goal:g1"]);
  assert.deepEqual(searchMap(m, "run").map((n) => n.id), ["goal:g2", "goal:g1", "habit:h2"], "goals first, then by name");
  const q = buildMap({ goals, habits, horizon: "quarter" });
  assert.equal(q.nodes.get("goal:g2").parent, "area:fitness", "filtered to a horizon, a subgoal whose goal isn't shown sits under its area");
  assert.ok(!buildMap({ goals, habits, hidden: ["wealth"] }).nodes.has("goal:g3"), "a hidden area hides its goals");
});

test("the layout is stable: expanding a branch adds nodes without moving the rest", () => {
  const m = buildMap({ goals, habits });
  const a = layoutMap(m, new Set());
  const b = layoutMap(m, new Set(["area:fitness"]));
  const pos = (l, id) => { const n = l.nodes.find((x) => x.id === id); return n && [Math.round(n.x), Math.round(n.y)]; };
  assert.equal(a.nodes.length, 1 + m.root.children.length);
  assert.deepEqual(pos(a, "area:wealth"), pos(b, "area:wealth"));
  assert.ok(pos(b, "goal:g1") && !pos(a, "goal:g1"));
  assert.equal(b.links.length, 0, "a link shows only when both ends are visible");
  const c = layoutMap(m, new Set(["area:fitness", "area:wealth"]));
  assert.equal(c.links.length, 2);
  const g1 = c.nodes.find((n) => n.id === "goal:g1");
  assert.ok(Math.hypot(g1.x, g1.y) > Math.hypot(...pos(c, "area:fitness")), "children sit on the next ring out");
});

test("derived progress explains itself", () => {
  assert.match(explainProgress(goals[0]), /Calculated from milestones: 1 of 2 ticked off \(50%\)/);
  assert.match(explainProgress(goals[1]), /qualitative/);
  assert.match(explainProgress(goals[2]), /Calculated from the numbers you log: 2500 USD on 2026-12-01, from 0 USD toward 10000 USD/);
  assert.match(explainProgress({ measure: "linked", link: "weight", status: "active" }, { linked: () => null }), /nothing recorded yet/);
});
