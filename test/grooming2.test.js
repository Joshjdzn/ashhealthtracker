// Grooming, version 2: overnight care and scheduled maintenance scored on their own, conditional steps (aftershave on
// shaving days, cleaning a tool after using it), the styling picker, skipped vs didn't apply, weekly grooming on
// Sundays, and the one-time upgrade of a saved routine and product list that keeps every past day as it was.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { setWeekStart } from "../js/week.js";
import {
  DEFAULT_ROUTINE, DEFAULT_PRODUCTS, LEGACY_ITEMS, SECTION_IDS, ROUTINE_V, walkRoutine, adherence, streaks, summary,
  cleanRoutine, cleanGroomDay, cleanProduct, cleanItem, schedText, usageOf, lastUsed, addDays, currentSched, sectionAt,
  upgradeRoutine, upgradeProducts, legacyRoutine, pickable, pauseItem,
} from "../js/grooming.js";

afterEach(() => setWeekStart(1));

const MON = "2026-12-21"; // a Monday
const SUN = "2026-12-27";
const d = (i, from = MON) => addDays(from, i);
const g = (entries) => ({ groom: entries });
const R = (items, v = ROUTINE_V) => ({ v, start: "", items });
const item = (id, sched, extra = {}) => ({ id, section: "am", name: id, detail: "", products: [], sched: [{ from: "", ...sched }], ...extra });
const rowOf = (walk, k, id) => walk.days[k].rows.find((r) => r.id === id);
const byId = (routine, id) => routine.items.find((x) => x.id === id);

test("the new routine: overnight care and maintenance are their own sections, in the order you gave", () => {
  assert.deepEqual([...new Set(DEFAULT_ROUTINE.items.map((x) => x.section))], SECTION_IDS);
  const ids = (sec) => DEFAULT_ROUTINE.items.filter((x) => x.section === sec).map((x) => x.id);
  assert.deepEqual(ids("post"), ["aftershave", "undereye", "moist_am", "spf", "spf_re", "lip_spf", "aveeno", "deodorant", "styling", "mist"]);
  assert.deepEqual(ids("night"), ["retainer", "retainer_clean"]);
  assert.ok(ids("maint").includes("brows") && !ids("post").includes("brows"));
  // One shaving step (in the shower), no duplicate in maintenance.
  assert.equal(DEFAULT_ROUTINE.items.filter((x) => /shav/i.test(x.name) && x.sched[0].type === "every").length, 1);
  const routine = { ...DEFAULT_ROUTINE, items: DEFAULT_ROUTINE.items.map((x) => (x.id === "retinol" ? { ...x, startOn: MON } : x)) };
  const w = walkRoutine(routine, {}, d(6), { firstKey: MON });
  const on = (id) => Array.from({ length: 7 }, (_, i) => (rowOf(w, d(i), id).state === "required" ? "Y" : "-")).join("");
  //                          MTWTFSS
  assert.equal(on("scrubber"), "--Y--Y-");
  assert.equal(on("washcloth"), "Y--Y---");
  assert.equal(on("conditioner"), "Y-Y-YY-");
  assert.equal(on("deodorant"), "YYYYYYY");
  assert.equal(on("retainer"), "YYYYYYY");
  for (const id of ["styling", "mist", "floss_pm", "chin"]) assert.equal(rowOf(w, MON, id).state, "optional");
  assert.equal(rowOf(w, MON, "aftershave").state, "unscheduled"); // not a shaving day
  assert.equal(rowOf(w, MON, "whitestrips").state, "unscheduled"); // treatment cycles unchanged: none started
  // Aussie stays the only scheduled conditioner; the BASED one is a backup product no step uses.
  assert.equal(DEFAULT_PRODUCTS.find((p) => p.id === "p_basedcond").status, "backup");
  assert.ok(!DEFAULT_ROUTINE.items.some((x) => x.products.includes("p_basedcond")));
  assert.equal(DEFAULT_PRODUCTS.find((p) => p.id === "p_revival").status, "paused");
});

test("conditional steps: aftershave only on days you shave; cleaning a tool only after using it", () => {
  const w = walkRoutine(DEFAULT_ROUTINE, { [MON]: g({ shave: true, trim_pits: true }), [d(1)]: g({ brush_am: true }) }, d(1));
  assert.equal(rowOf(w, MON, "aftershave").state, "required");
  assert.equal(rowOf(w, MON, "clean_groomer").state, "required");
  assert.equal(rowOf(w, d(1), "aftershave").state, "unscheduled");
  assert.deepEqual(rowOf(w, d(1), "aftershave").info.when, ["shave"]);
  assert.equal(rowOf(w, d(1), "clean_groomer").state, "unscheduled");
  // The washcloth on a shaving day is still due (it's a body step); the page warns about freshly shaved skin.
  assert.equal(byId(DEFAULT_ROUTINE, "washcloth").avoidAfter, "shave");
});

test("the headline score is daily care; maintenance and overnight are scored on their own", () => {
  const routine = R([
    item("a", { type: "daily" }), item("b", { type: "daily" }),
    item("ret", { type: "daily" }, { section: "night", span: true }),
    item("nails", { type: "every", min: 7, max: 7 }, { section: "maint", added: MON }),
    item("cosm", { type: "every", min: 7, max: 7, optional: true }, { section: "maint", added: MON }),
  ]);
  const days = { [MON]: g({ a: true, b: true }), [d(7)]: g({ a: true, b: true, ret: { start: "22:30" } }) };
  const w = walkRoutine(routine, days, d(8));
  const due = w.days[d(7)];
  assert.deepEqual([due.required, due.done, due.complete], [2, 2, true]); // nails due and not done: not in the headline
  assert.deepEqual(due.groups.maint, { required: 1, done: 0 });
  assert.deepEqual(due.groups.night, { required: 1, done: 1 }); // put in at bedtime counts for that night
  assert.deepEqual(w.days[MON].groups.night, { required: 1, done: 0 });
  // Overdue maintenance counts once (the day it fell due), not every day it waits.
  const d8 = w.days[d(8)];
  assert.equal(rowOf(w, d(8), "nails").state, "required");
  assert.equal(rowOf(w, d(8), "nails").counted, false);
  assert.equal(d8.groups.maint.required, 0);
  // Optional cosmetic grooming never counts.
  assert.equal(rowOf(w, d(7), "cosm").state, "optional");
  const s = summary(w, d(8));
  assert.equal(s.groups.maint.pct, 0);
  assert.equal(s.groups.daily.pct, 1);
});

test("overnight care: tonight's retainer never lowers today's score; finishing it the next morning stays with that night", () => {
  const routine = R([item("a", { type: "daily" }), item("ret", { type: "daily" }, { section: "night", span: true })]);
  // Evening: put in. Next morning: taken out — saved on the night it started.
  const days = { [MON]: g({ a: true, ret: { start: "22:40", end: "07:05" } }), [d(1)]: g({ a: true }) };
  const w = walkRoutine(routine, days, d(1));
  assert.equal(rowOf(w, MON, "ret").done, true);
  assert.deepEqual([rowOf(w, MON, "ret").start, rowOf(w, MON, "ret").end], ["22:40", "07:05"]);
  assert.equal(w.days[d(1)].complete, true); // today: daily care done, tonight still ahead
  const night = adherence(w, MON, d(1), d(1), "night");
  assert.deepEqual([night.done, night.required], [1, 1]); // today's night isn't counted until it's done
});

test("skipped on purpose counts as not done; didn't apply (and older skips) are left out", () => {
  const routine = R([item("a", { type: "daily" }), item("b", { type: "daily" })]);
  const days = {
    [MON]: g({ a: true, b: { skip: "Ran out", missed: true } }),
    [d(1)]: g({ a: true, b: { skip: "Indoors", na: true } }),
    [d(2)]: g({ a: true, b: { skip: "Travelling" } }), // saved before the choice existed: left out, as it always was
    [d(3)]: g({ a: true, b: { skip: "", missed: true } }), // today, skipped on purpose: counts already
  };
  const w = walkRoutine(routine, days, d(3));
  assert.deepEqual([w.days[MON].required, w.days[MON].done, w.days[MON].complete], [2, 1, false]);
  assert.deepEqual([w.days[d(1)].required, w.days[d(1)].done, w.days[d(1)].complete], [1, 1, true]);
  assert.deepEqual([w.days[d(2)].required, w.days[d(2)].complete], [1, true]);
  const a = adherence(w, MON, d(3), d(3));
  assert.deepEqual([a.done, a.required], [4, 6]); // Mon 1/2 · Tue 1/1 · Wed 1/1 · today 1/2 (the skip counts already)
  assert.equal(streaks(w, d(3)).current, 2); // Tue and Wed; Monday's skip broke it
});

test("weekly grooming lands on Sundays and stays there", () => {
  const nails = item("nails", { type: "every", min: 7, max: 7, day: 0 }, { section: "maint" });
  const at = (days, k) => rowOf(walkRoutine(R([nails]), days, k), k, "nails").info;
  assert.equal(at({ [SUN]: g({ nails: true }) }, d(1, SUN)).dueOn, d(7, SUN)); // done Sunday: next Sunday
  assert.equal(at({ [d(1, SUN)]: g({ nails: true }) }, d(2, SUN)).dueOn, d(7, SUN)); // done Monday: back to Sunday
  assert.equal(at({ [d(4, SUN)]: g({ nails: true }) }, d(5, SUN)).dueOn, d(14, SUN)); // done Thursday: the Sunday after next is nearer 7 days on
  const brows = item("brows", { type: "every", min: 14, max: 14, day: 0 }, { section: "maint" });
  const wed = d(3, SUN);
  assert.equal(rowOf(walkRoutine(R([brows]), { [wed]: g({ brows: true }) }, d(1, wed)), d(1, wed), "brows").info.dueOn, d(14, SUN));
  assert.equal(schedText(currentSched(nails)), "Every 7 days on Sundays");
});

test("moving a step to another section remembers where it was, so past days score as they did", () => {
  const brows = item("brows", { type: "every", min: 14, max: 14 }, { section: "maint", was: [{ to: d(14), section: "post" }] });
  assert.equal(sectionAt(brows, MON), "post");
  assert.equal(sectionAt(brows, d(14)), "maint");
  const w = walkRoutine(R([item("a", { type: "daily" }), brows]), { [MON]: g({ a: true }), [d(14)]: g({ a: true }) }, d(28));
  assert.equal(rowOf(w, MON, "brows").group, "daily");
  assert.equal(rowOf(w, d(14), "brows").group, "maint");
  assert.equal(rowOf(w, d(14), "brows").state, "required"); // due on day 14, and in maintenance now
  assert.deepEqual([w.days[d(14)].required, w.days[d(14)].groups.maint.required], [1, 1]);
});

test("cleaning the new shapes: picks, bedtime times, skip kinds, step fields, product fields", () => {
  assert.deepEqual(cleanGroomDay({
    styling: { used: ["p_clay", "p_clay", "bad id", "p_pomade"] }, ret: { start: "22:40", end: "7:05" }, ret2: { end: "07:05" },
    a: { skip: "x", missed: true }, b: { skip: "y", na: true, missed: false }, c: { used: [] }, e: { start: "nope" },
  }), { styling: { used: ["p_clay", "p_pomade"] }, ret: { start: "22:40" }, ret2: { end: "07:05" }, a: { skip: "x", missed: true }, b: { skip: "y", na: true } });
  const x = cleanItem({ id: "aft", section: "post", name: "Aftershave", sched: [{ type: "every", min: 7, max: 7, day: 9 }], when: ["shave", "aft", "bad id"],
    avoidAfter: "shave", pick: true, span: "yes", was: [{ to: "2026-12-01", section: "pm" }, { to: "bad", section: "am" }, { to: "2026-11-01", section: "noon" }] });
  assert.deepEqual([x.when, x.avoidAfter, x.pick, x.span, x.was, x.sched[0].day], [["shave"], "shave", true, undefined, [{ to: "2026-12-01", section: "pm" }], undefined]);
  assert.equal(cleanItem({ id: "n", section: "night", name: "Retainer", sched: [{ type: "daily" }], span: true }).span, true);
  assert.equal(cleanRoutine({ v: 2, items: [] }).v, 2);
  assert.equal(cleanRoutine({ items: [] }).v, 1);
  const p = cleanProduct({ name: "Clay", brand: "BASED", category: "style", status: "optional", purpose: " Matte ", directions: "Pea-sized", low: true });
  assert.deepEqual([p.category, p.status, p.purpose, p.directions, p.low], ["style", "optional", "Matte", "Pea-sized", true]);
  assert.equal(cleanProduct({ name: "X", status: "active" }).status, undefined); // active is the default
  assert.equal(cleanProduct({ name: "X", status: "gone" }).status, undefined);
  assert.equal(pickable({ status: "backup" }), false);
  assert.equal(pickable({ status: "optional" }), true);
  assert.equal(pickable({ archived: true }), false);
});

test("the styling picker records what you used without touching the score; last used comes from your checklists", () => {
  const days = { [MON]: g({ styling: { used: ["p_clay"] }, brush_am: true }), [d(1)]: g({ styling: true, brush_am: true }) };
  const w = walkRoutine(DEFAULT_ROUTINE, days, d(1));
  assert.equal(rowOf(w, MON, "styling").state, "optional");
  assert.equal(rowOf(w, MON, "styling").counted, false);
  assert.equal(lastUsed({ id: "p_clay" }, DEFAULT_ROUTINE, days, d(1)), MON);
  assert.equal(lastUsed({ id: "p_pomade" }, DEFAULT_ROUTINE, days, d(1)), null); // "used something" on Tuesday says nothing about pomade
  assert.equal(lastUsed({ id: "p_toothbrush" }, DEFAULT_ROUTINE, days, d(1)), d(1));
  assert.equal(usageOf({ id: "p_clay" }, DEFAULT_ROUTINE, MON), "When you pick it");
  assert.equal(usageOf({ id: "p_aftershave" }, DEFAULT_ROUTINE, MON), "When it applies");
  assert.equal(usageOf({ id: "p_scrubber" }, DEFAULT_ROUTINE, MON), "Wed, Sat · After each use");
});

/* ── the upgrade ── */

const TODAY = "2027-01-02"; // a Saturday
/** A month of the first version's routine, logged. */
function history() {
  const days = {};
  for (let i = 0; i < 30; i++) {
    const k = addDays("2026-12-01", i);
    const e = { floss_am: true, brush_am: true, cleanser_am: true, spf: true, moist_am: true, brush_pm: true, styling: true };
    if (i % 3 === 0) e.shave = true;
    if (i === 20) e.brows = true;
    if (i === 10) e.moist_pm = { skip: "Ran out" };
    days[k] = g(e);
  }
  return days;
}

test("upgrading a saved first-version routine: new steps from today, past days scored exactly as before", () => {
  const days = history();
  const v1 = cleanRoutine(legacyRoutine("2026-12-01"));
  const v2 = upgradeRoutine(v1, TODAY);
  assert.equal(v2.v, 2);
  assert.equal(cleanRoutine(v2).items.length, v2.items.length); // survives cleaning
  const before = walkRoutine(v1, days, addDays(TODAY, -1));
  const after = walkRoutine(v2, days, addDays(TODAY, -1));
  for (const k of Object.keys(before.days)) {
    const [a, b] = [before.days[k], after.days[k]];
    assert.deepEqual([b.required, b.done, b.complete, b.skipped], [a.required, a.done, a.complete, a.skipped], k);
  }
  assert.deepEqual(streaks(after, addDays(TODAY, -1)), streaks(before, addDays(TODAY, -1)));
  // New steps exist from today only; brows moved to maintenance and remembers it was after the shower.
  assert.equal(byId(v2, "deodorant").added, TODAY);
  assert.equal(after.days["2026-12-15"].rows.some((r) => r.id === "deodorant"), false);
  assert.deepEqual([byId(v2, "brows").section, byId(v2, "brows").was], ["maint", [{ to: TODAY, section: "post" }]]);
  assert.equal(byId(v2, "brows").sched.at(-1).day, 0);
  assert.equal(byId(v2, "brows").sched.at(-1).from, TODAY);
  // The picker replaces the old styling checkbox, keeping its id (and so its history).
  assert.deepEqual([byId(v2, "styling").pick, byId(v2, "styling").name], [true, "Hair styling & treatment"]);
  assert.ok(byId(v2, "styling").products.includes("p_clay"));
  // Untouched sections take the new order.
  assert.deepEqual(v2.items.filter((x) => x.section === "post" && !x.removed).map((x) => x.id),
    ["aftershave", "undereye", "moist_am", "spf", "spf_re", "lip_spf", "aveeno", "deodorant", "styling", "mist"]);
  // Once is enough: a second run changes nothing.
  assert.equal(upgradeRoutine(v2, addDays(TODAY, 3)), v2);
});

test("the upgrade keeps your own edits, pauses and order, and doesn't add a second copy of a step you made", () => {
  const base = cleanRoutine(legacyRoutine("2026-12-01"));
  const mine = {
    ...base,
    items: [
      ...base.items.map((x) => {
        if (x.id === "shampoo") return { ...x, sched: [...x.sched, { from: "2026-12-10", type: "days", days: [2, 5] }] }; // your schedule
        if (x.id === "retinol") return { ...pauseItem(x, "2026-12-20"), detail: "My own note" };
        if (x.id === "chin") return { ...x, removed: "2026-12-05" };
        return x;
      }),
      { id: "retainer_x1", section: "pm", name: "Retainer in", detail: "", products: [], sched: [{ from: "2026-12-12", type: "daily" }], added: "2026-12-12" },
    ],
  };
  // You'd moved the tongue cleaner first in the morning: that section keeps your order.
  const am = mine.items.filter((x) => x.section === "am");
  mine.items = [am[3], am[0], am[1], am[2], ...mine.items.filter((x) => x.section !== "am")];
  const v2 = upgradeRoutine(cleanRoutine(mine), TODAY);
  assert.deepEqual(currentSched(byId(v2, "shampoo")).days, [2, 5]);
  assert.equal(byId(v2, "retinol").detail, "My own note");
  assert.deepEqual(byId(v2, "retinol").off, [{ from: "2026-12-20", to: "" }]); // still paused
  assert.equal(byId(v2, "chin").removed, "2026-12-05"); // its history stays with it…
  assert.deepEqual([byId(v2, "chin_2").added, byId(v2, "chin_2").section], [TODAY, "pm"]); // …and it's back from today
  // Your retainer step plays the new one: moved to overnight care, no duplicate, its history kept.
  assert.equal(v2.items.filter((x) => /retainer/i.test(x.name) && !/clean/i.test(x.name)).length, 1);
  assert.deepEqual([byId(v2, "retainer_x1").section, byId(v2, "retainer_x1").span, byId(v2, "retainer_x1").added], ["night", true, "2026-12-12"]);
  assert.deepEqual(byId(v2, "retainer_x1").was, [{ to: TODAY, section: "pm" }]);
  assert.equal(byId(v2, "retainer"), undefined);
  assert.deepEqual(v2.items.filter((x) => x.section === "am").map((x) => x.id), ["tongue", "floss_am", "mouthwash", "brush_am"]);
});

test("conditions follow the step that plays them when yours has another id", () => {
  const base = cleanRoutine(legacyRoutine("2026-12-01"));
  const v2 = upgradeRoutine({ ...base, items: base.items.map((x) => (x.id === "shave" ? { ...x, removed: "2026-12-20" } : x)) }, TODAY);
  assert.deepEqual(byId(v2, "aftershave").when, ["shave_2"]);
  assert.equal(byId(v2, "washcloth").avoidAfter, "shave_2");
});

test("upgrading products: new ones added, blanks filled, your words and deletions respected, no duplicates", () => {
  const mine = DEFAULT_PRODUCTS.filter((p) => ["p_cleanser", "p_shampoo", "p_toothbrush", "p_razor"].includes(p.id))
    .map((p) => cleanProduct({ id: p.id, name: p.name, brand: p.brand, category: p.category, example: true }));
  mine.push(cleanProduct({ id: "p_styling", name: "Hair styling products", category: "hair", example: true }));
  const si = mine.findIndex((p) => p.id === "p_shampoo");
  mine[si] = { ...mine[si], purpose: "My favourite", example: undefined }; // shampoo: your words
  mine.push(cleanProduct({ id: "p_abc", name: "Invisalign retainer", category: "dental" })); // added yourself
  const { put, map } = upgradeProducts(mine);
  const ids = put.map((p) => p.id);
  assert.ok(ids.includes("p_clay") && ids.includes("p_deodorant") && ids.includes("p_basedcond"));
  assert.ok(put.filter((p) => p.id === "p_clay").every((p) => p.example));
  assert.equal(map.p_retainer, "p_abc");
  assert.ok(!ids.includes("p_retainer"));
  assert.equal(put.find((p) => p.id === "p_abc").purpose, "Worn overnight"); // a blank filled
  const shampoo = put.find((p) => p.id === "p_shampoo");
  assert.deepEqual([shampoo.purpose, shampoo.directions], ["My favourite", "Wednesday and Saturday."]); // your words kept, the blank filled
  assert.ok(!ids.includes("p_mouthwash") && !ids.includes("p_whitestrips")); // first-version products you deleted stay deleted
  assert.equal(put.find((p) => p.id === "p_styling").archived, true); // the untouched catch-all retires
  assert.equal(put.find((p) => p.id === "p_cleanser").directions, "In the morning shower and again before bed.");
  // An edited catch-all stays.
  assert.ok(!upgradeProducts([{ ...mine.find((p) => p.id === "p_styling"), example: undefined }]).put.some((p) => p.id === "p_styling"));
  // Steps point at your product.
  const v2 = upgradeRoutine(cleanRoutine(legacyRoutine("2026-12-01")), TODAY, map);
  assert.deepEqual(byId(v2, "retainer").products, ["p_abc"]);
  // After applying, a second run adds nothing new.
  const applied = [...mine.filter((p) => !ids.includes(p.id)), ...put];
  assert.deepEqual(upgradeProducts(applied).put, []);
});

test("the first version is kept for upgrades, and every default step's products exist", () => {
  assert.equal(LEGACY_ITEMS.find((x) => x.id === "brows").section, "post");
  const pids = new Set(DEFAULT_PRODUCTS.map((p) => p.id));
  for (const x of DEFAULT_ROUTINE.items) for (const pid of x.products) assert.ok(pids.has(pid), `${x.id} → ${pid}`);
  for (const x of DEFAULT_ROUTINE.items) for (const w of x.when || []) assert.ok(DEFAULT_ROUTINE.items.some((y) => y.id === w), `${x.id} when ${w}`);
});
