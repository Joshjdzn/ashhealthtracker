// Your week starts on Monday (the default) or Sunday, and everything weekly
// follows: "this week", the weekly calorie budget, the training plan's week
// (each weekday still its own), the calendar's columns, the weekly notifications
// and the saved preference.
import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { weekStartOf, setWeekStart, getWeekStart, inWeekOrder } from "../js/week.js";
import { resolveDay } from "../js/sources.js";
import { foodStatus, DEFAULT_GOALS, weeklyReview } from "../js/metrics.js";
import { weeklyBudget } from "../js/nutrition.js";
import { weekStatus, cleanPlan } from "../js/training.js";
import { strengthCard } from "../js/strength.js";
import { RULES } from "../server/notify-rules.mjs";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";

afterEach(() => setWeekStart(1));

// Sun 12/20/2026 · Mon 12/21 · Wed 12/23 · Sat 12/26
test("the first day of the week: Monday by default, Sunday when you choose it", () => {
  assert.equal(getWeekStart(), 1);
  assert.deepEqual(["2026-12-20", "2026-12-21", "2026-12-23", "2026-12-26"].map(weekStartOf), ["2026-12-14", "2026-12-21", "2026-12-21", "2026-12-21"]);
  setWeekStart(0);
  assert.deepEqual(["2026-12-20", "2026-12-21", "2026-12-23", "2026-12-26"].map(weekStartOf), ["2026-12-20", "2026-12-20", "2026-12-20", "2026-12-20"]);
  assert.deepEqual(inWeekOrder(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]), ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
  setWeekStart(1);
  assert.deepEqual(inWeekOrder(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]), ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  setWeekStart(7);
  assert.equal(getWeekStart(), 1, "anything else is ignored");
});

test("the weekly calorie budget's week starts where yours does", () => {
  const g = { ...DEFAULT_GOALS, kcalTarget: 2000 };
  setWeekStart(0);
  const sun = weeklyBudget({}, g, "2026-12-23", { foodStatus }).rows.map((r) => r.key);
  assert.deepEqual([sun[0], sun[6]], ["2026-12-20", "2026-12-26"]);
  setWeekStart(1);
  const mon = weeklyBudget({}, g, "2026-12-23", { foodStatus }).rows.map((r) => r.key);
  assert.deepEqual([mon[0], mon[6]], ["2026-12-21", "2026-12-27"]);
  // This week's review compares from your week's first day.
  setWeekStart(0);
  assert.equal(weeklyReview({}, g, "2026-12-23").from ?? weekStartOf("2026-12-23"), "2026-12-20");
});

test("the training plan: each weekday is still its own day; a Sunday session counts in the week it starts", () => {
  const plan = cleanPlan({ days: { sun: "push", mon: "rest", tue: "pull", wed: "rest", thu: "legs", fri: "rest", sat: "rest" } });
  const lift = (k) => resolveDay({ manual: { lifts: [{ id: k, exercise: "Bench press", sets: [{ reps: 8, weight: 135, unit: "lb" }] }] } }, k);
  const days = { "2026-12-20": lift("2026-12-20"), "2026-12-22": lift("2026-12-22"), "2026-12-24": lift("2026-12-24") };
  setWeekStart(0);
  const w = weekStatus(days, plan, weekStartOf("2026-12-26"), "2026-12-26");
  assert.equal(w.status, "hit", "Sun + Tue + Thu all in the Sunday-started week");
  setWeekStart(1);
  const m = weekStatus(days, plan, weekStartOf("2026-12-26"), "2026-12-26");
  assert.notEqual(m.status, "hit", "from Monday, Sunday's push was last week's");
  // The plan strip names each day by its own weekday.
  setWeekStart(0);
  const html = strengthCard({ today: "2026-12-23", days, g: { ...DEFAULT_GOALS, plan }, ui: {}, raw: {} });
  const labels = [...html.matchAll(/class="pd[^"]*"[^>]*><em>(\w+)<\/em>/g)].map((x) => x[1]);
  assert.deepEqual(labels, ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]);
  assert.match(html, /Sun · Push/);
});

test("weekly notifications arrive on the first day of your week", () => {
  const rule = RULES.find((r) => r.id === "nutrition.week");
  const days = {};
  for (let d = 13; d <= 19; d++) days[`2026-12-${d}`] = resolveDay({ manual: { foods: [], kcal: 1900, protein: 150, foodDone: true } }, `2026-12-${d}`);
  const run = (weekday, today) => { const out = []; rule.run({ days, local: { weekday, minutes: 23 * 60 }, today, settings: { digestTime: "08:00" } }, { emit: (x) => out.push(x), cancel() {} }); return out; };
  setWeekStart(0);
  assert.equal(run(0, "2026-12-20").length, 1, "Sunday, when your week starts Sunday");
  assert.equal(run(1, "2026-12-21").length, 0);
  setWeekStart(1);
  assert.equal(run(1, "2026-12-21").length, 1, "with weeks from Monday, it comes on Monday");
  assert.equal(run(0, "2026-12-20").length, 0, "…and not on Sunday");
});

let dir, store, server, base, cookie;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ashw-"));
  store = await openStore({ databaseUrl: process.env.TEST_DATABASE_URL, file: join(dir, "db.json") });
  await store.replaceDays({});
  for (const k of ["auth", "tokens", "prefs", "lastSync", "fieldsSeen", "goals"]) await store.setMeta(k, null);
  server = await createApp({ store, root: join(dirname(fileURLToPath(import.meta.url)), ".."), password: "hunter2", secret: "s".repeat(32), ingestToken: "tok123", requireAuth: true });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  const res = await fetch(`${base}/login`, { method: "POST", body: "password=hunter2", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" } });
  cookie = res.headers.get("set-cookie").split(";")[0];
});
after(async () => {
  await server.shutdown(); // stops the timers, then closes the store (Sprint 12: no write can land while the folder is removed)
  await rm(dir, { recursive: true, force: true });
});

test("the preference: Monday unless you pick Sunday; kept, and the server's weeks follow it", async () => {
  const put = (body) => fetch(`${base}/api/prefs`, { method: "PUT", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  const state = await fetch(`${base}/api/state`, { headers: { cookie } }).then((r) => r.json());
  assert.equal(state.prefs.weekStart, 1);
  assert.equal((await put({ weekStart: 0 })).prefs.weekStart, 0);
  assert.equal(getWeekStart(), 0, "the server's weekly notifications now start Sunday");
  assert.equal((await store.getMeta("prefs")).weekStart, 0);
  assert.equal((await put({ weekStart: 5 })).prefs.weekStart, 0, "anything but Monday or Sunday is ignored");
  assert.equal((await put({ weekStart: 1 })).prefs.weekStart, 1);
});
