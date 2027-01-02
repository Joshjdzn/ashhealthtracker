/* Ash HQ: unsent changes kept on this device (Sprint 11 §28, hardened in Sprint 12). Pure helpers (storage passed in)
   plus the browser wiring at the bottom.

   While offline, a record you save waits in memory (app.js) and, with this, also in this browser's storage,
   so closing the tab or the phone killing the app doesn't lose it. On the next start (or when the connection
   returns) each one is sent with the server version it was based on (_base), so a record that changed
   elsewhere in the meantime is never overwritten: the server refuses it and the edit goes to the Action
   Center's conflicts, as before.

   Rules (Sprint 12, from the independent review):
   - Nothing is dropped silently. At the limit (200) a new edit isn't stored here and the page says so (it still
     waits in memory); older entries are never pushed out to make room. A storage failure (full, blocked) is
     reported the same way.
   - Entries older than 7 days aren't deleted: they're handed back (pruneUnsent → expired) and the page moves them
     to the Action Center to apply or let go.
   - Each tab keeps its own entry per record (tab id), so two tabs editing the same record offline can't overwrite
     each other's pending change here: both are sent, the second meets the first as a conflict.
   - Privacy: a private group (journal, money, people, trips, documents, decisions, medical) is kept only if you
     allow that group on this device. Turning that off (or "Keep unsent changes on this device") removes those
     entries from storage at once (purgeUnsent); replay checks the current permission again.
   - Discarding clears storage and leaves a marker (discardedAt) so every tab also drops what it holds in memory.
   - Signing out clears it; being signed out from another device clears the private entries (app.js).
   - Only one tab replays at a time (Web Locks where the browser has them). */

export const OUTBOX_KEY = "ash.outbox.v1";
export const OUTBOX_PREF = "ash.outbox.keep";
export const DISCARD_KEY = "ash.outbox.discardedAt";
export const OUTBOX_DAYS = 7, OUTBOX_MAX = 200;

const read = (storage) => { try { const v = JSON.parse(storage.getItem(OUTBOX_KEY) || "[]"); return Array.isArray(v) ? v.filter((e) => e && typeof e.kind === "string" && e.rec && typeof e.rec.id === "string") : []; } catch { return []; } };
const write = (storage, list) => { try { if (list.length) storage.setItem(OUTBOX_KEY, JSON.stringify(list)); else storage.removeItem(OUTBOX_KEY); return true; } catch { return false; } };
const same = (e, kind, id, tab) => e.kind === kind && e.rec.id === id && (tab === undefined || (e.tab || null) === (tab || null));

/** May this record be kept on this device? group: its privacy group or null; local: hq.privacy.local. */
export const mayKeep = (group, local = {}, keep = true) => keep !== false && (!group || local[group] === true);

/**
 * Keep (or replace) this tab's unsent edit for one record. → { ok: true } | { ok: false, reason: "full" | "storage" }.
 * Never pushes another entry out to make room.
 */
export function keepUnsent(storage, { kind, rec, base = null, at = new Date().toISOString(), tab = null }) {
  const list = read(storage);
  const rest = list.filter((e) => !same(e, kind, rec.id, tab));
  if (rest.length >= OUTBOX_MAX) return { ok: false, reason: "full" };
  rest.push({ kind, rec, base, at, tab });
  return write(storage, rest) ? { ok: true } : { ok: false, reason: "storage" };
}
/** Forget the unsent edit for a record (this tab's, or every tab's when tab is undefined). */
export function dropUnsent(storage, kind, id, tab) { const list = read(storage); const next = list.filter((e) => !same(e, kind, id, tab)); if (next.length !== list.length) write(storage, next); }
export const unsent = (storage) => read(storage);
/** Entries older than 7 days leave storage and are handed back, never just deleted. → { kept, expired } */
export function pruneUnsent(storage, now = Date.now()) {
  const list = read(storage);
  const old = (e) => !(now - Date.parse(e.at || 0) <= OUTBOX_DAYS * 86400000);
  const kept = list.filter((e) => !old(e)), expired = list.filter(old);
  if (expired.length) write(storage, kept);
  return { kept, expired };
}
/** Remove the entries this device may no longer keep (a privacy permission taken away). → the removed entries */
export function purgeUnsent(storage, allowed) {
  const list = read(storage), gone = list.filter((e) => !allowed(e));
  if (gone.length) write(storage, list.filter((e) => allowed(e)));
  return gone;
}
/** Discard everything kept here, and tell every tab (they drop what they hold in memory from before now). → how many */
export function discardUnsent(storage, at = Date.now()) {
  const n = read(storage).length;
  write(storage, []);
  try { storage.setItem(DISCARD_KEY, String(at)); } catch { /* the list is gone anyway */ }
  return n;
}
export const discardedAt = (storage) => { try { return Number(storage.getItem(DISCARD_KEY)) || 0; } catch { return 0; } };
export const clearUnsent = (storage) => write(storage, []);

/** This tab's id (kept for the tab's life, so a reload keeps its entries its own). */
export function tabId(session) {
  try { let id = session.getItem("ash.tab"); if (!id) { id = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; session.setItem("ash.tab", id); } return id; } catch { return null; }
}
/** Run fn while holding a named lock across this browser's tabs (when the browser supports it); null if another tab holds it. */
export async function withLock(name, fn) {
  const locks = typeof navigator !== "undefined" ? navigator.locks : null;
  if (locks?.request) return locks.request(name, { ifAvailable: true }, (lock) => (lock ? fn() : null));
  return fn();
}

// sign-out clears it (as the travel offline copy does)
if (typeof document !== "undefined") document.addEventListener("submit", (e) => { if (/\/logout/.test(e.target?.getAttribute?.("action") || "")) { try { clearUnsent(localStorage); } catch {} } }, true);
