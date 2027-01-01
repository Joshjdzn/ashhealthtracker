/* Ash HQ: unsent changes kept on this device (Sprint 11 §28). Pure helpers (storage passed in) plus the
   browser wiring at the bottom.

   While offline, a record you save waits in memory (app.js) and, with this, also in this browser's storage,
   so closing the tab or the phone killing the app doesn't lose it. On the next start (or when the connection
   returns) each one is sent with the server version it was based on (_base), so a record that changed
   elsewhere in the meantime is never overwritten: the server refuses it and the edit goes to the Action
   Center's conflicts, as before.

   What's kept, and for how long:
   - one entry per record (the latest edit wins), at most 200, for at most 7 days (then dropped, and said so);
   - records in a private group (journal, money, people, trips, documents, decisions, medical) only if you
     allow that group on this device (Privacy & security → this browser), otherwise they wait in memory only;
   - switched off entirely with "Keep unsent changes on this device" (Personalize → This device);
   - cleared when you sign out. */

export const OUTBOX_KEY = "ash.outbox.v1";
export const OUTBOX_PREF = "ash.outbox.keep";
export const OUTBOX_DAYS = 7, OUTBOX_MAX = 200;

const read = (storage) => { try { const v = JSON.parse(storage.getItem(OUTBOX_KEY) || "[]"); return Array.isArray(v) ? v.filter((e) => e && typeof e.kind === "string" && e.rec && typeof e.rec.id === "string") : []; } catch { return []; } };
const write = (storage, list) => { try { if (list.length) storage.setItem(OUTBOX_KEY, JSON.stringify(list)); else storage.removeItem(OUTBOX_KEY); return true; } catch { return false; } };

/** May this record be kept on this device? group: its privacy group or null; local: hq.privacy.local. */
export const mayKeep = (group, local = {}, keep = true) => keep !== false && (!group || local[group] === true);

/** Keep (or replace) the unsent edit for one record. → true if stored */
export function keepUnsent(storage, { kind, rec, base = null, at = new Date().toISOString() }) {
  const list = read(storage).filter((e) => !(e.kind === kind && e.rec.id === rec.id));
  list.push({ kind, rec, base, at });
  return write(storage, list.slice(-OUTBOX_MAX));
}
export function dropUnsent(storage, kind, id) { const list = read(storage); const next = list.filter((e) => !(e.kind === kind && e.rec.id === id)); if (next.length !== list.length) write(storage, next); }
export const unsent = (storage) => read(storage);
/** Drop entries older than 7 days. → { kept, expired } */
export function pruneUnsent(storage, now = Date.now()) {
  const list = read(storage), kept = list.filter((e) => now - Date.parse(e.at || 0) <= OUTBOX_DAYS * 86400000);
  if (kept.length !== list.length) write(storage, kept);
  return { kept, expired: list.length - kept.length };
}
export const clearUnsent = (storage) => write(storage, []);

// sign-out clears it (as the travel offline copy does)
if (typeof document !== "undefined") document.addEventListener("submit", (e) => { if (/\/logout/.test(e.target?.getAttribute?.("action") || "")) { try { clearUnsent(localStorage); } catch {} } }, true);
