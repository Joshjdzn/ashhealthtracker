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
 *
 * Sprint 12: the snapshot follows the documented contract (docs/ECOSYSTEM_BRIDGE_SPEC.md), which the earlier mock
 * didn't: since=0 (or a cursor older than what's retained, after "resync") returns a PAGED snapshot of the current
 * state of every record (deletions left out), each page marked snapshot: true, ordered by a number fixed when the
 * record first appeared (so a change mid-snapshot can't shift the pages and skip a record), ending with a `next`
 * that continues incrementally from where the source was when the snapshot began. The old mock returned raw
 * history for since=0 and cut a post-compaction snapshot to one page.
 * onChanges(n, since): called before the nth changes request is answered (tests change the source mid-pagination).
 */
export function mockPeer(app, { key = "mock-key-for-tests-only-0000000000", versions = [1], pageSize = 200 } = {}) {
  const events = [];
  const revs = new Map();
  const order = new Map(); // "category|recordId" → fixed order number
  let seq = 0;
  const peer = { app, key, versions, mode: null, failPage: null, calls: 0, changesCalls: 0, offers: Object.keys(CATEGORIES).filter((c) => CATEGORIES[c].from === app), floor: 0, pageSize, onChanges: null, MOCK: true };

  /** Add a change at the source. → the event */
  peer.emit = (category, recordId, payload, { op = null, type = CATEGORIES[category]?.type, at = "2027-01-05T10:00:00Z", rev = null, eventId = null, source = app } = {}) => {
    const k = `${category}|${recordId}`;
    const r = rev ?? (revs.get(k) || 0) + 1;
    revs.set(k, Math.max(r, revs.get(k) || 0));
    seq += 1;
    if (!order.has(k)) order.set(k, seq);
    const ev = { schema: CONTRACT, source, eventId: eventId || `${app}.${seqText(seq)}`, recordId, type, category, rev: r, op: op || (r === 1 ? "create" : payload === null ? "delete" : "update"), at, cursor: seqText(seq), payload };
    events.push(ev);
    return ev;
  };
  /** Push a raw, possibly malformed event (for validation tests). */
  peer.raw = (ev) => { seq += 1; const k = `${ev.category}|${ev.recordId}`; if (!order.has(k)) order.set(k, seq); events.push({ ...ev, cursor: seqText(seq) }); };
  /** Forget events before a cursor (as a real app compacts); older cursors then get resync. */
  peer.compact = (uptoSeq) => { peer.floor = uptoSeq; };
  /** Where the source's feed is now (the latest cursor as a number). */
  peer.head = () => seq;
  /** The current state: the latest event per record, deletions left out. */
  const current = () => {
    const latest = new Map();
    for (const e of events) latest.set(`${e.category}|${e.recordId}`, e);
    return [...latest.entries()].filter(([, e]) => e.op !== "delete" && e.payload !== null).map(([k, e]) => ({ k, e, ord: order.get(k) ?? Number(e.cursor) })).sort((a, b) => a.ord - b.ord);
  };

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
      return res(200, { contract: peer.mode === "v2" ? "ecosystem-bridge/2" : CONTRACT, app, name: `${app} (mock)`, versions: peer.mode === "v2" ? [2] : peer.versions, schemaVersion: SCHEMA_VERSION, offers: peer.offers, accepts: [], endpoints: {}, limits: { maxPage: peer.pageSize } });
    }
    if (u.pathname === "/api/ecosystem/v1/health") return res(200, { contract: CONTRACT, app, ok: true });
    if (u.pathname === "/api/ecosystem/v1/changes") {
      peer.changesCalls++;
      const since = u.searchParams.get("since") || "0";
      if (peer.onChanges) await peer.onChanges(peer.changesCalls, since);
      if (peer.failPage && peer.changesCalls === peer.failPage) { peer.failPage = null; return res(500, { error: "mock page failure" }); }
      if (peer.mode === "garbage") return res(200, "<html>not json</html>");
      const lim = Math.min(peer.pageSize, Number(u.searchParams.get("limit")) || peer.pageSize);
      const base = { contract: CONTRACT, app, schemaVersion: SCHEMA_VERSION };
      const sm = since.match(/^s\.(\d+)\.(\d+)$/);
      if (since === "0" || sm) {
        const upto = sm ? Number(sm[1]) : seq, after = sm ? Number(sm[2]) : 0;
        const rest = current().filter((x) => x.ord > after);
        const page = rest.slice(0, lim);
        const more = rest.length > lim;
        return res(200, { ...base, events: page.map((x) => x.e), next: more ? `s.${upto}.${page.at(-1).ord}` : seqText(upto), more, snapshot: true });
      }
      if (!/^\d+$/.test(since)) return res(400, { error: "bad cursor", code: "bad-cursor" });
      const n = Number(since);
      if (n < peer.floor) return res(200, { ...base, events: [], next: "0", more: true, resync: true });
      const list = events.filter((e) => Number(e.cursor) > n);
      const page = list.slice(0, lim);
      return res(200, { ...base, events: page, next: page.length ? page.at(-1).cursor : since, more: list.length > lim });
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
