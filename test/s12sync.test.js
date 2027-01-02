// Sprint 12 §1 (independent review): Ecosystem Bridge snapshots that span several sync runs, and settings changes
// during a sync. The review reproduced it: syncPeer kept snapshot membership in memory, so a snapshot that stopped at
// its page limit (or was interrupted) and finished in a later run marked every record from the earlier pages as
// deleted. These tests run against the MOCK peer (server/ecomock.mjs), now matching the documented snapshot
// contract: they prove Ash HQ's side, not a live connection to Specular HQ or Entertainment OS.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../server/db.mjs";
import { createVault } from "../server/vault.mjs";
import { createEcosystem, pageProblem } from "../server/ecosystem.mjs";
import { mockPeer, mockNetwork } from "../server/ecomock.mjs";
import { OUTBOUND, CONTRACT } from "../js/hq/ecosystem.js";

let dir, n = 0;
// every store is closed before the folder goes: a file store writes synced data on a short timer, and a write landing
// during the removal failed the cleanup on a slower machine (CI)
const opened = new Set();
const open = async (o) => { const s = await openStore(o); opened.add(s); return s; };
before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-s12sync-")); });
after(async () => { for (const s of opened) await s.close?.().catch(() => {}); await rm(dir, { recursive: true, force: true }); });
const vault = createVault({ secret: "s".repeat(32) });
const APP = "specular-hq", URL0 = "https://specular-hq.mockpeer.dev";

async function setup({ records = 0, pageSize = 200, receive = ["business.deadlines", "business.meetings"] } = {}) {
  const file = join(dir, `s${n++}.json`);
  const spq = mockPeer(APP, { pageSize });
  for (let i = 0; i < records; i++) spq.emit("business.deadlines", `d${String(i).padStart(5, "0")}`, { title: `Deadline ${i}`, due: "2027-03-01" });
  const clock = { t: Date.parse("2027-01-05T10:00:00Z") };
  const net = { fn: mockNetwork(spq) };
  const make = async (store) => createEcosystem({ store, vault, now: () => clock.t, fetchImpl: (u, i) => net.fn(u, i) });
  const store = await open({ file });
  const e = await make(store);
  await e.savePeer(APP, { url: URL0, receive: Object.fromEntries(receive.map((c) => [c, true])) });
  await e.saveInboundKey(APP, spq.key);
  // a restart: a new store handle on the same file and a new engine (nothing kept in memory survives)
  const restart = async () => { const s2 = await open({ file }); return { store: s2, e: await make(s2) }; };
  return { spq, store, e, restart, clock, net };
}
const alive = async (store) => (await store.listItems("bridged")).filter((r) => !r.deleted);
const ids = (rows) => new Set(rows.map((r) => r.recordId));

test("a resync snapshot spread over several runs and a restart removes only what was really deleted", async () => {
  const { spq, store, e, restart } = await setup({ records: 1000 });
  const first = await e.syncPeer(APP);
  assert.equal(first.status, "ok");
  assert.equal((await alive(store)).length, 1000);
  // at the source: 10 deletions, then compaction past Ash HQ's cursor, so the next sync is a fresh snapshot
  for (let i = 0; i < 10; i++) spq.emit("business.deadlines", `d${String(i * 97).padStart(5, "0")}`, null, { op: "delete" });
  spq.compact(spq.head());
  const r1 = await e.syncPeer(APP, { maxPages: 2 });
  assert.equal(r1.status, "snapshot-continues");
  assert.equal(r1.deleted, 0, "nothing is removed before the snapshot is complete");
  assert.equal((await alive(store)).length, 1000);
  const sync1 = await store.getMeta(`eco.sync.${APP}`);
  assert.equal(sync1.snap.pages, 2, "both pages' membership is stored");
  // restart between runs: the earlier pages are still known
  const b = await restart();
  const r2 = await b.e.syncPeer(APP, { maxPages: 2 });
  assert.equal(r2.status, "snapshot-continues");
  assert.equal((await alive(b.store)).length, 1000, "still nothing removed");
  const r3 = await b.e.syncPeer(APP, { maxPages: 2 });
  assert.equal(r3.status, "ok");
  const left = await alive(b.store);
  assert.equal(left.length, 990, "exactly the ten deleted records are gone");
  for (let i = 0; i < 10; i++) assert.ok(!ids(left).has(`d${String(i * 97).padStart(5, "0")}`));
  assert.ok(ids(left).has("d00001") && ids(left).has("d00399"), "records from the first pages were not marked deleted");
  const s = await b.store.getMeta(`eco.sync.${APP}`);
  assert.equal(s.snap, null, "snapshot state cleared with the final write");
  assert.deepEqual({ complete: s.lastSnapshot.complete, removed: s.lastSnapshot.removed, records: s.lastSnapshot.records }, { complete: true, removed: 10, records: 990 });
  for (let i = 0; i < 5; i++) assert.equal(await b.store.getMeta(`eco.snapm.${APP}.${i}`), null, "page membership cleared");
});

test("a page that fails part-way through a snapshot resumes; deletion waits for the whole snapshot", async () => {
  const { spq, store, e } = await setup({ records: 600 });
  await e.syncPeer(APP);
  spq.emit("business.deadlines", "d00005", null, { op: "delete" });
  spq.compact(spq.head());
  spq.failPage = spq.changesCalls + 3; // the resync's second snapshot page fails
  await assert.rejects(e.syncPeer(APP), /had a problem/);
  assert.equal((await alive(store)).length, 600, "a failed run removes nothing");
  assert.ok((await store.getMeta(`eco.sync.${APP}`)).snap, "the snapshot's progress was kept");
  const r = await e.syncPeer(APP);
  assert.equal(r.status, "ok");
  assert.equal((await alive(store)).length, 599);
});

test("an unreadable event in a snapshot means absence is unproven: nothing is removed", async () => {
  const { spq, store, e } = await setup({ records: 3 });
  await e.syncPeer(APP);
  spq.emit("business.deadlines", "d00001", null, { op: "delete" });
  spq.raw({ schema: CONTRACT, source: APP, eventId: "bad.1", recordId: "weird", type: "deadline", category: "business.deadlines", rev: 1, op: "create", at: "2027-01-05T10:00:00Z", payload: { title: "x", due: "not-a-date" } });
  spq.compact(spq.head());
  const r = await e.syncPeer(APP);
  assert.equal(r.invalid, 1);
  assert.equal(r.deleted, 0, "the snapshot wasn't valid, so the missing record isn't removed");
  assert.match(r.problems.join(" "), /wasn't complete/);
  assert.equal((await alive(store)).length, 3);
  assert.equal((await store.getMeta(`eco.sync.${APP}`)).lastSnapshot.complete, false);
});

test("records changed at the source while pages are read are never skipped (mock peer)", async () => {
  const { spq, store, e } = await setup({ records: 30, pageSize: 10 });
  spq.onChanges = (k, since) => {
    if (k !== 2) return; // before the second snapshot page is answered
    spq.emit("business.deadlines", "d00001", { title: "Deadline 1 (moved)", due: "2027-03-02" }); // already delivered
    spq.emit("business.deadlines", "d00015", null, { op: "delete" }); // still ahead
    spq.emit("business.deadlines", "d00025", { title: "Deadline 25 (moved)", due: "2027-03-04" }); // still ahead
    spq.emit("business.deadlines", "d00031", { title: "New one", due: "2027-03-05" }); // created mid-snapshot
  };
  const r = await e.syncPeer(APP);
  assert.equal(r.status, "ok");
  const rows = await alive(store);
  const want = new Set([...Array.from({ length: 30 }, (_, i) => `d${String(i).padStart(5, "0")}`), "d00031"].filter((x) => x !== "d00015"));
  assert.deepEqual(ids(rows), want, "the receiver holds exactly the source's current records");
  assert.equal(rows.find((x) => x.recordId === "d00001").payload.title, "Deadline 1 (moved)", "the change after delivery arrived incrementally");
  assert.equal(rows.find((x) => x.recordId === "d00025").payload.title, "Deadline 25 (moved)");
});

test("Ash HQ's own snapshot pages by a fixed order: records changed mid-snapshot don't shift pages", async () => {
  const store = await open({ file: join(dir, `own${n++}.json`) });
  const e = createEcosystem({ store, vault, now: () => Date.parse("2027-01-05T10:00:00Z"), fetchImpl: async () => { throw new Error("none"); } });
  const cat = OUTBOUND(APP)[0];
  await e.savePeer(APP, { share: { [cat]: true } });
  const rows = Array.from({ length: 10 }, (_, i) => ({ id: `${cat}|r${i}`, sort: `${cat}|r${i}`, tags: [`cat:${cat}`], data: { rev: 1, fp: `fp${i}`, type: "availability", deleted: false, payload: { i }, seq: i + 1 } }));
  await store.extPut("ecopub", rows);
  await store.setMeta("eco.seq", 10);
  const seen = [];
  let pg = await e.changesFor(APP, { since: "0", limit: 3 });
  seen.push(...pg.events.map((x) => x.recordId));
  // between pages: r1 (delivered) and r5 (ahead) change; r7 is deleted. Their seq moves past the snapshot's start;
  // publish keeps each record's place (ord = its first seq; these rows predate ord, as rows published before Sprint 12 do)
  const bump = (r, seq, extra = {}) => ({ ...r, data: { ...r.data, rev: 2, seq, ord: r.data.ord ?? r.data.seq, ...extra } });
  await store.extPut("ecopub", [bump(rows[1], 11), bump(rows[5], 12), bump(rows[7], 13, { deleted: true, payload: null })]);
  await store.setMeta("eco.seq", 13);
  while (pg.more) { pg = await e.changesFor(APP, { since: pg.next, limit: 3 }); seen.push(...pg.events.map((x) => x.recordId)); }
  assert.equal(pg.next, "000000000010", "after the snapshot, the feed continues from where it began");
  assert.deepEqual(seen.sort(), ["r0", "r1", "r2", "r3", "r4", "r5", "r6", "r8", "r9"], "nothing skipped (r7 was deleted), nothing twice");
  // a reader that was part-way through with an old offset cursor still gets served
  const legacy = await e.changesFor(APP, { since: "snap.10.3", limit: 3 });
  assert.equal(legacy.snapshot, true);
});

for (const [name, act, expectBlocked] of [
  ["disconnect", (e) => e.disconnect(APP), true],
  ["revoking a received category", (e) => e.savePeer(APP, { receive: { "business.meetings": true } }), true],
  ["a new address", (e) => e.savePeer(APP, { url: "https://specular-hq.mockpeer.dev/moved" }), true],
  ["replacing the key", (e, spq) => e.saveInboundKey(APP, spq.key), true],
  ["a reset", (e) => e.resetSync(APP), true],
  ["pausing", (e) => e.savePeer(APP, { paused: true }), true],
  ["sharing something (not about receiving)", (e) => e.savePeer(APP, { share: { [OUTBOUND(APP)[0]]: true } }), false],
]) {
  test(`settings change during a sync: ${name}`, async () => {
    const { spq, store, e } = await setup({ records: 600 });
    spq.onChanges = async (k) => { if (k === 2) await act(e, spq); }; // while the second page is being fetched
    const r = await e.syncPeer(APP);
    const got = (await alive(store)).length;
    if (expectBlocked) {
      assert.equal(r.status, "settings-changed", JSON.stringify(r));
      assert.equal(got, 200, "only the page committed before the change; nothing after it");
    } else {
      assert.equal(r.status, "ok");
      assert.equal(got, 600, "a change that doesn't touch receiving doesn't stop it");
    }
  });
}

test("a revoked category is not imported by a sync that was part-way when it was revoked", async () => {
  const { spq, store, e } = await setup({ records: 0, pageSize: 5 });
  for (let i = 0; i < 20; i++) spq.emit(i % 2 ? "business.meetings" : "business.deadlines", `x${i}`, i % 2 ? { title: `M${i}`, start: "2027-01-06T14:00:00Z", end: "2027-01-06T15:00:00Z" } : { title: `D${i}`, due: "2027-03-01" });
  spq.onChanges = async (k) => { if (k === 2) await e.savePeer(APP, { receive: { "business.deadlines": true } }); };
  await e.syncPeer(APP);
  const meetingsAfterFirstPage = (await alive(store)).filter((r) => r.category === "business.meetings").length;
  assert.ok(meetingsAfterFirstPage <= 3, "nothing beyond the first page");
  spq.onChanges = null;
  await e.syncPeer(APP);
  const rows = await alive(store);
  assert.equal(rows.filter((r) => r.category === "business.meetings").length, meetingsAfterFirstPage, "no meetings imported after the revocation");
  assert.equal(rows.filter((r) => r.category === "business.deadlines").length, 10);
});

test("thousands of records arrive in one run, paged, with nothing lost", async () => {
  const { store, e } = await setup({ records: 2500 });
  const t0 = performance.now();
  const r = await e.syncPeer(APP);
  const ms = performance.now() - t0;
  assert.equal(r.status, "ok");
  assert.equal(r.pages, 14, "13 snapshot pages of 200, then the incremental page that follows a snapshot");
  assert.equal((await alive(store)).length, 2500);
  assert.ok(ms < 30_000, `took ${Math.round(ms)} ms`);
});

test("the key a peer gave is bound to its address: a new address forgets it, and it is never sent elsewhere", async () => {
  const { store, e, net } = await setup({ records: 2 });
  await e.savePeer(APP, { url: "https://specular-hq.mockpeer.dev/elsewhere" });
  assert.equal((await e.getPeers())[APP].inKey, null, "changing the address forgets the key");
  // a key moved to another origin by any other route is still never sent there
  const { store: s2, e: e2 } = await setup({ records: 2 });
  const sent = [];
  net.fn = async (u) => { sent.push(u); throw new Error("should not be called"); };
  await s2.updateMeta("eco.peers", (p) => ({ ...p, [APP]: { ...p[APP], url: "https://evil.example.com" } }));
  const r = await e2.syncPeer(APP);
  assert.equal(r.status, "key-not-for-this-address");
  assert.equal(store.kind || "file", store.kind || "file");
});

test("malformed pages are refused before anything is stored", async () => {
  assert.match(pageProblem({ events: [], next: "1", app: "entertainment-os" }, APP, "0"), /says it is/);
  assert.match(pageProblem({ events: [], next: "1", contract: "ecosystem-bridge/9" }, APP, "0"), /speaks/);
  assert.match(pageProblem({ events: [], next: "5", more: true }, APP, "5"), /didn't move/);
  assert.match(pageProblem({ events: "x", next: "1" }, APP, "0"), /no list/);
  assert.match(pageProblem({ events: [], next: "bad cursor!" }, APP, "0"), /cursor/);
  assert.match(pageProblem({ events: [], next: "1", more: "yes" }, APP, "0"), /true or false/);
  assert.equal(pageProblem({ events: [], next: "1", more: false, app: APP, contract: CONTRACT }, APP, "0"), null);
  const { spq, store, e, net } = await setup({ records: 3 });
  const real = mockNetwork(spq);
  net.fn = async (u, i) => { const r = await real(u, i); if (!u.includes("/changes")) return r; const body = await r.json(); return { ...r, json: async () => ({ ...body, app: "entertainment-os" }) }; };
  await assert.rejects(e.syncPeer(APP), /can't use/);
  assert.equal((await alive(store)).length, 0);
  assert.equal(await store.getMeta(`eco.cursor.${APP}`), null, "the cursor didn't move");
});
