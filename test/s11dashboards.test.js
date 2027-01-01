// Sprint 11 §19: dashboards. Cleaned settings (ids, widths, parameters, limits), templates, per-device layouts,
// unknown or switched-off widgets skipped when drawn, and the edits (move, resize, add, remove, reorder after a drag).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanHQ } from "../js/hq/records.js";
import { DASH_TEMPLATES, cleanDashboards, cleanLayout, newDashboard, layoutFor, keyOf, moveIn, removeFrom, resizeIn, addTo, reorder, MAX_DASHBOARDS, MAX_WIDGETS } from "../js/hq/dashboards.js";
import { METRICS } from "../js/hq/analytics.js";

test("settings are cleaned: ids, widths, parameters, repeats and limits; none by default", () => {
  assert.deepEqual(cleanHQ({}).dashboards, []);
  const d = cleanDashboards([
    { id: "d1", name: "  My   board ", layouts: { desktop: [{ id: "agenda", w: 9 }, { id: "<script>", w: 2 }, { id: "metric", w: 2, p: "sleep.hours" }, { id: "metric", w: 2, p: "sleep.hours" }, { id: "metric", w: 2, p: "bad value!" }] } },
    { id: "d1", name: "duplicate id" }, { id: "nope" }, null,
  ]);
  assert.equal(d.length, 1);
  assert.equal(d[0].name, "My board");
  assert.deepEqual(d[0].layouts.desktop, [{ id: "agenda", w: 2 }, { id: "metric", w: 2, p: "sleep.hours" }, { id: "metric", w: 2 }]);
  assert.equal(d[0].layouts.mobile, null);
  assert.equal(cleanDashboards(Array.from({ length: 20 }, (_, i) => ({ id: `d${i}x` }))).length, MAX_DASHBOARDS);
  assert.equal(cleanLayout(Array.from({ length: 40 }, (_, i) => ({ id: `w${i}`, w: 1 }))).length, MAX_WIDGETS);
  assert.equal(cleanLayout("nope"), null);
});

test("templates: each makes a board; every metric a template names exists", () => {
  assert.deepEqual(Object.keys(DASH_TEMPLATES), ["daily", "financial", "travel", "projects", "weekly", "health", "growth", "business"]);
  for (const [k, t] of Object.entries(DASH_TEMPLATES)) {
    const d = newDashboard(k, "dabc");
    assert.equal(d.name, t.name);
    assert.equal(d.layouts.desktop.length, t.widgets.length);
    for (const x of d.layouts.desktop) if (x.id === "metric") assert.ok(METRICS[x.p], `${k}: ${x.p}`);
    assert.deepEqual(cleanDashboards([d])[0], d, "a template survives cleaning unchanged");
  }
  assert.deepEqual(newDashboard("", "dz").layouts.desktop, [], "blank");
});

test("drawing: unknown and switched-off widgets are skipped; phones use their own layout once they have one", () => {
  const known = { agenda: { sizes: [1, 2, 3, 4], dept: "time" }, spending: { sizes: [1, 2], dept: "wealth" }, quick: { sizes: [4], dept: "overview" } };
  const d = { id: "d1", name: "x", layouts: { desktop: [{ id: "agenda", w: 3 }, { id: "gone", w: 2 }, { id: "spending", w: 4 }, { id: "quick", w: 2 }], mobile: null } };
  assert.deepEqual(layoutFor(d, { known, departments: {} }).map((x) => [x.id, x.w]), [["agenda", 3], ["spending", 2], ["quick", 4]], "widths snap to what a widget allows");
  assert.deepEqual(layoutFor(d, { known, departments: { wealth: false } }).map((x) => x.id), ["agenda", "quick"]);
  assert.deepEqual(layoutFor(d, { phone: true, known, departments: {} }).map((x) => x.w), [4, 4, 4], "phones: full width unless a half tile");
  const d2 = { ...d, layouts: { ...d.layouts, mobile: [{ id: "spending", w: 1 }, { id: "agenda", w: 4 }] } };
  assert.deepEqual(layoutFor(d2, { phone: true, known, departments: {} }).map((x) => [x.id, x.w]), [["spending", 1], ["agenda", 4]]);
  assert.deepEqual(layoutFor(d2, { known, departments: {} }).map((x) => x.id), ["agenda", "spending", "quick"], "the desktop layout is untouched by the phone's");
});

test("edits: move, resize, add (no repeats, a limit), remove, reorder after a drag", () => {
  let l = [{ id: "a", w: 2 }, { id: "b", w: 1 }, { id: "metric", w: 2, p: "sleep.hours" }];
  l = moveIn(l, "b~", -1);
  assert.deepEqual(l.map(keyOf), ["b~", "a~", "metric~sleep.hours"]);
  assert.deepEqual(moveIn(l, "b~", -1), l, "can't move past the start");
  l = resizeIn(l, "a~", 4);
  assert.equal(l[1].w, 4);
  assert.equal(addTo(l, "a").length, 3, "the same widget twice isn't added");
  l = addTo(l, "metric", 2, "time.work");
  assert.equal(l.length, 4, "a second metric with a different measure is fine");
  l = removeFrom(l, "b~");
  assert.deepEqual(l.map(keyOf), ["a~", "metric~sleep.hours", "metric~time.work"]);
  assert.deepEqual(reorder(l, ["metric~time.work", "a~"]).map(keyOf), ["metric~time.work", "a~", "metric~sleep.hours"]);
  const full = Array.from({ length: MAX_WIDGETS }, (_, i) => ({ id: `w${i}`, w: 1 }));
  assert.equal(addTo(full, "extra").length, MAX_WIDGETS);
});
