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
