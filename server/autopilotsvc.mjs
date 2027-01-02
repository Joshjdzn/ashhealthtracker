/* ──────────────────────────────────────────────────────────────────────────
   Sprint 09: Autopilot on the server. The same pure detectors the page uses
   (js/hq/autopilot.js) run here on a schedule and after syncs, so trusted
   organising happens while every device is closed.

   Applying is atomic: the changed records and the history entry that records
   them (kind "autolog", with every field's previous value) are written in one
   store transaction (store.putItems). Either all of it is saved or none of it.
   Undo is atomic the same way. Each change is applied at most once ever, and
   a record you changed since Autopilot last read it is left alone.

   Sprint 10: that last promise is now kept at the persistence boundary. Every
   record write carries the revision (updatedAt) the proposal was computed from
   (`seen`), and the store compares it inside the transaction with the row
   locked. A record you edited in the meantime makes the write fail with a
   conflict; the conflicted records are dropped, reported, and the rest is
   written again against fresh revisions. History entries get ids derived from
   the changes they hold and are written "must not exist", so the same change
   written twice (two workers, a retried request) is refused the second time.
   Scheduled runs pass the job's lease fence, so a worker that lost its lease
   can't write at all. Reads that fail stop the run; they're never treated as
   "no records".
   ────────────────────────────────────────────────────────────────────────── */
import { proposals, planRun, logOps, undoPatches, safeOps, opKey, DETECTORS, levelOf } from "../js/hq/autopilot.js";
import { cleanHQ, cleanRecord } from "../js/hq/records.js";
import { withHistory } from "../js/hq/links.js";
import { bookingsFrom, proposalPlan } from "../js/hq/bookings.js";
import { ownerDay } from "./notify.mjs";
import { createHash } from "node:crypto";
import { stamp } from "./storeguard.mjs";

export const KINDS_IN = ["txn", "bill", "trip", "reservation", "loan", "expense", "peer", "person", "doc", "task", "event", "account", "fgoal", "goal", "habit", "renewal", "purchase", "chore", "asset", "supply"];

const fmtDate = (k) => { const d = new Date(`${k}T12:00:00Z`); return Number.isNaN(+d) ? String(k) : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }); };
const fmtMoney = (cur) => (n) => { try { return new Intl.NumberFormat("en-US", { style: "currency", currency: cur || "USD" }).format(Number(n) || 0); } catch { return `${cur} ${Number(n).toFixed(2)}`; } };

/** A read that failed. Automation stops rather than act as if there were no records (Sprint 10). */
export class ReadFailedError extends Error {
  constructor(what, cause) { super(`Couldn't read ${what}: ${cause?.message || cause}`); this.code = "read-failed"; this.what = what; }
}
export async function loadLists(store) {
  const out = {};
  for (const k of KINDS_IN) {
    try { out[k] = await store.listItems(k); } catch (e) { throw new ReadFailedError(`your ${k} records`, e); }
    if (!Array.isArray(out[k])) throw new ReadFailedError(`your ${k} records`, "the store gave something that isn't a list");
  }
  return out;
}
/** The revision of every record Autopilot read: "kind:id" → updatedAt. What a proposal was computed from. */
export const revisions = (lists) => new Map(Object.entries(lists).flatMap(([k, rows]) => rows.map((r) => [`${k}:${r.id}`, r.updatedAt ?? ""])));

/**
 * Booking confirmations in the Inbox that aren't on a trip yet (or change one), as Autopilot inputs. Reads the Travel
 * category only, the last 60 days, one proposal per confirmation. Nothing is created: the proposal opens the email.
 */
export async function mailBookings({ mail, reservations = [], trips = [], today, limit = 40 } = {}) {
  if (!mail) return [];
  let threads = [];
  try { threads = (await mail.list({ cat: "travel", box: "all", limit })).threads || []; } catch { const out = []; out.unavailable = true; return out; } // the Inbox couldn't be read: no bookings looked at (not "none found")
  const since = today ? new Date(Date.parse(`${today}T00:00:00Z`) - 60 * 86_400_000).toISOString() : "";
  const out = [], seen = new Set();
  for (const t of threads) {
    if (since && t.date && t.date < since) continue;
    const full = await mail.thread(t.id).catch(() => null);
    if (!full) continue;
    const byKey = new Map();
    for (const m of full.messages || []) for (const p of bookingsFrom({ id: t.id, subject: m.subject || t.subject, text: m.text || m.snippet || "", from: m.from || t.from, date: m.date || t.date })) byKey.set(`${p.type}|${p.confirmation || p.name}`, p);
    for (const p of byKey.values()) {
      const plan = proposalPlan(p, { reservations, trips });
      if (plan.action === "same") continue;
      const key = `${t.id}:${p.type}:${p.confirmation || p.name || ""}`.slice(0, 120);
      if (seen.has(key)) continue;
      seen.add(key);
      const what = { create: "New booking", update: "Changed booking", cancel: "Cancelled booking", review: "Booking to review" }[plan.action] || "Booking";
      out.push({ key, title: `${what}: ${p.name || p.provider || p.type}${plan.trip ? ` (${plan.trip.name})` : ""}`, sub: `From "${String(t.subject || "").slice(0, 80)}". ${plan.why.join("; ")}`.slice(0, 300), href: `#/inbox?t=${encodeURIComponent(t.id)}`, action: plan.action });
    }
  }
  return out;
}

/** Everything Autopilot would say right now, computed on the server. */
export async function serverProposals({ store, mail, at = Date.now(), keep = null } = {}) {
  let rawHq;
  try { rawHq = await store.getMeta("hq"); } catch (e) { throw new ReadFailedError("your settings", e); }
  const hq = cleanHQ(rawHq || {});
  const lists = await loadLists(store);
  const seen = revisions(lists);
  if (keep) for (const k of Object.keys(lists)) lists[k] = lists[k].filter((r) => keep(r, k)); // e.g. Ask Ash: only allowed categories, never private records
  const today = (await ownerDay(store, at)).key;
  const cur = hq.wealth.currency;
  const notDupes = new Set(Object.keys(hq.actions?.dismiss || {}).filter((k) => k.startsWith("dupe:")).map((k) => k.slice(5)));
  const mb = levelOf(hq, "bookings") === "off" ? [] : await mailBookings({ mail, reservations: lists.reservation, trips: lists.trip, today });
  const ls = await store.getMeta("lastSync").catch(() => undefined); // undefined: couldn't be read (not "never synced")
  const props = proposals({ lists, today, cur, rates: hq.wealth.fx || {}, money: fmtMoney(cur), date: fmtDate, notDupes, mailBookings: mb, hq, now: at, healthSync: ls?.at ? { last: ls.at, source: ls.source } : null });
  const inputs = { inbox: mb.unavailable ? "unavailable" : levelOf(hq, "bookings") === "off" ? "off" : mail ? "read" : "not connected", health: ls === undefined ? "unreadable" : ls?.at ? "synced" : "never synced" };
  return { hq, lists, today, props, seen, inputs };
}

/** Every op key ever applied (undone or not), so nothing is applied twice. */
export const appliedKeys = (logs) => new Set(logs.flatMap((l) => (l.ops || []).map((o) => o.key).filter(Boolean)));

/** A history entry's id, derived from the changes it holds: the same changes always get the same id. */
export const logIdFor = (det, keys, part = 0) => `al${createHash("sha256").update(`${det}\n${[...keys].sort().join("\n")}\n${part}`).digest("hex").slice(0, 22)}`;

/**
 * Apply ops atomically with their history entry, at the persistence boundary:
 * - seen: "kind:id" → the revision the proposal was computed from. If the record moved since, the op is skipped
 *   (checked now) or, if it moves between now and the write, the store refuses the write (checked with the row
 *   locked). Conflicted records are dropped and reported; the rest is written once more against fresh revisions.
 * - fence: the job's lease fence; a lost lease refuses every write (LeaseLostError, nothing saved).
 * → { log, logs, changes, items, skipped, conflicts } (log null when nothing changed)
 */
export async function applyOps({ store, det, ops, auto = false, title = "", at = Date.now(), seen = null, applied = null, fence = null, signal = null }) {
  const iso = new Date(at).toISOString();
  const safe = safeOps(ops);
  const skipped = [], conflicts = [];
  const changed = (why) => (o) => skipped.push({ op: o, why });
  let pending = [];
  for (const o of safe) {
    const key = opKey(det, o);
    if (applied?.has(key)) { changed("Applied before (undone changes are never re-applied)")(o); continue; }
    pending.push({ key, op: o });
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    signal?.throwIfAborted?.();
    const current = new Map();
    for (const { op } of pending) { const k = `${op.kind}:${op.id}`; if (!current.has(k)) current.set(k, await store.getItem(op.kind, op.id)); }
    const entries = [];
    for (const p of pending) {
      const k = `${p.op.kind}:${p.op.id}`, rec = current.get(k);
      if (!rec) { changed("The record no longer exists")(p.op); continue; }
      if (seen?.has(k) && seen.get(k) !== (rec.updatedAt ?? "")) {
        const why = "You changed it since Autopilot looked; left as you have it";
        conflicts.push({ op: p.op, why, expected: seen.get(k), actual: rec.updatedAt ?? "" });
        skipped.push({ op: p.op, why, conflict: true });
        continue;
      }
      entries.push({ det, key: p.key, op: p.op });
    }
    const logged = logOps(entries, (kk, id) => current.get(`${kk}:${id}`));
    if (!logged.length) return { log: null, logs: [], changes: 0, items: [], skipped, conflicts };
    const patches = new Map();
    for (const x of logged) { const k = `${x.kind}:${x.id}`; const p = patches.get(k) || { kind: x.kind, id: x.id, set: {} }; p.set[x.field] = x.to === "" ? undefined : x.to; patches.set(k, p); }
    const items = [];
    for (const { kind, id, set } of patches.values()) {
      const prev = current.get(`${kind}:${id}`);
      const next = cleanRecord(kind, { ...prev, ...set, createdAt: prev.createdAt }, new Date(at));
      if (!next) continue;
      next.updatedAt = stamp(prev.updatedAt, at); // strictly after what it replaces, so the revision always moves
      next.hist = withHistory(prev, next, { by: "autopilot", at: iso });
      // the revision this change was computed from: the store refuses the write if the record moved
      items.push({ kind, id, data: next, expect: seen?.get(`${kind}:${id}`) ?? prev.updatedAt ?? "" });
    }
    // A history entry holds up to LOG_OPS field changes. A bigger batch is split into several entries (a record's
    // changes are never split between two), all written in the same atomic write, so every change can be undone.
    const chunks = [];
    let cur = [];
    const byRec = new Map();
    for (const x of logged) { const k = `${x.kind}:${x.id}`; if (!byRec.has(k)) byRec.set(k, []); byRec.get(k).push(x); }
    for (const recOps of byRec.values()) { if (cur.length && cur.length + recOps.length > LOG_OPS) { chunks.push(cur); cur = []; } cur.push(...recOps); }
    if (cur.length) chunks.push(cur);
    const logs = chunks.map((chunk, i) => cleanRecord("autolog", { id: logIdFor(det, new Set(chunk.map((o) => o.key)), i), at: iso, det, title: `${title || DETECTORS[det]?.label || det}${chunks.length > 1 ? ` (part ${i + 1} of ${chunks.length})` : ""}`, auto, ops: chunk }, new Date(at)));
    if (logs.some((l, i) => !l || l.ops.length !== chunks[i].length)) throw new Error("History entry would lose changes"); // never write what can't be undone
    try {
      // history entries must not exist yet: the same changes written twice are refused the second time
      await store.putItems([...items, ...logs.map((l) => ({ kind: "autolog", id: l.id, data: l, expect: null }))], { fence, at });
      return { log: logs[0], logs, changes: logged.length, items: items.map((x) => ({ kind: x.kind, rec: x.data })), skipped, conflicts };
    } catch (e) {
      if (e?.code !== "conflict") throw e;
      // something moved between reading and writing: drop what conflicted (reported), try the rest once more
      const moved = new Set(e.conflicts.filter((c) => c.kind !== "autolog").map((c) => `${c.kind}:${c.id}`));
      if (e.conflicts.some((c) => c.kind === "autolog")) { for (const p of pending) changed("Already applied by another run")(p.op); return { log: null, logs: [], changes: 0, items: [], skipped, conflicts }; }
      const keepGoing = [];
      for (const p of pending) { const k = `${p.op.kind}:${p.op.id}`; if (moved.has(k)) conflicts.push({ op: p.op, why: "You changed it while Autopilot was saving; left as you have it", expected: seen?.get(k) ?? null, actual: e.conflicts.find((c) => `${c.kind}:${c.id}` === k)?.actual ?? null }); else keepGoing.push(p); }
      pending = keepGoing;
      // the retry checks against what's stored now for the rest (they weren't the ones that moved)
      if (seen) for (const p of pending) seen.delete(`${p.op.kind}:${p.op.id}`);
      if (!pending.length) return { log: null, logs: [], changes: 0, items: [], skipped, conflicts };
    }
  }
  return { log: null, logs: [], changes: 0, items: [], skipped, conflicts };
}
/** Field changes one history entry holds (the autolog schema's ops limit). */
export const LOG_OPS = 300;

/** Undo one history entry atomically: fields go back where they still hold Autopilot's value. → { log, items, restored } */
export async function undoLog({ store, id, at = Date.now() }) {
  const l = await store.getItem("autolog", id);
  if (!l) return { error: "not-found" };
  if (l.undoneAt) return { error: "already-undone", log: l };
  const recs = new Map();
  for (const o of l.ops || []) { const k = `${o.kind}:${o.id}`; if (!recs.has(k)) recs.set(k, await store.getItem(o.kind, o.id)); }
  const patches = undoPatches(l.ops, (k, rid) => recs.get(`${k}:${rid}`));
  const iso = new Date(at).toISOString();
  const items = [];
  for (const { kind, id: rid, patch } of patches) {
    const prev = recs.get(`${kind}:${rid}`);
    const next = cleanRecord(kind, { ...prev, ...patch, createdAt: prev.createdAt }, new Date(at));
    if (!next) continue;
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete next[k];
    next.updatedAt = stamp(prev.updatedAt, at);
    next.hist = withHistory(prev, next, { by: "you", at: iso, note: "Undid an Autopilot change" });
    items.push({ kind, id: rid, data: next, expect: prev.updatedAt ?? "" });
  }
  const log = { ...l, undoneAt: iso, updatedAt: stamp(l.updatedAt, at) };
  // conflict-safe: if a record or the history entry moved since they were read (an edit, another undo), nothing is
  // written and you're told; the undo can be tried again against what's there now
  try {
    await store.putItems([...items, { kind: "autolog", id: l.id, data: log, expect: l.updatedAt ?? "" }], { at });
  } catch (e) {
    if (e?.code !== "conflict") throw e;
    return { error: "conflict", conflicts: e.conflicts.map((c) => ({ kind: c.kind, id: c.id })), log: l };
  }
  return { log, items: items.map((x) => ({ kind: x.kind, rec: x.data })), restored: patches.length };
}

/**
 * The scheduled job: work out proposals, apply the ops of detectors you set to run by themselves, save a count of
 * what's waiting for review (for notifications and the status page). Sample data is never touched: sample records
 * only exist in a browser tab.
 *
 * Sprint 10: a dry run reads only (the engine hands it a read-only store) — no summary, no notification, no change.
 * A real run applies each detector's changes in its own transaction against the revisions the proposals were
 * computed from, carrying the lease fence. If one detector fails after another saved, the run reports exactly what
 * was saved (undoable), what failed (retried) and what conflicted with your edits (left as you have it).
 */
export function autopilotJob({ store: baseStore, mail, onProposals = null, now = () => Date.now() }) {
  return {
    id: "autopilot", label: "Autopilot", dept: "system", every: 30 * 60_000, afterSync: true,
    async run({ dry, at, store = baseStore, fence = null, signal = null }) {
      const { hq, props, seen, inputs } = await serverProposals({ store, mail, at });
      const visible = props.filter((p) => !hq.actions?.dismiss?.[`ap:${p.key}`] && !(hq.actions?.snooze?.[`ap:${p.key}`] > new Date(at).toISOString().slice(0, 10)));
      const byDept = {};
      for (const p of visible) byDept[p.dept] = (byDept[p.dept] || 0) + 1;
      const review = visible.filter((p) => p.ops?.length && levelOf(hq, p.det) !== "auto").length;
      const explain = [`Looked at ${props.length} proposal${props.length === 1 ? "" : "s"}; ${review} wait${review === 1 ? "s" : ""} for your review.`];
      if (inputs.inbox === "unavailable") explain.push("The Inbox couldn't be read this time, so booking emails weren't looked at (that isn't the same as none found).");
      if (!dry) {
        // the summary and notifications are real-run effects only: a preview never notifies or updates the count
        await store.setMeta("autopilot.summary", { at: new Date(at).toISOString(), total: visible.length, review, byDept, urgent: visible.filter((p) => p.when === "now").length, inputs });
        await onProposals?.({ visible, review });
      }
      const auto = Object.fromEntries(Object.keys(DETECTORS).filter((d) => levelOf(hq, d) === "auto").map((d) => [d, true]));
      let logs;
      try { logs = await store.listItems("autolog"); } catch (e) { throw new ReadFailedError("Autopilot's history", e); }
      const plan = planRun(props, { trust: auto, applied: appliedKeys(logs) });
      if (!Object.keys(auto).length) explain.push("No detector is set to act by itself, so nothing was changed.");
      if (!plan.length) return { summary: visible.length ? `${visible.length} suggestion${visible.length === 1 ? "" : "s"}, nothing to do by itself` : "Nothing to suggest", explain, quiet: true, changes: 0 };
      const byDet = new Map();
      for (const e of plan) (byDet.get(e.det) || byDet.set(e.det, []).get(e.det)).push(e.op);
      if (dry) {
        for (const [det, ops] of byDet) explain.push(`${DETECTORS[det].label}: would ${ops.map((o) => o.label || `${o.kind} ${o.id}`).slice(0, 8).join("; ")}${ops.length > 8 ? "; …" : ""}`);
        return { summary: `Would make ${plan.length} change${plan.length === 1 ? "" : "s"}`, explain, changes: 0, detail: { would: plan.length } };
      }
      let n = 0;
      const logIds = [], failed = [], skipped = [], conflicts = [];
      const applied = appliedKeys(logs);
      for (const [det, ops] of byDet) {
        try {
          const r = await applyOps({ store, det, ops, auto: true, title: DETECTORS[det].label, at: now(), applied, seen, fence, signal });
          if (r.log) { n += r.changes; logIds.push(...r.logs.map((l) => l.id)); explain.push(`${DETECTORS[det].label}: ${r.logs.flatMap((l) => l.ops).map((o) => `${o.field} ${o.from || "(empty)"} → ${o.to}`).slice(0, 6).join("; ")}${r.logs.length > 1 ? ` (in ${r.logs.length} history entries, each undone separately)` : ""}`); }
          for (const s of r.skipped) { if (s.conflict) continue; skipped.push({ det, id: s.op.id, why: s.why }); explain.push(`Skipped ${s.op.label || s.op.id}: ${s.why}`); }
          for (const c of r.conflicts) { conflicts.push({ det, kind: c.op.kind, id: c.op.id, why: c.why }); explain.push(`Left alone ${c.op.label || c.op.id}: ${c.why}`); }
        } catch (e) {
          // a lost lease stops everything: what was saved so far is reported with the error
          if (e?.code === "lease-lost" || e?.code === "timeout" || signal?.aborted) { e.partial = { changes: n, logIds }; throw e; }
          failed.push({ det, error: String(e?.message || e).slice(0, 200) });
          explain.push(`${DETECTORS[det].label}: failed (${String(e?.message || e).slice(0, 120)}); nothing of this check was saved, it will be tried again.`);
        }
      }
      const summary = failed.length
        ? `Made ${n} change${n === 1 ? "" : "s"}; ${failed.length} check${failed.length === 1 ? "" : "s"} failed and will be tried again`
        : n ? `Made ${n} change${n === 1 ? "" : "s"} you allowed (each can be undone)` : conflicts.length ? "Nothing changed: the records had been edited since" : "Nothing needed changing";
      return { summary, explain, changes: n, logId: logIds[0] || null, logIds, failed, skipped, conflicts };
    },
  };
}
