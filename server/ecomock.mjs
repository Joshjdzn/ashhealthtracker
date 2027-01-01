/* ──────────────────────────────────────────────────────────────────────────
   MOCK PEERS — FOR TESTS AND THE CONTRACT FIXTURES ONLY.
   A stand-in for Specular HQ or Entertainment OS that speaks Ecosystem
   Bridge v1 as a source, used to test Ash HQ's side before the real apps
   exist. It is never wired into the running app: production connections
   only ever talk to a real address the owner entered, through netguard.
   Nothing produced by a mock is ever shown as a live connection.
   ────────────────────────────────────────────────────────────────────────── */
import { CONTRACT, SCHEMA_VERSION, CATEGORIES } from "../js/hq/ecosystem.js";

const seqText = (n) => String(n).padStart(8, "0");

/**
 * A mock source app. mode: null | "down" (can't be reached) | "500" | "429" | "v2" (speaks only version 2) |
 * "garbage" (answers something that isn't a page). failPage: make the Nth changes request fail with 500 once.
 */
export function mockPeer(app, { key = "mock-key-for-tests-only-0000000000", versions = [1] } = {}) {
  const events = [];
  const revs = new Map();
  let seq = 0;
  const peer = { app, key, versions, mode: null, failPage: null, calls: 0, changesCalls: 0, offers: Object.keys(CATEGORIES).filter((c) => CATEGORIES[c].from === app), floor: 0, MOCK: true };

  /** Add a change at the source. → the event */
  peer.emit = (category, recordId, payload, { op = null, type = CATEGORIES[category]?.type, at = "2027-01-05T10:00:00Z", rev = null, eventId = null, source = app } = {}) => {
    const r = rev ?? (revs.get(`${category}|${recordId}`) || 0) + 1;
    revs.set(`${category}|${recordId}`, Math.max(r, revs.get(`${category}|${recordId}`) || 0));
    seq += 1;
    const ev = { schema: CONTRACT, source, eventId: eventId || `${app}.${seqText(seq)}`, recordId, type, category, rev: r, op: op || (r === 1 ? "create" : payload === null ? "delete" : "update"), at, cursor: seqText(seq), payload };
    events.push(ev);
    return ev;
  };
  /** Push a raw, possibly malformed event (for validation tests). */
  peer.raw = (ev) => { seq += 1; events.push({ ...ev, cursor: seqText(seq) }); };
  /** Forget events before a cursor (as a real app compacts); older cursors then get resync. */
  peer.compact = (uptoSeq) => { peer.floor = uptoSeq; };

  peer.fetch = async (url, init = {}) => {
    peer.calls++;
    if (peer.mode === "down") throw new Error("connect ECONNREFUSED (mock)");
    const u = new URL(url);
    const auth = init.headers?.authorization || "";
    const res = (status, body, headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: { get: (k) => headers[String(k).toLowerCase()] ?? null }, json: async () => { if (typeof body === "string") throw new Error("not json"); return structuredClone(body); }, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });
    if (auth !== `Bearer ${peer.key}`) return res(401, { error: "bad key" });
    if (peer.mode === "500") return res(500, { error: "mock failure" });
    if (peer.mode === "429") return res(429, { error: "slow down" }, { "retry-after": "30" });
    if (u.pathname === "/api/ecosystem/v1/capabilities") {
      return res(200, { contract: peer.mode === "v2" ? "ecosystem-bridge/2" : CONTRACT, app, name: `${app} (mock)`, versions: peer.mode === "v2" ? [2] : peer.versions, schemaVersion: SCHEMA_VERSION, offers: peer.offers, accepts: [], endpoints: {}, limits: { maxPage: 200 } });
    }
    if (u.pathname === "/api/ecosystem/v1/changes") {
      peer.changesCalls++;
      if (peer.failPage && peer.changesCalls === peer.failPage) { peer.failPage = null; return res(500, { error: "mock page failure" }); }
      if (peer.mode === "garbage") return res(200, "<html>not json</html>");
      const since = u.searchParams.get("since") || "0";
      const lim = Math.min(200, Number(u.searchParams.get("limit")) || 200);
      const n = since === "0" ? 0 : Number(since);
      if (since !== "0" && n < peer.floor) return res(200, { contract: CONTRACT, app, events: [], next: "0", more: true, resync: true });
      // a snapshot (since=0) after compaction: the latest state per record
      let list = events.filter((e) => Number(e.cursor) > n);
      if (since === "0" && peer.floor) {
        const latest = new Map();
        for (const e of events) latest.set(`${e.category}|${e.recordId}`, e);
        list = [...latest.values()].filter((e) => e.op !== "delete");
        return res(200, { contract: CONTRACT, app, events: list.slice(0, lim), next: seqText(seq), more: false, snapshot: true });
      }
      const page = list.slice(0, lim);
      return res(200, { contract: CONTRACT, app, schemaVersion: SCHEMA_VERSION, events: page, next: page.length ? page.at(-1).cursor : since, more: list.length > lim });
    }
    return res(404, { error: "mock: not found" });
  };
  return peer;
}

/** Route a request to whichever mock owns the host (https://<app>.mockpeer.dev; never resolved: requests stay in the process). */
export function mockNetwork(...peers) {
  return async (url, init) => {
    const host = new URL(url).host;
    const p = peers.find((x) => host === `${x.app}.mockpeer.dev`);
    if (!p) throw new Error("mock network: unknown host");
    return p.fetch(url, init);
  };
}
