// Skincare, hygiene & grooming: what each day needs, what counts toward the
// score (only required items scheduled that day), "every few days", treatment
// cycles, the retinol unlock, edits that leave history alone, and streaks.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { setWeekStart } from "../js/week.js";
import {
  DEFAULT_ROUTINE, DEFAULT_PRODUCTS, SECTION_IDS, walkRoutine, adherence, streaks, summary, unlockProgress,
  cleanRoutine, cleanGroomDay, cleanLook, cleanProduct, withSched, pauseItem, resumeItem, removeItem, moveItem,
  schedText, replacement, usageOf, addDays, currentSched, isOffNow,
} from "../js/grooming.js";
import { resolveDay, cleanManual } from "../js/sources.js";

afterEach(() => setWeekStart(1));

// Mon 12/21/2026 … Sun 12/27/2026
const MON = "2026-12-21";
const R = (items) => ({ v: 1, start: "", items });
const item = (id, sched, extra = {}) => ({ id, section: "am", name: id, detail: "", products: [], sched: [{ from: "", ...sched }], ...extra });
const g = (entries) => ({ groom: entries });
const rowOf = (walk, k, id) => walk.days[k].rows.find((r) => r.id === id);
const allDone = (walk, k) => Object.fromEntries(walk.days[k].rows.filter((r) => r.state === "required").map((r) => [r.id, true]));

test("the weekly schedule: shampoo Wed & Sat, conditioner Mon/Wed/Fri/Sat, retinol Mon & Thu", () => {
  const routine = { ...DEFAULT_ROUTINE, items: DEFAULT_ROUTINE.items.map((x) => (x.id === "retinol" ? { ...x, startOn: MON } : x)) };
  const w = walkRoutine(routine, {}, addDays(MON, 6), { firstKey: MON });
  const on = (id) => Array.from({ length: 7 }, (_, i) => rowOf(w, addDays(MON, i), id).state === "required" ? "Y" : "-").join("");
  //                         MTWTFSS
  assert.equal(on("shampoo"), "--Y--Y-");
  assert.equal(on("conditioner"), "Y-Y-YY-");
  assert.equal(on("retinol"), "Y--Y---");
  // Four sections, in order; optional steps never required.
  assert.deepEqual([...new Set(DEFAULT_ROUTINE.items.map((x) => x.section))], SECTION_IDS);
  for (const id of ["styling", "floss_pm", "chin"]) assert.equal(rowOf(w, MON, id).state, "optional");
  assert.equal(rowOf(w, MON, "spf_re").state, "available"); // sunscreen reapplication: as it applies
  assert.equal(rowOf(w, MON, "whitestrips").state, "unscheduled"); // no treatment cycle started
});

test("only required steps scheduled that day count; skips, optional, paused and unscheduled never lower it", () => {
  const routine = R([
    item("a", { type: "daily" }), item("b", { type: "daily" }), item("c", { type: "daily", optional: true }),
    item("d", { type: "days", days: [3] }), item("e", { type: "daily" }, { off: [{ from: MON, to: "" }] }), item("f", { type: "daily" }),
  ]);
  const days = { [MON]: g({ a: true, f: { skip: "Out of stock" } }) };
  const d = walkRoutine(routine, days, MON).days[MON];
  assert.deepEqual([d.required, d.done, d.skipped], [2, 1, 1]); // a + b; f skipped; c optional; d not Monday; e paused
  assert.equal(rowOf({ days: { [MON]: d } }, MON, "f").reason, "Out of stock");
  assert.equal(rowOf({ days: { [MON]: d } }, MON, "e").state, "off");
  assert.equal(d.complete, false);
  const tue = addDays(MON, 1);
  const w2 = walkRoutine(routine, { ...days, [tue]: g({ a: true, b: true, c: true, f: true }) }, tue);
  assert.equal(w2.days[tue].complete, true);
  assert.equal(w2.days[tue].done, 3); // a, b, f — the optional one done doesn't inflate it
});

test("a day with nothing logged is left out; today only counts what's done", () => {
  const routine = R([item("a", { type: "daily" }), item("b", { type: "daily" })]);
  const today = addDays(MON, 3);
  const days = { [MON]: g({ a: true, b: true }), [addDays(MON, 2)]: g({ a: true }), [today]: g({ a: true }) };
  const w = walkRoutine(routine, days, today);
  const r = adherence(w, MON, today, today);
  // Mon 2/2, Tue not logged, Wed 1/2, Thu (today) 1 done so far
  assert.deepEqual([r.done, r.required, r.logged], [4, 5, 3]);
  assert.equal(r.pct, 0.8);
  assert.equal(r.items.b.pct, 0.5);
  assert.equal(r.sections.am.required, 5);
});

test("every 1–3 days: counts when done after a day, due from the third, a miss each day it's overdue", () => {
  const routine = R([item("shave", { type: "every", min: 1, max: 3 }), item("x", { type: "daily" })]);
  const d = (i) => addDays(MON, i);
  const days = { [d(0)]: g({ shave: true, x: true }), [d(1)]: g({ x: true }), [d(2)]: g({ x: true }), [d(3)]: g({ x: true }), [d(4)]: g({ x: true, shave: true }) };
  const w = walkRoutine(routine, days, d(5));
  const st = (i) => rowOf(w, d(i), "shave");
  assert.deepEqual([st(1).state, st(1).counted], ["available", false]); // could, not due
  assert.deepEqual([st(3).state, st(3).counted, st(3).done], ["required", true, false]); // due on day 3
  assert.equal(st(3).info.dueOn, d(3));
  assert.deepEqual([st(4).state, st(4).counted, st(4).done, st(4).info.overdue], ["required", true, true, 1]);
  assert.equal(st(5).state, "available"); // done yesterday: the clock restarted
  // Done early, inside the window: it counts (and is done).
  const early = walkRoutine(routine, { [d(0)]: g({ shave: true }), [d(2)]: g({ shave: true }) }, d(2));
  assert.deepEqual([rowOf(early, d(2), "shave").counted, early.days[d(2)].done], [true, 1]);
  // Never logged: counted from the routine's first day, so not overdue on day one.
  const fresh = walkRoutine(R([item("brows", { type: "every", min: 14, max: 14 })]), {}, d(0), { firstKey: d(0) });
  assert.equal(rowOf(fresh, d(0), "brows").state, "unscheduled");
  assert.equal(rowOf(fresh, d(0), "brows").info.dueOn, addDays(d(0), 14));
});

test("a treatment cycle: once a day until its treatments are done, a missed day pushes the end back", () => {
  const strips = item("strips", { type: "cycle", treatments: 3 }, { cycles: [{ start: MON, stop: "" }] });
  const d = (i) => addDays(MON, i);
  const days = { [d(0)]: g({ strips: true }), [d(1)]: g({ other: true }), [d(2)]: g({ strips: true }), [d(3)]: g({ strips: true }) };
  const w = walkRoutine(R([strips]), days, d(5));
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => rowOf(w, d(i), "strips").state), ["required", "required", "required", "required", "unscheduled"]);
  assert.deepEqual([rowOf(w, d(3), "strips").info.n, rowOf(w, d(3), "strips").info.of], [3, 3]);
  assert.deepEqual(w.cycles.strips[MON], { done: 3, finishedOn: d(3) });
  // Stopped early: nothing scheduled from the stop.
  const stopped = walkRoutine(R([{ ...strips, cycles: [{ start: MON, stop: d(1) }] }]), days, d(2));
  assert.equal(rowOf(stopped, d(1), "strips").state, "unscheduled");
});

test("retinol waits for 12 of 14 days of complete basic skincare, then follows its days", () => {
  const routine = R([
    item("cleanser", { type: "daily" }, { basic: true }), item("spf", { type: "daily" }, { basic: true }),
    item("retinol", { type: "days", days: [1, 4] }, { unlock: 14 }),
  ]);
  const start = "2026-11-30"; // a Monday
  const days = {};
  for (let i = 0; i < 16; i++) days[addDays(start, i)] = g(i === 3 || i === 9 ? { cleanser: true } : { cleanser: true, spf: true });
  const w = walkRoutine(routine, days, addDays(start, 21));
  // 14 days in, with two slips: unlocked on the next Monday or Thursday.
  assert.equal(rowOf(w, start, "retinol").state, "waiting");
  assert.deepEqual([rowOf(w, start, "retinol").info.have, rowOf(w, start, "retinol").info.need], [0, 12]);
  assert.equal(w.unlockedOn.retinol, "2026-12-14");
  assert.equal(rowOf(w, "2026-12-14", "retinol").state, "required");
  assert.equal(rowOf(w, "2026-12-15", "retinol").state, "unscheduled");
  // Before Dec 10: ten days logged, two of them slips.
  assert.deepEqual(unlockProgress(w, routine.items[2], "2026-12-10"), { have: 8, need: 12, window: 14, unlockedOn: "2026-12-14" });
  // Three slips in the window: still waiting.
  const slips = { ...days, [addDays(start, 5)]: g({ cleanser: true }) };
  assert.equal(walkRoutine(routine, slips, addDays(start, 15)).unlockedOn.retinol, undefined);
  // A start date of your own wins.
  const own = R(routine.items.map((x) => (x.id === "retinol" ? { ...x, startOn: start } : x)));
  assert.equal(rowOf(walkRoutine(own, {}, start, { firstKey: start }), start, "retinol").state, "required");
});

test("edits change things from today on; past days keep the rules they had", () => {
  const a = item("a", { type: "daily" });
  const today = addDays(MON, 7);
  const edited = withSched(a, { type: "days", days: [3] }, today);
  assert.equal(edited.sched.length, 2);
  assert.equal(currentSched(edited).type, "days");
  const days = { [MON]: g({ x: 1 }), [today]: g({ x: 1 }) };
  const w = walkRoutine(R([edited]), days, today);
  assert.equal(rowOf(w, MON, "a").state, "required"); // last Monday: daily
  assert.equal(rowOf(w, today, "a").state, "unscheduled"); // this Monday: Wednesdays only
  // Editing twice the same day replaces that day's entry.
  assert.equal(withSched(edited, { type: "daily" }, today).sched.length, 2);

  // Pause until a date, resume, switch off: earlier days untouched.
  const paused = pauseItem(a, today, addDays(today, 2));
  assert.equal(isOffNow(paused, today), true);
  assert.equal(isOffNow(paused, addDays(today, 3)), false);
  assert.equal(rowOf(walkRoutine(R([paused]), days, today), MON, "a").state, "required");
  const back = resumeItem(paused, addDays(today, 1));
  assert.deepEqual(back.off, [{ from: today, to: today }]);
  assert.equal(resumeItem(pauseItem(a, today), today).off, undefined); // paused and resumed the same day: no trace

  // Removing keeps history; one added today goes completely.
  const routine = R([a, { ...item("new", { type: "daily" }), added: today }]);
  const r1 = removeItem(routine, "a", today);
  assert.equal(r1.items[0].removed, today);
  assert.equal(rowOf(walkRoutine(r1, days, today), MON, "a").state, "required");
  assert.equal(walkRoutine(r1, days, today).days[today].rows.some((r) => r.id === "a"), false);
  assert.deepEqual(removeItem(routine, "new", today).items.map((x) => x.id), ["a"]);
  // Reorder within a section.
  assert.deepEqual(moveItem(routine, "new", -1, today).items.map((x) => x.id), ["new", "a"]);
  assert.deepEqual(moveItem(routine, "a", -1, today).items.map((x) => x.id), ["a", "new"]); // already first
});

test("streaks: complete days in a row; a day not logged pauses (three end it); today only adds", () => {
  const routine = R([item("a", { type: "daily" }), item("b", { type: "daily" })]);
  const d = (i) => addDays(MON, i);
  const full = g({ a: true, b: true }), half = g({ a: true });
  const days = { [d(0)]: full, [d(1)]: full, [d(2)]: half, [d(3)]: full, [d(4)]: full, [d(6)]: full, [d(7)]: half };
  const w = walkRoutine(routine, days, d(7));
  assert.deepEqual(streaks(w, d(7)), { current: 3, best: 3 }); // d3, d4, (d5 gap), d6 — today unfinished doesn't break
  const w2 = walkRoutine(routine, { ...days, [d(7)]: full }, d(7));
  assert.deepEqual(streaks(w2, d(7)), { current: 4, best: 4 });
  // Skipped everything: neither adds nor breaks.
  const w3 = walkRoutine(routine, { [d(0)]: full, [d(1)]: g({ a: { skip: "" }, b: { skip: "Travel" } }), [d(2)]: full }, d(2));
  assert.deepEqual(streaks(w3, d(2)), { current: 2, best: 2 });
});

test("summary: today, this week from your first day, this month", () => {
  const routine = R([item("a", { type: "daily" })]);
  const days = { "2026-12-20": g({ a: true }), [MON]: g({ a: true }), "2026-12-22": g({ b: true }) };
  const w = walkRoutine(routine, days, "2026-12-23");
  const s = summary(w, "2026-12-23");
  assert.deepEqual([s.week.done, s.week.required], [1, 2]); // Mon + Tue; Sunday was last week
  assert.deepEqual([s.month.done, s.month.required], [2, 3]);
  setWeekStart(0);
  assert.deepEqual([summary(w, "2026-12-23").week.done, summary(w, "2026-12-23").week.required], [2, 3]);
});

test("cleaning: routines, a day's entries, notes and products", () => {
  const r = cleanRoutine({ start: "2026-12-01", items: [
    { id: "ok", section: "pm", name: "  Serum ", sched: [{ type: "days", days: [4, 1, 1, 9] }], products: ["p_x", "bad id!"], basic: true, unlock: 14 },
    { id: "ok", section: "pm", name: "Duplicate", sched: [{ type: "daily" }] },
    { id: "nosched", section: "am", name: "X", sched: [{ type: "weekly" }] },
    { id: "nosection", section: "noon", name: "X", sched: [{ type: "daily" }] },
    { id: "every", section: "am", name: "Shave", sched: [{ type: "every", min: 3, max: 1 }] },
  ] });
  assert.deepEqual(r.items.map((x) => x.id), ["ok", "every"]);
  assert.deepEqual(r.items[0].sched, [{ from: "", type: "days", days: [1, 4] }]);
  assert.deepEqual([r.items[0].name, r.items[0].products, r.items[0].unlock], ["Serum", ["p_x"], 14]);
  assert.deepEqual(r.items[1].sched[0], { from: "", type: "every", min: 3, max: 3 });
  assert.equal(cleanRoutine({ items: "no" }), null);
  assert.deepEqual(cleanRoutine(DEFAULT_ROUTINE).items.length, DEFAULT_ROUTINE.items.length); // the defaults survive cleaning
  assert.deepEqual(cleanGroomDay({ a: true, b: { skip: " Ran out " }, c: { times: ["14:05", "nope", "09:00", "09:00"] }, d: false, "bad id": true }),
    { a: true, b: { skip: "Ran out" }, c: { times: ["09:00", "14:05"] } });
  assert.equal(cleanGroomDay({}), null);
  assert.deepEqual(cleanLook({ skin: " smoother ", junk: "x", hair: "" }), { skin: "smoother" });
  const p = cleanProduct({ name: "Cleanser", brand: "BASED", category: "face", price: "18.499", purchased: "2026-12-01", replaceEvery: "60", archived: "yes" });
  assert.deepEqual([p.price, p.replaceEvery, p.archived, p.category], [18.5, 60, undefined, "face"]);
  assert.equal(cleanProduct({ name: "" }), null);
  assert.equal(cleanProduct({ name: "X", category: "kitchen" }).category, "face");
  for (const x of DEFAULT_PRODUCTS) assert.ok(cleanProduct(x), x.id);
  // Every product a default step uses exists.
  const ids = new Set(DEFAULT_PRODUCTS.map((x) => x.id));
  for (const x of DEFAULT_ROUTINE.items) for (const pid of x.products) assert.ok(ids.has(pid), `${x.id} → ${pid}`);
});

test("a day's checklist is stored with what you logged and reaches the page", () => {
  const manual = cleanManual({ kcal: 2000, groom: { brush_am: true, spf: { skip: "Rainy, indoors" } }, look: { skin: "Less dry" } });
  assert.deepEqual(manual.groom, { brush_am: true, spf: { skip: "Rainy, indoors" } });
  const day = resolveDay({ manual, apple: {} }, MON);
  assert.deepEqual(day.groom, manual.groom);
  assert.deepEqual(day.look, { skin: "Less dry" });
  assert.equal(resolveDay({ manual: { kcal: 1 }, apple: {} }, MON).groom, null);
});

test("words and products: schedules, replacements, how often a product is used", () => {
  assert.equal(schedText({ type: "days", days: [3, 6] }), "Wed, Sat");
  assert.equal(schedText({ type: "every", min: 1, max: 3 }), "Every 1–3 days");
  assert.equal(schedText({ type: "every", min: 14, max: 14 }), "Every 14 days");
  assert.equal(schedText({ type: "cycle", treatments: 20 }), "Treatment cycle · 20 days");
  const brush = { id: "p_toothbrush", replaceEvery: 90, replacedOn: "2026-10-01" };
  assert.deepEqual(replacement(brush, "2026-12-27"), { due: "2026-12-30", left: 3, state: "soon" });
  assert.equal(replacement({ id: "x" }, "2026-12-27"), null);
  assert.equal(replacement({ id: "x", replaceOn: "2026-12-01" }, "2026-12-27").state, "due");
  assert.equal(usageOf({ id: "p_toothbrush" }, DEFAULT_ROUTINE, MON), "2× a day");
  assert.equal(usageOf({ id: "p_shampoo" }, DEFAULT_ROUTINE, MON), "Wed, Sat");
  assert.equal(usageOf({ id: "p_x", usage: "Weekly" }, DEFAULT_ROUTINE, MON), "Weekly");
});
