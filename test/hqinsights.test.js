// Sprint 02, milestone 6: patterns need enough data on both sides and a clear difference;
// weak ones aren't shown; suggestions stay away once dismissed unless their numbers change.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareGroups, buildInsights, visibleRecs, MIN_DAYS } from "../js/hq/insights.js";
import { addDays } from "../js/hq/recur.js";

test("a comparison needs both groups and a clear difference; unknown days are left out", () => {
  const strong = [...Array(8)].map((_, i) => ({ c: true, x: 100 + i })).concat([...Array(8)].map((_, i) => ({ c: false, x: 40 + i })));
  const g = compareGroups(strong);
  assert.equal(g.strong, true);
  assert.ok(g.diff > 50);
  const weak = [...Array(8)].map((_, i) => ({ c: i % 2 === 0, x: 50 + (i % 3) }));
  assert.equal(compareGroups(weak).strong, false, "noise isn't a pattern");
  const thin = [...Array(MIN_DAYS - 1)].map(() => ({ c: true, x: 100 })).concat([...Array(10)].map(() => ({ c: false, x: 10 })));
  assert.equal(compareGroups(thin).thin, true, "too few days on one side");
  const unknown = [...Array(10)].map(() => ({ c: null, x: 100 }));
  assert.equal(compareGroups(unknown).yes.n, 0);
});

test("the engine finds a sleep and focus pattern from records, labels it, and states its basis", () => {
  const today = "2026-12-29";
  const sleep = {}, entries = [];
  for (let i = 0; i < 40; i++) {
    const k = addDays(today, -i);
    const good = i % 2 === 0;
    sleep[k] = good ? 7.5 : 5.5;
    const start = new Date(`${k}T09:00:00`);
    entries.push({ id: `e${i}`, start: start.toISOString(), end: new Date(start.getTime() + (good ? 150 : 60) * 60000).toISOString(), focus: true, category: "strategic" });
  }
  const out = buildInsights({ today, sleepHours: (k) => sleep[k] ?? null, entries, cats: [{ id: "strategic", group: "work" }], hqTime: { workDays: [1, 2, 3, 4, 5] } });
  const p = out.items.find((x) => x.id === "sleep-focus");
  assert.ok(p);
  assert.equal(p.kind, "pattern");
  assert.match(p.text, /On days after 7 h or more/);
  assert.ok(!/because|causes?/i.test(p.text), "never claims a cause");
  assert.ok(p.n.yes >= 5 && p.n.no >= 5 && p.assumption && p.range);
  assert.ok(out.checked >= 1);
});

test("with no records there's nothing to say, and nothing is invented", () => {
  const out = buildInsights({ today: "2026-12-29" });
  assert.equal(out.items.length, 0);
  assert.equal(out.shown, 0);
});

test("suggestions you dismiss stay away until their numbers change; snoozes end; kinds can be switched off; ratings reorder", () => {
  const recs = [{ id: "a", cat: "time", sig: "3", weight: 1 }, { id: "b", cat: "wealth", sig: "x", weight: 5 }, { id: "c", cat: "mind", sig: "1", weight: 2 }];
  const st = { items: { a: { s: "dismissed", sig: "3" }, c: { s: "snoozed", until: "2027-01-05" } }, off: {} };
  assert.deepEqual(visibleRecs(recs, st, "2026-12-29").map((r) => r.id), ["b"]);
  assert.deepEqual(visibleRecs([{ ...recs[0], sig: "5" }], st, "2026-12-29").map((r) => r.id), ["a"], "back when the numbers change");
  assert.deepEqual(visibleRecs(recs, st, "2027-01-06").map((r) => r.id), ["b", "c"], "the snooze is over");
  assert.deepEqual(visibleRecs(recs, { items: {}, off: { wealth: true } }, "2026-12-29").map((r) => r.id), ["c", "a"]);
  const rated = visibleRecs([{ id: "x", cat: "mind", sig: "1", weight: 1 }, { id: "y", cat: "wealth", sig: "1", weight: 9 }], { items: { old: { s: "useful", cat: "mind" }, old2: { s: "irrelevant", cat: "wealth" } }, off: {} }, "2026-12-29");
  assert.deepEqual(rated.map((r) => r.id), ["x", "y"], "kinds you found useful come first");
});
