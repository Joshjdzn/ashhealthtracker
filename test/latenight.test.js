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
  server.close();
  await store.close();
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
