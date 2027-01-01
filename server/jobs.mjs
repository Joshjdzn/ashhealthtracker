/* ──────────────────────────────────────────────────────────────────────────
   Sprint 09: the always-on automation engine. Runs inside the web process on
   Railway (no extra service): scheduled jobs, jobs triggered after a sync,
   manual runs and dry runs, with state, history, retries and recovery.

   Guarantees (tested in test/s9jobs.test.js, on the file store and Postgres):
   - one worker at a time: only the holder of the "jobs:scheduler" lease runs
     scheduled work, and each run holds its own "job:<id>" lease, so a second
     process, a manual run or a sync trigger can't run the same job twice at once;
   - a run that dies half-way (restart, crash) is noticed when its lease
     expires, recorded as interrupted and retried; jobs write their changes in
     one transaction, so there is never half a change;
   - failures back off (1, 2, 4 … 60 minutes) and are shown, never hidden;
   - pause one job or all of them; simulate (every automatic run becomes a dry
     run) until you switch it off;
   - history keeps the runs that did or would do something, failed, or were
     started by you; quiet scheduled runs only update the job's state.
   Nothing here talks to the outside world: a job's own code decides what it
   does, and automation jobs only organise your own records.
   ────────────────────────────────────────────────────────────────────────── */
import { hostname } from "node:os";
import { randomBytes } from "node:crypto";

export const SCHED_LEASE = "jobs:scheduler";
const BACKOFF_MIN = 60_000, BACKOFF_MAX = 60 * 60_000;
export const backoff = (failures) => Math.min(BACKOFF_MAX, BACKOFF_MIN * 2 ** Math.max(0, failures - 1));
const stateKey = (id) => `job.${id}`;

/**
 * @param {object} o
 * @param {object} o.store      the store (needs lease/releaseLease/leaseInfo, getMeta/setMeta, extPut/extList)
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
  let timer = null, firstTimer = null, stopped = false;

  const getState = async (id) => (await store.getMeta(stateKey(id))) || { runs: 0, failures: 0 };
  const setState = (id, s) => store.setMeta(stateKey(id), s);

  /** def: { id, label, dept, every (ms), afterSync (bool), run: async ({ dry, trigger, at }) → { summary, explain[], changes, logId, quiet, detail } } */
  function register(def) {
    if (!/^[a-z][a-z0-9-]{1,30}$/.test(def.id)) throw new Error(`bad job id ${def.id}`);
    defs.set(def.id, { every: 30 * 60_000, afterSync: false, ...def });
  }

  async function record(row) {
    const at = new Date(row.finishedAt || row.startedAt).toISOString();
    const id = `${at.replace(/[^0-9]/g, "")}-${row.job}-${randomBytes(3).toString("hex")}`;
    await store.extPut("jobrun", [{ id, sort: at, tags: [`job:${row.job}`, `status:${row.status}`, `trigger:${row.trigger}`], data: { id, ...row } }]).catch((e) => log.error?.("[jobs] history write failed:", e.message));
    return id;
  }

  /** Notice runs that died (their lease ran out while the state still says running): record them and retry soon. */
  async function recover(id) {
    const s = await getState(id);
    if (!s.running) return s;
    const l = await store.leaseInfo?.(`job:${id}`);
    const at = now();
    if (l && l.until >= at) return s; // still being worked on somewhere
    if (running.has(id)) return s;
    await record({ job: id, trigger: s.running.trigger || "schedule", status: "interrupted", startedAt: s.running.since, finishedAt: at, holder: s.running.holder, summary: "Stopped before it finished (the server restarted or the worker died). Nothing half-done was saved; it will run again.", explain: [] });
    const next = { ...s, running: null, failures: (s.failures || 0) + 1, lastError: "Interrupted", lastErrorAt: at, nextAt: at };
    await setState(id, next);
    return next;
  }

  /**
   * Run one job now. trigger: "schedule" | "sync" | "manual" | "retry". dry: work out what would change, change nothing.
   * → { status: "ok" | "dry" | "failed" | "busy" | "paused", summary, runId? }
   */
  async function run(id, { trigger = "manual", dry = false } = {}) {
    const def = defs.get(id);
    if (!def) return { status: "unknown", summary: `No job called ${id}` };
    const cfg = await settings().catch(() => ({}));
    if (trigger !== "manual" && (cfg.paused || cfg.jobs?.[id]?.paused)) return { status: "paused", summary: "Paused" };
    const simulate = !!cfg.simulate && trigger !== "manual" ? true : false;
    const isDry = dry || simulate;
    if (running.has(id)) return { status: "busy", summary: "Already running" };
    const lease = `job:${id}`;
    if (!(await store.lease(lease, holder, leaseMs, now()))) return { status: "busy", summary: "Running in another worker" };
    const p = (async () => {
      const startedAt = now();
      let s = await getState(id);
      await setState(id, { ...s, running: { holder, since: startedAt, trigger } });
      // a long job keeps its lease
      const keep = setInterval(() => store.lease(lease, holder, leaseMs, now()).catch(() => {}), Math.max(1000, leaseMs / 3));
      keep.unref?.();
      try {
        const res = (await def.run({ dry: isDry, trigger, at: startedAt })) || {};
        const finishedAt = now();
        s = await getState(id);
        const status = isDry ? "dry" : "ok";
        const keepRow = trigger === "manual" || isDry || res.changes > 0 || !res.quiet;
        const runId = keepRow ? await record({ job: id, trigger, status, simulate, startedAt, finishedAt, holder, summary: res.summary || "", explain: (res.explain || []).slice(0, 60), changes: res.changes || 0, logId: res.logId || null, detail: res.detail || null }) : null;
        await setState(id, { ...s, running: null, runs: (s.runs || 0) + 1, lastRunAt: finishedAt, lastOkAt: finishedAt, lastSummary: res.summary || "", lastChanges: res.changes || 0, failures: 0, lastError: null, nextAt: finishedAt + def.every, lastRunId: runId || s.lastRunId || null });
        return { status, summary: res.summary || "", runId, changes: res.changes || 0, logId: res.logId || null, explain: res.explain || [] };
      } catch (e) {
        const finishedAt = now();
        s = await getState(id);
        const failures = (s.failures || 0) + 1;
        const msg = String(e?.message || e).slice(0, 300);
        const runId = await record({ job: id, trigger, status: "failed", startedAt, finishedAt, holder, summary: `Failed: ${msg}`, explain: [`Attempt ${failures}. Nothing from this run was saved (changes are written together or not at all).`, `Next try in ${Math.round(backoff(failures) / 60_000)} min.`], error: msg });
        await setState(id, { ...s, running: null, runs: (s.runs || 0) + 1, lastRunAt: finishedAt, failures, lastError: msg, lastErrorAt: finishedAt, nextAt: finishedAt + backoff(failures), lastRunId: runId });
        log.error?.(`[jobs] ${id} failed (${failures}):`, msg);
        await api.onFailure?.(def, { failures, lastError: msg })?.catch?.(() => {});
        return { status: "failed", summary: msg, runId };
      } finally {
        clearInterval(keep);
        await store.releaseLease(lease, holder).catch(() => {});
      }
    })();
    running.set(id, p);
    try { return await p; } finally { running.delete(id); }
  }

  /** One scheduler pass: only the lease holder runs due jobs. Returns what it did (for tests and the status page). */
  async function tick() {
    if (stopped) return { ran: [], leader: false };
    const leader = await store.lease(SCHED_LEASE, holder, leaseMs, now()).catch(() => false);
    if (!leader) return { ran: [], leader: false };
    const cfg = await settings().catch(() => ({}));
    const ran = [];
    for (const def of defs.values()) {
      if (stopped) break;
      const s = await recover(def.id);
      if (cfg.paused || cfg.jobs?.[def.id]?.paused) continue;
      const due = !s.nextAt || s.nextAt <= now();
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
        nextAt: cfg.paused || cfg.jobs?.[def.id]?.paused ? null : s.nextAt || null, runs: s.runs || 0,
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
