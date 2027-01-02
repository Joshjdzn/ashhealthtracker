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
import { stamp, ConflictError } from "./storeguard.mjs";
import { credList, useCredential } from "./credstore.mjs";
import { PROVISIONAL, pushSpecular, parseCredential, verifySigned, fromSpecular } from "./ecoadapt.mjs";
import { PROTOCOLS } from "../js/hq/ecoadapt.js";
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
    const n = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
    out[app] = { url, receive, share, paused: p.paused === true, keepDays: Number.isInteger(p.keepDays) && p.keepDays >= 7 && p.keepDays <= 3650 ? p.keepDays : 365, inKey: typeof p.inKey === "string" ? p.inKey : null, inKeyAt: typeof p.inKeyAt === "string" ? p.inKeyAt : null,
      // Sprint 12: rev moves on every change that matters to receiving (an in-progress sync is fenced on it);
      // epoch moves when the sync must start again from a snapshot; inKeyFor is the origin the key was given for
      inKeyFor: typeof p.inKeyFor === "string" ? p.inKeyFor : null, rev: n(p.rev), epoch: n(p.epoch),
      // Sprint 12: which contract this app speaks (Ash HQ's pull contract, or Specular's provisional push one)
      protocol: PROTOCOLS[p.protocol]?.apps.includes(app) ? p.protocol : "ecosystem-bridge/1" };
  }
  return out;
}
/** What the page may see of the settings: never the sealed key itself. */
const publicPeer = (p) => ({ url: p.url, receive: p.receive, share: p.share, paused: p.paused, keepDays: p.keepDays, hasKey: !!p.inKey, keyAddedAt: p.inKeyAt, protocol: p.protocol, keyForAddress: !p.inKey ? null : !p.inKeyFor ? "unbound" : p.url && originOf(p.url) === p.inKeyFor ? "this" : "other" });
const originOf = (url) => { try { return new URL(url).origin; } catch { return null; } };
/** Sprint 12: which settings changes stop an in-progress sync (rev) and which restart it from a snapshot (epoch). */
function bumps(cur, next) {
  const changed = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
  const gained = Object.keys(next.receive).some((c) => !cur.receive[c]);
  const fence = next.url !== cur.url || next.inKey !== cur.inKey || changed(cur.receive, next.receive) || next.paused !== cur.paused || next.protocol !== cur.protocol || (next.protocol === PROVISIONAL && changed(cur.share, next.share)); // pushed shares: a change stops a push part-way
  const restart = next.url !== cur.url || gained || next.protocol !== cur.protocol;
  return { fence, restart };
}

/**
 * @param {object} o
 * @param {object} o.store
 * @param {object} o.vault
 * @param {() => number} [o.now]
 * @param {Function} [o.fetchImpl]  how peers are reached (default: netguard's guarded HTTPS fetch). Tests pass mocks.
 * @param {Function} [o.secLog]
 */
export function createEcosystem({ store, vault, now = () => Date.now(), fetchImpl = null, secLog = async () => {}, backupHealth = null }) {
  const dom = vault.domain("ecosystem");
  const fetchPeer = fetchImpl || guardedFetch({ timeoutMs: 15_000, maxBytes: 4_000_000 });
  const getPeers = async () => cleanPeers((await store.getMeta("eco.peers")) || {});
  /**
   * Sprint 12: change one app's settings in one atomic step (never from an earlier read). fn(cur) → next (or
   * undefined to change nothing; may throw to refuse). rev and epoch move as bumps() says. → { before, after }
   */
  async function updatePeer(app, fn, { forceFence = false, forceRestart = false } = {}) {
    let before = null, after = null;
    await store.updateMeta("eco.peers", (raw) => {
      const peers = cleanPeers(raw || {});
      before = peers[app];
      const next0 = fn(structuredClone(before));
      if (next0 === undefined) { after = before; return undefined; }
      const next = cleanPeers({ ...peers, [app]: next0 })[app];
      const b = bumps(before, next);
      next.rev = before.rev + (b.fence || forceFence || b.restart || forceRestart ? 1 : 0);
      next.epoch = before.epoch + (b.restart || forceRestart ? 1 : 0);
      after = next;
      return { ...peers, [app]: next };
    });
    return { before, after };
  }
  // keys Ash HQ issued: one atomic read-modify-write per change, live keys never pruned (credstore.mjs)
  const keyLive = (k) => !k.revokedAt && Date.parse(k.expiresAt) >= now() && !(k.graceUntil && Date.parse(k.graceUntil) < now());
  const keyList = credList(store, "eco.keys", { keep: 50, isLive: keyLive });
  const getKeys = () => keyList.all();
  /** The key a peer gave Ash HQ: sealed, bound to that app and (Sprint 12) to the address it was given for. */
  const inKeyOf = (app, p) => {
    if (!p.inKey) return null;
    if (p.inKeyFor && originOf(p.url) !== p.inKeyFor) return null; // never send a key to an address it wasn't given for
    try { return dom.open(p.inKey, p.inKeyFor ? `inbound|${app}|${p.inKeyFor}` : `inbound|${app}`); } catch { return null; }
  };

  /* ── keys Ash HQ issues to peers ──────────────────────────────────────── */
  async function issueKey(app, { rotateOf = null } = {}) {
    if (!okApp(app)) throw new Error("Unknown app");
    const id = randomBytes(6).toString("hex"), secret = randomBytes(24).toString("base64url");
    const at = now();
    const entry = { id, app, hash: dom.mac(`${id}.${secret}`), createdAt: new Date(at).toISOString(), expiresAt: new Date(at + KEY_DAYS * DAY).toISOString(), lastUsedAt: null, revokedAt: null, ...(rotateOf ? { rotatedFrom: rotateOf } : {}) };
    await keyList.update((keys) => {
      if (rotateOf) {
        // decided on the list as stored now: a key revoked or already rotated meanwhile is never revived or rotated twice
        const old = keys.find((k) => k.id === rotateOf);
        if (!old || old.app !== app) throw Object.assign(new Error("That key doesn't exist"), { status: 404 });
        if (old.revokedAt) throw Object.assign(new Error("That key was revoked; issue a new one instead"), { status: 409 });
        if (old.rotatedTo) throw Object.assign(new Error("That key was already rotated"), { status: 409 });
        old.graceUntil = new Date(at + ROTATE_GRACE_DAYS * DAY).toISOString();
        old.rotatedTo = id;
      }
      keys.push(entry);
      return keys;
    });
    return { id, key: `ebk1_${id}_${secret}`, expiresAt: entry.expiresAt };
  }
  /** → true if the key exists (revoked now or already) */
  async function revokeKey(id) {
    const exists = (await getKeys()).some((k) => k.id === id);
    if (!exists) return false;
    await keyList.revokeWhere((k) => k.id === id, now());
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
    const k = (await getKeys()).find((x) => x.id === m[2]);
    if (!k || !dom.macMatches(`${m[2]}.${m[3]}`, k.hash)) return { status: 401, error: "That key isn't recognised" };
    // Sprint 12: decided again under the lock against the stored list; only usage fields change (credstore.mjs)
    const r = await useCredential(store, keyList.key, { id: k.id, hash: k.hash, at: now(), limit: RATE_PER_MIN, touchEveryMs: 10 * 60_000,
      check: (c, at) => { const st = keyState(c, at); return st === "revoked" ? { status: 401, error: "That key was revoked" } : st === "expired" || st === "rotated" ? { status: 401, error: "That key has expired; ask the owner for a new one" } : null; } });
    if (!r.entry) return r.status === 429 ? { ...r, error: "Too many requests; slow down" } : r;
    return { app: r.entry.app, key: r.entry };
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
      // ord: a number fixed when the record is first published, so snapshots can page by it (Sprint 12)
      const was = prev.get(c.key);
      pubRows.push({ id: c.key, sort: c.key, tags: [`cat:${c.category}`], data: { rev: c.rev, fp: c.fp, type: c.type, deleted: c.op === "delete", payload: c.op === "delete" ? null : c.payload, seq, ord: was?.ord ?? was?.seq ?? seq } });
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
   * since missing or "0": a snapshot of what's shared now, then incremental. Deletes (tombstones) addressed to this
   * app are always delivered, even after a category is unshared.
   *
   * Sprint 12: snapshots page by each record's fixed order number (cursor "snap.<upto>.o<ord>"), over the records as
   * they are now. Offsets shifted when something changed mid-snapshot and a record could be skipped; with a fixed
   * order nothing is skipped: a record changed or added while the reader pages is either still ahead (and comes in
   * its current state) or already behind (and its change comes after the snapshot, from <upto>). The old offset
   * cursor ("snap.<upto>.<offset>") still works for a reader that was part-way through when this shipped.
   */
  async function changesFor(app, { since = "0", limit = MAX_PAGE } = {}) {
    const peers = await getPeers();
    const allowed = [...allowedFor(peers, app)].filter((c) => CATEGORIES[c].to === app);
    const lim = Math.max(1, Math.min(MAX_PAGE, Number(limit) || MAX_PAGE));
    const head = Number((await store.getMeta("eco.seq")) || 0);
    const floor = Number((await store.getMeta("eco.floor")) || 0);
    const base = { contract: CONTRACT, app: SELF, schemaVersion: SCHEMA_VERSION, serverTime: new Date(now()).toISOString() };
    const snap = String(since).match(/^snap\.(\d{1,15})\.(o?)(\d{1,15})$/);
    if (since === "0" || since === "" || snap || (/^\d{1,15}$/.test(since) && Number(since) < floor)) {
      const upto = snap ? Number(snap[1]) : head;
      const keyset = !snap || snap[2] === "o";
      const live = [...(await loadPublished()).entries()].filter(([k, v]) => !v.deleted && allowed.includes(k.split("|")[0]));
      let page, more, nextCur;
      if (keyset) {
        const after = snap ? Number(snap[3]) : 0;
        const ordOf = (v) => v.ord ?? v.seq;
        const rest = live.filter(([, v]) => ordOf(v) > after).sort(([, a], [, b]) => ordOf(a) - ordOf(b));
        page = rest.slice(0, lim);
        more = rest.length > lim;
        nextCur = more ? `snap.${upto}.o${ordOf(page.at(-1)[1])}` : seqText(upto);
      } else { // legacy offset cursor
        const offset = Number(snap[3]);
        const pub = live.filter(([, v]) => v.seq <= upto).sort(([a], [b]) => (a < b ? -1 : 1));
        page = pub.slice(offset, offset + lim);
        more = offset + lim < pub.length;
        nextCur = more ? `snap.${upto}.${offset + lim}` : seqText(upto);
      }
      const events = page.map(([k, v]) => { const [category, ...rest] = k.split("|"); return { schema: CONTRACT, source: SELF, eventId: `ash.snap.${seqText(v.seq)}.${(v.fp || "").slice(0, 8)}`, recordId: rest.join("|"), type: v.type, category, rev: v.rev, op: "update", at: base.serverTime, cursor: seqText(v.seq), payload: v.payload }; });
      return { ...base, events, next: nextCur, more, ...(!snap && since !== "0" && since !== "" ? { resync: true } : {}), snapshot: true };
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
      if (path === "/api/ecosystem/v1/health") {
        // backup health is three yes/no answers and nothing else: no dates, sizes, counts or contents cross the bridge
        let backup;
        try { backup = backupHealth ? await backupHealth() : undefined; } catch { backup = undefined; }
        json(res, 200, { contract: CONTRACT, app: SELF, ok: true, serverTime: new Date(now()).toISOString(), ...(backup ? { backup } : {}) });
        return true;
      }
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
    if (p.protocol === PROVISIONAL) { const v = await verify(app); const ok = v.checks.find((c) => c.id === "reach")?.state === "pass" && v.checks.find((c) => c.id === "authRequired")?.state === "pass"; return ok ? { ok: true, version: PROVISIONAL, offers: [], accepts: [] } : { ok: false, why: v.checks.find((c) => c.state === "fail" || c.state === "warn")?.detail || "Not checked yet" }; }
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
    if (!key) {
      // Sprint 12: an address can be checked before there's a key: it must answer, and refuse a request without one
      const probe = p.protocol === PROVISIONAL
        ? await (async () => { try { const r = await fetchPeer(`${p.url}/bridge/v1/ash-hq/inbound`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }); return { status: r.status }; } catch (e) { return { status: 0, error: e.message }; } })()
        : await raw("/api/ecosystem/v1/health", null);
      if (probe.status === 0) set("reach", "fail", `Couldn't be reached (${probe.error})`);
      else if ([401, 403, 503].includes(probe.status)) set("reach", "pass", `It answered (${probe.status} without a key, as it should)`);
      else set("reach", probe.status === 404 ? "fail" : "warn", `It answered ${probe.status}${probe.status === 404 ? ": no Ecosystem Bridge at this address" : ""}`);
      set("authKey", "untested", "No key from this app yet");
      return finish();
    }
    if (p.protocol === PROVISIONAL) {
      // Sprint 12: Specular's contract has no feed to read; what can be checked without sending data is that its inbound
      // route answers and refuses a wrong signature. The credential itself is proven by the first push.
      const path = "/bridge/v1/ash-hq/inbound", body = "{}";
      let r = null;
      try { r = await fetchPeer(`${p.url}${path}`, { method: "POST", headers: { "content-type": "application/json", "x-bridge-key": "ash_wrong_000000000000", "x-bridge-timestamp": String(Math.floor(now() / 1000)), "x-bridge-nonce": randomBytes(18).toString("base64url"), "x-bridge-signature": "0".repeat(64) }, body }); } catch (e) { set("reach", "fail", `Couldn't be reached (${e.message})`); return finish(); }
      let b = null; try { b = await r.json(); } catch {}
      if (r.status === 503) { set("reach", "warn", "Reached, but Specular's bridge is switched off (ECOSYSTEM_BRIDGE_LIVE) or has no database"); return finish(); }
      if (r.status === 404) { set("reach", "fail", `Specular answered 404${b?.error ? ` (${b.error})` : ""}: no Ash HQ connection there, or not this address`); return finish(); }
      set("reach", "pass", "Specular's inbound route answered");
      set("authRequired", r.status === 401 ? "pass" : r.status === 403 ? "warn" : "fail", r.status === 401 ? "A wrong signature was refused (401)" : r.status === 403 ? `Refused before the signature was checked (${b?.error || 403}): enable the Ash HQ connection in Specular` : `A wrong signature got ${r.status}: it should be refused`);
      set("contract", "pass", `${PROVISIONAL} (Specular's provisional contract; Ash HQ translates)`);
      set("appId", "untested", "Specular's contract doesn't state its id on this route");
      for (const id of ["authKey", "versions", "scopes", "envelope", "schemaVersion", "snapshot", "cursor", "pagination", "deletions", "errors", "retry"]) set(id, "untested", id === "authKey" ? "Proven by the first window Ash HQ sends" : "Not part of Specular's provisional contract (it receives pushed messages; it has no feed)");
      return finish();
    }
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
    // Sprint 12: small pages from zero, through the end of the snapshot and one incremental page after it, to check
    // envelopes, the snapshot, cursors, paging and deletions the way the contract delivers them (a snapshot holds
    // current records only, so a deletion can only be seen after it)
    const p1 = await raw("/api/ecosystem/v1/changes?since=0&limit=2", bearer);
    if (p1.status !== 200 || !Array.isArray(p1.body?.events)) { set("envelope", "fail", `Changes answered ${p1.status || "nothing"}${p1.body ? "" : " (not JSON)"}`); return finish(); }
    const pages = [p1.body];
    let cursorProblem = null, pagingProblem = null, pagedOk = false;
    for (let i = 0; i < 5; i++) {
      const cur = pages.at(-1);
      if (typeof cur.next !== "string" || !/^[A-Za-z0-9_.:-]{1,200}$/.test(cur.next)) { cursorProblem = "The page has no usable next cursor"; break; }
      const caughtUp = cur.snapshot !== true && cur.more !== true;
      if (caughtUp && i > 0) break;
      const nx = await raw(`/api/ecosystem/v1/changes?since=${encodeURIComponent(cur.next)}&limit=2`, bearer);
      if (nx.status !== 200 || !Array.isArray(nx.body?.events)) { cursorProblem = `Following the cursor answered ${nx.status || "nothing"}`; break; }
      const seenIds = new Set(cur.events.map((e) => e.eventId));
      const repeats = nx.body.events.filter((e) => seenIds.has(e.eventId)).length;
      if (repeats) { cursorProblem = `Following the cursor repeated ${repeats} event(s)`; break; }
      // an empty page after "more" can be honest (a record deleted between pages); only a cursor that doesn't move is a fault
      if (cur.more === true) { if (nx.body.events.length) pagedOk = true; else if (nx.body.next === cur.next && nx.body.more === true) pagingProblem = "It said there was more, but the next page was empty and the cursor didn't move"; }
      pages.push(nx.body);
      if (nx.body.snapshot !== true && nx.body.more !== true) break;
    }
    const evs = pages.flatMap((pg) => pg.events);
    const bads = evs.map((e) => checkEnvelope(e, { expectFrom: app })).filter((r) => !r.ok);
    set("envelope", !evs.length ? "untested" : bads.length ? "fail" : "pass", !evs.length ? "It has nothing to send yet" : bads.length ? `${bads.length} of ${evs.length} events don't match: ${bads[0].why.slice(0, 2).join("; ")}` : `${evs.length} events checked against their schemas`);
    const sv = p1.body.schemaVersion;
    set("schemaVersion", sv === SCHEMA_VERSION ? "pass" : sv == null ? "warn" : "fail", sv === SCHEMA_VERSION ? `Schema version ${sv}` : sv == null ? "The page doesn't say its schema version" : `Schema version ${sv}; Ash HQ reads ${SCHEMA_VERSION}`);
    const snapPages = pages.filter((pg) => pg.snapshot === true);
    const delsInSnap = snapPages.flatMap((pg) => pg.events).filter((e) => e.op === "delete").length;
    set("snapshot", p1.body.snapshot !== true ? "warn" : delsInSnap ? "fail" : "pass",
      p1.body.snapshot !== true ? "Starting from zero isn't marked snapshot: true, so Ash HQ can't remove copies of records deleted while it was away" : delsInSnap ? `The snapshot held ${delsInSnap} deletion(s); it should hold current records only` : `Starting from zero gave a snapshot (${snapPages.length} page${snapPages.length === 1 ? "" : "s"})`);
    set("cursor", cursorProblem ? "fail" : pages.length > 1 ? "pass" : "untested", cursorProblem || (pages.length > 1 ? "Following the cursor moves forward" : "Only one page was read"));
    set("pagination", pagingProblem ? "fail" : pagedOk ? "pass" : "untested", pagingProblem || (pagedOk ? "More than one page, and the next page arrived" : evs.length < 2 ? "Fewer than two events, so paging wasn't exercised" : "Everything fitted on one page"));
    const dels = evs.filter((e) => e.op === "delete");
    set("deletions", dels.length ? (dels.every((e) => e.payload === null) ? "pass" : "fail") : "untested", dels.length ? "Deletions carry no payload" : "No deletion was seen (they only appear after the snapshot)");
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
   *
   * Sprint 12 (independent review):
   * - Snapshot membership is durable. Each snapshot page's record keys are stored (meta eco.snapm.<app>.<n>) in the
   *   same transaction as the page and the cursor, with the snapshot's state (meta eco.sync.<app>). A snapshot that
   *   stops at the page limit, fails, or outlives a restart resumes where it was and still knows every earlier page.
   * - Deletion only follows a complete, valid snapshot: the last page's write checks every stored page belongs to
   *   this snapshot and none held an event Ash HQ couldn't read (absence is then unproven), and the tombstones, the
   *   cleared snapshot state and the final cursor are that one transaction.
   * - Fenced on the settings revision: every write carries a guard on eco.peers[app].rev, which moves when the app is
   *   disconnected, a receive category is revoked or granted, the address or key changes, or the sync is reset. A sync
   *   that was part-way through when that happened writes nothing more (status "settings-changed").
   * - State from an earlier epoch (a reset, a new address, a newly chosen category) is ignored: the sync starts again.
   * - Pages are checked before anything is stored: the right app, the right contract, a usable cursor, and no
   *   cursor that stays put while claiming more.
   */
  async function syncPeer(app, { fence = null, signal = null, maxPages = 25 } = {}) {
    const peers = await getPeers();
    const p = peers[app];
    const st = { app, pages: 0, applied: 0, stale: 0, dupes: 0, invalid: 0, ignored: 0, deleted: 0, status: "ok", problems: [] };
    if (!p.url || !p.inKey) return { ...st, status: "not-set-up" };
    if (p.paused) return { ...st, status: "paused" };
    if (!inKeyOf(app, p)) return { ...st, status: "key-not-for-this-address" };
    const wanted = INBOUND(app).filter((c) => p.receive[c]);
    if (!wanted.length) return { ...st, status: "nothing-chosen" };
    const chk = await check(app);
    if (!chk.ok) throw new PeerError(`Not compatible: ${chk.why}`, { code: "incompatible" });
    const guard = { guardMeta: "eco.peers", path: [app, "rev"], equals: p.rev };
    const sync0 = (await store.getMeta(`eco.sync.${app}`)) || null;
    const fresh = !sync0 || sync0.epoch !== p.epoch; // a reset, new address or new category: start again
    let cursor = fresh ? "0" : String((await store.getMeta(`eco.cursor.${app}`)) ?? "0");
    const seen = new Set(fresh ? [] : (await store.getMeta(`eco.seen.${app}`)) || []);
    let snap = fresh ? null : sync0.snap || null; // { id, pages, startedAt, tainted, why }
    let lastSnapshot = fresh ? null : sync0?.lastSnapshot || null;
    let kept = await keptFor(app);
    const note = (msg) => { if (st.problems.length < 10) st.problems.push(msg); };
    const write = async (entries, at) => {
      try { await store.putItems([guard, ...entries], { fence, at }); return true; }
      catch (e) { if (e instanceof ConflictError && e.conflicts.some((c) => c.meta === "eco.peers")) return false; throw e; }
    };
    let resyncs = 0;
    for (let page = 0; page < maxPages; page++) {
      signal?.throwIfAborted?.();
      const r = await call(app, p, `/api/ecosystem/v1/changes?since=${encodeURIComponent(cursor)}&limit=${MAX_PAGE}`);
      const bad = pageProblem(r, app, cursor);
      if (bad) throw new PeerError(`${APPS[app].name} sent a page Ash HQ can't use: ${bad}`, { code: "bad-answer" });
      if (r.resync && cursor !== "0") { // the peer compacted past our cursor: start over from a snapshot (not a page of data)
        if (++resyncs > 2) throw new PeerError(`${APPS[app].name} keeps asking Ash HQ to start again`, { code: "bad-answer" });
        cursor = "0"; snap = null; page--; continue;
      }
      if (r.snapshot && cursor === "0") snap = { id: randomBytes(6).toString("hex"), pages: 0, startedAt: new Date(now()).toISOString(), tainted: false };
      else if (r.snapshot && !snap) snap = { id: randomBytes(6).toString("hex"), pages: 0, startedAt: new Date(now()).toISOString(), tainted: true, why: "joined part-way" };
      else if (!r.snapshot && snap) { note("The snapshot ended without a last page; nothing was removed"); snap = null; }
      st.pages++;
      const good = [], members = [];
      for (const e of r.events) {
        const c = checkEnvelope(e, { expectFrom: app });
        if (!c.ok) { st.invalid++; note(`${e?.eventId || "?"}: ${c.why[0]}`); if (snap && !snap.tainted) { snap.tainted = true; snap.why = "an event couldn't be read"; } continue; }
        if (!wanted.includes(e.category)) { st.ignored++; continue; } // not chosen to receive: dropped, never stored
        if (e.source === SELF) { st.ignored++; continue; } // an echo of our own data: never imported (no loops)
        if (snap) members.push(`${e.source}|${e.category}|${e.recordId}`);
        good.push(e);
      }
      const keptRev = new Map([...kept].map(([k, v]) => [k, { rev: v.rev }]));
      const plan = planImport(good, keptRev, seen);
      st.stale += plan.stale; st.dupes += plan.dupes;
      const entries = [];
      const at = now();
      let applied = 0, deleted = 0;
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
        if (next.deleted) deleted++; else applied++;
        entries.push({ kind: "bridged", id, data: rec, expect: prev ? prev.updatedAt ?? "" : null });
      }
      const seenOut = [...seen].slice(-SEEN_KEEP);
      const last = !!snap && r.more !== true;
      const meta = [{ meta: `eco.cursor.${app}`, value: r.next }, { meta: `eco.seen.${app}`, value: seenOut }];
      let gone = [];
      if (snap && !last) {
        meta.push({ meta: `eco.snapm.${app}.${snap.pages}`, value: { id: snap.id, keys: members } });
        snap = { ...snap, pages: snap.pages + 1 };
        meta.push({ meta: `eco.sync.${app}`, value: { epoch: p.epoch, snap } });
      } else if (last) {
        // the snapshot is complete: everything it held, from every page (stored) and this one
        const all = new Set(members);
        let complete = !snap.tainted;
        for (let i = 0; i < snap.pages; i++) {
          const pg = await store.getMeta(`eco.snapm.${app}.${i}`);
          if (!pg || pg.id !== snap.id || !Array.isArray(pg.keys)) { complete = false; break; }
          for (const k of pg.keys) all.add(k);
        }
        if (complete) {
          const touched = new Set(entries.map((x) => x.id));
          gone = [...kept.values()].filter((x) => !x.deleted && !touched.has(x.id) && wanted.includes(x.category) && !all.has(`${x.app}|${x.category}|${x.recordId}`));
          for (const x of gone) { const { payload: _p, ...rest } = x; entries.push({ kind: "bridged", id: x.id, data: { ...rest, deleted: true, updatedAt: stamp(x.updatedAt, at) }, expect: x.updatedAt ?? "" }); }
        } else note(`The snapshot wasn't complete (${snap.why || "a page was missing"}); nothing was removed`);
        for (let i = 0; i < snap.pages; i++) meta.push({ meta: `eco.snapm.${app}.${i}`, value: null });
        lastSnapshot = { id: snap.id, at: new Date(at).toISOString(), pages: snap.pages + 1, records: all.size, complete, removed: complete ? gone.length : 0 };
        meta.push({ meta: `eco.sync.${app}`, value: { epoch: p.epoch, snap: null, lastSnapshot } });
        snap = null;
      } else meta.push({ meta: `eco.sync.${app}`, value: { epoch: p.epoch, snap: null, ...(lastSnapshot ? { lastSnapshot } : {}) } });
      // the import, the snapshot's progress and the advanced cursor are one write, fenced on the settings revision
      if (!(await write([...entries, ...meta], at))) { st.pages--; return { ...st, status: "settings-changed" }; }
      st.applied += applied; st.deleted += deleted + gone.length;
      cursor = r.next;
      kept = await keptFor(app);
      // a snapshot's last page hands over to the incremental feed (changes made while it was read): read on
      if (r.more !== true && !r.snapshot) break;
    }
    if (snap) st.status = "snapshot-continues"; // the page limit stopped it part-way; the next run carries on
    // retention: received history older than the chosen window goes (future items like deadlines stay)
    const cut = new Date(now() - p.keepDays * DAY).toISOString();
    const expired = [...(await keptFor(app)).values()].filter((x) => (x.deleted && x.updatedAt < new Date(now() - 30 * DAY).toISOString()) || (!x.deleted && x.at < cut && !futureOf(x, now())));
    if (expired.length && !(await write(expired.map((x) => ({ kind: "bridged", id: x.id, del: true, expect: x.updatedAt ?? "" })), now()))) return { ...st, status: "settings-changed" };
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
            if (peers[app].protocol === PROVISIONAL) { // Sprint 12: Specular's contract is push: Ash HQ sends what it shares
              const r = await pushPeer(app, { fence });
              changes += r.accepted;
              explain.push(`${APPS[app].name} (${PROVISIONAL}): ${r.status === "ok" ? `${r.accepted} window${r.accepted === 1 ? "" : "s"} sent${r.duplicates ? `, ${r.duplicates} it already had` : ""}${r.stale ? `, ${r.stale} it had newer` : ""}${r.refused ? `, ${r.refused} refused` : ""}${r.pending ? `; ${r.pending} more next run` : ""}` : `${r.status.replace(/-/g, " ")}${r.problems[0] ? `: ${r.problems[0]}` : ""}`}.`);
              if (r.status === "ok" || r.status === "settings-changed") Object.assign(status, { lastOk: status.lastTry, lastError: null, last: r });
              else { failed.push({ app, error: r.problems[0] || r.status, code: r.status }); Object.assign(status, { lastError: r.problems[0] || r.status, lastErrorCode: r.status }); }
              const prev = (await store.getMeta(`eco.status.${app}`)) || {};
              await store.setMeta(`eco.status.${app}`, { ...prev, ...status, history: [{ at: status.lastTry, ok: !status.lastError, note: status.lastError || explain.at(-1) }, ...(prev.history || [])].slice(0, 20) });
              continue;
            }
            const r = await syncPeer(app, { fence, signal });
            changes += r.applied + r.deleted;
            const counts = `${r.applied} received, ${r.deleted} removed, ${r.stale} stale and ${r.dupes} repeated ignored${r.invalid ? `, ${r.invalid} invalid refused` : ""}`;
            explain.push(`${APPS[app].name}: ${r.status === "ok" ? counts : r.status === "snapshot-continues" ? `${counts}; the snapshot continues next run` : r.status.replace(/-/g, " ")}.`);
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

  /* ── Sprint 12: Specular's provisional contract (push, signed) ─────────── */
  /** What Ash HQ publishes now, as the adapter reads it. */
  async function publishedNow() {
    return [...(await loadPublished()).entries()].map(([k, v]) => { const [category, ...rest] = k.split("|"); return { key: k, category, recordId: rest.join("|"), rev: v.rev, deleted: !!v.deleted, payload: v.payload }; });
  }
  /** Push what Ash HQ shares with a provisional-protocol app. → pushSpecular's result */
  async function pushPeer(app, { fence = null } = {}) {
    const p = (await getPeers())[app];
    const empty = { app, sent: 0, accepted: 0, duplicates: 0, stale: 0, refused: 0, pending: 0, problems: [] };
    if (!p.url || !p.inKey) return { ...empty, status: "not-set-up" };
    if (p.paused) return { ...empty, status: "paused" };
    const raw = inKeyOf(app, p);
    const cred = raw && parseCredential(raw);
    if (!cred) return { ...empty, status: "key-not-for-this-address" };
    return pushSpecular({ store, app, peer: p, cred, fetchPeer: (u, init) => fetchPeer(u, init), published: await publishedNow(), guard: { guardMeta: "eco.peers", path: [app, "rev"], equals: p.rev }, fence, now });
  }
  /** What the push would send right now (nothing is sent): the owner's preview. */
  async function pushPreview(app) {
    const { planPush, PEER_ZONE, SPECULAR_UNMAPPED, specularEnvelope } = await import("../js/hq/ecoadapt.js");
    const p = (await getPeers())[app];
    const shared = Object.keys(p.share || {});
    // computed from your records as they are now (as publishing would), so it shows what the next sync sends
    const last = new Map((await publishedNow()).map((x) => [x.key, x]));
    const now0 = await preview(app);
    const current = Object.entries(now0).filter(([c, v]) => shared.includes(c) && v.on).flatMap(([c, v]) => v.items.map((it) => { const key = `${c}|${it.recordId}`, was = last.get(key); return { key, category: c, recordId: it.recordId, rev: was && JSON.stringify(was.payload) === JSON.stringify(it.payload) ? was.rev : (was?.rev || 0) + 1, deleted: false, payload: it.payload }; }));
    const pm = await store.getMeta(`eco.pushed.${app}`);
    const plan = planPush(current, pm && pm.epoch === p.epoch && pm.items ? pm.items : {}, { zone: PEER_ZONE[app] });
    return { protocol: PROVISIONAL, zone: PEER_ZONE[app], pending: plan.length, sample: plan.slice(0, 10).map((m) => specularEnvelope(m, now())), unmapped: shared.filter((c) => SPECULAR_UNMAPPED[c]).map((c) => ({ category: c, why: SPECULAR_UNMAPPED[c] })) };
  }
  /** The signing secret Specular uses when it pushes to Ash HQ (shown once, kept sealed: the signature needs it). */
  async function issueSigning(app) {
    if (app !== "specular-hq") throw Object.assign(new Error("Only Specular uses signed messages"), { status: 400 });
    const keyId = `ash_${app.replace(/-/g, "")}_${randomBytes(6).toString("hex")}`, secret = randomBytes(32).toString("base64url");
    await store.updateMeta(`eco.signing.${app}`, () => ({ keyId, secret: dom.seal(secret, `signing|${app}|${keyId}`), createdAt: new Date(now()).toISOString() }));
    return { keyId, credential: `${keyId}:${secret}` };
  }
  const revokeSigning = async (app) => (await store.updateMeta(`eco.signing.${app}`, (cur) => (cur ? null : undefined))).written;
  /** POST /bridge/v1/specular-hq/inbound: a signed message from Specular (its contract). → true if handled */
  async function bridgeRoute(req, res, path, json, readText) {
    const m = path.match(/^\/bridge\/v1\/(specular-hq)\/inbound$/);
    if (!m) return false;
    res.setHeader("cache-control", "no-store");
    if (req.method !== "POST") { json(res, 405, { ok: false, error: "POST only" }); return true; }
    const app = m[1];
    let raw = "";
    try { raw = await readText(req, 64 * 1024); } catch { json(res, 413, { ok: false, error: "too large" }); return true; }
    const p = (await getPeers())[app];
    const sg = await store.getMeta(`eco.signing.${app}`);
    if (p.protocol !== PROVISIONAL || !sg || p.paused) { json(res, 403, { ok: false, error: "Ash HQ isn't accepting messages from this app" }); return true; }
    let secret = null;
    try { secret = dom.open(sg.secret, `signing|${app}|${sg.keyId}`); } catch { /* changed key */ }
    const at = now();
    const seen = async (nonce) => {
      let fresh = false;
      await store.updateMeta(`eco.nonces.${app}`, (cur) => {
        const list = (cur && typeof cur === "object" ? Object.entries(cur) : []).filter(([, exp]) => exp > at);
        if (list.some(([n]) => n === nonce)) return Object.fromEntries(list);
        fresh = true;
        return Object.fromEntries([...list.slice(-500), [nonce, at + 10 * 60_000]]);
      });
      return fresh;
    };
    const v = await verifySigned(req.headers, raw, path, { keyId: sg.keyId, secret }, seen, at);
    if (!v.ok) { await secLog("ecosystem.refused", { why: v.error, app }, req).catch(() => {}); json(res, v.status, { ok: false, error: v.error }); return true; }
    let env;
    try { env = JSON.parse(raw); } catch { json(res, 400, { ok: false, error: "not JSON" }); return true; }
    if (!env || env.protocol !== PROVISIONAL || typeof env.messageId !== "string" || typeof env.kind !== "string") { json(res, 400, { ok: false, error: "invalid envelope" }); return true; }
    const today = (await ownerDay(store, at)).key;
    const mapped = fromSpecular(env, today);
    if (mapped.error) { json(res, 422, { ok: false, error: mapped.error }); return true; }
    const r = await receivePushed(app, env, mapped.items, p);
    json(res, r.status, r.body);
    return true;
  }
  /** Received items → bridged records, with the same checks as a pulled page (categories chosen, schema, revision). */
  async function receivePushed(app, env, items, p) {
    const wanted = INBOUND(app).filter((c) => p.receive[c]);
    const events = items.filter((x) => wanted.includes(x.category)).map((x, i) => ({ schema: CONTRACT, source: app, eventId: `${String(env.messageId).slice(0, 100)}.${i}`, recordId: x.recordId, type: CATEGORIES[x.category].type, category: x.category, rev: x.rev, op: "update", at: new Date(Date.parse(env.occurredAt)).toISOString(), cursor: "push", payload: x.payload }));
    if (!events.length) return { status: 403, body: { ok: false, error: "Ash HQ hasn't chosen to receive that" } };
    const bad = events.map((e) => checkEnvelope(e, { expectFrom: app })).find((c) => !c.ok);
    if (bad) return { status: 422, body: { ok: false, error: `invalid payload: ${bad.why[0]}` } };
    const kept = await keptFor(app);
    const plan = planImport(events, new Map([...kept].map(([k, v]) => [k, { rev: v.rev }])), new Set());
    if (!plan.apply.length) return { status: 200, body: { ok: true, stale: true } };
    const at = now(), entries = [];
    for (const { key, e } of plan.apply) {
      const prev = kept.get(key);
      const id = prev?.id || `brs_${e.recordId.replace(/[^\w-]/g, "").slice(0, 40)}_${randomBytes(3).toString("hex")}`;
      const rec = cleanRecord("bridged", { id, app, category: e.category, type: e.type, recordId: e.recordId, rev: e.rev, eventId: e.eventId, at: e.at, payload: e.payload, hidden: prev?.hidden, note: prev?.note, private: CATEGORIES[e.category].sensitive ? true : undefined, source: "connected", createdAt: prev?.createdAt || new Date(at).toISOString() }, new Date(at));
      if (!rec) continue;
      rec.updatedAt = stamp(prev?.updatedAt, at);
      entries.push({ kind: "bridged", id, data: rec, expect: prev ? prev.updatedAt ?? "" : null });
    }
    try { await store.putItems([{ guardMeta: "eco.peers", path: [app, "rev"], equals: p.rev }, ...entries], { at }); }
    catch (e) { if (e instanceof ConflictError) return { status: 409, body: { ok: false, error: "changed meanwhile; send it again" } }; throw e; }
    return { status: 200, body: { ok: true } };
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
      const sg = await store.getMeta(`eco.signing.${app}`);
      const pm = peers[app].protocol === PROVISIONAL ? await store.getMeta(`eco.pushed.${app}`) : null;
      const pushed = pm && pm.epoch === peers[app].epoch && pm.items ? Object.values(pm.items) : [];
      out[app] = { ...publicPeer(peers[app]), signing: sg ? { keyId: sg.keyId, createdAt: sg.createdAt } : null, pushedLive: pushed.filter((x) => !x.del && !x.refused).length, pushedRefused: pushed.filter((x) => x.refused).length, verify: await verifyResult(app), name: APPS[app].name, inbound: INBOUND(app), outbound: OUTBOUND(app), received: byCat, receivedTotal: rows.length, status, keys: keys.filter((k) => k.app === app), published: pubCount };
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

  /**
   * Save an app's settings. Only what was sent changes: a save of the receive choices never clears the address or
   * what's shared. Sprint 12: one atomic step; a new address forgets the key (it was given for the old address) and
   * starts receiving again from a snapshot; a newly chosen category also starts again (its earlier events were
   * dropped as "not chosen"; received records are matched by id and revision, so nothing is duplicated).
   */
  async function savePeer(app, patch) {
    if (!okApp(app)) throw new Error("Unknown app");
    const sent = Object.fromEntries(Object.entries(patch || {}).filter(([k, v]) => v !== undefined && ["url", "receive", "share", "paused", "keepDays", "protocol"].includes(k)));
    if (sent.protocol !== undefined && !PROTOCOLS[sent.protocol]?.apps.includes(app)) throw Object.assign(new Error("That app doesn't speak that contract"), { status: 400 });
    if (sent.url !== undefined && sent.url && checkPublicUrl(String(sent.url)) instanceof Error) throw Object.assign(new Error("That address isn't allowed: it must be https on a public name, with no password in it."), { status: 400 });
    const { before, after } = await updatePeer(app, (cur) => {
      const next = { ...cur, ...sent };
      const moved = sent.url !== undefined && String(sent.url || "").replace(/\/+$/, "") !== (cur.url || "");
      if (moved || (sent.protocol !== undefined && sent.protocol !== cur.protocol)) Object.assign(next, { inKey: null, inKeyAt: null, inKeyFor: null }); // a new address or contract: the old key isn't for it
      return next;
    });
    if (after.url !== before.url) await store.setMeta(`eco.verify.${app}`, null); // a new address hasn't been checked
    return publicPeer(after);
  }
  /** Keep the key a peer issued to Ash HQ: sealed, bound to that peer and to the address it's for (Sprint 12). */
  async function saveInboundKey(app, key) {
    if (!okApp(app)) throw new Error("Unknown app");
    const proto = (await getPeers())[app].protocol;
    if (proto === PROVISIONAL ? !parseCredential(key) : (typeof key !== "string" || !/^[A-Za-z0-9_.-]{20,300}$/.test(key.trim()))) throw Object.assign(new Error(proto === PROVISIONAL ? "That doesn't look like a Specular credential (it's shown once as key:secret)" : "That doesn't look like an Ecosystem Bridge key"), { status: 400 });
    const { after } = await updatePeer(app, (cur) => {
      const origin = cur.url ? originOf(cur.url) : null;
      if (!origin) throw Object.assign(new Error("Add the app's address first: a key is kept for one address only"), { status: 400 });
      return { ...cur, inKey: dom.seal(key.trim(), `inbound|${app}|${origin}`), inKeyAt: new Date(now()).toISOString(), inKeyFor: origin };
    });
    return publicPeer(after);
  }
  /** Sprint 12: start receiving from this app again from a snapshot (anything part-way through stops writing). */
  async function resetSync(app) {
    if (!okApp(app)) throw new Error("Unknown app");
    const { after } = await updatePeer(app, (cur) => cur, { forceRestart: true });
    await store.setMeta(`eco.cursor.${app}`, null).catch(() => {});
    return publicPeer(after);
  }
  /** Disconnect: forget the inbound key and cursor, revoke Ash HQ's keys for it, stop sharing; optionally delete received data. */
  async function disconnect(app, { deleteData = false } = {}) {
    if (!okApp(app)) throw new Error("Unknown app");
    // one step: the settings go back to off (keeping the address) and rev/epoch move, so a sync part-way through stops
    await updatePeer(app, (cur) => ({ ...cleanPeers({})[app], url: cur.url }), { forceFence: true, forceRestart: true });
    const revoked = await keyList.revokeWhere((k) => k.app === app, now()); // every key Ash HQ gave it, in one step
    await store.setMeta(`eco.cursor.${app}`, null);
    await store.setMeta(`eco.seen.${app}`, null);
    await store.setMeta(`eco.sync.${app}`, null);
    await store.setMeta(`eco.pushed.${app}`, null);
    await store.setMeta(`eco.signing.${app}`, null); // the secret Ash HQ gave it stops working
    await store.setMeta(`eco.verify.${app}`, null); // a check of the old connection no longer says anything
    let removed = 0;
    if (deleteData) {
      const rows = (await store.listItems("bridged")).filter((r) => r.app === app);
      if (rows.length) await store.putItems(rows.map((r) => ({ kind: "bridged", id: r.id, del: true })));
      removed = rows.length;
    }
    return { removed, revoked };
  }

  return { peerRoute, bridgeRoute, publish, compact, changesFor, capabilitiesFor, syncPeer, pushPeer, pushPreview, issueSigning, revokeSigning, check, verify, verifyResult, job, overview, preview, savePeer, saveInboundKey, resetSync, disconnect, issueKey, revokeKey, getPeers, getKeys, authPeer, updatePeer };
}

/**
 * Sprint 12: what's wrong with a page a peer sent, before anything from it is used. → reason text | null
 * (a missing app/contract is tolerated; a wrong one isn't).
 */
export function pageProblem(r, app, cursor) {
  if (!r || typeof r !== "object" || Array.isArray(r)) return "not a page";
  if (!Array.isArray(r.events)) return "no list of events";
  if (r.events.length > MAX_PAGE * 5) return "far too many events in one page";
  if (typeof r.next !== "string" || !/^[A-Za-z0-9_.:-]{1,200}$/.test(r.next)) return "no usable next cursor";
  if (r.app !== undefined && r.app !== app) return `it says it is "${String(r.app).slice(0, 40)}"`;
  if (r.contract !== undefined && r.contract !== CONTRACT) return `it speaks "${String(r.contract).slice(0, 40)}"`;
  if (r.more !== undefined && typeof r.more !== "boolean") return "more isn't true or false";
  if (r.resync) return null;
  if (r.more === true && r.next === cursor && !r.events.length) return "the cursor didn't move but it says there's more";
  return null;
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
