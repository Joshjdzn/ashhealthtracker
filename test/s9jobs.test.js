// Sprint 09: the always-on automation engine. Atomic writes, one worker at a time, retries and backoff, recovery after
// a crash, pause and simulation, dry runs, Autopilot end to end with undo, and a real server process that runs a
// scheduled job with no browser open. Set TEST_DATABASE_URL to also run the store tests on Postgres.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { createJobs, backoff, SCHED_LEASE } from "../server/jobs.mjs";
import { applyOps, undoLog, autopilotJob } from "../server/autopilotsvc.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PG = process.env.TEST_DATABASE_URL;
let dir;
const opened = [];
before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-s9jobs-")); });
after(async () => { for (const s of opened) await s.close?.().catch(() => {}); await rm(dir, { recursive: true, force: true }); });
let n = 0;
const fileStore = async () => { const s = await openStore({ file: join(dir, `s${n++}.json`) }); opened.push(s); return s; };
const pgStore = async () => { const s = await openStore({ databaseUrl: PG }); opened.push(s); for (const k of ["txn", "autolog", "task"]) for (const x of await s.listItems(k)) await s.deleteItem(k, x.id); await s.extDeletePrefix("jobrun", ""); return s; };
const kinds = [["file", fileStore], ...(PG ? [["postgres", pgStore]] : [])];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (d = "2027-01-10") => `${d}T12:00:00.000Z`;
const tx = (id, o = {}) => ({ id, date: "2027-01-08", amount: -12, kind: "expense", merchant: "Cafe Nove", createdAt: iso(), updatedAt: iso(), ...o });

for (const [label, open] of kinds) {
  test(`${label}: putItems saves all or nothing`, async () => {
    const s = await open();
    await s.putItem("task", "t0", { id: "t0", title: "before" });
    if (label === "file") {
      s.failWrite = () => { throw new Error("disk full (simulated)"); };
      await assert.rejects(s.putItems([{ kind: "task", id: "t0", data: { id: "t0", title: "changed" } }, { kind: "autolog", id: "l1", data: { id: "l1" } }]), /disk full/);
      s.failWrite = null;
    } else {
      // a bad second entry (kind can't be null) makes the database refuse the transaction
      await assert.rejects(s.putItems([{ kind: "task", id: "t0", data: { id: "t0", title: "changed" } }, { kind: null, id: "l1", data: { id: "l1" } }]));
    }
    assert.equal((await s.getItem("task", "t0")).title, "before", "the first write was rolled back");
    assert.equal(await s.getItem("autolog", "l1"), null);
    await s.putItems([{ kind: "task", id: "t0", data: { id: "t0", title: "changed" } }, { kind: "autolog", id: "l1", data: { id: "l1" } }]);
    assert.equal((await s.getItem("task", "t0")).title, "changed");
    assert.ok(await s.getItem("autolog", "l1"));
  });

  test(`${label}: a lease has one holder at a time, and a dead holder's lease expires`, async () => {
    const s = await open();
    const name = `t-${label}-${Date.now()}`;
    const at = Date.now();
    const wins = await Promise.all(Array.from({ length: 10 }, (_, i) => s.lease(name, `w${i}`, 60_000, at)));
    assert.equal(wins.filter(Boolean).length, 1, "exactly one of ten concurrent workers got it");
    const winner = `w${wins.indexOf(true)}`;
    assert.equal(await s.lease(name, winner, 60_000, at + 1000), true, "the holder can renew");
    assert.equal(await s.lease(name, "other", 60_000, at + 2000), false);
    assert.equal(await s.lease(name, "other", 60_000, at + 70_000), true, "after it expires, another worker takes over");
    await s.releaseLease(name, "other");
    assert.equal(await s.leaseInfo(name), null);
  });
}

test("two engines on one store: a job runs once, not twice", async () => {
  const s = await (PG ? pgStore() : fileStore());
  const s2 = PG ? await openStore({ databaseUrl: PG }) : s; // on Postgres, a second connection pool = a second process
  if (PG) opened.push(s2);
  // Postgres keeps job state and leases between runs of this file: start clean
  await s.setMeta("job.count", null);
  const held = await s.leaseInfo(SCHED_LEASE); if (held) await s.releaseLease(SCHED_LEASE, held.holder);
  let runs = 0;
  const mk = (store) => { const j = createJobs({ store, tickMs: 1e9, log: { error() {} } }); j.register({ id: "count", label: "Count", every: 60_000, run: async () => { runs++; await wait(120); return { summary: "counted", changes: 1 }; } }); return j; };
  const a = mk(s), b = mk(s2);
  const [ra, rb] = await Promise.all([a.tick(), b.tick()]);
  assert.equal(runs, 1);
  assert.equal([ra.leader, rb.leader].filter(Boolean).length, 1, "one scheduler leader");
  // a manual run while it's running elsewhere is refused, not duplicated
  const slow = a.run("count", { trigger: "manual" });
  await wait(10);
  assert.equal((await b.run("count", { trigger: "manual" })).status, "busy");
  await slow;
  assert.equal(runs, 2);
  await a.stop(); await b.stop();
});

test("failures back off and are recorded; success resets; a crash mid-run is recovered and retried", async () => {
  const s = await fileStore();
  let clock = Date.parse(iso()), fail = 2, ran = 0;
  const j = createJobs({ store: s, now: () => clock, tickMs: 1e9, log: { error() {} } });
  j.register({ id: "flaky", label: "Flaky", every: 30 * 60_000, run: async () => { ran++; if (fail-- > 0) throw new Error("upstream said no"); return { summary: "fine", changes: 1 }; } });
  await j.tick();
  let st = (await j.status()).jobs[0];
  assert.equal(st.failures, 1);
  assert.equal(st.nextAt, clock + backoff(1));
  assert.equal((await j.tick()).ran.length, 0, "not retried before its backoff");
  clock += backoff(1); await j.tick();
  st = (await j.status()).jobs[0];
  assert.equal(st.failures, 2);
  assert.equal(st.nextAt, clock + backoff(2), "backoff doubles");
  clock += backoff(2); await j.tick();
  st = (await j.status()).jobs[0];
  assert.equal(st.failures, 0);
  assert.equal(st.lastSummary, "fine");
  const h = (await j.history()).runs;
  assert.deepEqual(h.map((r) => r.status).sort(), ["failed", "failed", "ok"]);
  assert.match(h.find((r) => r.status === "failed").explain.join(" "), /Nothing from this run was saved/);
  // a worker that died mid-run: its state says running, its lease has run out
  await s.setMeta("job.flaky", { ...(await s.getMeta("job.flaky")), running: { holder: "dead-worker", since: clock - 10_000, trigger: "schedule" }, nextAt: clock + 999_999 });
  const before = ran;
  await j.tick();
  assert.equal(ran, before + 1, "retried at once");
  const runs = (await j.history()).runs;
  assert.ok(runs.some((r) => r.status === "interrupted" && r.holder === "dead-worker"));
  assert.equal(backoff(20), 60 * 60_000, "never more than an hour");
  await j.stop();
});

test("pause all, pause one, and simulate: automatic runs respect them; you can still run by hand", async () => {
  const s = await fileStore();
  let cfg = { paused: true }, runs = [];
  const j = createJobs({ store: s, tickMs: 1e9, settings: async () => cfg, log: { error() {} } });
  j.register({ id: "one", label: "One", run: async ({ dry }) => { runs.push(dry ? "dry" : "real"); return { summary: dry ? "would" : "did", changes: dry ? 0 : 1 }; } });
  j.register({ id: "two", label: "Two", run: async ({ dry }) => { runs.push(dry ? "dry2" : "real2"); return { summary: "ok" }; } });
  await j.tick();
  assert.deepEqual(runs, [], "paused: nothing runs on schedule");
  assert.equal((await j.status()).paused, true);
  assert.equal((await j.run("one", { trigger: "manual" })).status, "ok", "you can still run it yourself");
  cfg = { jobs: { two: { paused: true } } };
  runs = []; await s.setMeta("job.one", null); await j.tick();
  assert.deepEqual(runs, ["real"], "only the paused job is skipped");
  cfg = { simulate: true };
  runs = []; await s.setMeta("job.one", null); await s.setMeta("job.two", null); await j.tick();
  assert.deepEqual(runs.sort(), ["dry", "dry2"], "simulation turns automatic runs into dry runs");
  assert.equal((await j.history({ job: "one" })).runs[0].status, "dry");
  await j.stop();
});

test("history keeps runs that finish in the same millisecond in the order they happened", async () => {
  const s = await fileStore();
  const t = Date.parse("2027-01-05T10:00:00Z"); // a frozen clock: every run finishes at the same instant
  const j = createJobs({ store: s, tickMs: 1e9, now: () => t, log: { error() {} } });
  let k = 0;
  j.register({ id: "one", label: "One", run: async () => ({ summary: `run ${++k}` }) });
  for (let i = 0; i < 12; i++) await j.run("one", { trigger: "manual" });
  const { runs } = await j.history({ job: "one" });
  assert.deepEqual(runs.map((r) => r.summary), Array.from({ length: 12 }, (_, i) => `run ${12 - i}`), "newest first, in order");
  await j.stop();
});

test("sync triggers are combined: several syncs finishing together cause one run", async () => {
  const s = await fileStore();
  let runs = 0;
  const j = createJobs({ store: s, tickMs: 1e9, log: { error() {} } });
  j.register({ id: "after", label: "After sync", afterSync: true, run: async () => { runs++; return { summary: "ok" }; } });
  j.trigger("sync", 50); j.trigger("sync", 50); j.trigger("sync", 50);
  await wait(200);
  assert.equal(runs, 1);
  await j.stop();
});

/* ── Autopilot on the server ── */
const seedTxns = async (s) => {
  for (const [i, c] of [["a", "Eating out"], ["b", "Eating out"], ["c", "Eating out"]].entries()) await s.putItem("txn", `h${i}`, tx(`h${i}`, { category: c[1], date: `2026-12-1${i}` }));
  await s.putItem("txn", "new1", tx("new1"));
  await s.putItem("txn", "new2", tx("new2", { date: "2027-01-09" }));
};

test("applyOps and undoLog are atomic: a failed write leaves records and history untouched", async () => {
  const s = await fileStore();
  await seedTxns(s);
  const ops = [{ kind: "txn", id: "new1", set: { category: "Eating out", catBy: "history" } }, { kind: "txn", id: "new2", set: { category: "Eating out", catBy: "history" } }];
  s.failWrite = () => { throw new Error("database write failed (simulated)"); };
  await assert.rejects(applyOps({ store: s, det: "categorize", ops, at: Date.parse(iso()) }), /simulated/);
  s.failWrite = null;
  assert.equal((await s.getItem("txn", "new1")).category, undefined, "no record changed");
  assert.equal((await s.listItems("autolog")).length, 0, "no history written");
  const r = await applyOps({ store: s, det: "categorize", ops, at: Date.parse(iso()) });
  assert.equal(r.log.ops.length, 4);
  assert.equal((await s.getItem("txn", "new1")).category, "Eating out");
  assert.equal((await s.getItem("txn", "new1")).hist.at(-1).by, "autopilot");
  s.failWrite = () => { throw new Error("database write failed (simulated)"); };
  await assert.rejects(undoLog({ store: s, id: r.log.id }), /simulated/);
  s.failWrite = null;
  assert.equal((await s.getItem("txn", "new1")).category, "Eating out", "a failed undo changes nothing");
  assert.equal((await s.getItem("autolog", r.log.id)).undoneAt, undefined);
  const u = await undoLog({ store: s, id: r.log.id });
  assert.equal(u.restored, 2);
  assert.equal((await s.getItem("txn", "new1")).category, undefined);
  assert.ok((await s.getItem("autolog", r.log.id)).undoneAt);
  assert.equal((await undoLog({ store: s, id: r.log.id })).error, "already-undone");
});

test("a record you changed since Autopilot looked is left as you have it", async () => {
  const s = await fileStore();
  await seedTxns(s);
  const seen = new Map([["txn:new1", iso("2026-01-01")]]); // older than what's stored
  const r = await applyOps({ store: s, det: "categorize", ops: [{ kind: "txn", id: "new1", set: { category: "Eating out" } }], seen });
  assert.equal(r.log, null);
  assert.match(r.skipped[0].why, /changed it since/);
});

test("server: Autopilot runs by itself only at the level you set, once per change, with history, dry runs and undo", async () => {
  const s = await fileStore();
  await seedTxns(s);
  const server = await createApp({ store: s, root, password: "", secret: "j".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body) => { const r = await fetch(base + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
  try {
    // default: nothing acts by itself
    let r = await call("POST", "/api/automation/run", { job: "autopilot" });
    assert.equal(r.body.changes, 0);
    assert.equal((await s.getItem("txn", "new1")).category, undefined);
    // proposals come from the server too (with the level each detector is at)
    const props = (await call("GET", "/api/automation/proposals")).body.proposals;
    const cat = props.find((p) => p.det === "categorize");
    assert.ok(cat?.ops?.length, "categorising is proposed");
    assert.equal(cat.level, "propose");
    // turning a detector to act by itself: allowed here (no password set), and cleaned so only trustable ones can
    await call("PUT", "/api/hq", { autopilot: { levels: { categorize: "auto", dupes: "auto" } } });
    assert.deepEqual((await s.getMeta("hq")).autopilot.levels, { categorize: "auto" });
    // a dry run says what it would do and changes nothing
    r = await call("POST", "/api/automation/run", { job: "autopilot", dry: true });
    assert.equal(r.body.status, "dry");
    assert.match(r.body.summary, /Would make 2 changes/);
    assert.equal((await s.getItem("txn", "new1")).category, undefined);
    // the real run
    r = await call("POST", "/api/automation/run", { job: "autopilot" });
    assert.equal(r.body.changes, 4, "category and source on two transactions");
    assert.equal((await s.getItem("txn", "new1")).catBy, "history");
    const logId = r.body.logId;
    // again: nothing new
    r = await call("POST", "/api/automation/run", { job: "autopilot" });
    assert.equal(r.body.changes, 0);
    // undo through the server, then run again: an undone change is never re-applied
    r = await call("POST", "/api/automation/undo", { id: logId });
    assert.equal(r.body.restored, 2);
    assert.equal((await s.getItem("txn", "new1")).category, undefined);
    r = await call("POST", "/api/automation/run", { job: "autopilot" });
    assert.equal(r.body.changes, 0);
    // status and history
    const st = (await call("GET", "/api/automation")).body;
    const ap = st.jobs.find((x) => x.id === "autopilot");
    assert.ok(ap.lastOkAt && ap.nextAt > ap.lastOkAt, "last success and next run");
    assert.ok(st.summary?.at);
    const hist = (await call("GET", "/api/automation/history?job=autopilot")).body.runs;
    assert.ok(hist.some((x) => x.status === "dry") && hist.some((x) => x.changes === 4));
    assert.ok(hist.every((x) => x.explain));
    assert.equal((await call("POST", "/api/automation/run", { job: "nope" })).status, 404);
  } finally { await server.shutdown(); }
});

test("server: a change you approve is applied with its history, only the ticked parts", async () => {
  const s = await fileStore();
  await seedTxns(s);
  const server = await createApp({ store: s, root, password: "", secret: "k".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body) => { const r = await fetch(base + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
  try {
    const cat = (await call("GET", "/api/automation/proposals")).body.proposals.find((p) => p.det === "categorize");
    const idx = cat.ops.findIndex((o) => o.id === "new2");
    const r = await call("POST", "/api/automation/apply", { det: "categorize", key: cat.key, pick: [idx] });
    assert.equal(r.status, 200);
    assert.equal(r.body.items.length, 1);
    assert.equal((await s.getItem("txn", "new2")).category, "Eating out");
    assert.equal((await s.getItem("txn", "new1")).category, undefined, "the unticked one is untouched");
    assert.equal((await s.listItems("autolog")).length, 1);
    assert.equal((await call("POST", "/api/automation/apply", { det: "categorize", key: "stale-key" })).status, 409);
  } finally { await server.shutdown(); }
});

test("server: a database write failure during a scheduled run saves nothing, is recorded, and the retry succeeds", async () => {
  const s = await fileStore();
  await seedTxns(s);
  await s.setMeta("hq", { autopilot: { levels: { categorize: "auto" } } });
  let clock = Date.now();
  const j = createJobs({ store: s, now: () => clock, tickMs: 1e9, log: { error() {} } });
  j.register(autopilotJob({ store: s, now: () => clock }));
  s.failWrite = () => { throw new Error("connection reset (simulated)"); };
  await j.tick();
  s.failWrite = null;
  assert.equal((await s.getItem("txn", "new1")).category, undefined);
  assert.equal((await s.listItems("autolog")).length, 0);
  assert.equal((await j.status()).jobs[0].failures, 1);
  clock += backoff(1);
  await j.tick();
  assert.equal((await s.getItem("txn", "new1")).category, "Eating out");
  assert.equal((await s.listItems("autolog")).length, 1, "one history entry, not two");
  await j.stop();
});

test("evidence: a real server process runs scheduled automation with no browser or request", { skip: process.env.ASH_TEST_SEAL_RECORDS ? "reads the data file directly, which is sealed in this run" : false }, async () => {
  const d = await mkdtemp(join(tmpdir(), "ash-s9headless-"));
  const file = join(d, "data.json");
  const items = { txn: {} };
  for (const t of [tx("h0", { category: "Eating out", date: "2026-12-10" }), tx("h1", { category: "Eating out", date: "2026-12-11" }), tx("h2", { category: "Eating out", date: "2026-12-12" }), tx("new1")]) items.txn[t.id] = t;
  await writeFile(file, JSON.stringify({ days: {}, meta: { hq: { autopilot: { levels: { categorize: "auto" } } } }, items }));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ["server.mjs"], { cwd: root, env: { ...process.env, NODE_TEST_CONTEXT: "", ASH_JOBS: "1", ASH_JOB_TICK_MS: "500", PORT: String(port), DATA_FILE: file, APP_PASSWORD: "headless-test-password", TOKEN_KEY: "headless-test-key-0123456789abcdef0123456789", DATABASE_URL: "", DATABASE_PRIVATE_URL: "", POSTGRES_URL: "", DATABASE_PUBLIC_URL: "" }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (b) => { out += b; }); child.stderr.on("data", (b) => { out += b; });
  try {
    let done = null;
    for (let i = 0; i < 40 && !done; i++) {
      await wait(500);
      const doc = JSON.parse(await readFile(file, "utf8").catch(() => "{}"));
      const t = doc.items?.txn?.new1;
      if (t?.category === "Eating out") done = doc;
    }
    assert.ok(done, `the scheduled run categorised the transaction on its own. Server output:\n${out.slice(-800)}`);
    assert.equal(Object.keys(done.items.autolog || {}).length, 1, "with its history entry");
    assert.equal(done.items.txn.new1.hist.at(-1).by, "autopilot");
    assert.ok(done.meta["job.autopilot"]?.lastOkAt, "job state records the run");
  } finally {
    child.kill("SIGTERM");
    await new Promise((r) => child.once("exit", r));
    await rm(d, { recursive: true, force: true });
  }
});

test("a big batch is kept whole: split into history entries that each fit, all in one write, every change undoable", async () => {
  const { openStore } = await import("../server/db.mjs");
  const { applyOps, undoLog, LOG_OPS } = await import("../server/autopilotsvc.mjs");
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "ash-bigbatch-"));
  const s = await openStore({ file: join(dir, "d.json") });
  const iso = new Date().toISOString();
  const n = 400; // 800 field changes: more than one history entry holds
  await s.putItems(Array.from({ length: n }, (_, i) => ({ kind: "txn", id: `b${i}`, data: { id: `b${i}`, date: iso.slice(0, 10), amount: -5, kind: "expense", merchant: "Shop", createdAt: iso, updatedAt: iso } })));
  let writes = 0; const put = s.putItems.bind(s); s.putItems = (e) => { writes += 1; return put(e); };
  const ops = Array.from({ length: n }, (_, i) => ({ kind: "txn", id: `b${i}`, set: { category: "Groceries", catBy: "history" } }));
  const r = await applyOps({ store: s, det: "categorize", ops });
  assert.equal(writes, 1, "records and every history entry in one atomic write");
  assert.equal(r.changes, n * 2);
  assert.ok(r.logs.length >= Math.ceil((n * 2) / LOG_OPS), "split into entries that fit");
  assert.equal(r.logs.reduce((a, l) => a + l.ops.length, 0), n * 2, "no change left out of the history");
  for (const l of r.logs) { assert.ok(l.ops.length <= LOG_OPS); const recs = new Set(l.ops.map((o) => o.id)); for (const o of l.ops) assert.equal(l.ops.filter((x) => x.id === o.id).length, 2, "a record's changes stay together"); assert.ok(recs.size); }
  for (const l of r.logs) await undoLog({ store: s, id: l.id });
  const after = await s.listItems("txn");
  assert.ok(after.every((t) => !t.category && !t.catBy), "undoing every entry puts all of them back");
  await s.close(); await rm(dir, { recursive: true, force: true });
});
