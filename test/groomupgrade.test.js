// Grooming version 2 on the server: a site from before is brought up to date once, at start-up (and the deployment
// gate rehearses it on a copy first), after an import and after a restore. Every past day scores exactly as it did,
// nothing is deleted, and a page loaded before the update can't save an older routine over the new one.
// Invented data only.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { runMigrations, rehearseMigrations } from "../server/migrations.mjs";
import { upgradeGrooming } from "../server/groomupgrade.mjs";
import { ownerDay } from "../server/notify.mjs";
import { DATA_FORMAT } from "../server/backup.mjs";
import { LEGACY_ITEMS, DEFAULT_PRODUCTS, DEFAULT_ROUTINE, cleanRoutine, cleanProduct, legacyRoutine, walkRoutine, streaks, addDays } from "../js/grooming.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const quiet = { log: () => {}, warn: () => {}, error: () => {} };
let dir;
const opened = [];
before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-groomup-")); });
after(async () => {
  for (const s of opened) await s.close().catch(() => {});
  await rm(dir, { recursive: true, force: true });
});
let n = 0;
const fresh = async () => { const s = await openStore({ file: join(dir, `s${++n}.json`) }); opened.push(s); return s; };

// The first version's products, as a site was seeded with them (the catch-all styling product included).
const V1_PRODUCT_IDS = ["p_cleanser", "p_undereye", "p_moisturizer", "p_spf", "p_retinol", "p_waterpik", "p_mouthwash", "p_toothbrush", "p_toothpaste",
  "p_tongue", "p_whitestrips", "p_shampoo", "p_conditioner", "p_razor", "p_shavegel", "p_bodywash", "p_aveeno", "p_lipspf", "p_lipbalm"];
const v1Products = () => [
  ...DEFAULT_PRODUCTS.filter((p) => V1_PRODUCT_IDS.includes(p.id)).map((p) => cleanProduct({ id: p.id, category: p.category, name: p.name, brand: p.brand, replaceEvery: p.replaceEvery, replaceWhat: p.replaceWhat, example: true })),
  cleanProduct({ id: "p_styling", category: "hair", name: "Hair styling products", brand: "", example: true }),
];
const START = "2026-11-20";
/** Six weeks of checklists on the first version's steps. */
function history() {
  const days = {};
  for (let i = 0; i < 42; i++) {
    const k = addDays(START, i);
    const groom = { floss_am: true, brush_am: true, mouthwash: i % 2 === 0, cleanser_am: true, spf: true, moist_am: true, brush_pm: true, cleanser_pm: true, moist_pm: true };
    if (i % 3 === 0) groom.shave = true;
    if (i === 5 || i === 19) groom.brows = true;
    if (i === 12) groom.spf = { skip: "Indoors all day" };
    if (i % 4 === 0) groom.styling = true;
    for (const [id, v] of Object.entries(groom)) if (v === false) delete groom[id];
    days[k] = { manual: { groom } };
  }
  return days;
}
const groomDays = (days) => Object.fromEntries(Object.entries(days).map(([k, d]) => [k, d.manual]));
async function v1Site(store, { saved = true } = {}) {
  await store.replaceDays(history());
  for (const p of v1Products()) await store.putItem("product", p.id, p);
  await store.setMeta("productsSeeded", true);
  if (saved) await store.setMeta("grooming", cleanRoutine(legacyRoutine(START)));
}
/** Every past day's score under a routine: required, done, complete, skipped. */
function scores(routine, days, to) {
  const w = walkRoutine(routine, groomDays(days), to);
  return { days: Object.fromEntries(Object.entries(w.days).map(([k, d]) => [k, [d.required, d.done, d.complete, d.skipped]])), streak: streaks(w, to) };
}

test("a first-version site is brought up to date at start-up; every past day scores as it did", async () => {
  const store = await fresh();
  await v1Site(store);
  const today = (await ownerDay(store)).key;
  const yesterday = addDays(today, -1);
  const before = scores(cleanRoutine(legacyRoutine(START)), history(), yesterday);
  await runMigrations(store, { log: quiet });
  const routine = cleanRoutine(await store.getMeta("grooming"));
  assert.equal(routine.v, 2);
  assert.deepEqual(scores(routine, history(), yesterday), before);
  const x = (id) => routine.items.find((i) => i.id === id);
  assert.equal(x("deodorant").added, today);
  assert.equal(x("retainer").section, "night");
  assert.deepEqual([x("brows").section, x("brows").was], ["maint", [{ to: today, section: "post" }]]);
  assert.equal(x("styling").pick, true);
  // Products: the new ones added, blanks filled, the catch-all retired (not deleted).
  const products = await store.listItems("product");
  const p = (id) => products.find((q) => q.id === id);
  for (const id of ["p_clay", "p_pomade", "p_powder", "p_seasalt", "p_hairelixir", "p_deodorant", "p_mist", "p_retainer", "p_groomer", "p_clippers", "p_washcloth", "p_aftershave", "p_scrubber", "p_basedcond", "p_revival"]) {
    assert.ok(p(id), id);
    assert.equal(p(id).example, true, id);
  }
  assert.equal(p("p_basedcond").status, "backup");
  assert.equal(p("p_styling").archived, true);
  assert.equal(p("p_cleanser").purpose, "Daily face wash");
  assert.equal(products.length, V1_PRODUCT_IDS.length + 1 + 15);
  assert.equal(await store.getMeta("productsSeeded"), 2);
  // Once is enough: running again changes nothing.
  const snap = JSON.stringify([await store.getMeta("grooming"), await store.listItems("product")]);
  await runMigrations(store, { log: quiet });
  assert.equal(JSON.stringify([await store.getMeta("grooming"), await store.listItems("product")]), snap);
});

test("a site that never saved its own routine keeps its past under the first version's rules", async () => {
  const store = await fresh();
  await v1Site(store, { saved: false });
  assert.equal(await store.getMeta("grooming"), null);
  const today = (await ownerDay(store)).key;
  const yesterday = addDays(today, -1);
  // Before the update, the stand-in was the first version, started on the first logged day (walkRoutine's own default).
  const before = scores({ v: 1, start: "", items: LEGACY_ITEMS }, history(), yesterday);
  const r = await upgradeGrooming(store, { log: () => {} });
  assert.equal(r.routine, true);
  const routine = cleanRoutine(await store.getMeta("grooming"));
  assert.deepEqual([routine.v, routine.start], [2, START]);
  assert.deepEqual(scores(routine, history(), yesterday), before);
});

test("a new site is seeded with the current list and needs no upgrade", async () => {
  const store = await fresh();
  const r = await upgradeGrooming(store);
  assert.deepEqual(r, { routine: false, products: 0 });
  const server = await createApp({ store, root, password: "", secret: "s".repeat(32), ingestToken: "", requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false });
  opened.splice(opened.indexOf(store), 1); // the server closes it
  await new Promise((ok) => server.listen(0, ok));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const s = await (await fetch(`${base}/api/state`)).json();
    assert.equal(s.grooming, null);
    assert.deepEqual(s.library.products.map((p) => p.id).sort(), DEFAULT_PRODUCTS.map((p) => p.id).sort());
    assert.equal(await store.getMeta("productsSeeded"), 2);
    assert.deepEqual(await upgradeGrooming(store), { routine: false, products: 0 });
  } finally { await server.shutdown(); }
});

test("a product you'd added yourself is used by the new steps, even before you've logged anything", async () => {
  const store = await fresh();
  for (const p of v1Products()) await store.putItem("product", p.id, p);
  await store.putItem("product", "p_mine", cleanProduct({ id: "p_mine", name: "Invisalign retainer", category: "dental" }));
  await store.setMeta("productsSeeded", true);
  await upgradeGrooming(store);
  const routine = cleanRoutine(await store.getMeta("grooming"));
  assert.deepEqual(routine.items.find((x) => x.id === "retainer").products, ["p_mine"]);
  assert.equal((await store.listItems("product")).some((p) => p.id === "p_retainer"), false);
});

test("the deployment gate rehearses the upgrade on a copy: nothing lost, and the raised data format keeps a pre-migration copy", async () => {
  const days = history();
  const payload = {
    days,
    meta: { grooming: cleanRoutine(legacyRoutine(START)), productsSeeded: true },
    items: { product: v1Products() },
  };
  assert.ok(DATA_FORMAT >= 13, "grooming version 2 rewrites records, so the data format is raised");
  const ok = await rehearseMigrations(payload, { formatRaised: true });
  assert.equal(ok.ok, true, JSON.stringify(ok.steps));
  assert.deepEqual(ok.lost, []);
  // Without the raised format the gate would refuse (the upgrade does rewrite: the routine and products).
  const refused = await rehearseMigrations(payload, { formatRaised: false });
  assert.equal(refused.ok, false);
  assert.match(refused.steps.at(-1).detail, /raise DATA_FORMAT/);
});

test("a page loaded before the update can't save an older routine; importing or restoring an old copy upgrades it", async () => {
  const store = await fresh();
  await v1Site(store);
  await runMigrations(store, { log: quiet });
  opened.splice(opened.indexOf(store), 1);
  const server = await createApp({ store, root, password: "", secret: "s".repeat(32), ingestToken: "", requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false });
  await new Promise((ok) => server.listen(0, ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  try {
    const old = await call("PUT", "/api/grooming", cleanRoutine(legacyRoutine(START)));
    assert.equal(old.status, 409);
    assert.match(old.body.error, /Reload the page/);
    assert.equal((await store.getMeta("grooming")).v, 2);
    const cur = cleanRoutine(await store.getMeta("grooming"));
    assert.equal((await call("PUT", "/api/grooming", { ...cur, start: START })).status, 200);
    // Importing an export from before the update: brought up to date straight away.
    const file = {
      version: 1, days: history(), grooming: cleanRoutine(legacyRoutine(START)), productsSeeded: true,
      library: { products: v1Products() },
    };
    assert.equal((await call("POST", "/api/import", file)).status, 200);
    const s = (await call("GET", "/api/state")).body;
    assert.equal(s.grooming.v, 2);
    assert.ok(s.library.products.some((p) => p.id === "p_clay"));
    // Resetting to the defaults is still allowed.
    assert.equal((await call("PUT", "/api/grooming", null)).status, 200);
    assert.equal((await call("PUT", "/api/grooming", DEFAULT_ROUTINE)).status, 200);
  } finally { await server.shutdown(); }
});
