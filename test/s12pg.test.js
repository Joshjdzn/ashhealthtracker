// Sprint 12 §1: the credential and snapshot fixes on every store, and across WORKERS on Postgres (two stores with
// their own connection pools on one database stand in for two processes). Set TEST_DATABASE_URL to include Postgres
// (run with --test-concurrency=1 when several files share one scratch database).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../server/db.mjs";
import { createVault } from "../server/vault.mjs";
import { sealRecords } from "../server/sealrec.mjs";
import { createCompanion } from "../server/companion.mjs";
import { createEcosystem } from "../server/ecosystem.mjs";
import { mockPeer, mockNetwork } from "../server/ecomock.mjs";

const PG = process.env.TEST_DATABASE_URL;
const vault = createVault({ secret: "p".repeat(32) });
let dir, n = 0;
const opened = [];
before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-s12pg-")); });
after(async () => {
  // leave the shared scratch database as it was found (other test files run against it too)
  if (PG) { try { const s = await openStore({ databaseUrl: PG }); for (const k of KEYS) await s.setMeta(k, null); for (const x of await s.listItems("bridged")) await s.deleteItem("bridged", x.id); for (const x of await s.listItems("task")) if (x.id.startsWith("s12")) await s.deleteItem("task", x.id); await s.close(); } catch { /* best effort */ } }
  for (const s of opened) await s.close?.().catch(() => {});
  await rm(dir, { recursive: true, force: true });
});

const KEYS = ["s12.counter", "s12.cfg", "companion.devices", "eco.peers", "eco.keys", "eco.cursor.specular-hq", "eco.seen.specular-hq", "eco.sync.specular-hq", ...Array.from({ length: 8 }, (_, i) => `eco.snapm.specular-hq.${i}`)];
/** → [storeA, storeB]: two handles on the same data (two pools on Postgres; the same file store otherwise) */
const pair = {
  file: async () => { const s = await openStore({ file: join(dir, `f${n++}.json`) }); opened.push(s); return [s, s]; },
  "sealed file": async () => { const s = await openStore({ file: join(dir, `f${n++}.json`) }); opened.push(s); sealRecords(s, vault, { kinds: ["task", "bridged"] }).set(true); return [s, s]; },
  ...(PG ? { postgres: async () => {
    const a = await openStore({ databaseUrl: PG }), b = await openStore({ databaseUrl: PG });
    opened.push(a, b);
    for (const k of KEYS) await a.setMeta(k, null);
    for (const x of await a.listItems("bridged")) await a.deleteItem("bridged", x.id);
    for (const x of await a.listItems("task")) if (x.id.startsWith("s12")) await a.deleteItem("task", x.id);
    return [a, b];
  } } : {}),
};

for (const [label, open] of Object.entries(pair)) {
  test(`${label}: concurrent read-modify-writes from two workers lose nothing`, async () => {
    const [a, b] = await open();
    await Promise.all(Array.from({ length: 40 }, (_, i) => (i % 2 ? a : b).updateMeta("s12.counter", (v) => (Number(v) || 0) + 1)));
    assert.equal(await a.getMeta("s12.counter"), 40);
  });

  test(`${label}: a guard refuses a whole batch when the settings revision moved`, async () => {
    const [a, b] = await open();
    await a.setMeta("s12.cfg", { app: { rev: 1 } });
    await b.updateMeta("s12.cfg", (c) => ({ ...c, app: { rev: c.app.rev + 1 } })); // another worker changed the settings
    await assert.rejects(a.putItems([{ guardMeta: "s12.cfg", path: ["app", "rev"], equals: 1 }, { kind: "task", id: "s12t", data: { id: "s12t", title: "stale" } }]), (e) => e.code === "conflict");
    assert.equal(await a.getItem("task", "s12t"), null, "nothing written");
  });

  test(`${label}: a companion key revoked by one worker can't be revived by another worker's request`, async () => {
    const [a, b] = await open();
    const w1 = createCompanion({ store: a, vault }), w2 = createCompanion({ store: b, vault });
    const d = await w1.create("Phone", ["glance"]);
    // worker 1 has read the list; worker 2 revokes; then worker 1 carries on
    const real = a.getMeta.bind(a);
    let release, reached;
    const hold = new Promise((r) => { release = r; }), at = new Promise((r) => { reached = r; });
    let once = true;
    a.getMeta = async (k) => { const v = await real(k); if (once && k === "companion.devices") { once = false; reached(); await hold; } return v; };
    const pending = w1.auth({ headers: { authorization: `Bearer ${d.key}` } }, "glance");
    await at;
    assert.equal(await w2.revoke(d.id), true);
    release(); a.getMeta = real;
    assert.equal((await pending).status, 401);
    assert.ok((await b.getMeta("companion.devices"))[0].revokedAt, "still revoked");
  });

  test(`${label}: keys created at once by two workers are all kept, and the rate limit is shared`, async () => {
    const [a, b] = await open();
    const w1 = createCompanion({ store: a, vault, now: () => Date.parse("2027-01-05T10:00:00Z") }), w2 = createCompanion({ store: b, vault, now: () => Date.parse("2027-01-05T10:00:00Z") });
    const made = await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? w1 : w2).create(`D${i}`, ["glance"])));
    assert.equal((await a.getMeta("companion.devices")).length, 10);
    const rs = await Promise.all(Array.from({ length: 66 }, (_, i) => (i % 2 ? w1 : w2).auth({ headers: { authorization: `Bearer ${made[0].key}` } }, "glance")));
    assert.equal(rs.filter((r) => r.device).length, 60, "60 a minute across both workers");
  });

  test(`${label}: a snapshot that stops part-way resumes after a restart without false deletions`, async () => {
    const [a] = await open();
    const spq = mockPeer("specular-hq", { pageSize: 100 });
    for (let i = 0; i < 350; i++) spq.emit("business.deadlines", `r${i}`, { title: `R${i}`, due: "2027-03-01" });
    const mk = (store) => createEcosystem({ store, vault, now: () => Date.parse("2027-01-05T10:00:00Z"), fetchImpl: mockNetwork(spq) });
    const e1 = mk(a);
    await e1.savePeer("specular-hq", { url: "https://specular-hq.mockpeer.dev", receive: { "business.deadlines": true } });
    await e1.saveInboundKey("specular-hq", spq.key);
    assert.equal((await e1.syncPeer("specular-hq")).status, "ok");
    spq.emit("business.deadlines", "r7", null, { op: "delete" });
    spq.compact(spq.head());
    assert.equal((await e1.syncPeer("specular-hq", { maxPages: 1 })).status, "snapshot-continues");
    // a restart: a new store handle (a new pool on Postgres) and a new engine
    const s2 = label === "postgres" ? await openStore({ databaseUrl: PG }) : a;
    if (s2 !== a) opened.push(s2);
    if (label === "sealed file") { /* same handle: sealing already on */ }
    const e2 = mk(s2);
    let r;
    for (let i = 0; i < 6 && (!r || r.status !== "ok"); i++) r = await e2.syncPeer("specular-hq", { maxPages: 1 });
    assert.equal(r.status, "ok");
    const live = (await s2.listItems("bridged")).filter((x) => !x.deleted);
    assert.equal(live.length, 349, "only the deleted record is gone");
    assert.ok(!live.some((x) => x.recordId === "r7"));
  });
}
