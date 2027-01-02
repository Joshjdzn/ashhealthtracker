// Sprint 12 §1 (independent review): the offline outbox. Nothing is silently discarded (limit, storage failure,
// expiry), two tabs can't overwrite each other's pending edit, a privacy permission taken away removes those entries
// from the device, a discard reaches every tab, and the server tells a page when its session was ended elsewhere.
// The browser side (close, reopen, conflict, session end, privacy change) is exercised in the Playwright run
// (docs/TEST_REPORT.md, workflow G2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { keepUnsent, dropUnsent, unsent, pruneUnsent, purgeUnsent, discardUnsent, discardedAt, tabId, withLock, mayKeep, OUTBOX_MAX, DISCARD_KEY } from "../js/hq/outbox.js";
import { groupOf } from "../js/hq/records.js";

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

test("two tabs editing one record offline both keep their edit; forgetting one leaves the other", () => {
  const s = mem();
  assert.deepEqual(keepUnsent(s, { kind: "task", rec: { id: "t1", title: "from tab A" }, base: "v1", tab: "A" }), { ok: true });
  assert.deepEqual(keepUnsent(s, { kind: "task", rec: { id: "t1", title: "from tab B" }, base: "v1", tab: "B" }), { ok: true });
  keepUnsent(s, { kind: "task", rec: { id: "t1", title: "from tab A, again" }, base: "v1", tab: "A" });
  assert.deepEqual(unsent(s).map((e) => `${e.tab}:${e.rec.title}`).sort(), ["A:from tab A, again", "B:from tab B"], "one per tab, latest per tab");
  dropUnsent(s, "task", "t1", "A");
  assert.deepEqual(unsent(s).map((e) => e.tab), ["B"]);
  dropUnsent(s, "task", "t1");
  assert.equal(unsent(s).length, 0, "no tab: every tab's entry");
});

test("a storage that fills up mid-way reports it; nothing already kept is lost", () => {
  const s = mem();
  keepUnsent(s, { kind: "task", rec: { id: "a" } });
  const full = { ...s, setItem: () => { throw Object.assign(new Error("QuotaExceededError"), { name: "QuotaExceededError" }); } };
  assert.deepEqual(keepUnsent(full, { kind: "task", rec: { id: "b" } }), { ok: false, reason: "storage" });
  assert.deepEqual(unsent(s).map((e) => e.rec.id), ["a"]);
});

test("the limit refuses new entries instead of pushing older ones out", () => {
  const s = mem();
  for (let i = 0; i < OUTBOX_MAX; i++) assert.equal(keepUnsent(s, { kind: "note", rec: { id: `n${i}` } }).ok, true);
  assert.deepEqual(keepUnsent(s, { kind: "note", rec: { id: "extra" } }), { ok: false, reason: "full" });
  assert.ok(keepUnsent(s, { kind: "note", rec: { id: "n0", title: "newer edit of a stored one" } }).ok, "replacing an entry that's already there still works at the limit");
  assert.equal(unsent(s)[0].rec.id !== undefined && unsent(s).length, OUTBOX_MAX);
});

test("expired entries are handed back whole (to become Action Center items), not deleted", () => {
  const s = mem();
  keepUnsent(s, { kind: "task", rec: { id: "old", title: "Written on the plane" }, base: "b1", at: "2027-01-01T08:00:00Z" });
  const r = pruneUnsent(s, Date.parse("2027-01-12T08:00:00Z"));
  assert.equal(r.expired.length, 1);
  assert.deepEqual({ id: r.expired[0].rec.id, title: r.expired[0].rec.title, base: r.expired[0].base }, { id: "old", title: "Written on the plane", base: "b1" });
  assert.equal(unsent(s).length, 0);
});

test("taking a privacy permission away removes those entries from the device at once", () => {
  const s = mem();
  let local = { journal: true };
  keepUnsent(s, { kind: "journal", rec: { id: "j1", text: "private" } });
  keepUnsent(s, { kind: "task", rec: { id: "t1", title: "ordinary" } });
  const allowed = (e) => mayKeep(groupOf(e.kind, e.rec), local, true);
  assert.equal(purgeUnsent(s, allowed).length, 0, "still allowed: nothing removed");
  local = {};
  const gone = purgeUnsent(s, allowed);
  assert.deepEqual(gone.map((e) => e.rec.id), ["j1"]);
  assert.deepEqual(unsent(s).map((e) => e.rec.id), ["t1"]);
  assert.ok(!JSON.stringify([...s.m.values()]).includes("private"), "the private text is gone from storage");
  // switching "keep unsent changes on this device" off removes everything
  assert.deepEqual(purgeUnsent(s, (e) => mayKeep(groupOf(e.kind, e.rec), local, false)).map((e) => e.rec.id), ["t1"]);
  assert.equal(unsent(s).length, 0);
});

test("a discard clears storage and leaves a marker every tab sees", () => {
  const s = mem();
  keepUnsent(s, { kind: "task", rec: { id: "a" } });
  keepUnsent(s, { kind: "task", rec: { id: "b" } });
  assert.equal(discardUnsent(s, 1_800_000_000_000), 2);
  assert.equal(unsent(s).length, 0);
  assert.equal(discardedAt(s), 1_800_000_000_000);
  assert.equal(s.getItem(DISCARD_KEY), "1800000000000");
});

test("a tab keeps its id for its life; the lock runs once when the browser has no Web Locks", async () => {
  const ss = mem();
  const a = tabId(ss), b = tabId(ss);
  assert.ok(a && a === b);
  let runs = 0;
  await withLock("x", async () => { runs += 1; });
  assert.equal(runs, 1);
});

test("the server says when a session was ended from another device (so the page clears private local data)", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { openStore } = await import("../server/db.mjs");
  const { createApp } = await import("../server/app.mjs");
  const dir = await mkdtemp(join(tmpdir(), "ash-s12off-"));
  const store = await openStore({ file: join(dir, "d.json") });
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createApp({ store, root, password: "hunter2-long-enough", secret: "o".repeat(40), tokenKey: "t".repeat(48), requireAuth: true, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const sign = async (ip) => { const r = await fetch(`${base}/login`, { method: "POST", redirect: "manual", body: "password=hunter2-long-enough", headers: { "content-type": "application/x-www-form-urlencoded", "x-real-ip": ip } }); return `ash_session=${(r.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).find((c) => c.startsWith("ash_session=")).split("=").slice(1).join("=")}`; };
    const phone = await sign("198.51.100.20"), laptop = await sign("198.51.100.21");
    const sessions = (await (await fetch(`${base}/api/security/sessions`, { headers: { cookie: laptop } })).json()).sessions;
    const phoneId = sessions.find((x) => !x.current).id;
    assert.equal((await fetch(`${base}/api/security/sessions/${phoneId}`, { method: "DELETE", headers: { cookie: laptop } })).status, 200);
    const r = await fetch(`${base}/api/state`, { headers: { cookie: phone } });
    assert.equal(r.status, 401);
    assert.equal((await r.json()).signedOutElsewhere, true, "the phone learns it was signed out from elsewhere");
    const none = await fetch(`${base}/api/state`);
    assert.equal((await none.json()).signedOutElsewhere, undefined, "a request with no session isn't told anything more");
  } finally { await server.shutdown(); await rm(dir, { recursive: true, force: true }); }
});
