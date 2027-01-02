/* Sprint 08: migrations and restores. Settings saved before Sprint 08 load with sensible defaults and keep
   the owner's choices; a backup taken before Sprint 08 restores cleanly; Sprint 08's new data (automation
   history, Autopilot trust, calendar templates, Specular words, Overview sections) survives a backup, a restore
   and an export/import round trip. Runs against a real server on a scratch store. */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { cleanHQ } from "../js/hq/records.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir;
before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-s8mig-")); });
after(async () => { await rm(dir, { recursive: true, force: true }); });

async function boot(name) {
  const store = await openStore({ file: join(dir, `${name}.json`) });
  const server = await createApp({ store, root, password: "", secret: "m".repeat(32), tokenKey: "s8-migration-key-0123456789abcdef", requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body) => {
    const res = await fetch(base + path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const stop = async () => { await new Promise((r) => server.close(r)); await new Promise((r) => setTimeout(r, 200)); await store.close(); };
  return { store, server, call, stop };
}

const ORDER = cleanHQ({}).overview.order;
/** HQ settings as a Sprint 07 install saved them: none of Sprint 08's keys. */
const SPRINT7_HQ = {
  profile: { name: "" },
  departments: { inbox: true, travel: true },
  overview: { order: ORDER, hidden: [ORDER[1]], layouts: { desktop: null, mobile: null } },
  calendar: { from: 7, to: 22, view: { desktop: "week", phone: "agenda" }, density: "compact", scope: "work", rules: [{ m: "standup", c: "Meetings" }] },
  privacy: { offsite: { travel: true } },
  wealth: { currency: "EUR" },
};

test("settings saved before Sprint 08 load with defaults for the new parts and keep every earlier choice", () => {
  const hq = cleanHQ(SPRINT7_HQ);
  assert.deepEqual(hq.autopilot.trust, {}, "Autopilot trusts nothing until you say so");
  assert.deepEqual(hq.overview.command, { today: true, needs: true, week: true });
  assert.equal(hq.calendar.auto, false, "hours you chose (7 to 22) stay yours: fitting is off");
  assert.deepEqual(hq.calendar.templates, []);
  assert.deepEqual(hq.calendar.specular, { keywords: [], categories: [], calendars: [] });
  // earlier choices kept
  assert.equal(hq.calendar.from, 7);
  assert.equal(hq.calendar.to, 22);
  assert.equal(hq.calendar.density, "compact");
  assert.equal(hq.calendar.scope, "work");
  assert.deepEqual(hq.calendar.rules, [{ m: "standup", c: "Meetings" }]);
  assert.deepEqual(hq.overview.hidden, [ORDER[1]]);
  assert.equal(hq.privacy.offsite.travel, true);
  assert.equal(hq.wealth.currency, "EUR");
  // a fresh install with the default full day gets fitted hours
  assert.equal(cleanHQ({}).calendar.auto, true);
});

test("cleaning Sprint 08 settings twice changes nothing (saving again never drifts)", () => {
  const once = cleanHQ({ ...SPRINT7_HQ, autopilot: { trust: { categorize: true } }, overview: { ...SPRINT7_HQ.overview, command: { week: false } },
    calendar: { ...SPRINT7_HQ.calendar, auto: true, templates: [{ title: "Gym", category: "Exercise", dur: 60 }], specular: { keywords: ["specular"] } } });
  const stored = (x) => JSON.parse(JSON.stringify(x)); // what is actually saved
  assert.deepEqual(stored(cleanHQ(stored(once))), stored(once));
  assert.match(once.calendar.templates[0].id, /^[\w-]+$/, "a template gets a lasting id the first time");
});

test("a backup from before Sprint 08 restores cleanly; Sprint 08's data survives a backup and a restore", async () => {
  const site = await boot("restore");
  try {
    const now = new Date().toISOString();
    // a Sprint 07 site: settings without the new keys, a transaction, no automation history
    await site.store.setMeta("hq", SPRINT7_HQ);
    assert.equal((await site.call("PUT", "/api/items/txn/tx1", { id: "tx1", date: "2027-01-02", amount: -12.5, kind: "expense", merchant: "Cafe", createdAt: now, updatedAt: now })).status, 200);
    const old = (await site.call("POST", "/api/backups", {})).body.snapshot;
    assert.ok(old?.id, "backup taken");

    // Sprint 08 data
    const hq8 = { ...cleanHQ(SPRINT7_HQ), autopilot: { trust: { categorize: true } }, calendar: { ...cleanHQ(SPRINT7_HQ).calendar, templates: [{ id: "tpgym", title: "Gym", category: "Exercise", dur: 60 }], specular: { keywords: ["specular"], categories: [], calendars: [] } }, overview: { ...cleanHQ(SPRINT7_HQ).overview, command: { today: true, needs: false, week: true } } };
    assert.equal((await site.call("PUT", "/api/hq", hq8)).status, 200);
    assert.equal((await site.call("PUT", "/api/items/txn/tx1", { id: "tx1", date: "2027-01-02", amount: -12.5, kind: "expense", merchant: "Cafe", category: "Eating out", catBy: "history", createdAt: now, updatedAt: now })).status, 200);
    assert.equal((await site.call("PUT", "/api/items/autolog/al1", { id: "al1", at: now, det: "categorize", title: "Categorised", auto: true, ops: [{ kind: "txn", id: "tx1", field: "category", from: "", to: "Eating out", key: "categorize:txn:tx1:category" }], createdAt: now, updatedAt: now })).status, 200);
    const s8 = (await site.call("POST", "/api/backups", {})).body.snapshot;

    // the Sprint 08 backup holds the new kind and settings
    const { payload } = await site.server.backups.load(s8.id);
    const items = payload.items.autolog || payload.items.autologs || [];
    assert.equal(items.length, 1, "automation history is in the backup");
    assert.deepEqual(payload.meta.hq.autopilot.trust, { categorize: true });
    assert.equal(payload.meta.hq.calendar.templates[0].title, "Gym");

    // roll back to before Sprint 08: settings and records as they were, nothing broken
    const r = await site.call("POST", `/api/backups/${old.id}/restore`, { mode: "replace", confirm: "REPLACE" });
    assert.equal(r.status, 200);
    let st = (await site.call("GET", "/api/state")).body;
    const hqNow = cleanHQ(st.hq || (await site.store.getMeta("hq")));
    assert.deepEqual(hqNow.autopilot.trust, {}, "the old settings came back (and load with defaults)");
    const lib = st.library || {};
    const tx = (lib.txns || lib.txn || []).find((t) => t.id === "tx1");
    assert.ok(tx, "the transaction is there");
    assert.equal(tx.category, undefined, "as it was before Autopilot categorised it");
    assert.equal((lib.autologs || lib.autolog || []).length, 0, "no automation history existed then");

    // and forward again to the Sprint 08 backup
    assert.equal((await site.call("POST", `/api/backups/${s8.id}/restore`, { mode: "replace", confirm: "REPLACE" })).status, 200);
    st = (await site.call("GET", "/api/state")).body;
    const hqBack = cleanHQ(st.hq || (await site.store.getMeta("hq")));
    assert.deepEqual(hqBack.autopilot.trust, { categorize: true });
    assert.deepEqual(hqBack.overview.command, { today: true, needs: false, week: true });
    assert.equal(hqBack.calendar.templates[0].id, "tpgym");
    assert.equal(((st.library || {}).autologs || []).length, 1);
  } finally { await site.stop(); }
});

test("an export with automation history imports into an empty site", async () => {
  const a = await boot("export-a");
  const b = await boot("export-b");
  try {
    const now = new Date().toISOString();
    await a.call("PUT", "/api/items/autolog/al2", { id: "al2", at: now, det: "tripexp", title: "Linked to a trip", ops: [{ kind: "txn", id: "tx9", field: "tripId", from: "", to: "tr1", key: "k9" }], createdAt: now, updatedAt: now });
    const snap = (await a.call("POST", "/api/backups", {})).body.snapshot;
    const dl = await a.call("GET", `/api/backups/${snap.id}/download`);
    assert.equal(dl.status, 200);
    const imp = await b.call("POST", "/api/import", dl.body);
    assert.equal(imp.status, 200, JSON.stringify(imp.body).slice(0, 200));
    const lib = (await b.call("GET", "/api/state")).body.library || {};
    assert.equal((lib.autologs || []).length, 1, "automation history came across");
  } finally { await a.stop(); await b.stop(); }
});
