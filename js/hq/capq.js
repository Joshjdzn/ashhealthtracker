/* Ash HQ: the durable capture queue and capture inbox states (Sprint 11 §25). Pure and Node-importable.

   A capture is written to this browser's storage before it's sent and
   removed once the server has it, so a capture made offline (or just
   before the page closed) survives a reload and is sent when the
   connection is back. Only the capture's own text and suggestion are
   kept, for at most 14 days. */

export const CAPQ_KEY = "ash.capq.v1";
const MAX_AGE = 14 * 86400000, MAX = 100;

/** Add (or replace) a pending capture. */
export function enqueue(q = [], item, now = Date.now()) {
  return [...q.filter((x) => x.id !== item.id), { id: item.id, text: String(item.text || "").slice(0, 2000), suggested: item.suggested || "note", at: now, tries: 0, failed: false }].slice(-MAX);
}
/** Remove one once the server has it. */
export const dequeue = (q = [], id) => q.filter((x) => x.id !== id);
/** Mark a send that the server refused (kept, shown as failed, never silently dropped). */
export const markFailed = (q = [], id) => q.map((x) => (x.id === id ? { ...x, failed: true, tries: (x.tries || 0) + 1 } : x));
/** What still needs sending: not already in your records, not too old, not refused. Old ones are dropped. */
export function pending(q = [], haveIds = new Set(), now = Date.now()) {
  return q.filter((x) => now - (x.at || 0) <= MAX_AGE && !haveIds.has(x.id) && !x.failed);
}
/** Keep only entries worth keeping (drop saved or expired ones). */
export const prune = (q = [], haveIds = new Set(), now = Date.now()) => q.filter((x) => now - (x.at || 0) <= MAX_AGE && !haveIds.has(x.id));

/**
 * The capture inbox, in states: unprocessed, needs correction (the words were ambiguous), possible duplicates (same words
 * as another capture or an open task), waiting to send (this browser), failed, completed (filed), archived (dismissed).
 */
export function captureStates(captures = [], { queue = [], tasks = [], ambiguous = () => false } = {}) {
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const open = captures.filter((c) => c.status === "inbox");
  const seen = new Map(), dup = new Set();
  for (const c of open) { const n = norm(c.text); if (seen.has(n)) { dup.add(c.id); dup.add(seen.get(n)); } else seen.set(n, c.id); }
  const taskTitles = new Set(tasks.filter((t) => t.status !== "done" && t.status !== "cancelled").map((t) => norm(t.title)));
  for (const c of open) if (taskTitles.has(norm(c.text))) dup.add(c.id);
  const have = new Set(captures.map((c) => c.id));
  return {
    unprocessed: open.filter((c) => !dup.has(c.id) && !ambiguous(c)),
    correction: open.filter((c) => !dup.has(c.id) && ambiguous(c)),
    duplicates: open.filter((c) => dup.has(c.id)),
    waiting: queue.filter((x) => !x.failed && !have.has(x.id)),
    failed: queue.filter((x) => x.failed),
    completed: captures.filter((c) => c.status === "filed"),
    archived: captures.filter((c) => c.status === "dismissed"),
  };
}
