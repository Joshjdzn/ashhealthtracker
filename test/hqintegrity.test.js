// Sprint 02, milestone 1: backups and recovery that cover every department, private data
// kept out of off-site and browser copies, partial imports that never clear what they don't carry.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { isEmpty, restoreScope, DATA_ITEMS } from "../server/backup.mjs";
import { stripPrivate, departmentExport, cleanHQ, groupOf, cleanRecord } from "../js/hq/records.js";
import { measure } from "../js/recovery.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PASSWORD = "a long scratch password";

/** A fresh server on its own file. */
async function boot() {
  const dir = await mkdtemp(join(tmpdir(), "ash-int-"));
  const store = await openStore({ file: join(dir, "data.json") });
  const server = await createApp({ store, root, password: PASSWORD, secret: "i".repeat(32), requireAuth: true, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false });
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  const r = await fetch(`${base}/login`, { method: "POST", body: `password=${encodeURIComponent(PASSWORD)}`, redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" } });
  const cookie = r.headers.get("set-cookie").split(";")[0];
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(`${base}${path}`, { method, headers: { cookie, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  // Sprint 12: the intermittent failure of "a partial import…" was this teardown: the HTTP server closed but the store
  // didn't, so its debounced write of outside data (300 ms) could land while the folder was being removed (ENOTEMPTY).
  // shutdown() stops the timers and closes the store, which waits for that write.
  const close = async () => { await server.shutdown(); await rm(dir, { recursive: true, force: true }); };
  return { store, base, call, close };
}

/* ── pure pieces ─────────────────────────────────────────────────────── */

test("the empty-log check counts every department: HQ records alone make a log worth backing up; examples don't", () => {
  assert.equal(isEmpty({ days: {}, items: {} }), true);
  assert.equal(isEmpty({ days: {}, items: { recipe: [{ id: "r", example: true }] } }), true, "the example recipes alone are nothing");
  assert.equal(isEmpty({ days: {}, items: { task: [{ id: "t" }] } }), false, "a task alone is worth keeping");
  assert.equal(isEmpty({ days: { "2026-12-01": {} }, items: {} }), false);
  assert.ok(DATA_ITEMS.includes("journal") && DATA_ITEMS.includes("txn") && DATA_ITEMS.includes("habit"), "every HQ kind is backed up");
});

test("a rollback to a backup from before Ash HQ keeps today's HQ records and settings; a newer one replaces everything", () => {
  const legacy = restoreScope({ days: {}, items: { food: [], meal: [] }, meta: {} });
  assert.ok(!legacy.itemKinds.includes("task") && !legacy.itemKinds.includes("journal"));
  assert.ok(legacy.itemKinds.includes("food"));
  assert.ok(!legacy.metaKeys.includes("hq"));
  const current = restoreScope({ days: {}, items: { food: [], task: [] }, meta: {} });
  assert.ok(current.itemKinds.includes("journal") && current.metaKeys.includes("hq"));
});

test("private groups and records marked private stay out of a copy unless allowed; what was left out is listed", () => {
  const doc = {
    days: { "2026-12-01": { weight: 180 } },
    library: {
      tasks: [{ id: "t1", title: "Groceries" }, { id: "t2", title: "Therapist", private: true }],
      events: [{ id: "e1", title: "Dinner", private: true }], notes: [{ id: "n1", title: "Idea" }],
      journals: [{ id: "j1", body: "words" }], accounts: [{ id: "a1" }], txns: [{ id: "x1" }], trips: [{ id: "tr1" }], persons: [{ id: "p1" }], decisions: [{ id: "d1" }],
      foods: [{ id: "f1" }],
    },
    hq: { wealth: { currency: "EUR" }, profile: { name: "" } },
  };
  const out = stripPrivate(doc, {});
  assert.deepEqual(out.library.tasks.map((t) => t.id), ["t1"], "the private task stays behind");
  assert.deepEqual(out.library.events, []);
  assert.equal(out.library.notes.length, 1);
  for (const k of ["journals", "accounts", "txns", "trips", "persons", "decisions"]) assert.equal(out.library[k], undefined, k);
  assert.equal(out.library.foods.length, 1, "Health stays");
  assert.deepEqual(out.days, doc.days);
  assert.equal(out.hq.wealth, undefined, "money settings stay behind without finance");
  assert.deepEqual(out.omitted, ["finance", "journal", "private", "relationships", "travel"]);
  assert.equal(doc.library.tasks.length, 2, "the original isn't changed");

  const some = stripPrivate(doc, { journal: true, private: true });
  assert.equal(some.library.journals.length, 1);
  assert.equal(some.library.tasks.length, 2, "private items come along with the private group");
  assert.equal(some.library.accounts, undefined);
  assert.deepEqual(some.omitted, ["finance", "relationships", "travel"]);
  assert.equal(groupOf("task", { private: true }), "private");
  assert.equal(groupOf("task", {}), null);
  assert.equal(groupOf("journal", {}), "journal");
  assert.equal(cleanRecord("event", { title: "x", start: "2026-12-01", private: true }).private, true, "events can be marked private");
});

test("browser-copy settings default to on, with every private group left out", () => {
  const hq = cleanHQ({});
  assert.equal(hq.privacy.browserCopy, true);
  assert.deepEqual(hq.privacy.local, {});
  const set = cleanHQ({ privacy: { browserCopy: false, local: { journal: true, nonsense: true } } });
  assert.equal(set.privacy.browserCopy, false);
  assert.deepEqual(set.privacy.local, { journal: true });
});

test("a department export holds only those departments, is marked partial, and can leave private groups out", () => {
  const doc = {
    days: { "2026-12-01": {} }, goals: { calories: 2000 }, plan: null, grooming: null,
    library: { foods: [{ id: "f" }], tasks: [{ id: "t" }], journals: [{ id: "j" }], notes: [{ id: "n", private: true }], txns: [{ id: "x" }], habits: [{ id: "h" }] },
    hq: { wealth: {} },
  };
  const time = departmentExport(doc, ["time"]);
  assert.equal(time.partial, true);
  assert.deepEqual(time.days, {}, "no Health days unless Health is picked");
  assert.deepEqual(Object.keys(time.library), ["tasks"]);
  assert.equal(time.goals, undefined);
  assert.equal(time.hq, undefined, "settings aren't in a department file");
  const mind = departmentExport(doc, ["mind", "health"], { leavePrivate: true });
  assert.equal(Object.keys(mind.days).length, 1);
  assert.equal(mind.library.foods.length, 1);
  assert.equal(mind.library.journals, undefined);
  assert.deepEqual(mind.library.notes, []);
  assert.deepEqual(mind.goals, { calories: 2000 });
});

test("measuring a copy counts records in every department, never examples or samples", () => {
  assert.deepEqual(measure({ days: { a: {}, b: {} }, library: { foods: [{ id: "f" }], tasks: [{ id: "t" }, { id: "demo_t" }], recipes: [{ id: "r", example: true }] } }), { days: 2, records: 2 });
  assert.deepEqual(measure(null), { days: 0, records: 0 });
});

/* ── the server ──────────────────────────────────────────────────────── */

let hqOnly;
before(async () => { hqOnly = await boot(); });
after(async () => { await hqOnly.close(); });

test("someone who only uses Ash HQ is protected: backups, the off-site link and the recovery offer all work without Health days", async () => {
  const { call, base, store } = hqOnly;
  await call("PUT", "/api/items/task/t_1", { id: "t_1", title: "File taxes" });
  await call("PUT", "/api/items/task/t_2", { id: "t_2", title: "Doctor's appointment", private: true });
  await call("PUT", "/api/items/journal/j_1", { id: "j_1", date: "2026-12-28", body: "private words" });
  const b = await call("POST", "/api/backups", {});
  assert.equal(b.status, 200);
  const list = (await call("GET", "/api/backups")).body;
  assert.ok(list.snapshots.length >= 1, "a backup was taken with no Health days at all");
  assert.equal(list.snapshots[0].summary.records, 3);

  const link = (await call("POST", "/api/backup-links", { name: "Sheet" })).body.token;
  const res = await fetch(`${base}/api/backup.json`, { headers: { authorization: `Bearer ${link}` } });
  assert.equal(res.status, 200, "the off-site copy isn't refused as empty");
  const doc = await res.json();
  assert.deepEqual(doc.library.tasks.map((t) => t.id), ["t_1"], "the private task stays on the server");
  assert.equal(doc.library.journals, undefined);
  assert.ok(doc.omitted.includes("private") && doc.omitted.includes("journal"));

  // everything lost: the recovery offer finds the backup by its records
  for (const k of ["t_1", "t_2"]) await store.deleteItem("task", k);
  await store.deleteItem("journal", "j_1");
  const st = (await call("GET", "/api/state")).body;
  assert.ok(st.backup.recovery, "an empty site offers the HQ-only backup back");
  assert.equal(st.backup.recovery.summary.records, 3);
  const r = await call("POST", `/api/backups/${st.backup.recovery.id}/restore`, { mode: "replace", confirm: "REPLACE" });
  assert.equal(r.status, 200);
  const after = (await call("GET", "/api/state")).body;
  assert.equal(after.library.tasks.length, 2);
  assert.equal(after.library.journals.length, 1);
});

test("rolling back to a pre-HQ backup keeps every HQ record; Health data goes back as it was", async () => {
  const s = await boot();
  try {
    await s.call("PATCH", "/api/days/2026-12-01", { weight: 181 });
    await s.call("PUT", "/api/items/task/t_1", { id: "t_1", title: "Keep me" });
    // a backup written before Ash HQ existed: no record kinds, no hq meta
    const payload = { days: { "2026-11-30": { manual: { weight: 185 } } }, meta: {}, items: { food: [], meal: [], reward: [] } };
    const data = gzipSync(JSON.stringify(payload));
    await s.store.putSnapshot({ id: "bk_legacy", createdAt: "2026-11-30T12:00:00.000Z", reason: "Old", kind: "auto", version: "", hash: "x", bytes: data.length, summary: { days: 1 }, data });
    assert.equal((await s.call("POST", "/api/backups/bk_legacy/restore", { mode: "replace", confirm: "REPLACE" })).status, 200);
    const st = (await s.call("GET", "/api/state")).body;
    assert.deepEqual(Object.keys(st.days), ["2026-11-30"], "Health days are the backup's");
    assert.equal(st.library.tasks.length, 1, "the HQ task survived the rollback");
  } finally { await s.close(); }
});

test("a partial import adds and updates records without clearing Health days; a full import still replaces days", async () => {
  const s = await boot();
  try {
    await s.call("PATCH", "/api/days/2026-12-01", { weight: 181 });
    await s.call("PATCH", "/api/days/2026-12-02", { weight: 180 });
    const goalsBefore = (await s.call("GET", "/api/state")).body.goals;
    const part = await s.call("POST", "/api/import", { partial: true, departments: ["time"], days: {}, library: { tasks: [{ id: "t_9", title: "Imported" }] } });
    assert.equal(part.status, 200);
    assert.equal(part.body.items, 1);
    assert.equal(part.body.partial, true);
    let st = (await s.call("GET", "/api/state")).body;
    assert.equal(Object.keys(st.days).length, 2, "Health days untouched by a Time export");
    assert.equal(st.library.tasks[0].title, "Imported");
    assert.deepEqual(st.goals, goalsBefore, "targets untouched");

    await s.call("POST", "/api/import", { days: { "2026-12-05": { manual: { weight: 179 } } }, library: {} });
    st = (await s.call("GET", "/api/state")).body;
    assert.deepEqual(Object.keys(st.days), ["2026-12-05"], "a full export replaces days, as before");
    assert.equal(st.library.tasks.length, 1, "records are never removed by an import");
  } finally { await s.close(); }
});
