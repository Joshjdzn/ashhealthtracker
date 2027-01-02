/* Sprint 09: migrations and restores, on a real server with a scratch store. Settings saved before Sprint 09 load
   with defaults and keep every choice (Sprint 08's trusted detectors read as Auto); Sprint 09's settings and a big
   automation run (split into several history entries) survive a backup, a restore and an export/import; the engine's
   own run state isn't in backups (it's rebuilt), so restoring never replays or hides anything. */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { cleanHQ } from "../js/hq/records.js";
import { levelOf } from "../js/hq/autopilot.js";
import { DATA_META } from "../server/backup.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir;
before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-s9mig-")); });
after(async () => { await rm(dir, { recursive: true, force: true }); });
async function boot(name) {
  const store = await openStore({ file: join(dir, `${name}.json`) });
  const server = await createApp({ store, root, password: "", secret: "n".repeat(32), tokenKey: "s9-migration-key-0123456789abcdef", requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body) => { const res = await fetch(base + path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: res.status, body: await res.json().catch(() => null) }; };
  return { store, server, call, stop: () => server.shutdown() };
}
/** HQ settings as a Sprint 08 install saved them: categorize trusted; none of Sprint 09's keys. */
const SPRINT8_HQ = { ...(() => { const h = cleanHQ({}); delete h.automation; h.autopilot = { trust: { categorize: true, tripexp: true } }; delete h.overview.arrange; delete h.overview.quick; h.overview.command = { today: true, needs: false, week: true }; return h; })() };

test("settings saved before Sprint 09 load with defaults for the new parts and keep every earlier choice", () => {
  const h = cleanHQ(SPRINT8_HQ);
  assert.equal(levelOf(h, "categorize"), "auto", "a detector trusted in Sprint 08 keeps acting by itself");
  assert.equal(levelOf(h, "tripexp"), "auto");
  assert.equal(levelOf(h, "subcharge"), levelOf(cleanHQ({}), "subcharge"), "untouched detectors keep their default level");
  assert.deepEqual(h.automation, { paused: false, simulate: false, jobs: {} });
  assert.equal(h.overview.arrange, "depts"); assert.equal(h.overview.quick, null);
  assert.deepEqual(h.overview.command, { today: true, needs: false, week: true }, "earlier choices kept");
  assert.deepEqual(cleanHQ(h), h, "cleaning again changes nothing");
  // a level of Auto is only kept for detectors that may act by themselves
  const bad = cleanHQ({ autopilot: { levels: { categorize: "auto", dupes: "auto", bookings: "auto", nope: "auto", renewal: "weird" } } });
  assert.equal(bad.autopilot.levels.categorize, "auto");
  assert.notEqual(levelOf(bad, "dupes"), "auto"); assert.notEqual(levelOf(bad, "bookings"), "auto");
  assert.ok(!("nope" in bad.autopilot.levels) && !("renewal" in bad.autopilot.levels));
});

test("a backup from before Sprint 09 restores cleanly; Sprint 09's settings and a split automation run survive", async () => {
  const site = await boot("restore");
  try {
    const now = new Date().toISOString();
    await site.store.setMeta("hq", SPRINT8_HQ);
    const txns = Array.from({ length: 180 }, (_, i) => ({ id: `t${i}`, date: now.slice(0, 10), amount: -4, kind: "expense", merchant: "Corner Shop", createdAt: now, updatedAt: now }));
    for (const t of txns.slice(0, 3)) assert.equal((await site.call("PUT", `/api/items/txn/${t.id}`, t)).status, 200);
    await site.store.putItems(txns.slice(3).map((t) => ({ kind: "txn", id: t.id, data: t })));
    const old = (await site.call("POST", "/api/backups", {})).body.snapshot;
    assert.ok(old?.id);

    // Sprint 09: levels, engine settings, Overview arrangement, quick actions; a run big enough to split its history
    const hq9 = { ...cleanHQ(SPRINT8_HQ), autopilot: { trust: {}, levels: { categorize: "auto", unusual: "off" } }, automation: { paused: false, simulate: true, jobs: { autopilot: { paused: true } } }, overview: { ...cleanHQ(SPRINT8_HQ).overview, arrange: "grid", quick: ["log-water", "task"] } };
    assert.equal((await site.call("PUT", "/api/hq", hq9)).status, 200);
    const { applyOps } = await import("../server/autopilotsvc.mjs");
    const r = await applyOps({ store: site.store, det: "categorize", ops: txns.map((t) => ({ kind: "txn", id: t.id, set: { category: "Groceries", catBy: "history" } })) });
    assert.ok(r.logs.length >= 2, "360 changes make more than one history entry");
    await site.store.setMeta("job.autopilot", { lastOk: now, failures: 0 }); // the engine's own state
    const s9 = (await site.call("POST", "/api/backups", {})).body.snapshot;
    const { payload } = await site.server.backups.load(s9.id);
    assert.equal((payload.items.autolog || []).length, r.logs.length, "every history entry is in the backup");
    assert.deepEqual(payload.meta.hq.autopilot.levels, { categorize: "auto", unusual: "off" });
    assert.equal(payload.meta.hq.overview.arrange, "grid");
    assert.ok(!DATA_META.some((k) => k.startsWith("job.")) && !payload.meta["job.autopilot"], "engine run state isn't backed up (it's rebuilt)");

    // back to before Sprint 09
    assert.equal((await site.call("POST", `/api/backups/${old.id}/restore`, { mode: "replace", confirm: "REPLACE" })).status, 200);
    let st = (await site.call("GET", "/api/state")).body;
    let h = cleanHQ(st.hq);
    assert.equal(levelOf(h, "categorize"), "auto", "Sprint 08 trust still reads as Auto after the rollback");
    assert.equal(h.overview.arrange, "depts");
    assert.ok((st.library.txns || []).every((t) => !t.category), "the records as they were");
    assert.equal((st.library.autologs || []).length, 0);

    // and forward again
    assert.equal((await site.call("POST", `/api/backups/${s9.id}/restore`, { mode: "replace", confirm: "REPLACE" })).status, 200);
    st = (await site.call("GET", "/api/state")).body; h = cleanHQ(st.hq);
    assert.deepEqual(h.automation, { paused: false, simulate: true, jobs: { autopilot: { paused: true } } });
    assert.deepEqual(h.overview.quick, ["log-water", "task"]);
    assert.equal((st.library.autologs || []).length, r.logs.length);
    assert.equal((st.library.txns || []).filter((t) => t.category === "Groceries").length, 180);
    // each restored entry still undoes its part
    for (const l of st.library.autologs) assert.equal((await site.call("POST", "/api/automation/undo", { id: l.id })).status, 200);
    st = (await site.call("GET", "/api/state")).body;
    assert.ok(st.library.txns.every((t) => !t.category), "undoing every restored entry puts every transaction back");
  } finally { await site.stop(); }
});

test("an export with Sprint 09 settings and split history imports into an empty site", async () => {
  const a = await boot("export-a"), b = await boot("export-b");
  try {
    const now = new Date().toISOString();
    await a.call("PUT", "/api/hq", { ...cleanHQ({}), autopilot: { trust: {}, levels: { tripexp: "auto" } }, overview: { ...cleanHQ({}).overview, quick: ["scan"] } });
    for (const i of [1, 2]) await a.call("PUT", `/api/items/autolog/al${i}`, { id: `al${i}`, at: now, det: "categorize", title: `Categorised (part ${i} of 2)`, auto: true, ops: [{ kind: "txn", id: `x${i}`, field: "category", from: "", to: "Dining", key: `k${i}` }], createdAt: now, updatedAt: now });
    const snap = (await a.call("POST", "/api/backups", {})).body.snapshot;
    const dl = await a.call("GET", `/api/backups/${snap.id}/download`);
    assert.equal(dl.status, 200);
    const imp = await b.call("POST", "/api/import", dl.body);
    assert.equal(imp.status, 200, JSON.stringify(imp.body).slice(0, 200));
    const st = (await b.call("GET", "/api/state")).body;
    assert.equal((st.library.autologs || []).length, 2);
  } finally { await a.stop(); await b.stop(); }
});
