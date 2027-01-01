/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: guarded writes at the persistence boundary.

   store.putItems(entries, { fence, at, revOf }) checks, inside the same
   transaction that writes (Postgres: rows locked with SELECT … FOR UPDATE;
   file store: checked and applied in one synchronous step):
   - expect: each entry can name the revision (the record's updatedAt) it was
     computed from. If what's stored differs, nothing is written and a
     ConflictError lists every record that moved. expect: null means "must not
     exist yet" (used for idempotent history entries: the same change written
     twice is refused the second time).
   - fence: { name, holder, token } — the lease the writer holds and the fencing
     token it got when it took the lease. If the lease was lost (expired, taken
     over, released), nothing is written: a LeaseLostError. So a worker that
     stalled past its lease can't make stale writes after another took over.
   Entries: { kind, id, data, expect? } | { kind, id, del: true, expect? } | { meta, value }.
   ────────────────────────────────────────────────────────────────────────── */

export class ConflictError extends Error {
  constructor(conflicts) {
    super(`${conflicts.length} record${conflicts.length === 1 ? "" : "s"} changed since they were read`);
    this.code = "conflict";
    this.conflicts = conflicts;
  }
}

export class LeaseLostError extends Error {
  constructor(name, why = "lost") {
    super(`The ${name} lease was ${why}; nothing was written`);
    this.code = "lease-lost";
    this.lease = name;
  }
}

/** The revision a stored record is at (its updatedAt); null when it doesn't exist. */
export const revOfPlain = (_kind, data) => (data == null ? null : data.updatedAt ?? "");

/** A new updatedAt strictly after prev (same millisecond bumps by one), so every write moves the revision. */
export function stamp(prev, at = Date.now()) {
  const t = typeof at === "number" ? at : Date.parse(at);
  const p = prev ? Date.parse(prev) : NaN;
  return new Date(Number.isFinite(p) && p >= t ? p + 1 : t).toISOString();
}

/** Entries sorted so concurrent writers lock rows in the same order (no deadlocks). */
export const lockOrder = (entries) => [...entries].filter((e) => !e.meta && e.expect !== undefined).sort((a, b) => (a.kind === b.kind ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.kind < b.kind ? -1 : 1));

/** Check one fence against a lease row { holder, until, fence }. */
export function fenceOk(row, fence, at) {
  if (!fence) return true;
  return !!row && row.holder === fence.holder && Number(row.fence) === Number(fence.token) && Number(row.until) >= at;
}

/** Compare what's stored with what the entry expects. → conflict object or null. */
export function checkExpect(e, stored, revOf) {
  if (e.expect === undefined) return null;
  const exists = stored != null;
  if (e.expect === null) return exists ? { kind: e.kind, id: e.id, expected: null, actual: revOf(e.kind, stored) || "exists" } : null;
  const have = exists ? revOf(e.kind, stored) : null;
  return have === e.expect ? null : { kind: e.kind, id: e.id, expected: e.expect, actual: have };
}
