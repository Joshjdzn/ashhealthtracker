/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Ecosystem Bridge v1 on the server (contract in js/hq/ecosystem.js,
   spec in docs/ECOSYSTEM_BRIDGE_SPEC.md).

   Two directions, each with its own key:
   - Ash HQ as the SOURCE: peers pull GET /api/ecosystem/v1/changes with a key
     Ash HQ issued them ("ebk1_<id>_<secret>", shown once; only a keyed
     fingerprint is stored). What they get is decided here, at request time,
     from the categories the owner shared with that app — never from what the
     caller asks for. Everything starts off.
   - Ash HQ as the RECEIVER: the "ecosystem" job pulls each connected peer's
     changes with the key that peer issued to Ash HQ (sealed in the vault,
     bound to the peer's row; never shown again). Each page of events is
     validated, deduplicated, checked for stale revisions and written together
     with the advanced cursor in one transaction (putItems with a meta entry),
     fenced by the job's lease.

   Outbound changes are produced by publishing: the job computes what each
   shared category looks like now (outboundItems, own records only, never
   bridged ones — no loops), diffs it with what was last published (ext
   "ecopub") and appends change events (ext "ecoevt", sealed) with a growing
   sequence that is the cursor. Revoking a category publishes tombstones so
   the peer removes what it had. Old events are compacted after RETAIN_DAYS;
   a cursor older than that gets { resync: true } and a fresh snapshot.

   Requests to peers go through netguard (https on 443, public addresses
   only, no redirects). Nothing here sends anything anywhere unless the owner
   connected a peer and switched a category on.
   ────────────────────────────────────────────────────────────────────────── */
import { randomBytes } from "node:crypto";
import { CONTRACT, SCHEMA_VERSION, SUPPORTED_VERSIONS, SELF, APPS, PEERS, MAX_PAGE, CATEGORIES, PEER_CONVENTIONS, OUTBOUND, INBOUND, checkEnvelope, negotiate, outboundItems, diffPublished, planImport, VERIFY_CHECKS, verifySummary } from "../js/hq/ecosystem.js";
import { cleanHQ, cleanRecord } from "../js/hq/records.js";
import { stamp } from "./storeguard.mjs";
import { guardedFetch, checkPublicUrl } from "./netguard.mjs";
import { ownerDay } from "./notify.mjs";

export const RETAIN_DAYS = 90;
export const KEY_DAYS = 180; // issued keys expire; rotate before then
export const ROTATE_GRACE_DAYS = 7; // a rotated key keeps working this long so the peer can switch
const RATE_PER_MIN = 120;
const SEEN_KEEP = 5000;
const DAY = 86_400_000;
const seqText = (n) => String(n).padStart(12, "0");
const okApp = (a) => PEERS.includes(a);

export class PeerError extends Error {
  constructor(message, { status = 0, code = "peer", retryAfter = null } = {}) { super(message); this.status = status; this.code = code; this.retryAfter = retryAfter; }
}

/** The owner's bridge settings, cleaned. Everything defaults to off. */
export function cleanPeers(raw = {}) {
  const out = {};
  for (const app of PEERS) {
    const p = raw?.[app] && typeof raw[app] === "object" ? raw[app] : {};
    const receive = {}, share = {};
    for (const c of INBOUND(app)) if (p.receive?.[c] === true) receive[c] = true;
    for (const c of OUTBOUND(app)) if (p.share?.[c] === true) share[c] = true;
    const url = typeof p.url === "string" && !(checkPublicUrl(p.url) instanceof Error) ? p.url.replace(/\/+$/, "") : null;
    out[app] = { url, receive, share, paused: p.paused === true, keepDays: Number.isInteger(p.keepDays) && p.keepDays >= 7 && p.keepDays <= 3650 ? p.keepDays : 365, inKey: typeof p.inKey === "string" ? p.inKey : null, inKeyAt: typeof p.inKeyAt === "string" ? p.inKeyAt : null };
  }
  return out;
}
/** What the page may see of the settings: never the sealed key itself. */
const publicPeer = (p) => ({ url: p.url, receive: p.receive, share: p.share, paused: p.paused, keepDays: p.keepDays, hasKey: !!p.inKey, keyAddedAt: p.inKeyAt });

/**
 * @param {object} o
 * @param {object} o.store
 * @param {object} o.vault
 * @param {() => number} [o.now]
 * @param {Function} [o.fetchImpl]  how peers are reached (default: netguard's guarded HTTPS fetch). Tests pass mocks.
 * @param {Function} [o.secLog]
 */
export function createEcosystem({ store, vault, now = () => Date.now(), fetchImpl = null, secLog = async () => {} }) {
  const dom = vault.domain("ecosystem");
  const fetchPeer = fetchImpl || guardedFetch({ timeoutMs: 15_000, maxBytes: 4_000_000 });
  const rate = new Map(); // key id → { start, n }

  const getPeers = async () => cleanPeers((await store.getMeta("eco.peers")) || {});
  const setPeers = (p) => store.setMeta("eco.peers", p);
  const getKeys = async () => (await store.getMeta("eco.keys")) || [];
  const setKeys = (k) => store.setMeta("eco.keys", k);
  const inKeyOf = (app, p) => { if (!p.inKey) return null; try { return dom.open(p.inKey, `inbound|${app}`); } catch { return null; } };

  /* ── keys Ash HQ issues to peers ──────────────────────────────────────── */
  async function issueKey(app, { rotateOf = null } = {}) {
    if (!okApp(app)) throw new Error("Unknown app");
    const id = randomBytes(6).toString("hex"), secret = randomBytes(24).toString("base64url");
    const at = now();
    const keys = await getKeys();
    const next = keys.map((k) => (rotateOf && k.id === rotateOf && !k.revokedAt ? { ...k, graceUntil: new Date(at + ROTATE_GRACE_DAYS * DAY).toISOString(), rotatedTo: id } : k));
    next.push({ id, app, hash: dom.mac(`${id}.${secret}`), createdAt: new Date(at).toISOString(), expiresAt: new Date(at + KEY_DAYS * DAY).toISOString(), lastUsedAt: null, revokedAt: null, ...(rotateOf ? { rotatedFrom: rotateOf } : {}) });
    await setKeys(next.slice(-50));
    return { id, key: `ebk1_${id}_${secret}`, expiresAt: next.at(-1).expiresAt };
  }
  async function revokeKey(id) {
    const keys = await getKeys();
    if (!keys.some((k) => k.id === id)) return false;
    await setKeys(keys.map((k) => (k.id === id && !k.revokedAt ? { ...k, revokedAt: new Date(now()).toISOString() } : k)));
    return true;
  }
  const publicKey = (k, at) => ({ id: k.id, app: k.app, createdAt: k.createdAt, expiresAt: k.expiresAt, lastUsedAt: k.lastUsedAt, revokedAt: k.revokedAt, graceUntil: k.graceUntil || null, rotatedTo: k.rotatedTo || null, state: keyState(k, at) });
  function keyState(k, at) {
    if (k.revokedAt) return "revoked";
    if (Date.parse(k.expiresAt) < at) return "expired";
    if (k.graceUntil && Date.parse(k.graceUntil) < at) return "rotated";
    if (k.graceUntil) return "rotating";
    return "active";
  }

  /** Which peer a bearer key belongs to, or why not. → { app, key } | { error, status } */
  async function authPeer(req) {
    const h = String(req.headers.authorization || "");
    const m = h.match(/^Bearer (ebk1_([a-f0-9]{12})_([A-Za-z0-9_-]{20,64}))$/);
    if (!m) return { status: 401, error: "An Ecosystem Bridge key is needed (Authorization: Bearer ebk1_…)" };
    const keys = await getKeys();
    const k = keys.find((x) => x.id === m[2]);
    const at = now();
    if (!k || !dom.macMatches(`${m[2]}.${m[3]}`, k.hash)) return { status: 401, error: "That key isn't recognised" };
    const st = keyState(k, at);
    if (st === "revoked") return { status: 401, error: "That key was revoked" };
    if (st === "expired" || st === "rotated") return { status: 401, error: "That key has expired; ask the owner for a new one" };
    // rate limit per key
    const r = rate.get(k.id) || { start: at, n: 0 };
    if (at - r.start > 60_000) { r.start = at; r.n = 0; }
    r.n += 1; rate.set(k.id, r);
    if (r.n > RATE_PER_MIN) return { status: 429, error: "Too many requests; slow down", retryAfter: Math.ceil((r.start + 60_000 - at) / 1000) };
    if (!k.lastUsedAt || at - Date.parse(k.lastUsedAt) > 10 * 60_000) await setKeys(keys.map((x) => (x.id === k.id ? { ...x, lastUsedAt: new Date(at).toISOString() } : x))).catch(() => {});
    return { app: k.app, key: k };
  }

  /* ── publishing what Ash HQ shares ────────────────────────────────────── */
  async function loadPublished() {
    const rows = [];
    let cursor;
    for (let i = 0; i < 100; i++) { const r = await store.extList("ecopub", { limit: 500, order: "asc", cursor }); rows.push(...r.rows); if (!r.next) break; cursor = r.next; }
    return new Map(rows.map((r) => [r.id, r.data]));
  }
  /**
   * Bring the outbound feed up to date. → { events: n, byCategory }. Only categories shared with some app are
   * computed; a category that was shared and no longer is gets tombstones, so the peer removes its copies.
   */
  async function publish({ fence = null, at = now() } = {}) {
    const peers = await getPeers();
    const hq = cleanHQ((await store.getMeta("hq")) || {});
    const today = (await ownerDay(store, at)).key;
    const tz = (await store.getMeta("notifySettings"))?.timeZone || null;
    const offset = (d) => tzOffsetMin(tz, d);
    const need = (kind) => store.listItems(kind).catch((e) => { throw Object.assign(new Error(`Couldn't read your ${kind} records: ${e.message}`), { code: "read-failed" }); });
    const [events, trips, plans, goals] = await Promise.all([need("event"), need("trip"), need("plan"), need("goal")]);
    const prev = await loadPublished();
    const changes = [];
    const shared = new Set(PEERS.flatMap((a) => (peers[a].paused ? [] : Object.keys(peers[a].share))));
    const everPublished = new Set([...prev.keys()].map((k) => k.split("|")[0]));
    for (const cat of Object.keys(CATEGORIES).filter((c) => CATEGORIES[c].from === SELF)) {
      if (shared.has(cat)) changes.push(...diffPublished(cat, prev, outboundItems(cat, { events, trips, plans, goals, hq, today, offset, tz, free: freeWindows(events, today, hq, offset) })));
      else if (everPublished.has(cat)) changes.push(...diffPublished(cat, prev, [])); // unshared: tombstones for what the peer holds
    }
    if (!changes.length) return { events: 0, byCategory: {} };
    const seq0 = Number((await store.getMeta("eco.seq")) || 0);
    const seqEnd = seq0 + changes.length;
    // reserve the sequence first (fenced), then write the events and the new published state
    if (fence && store.putMeta) await store.putMeta("eco.seq", seqEnd, { fence, at }); else await store.setMeta("eco.seq", seqEnd);
    const iso = new Date(at).toISOString();
    const evRows = [], pubRows = [], byCategory = {};
    changes.forEach((c, i) => {
      const seq = seq0 + i + 1, cursor = seqText(seq);
      const ev = { schema: CONTRACT, source: SELF, eventId: `ash.${cursor}.${(c.fp || "del").slice(0, 8)}`, recordId: c.recordId, type: c.type, category: c.category, rev: c.rev, op: c.op, at: iso, cursor, payload: c.op === "delete" ? null : c.payload };
      evRows.push({ id: cursor, sort: cursor, tags: [`cat:${c.category}`, `to:${CATEGORIES[c.category].to}`], data: ev });
      pubRows.push({ id: c.key, sort: c.key, tags: [`cat:${c.category}`], data: { rev: c.rev, fp: c.fp, type: c.type, deleted: c.op === "delete", payload: c.op === "delete" ? null : c.payload, seq } });
      byCategory[c.category] = (byCategory[c.category] || 0) + 1;
    });
    await store.extPut("ecoevt", evRows);
    await store.extPut("ecopub", pubRows);
    return { events: changes.length, byCategory };
  }

  /** Drop events older than the retention window (the published state stays, for snapshots). */
  async function compact(at = now()) {
    const cut = new Date(at - RETAIN_DAYS * DAY).toISOString();
    const old = [];
    let cursor;
    for (let i = 0; i < 50; i++) {
      const r = await store.extList("ecoevt", { limit: 500, order: "asc", cursor });
      let stop = false;
      for (const row of r.rows) { if (row.data.at < cut) old.push(row.id); else { stop = true; break; } }
      if (stop || !r.next) break;
      cursor = r.next;
    }
    if (old.length) { await store.extDelete("ecoevt", old); await store.setMeta("eco.floor", Number(old.at(-1))); }
    return old.length;
  }

  /** What an app may read right now (the owner's current choices for that app). */
  const allowedFor = (peers, app) => (peers[app] && !peers[app].paused ? new Set(Object.keys(peers[app].share)) : new Set());

  /* ── the machine routes peers call ────────────────────────────────────── */
  async function capabilitiesFor(app) {
    const peers = await getPeers();
    return {
      contract: CONTRACT, app: SELF, name: APPS[SELF].name, versions: SUPPORTED_VERSIONS, schemaVersion: SCHEMA_VERSION,
      offers: [...allowedFor(peers, app)].filter((c) => CATEGORIES[c].to === app),
      accepts: INBOUND(app).filter((c) => peers[app]?.receive?.[c]),
      endpoints: { capabilities: "/api/ecosystem/v1/capabilities", changes: "/api/ecosystem/v1/changes", health: "/api/ecosystem/v1/health" },
      limits: { maxPage: MAX_PAGE, ratePerMinute: RATE_PER_MIN, retainDays: RETAIN_DAYS },
      serverTime: new Date(now()).toISOString(),
    };
  }

  /**
   * GET /changes?since=<cursor>&limit=<n>
   * since missing or "0": a snapshot of what's shared now (paged with "snap.<seq>.<offset>"), then incremental.
   * Deletes (tombstones) addressed to this app are always delivered, even after a category is unshared.
   */
  async function changesFor(app, { since = "0", limit = MAX_PAGE } = {}) {
    const peers = await getPeers();
    const allowed = [...allowedFor(peers, app)].filter((c) => CATEGORIES[c].to === app);
    const lim = Math.max(1, Math.min(MAX_PAGE, Number(limit) || MAX_PAGE));
    const head = Number((await store.getMeta("eco.seq")) || 0);
    const floor = Number((await store.getMeta("eco.floor")) || 0);
    const base = { contract: CONTRACT, app: SELF, schemaVersion: SCHEMA_VERSION, serverTime: new Date(now()).toISOString() };
    const snap = String(since).match(/^snap\.(\d{1,15})\.(\d{1,9})$/);
    if (since === "0" || since === "" || snap || (/^\d{1,15}$/.test(since) && Number(since) < floor)) {
      const upto = snap ? Number(snap[1]) : head, offset = snap ? Number(snap[2]) : 0;
      const pub = [...(await loadPublished()).entries()].filter(([k, v]) => !v.deleted && allowed.includes(k.split("|")[0]) && v.seq <= upto).sort(([a], [b]) => (a < b ? -1 : 1));
      const page = pub.slice(offset, offset + lim);
      const events = page.map(([k, v]) => { const [category, ...rest] = k.split("|"); return { schema: CONTRACT, source: SELF, eventId: `ash.snap.${seqText(v.seq)}.${(v.fp || "").slice(0, 8)}`, recordId: rest.join("|"), type: v.type, category, rev: v.rev, op: "update", at: base.serverTime, cursor: seqText(v.seq), payload: v.payload }; });
      const more = offset + lim < pub.length;
      return { ...base, events, next: more ? `snap.${upto}.${offset + lim}` : seqText(upto), more, ...(!snap && since !== "0" && since !== "" ? { resync: true } : {}), snapshot: true };
    }
    if (!/^\d{1,15}$/.test(since)) throw new PeerError("That cursor isn't one this app gave", { status: 400, code: "bad-cursor" });
    const events = [];
    let cursor = `${seqText(Number(since))}\u0000${seqText(Number(since))}`, last = seqText(Number(since)), more = false;
    for (let pages = 0; pages < 10 && events.length < lim; pages++) {
      const r = await store.extList("ecoevt", { limit: lim, order: "asc", cursor, tags: [`to:${app}`] });
      for (const row of r.rows) {
        const e = row.data;
        last = e.cursor;
        if (e.op === "delete" || allowed.includes(e.category)) events.push(e);
        if (events.length >= lim) break;
      }
      if (!r.next || events.length >= lim) { more = !!r.next || (events.length >= lim && Number(last) < head); break; }
      cursor = r.next;
    }
    return { ...base, events, next: last, more };
  }

  /** Route handler for /api/ecosystem/v1/* (no session: the bearer key is the credential). → true if handled */
  async function peerRoute(req, res, path, json) {
    if (!path.startsWith("/api/ecosystem/v1/")) return false;
    const who = await authPeer(req);
    if (who.error) {
      if (who.status === 401) await secLog("ecosystem.refused", { why: who.error }, req).catch(() => {});
      if (who.retryAfter) res.setHeader("retry-after", String(who.retryAfter));
      json(res, who.status, { error: who.error });
      return true;
    }
    if (req.method !== "GET") { json(res, 405, { error: "GET only" }); return true; }
    const u = new URL(req.url, "http://x");
    try {
      if (path === "/api/ecosystem/v1/capabilities") { json(res, 200, await capabilitiesFor(who.app)); return true; }
      if (path === "/api/ecosystem/v1/health") { json(res, 200, { contract: CONTRACT, app: SELF, ok: true, serverTime: new Date(now()).toISOString() }); return true; }
      if (path === "/api/ecosystem/v1/changes") { json(res, 200, await changesFor(who.app, { since: u.searchParams.get("since") || "0", limit: u.searchParams.get("limit") })); return true; }
    } catch (e) {
      if (e instanceof PeerError) { json(res, e.status || 400, { error: e.message, code: e.code }); return true; }
      throw e;
    }
    json(res, 404, { error: "Not part of Ecosystem Bridge v1" });
    return true;
  }

  /* ── pulling from peers ───────────────────────────────────────────────── */
  async function call(app, p, path) {
    const key = inKeyOf(app, p);
    if (!key) throw new PeerError("No key from this app yet", { code: "no-key" });
    if (!p.url) throw new PeerError("No address for this app yet", { code: "no-url" });
    let r;
    try { r = await fetchPeer(`${p.url}${path}`, { headers: { authorization: `Bearer ${key}`, accept: "application/json" } }); } catch (e) { throw new PeerError(`${APPS[app].name} couldn't be reached (${e.message})`, { code: "unavailable" }); }
    if (r.status === 401 || r.status === 403) throw new PeerError(`${APPS[app].name} refused Ash HQ's key (it may have been revoked or expired)`, { status: r.status, code: "auth" });
    if (r.status === 429) throw new PeerError(`${APPS[app].name} asked Ash HQ to slow down`, { status: 429, code: "rate", retryAfter: Number(r.headers?.get?.("retry-after")) || null });
    if (r.status >= 500) throw new PeerError(`${APPS[app].name} had a problem (${r.status})`, { status: r.status, code: "unavailable" });
    if (!r.ok) throw new PeerError(`${APPS[app].name} answered ${r.status}`, { status: r.status, code: "peer" });
    try { return await r.json(); } catch { throw new PeerError(`${APPS[app].name} sent something that isn't JSON`, { code: "bad-answer" }); }
  }

  /** Check a peer: reachable, the key works, versions match. → { ok, version, offers, unknown, why } */
  async function check(app) {
    const p = (await getPeers())[app];
    const caps = await call(app, p, "/api/ecosystem/v1/capabilities");
    const n = negotiate(caps);
    if (!n.ok) return { ok: false, why: n.why, caps: { app: caps?.app, versions: caps?.versions } };
    if (caps.app !== app) return { ok: false, why: `That address is ${APPS[caps.app]?.name || caps.app}, not ${APPS[app].name}` };
    return { ok: true, version: n.version, offers: (caps.offers || []).filter((c) => INBOUND(app).includes(c)), unknown: n.unknown, accepts: caps.accepts || [] };
  }

  /**
   * Sprint 11 §24.1: check a peer against this contract, step by step, reading only (nothing is imported or
   * written except the result). Each check passes, fails, warns or says why it couldn't be tested; nothing is
   * assumed compatible. `live` says whether it ran over the real network (false when the app was started with a
   * test double, as the tests and fixtures do). The result is kept in meta `eco.verify.<app>`.
   */
  async function verify(app) {
    if (!okApp(app)) throw new Error("Unknown app");
    const p = (await getPeers())[app];
    const at = new Date(now()).toISOString();
    const res = Object.fromEntries(VERIFY_CHECKS.map(([id]) => [id, { state: "untested", detail: "" }]));
    const set = (id, state, detail) => { res[id] = { state, detail: String(detail || "").slice(0, 300) }; };
    let rate = null; // a "slow down" seen during this check
    const raw = async (path, auth) => {
      try { const r = await fetchPeer(`${p.url}${path}`, { headers: { ...(auth ? { authorization: auth } : {}), accept: "application/json" } }); let body = null; try { body = await r.json(); } catch {} const retryAfter = r.headers?.get?.("retry-after") ?? null; if (r.status === 429) rate = { retryAfter }; return { status: r.status, body, retryAfter }; }
      catch (e) { return { status: 0, error: e.message }; }
    };
    const key = inKeyOf(app, p);
    const finish = async () => {
      const last = (await store.getMeta(`eco.status.${app}`)) || {};
      const slow = rate || (last.lastErrorCode === "rate" ? { retryAfter: last.retryAfter } : null);
      if (slow) set("retry", slow.retryAfter ? "pass" : "warn", slow.retryAfter ? "It asked Ash HQ to slow down and said when to retry" : "It asked Ash HQ to slow down without saying when to retry");
      else set("retry", "untested", "Only seen when the app asks Ash HQ to slow down; Ash HQ then waits");
      const out = { app, at, url: p.url ? new URL(p.url).host : null, live: !fetchImpl, contract: CONTRACT, checks: VERIFY_CHECKS.map(([id, label]) => ({ id, label, ...res[id] })) };
      out.summary = verifySummary(out.checks);
      await store.setMeta(`eco.verify.${app}`, out);
      return out;
    };
    if (!p.url) { set("reach", "untested", "No address for this app yet"); return finish(); }
    if (!key) { set("reach", "untested", "No key from this app yet"); return finish(); }
    const bearer = `Bearer ${key}`;
    const h = await raw("/api/ecosystem/v1/health", bearer);
    if (h.status === 0) { set("reach", "fail", `Couldn't be reached (${h.error})`); return finish(); }
    if (h.status === 200 && h.body?.contract === CONTRACT) set("reach", "pass", "Health answered with this contract");
    else if (h.status === 404) set("reach", "warn", "No health route (404); the other checks still run");
    else set("reach", h.status >= 500 ? "fail" : "warn", `Health answered ${h.status}${h.body?.contract ? ` (${h.body.contract})` : ""}`);
    // a wrong key must be refused
    const bad = await raw("/api/ecosystem/v1/capabilities", "Bearer ebk1_000000000000_notarealkeynotarealkey00");
    set("authRequired", bad.status === 401 || bad.status === 403 ? "pass" : "fail", bad.status === 401 || bad.status === 403 ? `A wrong key was refused (${bad.status})` : `A wrong key got ${bad.status || "no answer"}: it should be refused`);
    const c = await raw("/api/ecosystem/v1/capabilities", bearer);
    if (c.status !== 200 || !c.body || typeof c.body !== "object") { set("authKey", "fail", `Capabilities answered ${c.status || "nothing"} with Ash HQ's key`); return finish(); }
    set("authKey", "pass", "Ash HQ's key was accepted");
    const caps = c.body;
    set("appId", caps.app === app ? "pass" : "fail", caps.app === app ? `It says it is ${APPS[app].name}` : `It says it is "${String(caps.app).slice(0, 40)}", not ${app}`);
    set("contract", caps.contract === CONTRACT ? "pass" : "fail", caps.contract === CONTRACT ? CONTRACT : `It speaks "${String(caps.contract).slice(0, 40)}"`);
    const n = negotiate(caps);
    set("versions", n.ok ? "pass" : "fail", n.ok ? `Both speak version ${n.version}` : n.why);
    const offers = Array.isArray(caps.offers) ? caps.offers : [];
    const wrongWay = offers.filter((x) => CATEGORIES[x] && !INBOUND(app).includes(x));
    const unknown = offers.filter((x) => !CATEGORIES[x] && !PEER_CONVENTIONS[x]);
    set("scopes", wrongWay.length ? "fail" : unknown.length ? "warn" : offers.length ? "pass" : "warn",
      wrongWay.length ? `Offers categories it can't send: ${wrongWay.join(", ")}` : unknown.length ? `Offers categories this contract doesn't know (ignored): ${unknown.slice(0, 6).join(", ")}` : offers.length ? `${offers.length} categories offered, all known` : "It offers nothing yet");
    if (!n.ok || caps.app !== app) return finish();
    // one small page, then the next, to check envelopes, cursors and paging
    const p1 = await raw("/api/ecosystem/v1/changes?since=0&limit=2", bearer);
    if (p1.status !== 200 || !Array.isArray(p1.body?.events)) { set("envelope", "fail", `Changes answered ${p1.status || "nothing"}${p1.body ? "" : " (not JSON)"}`); return finish(); }
    const evs = p1.body.events;
    const bads = evs.map((e) => checkEnvelope(e, { expectFrom: app })).filter((r) => !r.ok);
    set("envelope", !evs.length ? "untested" : bads.length ? "fail" : "pass", !evs.length ? "It has nothing to send yet" : bads.length ? `${bads.length} of ${evs.length} events don't match: ${bads[0].why.slice(0, 2).join("; ")}` : `${evs.length} events checked against their schemas`);
    const sv = p1.body.schemaVersion;
    set("schemaVersion", sv === SCHEMA_VERSION ? "pass" : sv == null ? "warn" : "fail", sv === SCHEMA_VERSION ? `Schema version ${sv}` : sv == null ? "The page doesn't say its schema version" : `Schema version ${sv}; Ash HQ reads ${SCHEMA_VERSION}`);
    const next = p1.body.next;
    if (typeof next !== "string" || !/^[A-Za-z0-9_.:-]{1,120}$/.test(next)) set("cursor", "fail", "The page has no usable next cursor");
    else {
      const p2 = await raw(`/api/ecosystem/v1/changes?since=${encodeURIComponent(next)}&limit=2`, bearer);
      const seen = new Set(evs.map((e) => e.eventId));
      const repeats = (p2.body?.events || []).filter((e) => seen.has(e.eventId)).length;
      if (p2.status !== 200 || !Array.isArray(p2.body?.events)) set("cursor", "fail", `Following the cursor answered ${p2.status || "nothing"}`);
      else set("cursor", repeats ? "fail" : "pass", repeats ? `Following the cursor repeated ${repeats} event(s)` : "Following the cursor moves forward");
      if (p1.body.more === true) set("pagination", p2.status === 200 && (p2.body?.events || []).length ? "pass" : "fail", p2.status === 200 && (p2.body?.events || []).length ? "More than one page, and the next page arrived" : "It said there was more, but the next page was empty");
      else set("pagination", "untested", evs.length < 2 ? "Fewer than two events, so paging wasn't exercised" : "Everything fitted on one page");
    }
    const dels = evs.filter((e) => e.op === "delete");
    set("deletions", dels.length ? (dels.every((e) => e.payload === null) ? "pass" : "fail") : "untested", dels.length ? "Deletions carry no payload" : "No deletion seen in the first page");
    const nf = await raw("/api/ecosystem/v1/not-a-route", bearer);
    set("errors", nf.status === 404 && nf.body && typeof nf.body.error === "string" ? "pass" : nf.status === 404 ? "warn" : "fail", nf.status === 404 ? (nf.body?.error ? "Unknown routes answer 404 with a JSON error" : "Unknown routes answer 404 without a JSON error") : `An unknown route answered ${nf.status || "nothing"}`);
    return finish();
  }
  const verifyResult = async (app) => (okApp(app) ? (await store.getMeta(`eco.verify.${app}`)) || null : null);

  /** Received records for one app: "source|category|recordId" → record. */
  async function keptFor(app) {
    const rows = (await store.listItems("bridged")).filter((r) => r.app === app);
    return new Map(rows.map((r) => [`${r.app}|${r.category}|${r.recordId}`, r]));
  }

  /**
   * Pull one peer until caught up (or a page limit). Each page: validated, deduplicated, stale revisions ignored,
   * written with the new cursor in one transaction. → { app, pages, applied, stale, dupes, invalid, ignored, deleted, status }
   */
  async function syncPeer(app, { fence = null, signal = null, maxPages = 25 } = {}) {
    const peers = await getPeers();
    const p = peers[app];
    const st = { app, pages: 0, applied: 0, stale: 0, dupes: 0, invalid: 0, ignored: 0, deleted: 0, status: "ok", problems: [] };
    if (!p.url || !p.inKey) return { ...st, status: "not-set-up" };
    if (p.paused) return { ...st, status: "paused" };
    const wanted = INBOUND(app).filter((c) => p.receive[c]);
    if (!wanted.length) return { ...st, status: "nothing-chosen" };
    const chk = await check(app);
    if (!chk.ok) throw new PeerError(`Not compatible: ${chk.why}`, { code: "incompatible" });
    let cursor = String((await store.getMeta(`eco.cursor.${app}`)) ?? "0");
    const seenList = (await store.getMeta(`eco.seen.${app}`)) || [];
    const seen = new Set(seenList);
    let kept = await keptFor(app);
    const snapshotKeys = new Set();
    let inSnapshot = false;
    for (let page = 0; page < maxPages; page++) {
      signal?.throwIfAborted?.();
      const r = await call(app, p, `/api/ecosystem/v1/changes?since=${encodeURIComponent(cursor)}&limit=${MAX_PAGE}`);
      if (!r || !Array.isArray(r.events) || typeof r.next !== "string") throw new PeerError(`${APPS[app].name} sent a page Ash HQ can't read`, { code: "bad-answer" });
      if (r.resync && cursor !== "0") { cursor = "0"; inSnapshot = false; continue; } // the peer compacted past our cursor: start over from a snapshot
      if (r.snapshot) inSnapshot = true;
      st.pages++;
      const good = [];
      for (const e of r.events) {
        const c = checkEnvelope(e, { expectFrom: app });
        if (!c.ok) { st.invalid++; if (st.problems.length < 10) st.problems.push(`${e?.eventId || "?"}: ${c.why[0]}`); continue; }
        if (!wanted.includes(e.category)) { st.ignored++; continue; } // not chosen to receive: dropped, never stored
        if (e.source === SELF) { st.ignored++; continue; } // an echo of our own data: never imported (no loops)
        if (inSnapshot) snapshotKeys.add(`${e.source}|${e.category}|${e.recordId}`);
        good.push(e);
      }
      const keptRev = new Map([...kept].map(([k, v]) => [k, { rev: v.rev }]));
      const plan = planImport(good, keptRev, seen);
      st.stale += plan.stale; st.dupes += plan.dupes;
      const entries = [];
      const at = now();
      for (const { key, e, next } of plan.apply) {
        const prev = kept.get(key);
        const id = prev?.id || `br${app === "specular-hq" ? "s" : "e"}_${e.recordId.replace(/[^\w-]/g, "").slice(0, 40)}_${randomBytes(3).toString("hex")}`;
        const rec = cleanRecord("bridged", {
          id, app, category: e.category, type: e.type, recordId: e.recordId, rev: e.rev, eventId: e.eventId, at: e.at, deleted: next.deleted || undefined, payload: next.deleted ? undefined : e.payload,
          hidden: prev?.hidden, note: prev?.note, // the owner's own marks on a received record survive updates
          private: CATEGORIES[e.category].sensitive ? true : undefined, source: "connected", createdAt: prev?.createdAt || new Date(at).toISOString(),
        }, new Date(at));
        if (!rec) { st.invalid++; continue; }
        rec.updatedAt = stamp(prev?.updatedAt, at);
        if (next.deleted) st.deleted++; else st.applied++;
        entries.push({ kind: "bridged", id, data: rec, expect: prev ? prev.updatedAt ?? "" : null });
      }
      const seenOut = [...seen].slice(-SEEN_KEEP);
      // the import and the advanced cursor are one write: a crash can't leave the cursor ahead of the data
      await store.putItems([...entries, { meta: `eco.cursor.${app}`, value: r.next }, { meta: `eco.seen.${app}`, value: seenOut }], { fence, at });
      cursor = r.next;
      kept = await keptFor(app);
      if (!r.more) {
        // after a complete snapshot, anything kept that the snapshot didn't include was deleted at the source
        if (inSnapshot) {
          const gone = [...kept.values()].filter((x) => !x.deleted && !snapshotKeys.has(`${x.app}|${x.category}|${x.recordId}`) && wanted.includes(x.category));
          if (gone.length) { const t0 = now(); await store.putItems(gone.map((x) => { const { payload: _p, ...rest } = x; return { kind: "bridged", id: x.id, data: { ...rest, deleted: true, updatedAt: stamp(x.updatedAt, t0) }, expect: x.updatedAt ?? "" }; }), { fence, at: t0 }); st.deleted += gone.length; }
        }
        break;
      }
    }
    // retention: received history older than the chosen window goes (future items like deadlines stay)
    const cut = new Date(now() - p.keepDays * DAY).toISOString();
    const expired = [...(await keptFor(app)).values()].filter((x) => (x.deleted && x.updatedAt < new Date(now() - 30 * DAY).toISOString()) || (!x.deleted && x.at < cut && !futureOf(x, now())));
    if (expired.length) await store.putItems(expired.map((x) => ({ kind: "bridged", id: x.id, del: true, expect: x.updatedAt ?? "" })), { fence, at: now() });
    return st;
  }

  /** The job: publish Ash HQ's shared categories, compact, then pull every connected peer. */
  function job() {
    return {
      id: "ecosystem", label: "Ecosystem Bridge", dept: "system", every: 15 * 60_000, afterSync: false,
      async run({ dry, fence = null, signal = null, store: s = store, at }) {
        const peers = cleanPeers((await s.getMeta("eco.peers")) || {});
        // sharing needs no address (the other app pulls from Ash HQ); receiving needs its address and its key
        const sharing = PEERS.filter((a) => !peers[a].paused && Object.keys(peers[a].share).length);
        const connected = PEERS.filter((a) => peers[a].url && peers[a].inKey);
        const unshared = (await s.extCount("ecopub", {}).catch(() => 0)) > 0; // something was shared before: tombstones may be due
        if (!sharing.length && !connected.length && !unshared) return { summary: "No app is connected", explain: ["Nothing is shared or received until you connect Specular HQ or Entertainment OS and switch categories on."], quiet: true, changes: 0 };
        if (dry) return { summary: `Would publish what you share and pull ${connected.length} app(s)`, explain: ["A dry run contacts no other app and changes nothing."], changes: 0 };
        const explain = [], failed = [];
        let changes = 0;
        const pub = await publish({ fence, at });
        if (pub.events) { changes += pub.events; explain.push(`Published ${pub.events} change${pub.events === 1 ? "" : "s"} to what you share (${Object.entries(pub.byCategory).map(([c, n]) => `${CATEGORIES[c].label}: ${n}`).join("; ")}).`); }
        await compact(at);
        for (const app of connected) {
          const status = { lastTry: new Date(now()).toISOString() };
          try {
            const r = await syncPeer(app, { fence, signal });
            changes += r.applied + r.deleted;
            explain.push(`${APPS[app].name}: ${r.status === "ok" ? `${r.applied} received, ${r.deleted} removed, ${r.stale} stale and ${r.dupes} repeated ignored${r.invalid ? `, ${r.invalid} invalid refused` : ""}` : r.status.replace(/-/g, " ")}.`);
            Object.assign(status, { lastOk: status.lastTry, lastError: null, last: r });
          } catch (e) {
            if (e?.code === "lease-lost" || signal?.aborted) throw Object.assign(e, { partial: { changes, logIds: [] } });
            failed.push({ app, error: e.message, code: e.code || "error" });
            explain.push(`${APPS[app].name}: ${e.message}`);
            Object.assign(status, { lastError: e.message, lastErrorCode: e.code || "error", retryAfter: e.retryAfter || null });
          }
          const prev = (await store.getMeta(`eco.status.${app}`)) || {};
          await store.setMeta(`eco.status.${app}`, { ...prev, ...status, history: [{ at: status.lastTry, ok: !status.lastError, note: status.lastError || explain.at(-1) }, ...(prev.history || [])].slice(0, 20) });
        }
        return { summary: failed.length ? `${failed.length} app${failed.length === 1 ? "" : "s"} couldn't sync; ${changes} change${changes === 1 ? "" : "s"} made` : changes ? `${changes} change${changes === 1 ? "" : "s"} exchanged` : "Up to date", explain, changes, failed, quiet: !changes && !failed.length };
      },
    };
  }

  /** Everything the Ecosystem page shows: settings (no secrets), keys (no secrets), status, counts. */
  async function overview() {
    const at = now();
    const peers = await getPeers();
    const keys = (await getKeys()).map((k) => publicKey(k, at));
    const bridged = await store.listItems("bridged");
    const out = {};
    for (const app of PEERS) {
      const rows = bridged.filter((r) => r.app === app && !r.deleted);
      const byCat = {};
      for (const r of rows) byCat[r.category] = (byCat[r.category] || 0) + 1;
      const status = (await store.getMeta(`eco.status.${app}`)) || {};
      const pubCount = {};
      out[app] = { ...publicPeer(peers[app]), verify: await verifyResult(app), name: APPS[app].name, inbound: INBOUND(app), outbound: OUTBOUND(app), received: byCat, receivedTotal: rows.length, status, keys: keys.filter((k) => k.app === app), published: pubCount };
    }
    return { contract: CONTRACT, versions: SUPPORTED_VERSIONS, peers: out, categories: CATEGORIES };
  }

  /** Exactly what one app would receive from Ash HQ right now (for the owner to check before sharing). */
  async function preview(app) {
    const peers = await getPeers();
    const hq = cleanHQ((await store.getMeta("hq")) || {});
    const today = (await ownerDay(store, now())).key;
    const tz = (await store.getMeta("notifySettings"))?.timeZone || null;
    const offset = (d) => tzOffsetMin(tz, d);
    const [events, trips, plans, goals] = await Promise.all(["event", "trip", "plan", "goal"].map((k) => store.listItems(k)));
    const out = {};
    for (const cat of OUTBOUND(app)) out[cat] = { on: !!peers[app].share[cat], items: outboundItems(cat, { events, trips, plans, goals, hq, today, offset, tz, free: freeWindows(events, today, hq, offset) }).slice(0, 20), };
    return out;
  }

  async function savePeer(app, patch) {
    if (!okApp(app)) throw new Error("Unknown app");
    const peers = await getPeers();
    const cur = peers[app];
    // only what was sent changes: a save of the receive choices never clears the address or what's shared
    const sent = Object.fromEntries(Object.entries(patch || {}).filter(([, v]) => v !== undefined));
    const next = cleanPeers({ ...peers, [app]: { ...cur, ...sent, inKey: cur.inKey, inKeyAt: cur.inKeyAt } });
    if (patch.url !== undefined && patch.url && !next[app].url) throw Object.assign(new Error("That address isn't allowed: it must be https on a public name, with no password in it."), { status: 400 });
    await setPeers(next);
    if (next[app].url !== cur.url) await store.setMeta(`eco.verify.${app}`, null); // a new address hasn't been checked
    // a category newly chosen to receive: its earlier events were dropped as "not chosen", so start again from a
    // snapshot (received records are matched by id and revision, so nothing is duplicated)
    if (Object.keys(next[app].receive).some((c) => !cur.receive[c])) await store.setMeta(`eco.cursor.${app}`, "0");
    return publicPeer(next[app]);
  }
  /** Keep the key a peer issued to Ash HQ, sealed and bound to that peer. */
  async function saveInboundKey(app, key) {
    if (!okApp(app)) throw new Error("Unknown app");
    if (typeof key !== "string" || !/^[A-Za-z0-9_.-]{20,300}$/.test(key.trim())) throw Object.assign(new Error("That doesn't look like an Ecosystem Bridge key"), { status: 400 });
    const peers = await getPeers();
    peers[app] = { ...peers[app], inKey: dom.seal(key.trim(), `inbound|${app}`), inKeyAt: new Date(now()).toISOString() };
    await setPeers(peers);
    return publicPeer(peers[app]);
  }
  /** Disconnect: forget the inbound key and cursor, revoke Ash HQ's keys for it, stop sharing; optionally delete received data. */
  async function disconnect(app, { deleteData = false } = {}) {
    if (!okApp(app)) throw new Error("Unknown app");
    const peers = await getPeers();
    peers[app] = { ...cleanPeers({})[app], url: peers[app].url };
    await setPeers(peers);
    for (const k of await getKeys()) if (k.app === app && !k.revokedAt) await revokeKey(k.id);
    await store.setMeta(`eco.cursor.${app}`, null);
    await store.setMeta(`eco.seen.${app}`, null);
    await store.setMeta(`eco.verify.${app}`, null); // a check of the old connection no longer says anything
    let removed = 0;
    if (deleteData) {
      const rows = (await store.listItems("bridged")).filter((r) => r.app === app);
      if (rows.length) await store.putItems(rows.map((r) => ({ kind: "bridged", id: r.id, del: true })));
      removed = rows.length;
    }
    return { removed };
  }

  return { peerRoute, publish, compact, changesFor, capabilitiesFor, syncPeer, check, verify, verifyResult, job, overview, preview, savePeer, saveInboundKey, disconnect, issueKey, revokeKey, getPeers, getKeys, authPeer };
}

/** Is a received record about something still ahead (a deadline, a release)? Those are kept past retention. */
function futureOf(r, at) {
  const p = r.payload || {};
  const d = p.due || p.date || p.startDate || (p.start ? String(p.start).slice(0, 10) : null) || p.nextDate;
  return !!d && d >= new Date(at).toISOString().slice(0, 10);
}

/** Minutes a zone is ahead of UTC on a date (DST-aware through Intl); 0 when unknown. */
export function tzOffsetMin(tz, day) {
  if (!tz) return 0;
  try {
    const d = new Date(`${day}T12:00:00Z`);
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(d);
    const g = (t) => Number(parts.find((x) => x.type === t).value);
    const local = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"));
    return Math.round((local - d.getTime()) / 60_000);
  } catch { return 0; }
}

/**
 * Free evening and weekend windows in the next 14 days, from your own events (for "Free time for entertainment").
 * Only the times: nothing about what else is on. → [{ date, start, end }]
 */
export function freeWindows(events, today, hq, offset = () => 0) {
  const add = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
  const toMin = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
  const fmt = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const win = hq?.ecosystem?.leisure || { weekday: ["19:00", "22:30"], weekend: ["10:00", "22:30"] };
  const out = [];
  for (let i = 0; i < 14; i++) {
    const d = add(today, i);
    const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
    const [a, b] = (wd === 0 || wd === 6 ? win.weekend : win.weekday) || [];
    if (!a || !b) continue;
    let free = [[toMin(a), toMin(b)]];
    for (const ev of events) {
      if (ev.archived || ev.status === "cancelled" || ev.transparent || ev.bridged || !ev.start) continue;
      if (ev.start > d || (ev.end || ev.start) < d) continue;
      if (ev.allDay || !ev.startTime) { free = []; break; }
      const s = ev.start === d ? toMin(ev.startTime) : 0, e = (ev.end || ev.start) === d ? toMin(ev.endTime || ev.startTime) + (ev.endTime ? 0 : 60) : 1440;
      free = free.flatMap(([x, y]) => (e <= x || s >= y ? [[x, y]] : [[x, Math.max(x, s)], [Math.min(y, e), y]].filter(([p, q]) => q - p >= 45)));
    }
    for (const [x, y] of free) if (y - x >= 45) out.push({ date: d, start: fmt(x), end: fmt(y) });
  }
  return out;
}
