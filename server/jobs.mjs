/* ──────────────────────────────────────────────────────────────────────────
   Sprint 09: the always-on automation engine. Runs inside the web process on
   Railway (no extra service): scheduled jobs, jobs triggered after a sync,
   manual runs and dry runs, with state, history, retries and recovery.

   Guarantees (tested in test/s9jobs.test.js and test/s10reliability.test.js,
   on the file store and Postgres):
   - one worker at a time: only the holder of the "jobs:scheduler" lease runs
     scheduled work, and each run holds its own "job:<id>" lease, so a second
     process, a manual run or a sync trigger can't run the same job twice at once;
   - fencing (Sprint 10): taking a lease returns a token that grows every time
     the lease changes hands. A run passes { fence } to its writes and to the
     job's state, and the store refuses them if the lease was lost (expired,
     taken over). The heartbeat only renews with the same token; when renewal
     fails the run is told to stop (ctx.signal) and its writes are refused, so
     a worker that stalled can't overwrite what a newer worker did;
   - a run that dies half-way (restart, crash) is noticed when its lease
     expires, recorded as interrupted and retried; jobs write their changes in
     transactions, so there is never half a change;
   - honest history (Sprint 10): a run that saved some changes and then failed
     is "partial", with what was saved (and can be undone), what failed, what
     was skipped and what conflicted with your own edits. "Nothing was saved"
     is only said when nothing was;
   - dry runs (Sprint 10) get a read-only store: any write throws. They record
     one history row marked dry and never touch the job's schedule, success
     time or failure count, and never notify. Simulation mode keeps its own
     clock (simNextAt) so the real schedule is untouched;
   - failures back off (1, 2, 4 … 60 minutes) and are shown, never hidden; if
     the database itself is unreachable the backoff is kept in memory;
   - a run longer than its time limit (default 10 minutes) is told to stop;
   - pause one job or all of them; simulate (every automatic run becomes a dry
     run) until you switch it off.
   Nothing here talks to the outside world: a job's own code decides what it
   does, and automation jobs only organise your own records.
   ────────────────────────────────────────────────────────────────────────── */
import { hostname } from "node:os";
import { randomBytes } from "node:crypto";

export const SCHED_LEASE = "jobs:scheduler";
const BACKOFF_MIN = 60_000, BACKOFF_MAX = 60 * 60_000;
export const backoff = (failures) => Math.min(BACKOFF_MAX, BACKOFF_MIN * 2 ** Math.max(0, failures - 1));
const stateKey = (id) => `job.${id}`;

export class DryRunWriteError extends Error {
  constructor(method) { super(`A dry run tried to write (${method}); dry runs change nothing`); this.code = "dry-write"; }
}
const WRITES = /^(put|set|delete|replace|merge|restore|ext(Put|Delete)|acquire|renew|release|lease)/;
/** The store as a dry run sees it: every read works, every write throws. */
export function readOnlyStore(store) {
  return new Proxy(store, {
    get(target, prop) {
      const v = target[prop];
      if (typeof v !== "function") return v;
      if (typeof prop === "string" && WRITES.test(prop)) return () => Promise.reject(new DryRunWriteError(prop));
      return v.bind(target);
    },
  });
}

/**
 * @param {object} o
 * @param {object} o.store      the store (needs lease/releaseLease/leaseInfo, getMeta/setMeta, extPut/extList;
 *                              acquireLease/renewLease/putMeta for fencing, which both built-in stores have)
 * @param {() => number} [o.now]
 * @param {() => Promise<{paused?:boolean, simulate?:boolean, jobs?:Record<string,{paused?:boolean}>}>} [o.settings]
 * @param {string} [o.holder]   this process's name for leases
 * @param {number} [o.tickMs]   how often the scheduler looks for due work
 * @param {number} [o.leaseMs]  how long a lease lasts without renewal (a dead worker's work is picked up after this)
 */
export function createJobs({ store, now = () => Date.now(), settings = async () => ({}), holder = `${hostname()}:${process.pid}:${randomBytes(3).toString("hex")}`, tickMs = 30_000, leaseMs = 120_000, log = console } = {}) {
  const defs = new Map();
  const running = new Map(); // id → promise (this process)
  const pendingTriggers = new Map(); // id → timer
  const localNext = new Map(); // id → time: backoff kept in memory when the database can't take the job's state
  let timer = null, firstTimer = null, stopped = false;

  const getState = async (id) => (await store.getMeta(stateKey(id))) || { runs: 0, failures: 0 };
  // state writes carry the run's fence where the store supports it, so a worker that lost its lease can't write state
  const setState = (id, s, fence = null) => (fence && store.putMeta ? store.putMeta(stateKey(id), s, { fence, at: now() }) : store.setMeta(stateKey(id), s));
  const take = async (name) => (store.acquireLease ? store.acquireLease(name, holder, leaseMs, now()) : (await store.lease(name, holder, leaseMs, now())) ? 1 : 0);

  /** def: { id, label, dept, every (ms), afterSync (bool), timeoutMs, run: async (ctx) → result }
   *  ctx: { dry, trigger, at, store (read-only when dry), fence, signal }
   *  result: { summary, explain[], changes, logId, logIds[], quiet, detail, failed[], skipped[], conflicts[] } */
  let recordSeq = 0;
  function register(def) {
    if (!/^[a-z][a-z0-9-]{1,30}$/.test(def.id)) throw new Error(`bad job id ${def.id}`);
    defs.set(def.id, { every: 30 * 60_000, afterSync: false, timeoutMs: 10 * 60_000, ...def });
  }

  async function record(row) {
    const at = new Date(row.finishedAt || row.startedAt).toISOString();
    // history sorts by (time, id): the sequence keeps runs that finish in the same millisecond in the order they happened
    const id = `${at.replace(/[^0-9]/g, "")}-${String(++recordSeq % 1e6).padStart(6, "0")}-${row.job}-${randomBytes(3).toString("hex")}`;
    await store.extPut("jobrun", [{ id, sort: at, tags: [`job:${row.job}`, `status:${row.status}`, `trigger:${row.trigger}`], data: { id, ...row } }]).catch((e) => log.error?.("[jobs] history write failed:", e.message));
    return id;
  }

  /** Notice runs that died (their lease ran out while the state still says running): record them and retry soon. */
  async function recover(id, fence = null) {
    const s = await getState(id);
    if (!s.running) return s;
    const l = await store.leaseInfo?.(`job:${id}`);
    const at = now();
    if (l && l.until >= at) return s; // still being worked on somewhere
    if (running.has(id)) return s;
    await record({ job: id, trigger: s.running.trigger || "schedule", status: "interrupted", startedAt: s.running.since, finishedAt: at, holder: s.running.holder, summary: "Stopped before it finished (the server restarted or the worker died). Anything it had already saved is in its history entries and can be undone; it will run again.", explain: [] });
    const next = { ...s, running: null, failures: (s.failures || 0) + 1, lastError: "Interrupted", lastErrorAt: at, nextAt: at };
    await setState(id, next, fence);
    return next;
  }

  /** What a result says about the run: ok, partial (some saved, some failed) or failed. */
  function outcome(res) {
    const failed = res.failed?.length || 0;
    if (!failed) return "ok";
    return res.changes > 0 ? "partial" : "failed";
  }

  /**
   * Run one job now. trigger: "schedule" | "sync" | "manual" | "retry". dry: work out what would change, change nothing.
   * → { status: "ok" | "dry" | "partial" | "failed" | "lost" | "busy" | "paused", summary, runId?, changes, logIds }
   */
  async function run(id, { trigger = "manual", dry = false } = {}) {
    const def = defs.get(id);
    if (!def) return { status: "unknown", summary: `No job called ${id}` };
    // settings that can't be read mean "don't know if this job is paused": automatic runs fail safe and skip
    let cfg;
    try { cfg = (await settings()) || {}; } catch (e) {
      if (trigger !== "manual") return { status: "unavailable", summary: `Automation settings couldn't be read (${String(e?.message || e).slice(0, 120)}), so nothing ran` };
      cfg = {};
    }
    if (trigger !== "manual" && (cfg.paused || cfg.jobs?.[id]?.paused)) return { status: "paused", summary: "Paused" };
    const simulate = !!cfg.simulate && trigger !== "manual";
    const isDry = dry || simulate;
    if (running.has(id)) return { status: "busy", summary: "Already running" };
    const lease = `job:${id}`;
    const token = await take(lease).catch(() => 0);
    if (!token) return { status: "busy", summary: "Running in another worker" };
    const fence = { name: lease, holder, token };
    const ctl = new AbortController();
    const p = (async () => {
      const startedAt = now();
      let s = null;
      // heartbeat: renew with the same token; if that fails the lease is gone, so stop and let the store refuse writes
      const keep = setInterval(async () => {
        const ok = store.renewLease ? await store.renewLease(lease, holder, token, leaseMs, now()).catch(() => null) : await store.lease(lease, holder, leaseMs, now()).catch(() => null);
        if (ok === false) ctl.abort(Object.assign(new Error("This worker lost its lease; another took over"), { code: "lease-lost" }));
      }, Math.max(1000, leaseMs / 3));
      keep.unref?.();
      const limit = setTimeout(() => ctl.abort(Object.assign(new Error(`Took longer than ${Math.round(def.timeoutMs / 60_000)} min`), { code: "timeout" })), def.timeoutMs);
      limit.unref?.();
      try {
        s = await getState(id);
        // a dry run never marks the job as running (it doesn't own the schedule); a real one does, fenced
        if (!isDry) await setState(id, { ...s, running: { holder, since: startedAt, trigger } }, fence);
        const res = (await def.run({ dry: isDry, trigger, at: startedAt, store: isDry ? readOnlyStore(store) : store, fence: isDry ? null : fence, signal: ctl.signal })) || {};
        const finishedAt = now();
        const counts = { done: res.changes || 0, failed: res.failed?.length || 0, skipped: res.skipped?.length || 0, conflicted: res.conflicts?.length || 0 };
        const logIds = res.logIds || (res.logId ? [res.logId] : []);
        if (isDry) {
          // one history row, marked dry; the real schedule, success time and failures are left exactly as they were
          const runId = await record({ job: id, trigger, status: "dry", simulate, startedAt, finishedAt, holder, summary: res.summary || "", explain: (res.explain || []).slice(0, 60), changes: 0, would: res.detail?.would ?? null, detail: res.detail || null });
          if (simulate) { s = await getState(id); await setState(id, { ...s, simNextAt: finishedAt + def.every, lastDryAt: finishedAt }, null).catch(() => {}); }
          return { status: "dry", summary: res.summary || "", runId, changes: 0, logIds: [], explain: res.explain || [] };
        }
        const status = outcome(res);
        s = await getState(id);
        const keepRow = trigger === "manual" || status !== "ok" || res.changes > 0 || !res.quiet;
        const explain = [...(res.explain || [])];
        if (status === "partial") explain.push(`${counts.done} change${counts.done === 1 ? " was" : "s were"} saved and can be undone; ${counts.failed} failed and will be tried again.`);
        const runId = keepRow ? await record({ job: id, trigger, status, startedAt, finishedAt, holder, summary: res.summary || "", explain: explain.slice(0, 60), changes: counts.done, counts, logId: logIds[0] || null, logIds, undo: logIds.length > 0, retry: status !== "ok", failed: (res.failed || []).slice(0, 20), conflicts: (res.conflicts || []).slice(0, 20), detail: res.detail || null }) : null;
        const failures = status === "ok" ? 0 : (s.failures || 0) + 1;
        const nextAt = status === "ok" ? finishedAt + def.every : finishedAt + backoff(failures);
        await setState(id, { ...s, running: null, runs: (s.runs || 0) + 1, lastRunAt: finishedAt, ...(status === "ok" ? { lastOkAt: finishedAt } : {}), lastSummary: res.summary || "", lastChanges: counts.done, failures, lastError: status === "ok" ? null : `${counts.failed} failed`, ...(status === "ok" ? {} : { lastErrorAt: finishedAt }), nextAt, lastRunId: runId || s.lastRunId || null }, fence);
        localNext.delete(id);
        return { status, summary: res.summary || "", runId, changes: counts.done, logId: logIds[0] || null, logIds, explain: res.explain || [], counts };
      } catch (e) {
        const finishedAt = now();
        const msg = String(e?.message || e).slice(0, 300);
        const saved = e?.partial?.changes || 0, logIds = e?.partial?.logIds || [];
        if (e?.code === "dry-write") log.error?.(`[jobs] ${id}: ${msg}`);
        if (isDry) {
          const runId = await record({ job: id, trigger, status: "failed", simulate, dry: true, startedAt, finishedAt, holder, summary: `Dry run failed: ${msg}`, explain: ["A dry run changes nothing, so nothing was saved."], error: msg });
          return { status: "failed", summary: msg, runId, changes: 0, logIds: [] };
        }
        if (e?.code === "lease-lost" || ctl.signal.aborted && ctl.signal.reason?.code === "lease-lost") {
          // another worker owns this job now: say what happened, leave the state to the new owner
          const runId = await record({ job: id, trigger, status: "lost", startedAt, finishedAt, holder, summary: `Stopped: another worker took over${saved ? ` after ${saved} change${saved === 1 ? " was" : "s were"} saved` : ""}.`, explain: [saved ? "What was saved before that is in its history entries and can be undone." : "Nothing from this run was saved after the lease was lost."], changes: saved, logIds, undo: logIds.length > 0, error: msg });
          return { status: "lost", summary: msg, runId, changes: saved, logIds };
        }
        s = null;
        try { s = await getState(id); } catch { /* the database is unreachable: keep the backoff in memory */ }
        const failures = ((s || {}).failures || 0) + 1;
        const status = saved ? "partial" : "failed";
        const explain = saved
          ? [`Attempt ${failures}. ${saved} change${saved === 1 ? " was" : "s were"} saved before the failure and can be undone; the rest will be tried again.`, `Next try in ${Math.round(backoff(failures) / 60_000)} min.`]
          : [`Attempt ${failures}. Nothing from this run was saved (changes are written together or not at all).`, `Next try in ${Math.round(backoff(failures) / 60_000)} min.`];
        const runId = await record({ job: id, trigger, status, startedAt, finishedAt, holder, summary: `${saved ? "Partly done, then failed" : "Failed"}: ${msg}`, explain, error: msg, changes: saved, logIds, undo: logIds.length > 0, retry: true });
        const nextAt = finishedAt + backoff(failures);
        localNext.set(id, nextAt);
        if (s) await setState(id, { ...s, running: null, runs: (s.runs || 0) + 1, lastRunAt: finishedAt, failures, lastError: msg, lastErrorAt: finishedAt, nextAt, lastChanges: saved, lastRunId: runId }, fence).catch((err) => log.error?.(`[jobs] ${id}: state not saved (${err.message}); retry kept in memory`));
        log.error?.(`[jobs] ${id} ${status} (${failures}):`, msg);
        await api.onFailure?.(def, { failures, lastError: msg })?.catch?.(() => {});
        return { status, summary: msg, runId, changes: saved, logIds };
      } finally {
        clearInterval(keep);
        clearTimeout(limit);
        await store.releaseLease(lease, holder).catch(() => {});
      }
    })();
    running.set(id, p);
    try { return await p; } finally { running.delete(id); }
  }

  /** One scheduler pass: only the lease holder runs due jobs. Returns what it did (for tests and the status page). */
  async function tick() {
    if (stopped) return { ran: [], leader: false };
    const token = await take(SCHED_LEASE).catch(() => 0);
    if (!token) return { ran: [], leader: false };
    const schedFence = { name: SCHED_LEASE, holder, token };
    let cfg;
    try { cfg = (await settings()) || {}; } catch (e) { log.error?.("[jobs] settings unreadable, nothing scheduled this pass:", e.message); return { ran: [], leader: true, error: "settings-unreadable" }; }
    const ran = [];
    for (const def of defs.values()) {
      if (stopped) break;
      let s;
      try { s = await recover(def.id, schedFence); } catch (e) { if (e?.code === "lease-lost") break; log.error?.("[jobs] state unreadable:", e.message); continue; }
      if (cfg.paused || cfg.jobs?.[def.id]?.paused) continue;
      if ((localNext.get(def.id) || 0) > now()) continue; // the database couldn't take the last failure's backoff
      const next = cfg.simulate ? s.simNextAt : s.nextAt;
      const due = !next || next <= now();
      if (!due || running.has(def.id)) continue;
      const r = await run(def.id, { trigger: s.failures ? "retry" : "schedule" });
      ran.push({ id: def.id, ...r });
    }
    return { ran, leader: true };
  }

  /** After a sync (or any event a job cares about): run soon, once, even if several syncs finish together. */
  function trigger(reason = "sync", delayMs = 10_000) {
    for (const def of defs.values()) {
      if (!def.afterSync) continue;
      clearTimeout(pendingTriggers.get(def.id));
      const t = setTimeout(() => { pendingTriggers.delete(def.id); if (!stopped) run(def.id, { trigger: reason }).catch((e) => log.error?.("[jobs]", e.message)); }, delayMs);
      t.unref?.();
      pendingTriggers.set(def.id, t);
    }
  }

  function start({ firstMs = 15_000 } = {}) {
    stopped = false;
    const go = () => tick().catch((e) => log.error?.("[jobs] tick failed:", e.message));
    timer = setInterval(go, tickMs); timer.unref?.();
    firstTimer = setTimeout(go, firstMs); firstTimer.unref?.();
  }
  /** Stop scheduling and wait for runs in this process to finish (shutdown). */
  async function stop() {
    stopped = true;
    clearInterval(timer); clearTimeout(firstTimer);
    for (const t of pendingTriggers.values()) clearTimeout(t);
    pendingTriggers.clear();
    await Promise.allSettled([...running.values()]);
    await store.releaseLease(SCHED_LEASE, holder).catch(() => {});
  }

  async function status() {
    const cfg = await settings().catch(() => ({}));
    const lease = await store.leaseInfo?.(SCHED_LEASE).catch(() => null);
    const jobs = [];
    for (const def of defs.values()) {
      const s = await getState(def.id);
      jobs.push({
        id: def.id, label: def.label, dept: def.dept || "system", every: def.every, afterSync: !!def.afterSync,
        paused: !!cfg.jobs?.[def.id]?.paused, running: !!s.running, lastRunAt: s.lastRunAt || null, lastOkAt: s.lastOkAt || null,
        lastSummary: s.lastSummary || "", lastChanges: s.lastChanges || 0, failures: s.failures || 0, lastError: s.lastError || null, lastErrorAt: s.lastErrorAt || null,
        nextAt: cfg.paused || cfg.jobs?.[def.id]?.paused ? null : Math.max(s.nextAt || 0, localNext.get(def.id) || 0) || null, runs: s.runs || 0,
        lastDryAt: s.lastDryAt || null, simNextAt: cfg.simulate ? s.simNextAt || null : null,
      });
    }
    return { paused: !!cfg.paused, simulate: !!cfg.simulate, worker: lease && lease.until >= now() ? { self: lease.holder === holder, until: lease.until } : null, jobs };
  }

  async function history({ job, limit = 50, cursor } = {}) {
    const r = await store.extList("jobrun", { tags: job ? [`job:${job}`] : [], limit: Math.min(200, limit), cursor });
    return { runs: r.rows.map((x) => x.data), next: r.next };
  }

  const api = { register, run, tick, trigger, start, stop, status, history, recover, holder, defs, onFailure: null };
  return api;
}
