// Workouts you add yourself: cleaned at the door, counted as workouts
// everywhere, shown once when Apple Health sends the same session, kept
// through the log dialog's saves, and never moved by the day boundary.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanManual, cleanManualWorkout, mergeWorkouts, resolveDay, applyDayBoundary } from "../js/sources.js";
import { manualStamp, knownWorkoutTypes, workoutForm } from "../js/workoutlog.js";
import { fitnessTotals, workoutStreak } from "../js/metrics.js";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";

const strength = { id: "m_abc123", type: "Traditional Strength Training", start: "2026-12-08T22:10", durationMin: 95, kcal: 480 };

test("a workout you add needs a type, a start and 1–600 minutes; extras are checked", () => {
  assert.deepEqual(cleanManualWorkout({ ...strength, type: "  Traditional   Strength Training ", durationMin: "95", kcal: "480" }),
    { id: "m_abc123", type: "Traditional Strength Training", start: "2026-12-08T22:10", end: "2026-12-08T23:45", durationMin: 95, kcal: 480 });
  assert.equal(cleanManualWorkout({ ...strength, type: "" }), null);
  assert.equal(cleanManualWorkout({ ...strength, durationMin: 0 }), null);
  assert.equal(cleanManualWorkout({ ...strength, durationMin: 601 }), null);
  assert.equal(cleanManualWorkout({ ...strength, start: "2026-12-08 22:10" }), null);
  const run = cleanManualWorkout({ type: "Running", start: "2026-12-08T06:00", durationMin: 30, distance: "3.14", distanceUnit: "km", id: "<script>" });
  assert.equal(run.distance, 3.1);
  assert.equal(run.distanceUnit, "km");
  assert.match(run.id, /^m_[A-Za-z0-9_-]+$/, "a bad id is replaced");
  assert.equal(cleanManualWorkout({ ...strength, kcal: 99999 }).kcal, undefined);
});

test("the day's manual bucket keeps them, each id once, at most 20", () => {
  const m = cleanManual({ workouts: [strength, strength, ...Array.from({ length: 30 }, (_, i) => ({ ...strength, id: `m_x${i}xx`, start: `2026-12-08T${String(i % 24).padStart(2, "0")}:00` }))] });
  assert.equal(m.workouts.length, 19, "20 read, the repeat dropped");
  assert.equal(cleanManual({ workouts: [] }).workouts, undefined);
});

test("yours count as workouts everywhere; one Apple also sent shows once, as Apple's", () => {
  const mine = cleanManualWorkout(strength);
  const d = resolveDay({ manual: { workouts: [mine] }, apple: {} }, "2026-12-08");
  assert.equal(d.workout, true);
  assert.equal(d.src.workout, "manual");
  assert.deepEqual(d.workouts.map((w) => [w.type, w.src]), [["Traditional Strength Training", "manual"]]);
  // Apple sends the same session (overlapping most of it): Apple's is shown, yours steps aside.
  const apple = { type: "Traditional Strength Training", start: "2026-12-08T22:14", end: "2026-12-08T23:40", durationMin: 86, kcal: 455 };
  const both = resolveDay({ manual: { workouts: [mine] }, apple: { workouts: [apple] } }, "2026-12-08");
  assert.deepEqual(both.workouts.map((w) => w.src), ["apple"]);
  assert.deepEqual(both.workoutsHidden, ["m_abc123"]);
  // A different session the same day (a morning walk) is kept, in time order.
  const walk = { type: "Walking", start: "2026-12-08T08:00", end: "2026-12-08T08:30", durationMin: 30 };
  assert.deepEqual(mergeWorkouts([walk], [mine]).list.map((w) => w.type), ["Walking", "Traditional Strength Training"]);
  // Counted in the week's totals and the streak.
  const days = { "2026-12-07": resolveDay({ apple: { workouts: [walk] } }, "2026-12-07"), "2026-12-08": d };
  assert.equal(fitnessTotals(days, "2026-12-07", "2026-12-08").workouts, 2);
  assert.equal(workoutStreak(days, "2026-12-08"), 2);
});

test("a start before your day ends is that night: the next calendar date, filed on the day you were living — and it never moves", () => {
  assert.equal(manualStamp("2026-12-08", "00:40", 3), "2026-12-09T00:40");
  assert.equal(manualStamp("2026-12-08", "22:10", 3), "2026-12-08T22:10");
  assert.equal(manualStamp("2026-12-08", "00:40", 0), "2026-12-08T00:40");
  assert.equal(manualStamp("2026-12-08", "", 3), null);
  const late = cleanManualWorkout({ ...strength, start: manualStamp("2026-12-08", "00:40", 3) });
  const raw = { "2026-12-08": { manual: { workouts: [late] }, apple: {} }, "2026-12-09": { manual: {}, apple: { steps: 400 } } };
  const moved = applyDayBoundary(raw, 3);
  assert.equal(moved["2026-12-08"].manual.workouts.length, 1, "what you logged stays on its day");
  assert.equal(moved["2026-12-09"].manual.workouts, undefined);
});

test("the form: your usual types first, the day and time in, Delete only when editing", () => {
  const days = { a: { workouts: [{ type: "Running" }, { type: "Running" }, { type: "Yoga" }] } };
  assert.deepEqual(knownWorkoutTypes(days).slice(0, 3), ["Running", "Yoga", "Traditional Strength Training"]);
  const ctx = { today: "2026-12-09", days: {} };
  const add = workoutForm(ctx, { key: "2026-12-08", id: null, type: "", time: "21:00", durationMin: "" }, 3);
  assert.match(add, /Add a workout/);
  assert.match(add, /name="day" value="2026-12-08" max="2026-12-09"/);
  assert.match(add, /before 3 AM counts as that night/);
  assert.doesNotMatch(add, /workout-delete/);
  const edit = workoutForm(ctx, { key: "2026-12-08", id: "m_abc123", type: "Yoga", time: "07:00", durationMin: 30 }, 3);
  assert.match(edit, /data-act="workout-delete"/);
  assert.doesNotMatch(workoutForm(ctx, { key: "2026-12-08", id: null, type: "<img src=x>", time: "", durationMin: "" }, 3), /<img src=x>/);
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
const call = (method, path, body) => fetch(`${base}${path}`, { method, headers: { cookie, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());

test("the server keeps your workouts through the log dialog's save, and PATCH null clears them", async () => {
  await call("PATCH", "/api/days/2026-12-08", { workouts: [strength, { type: "", start: "x" }] });
  assert.deepEqual((await store.getDay("2026-12-08")).manual.workouts.map((w) => w.id), ["m_abc123"], "the junk one never gets in");
  await call("PUT", "/api/days/2026-12-08", { weight: 180.4, creatine: true });
  const kept = (await store.getDay("2026-12-08")).manual;
  assert.equal(kept.weight, 180.4);
  assert.equal(kept.workouts.length, 1, "Edit log doesn't wipe them");
  // Apple Health's sync for the day leaves them alone too.
  const ingest = await fetch(`${base}/api/ingest`, { method: "POST", headers: { authorization: "Bearer tok123", "content-type": "application/json" },
    body: JSON.stringify({ days: { "2026-12-08": { steps: 9000 } } }) });
  assert.equal(ingest.status, 200);
  assert.equal((await store.getDay("2026-12-08")).manual.workouts.length, 1);
  await call("PATCH", "/api/days/2026-12-08", { workouts: null });
  assert.equal((await store.getDay("2026-12-08")).manual.workouts, undefined);
});
