// Sprint 12 §1 (independent review): credential revocation races in server/companion.mjs and server/ecosystem.mjs.
// The review reproduced it: a request read the key list, a revocation landed, then the request wrote its stale copy
// back (to note "last used") and the revoked key worked again. These tests force that exact interleaving with a
// gate on the store (deterministic, no timing), plus simultaneous creation, rotation, disconnect and a rate limit
// that holds across two workers sharing one store.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../server/db.mjs";
import { createVault } from "../server/vault.mjs";
import { createCompanion } from "../server/companion.mjs";
import { createEcosystem } from "../server/ecosystem.mjs";
import { prune } from "../server/credstore.mjs";

let dir, n = 0;
before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-s12cred-")); });
after(async () => { await rm(dir, { recursive: true, force: true }); });
const vault = createVault({ secret: "k".repeat(32) });
const fresh = async () => openStore({ file: join(dir, `c${n++}.json`) });
const req = (key) => ({ headers: { authorization: `Bearer ${key}` } });

/** Hold the next read of a setting until released: → { reached, release } */
function gate(store, metaKey) {
  const real = store.getMeta.bind(store);
  let release, hit;
  const held = new Promise((r) => { release = r; });
  const reached = new Promise((r) => { hit = r; });
  let armed = true;
  store.getMeta = async (k) => {
    const v = await real(k);
    if (armed && k === metaKey) { armed = false; hit(); await held; }
    return v;
  };
  return { reached, release: () => { release(); store.getMeta = real; } };
}

/* ── companion keys ─────────────────────────────────────────────────── */
test("companion: a request that read the keys before a revocation can't bring the key back", async () => {
  const store = await fresh();
  const c = createCompanion({ store, vault });
  const d = await c.create("Phone", ["glance"]);
  // make lastUsedAt due, so the old code would have written the list back
  const g = gate(store, "companion.devices");
  const pending = c.auth(req(d.key), "glance"); // reads the list, then waits at the gate
  await g.reached;
  assert.equal(await c.revoke(d.id), true, "revoked while the request was part-way");
  g.release();
  const r = await pending;
  assert.equal(r.status, 401, "decided again under the lock: the revocation wins");
  const stored = (await store.getMeta("companion.devices")).find((x) => x.id === d.id);
  assert.ok(stored.revokedAt, "still revoked after the stale request finished");
  assert.equal((await c.auth(req(d.key), "glance")).status, 401, "and every later request is refused");
});

test("companion: usage notes change only usage fields; a revocation between read and write survives", async () => {
  const store = await fresh();
  let t = Date.parse("2027-01-05T10:00:00Z");
  const c = createCompanion({ store, vault, now: () => t });
  const d = await c.create("Widget", ["glance", "capture"]);
  assert.ok((await c.auth(req(d.key), "glance")).device, "works");
  const before = (await store.getMeta("companion.devices"))[0];
  assert.ok(before.lastUsedAt && before.use.n === 1);
  t += 61_000; // lastUsedAt is due again
  const g = gate(store, "companion.devices");
  const pending = c.auth(req(d.key), "capture");
  await g.reached;
  // a concurrent scope change is security state: simulate one landing (straight through the atomic update)
  await store.updateMeta("companion.devices", (l) => l.map((x) => ({ ...x, scopes: ["glance"] })));
  g.release();
  assert.equal((await pending).status, 403, "the narrowed scope is what decides");
  const after1 = (await store.getMeta("companion.devices"))[0];
  assert.deepEqual(after1.scopes, ["glance"], "the request didn't write its old copy (with capture) back");
  assert.equal(after1.hash, before.hash);
});

test("companion: keys made at the same moment are all kept; revokes racing creates lose nothing", async () => {
  const store = await fresh();
  const c = createCompanion({ store, vault });
  const made = await Promise.all(Array.from({ length: 12 }, (_, i) => c.create(`Device ${i}`, ["glance"])));
  const list = await store.getMeta("companion.devices");
  assert.equal(list.length, 12, "none lost");
  assert.deepEqual(new Set(list.map((x) => x.id)), new Set(made.map((x) => x.id)));
  const mixed = await Promise.all([...made.slice(0, 6).map((m) => c.revoke(m.id)), ...Array.from({ length: 4 }, (_, i) => c.create(`Later ${i}`, ["capture"]))]);
  assert.deepEqual(mixed.slice(0, 6), [true, true, true, true, true, true]);
  const after2 = await store.getMeta("companion.devices");
  assert.equal(after2.length, 16);
  assert.equal(after2.filter((x) => x.revokedAt).length, 6, "exactly the revoked ones");
  for (const m of made.slice(6)) assert.ok((await c.auth(req(m.key), "glance")).device, "the rest still work");
});

test("companion: the rate limit holds across two workers sharing one store", async () => {
  const store = await fresh();
  const t = Date.parse("2027-01-05T10:00:00Z");
  const w1 = createCompanion({ store, vault, now: () => t }), w2 = createCompanion({ store, vault, now: () => t });
  const d = await w1.create("Shortcut", ["glance"]);
  const results = await Promise.all(Array.from({ length: 70 }, (_, i) => (i % 2 ? w1 : w2).auth(req(d.key), "glance")));
  const ok = results.filter((r) => r.device).length, slow = results.filter((r) => r.status === 429);
  assert.equal(ok, 60, "60 a minute in total, not 60 per worker");
  assert.equal(slow.length, 10);
  assert.ok(slow.every((r) => r.retryAfter >= 1), "says when to retry");
});

test("companion: revoke all stops every key at once", async () => {
  const store = await fresh();
  const c = createCompanion({ store, vault });
  const ks = await Promise.all([c.create("A", ["glance"]), c.create("B", ["capture"])]);
  assert.equal(await c.revokeAll(), 2);
  for (const k of ks) assert.equal((await c.auth(req(k.key), k.scopes[0])).status, 401);
});

test("pruning keeps every live credential and drops the oldest dead ones first", () => {
  const list = [{ id: "a", revokedAt: "x" }, { id: "b" }, { id: "c", revokedAt: "x" }, { id: "d" }, { id: "e" }];
  assert.deepEqual(prune(list, 3, (x) => !x.revokedAt).map((x) => x.id), ["b", "d", "e"]);
  assert.deepEqual(prune(list, 4, (x) => !x.revokedAt).map((x) => x.id), ["b", "c", "d", "e"]);
  assert.equal(prune(list, 1, (x) => !x.revokedAt).length, 3, "live keys are never dropped to fit");
});

/* ── Ecosystem Bridge keys ──────────────────────────────────────────── */
const eco = (store, t = { t: Date.parse("2027-01-05T10:00:00Z") }) => createEcosystem({ store, vault, now: () => t.t, fetchImpl: async () => { throw new Error("no network in this test"); } });

test("bridge: a peer request that read the keys before a revocation can't bring the key back", async () => {
  const store = await fresh();
  const e = eco(store);
  const k = await e.issueKey("specular-hq");
  const g = gate(store, "eco.keys");
  const pending = e.authPeer(req(k.key));
  await g.reached;
  assert.equal(await e.revokeKey(k.id), true);
  g.release();
  assert.equal((await pending).status, 401, "the revocation wins");
  assert.ok((await store.getMeta("eco.keys")).find((x) => x.id === k.id).revokedAt, "and stays");
  assert.equal((await e.authPeer(req(k.key))).status, 401);
});

test("bridge: simultaneous issues keep every key; rotation can't revive a revoked key or rotate twice", async () => {
  const store = await fresh();
  const e = eco(store);
  const ks = await Promise.all(Array.from({ length: 8 }, (_, i) => e.issueKey(i % 2 ? "specular-hq" : "entertainment-os")));
  assert.equal((await e.getKeys()).length, 8, "none lost");
  // two rotations of the same key at once: exactly one wins
  const target = ks[1];
  const rot = await Promise.allSettled([e.issueKey("specular-hq", { rotateOf: target.id }), e.issueKey("specular-hq", { rotateOf: target.id })]);
  assert.equal(rot.filter((r) => r.status === "fulfilled").length, 1, "one rotation");
  assert.equal(rot.find((r) => r.status === "rejected").reason.status, 409, "the other is refused");
  // a revoked key can't be rotated back to life
  await e.revokeKey(ks[3].id);
  await assert.rejects(e.issueKey("specular-hq", { rotateOf: ks[3].id }), (err) => err.status === 409);
  const stored = (await e.getKeys()).find((x) => x.id === ks[3].id);
  assert.ok(stored.revokedAt && !stored.graceUntil, "still revoked, no grace period granted");
  // the rotated key keeps working during its grace period and the new one works too
  const newKey = rot.find((r) => r.status === "fulfilled").value;
  assert.equal((await e.authPeer(req(target.key))).app, "specular-hq");
  assert.equal((await e.authPeer(req(newKey.key))).app, "specular-hq");
});

test("bridge: a revocation racing a usage note survives; the note changes only usage fields", async () => {
  const store = await fresh();
  const t = { t: Date.parse("2027-01-05T10:00:00Z") };
  const e = eco(store, t);
  const k = await e.issueKey("entertainment-os");
  await e.authPeer(req(k.key));
  t.t += 11 * 60_000; // lastUsedAt due again (every ten minutes)
  const g = gate(store, "eco.keys");
  const pending = e.authPeer(req(k.key));
  await g.reached;
  await e.revokeKey(k.id);
  g.release();
  await pending;
  const s = (await e.getKeys()).find((x) => x.id === k.id);
  assert.ok(s.revokedAt, "revoked");
  assert.equal(s.hash, (await store.getMeta("eco.keys"))[0].hash);
});

test("bridge: disconnect revokes every key Ash HQ gave that app (and only that app) in one step", async () => {
  const store = await fresh();
  const e = eco(store);
  const mine = await Promise.all([e.issueKey("specular-hq"), e.issueKey("specular-hq")]);
  const other = await e.issueKey("entertainment-os");
  const r = await e.disconnect("specular-hq");
  assert.equal(r.revoked, 2);
  for (const k of mine) assert.equal((await e.authPeer(req(k.key))).status, 401);
  assert.equal((await e.authPeer(req(other.key))).app, "entertainment-os", "the other app's key is untouched");
});

test("bridge: the peer rate limit holds across two workers sharing one store", async () => {
  const store = await fresh();
  const t = { t: Date.parse("2027-01-05T10:00:00Z") };
  const w1 = eco(store, t), w2 = eco(store, t);
  const k = await w1.issueKey("specular-hq");
  const rs = await Promise.all(Array.from({ length: 130 }, (_, i) => (i % 2 ? w1 : w2).authPeer(req(k.key))));
  assert.equal(rs.filter((r) => r.app).length, 120);
  assert.equal(rs.filter((r) => r.status === 429).length, 10);
});

test("settings: updateMeta serialises read-modify-write; a guard refuses a batch when its revision moved", async () => {
  const store = await fresh();
  await Promise.all(Array.from({ length: 50 }, () => store.updateMeta("counter", (v) => (v || 0) + 1)));
  assert.equal(await store.getMeta("counter"), 50, "no increment lost");
  assert.equal((await store.updateMeta("counter", () => undefined)).written, false, "undefined writes nothing");
  await assert.rejects(store.updateMeta("counter", async () => 1), /synchronous/, "an async function is refused");
  await store.setMeta("cfg", { a: { rev: 3 } });
  await assert.rejects(store.putItems([{ guardMeta: "cfg", path: ["a", "rev"], equals: 2 }, { kind: "task", id: "t1", data: { id: "t1", title: "x" } }]), (e) => e.code === "conflict");
  assert.equal(await store.getItem("task", "t1"), null, "nothing written");
  await store.putItems([{ guardMeta: "cfg", path: ["a", "rev"], equals: 3 }, { kind: "task", id: "t1", data: { id: "t1", title: "x" } }]);
  assert.equal((await store.getItem("task", "t1")).title, "x");
});

/* ── sign-in sessions across two workers ────────────────────────────── */
test("sessions: a sign-out on one worker is honoured by another, and that worker's activity can't undo it", async () => {
  const { createApp } = await import("../server/app.mjs");
  const { mergeOne, mergeSessions } = await import("../server/authcore.mjs");
  const { fileURLToPath } = await import("node:url");
  const { dirname } = await import("node:path");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const store = await fresh();
  let T = Date.parse("2027-01-05T10:00:00Z");
  const boot = async () => { const s = await createApp({ store, root, password: "hunter2-long-enough", secret: "w".repeat(40), tokenKey: "q".repeat(48), requireAuth: true, now: () => T, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false }); await new Promise((r) => s.listen(0, r)); return { s, base: `http://127.0.0.1:${s.address().port}` }; };
  const w1 = await boot(), w2 = await boot();
  try {
    const login = await fetch(`${w1.base}/login`, { method: "POST", redirect: "manual", body: "password=hunter2-long-enough", headers: { "content-type": "application/x-www-form-urlencoded", "x-real-ip": "198.51.100.7" } });
    const cookie = `ash_session=${(login.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).find((c) => c.startsWith("ash_session=")).split("=").slice(1).join("=")}`;
    T += 3000;
    assert.equal((await fetch(`${w2.base}/api/state`, { headers: { cookie } })).status, 200, "the other worker accepts the session");
    // signed out on worker 1
    assert.equal((await fetch(`${w1.base}/logout`, { method: "POST", redirect: "manual", headers: { cookie } })).status, 303);
    T += 2500; // worker 2 re-reads within two seconds
    assert.equal((await fetch(`${w2.base}/api/state`, { headers: { cookie } })).status, 401, "worker 2 honours the sign-out");
    T += 6 * 60_000; // worker 2 would now write "last seen" for sessions it knows
    await fetch(`${w2.base}/api/state`, { headers: { cookie } });
    const stored = await store.getMeta("sessions");
    assert.ok(stored.every((s) => s.revokedAt), "nothing brought the session back");
  } finally { await w1.s.shutdown(); await w2.s.shutdown(); }
  // the merge rules themselves
  const a = { id: "x", h: "old", createdAt: "2027-01-01T00:00:00.000Z", lastSeenAt: "2027-01-02T00:00:00.000Z", revokedAt: "2027-01-03T00:00:00.000Z", endedBy: "you" };
  const b = { id: "x", h: "old", createdAt: "2027-01-01T00:00:00.000Z", lastSeenAt: "2027-01-04T00:00:00.000Z" };
  assert.equal(mergeOne(a, b).revokedAt, a.revokedAt, "a sign-out is never undone by a copy without it");
  assert.equal(mergeOne(a, b).lastSeenAt, b.lastSeenAt);
  assert.equal(mergeOne({ ...b, h: "rotated", secAt: "2027-01-05T00:00:00.000Z" }, b).h, "rotated", "a rotated secret wins");
  assert.equal(mergeSessions([a], [{ id: "y", createdAt: "2027-01-01T00:00:00.000Z" }]).length, 2, "sessions another worker made are kept");
});

test("business metrics: where a figure came from is kept (it no longer collides with provenance)", async () => {
  const { cleanRecord } = await import("../js/hq/records.js");
  const r = cleanRecord("bizmetric", { period: "2027-01-01", metric: "revenue", value: 1200, from: "Specular HQ monthly report" });
  assert.equal(r.from, "Specular HQ monthly report");
  assert.equal(r.source, "manual", "provenance is its own field");
  const imported = cleanRecord("bizmetric", { period: "2027-01-01", metric: "revenue", value: 1200, from: "Bank CSV", source: "import" });
  assert.deepEqual([imported.from, imported.source], ["Bank CSV", "import"]);
  // a record saved before the fix that still carries its text in `source` keeps it, moved to `from`
  const legacy = cleanRecord("bizmetric", { period: "2026-12-01", metric: "profit", value: 300, source: "Accountant's summary" });
  assert.deepEqual([legacy.from, legacy.source], ["Accountant's summary", "manual"]);
});

test("sample mode: settings never hold sample references, and exploring keeps settings and outside actions in the tab", async () => {
  const { withoutSamples, cleanHQ } = await import("../js/hq/records.js");
  const hq = { dashboards: [{ id: "d1", widgets: [{ t: "record", p: "demo_task_1" }, { t: "metric", p: "steps" }] }], actions: { dismiss: { "radar:demo_op1": "2027-01-05", "radar:op_real1": "2027-01-05" } }, pinned: ["demo_x", "ta_realid1"], note: "a demo_ in the middle stays" };
  const out = withoutSamples(hq);
  assert.deepEqual(out.dashboards[0].widgets, [{ t: "metric", p: "steps" }]);
  assert.deepEqual(Object.keys(out.actions.dismiss), ["radar:op_real1"]);
  assert.deepEqual(out.pinned, ["ta_realid1"]);
  assert.equal(out.note, hq.note);
  assert.ok(cleanHQ(out), "still valid settings");
  // the API client: writes that would change real settings, data or outside services are refused while exploring
  globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const { sampleBlocked } = await import("../js/store.js");
  for (const [m, p] of [["PUT", "/api/hq"], ["PUT", "/api/prefs"], ["POST", "/api/calendar/create"], ["POST", "/api/calendar/rsvp"], ["POST", "/api/mail/send"], ["POST", "/api/automation/apply"], ["PUT", "/api/items/task/x"], ["PUT", "/api/notifications/settings"]]) assert.equal(sampleBlocked(m, p), true, `${m} ${p}`);
  for (const [m, p] of [["GET", "/api/hq"], ["PUT", "/api/password"], ["DELETE", "/api/security/sessions/abc"], ["POST", "/api/backups"], ["PUT", "/api/security/policy"]]) assert.equal(sampleBlocked(m, p), false, `${m} ${p}`);
});

test("re-sealing with the key in use never reverts a row or revives a feed changed meanwhile", async () => {
  const { sealExt } = await import("../server/sealext.mjs");
  const { createRekey } = await import("../server/rekey.mjs");
  const store = await fresh();
  const S = "old-secret-".padEnd(40, "x");
  const oldV = createVault({ secret: S }), newV = createVault({ tokenKey: "n".repeat(48), secret: S });
  sealExt(store, newV);
  // two rows and two feeds sealed with the previous key
  await store.extRaw.extPut("ailog", [{ id: "a1", sort: "1", data: { __s: oldV.seal({ q: "first" }), __k: oldV.keyId } }, { id: "a2", sort: "2", data: { __s: oldV.seal({ q: "second" }), __k: oldV.keyId } }]);
  await store.setMeta("calfeeds", [{ id: "f1", url: oldV.seal("https://example.com/a.ics") }, { id: "f2", url: oldV.seal("https://example.com/b.ics") }]);
  // between the migration's read and its write: a1 is rewritten (with the key in use), f2 is deleted
  const realList = store.extRaw.extList;
  store.extRaw.extList = async (coll, o) => { const page = await realList(coll, o); if (coll === "ailog") await store.extPut("ailog", [{ id: "a1", sort: "1", data: { q: "first, edited" } }]); return page; };
  const realUpd = store.updateMeta.bind(store);
  let once = true;
  store.updateMeta = async (k, fn, o) => { if (k === "calfeeds" && once) { once = false; await realUpd(k, (l) => l.filter((f) => f.id !== "f2")); } return realUpd(k, fn, o); };
  const rk = createRekey({ store, vault: newV, mail: { rethread: async () => {} }, conns: { resealTokens: async () => 0 }, feeds: null, log: { info() {} } });
  const res = await rk.run();
  assert.equal((await store.extGet("ailog", "a1")).data.q, "first, edited", "the newer row wasn't reverted");
  assert.equal((await store.extGet("ailog", "a2")).data.q, "second", "the untouched row moved to the key in use");
  assert.equal((await store.extRaw.extGet("ailog", "a2")).data.__k, newV.keyId);
  assert.equal(res.done.changedMeanwhile, 1, "and it says one row changed meanwhile");
  const feeds = await store.getMeta("calfeeds");
  assert.deepEqual(feeds.map((f) => f.id), ["f1"], "the deleted feed stayed deleted");
  assert.equal(newV.open(feeds[0].url), "https://example.com/a.ics");
});
