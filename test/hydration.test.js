// Hydration: training/rest targets from the plan (or your override), cumulative
// checkpoints read as guidance — ahead, on track or behind — and never a push
// to catch up quickly; days with nothing logged left out of the averages.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_GOALS } from "../js/metrics.js";
import {
  DEFAULT_HYDRATION, hydrationOf, cleanHydration, cleanWaterDay, cleanLytesDay, dayTypeOf, hydrationDay, hydrationStats, intakeOf, volText, toMl, MAX_ML_PER_HOUR,
} from "../js/hydration.js";
import { expectedAt, sortPoints, toMin, nowMinutes, standing } from "../js/checkpoints.js";
import { resolveDay, cleanManual } from "../js/sources.js";
import { RULES } from "../server/notify-rules.mjs";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";

const g = { ...DEFAULT_GOALS, plan: { days: { mon: "push", tue: "rest", wed: "pull", thu: "rest", fri: "legs", sat: "cardio", sun: "rest" } } };
const MON = "2026-12-21", TUE = "2026-12-22";
const water = (...pairs) => ({ water: Object.fromEntries(pairs.map(([t, ml], i) => [`w${i}`, { t, ml }])) });
const at = (hhmm) => toMin(hhmm);

test("targets and checkpoints as set out: training 3,500 ml, rest 2,750 ml", () => {
  const h = hydrationOf(DEFAULT_GOALS);
  assert.deepEqual(h.targets, { training: 3500, rest: 2750 });
  assert.deepEqual(h.checkpoints.training.map((p) => [p.at, p.amount]), [["10:30", 500], ["12:00", 1000], ["14:00", 1500], ["16:35", 2500], ["19:00", 3000], ["22:00", 3500]]);
  assert.deepEqual(h.checkpoints.rest.map((p) => p.amount), [500, 1000, 1250, 1750, 2250, 2750]);
});

test("training or rest: your override, else a workout that day, else the plan, else rest", () => {
  assert.deepEqual(dayTypeOf({}, g, MON), { type: "training", why: "plan" });
  assert.deepEqual(dayTypeOf({}, g, TUE), { type: "rest", why: "plan" });
  assert.deepEqual(dayTypeOf({ workout: true }, g, TUE), { type: "training", why: "workout" });
  assert.deepEqual(dayTypeOf({ workout: true, dayType: "rest" }, g, MON), { type: "rest", why: "override" });
  assert.deepEqual(dayTypeOf({}, DEFAULT_GOALS, MON), { type: "rest", why: "default" });
  assert.equal(hydrationDay({}, g, TUE).target, 2750);
});

test("the line between checkpoints: from zero at your wake time, flat after the last", () => {
  const pts = sortPoints(DEFAULT_HYDRATION.checkpoints.training);
  const start = at("07:00");
  assert.equal(expectedAt(pts, at("06:30"), start), 0);
  assert.equal(expectedAt(pts, at("08:45"), start), 250); // halfway from 7:00 to 10:30
  assert.equal(Math.round(expectedAt(pts, at("11:00"), start)), 667);
  assert.equal(expectedAt(pts, at("12:00"), start), 1000);
  assert.equal(expectedAt(pts, at("23:30"), start), 3500);
  assert.equal(expectedAt(pts, 25 * 60, start), 3500); // 1 AM, still the same day
  assert.equal(nowMinutes(new Date(2026, 11, 22, 1, 15), 3), 25 * 60 + 15);
  assert.equal(nowMinutes(new Date(2026, 11, 22, 13, 5), 3), 13 * 60 + 5);
});

test("ahead, on track or behind — with room either side, and done once the target's reached", () => {
  const day = (min, ...pairs) => hydrationDay(water(...pairs), g, MON, { isToday: true, min: at(min) });
  assert.equal(day("12:00", ["09:00", 500], ["11:30", 450]).status, "on"); // 950 vs 1,000: inside the margin
  assert.equal(day("12:00", ["11:00", 600]).status, "behind");
  assert.equal(day("12:00", ["11:00", 1500]).status, "ahead");
  assert.equal(day("08:00", ["07:30", 250]).status, "on"); // the line says ~143 ml: well inside the margin
  assert.equal(day("08:00", ["07:30", 500]).status, "ahead");
  assert.equal(day("06:30").status, "early");
  const done = day("18:00", ["10:00", 2000], ["15:00", 1600]);
  assert.deepEqual([done.status, done.met, done.current], ["done", true, 3600]);
  // Reached checkpoints are just reached; ones passed without reaching them aren't "missed".
  const r = day("14:30", ["10:00", 1200]);
  assert.deepEqual(r.reached.map((p) => (p.reached ? "Y" : p.passed ? "." : "-")).join(""), "YY.---");
  assert.equal(r.next.at, "16:35"); // the next one on the clock — a passed checkpoint isn't chased
  assert.equal(r.upcoming.at, "16:35");
});

test("behind never means rushing: the suggested pace is capped", () => {
  // 16:00 with 1,000 ml on a training day: 1,500 ml to the 16:35 checkpoint.
  const d = hydrationDay(water(["11:00", 1000]), g, MON, { isToday: true, min: at("16:00") });
  assert.equal(d.status, "behind");
  assert.equal(d.catchUp.need, 1500);
  assert.ok(d.catchUp.capped);
  assert.ok(d.catchUp.suggest <= MAX_ML_PER_HOUR * 0.6);
  // A small gap with time to spare: suggested in full.
  const small = hydrationDay(water(["10:00", 800]), g, MON, { isToday: true, min: at("12:15") });
  assert.equal(small.status, "behind");
  assert.deepEqual([small.catchUp.need, small.catchUp.capped], [700, false]);
});

test("electrolytes are tracked on their own; the fluid they came in counts toward intake", () => {
  const day = { ...water(["09:00", 500]), lytes: { l1: { t: "10:00", n: 1, name: "LMNT", mg: 1000, ml: 500 }, l2: { t: "15:00", n: 0.5 } } };
  const d = hydrationDay(day, g, MON);
  assert.equal(d.current, 1000);
  assert.equal(d.lytes, 1.5);
  assert.equal(intakeOf({}), null);
});

test("stats: days with nothing logged are left out; today counts once it's met", () => {
  const days = {
    "2026-12-14": water(["12:00", 3600]), // Mon, training: met
    "2026-12-15": water(["12:00", 2000]), // Tue, rest: not met
    "2026-12-17": water(["12:00", 2800]), // Thu, rest: met (16th not logged)
    "2026-12-18": water(["12:00", 1000]), // today, still going
  };
  const s = hydrationStats(days, g, "2026-12-14", "2026-12-20", "2026-12-18");
  assert.deepEqual([s.logged, s.met, Math.round(s.avg)], [3, 2, 2800]);
  assert.equal(s.rate, 2 / 3);
  const s2 = hydrationStats({ ...days, "2026-12-18": water(["12:00", 3600]) }, g, "2026-12-14", "2026-12-20", "2026-12-18");
  assert.equal(s2.logged, 4);
});

test("cleaning settings and entries; units", () => {
  const h = cleanHydration({ unit: "oz", targets: { training: "4000", rest: -1 }, checkpoints: { training: [{ at: "12:00", amount: 900 }, { at: "09:00", amount: 300 }, { at: "12:00", amount: 1 }, { at: "25:00", amount: 5 }], rest: [] },
    bottles: [{ id: "b", name: "Flask", ml: 591 }, { id: "bad id", name: "X", ml: 500 }], lytesTarget: 2, reminders: "yes" });
  assert.equal(h.unit, "oz");
  assert.deepEqual(h.targets, { training: 4000, rest: 2750 });
  assert.deepEqual(h.checkpoints.training, [{ at: "09:00", amount: 300 }, { at: "12:00", amount: 900 }]);
  assert.deepEqual(h.checkpoints.rest, DEFAULT_HYDRATION.checkpoints.rest);
  assert.deepEqual(h.bottles, [{ id: "b", name: "Flask", ml: 591 }]);
  assert.deepEqual([h.lytesTarget, h.reminders], [2, false]);
  assert.equal(cleanHydration("no"), null);
  assert.deepEqual(cleanWaterDay({ a: { t: "09:05", ml: "250.4" }, b: { t: "9:05", ml: 1 }, c: { t: "10:00", ml: 0 }, "bad!": { t: "10:00", ml: 5 } }), { a: { t: "09:05", ml: 250 } });
  assert.deepEqual(cleanLytesDay({ x: { t: "08:00", n: 1.3, name: " LMNT ", mg: "1000" }, y: { t: "08:00" } }), { x: { t: "08:00", n: 1.25, name: "LMNT", mg: 1000 } });
  assert.equal(volText(1250, "ml"), "1,250 ml");
  assert.equal(volText(1000, "oz"), "33.8 fl oz");
  assert.equal(Math.round(toMl(16, "oz")), 473);
  const manual = cleanManual({ water: { a: { t: "09:00", ml: 500 } }, dayType: "rest", lytes: { l: { t: "10:00", n: 1 } } });
  const d = resolveDay({ manual, apple: {} }, MON);
  assert.deepEqual([d.water, d.dayType, d.lytes], [{ a: { t: "09:00", ml: 500 } }, "rest", { l: { t: "10:00", n: 1 } }]);
});

test("checkpoint reminders: only when switched on, at a checkpoint you haven't reached, gone once you do", () => {
  const rule = RULES.find((r) => r.id === "reminder.water");
  assert.ok(rule);
  const run = (gg, day, min) => { const out = { emit: [], cancel: [] }; rule.run({ days: { [MON]: day }, today: MON, min, g: gg }, { emit: (x) => out.emit.push(x), cancel: (k) => out.cancel.push(k) }); return out; };
  const on = { ...g, hydration: { ...DEFAULT_HYDRATION, reminders: true } };
  assert.equal(run(g, water(["09:00", 200]), at("12:05")).emit.length, 0); // off by default
  const r = run(on, water(["09:00", 200]), at("12:05"));
  assert.equal(r.emit.length, 1);
  assert.equal(r.emit[0].key, `rem:water:${MON}:12:00`);
  assert.match(r.emit[0].body, /no need to catch up all at once/);
  assert.equal(run(on, water(["09:00", 200]), at("13:30")).emit.length, 0); // long past: not nagged later
  const done = run(on, water(["09:00", 1100]), at("12:05"));
  assert.equal(done.emit.length, 0);
  assert.ok(done.cancel.includes(`rem:water:${MON}:12:00`));
});

/* ── saved with your day and goals ── */
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir, store, server, base;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-hyd-"));
  store = await openStore({ file: join(dir, "db.json") });
  server = await createApp({ store, root, password: "", secret: "s".repeat(32), ingestToken: "", requireAuth: false });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await store.close(); await rm(dir, { recursive: true, force: true }); });
const call = async (method, path, body) => (await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })).json();

test("drinks merge one by one, survive the day dialog, and settings save with your goals", async () => {
  await Promise.all([
    call("PATCH", `/api/days/${MON}`, { water: { a: { t: "09:00", ml: 250 } } }),
    call("PATCH", `/api/days/${MON}`, { water: { b: { t: "09:01", ml: 500 } } }),
    call("PATCH", `/api/days/${MON}`, { lytes: { l: { t: "10:00", n: 1 } }, dayType: "rest" }),
  ]);
  await call("PATCH", `/api/days/${MON}`, { water: { a: null } });
  await call("PUT", `/api/days/${MON}`, { weight: 170 });
  const m = (await call("GET", "/api/state")).days[MON].manual;
  assert.deepEqual(m.water, { b: { t: "09:01", ml: 500 } });
  assert.deepEqual(m.lytes, { l: { t: "10:00", n: 1 } });
  assert.equal(m.dayType, "rest");
  const goals = (await call("PUT", "/api/goals", { ...DEFAULT_GOALS, hydration: { ...DEFAULT_HYDRATION, targets: { training: 3700, rest: 2800 }, reminders: true } })).goals;
  assert.deepEqual([goals.hydration.targets.training, goals.hydration.reminders], [3700, true]);
  const { hydration, ...older } = DEFAULT_GOALS;
  const kept = (await call("PUT", "/api/goals", { ...older, protein: 155 })).goals;
  assert.equal(kept.hydration.targets.training, 3700);
  assert.equal((await call("PUT", "/api/goals", { ...DEFAULT_GOALS, hydration: null })).goals.hydration, null);
});

test("a drink can be typed in any unit and is stored in ml", async () => {
  const { parseVolume, convText, toMl } = await import("../js/hydration.js");
  const ml = (t, u = "ml") => { const p = parseVolume(t, u); return p && Math.round(p.ml); };
  // a unit in the text wins over the picked one
  assert.equal(ml("16 oz"), 473);
  assert.equal(ml("16oz"), 473);
  assert.equal(ml("16 fl oz"), 473);
  assert.equal(ml("12 ounces"), 355);
  assert.equal(ml("1.5 L"), 1500);
  assert.equal(ml("1,5 l"), 1500);
  assert.equal(ml("0.5 liters"), 500);
  assert.equal(ml("2 cups"), 473);
  assert.equal(ml("1,000 ml"), 1000);
  // a bare number is read in the picked unit
  assert.equal(ml("500"), 500);
  assert.equal(ml("16", "oz"), 473);
  assert.equal(ml("1.5", "l"), 1500);
  assert.equal(ml("2", "cup"), 473);
  assert.equal(parseVolume("16 oz", "l").unit, "oz");
  // nothing readable, nothing logged
  for (const bad of ["", "abc", "2 gallons", "0", "-3", "1.2.3"]) assert.equal(parseVolume(bad, "ml"), null, bad);
  // the conversion line names the units you didn't type
  assert.equal(convText(473.176, "oz"), "= 473 ml");
  assert.equal(convText(1500, "l"), "= 1,500 ml · 50.7 fl oz");
  assert.equal(convText(500, "ml"), "= 16.9 fl oz");
  // the old two-unit calls still work
  assert.equal(Math.round(toMl(8, "oz")), 237);
  assert.equal(toMl(250, "ml"), 250);
});
