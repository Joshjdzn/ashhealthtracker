// A walk past midnight, synced hourly as it happens, then re-sent a week later
// by a manual export — grouped by day or by hour, once or twice. Monday keeps
// the steps walked before 3 AM, Tuesday keeps its own, and nothing is counted twice.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { parseIngest } from "../server/apple.mjs";
import { applyDayBoundary, resolveDay } from "../js/sources.js";

let dir, store, server, base;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ashn-"));
  store = await openStore({ databaseUrl: process.env.TEST_DATABASE_URL, file: join(dir, "db.json") });
  await store.replaceDays({});
  for (const k of ["auth", "tokens", "prefs", "lastSync", "fieldsSeen", "goals"]) await store.setMeta(k, null);
  server = await createApp({ store, root: join(dirname(fileURLToPath(import.meta.url)), ".."), password: "hunter2", secret: "s".repeat(32), ingestToken: "tok123", requireAuth: true });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await server.shutdown(); // stops the timers, then closes the store (Sprint 12: no write can land while the folder is removed)
  await rm(dir, { recursive: true, force: true });
});

// Steps by the hour (Eastern, December). Monday: 3,000 by day, 2,000 on the 10 PM–midnight walk.
// Tuesday 12–3 AM: 6,000 — the walk going on. Tuesday daytime: 9,000.
const hourly = [];
const at = (d, h, n) => hourly.push({ date: `2026-12-${d} ${String(h).padStart(2, "0")}:00:00 -0500`, qty: n });
for (const h of [9, 12, 15, 18]) at("07", h, 750);
at("07", 22, 1000); at("07", 23, 1000);
at("08", 0, 2500); at("08", 1, 2500); at("08", 2, 1000);
for (const h of [9, 11, 13, 15, 17, 19]) at("08", h, 1500);
const byDay = [{ date: "2026-12-07 00:00:00 -0500", qty: 5000 }, { date: "2026-12-08 00:00:00 -0500", qty: 15000 }];
const kcal = (data) => ({ name: "active_energy", units: "kcal", data });

async function sync(steps, energy) {
  const metrics = [{ name: "step_count", units: "count", data: steps }, ...(energy ? [kcal(energy)] : [])];
  const res = await fetch(`${base}/api/ingest`, { method: "POST", headers: { authorization: "Bearer tok123", "content-type": "application/json" }, body: JSON.stringify({ data: { metrics } }) });
  assert.equal(res.status, 200);
  const moved = applyDayBoundary((await store.dump()).days, 3);
  const day = (k) => resolveDay(moved[k], k);
  return { mon: day("2026-12-07").steps, tue: day("2026-12-08").steps, monKcal: day("2026-12-07").activeKcal, tueKcal: day("2026-12-08").activeKcal };
}

test("Monday night's walk past midnight: hourly syncs, then a weekly export by day or by hour, never moves it or counts it twice", async () => {
  const upTo = (stamp) => hourly.filter((s) => s.date < stamp);
  assert.deepEqual(await sync(upTo("2026-12-08 01")).then(({ mon, tue }) => [mon, tue]), [7500, 0], "at 12:59 AM the midnight hour is already Monday's");
  assert.deepEqual(await sync(upTo("2026-12-08 03")).then(({ mon, tue }) => [mon, tue]), [11000, 0]);
  assert.deepEqual(await sync(hourly).then(({ mon, tue }) => [mon, tue]), [11000, 9000]);
  // The weekly manual export, grouped by day: the totals are re-sent, the split stays.
  assert.deepEqual(await sync(byDay).then(({ mon, tue }) => [mon, tue]), [11000, 9000], "a day-grouped export keeps the after-midnight move");
  assert.deepEqual(await sync(byDay).then(({ mon, tue }) => [mon, tue]), [11000, 9000], "…sent twice, still not counted twice");
  // …or grouped by hour, once or twice.
  assert.deepEqual(await sync(hourly).then(({ mon, tue }) => [mon, tue]), [11000, 9000]);
  assert.deepEqual(await sync(hourly).then(({ mon, tue }) => [mon, tue]), [11000, 9000]);
});

test("a sync that splits one metric by hour keeps the stored split of another it only sends as day totals", async () => {
  await store.replaceDays({});
  const hourlyKcal = [{ date: "2026-12-07 22:00:00 -0500", qty: 300 }, { date: "2026-12-08 00:00:00 -0500", qty: 250 }, { date: "2026-12-08 10:00:00 -0500", qty: 400 }];
  await sync(hourly, hourlyKcal);
  const r = await sync(hourly, [{ date: "2026-12-07 00:00:00 -0500", qty: 300 }, { date: "2026-12-08 00:00:00 -0500", qty: 650 }]);
  assert.deepEqual([r.mon, r.tue, r.monKcal, r.tueKcal], [11000, 9000, 550, 400]);
});

test("whole-day totals send no split; an hourly export with only its 12 AM hour for today is still hourly", () => {
  const daily = parseIngest({ data: { metrics: [{ name: "step_count", units: "count", data: byDay }] } }, { timeZone: "America/New_York" });
  assert.equal(daily.days["2026-12-08"].steps, 15000);
  assert.equal(daily.days["2026-12-08"].earlyHours, undefined);
  const early = parseIngest({ data: { metrics: [{ name: "step_count", units: "count", data: hourly.filter((s) => s.date < "2026-12-08 01") }] } }, { timeZone: "America/New_York" });
  assert.deepEqual(early.days["2026-12-08"].earlyHours.steps, [2500, 0, 0, 0, 0, 0]);
});

// ── whole-day totals only (Health Auto Export grouped by day) ──────────────
// Apple's day ends at midnight; yours at 3 AM. A day-grouped sync can't say when steps
// happened, except one that arrives before 3 AM: today's total so far is all after midnight.
import { earlyFromTotals } from "../server/apple.mjs";

test("a whole-day total sent before your day-start hour is all after midnight; after it, or for another day, nothing is split", () => {
  assert.deepEqual(earlyFromTotals({ steps: 2500 }, null, { hour: 0, dayStart: 3 }).steps, [2500, 0, 0, 0, 0, 0]);
  assert.deepEqual(earlyFromTotals({ steps: 6000 }, { steps: [2500, 0, 0, 0, 0, 0] }, { hour: 2, dayStart: 3 }).steps, [2500, 0, 3500, 0, 0, 0], "only what's new since the last one, at the hour it came");
  assert.equal(earlyFromTotals({ steps: 9000 }, null, { hour: 3, dayStart: 3 }), null, "3 AM is already your new day");
  assert.equal(earlyFromTotals({ steps: 900 }, null, { hour: 0, dayStart: 0 }), null, "a day that ends at midnight has nothing to move");
  assert.equal(earlyFromTotals({ steps: 900, earlyHours: { steps: [900, 0, 0, 0, 0, 0] } }, null, { hour: 0, dayStart: 3 }), null, "an hourly export already split it");
  assert.deepEqual(earlyFromTotals({ steps: 100 }, { steps: [400, 0, 0, 0, 0, 0] }, { hour: 1, dayStart: 3 }).steps, [400, 0, 0, 0, 0, 0], "a smaller total never makes a negative hour");
  assert.equal(earlyFromTotals({ weight: 170 }, null, { hour: 1, dayStart: 3 }), null, "only steps, active calories and exercise minutes are split");
});

test("day-grouped syncs through the night: Monday keeps the steps walked before 3 AM, Tuesday the rest, and nothing is counted twice", async () => {
  const d2 = await mkdtemp(join(tmpdir(), "ashd-"));
  const st = await openStore({ databaseUrl: process.env.TEST_DATABASE_URL, file: join(d2, "db.json") });
  await st.replaceDays({});
  for (const k of ["auth", "tokens", "prefs", "lastSync", "fieldsSeen", "goals", "notifySettings"]) await st.setMeta(k, null);
  let t = 0;
  const srv = await createApp({ store: st, root: join(dirname(fileURLToPath(import.meta.url)), ".."), password: "hunter2", secret: "s".repeat(32), ingestToken: "tok123", requireAuth: true,
    now: () => t, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false });
  await new Promise((r) => srv.listen(0, r));
  const b = `http://127.0.0.1:${srv.address().port}`;
  try {
    // New York in December is UTC−5; with no time zone saved, the server reads New York
    const send = async (utc, mon, tue) => {
      t = Date.parse(utc);
      const data = [{ date: "2026-12-07 00:00:00 -0500", qty: mon }, ...(tue == null ? [] : [{ date: "2026-12-08 00:00:00 -0500", qty: tue }])];
      const res = await fetch(`${b}/api/ingest`, { method: "POST", headers: { authorization: "Bearer tok123", "content-type": "application/json" }, body: JSON.stringify({ data: { metrics: [{ name: "step_count", units: "count", data }] } }) });
      assert.equal(res.status, 200);
      const moved = applyDayBoundary((await st.dump()).days, (await st.getMeta("prefs"))?.dayStart ?? 3);
      return [resolveDay(moved["2026-12-07"], "2026-12-07")?.steps, resolveDay(moved["2026-12-08"], "2026-12-08")?.steps ?? null];
    };
    assert.deepEqual(await send("2026-12-08T04:30:00Z", 5000), [5000, null], "11:30 PM Monday");
    assert.deepEqual(await send("2026-12-08T05:40:00Z", 5000, 2500), [7500, 0], "12:40 AM: Tuesday's 2,500 so far are Monday night's");
    assert.deepEqual(await send("2026-12-08T07:50:00Z", 5000, 6000), [11000, 0], "2:50 AM: 6,000 since midnight, all Monday's");
    assert.deepEqual(await send("2026-12-09T01:00:00Z", 5000, 15000), [11000, 9000], "8 PM Tuesday: Apple says 15,000, of which 6,000 were before 3 AM");
    assert.deepEqual(await send("2026-12-14T15:00:00Z", 5000, 15000), [11000, 9000], "re-sent the next week: the split stays, nothing counted twice");
    // 20,000 steps in all, each on one day. With your day ending at midnight instead, nothing moves:
    await st.replaceDays({});
    const c = await (await fetch(`${b}/login`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "password=hunter2", redirect: "manual" })).headers.get("set-cookie");
    await fetch(`${b}/api/prefs`, { method: "PUT", headers: { cookie: c.split(";")[0], "content-type": "application/json" }, body: JSON.stringify({ dayStart: 0 }) });
    assert.deepEqual(await send("2026-12-08T05:40:00Z", 5000, 2500), [5000, 2500], "midnight: Tuesday's steps stay Tuesday's");
  } finally {
    srv.close();
    await st.close();
    await rm(d2, { recursive: true, force: true });
  }
});
