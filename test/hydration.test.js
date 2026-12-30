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
  DEFAULT_HYDRATION, checkpointAmounts, hydrationOf, cleanHydration, cleanWaterDay, cleanLytesDay, dayTypeOf, hydrationDay, hydrationStats, intakeOf, volText, toMl, MAX_ML_PER_HOUR, fluidOf, DRINK_PCT,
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
  // stored as shares of the target; at the default targets they come to these amounts
  assert.deepEqual(checkpointAmounts(h.checkpoints.training, 3500).map((p) => [p.at, p.amount]), [["10:30", 500], ["12:00", 1000], ["14:00", 1500], ["16:35", 2500], ["19:00", 3000], ["22:00", 3500]]);
  assert.deepEqual(checkpointAmounts(h.checkpoints.rest, 2750).map((p) => p.amount), [500, 1000, 1250, 1750, 2250, 2750]);
  assert.deepEqual(hydrationDay({}, DEFAULT_GOALS, TUE).points.map((p) => p.amount), [500, 1000, 1250, 1750, 2250, 2750]);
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
  const pts = sortPoints(checkpointAmounts(DEFAULT_HYDRATION.checkpoints.training, 3500));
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
  // older settings stored ml: read as shares of the target they were saved with, so the amounts stay
  assert.deepEqual(h.checkpoints.training, [{ at: "09:00", pct: 7.5 }, { at: "12:00", pct: 22.5 }]);
  assert.deepEqual(checkpointAmounts(h.checkpoints.training, 4000).map((p) => p.amount), [300, 900]);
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

test("checkpoints follow the target: lower it and every checkpoint comes down with it", () => {
  const low = { ...g, hydration: { ...DEFAULT_HYDRATION, targets: { training: 2000, rest: 1500 } } };
  const train = hydrationDay({}, low, MON).points.map((p) => p.amount);
  assert.deepEqual(train, [275, 575, 850, 1425, 1725, 2000]); // same shape, ends at the new target
  assert.deepEqual(hydrationDay({}, low, TUE).points.map((p) => p.amount), [275, 550, 675, 950, 1225, 1500]);
  const high = { ...g, hydration: { ...DEFAULT_HYDRATION, targets: { training: 4200, rest: 2750 } } };
  assert.equal(hydrationDay({}, high, MON).points.at(-1).amount, 4200);
  // settings saved before, with the target lowered but the old ml checkpoints left: they now end at the target
  const legacy = { ...g, hydration: { targets: { training: 2500, rest: 2750 }, checkpoints: {
    training: [["10:30", 500], ["12:00", 1000], ["14:00", 1500], ["16:35", 2500], ["19:00", 3000], ["22:00", 3500]].map(([at, amount]) => ({ at, amount })),
    rest: [{ at: "12:00", amount: 1000 }, { at: "20:00", amount: 2500 }] } } };
  assert.deepEqual(hydrationDay({}, legacy, MON).points.map((p) => p.amount), [350, 725, 1075, 1775, 2150, 2500]);
  // ones that fit inside their target keep their amounts exactly
  assert.deepEqual(hydrationDay({}, legacy, TUE).points.map((p) => p.amount), [1000, 2500]);
  // the settings form shows shares to one decimal; saving them back gives the same amounts
  const shown = DEFAULT_HYDRATION.checkpoints.training.map((p) => ({ at: p.at, pct: Math.round(p.pct * 10) / 10 }));
  assert.deepEqual(checkpointAmounts(shown, 3500).map((p) => p.amount), [500, 1000, 1500, 2500, 3000, 3500]);
  const shownRest = DEFAULT_HYDRATION.checkpoints.rest.map((p) => ({ at: p.at, pct: Math.round(p.pct * 10) / 10 }));
  assert.deepEqual(checkpointAmounts(shownRest, 2750).map((p) => p.amount), [500, 1000, 1250, 1750, 2250, 2750]);
});

// ── other drinks (Coke Zero, Diet Coke…) ─────────────────────────────────

const sodaDay = { water: {
  a: { t: "09:00", ml: 1000 },
  b: { t: "13:00", ml: 355, drink: "cokezero", name: "Coke Zero" },
  c: { t: "16:00", ml: 355, drink: "dietcoke", name: "Diet Coke" },
} };

test("other drinks: their own line in the day, counted at their share, with estimated caffeine", () => {
  const h = hydrationOf(DEFAULT_GOALS);
  assert.deepEqual(h.drinks.map((x) => [x.id, x.ml, x.pct, x.caffeine]), [["cokezero", 355, 100, 34], ["dietcoke", 355, 100, 46]]);
  assert.equal(DRINK_PCT, 100);
  const d = hydrationDay(sodaDay, DEFAULT_GOALS, TUE);
  assert.deepEqual([d.current, d.plain, d.drinks.ml, d.drinks.counted, d.drinks.caffeine], [1710, 1000, 710, 710, 80]);
  assert.deepEqual(d.drinks.list.map((x) => [x.name, x.ml, x.n]), [["Coke Zero", 355, 1], ["Diet Coke", 355, 1]]);
  assert.equal(intakeOf(sodaDay), 1710); // without settings: the default shares
  // water alone: nothing about drinks, and the old total
  const plain = hydrationDay(water(["09:00", 500]), DEFAULT_GOALS, TUE);
  assert.deepEqual([plain.current, plain.plain, plain.drinks.ml, plain.drinks.caffeine], [500, 500, 0, null]);
  assert.equal(fluidOf({}, DEFAULT_GOALS).logged, false);
  assert.equal(intakeOf({}, DEFAULT_GOALS), null); // missing is not zero
});

test("other drinks: a lower share counts less without touching the entries; a removed drink keeps its name", () => {
  const half = { ...DEFAULT_GOALS, hydration: { ...DEFAULT_HYDRATION, drinks: [{ id: "cokezero", name: "Coke Zero", ml: 355, pct: 50, caffeine: 34 }] } };
  const d = hydrationDay(sodaDay, half, TUE);
  // Diet Coke is no longer in settings: it reads by the name it was logged with and counts at the default share
  assert.deepEqual(d.drinks.list.map((x) => [x.name, x.pct, x.counted]), [["Coke Zero", 50, 177.5], ["Diet Coke", 100, 355]]);
  assert.deepEqual([d.drinks.ml, d.drinks.counted, d.current, d.drinks.caffeine], [710, 533, 1533, 34]);
  assert.deepEqual(sodaDay.water.b, { t: "13:00", ml: 355, drink: "cokezero", name: "Coke Zero" }); // the fact stays as logged
  // 0% tracks a drink without counting it
  const none = { ...DEFAULT_GOALS, hydration: { ...DEFAULT_HYDRATION, drinks: [{ id: "cokezero", name: "Coke Zero", ml: 355, pct: 0 }, { id: "dietcoke", name: "Diet Coke", ml: 355, pct: 0 }] } };
  assert.deepEqual([hydrationDay(sodaDay, none, TUE).current, hydrationDay(sodaDay, none, TUE).drinks.ml], [1000, 710]);
});

test("other drinks: settings and entries are checked; a share never goes above 100%", () => {
  const c = cleanHydration({ drinks: [
    { id: "x", name: " Diet Pepsi ", ml: "355.4", pct: 150, caffeine: "35" },
    { id: "y", name: "Seltzer", ml: 355, pct: -10 },
    { id: "z", name: "Tea", ml: 250, pct: "" },
    { id: "x", name: "Duplicate", ml: 355 },
    { id: "bad id", name: "Nope", ml: 355 }, { id: "q", name: "", ml: 355 }, { id: "r", name: "Tiny", ml: 5 },
  ] });
  assert.deepEqual(c.drinks, [
    { id: "x", name: "Diet Pepsi", ml: 355, pct: 100, caffeine: 35 },
    { id: "y", name: "Seltzer", ml: 355, pct: 0 },
    { id: "z", name: "Tea", ml: 250, pct: 100 },
  ]);
  assert.deepEqual(cleanHydration({ drinks: [] }).drinks, []); // you removed them all: none come back
  assert.deepEqual(cleanHydration({}).drinks.map((x) => x.id), ["cokezero", "dietcoke"]); // older settings: the defaults
  assert.deepEqual(cleanWaterDay({
    a: { t: "09:00", ml: 355, drink: "cokezero", name: " Coke Zero " },
    b: { t: "10:00", ml: 250, drink: "not ok!", name: "x" },
    c: { t: "11:00", ml: 250, name: "no drink, no name" },
  }), { a: { t: "09:00", ml: 355, drink: "cokezero", name: "Coke Zero" }, b: { t: "10:00", ml: 250 }, c: { t: "11:00", ml: 250 } });
});

test("other drinks: week stats count them at their share and add up what was drunk, today included", () => {
  const days = {
    [MON]: { water: { a: { t: "09:00", ml: 3500 }, b: { t: "12:00", ml: 355, drink: "dietcoke", name: "Diet Coke" } } },
    [TUE]: water(["09:00", 2750]),
    "2026-12-23": { water: { c: { t: "09:00", ml: 591, drink: "cokezero", name: "Coke Zero" } } }, // today, still going
  };
  const s = hydrationStats(days, g, MON, "2026-12-23", "2026-12-23");
  // the average leaves out today until it reaches its target; the drink totals don't (they're sums)
  assert.equal(s.logged, 2);
  assert.equal(s.avg, (3855 + 2750) / 2);
  assert.deepEqual([s.drinksMl, s.drinksCounted, s.drinksDays, s.caffeine], [946, 946, 2, 103]);
  const s2 = hydrationStats({ [TUE]: water(["09:00", 2750]) }, g, MON, TUE, "2026-12-23");
  assert.deepEqual([s2.drinksMl, s2.drinksDays, s2.caffeine], [0, 0, null]);
});

test("other drinks go through the server like water: one by one, kept by the day dialog", async () => {
  const k = "2026-12-24";
  await call("PATCH", `/api/days/${k}`, { water: { s1: { t: "13:00", ml: 355, drink: "cokezero", name: "Coke Zero" } } });
  await call("PATCH", `/api/days/${k}`, { water: { w1: { t: "09:00", ml: 500 } } });
  await call("PUT", `/api/days/${k}`, { weight: 171 });
  const m = (await call("GET", "/api/state")).days[k].manual;
  assert.deepEqual(m.water, { s1: { t: "13:00", ml: 355, drink: "cokezero", name: "Coke Zero" }, w1: { t: "09:00", ml: 500 } });
  // changed back to water: the drink goes with it
  await call("PATCH", `/api/days/${k}`, { water: { s1: { t: "13:00", ml: 355 } } });
  assert.deepEqual((await call("GET", "/api/state")).days[k].manual.water.s1, { t: "13:00", ml: 355 });
  const goals = (await call("PUT", "/api/goals", { ...DEFAULT_GOALS, hydration: { ...DEFAULT_HYDRATION, drinks: [{ id: "cokezero", name: "Coke Zero", ml: 355, pct: 80, caffeine: 34 }] } })).goals;
  assert.deepEqual(goals.hydration.drinks, [{ id: "cokezero", name: "Coke Zero", ml: 355, pct: 80, caffeine: 34 }]);
});
