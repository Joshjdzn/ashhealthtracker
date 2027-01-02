// Sprint 11: Ecosystem Bridge 2.0. The step-by-step contract check against MOCK peers (server/ecomock.mjs), which
// is always labelled as not live; ecosystem search over received copies, limited to what you still receive; and the
// heavy-business-week insight. None of this proves a live link with the real apps: they weren't available.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { mockPeer, mockNetwork } from "../server/ecomock.mjs";
import { VERIFY_CHECKS, verifySummary } from "../js/hq/ecosystem.js";
import { coordinate } from "../js/hq/orchestrator.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir, n = 0;
before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-s11eco-")); });
after(async () => { await rm(dir, { recursive: true, force: true }); });

async function boot(peers) {
  const store = await openStore({ file: join(dir, `e${n++}.json`) });
  const server = await createApp({ store, root, password: "", secret: "e".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false, ecosystemFetch: mockNetwork(...peers) });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body) => { const send = body || ((method === "POST" || method === "PUT") ? {} : null); const r = await fetch(base + path, { method, headers: send ? { "content-type": "application/json" } : {}, body: send ? JSON.stringify(send) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
  return { store, call, close: () => server.shutdown() };
}
async function connected(peer, receive = ["business.deadlines"]) {
  const a = await boot([peer]);
  await a.call("PUT", `/api/ecosystem/peers/${peer.app}`, { url: `https://${peer.app}.mockpeer.dev`, receive: Object.fromEntries(receive.map((c) => [c, true])) });
  await a.call("POST", `/api/ecosystem/peers/${peer.app}/key`, { key: peer.key });
  return a;
}
const byId = (v) => Object.fromEntries(v.checks.map((c) => [c.id, c]));

test("contract check: a well-behaved app passes step by step, and the run is labelled as not live", async () => {
  const spq = mockPeer("specular-hq");
  spq.emit("business.deadlines", "d1", { title: "Pitch deck", due: "2027-01-09" });
  spq.emit("business.deadlines", "d0", null, { op: "delete", rev: 2 });
  spq.emit("business.meetings", "m1", { title: "Client review", start: "2027-01-06T16:00:00Z", end: "2027-01-06T17:00:00Z" });
  spq.emit("business.meetings", "m2", { title: "Design sync", start: "2027-01-07T16:00:00Z", end: "2027-01-07T17:00:00Z" });
  const a = await connected(spq);
  try {
    const before = await a.store.listItems("bridged");
    // Sprint 12: a snapshot holds current records only, so a deletion is seen after it: one happens at the source
    // while the check reads the snapshot's last page (the contract's way, not a deletion inside the snapshot)
    let calls = 0;
    spq.onChanges = (n, since) => { if (/^\d+$/.test(since) && since !== "0" && ++calls === 1) spq.emit("business.meetings", "m2", null, { op: "delete" }); };
    const r = await a.call("POST", "/api/ecosystem/peers/specular-hq/verify");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const v = r.body, c = byId(v);
    assert.equal(v.live, false, "a test double is never reported as a live connection");
    assert.deepEqual(v.checks.map((x) => x.id), VERIFY_CHECKS.map(([id]) => id));
    for (const id of ["reach", "authRequired", "authKey", "appId", "contract", "versions", "scopes", "envelope", "schemaVersion", "snapshot", "cursor", "pagination", "deletions", "errors"]) assert.equal(c[id].state, "pass", `${id}: ${c[id].detail}`);
    assert.equal(c.retry.state, "untested");
    assert.equal(v.summary.verdict, "works-with-gaps");
    assert.deepEqual(await a.store.listItems("bridged"), before, "checking imports nothing");
    // kept, and shown on the Ecosystem page
    const ov = (await a.call("GET", "/api/ecosystem")).body;
    assert.equal(ov.peers["specular-hq"].verify.summary.verdict, "works-with-gaps");
    // a new address clears the old result
    await a.call("PUT", "/api/ecosystem/peers/specular-hq", { url: "https://specular-hq.mockpeer.dev/v2" });
    assert.equal((await a.call("GET", "/api/ecosystem")).body.peers["specular-hq"].verify, null);
  } finally { await a.close(); }
});

test("contract check: wrong versions, a key the app refuses, an unreachable app and wrong-way categories fail", async () => {
  const spq = mockPeer("specular-hq");
  const a = await connected(spq);
  try {
    spq.mode = "v2";
    let c = byId((await a.call("POST", "/api/ecosystem/peers/specular-hq/verify")).body);
    assert.equal(c.contract.state, "fail");
    assert.equal(c.versions.state, "fail");
    assert.equal(c.envelope.state, "untested", "nothing beyond the handshake is tried when versions don't match");
    spq.mode = null; spq.key = "a-different-key-the-peer-now-expects-0000";
    c = byId((await a.call("POST", "/api/ecosystem/peers/specular-hq/verify")).body);
    assert.equal(c.authKey.state, "fail");
    spq.key = "mock-key-for-tests-only-0000000000"; spq.mode = "down";
    let v = (await a.call("POST", "/api/ecosystem/peers/specular-hq/verify")).body;
    assert.equal(byId(v).reach.state, "fail");
    assert.equal(v.summary.verdict, "problems");
    assert.ok(v.checks.slice(1).every((x) => x.state === "untested" || x.id === "retry"));
    spq.mode = null; spq.offers = ["business.deadlines", "entertainment.activity"];
    c = byId((await a.call("POST", "/api/ecosystem/peers/specular-hq/verify")).body);
    assert.equal(c.scopes.state, "fail");
    assert.match(c.scopes.detail, /entertainment\.activity/);
    spq.offers = ["business.deadlines"]; spq.mode = "429";
    c = byId((await a.call("POST", "/api/ecosystem/peers/specular-hq/verify")).body);
    assert.equal(c.retry.state, "pass", "a slow-down with Retry-After was seen");
  } finally { await a.close(); }
  // nothing set up: nothing is called compatible
  const b = await boot([]);
  try {
    const v = (await b.call("POST", "/api/ecosystem/peers/entertainment-os/verify")).body;
    assert.equal(v.summary.verdict, "not-run");
    assert.match(byId(v).reach.detail, /No address/);
  } finally { await b.close(); }
  assert.equal(verifySummary([]).verdict, "not-run");
});

test("ecosystem search: received copies only, what you still receive, with source, sync time and availability", async () => {
  const spq = mockPeer("specular-hq");
  spq.emit("business.deadlines", "d1", { title: "Pitch deck for Northwind", due: "2027-01-09", url: "https://specular.example/d/1" });
  spq.emit("business.income", "i1", { date: "2027-01-31", amountMinor: 250000, currency: "USD", kind: "distribution", status: "expected", note: "Northwind distribution" });
  const a = await connected(spq, ["business.deadlines", "business.income"]);
  try {
    assert.equal((await a.call("POST", "/api/ecosystem/sync")).body.status, "ok");
    let r = (await a.call("GET", "/api/search?q=northwind")).body;
    assert.ok(r.eco, "ecosystem results come with an all-scope search");
    const dl = r.eco.rows.find((x) => x.type === "deadline");
    assert.equal(dl.source, "Specular HQ");
    assert.equal(dl.avail, "connected");
    assert.equal(dl.ext, "https://specular.example/d/1");
    assert.ok(dl.synced);
    assert.equal(dl.href, "#/ecosystem");
    // money categories follow "Private items in search"
    await a.store.setMeta("hq", { privacy: { searchSensitive: false } });
    r = (await a.call("GET", "/api/search?q=expected")).body;
    assert.equal(r.eco.rows.length, 0, "business income is hidden with private items");
    await a.store.setMeta("hq", {});
    // stop receiving deadlines: they no longer show in search, though the copies stay until you disconnect
    await a.call("PUT", "/api/ecosystem/peers/specular-hq", { receive: { "business.income": true } });
    r = (await a.call("GET", "/api/search?q=pitch")).body;
    assert.equal(r.eco.rows.length, 0);
    // paused: shown as paused
    await a.call("PUT", "/api/ecosystem/peers/specular-hq", { receive: { "business.deadlines": true }, paused: true });
    r = (await a.call("GET", "/api/search?q=pitch")).body;
    assert.equal(r.eco.rows[0].avail, "paused");
    // paging through records alone doesn't repeat the ecosystem search
    r = (await a.call("GET", "/api/search?q=pitch&scope=records")).body;
    assert.equal(r.eco, undefined);
  } finally { await a.close(); }
});

test("a heavy business week ahead, from Specular HQ's workload against its capacity (an estimate)", () => {
  const b = (id, type, payload) => ({ id, app: "specular-hq", type, category: type === "workload" ? "business.workload" : "business.forecast", payload });
  const out = coordinate({ today: "2027-01-04", bridged: [
    b("w1", "workload", { weekStart: "2027-01-11", plannedMinutes: 2880, capacityMinutes: 2400 }),
    b("w2", "workload", { weekStart: "2027-01-18", plannedMinutes: 2450, capacityMinutes: 2400 }),
    b("f3", "forecast", { weekStart: "2027-01-25", forecastMinutes: 3000, confidence: "low" }),
    b("w9", "workload", { weekStart: "2027-03-01", plannedMinutes: 5000, capacityMinutes: 2400 }),
  ] });
  const heavy = out.filter((x) => x.id.startsWith("bizload:"));
  assert.deepEqual(heavy.map((x) => x.id), ["bizload:2027-01-11"], "2% over isn't worth saying; a forecast with no stated capacity isn't judged; March is too far ahead");
  assert.equal(heavy[0].basis, "estimate");
  assert.match(heavy[0].title, /48 h .* planned against 40 h/);
});
