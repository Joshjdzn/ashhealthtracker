// Sprint 10, priority zero: the independent review's findings on Sprint 09's automation, fixed at the persistence
// boundary. Revision checks inside the write (a manual edit made between proposal and save is never overwritten),
// idempotent history ids, lease fencing (a worker that lost its lease can't write), true dry runs (read-only store,
// no notifications, schedule untouched), honest partial results, and failed reads never treated as "no records".
// Set TEST_DATABASE_URL to also run the store tests on Postgres (run with --test-concurrency=1).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../server/db.mjs";
import { createVault } from "../server/vault.mjs";
import { sealRecords } from "../server/sealrec.mjs";
import { createJobs, readOnlyStore, backoff } from "../server/jobs.mjs";
import { applyOps, undoLog, autopilotJob, serverProposals, logIdFor } from "../server/autopilotsvc.mjs";
import { stamp } from "../server/storeguard.mjs";

const PG = process.env.TEST_DATABASE_URL;
let dir;
const opened = [];
before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-s10rel-")); });
after(async () => { for (const s of opened) await s.close?.().catch(() => {}); await rm(dir, { recursive: true, force: true }); });
let n = 0;
const fileStore = async () => { const s = await openStore({ file: join(dir, `s${n++}.json`) }); opened.push(s); return s; };
const sealedStore = async () => { const s = await fileStore(); sealRecords(s, createVault({ secret: "r".repeat(32) }), { kinds: ["txn", "autolog", "task"] }).set(true); return s; };
const pgStore = async () => { const s = await openStore({ databaseUrl: PG }); opened.push(s); for (const k of ["txn", "autolog", "task"]) for (const x of await s.listItems(k)) await s.deleteItem(k, x.id); await s.extDeletePrefix("jobrun", ""); return s; };
const kinds = [["file", fileStore], ["sealed file", sealedStore], ...(PG ? [["postgres", pgStore]] : [])];
const iso = (d = "2027-01-10") => `${d}T12:00:00.000Z`;
const tx = (id, o = {}) => ({ id, date: "2027-01-08", amount: -12, kind: "expense", merchant: "Cafe Nove", createdAt: iso(), updatedAt: iso(), ...o });
const seed = async (s) => {
  for (const [i, c] of ["Eating out", "Eating out", "Eating out"].entries()) await s.putItem("txn", `h${i}`, tx(`h${i}`, { category: c, date: `2026-12-1${i}` }));
  await s.putItem("txn", "new1", tx("new1"));
  await s.putItem("txn", "new2", tx("new2", { date: "2027-01-09" }));
};
const quiet = { error() {} };

for (const [label, open] of kinds) {
  test(`${label}: a write names the revision it was computed from; if the record moved, nothing is written`, async () => {
    const s = await open();
    await s.putItem("task", "t1", { id: "t1", title: "v1", updatedAt: iso("2027-01-01") });
    await s.putItem("task", "t2", { id: "t2", title: "other", updatedAt: iso("2027-01-01") });
    // t1 moved to v2 behind the writer's back
    await s.putItem("task", "t1", { id: "t1", title: "v2 (yours)", updatedAt: iso("2027-01-02") });
    await assert.rejects(
      s.putItems([{ kind: "task", id: "t2", data: { id: "t2", title: "changed", updatedAt: iso("2027-01-03") }, expect: iso("2027-01-01") }, { kind: "task", id: "t1", data: { id: "t1", title: "automation", updatedAt: iso("2027-01-03") }, expect: iso("2027-01-01") }]),
      (e) => e.code === "conflict" && e.conflicts.length === 1 && e.conflicts[0].id === "t1" && e.conflicts[0].actual === iso("2027-01-02"),
    );
    assert.equal((await s.getItem("task", "t1")).title, "v2 (yours)", "your edit stays");
    assert.equal((await s.getItem("task", "t2")).title, "other", "and nothing else in the same write was saved");
    // expect null: must not exist yet (the same history entry written twice is refused)
    await s.putItems([{ kind: "autolog", id: "l1", data: { id: "l1", ops: [] }, expect: null }]);
    await assert.rejects(s.putItems([{ kind: "autolog", id: "l1", data: { id: "l1", ops: [1] }, expect: null }]), (e) => e.code === "conflict");
    // the right revision goes through
    await s.putItems([{ kind: "task", id: "t1", data: { id: "t1", title: "v3", updatedAt: iso("2027-01-04") }, expect: iso("2027-01-02") }]);
    assert.equal((await s.getItem("task", "t1")).title, "v3");
  });

  test(`${label}: fencing: a worker whose lease was taken over can't write or renew; tokens only grow`, async () => {
    const s = await open();
    const name = `fence-${label}-${Date.now()}`;
    const at = Date.now();
    const a = await s.acquireLease(name, "worker-a", 1000, at);
    assert.ok(a >= 1);
    assert.equal(await s.acquireLease(name, "worker-a", 1000, at + 10), a, "renewing while held keeps the token");
    assert.equal(await s.acquireLease(name, "worker-b", 1000, at + 20), 0, "held: another worker can't take it");
    // a stalls past its lease; b takes over
    const b = await s.acquireLease(name, "worker-b", 60_000, at + 5000);
    assert.ok(b > a, "the new holder's token is higher");
    assert.equal(await s.renewLease(name, "worker-a", a, 1000, at + 5001), false, "the stale worker's heartbeat fails");
    await s.putItem("task", "f1", { id: "f1", title: "b's work", updatedAt: iso() });
    await assert.rejects(s.putItems([{ kind: "task", id: "f1", data: { id: "f1", title: "stale a" } }], { fence: { name, holder: "worker-a", token: a }, at: at + 5002 }), (e) => e.code === "lease-lost");
    await assert.rejects(s.putMeta("job.x", { stale: true }, { fence: { name, holder: "worker-a", token: a }, at: at + 5002 }), (e) => e.code === "lease-lost");
    assert.equal((await s.getItem("task", "f1")).title, "b's work");
    assert.equal(await s.getMeta("job.x"), null);
    await s.putItems([{ kind: "task", id: "f1", data: { id: "f1", title: "b again" } }], { fence: { name, holder: "worker-b", token: b }, at: at + 5003 });
    assert.equal((await s.getItem("task", "f1")).title, "b again");
    // released and taken again: a new token, so nothing from before the release can write
    await s.releaseLease(name, "worker-b");
    const b2 = await s.acquireLease(name, "worker-b", 60_000, at + 6000);
    assert.ok(b2 > b);
    await assert.rejects(s.putItems([{ kind: "task", id: "f1", data: { id: "f1", title: "old b" } }], { fence: { name, holder: "worker-b", token: b }, at: at + 6001 }), (e) => e.code === "lease-lost");
  });

  test(`${label}: a manual edit between proposal and save is never overwritten (the review's scenario)`, async () => {
    const s = await open();
    await seed(s);
    await s.setMeta("hq", { autopilot: { levels: { categorize: "auto" } } });
    // the proposals are computed now (they see new1 and new2 uncategorised)...
    const { props, seen } = await serverProposals({ store: s, at: Date.parse(iso()) });
    const ops = props.find((p) => p.det === "categorize").ops;
    assert.equal(ops.length, 2);
    // ...then, while Autopilot is about to save, you categorise new1 yourself: the edit lands just before the write
    const put = s.putItems.bind(s);
    let once = true;
    s.putItems = async (entries, o) => {
      if (once) { once = false; const mine = await s.getItem("txn", "new1"); await s.putItem("txn", "new1", { ...mine, category: "Coffee", catBy: "you", updatedAt: stamp(mine.updatedAt, Date.now()) }); }
      return put(entries, o);
    };
    const r = await applyOps({ store: s, det: "categorize", ops, seen, at: Date.parse(iso()) });
    s.putItems = put;
    assert.equal((await s.getItem("txn", "new1")).category, "Coffee", "your edit is kept");
    assert.equal((await s.getItem("txn", "new1")).catBy, "you");
    assert.equal(r.conflicts.length, 1, "and reported as a conflict");
    assert.equal(r.conflicts[0].op.id, "new1");
    assert.equal((await s.getItem("txn", "new2")).category, "Eating out", "the other change was saved");
    assert.equal(r.changes, 2, "category and source on new2 only");
    assert.deepEqual(r.logs[0].ops.map((o) => o.id), ["new2", "new2"], "history holds only what was saved");
  });
}

test("the scheduled path carries the revisions it saw: an edit made while the job runs is left alone, and the run says so", async () => {
  const s = await fileStore();
  await seed(s);
  await s.setMeta("hq", { autopilot: { levels: { categorize: "auto" } } });
  const j = createJobs({ store: s, tickMs: 1e9, log: quiet });
  j.register(autopilotJob({ store: s }));
  // after the proposals are computed the job reads its history (listItems("autolog")): edit new1 at that moment
  const list = s.listItems.bind(s);
  s.listItems = async (k) => { if (k === "autolog") { const mine = await s.getItem("txn", "new1"); await s.putItem("txn", "new1", { ...mine, category: "Coffee", catBy: "you", updatedAt: stamp(mine.updatedAt, Date.now()) }); s.listItems = list; } return list(k); };
  const r = await j.run("autopilot", { trigger: "schedule" });
  assert.equal(r.status, "ok");
  assert.equal((await s.getItem("txn", "new1")).category, "Coffee", "not overwritten");
  assert.equal((await s.getItem("txn", "new2")).category, "Eating out");
  const row = (await j.history()).runs[0];
  assert.equal(row.counts.conflicted, 1);
  assert.equal(row.conflicts[0].id, "new1");
  assert.match(row.explain.join(" "), /Left alone .*changed it/);
});

test("the same change applied twice at once (two workers, a retried request) is saved once", async () => {
  const s = await fileStore();
  await seed(s);
  const ops = [{ kind: "txn", id: "new1", set: { category: "Eating out", catBy: "history" } }];
  const [a, b] = await Promise.all([applyOps({ store: s, det: "categorize", ops }), applyOps({ store: s, det: "categorize", ops })]);
  assert.equal([a, b].filter((r) => r.log).length, 1, "one of them wrote");
  assert.equal((await s.listItems("autolog")).length, 1, "one history entry");
  assert.equal((await s.listItems("autolog"))[0].id, logIdFor("categorize", new Set(["categorize:txn:new1:catBy+category"]), 0), "its id comes from the change itself");
});

test("undo is conflict-safe: if a record moves while undoing, nothing is changed and you're told", async () => {
  const s = await fileStore();
  await seed(s);
  const r = await applyOps({ store: s, det: "categorize", ops: [{ kind: "txn", id: "new1", set: { category: "Eating out", catBy: "history" } }] });
  const put = s.putItems.bind(s);
  let once = true;
  s.putItems = async (entries, o) => { if (once) { once = false; const t = await s.getItem("txn", "new1"); await s.putItem("txn", "new1", { ...t, note: "edited meanwhile", updatedAt: stamp(t.updatedAt, Date.now()) }); } return put(entries, o); };
  const u = await undoLog({ store: s, id: r.log.id });
  s.putItems = put;
  assert.equal(u.error, "conflict");
  assert.equal((await s.getItem("txn", "new1")).note, "edited meanwhile");
  assert.equal((await s.getItem("autolog", r.log.id)).undoneAt, undefined, "not marked undone");
  const again = await undoLog({ store: s, id: r.log.id });
  assert.equal(again.restored, 1, "trying again works against what's there now");
  assert.equal((await s.getItem("txn", "new1")).category, undefined);
  assert.equal((await s.getItem("txn", "new1")).note, "edited meanwhile", "and keeps your edit");
});

test("a worker that loses its lease mid-run stops: its writes are refused and the new owner's state stands", async () => {
  const s = await fileStore();
  let clock = Date.parse(iso());
  let release;
  const gate = new Promise((r) => { release = r; });
  const j = createJobs({ store: s, now: () => clock, tickMs: 1e9, leaseMs: 60_000, holder: "worker-a", log: quiet });
  j.register({ id: "slow", label: "Slow", run: async ({ fence, store }) => { await gate; await store.putItems([{ kind: "task", id: "w", data: { id: "w", title: "from a" } }], { fence, at: clock }); return { summary: "wrote", changes: 1 }; } });
  const running = j.run("slow", { trigger: "manual" });
  await new Promise((r) => setTimeout(r, 20));
  // a stalls past its lease; b takes over the job and finishes it
  clock += 120_000;
  const tokenB = await s.acquireLease("job:slow", "worker-b", 60_000, clock);
  assert.ok(tokenB > 1);
  await s.putMeta("job.slow", { runs: 5, failures: 0, lastSummary: "b finished it" }, { fence: { name: "job:slow", holder: "worker-b", token: tokenB }, at: clock });
  release();
  const r = await running;
  assert.equal(r.status, "lost");
  assert.equal(await s.getItem("task", "w"), null, "a's write was refused");
  assert.equal((await s.getMeta("job.slow")).lastSummary, "b finished it", "a didn't overwrite b's state");
  assert.equal((await j.history()).runs[0].status, "lost");
});

test("dry runs are read-only: no record, no summary, no notification, schedule and success time untouched", async () => {
  const s = await fileStore();
  await seed(s);
  await s.setMeta("hq", { autopilot: { levels: { categorize: "auto" } } });
  let notified = 0;
  const j = createJobs({ store: s, tickMs: 1e9, log: quiet });
  j.register(autopilotJob({ store: s, onProposals: async () => { notified++; } }));
  const before = await s.getMeta("job.autopilot");
  const r = await j.run("autopilot", { trigger: "manual", dry: true });
  assert.equal(r.status, "dry");
  assert.match(r.summary, /Would make 2 changes/);
  assert.equal(notified, 0, "no notification");
  assert.equal(await s.getMeta("autopilot.summary"), null, "no summary written");
  assert.equal((await s.getItem("txn", "new1")).category, undefined);
  assert.equal((await s.listItems("autolog")).length, 0);
  assert.deepEqual(await s.getMeta("job.autopilot"), before, "state (schedule, success time, failures) untouched");
  assert.equal((await j.history()).runs[0].status, "dry");
  // a job that tries to write during a dry run is stopped, and nothing is written
  j.register({ id: "naughty", label: "Writes", run: async ({ store }) => { await store.putItem("task", "x", { id: "x" }); return { changes: 1 }; } });
  const bad = await j.run("naughty", { trigger: "manual", dry: true });
  assert.equal(bad.status, "failed");
  assert.equal(await s.getItem("task", "x"), null);
  await assert.rejects(readOnlyStore(s).setMeta("k", 1), (e) => e.code === "dry-write");
  // simulation mode keeps its own clock: the real schedule isn't moved
  const j2 = createJobs({ store: s, tickMs: 1e9, settings: async () => ({ simulate: true }), log: quiet });
  j2.register(autopilotJob({ store: s, onProposals: async () => { notified++; } }));
  await j2.tick();
  const st = await s.getMeta("job.autopilot");
  assert.ok(st.simNextAt, "simulation schedules its next dry run");
  assert.equal(st.nextAt, before?.nextAt, "the real next run is unchanged");
  assert.equal(st.lastOkAt, before?.lastOkAt, "and no success was recorded");
  assert.equal(notified, 0);
  // then the real run happens for real
  const real = await j.run("autopilot", { trigger: "manual" });
  assert.equal(real.changes, 4);
  assert.equal(notified, 1);
});

test("a run that saves some changes and then fails is reported as partial, with what was saved and can be undone", async () => {
  const s = await fileStore();
  let clock = Date.parse(iso());
  const j = createJobs({ store: s, now: () => clock, tickMs: 1e9, log: quiet });
  j.register({ id: "two", label: "Two batches", run: async () => ({ summary: "one of two", changes: 3, logIds: ["al_a"], failed: [{ det: "b", error: "disk full" }] }) });
  const r = await j.run("two", { trigger: "schedule" });
  assert.equal(r.status, "partial");
  const row = (await j.history()).runs[0];
  assert.equal(row.status, "partial");
  assert.deepEqual(row.counts, { done: 3, failed: 1, skipped: 0, conflicted: 0 });
  assert.equal(row.undo, true);
  assert.equal(row.retry, true);
  assert.match(row.explain.join(" "), /3 changes were saved and can be undone; 1 failed/);
  assert.doesNotMatch(row.explain.join(" "), /Nothing from this run was saved/);
  const st = (await j.status()).jobs[0];
  assert.equal(st.failures, 1);
  assert.equal(st.nextAt, clock + backoff(1), "retried with backoff");
  // a job that throws after saving something says so too
  j.register({ id: "boom", label: "Boom", run: async () => { throw Object.assign(new Error("lost connection"), { partial: { changes: 2, logIds: ["al_b"] } }); } });
  const b = await j.run("boom", { trigger: "schedule" });
  assert.equal(b.status, "partial");
  const brow = (await j.history({ job: "boom" })).runs[0];
  assert.match(brow.explain.join(" "), /2 changes were saved before the failure and can be undone/);
});

test("Autopilot across detectors: one check fails after another saved; history and records agree", async () => {
  const s = await fileStore();
  await seed(s);
  // a trip with an uncategorised foreign purchase during it, so two trusted checks have work
  await s.putItem("trip", "tr1", { id: "tr1", name: "Lisbon", start: "2026-12-20", end: "2026-12-28", currency: "EUR", status: "booked", createdAt: iso(), updatedAt: iso() });
  await s.putItem("txn", "eu1", tx("eu1", { origCurrency: "EUR", merchant: "Pastelaria", category: "Dining", date: "2026-12-22" }));
  await s.setMeta("hq", { autopilot: { levels: { categorize: "auto", tripexp: "auto" } } });
  const j = createJobs({ store: s, tickMs: 1e9, log: quiet });
  j.register(autopilotJob({ store: s }));
  const { props } = await serverProposals({ store: s, at: Date.now() });
  const dets = [...new Set(props.filter((p) => ["categorize", "tripexp"].includes(p.det) && p.ops?.length).map((p) => p.det))];
  assert.equal(dets.length, 2, "both checks have changes to make");
  let calls = 0;
  s.failWrite = () => { calls += 1; if (calls === 2) throw new Error("connection reset (simulated)"); };
  const r = await j.run("autopilot", { trigger: "schedule" });
  s.failWrite = null;
  assert.equal(r.status, "partial");
  const logs = await s.listItems("autolog");
  assert.equal(logs.length, 1, "the first check's history entry");
  assert.equal(r.changes, logs[0].ops.length, "the run reports exactly what its history holds");
  for (const o of logs[0].ops) assert.equal(String((await s.getItem(o.kind, o.id))[o.field]), o.to, "and every change in it is really saved");
  const row = (await j.history()).runs[0];
  assert.deepEqual(row.logIds, [logs[0].id]);
  assert.equal(row.counts.failed, 1);
});

test("a failed read stops the run; it's never treated as 'no records' (and the last summary isn't replaced by zeros)", async () => {
  const s = await fileStore();
  await seed(s);
  await s.setMeta("autopilot.summary", { at: iso("2027-01-09"), total: 7, review: 3 });
  const j = createJobs({ store: s, tickMs: 1e9, log: quiet });
  j.register(autopilotJob({ store: s }));
  const list = s.listItems.bind(s);
  s.listItems = async (k) => { if (k === "bill") throw new Error("connection refused (simulated)"); return list(k); };
  const r = await j.run("autopilot", { trigger: "schedule" });
  s.listItems = list;
  assert.equal(r.status, "failed");
  assert.match(r.summary, /Couldn't read your bill records/);
  assert.equal((await s.getMeta("autopilot.summary")).total, 7, "the last good summary stands");
  assert.equal((await s.listItems("autolog")).length, 0);
  // an unreachable Inbox is reported as unavailable, not as "no bookings"
  const { inputs } = await serverProposals({ store: s, mail: { list: async () => { throw new Error("offline"); } }, at: Date.now() });
  assert.equal(inputs.inbox, "unavailable");
});

test("stamp: a new revision is always after the one it replaces, even in the same millisecond", () => {
  const t = Date.parse(iso());
  assert.equal(stamp(iso(), t), new Date(t + 1).toISOString());
  assert.equal(stamp(null, t), new Date(t).toISOString());
  assert.equal(stamp(iso("2020-01-01"), t), new Date(t).toISOString());
});

test("settings that can't be read make automatic runs skip (fail safe); a run you start still works", async () => {
  const s = await fileStore();
  let ran = 0;
  const j = createJobs({ store: s, tickMs: 1e9, settings: async () => { throw new Error("database unavailable"); }, log: quiet });
  j.register({ id: "job", label: "Job", run: async () => { ran++; return { summary: "ran" }; } });
  const t = await j.tick();
  assert.equal(t.error, "settings-unreadable");
  assert.equal(ran, 0, "nothing scheduled when it can't tell whether you paused it");
  assert.equal((await j.run("job", { trigger: "sync" })).status, "unavailable");
  assert.equal((await j.run("job", { trigger: "manual" })).status, "ok");
  assert.equal(ran, 1);
});

test("data states: missing, not synced, unavailable, failed, stale, restricted and zero are all told apart", async () => {
  const { dataState, showValue } = await import("../js/hq/datastate.js");
  assert.equal(dataState({ count: 0 }), "none");
  assert.equal(dataState({ count: 3, value: 0 }), "zero");
  assert.equal(dataState({ count: 3, value: 12 }), "ok");
  assert.equal(dataState({ error: true, count: 0 }), "failed", "a failed read is never 'nothing recorded'");
  assert.equal(dataState({ restricted: true, count: 5 }), "restricted");
  assert.equal(dataState({ source: { connected: true, lastSync: null }, count: 0 }), "unsynced");
  assert.equal(dataState({ source: { connected: true, status: "unavailable", lastSync: "2027-01-01" }, count: 4 }), "unavailable");
  assert.equal(dataState({ count: 2, value: 5, asOf: "2026-11-01", staleDays: 45, today: "2027-01-01" }), "stale");
  assert.equal(showValue(0, "failed").text, "—", "a failed read isn't shown as 0");
  assert.equal(showValue(0, "zero", (v) => `$${v}`).text, "$0");
  assert.equal(showValue(0, "zero").note, "Zero, as recorded");
});

test("revision-aware cache: same lists reuse the answer; a save (a new list) recomputes; callers can't corrupt it", async () => {
  const { memoArgs, cachedBy, stateDeps } = await import("../js/hq/cache.js");
  let runs = 0;
  const total = memoArgs((txns, o) => { runs++; return txns.reduce((a, t) => a + t.amount, 0) * (o.rate || 1); });
  const txns = [{ amount: 1 }, { amount: 2 }];
  assert.equal(total(txns, { rate: 2 }), 6);
  assert.equal(total(txns, { rate: 2 }), 6);
  assert.equal(runs, 1, "identical lists and options: reused");
  const saved = [...txns, { amount: 4 }]; // saveRecord replaces the list it changes
  assert.equal(total(saved, { rate: 2 }), 14);
  assert.equal(runs, 2, "a new list recomputes");
  const st = { library: { txns }, hq: {} };
  let n = 0;
  const a = cachedBy("t", stateDeps({ state: st, today: "2027-01-01" }), () => { n++; return [3, 1, 2]; });
  a.sort();
  const b = cachedBy("t", stateDeps({ state: st, today: "2027-01-01" }), () => { n++; return [3, 1, 2]; });
  assert.equal(n, 1);
  assert.deepEqual(b, [3, 1, 2], "a caller's in-place sort didn't change the cached answer");
  cachedBy("t", stateDeps({ state: st, today: "2027-01-02" }), () => { n++; return []; });
  assert.equal(n, 2, "a new day recomputes");
  cachedBy("t", stateDeps({ state: { ...st, library: { txns: saved } }, today: "2027-01-02" }), () => { n++; return []; });
  assert.equal(n, 3, "a save recomputes");
});
