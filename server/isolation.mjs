/* ──────────────────────────────────────────────────────────────────────────
   Isolated mode (ASH_ISOLATED=1): for a restored copy, a recovery rehearsal or any second copy of Ash HQ.

   A restored copy holds the owner's real connections, push subscriptions and automation settings. Started normally it
   would sync mail and calendars, send notifications, run Autopilot and call outside services as if it were the live
   site. In isolated mode it does none of that:

   - every outside request is refused: the global fetch (Google, push, AI, food lookup and anything else that uses it)
     and netguard's guarded requests (calendar feeds, SimpleFIN, weather, radar feeds, the Ecosystem Bridge);
   - the schedules are off: automation jobs, notifications, calendar feeds, connection syncs, re-sealing;
   - the page shows a banner saying so.

   Local backups still work: they stay on the copy's own disk or database. Sign-in is unchanged.
   ────────────────────────────────────────────────────────────────────────── */

export const isIsolated = (env = process.env) => env.ASH_ISOLATED === "1" || env.ASH_ISOLATED === "true";

export const ISOLATED_MESSAGE = "This copy of Ash HQ is isolated (ASH_ISOLATED): it makes no outside requests.";

let on = false;
export const isolatedNow = () => on;

/** Refuse every outside request from this process. Call before createApp. → the createApp options that go with it. */
export function isolate({ log = console } = {}) {
  on = true;
  const refuse = async (url) => {
    let host = "";
    try { host = new URL(typeof url === "string" ? url : url?.url || String(url)).host; } catch { /* not a URL */ }
    log.warn?.(`[isolated] refused an outside request${host ? ` to ${host}` : ""}`);
    throw Object.assign(new Error(ISOLATED_MESSAGE), { isolated: true });
  };
  globalThis.fetch = refuse;
  return { notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false, isolated: true };
}

/** For tests: back to normal. */
export function unisolate(fetchImpl) { on = false; if (fetchImpl) globalThis.fetch = fetchImpl; }
