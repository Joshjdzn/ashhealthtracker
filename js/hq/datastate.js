/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: what a number's absence means. One vocabulary for every page,
   widget, briefing and automation input, so "nothing recorded", "not synced
   yet", "couldn't be read" and "genuinely zero" are never shown the same way.

   dataState({...}) → one of:
     ok          there is data and it's current
     zero        there is data and the value really is zero
     none        the source works and nothing has been recorded yet
     unsynced    a connected source hasn't delivered anything yet
     unavailable the source (a provider, another app) can't be reached now
     failed      the read itself failed (database, network): not the same as empty
     stale       there is data, but it's older than it should be
     restricted  it exists but this view isn't allowed to see it
   Pure; no DOM. Tested in test/s10reliability.test.js.
   ────────────────────────────────────────────────────────────────────────── */

export const DATA_STATES = ["ok", "zero", "none", "unsynced", "unavailable", "failed", "stale", "restricted"];

export const STATE_TEXT = {
  ok: "Up to date",
  zero: "Zero, as recorded",
  none: "Nothing recorded yet",
  unsynced: "Not synced yet",
  unavailable: "Source unavailable right now",
  failed: "Couldn't be read",
  stale: "Out of date",
  restricted: "Not shared with this view",
};

/** States where the value must not be shown as a number (it would read as a real zero). */
export const NO_VALUE = new Set(["none", "unsynced", "unavailable", "failed", "restricted"]);

const dayDiff = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/**
 * @param {object} o
 * @param {number|null} [o.count]      how many records there are (null = unknown)
 * @param {number|null} [o.value]      the figure itself, if any
 * @param {boolean} [o.error]          the read failed
 * @param {boolean} [o.restricted]     a permission hides it
 * @param {object|null} [o.source]     { connected, status: "ok"|"unavailable"|"error", lastSync }
 * @param {string|null} [o.asOf]       the date the data is from (YYYY-MM-DD)
 * @param {number|null} [o.staleDays]  older than this many days is stale
 * @param {string} [o.today]
 */
export function dataState({ count = null, value = null, error = false, restricted = false, source = null, asOf = null, staleDays = null, today = null } = {}) {
  if (restricted) return "restricted";
  if (error) return "failed";
  if (source) {
    // a source that can't be reached: whatever was kept from before is at best the last known figure
    if (source.status === "unavailable" || source.status === "error") return "unavailable";
    if (source.connected && !source.lastSync) return "unsynced";
  }
  if (count === 0) return "none";
  if (asOf && staleDays != null && today && dayDiff(asOf, today) > staleDays) return "stale";
  if (value === 0) return "zero";
  return "ok";
}

/** A figure for display: the formatted value, or what its absence means (never a bare 0 for missing data). */
export function showValue(value, state, fmt = (v) => String(v)) {
  if (NO_VALUE.has(state)) return { text: "—", note: STATE_TEXT[state], state };
  if (value == null) return { text: "—", note: STATE_TEXT.none, state: "none" };
  return { text: fmt(value), note: state === "stale" ? STATE_TEXT.stale : state === "zero" ? STATE_TEXT.zero : "", state };
}
