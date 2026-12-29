/* Connections to outside services, and the sync runner.

   A connection is one authorised account at one provider: "Google ·
   you@gmail.com", or a "Synthetic test account". Several per provider are
   fine. Kept in meta "connections" on the server only: not in /api/state,
   not in backups or exports. Tokens are sealed by the vault (vault.mjs) and
   never leave the server; the page sees a public view (publicConnection).

   Each connection has services (mail, calendar), each with its own
   checkpoint, schedule and status. The runner wakes every minute and runs
   what's due, one run per service at a time:
     ok         → next run after the service's interval
     rate       → wait what the provider asked (or back off)
     transient  → back off: 2, 5, 15, 30, 60 minutes
     auth       → "Reconnect needed"; no more tries until you reconnect
     permission → that service stops until the permission is granted
     setup      → something in Google Cloud needs turning on (an API); stops
     permanent  → back off and show the error
   A manual refresh runs at once (unless it's already running).

   OAuth state: a random, single-use value tied to your session, valid ten
   minutes, plus a PKCE verifier. A callback without a matching state is
   refused, so no one can attach their account to yours. */

import { randomBytes, createHash } from "node:crypto";
import { createGoogle, pkce, permsFromScope, GOOGLE_PERMS, ApiError } from "./google.mjs";
import { createFakeGoogle, FAKE_ENDPOINTS } from "./fakegoogle.mjs";
import { createSimplefin, createFakeSimplefin, FAKE_SIMPLEFIN_HOST, fakeSimplefinToken } from "./simplefin.mjs";

export const PROVIDERS = {
  google: { name: "Google", services: ["mail", "calendar"], how: "oauth" },
  synthetic: { name: "Synthetic test account", services: ["mail", "calendar"], how: "synthetic" },
  simplefin: { name: "SimpleFIN Bridge", services: ["finance"], how: "token" },
  synthfin: { name: "Synthetic bank connection", services: ["finance"], how: "synthetic" },
};
export const SYNTHETIC = new Set(["synthetic", "synthfin"]);
export const SERVICE_INFO = {
  mail: { name: "Email", every: 5 * 60_000, perm: "mail.read" },
  calendar: { name: "Calendar", every: 10 * 60_000, perm: "cal.read" },
  finance: { name: "Balances & transactions", every: 4 * 3600_000, perm: "fin.read" }, // banks update about daily
};
const BACKOFF = [2, 5, 15, 30, 60].map((m) => m * 60_000);
const newId = () => `c${randomBytes(4).toString("hex")}`;
const sha = (s) => createHash("sha256").update(String(s)).digest("hex");

export function publicConnection(c, running = new Set()) {
  const prov = PROVIDERS[c.provider] || { name: c.provider, services: [] };
  return {
    id: c.id, provider: c.provider, providerName: prov.name, synthetic: SYNTHETIC.has(c.provider),
    name: c.name, account: c.account, kind: c.kind || "personal", createdAt: c.createdAt,
    perms: c.perms || [], status: c.status || "ok", statusText: c.statusText || "",
    identity: c.provider === "google" ? (c.subject ? "verified" : "address") : null, reconnectedAt: c.reconnectedAt || null,
    services: Object.fromEntries(prov.services.map((s) => {
      const v = c.services?.[s] || {};
      const allowed = (c.perms || []).includes(SERVICE_INFO[s].perm) || (s === "mail" && (c.perms || []).includes("mail.modify")) || (s === "calendar" && (c.perms || []).includes("cal.write"));
      return [s, { on: allowed && v.on !== false, allowed, status: v.status || (allowed ? "waiting" : "off"), lastOk: v.lastOk || null, lastTry: v.lastTry || null, lastError: v.lastError || null, nextAt: v.nextAt || null, phase: v.phase || null, running: running.has(`${c.id}:${s}`), stats: v.stats || null, options: v.options || {},
        ...(s === "finance" ? { found: v.cp?.found || [], notices: v.cp?.errors || [] } : {}) }];
    })),
  };
}

export function createConnections({ store, vault, google: gcfg = {}, adapters = {}, now = () => Date.now(), log = console, onSynced = () => {} }) {
  const google = createGoogle(gcfg);
  const pending = new Map(); // state → { perms, connId, verifier, bind, at }
  const fakes = new Map(); // synthetic connection id → fake API
  const running = new Set();
  let timer = null;

  const all = async () => (await store.getMeta("connections")) || [];
  const saveAll = (list) => store.setMeta("connections", list);
  let chain = Promise.resolve();
  /** Serialised read-modify-write of the list, so a sync and an edit can't overwrite each other. */
  const update = (fn) => (chain = chain.catch(() => {}).then(async () => { const list = await all(); const r = await fn(list); await saveAll(list); return r; }));
  const get = async (id) => (await all()).find((c) => c.id === id) || null;

  /* ── tokens ── */
  const tokensOf = (c) => {
    if (!c?.tokens) return null;
    try { return vault.open(c.tokens); } catch { throw new ApiError("auth", "This connection's saved access can't be opened with the current encryption key (it was changed or lost). Reconnect it."); }
  };
  /** A refreshed token. Its scope (when Google sends one) is what's granted now: a permission taken away at Google goes here too. */
  const setTokens = (id, t) => update((list) => {
    const c = list.find((x) => x.id === id);
    if (!c) return;
    const { scope, ...rest } = t;
    c.tokens = vault.seal(rest);
    if (scope && c.provider === "google") c.perms = permsFromScope(scope);
  });

  const fakeFins = new Map();
  function fakeFinFor(c) {
    if (!fakeFins.has(c.id)) fakeFins.set(c.id, createFakeSimplefin({ now: Date.parse(c.createdAt) || now() }));
    return fakeFins.get(c.id);
  }
  function fakeFor(c) {
    if (!fakes.has(c.id)) fakes.set(c.id, createFakeGoogle({ preset: c.preset || "personal", email: c.account, now: Date.parse(c.createdAt) || now() }));
    return fakes.get(c.id);
  }
  /** An API caller for a connection: the real Google client, or the stand-in for a synthetic one. */
  function apiFor(c) {
    if (c.provider === "simplefin" || c.provider === "synthfin") {
      const synth = c.provider === "synthfin";
      const client = synth ? createSimplefin({ fetchImpl: fakeFinFor(c).fetch, allowHosts: [FAKE_SIMPLEFIN_HOST] }) : createSimplefin(); // the real one goes through the network guard
      return { call: async (q) => client.accounts(tokensOf(await get(c.id))?.access, q), endpoints: {} };
    }
    const g = c.provider === "synthetic" ? createGoogle({ clientId: "synthetic", clientSecret: "synthetic", redirectUri: "synthetic", endpoints: FAKE_ENDPOINTS, fetchImpl: fakeFor(c).fetch }) : google;
    const client = g.client({ getTokens: async () => tokensOf(await get(c.id)), saveTokens: (t) => setTokens(c.id, t) });
    return { call: client.call, endpoints: g.endpoints, google: g };
  }

  /* ── connecting ── */
  function oauthStart({ perms, connId = null, bindTo = "", loginHint = "", pick = false }) {
    if (!google.configured) throw new ApiError("permanent", "Google isn't set up on this server yet: it needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and a public address (see Owner setup)");
    const want = [...new Set((perms || []).filter((p) => GOOGLE_PERMS[p]))];
    if (!want.length) throw new ApiError("permanent", "Choose at least one permission");
    for (const [k, v] of pending) if (now() - v.at > 600_000) pending.delete(k);
    const state = randomBytes(24).toString("base64url");
    const { verifier, challenge } = pkce();
    pending.set(state, { perms: want, connId, verifier, bind: sha(bindTo), at: now() });
    return google.authUrl({ perms: want, state, challenge, loginHint, pick });
  }
  async function oauthFinish({ state, code, error, bindTo = "" }) {
    const p = pending.get(String(state || ""));
    pending.delete(String(state || "")); // single use, even when it fails
    if (!p || now() - p.at > 600_000) throw new ApiError("permanent", "This sign-in link has expired or was already used. Start again from Connections.");
    if (p.bind !== sha(bindTo)) throw new ApiError("permanent", "This sign-in was started in another session. Start again from Connections.");
    if (error) throw new ApiError("permanent", error === "access_denied" ? "You didn't allow access, so nothing was connected." : `Google said: ${String(error).slice(0, 80)}`);
    if (!code) throw new ApiError("permanent", "Google didn't send a code back");
    const t = await google.exchange(String(code), p.verifier);
    const who = await google.userinfo(t.access_token);
    // Google's stable account id ("sub") identifies the account; an address can change, the id can't.
    const sub = String(who?.sub || "");
    const email = String(who?.email || "").toLowerCase();
    if (!sub || !email) throw new ApiError("permanent", "Google didn't say which account signed in, so nothing was connected. Try again.");
    // include_granted_scopes: the scope Google returns is everything this account has granted now,
    // so it replaces what we had. A permission you took away is gone here too.
    const granted = t.scope ? permsFromScope(t.scope) : p.perms;
    const tokens = { access: t.access_token, refresh: t.refresh_token || null, expiresAt: new Date(now() + (t.expires_in || 3600) * 1000).toISOString() };
    const outcome = await update(async (list) => {
      const google_ = list.filter((x) => x.provider === "google");
      const same = (x) => (x.subject ? x.subject === sub : x.account === email); // older connections have no id yet: matched by address once
      if (p.connId) {
        const target = list.find((x) => x.id === p.connId);
        if (!target || target.provider !== "google") return { refused: "This connection was removed. Start again from Connections." };
        if (!same(target)) return { refused: `You signed in as ${email}, but this connection is ${target.account}. Nothing was changed. Choose ${target.account} on Google's screen, or use “Add another account” to connect ${email}.`, other: google_.some((x) => x !== target && same(x)) };
      }
      let c = (p.connId && list.find((x) => x.id === p.connId)) || google_.find(same);
      if (c) {
        const prev = tokensOf(c) || {};
        c.tokens = vault.seal({ ...tokens, refresh: tokens.refresh || prev.refresh || null });
        c.subject = sub;
        if (c.account !== email) c.account = email; // the address changed at Google; the account is the same
        c.perms = [...new Set(granted)].sort();
        c.status = "ok"; c.statusText = "";
        c.reconnectedAt = new Date(now()).toISOString();
      } else {
        c = { id: newId(), provider: "google", subject: sub, account: email, name: email, kind: "personal", createdAt: new Date(now()).toISOString(), perms: [...new Set(granted)].sort(), tokens: vault.seal(tokens), services: {}, status: "ok" };
        list.push(c);
      }
      for (const s of PROVIDERS.google.services) {
        c.services[s] ||= {};
        c.services[s].nextAt = new Date(now()).toISOString();
        if (["permission", "auth", "setup"].includes(c.services[s].status)) c.services[s].status = "waiting";
      }
      return { conn: c };
    });
    if (outcome.refused) {
      // the grant Google just made for the wrong account isn't kept; revoke it unless another connection uses that account
      if (!outcome.other) await google.revoke(t.refresh_token || t.access_token).catch(() => {});
      throw new ApiError("permanent", outcome.refused, { reason: "wrong_account" });
    }
    return outcome.conn;
  }
  async function createSynthetic({ preset = "personal", name } = {}) {
    const id = newId();
    const fake = createFakeGoogle({ preset, now: now() });
    fakes.set(id, fake);
    return update((list) => {
      const c = {
        id, provider: "synthetic", preset, account: fake.email, name: name || `Synthetic ${preset} account`, kind: preset === "business" ? "business" : "personal",
        createdAt: new Date(now()).toISOString(), perms: ["cal.read", "cal.write", "mail.modify", "mail.read", "mail.send"], tokens: vault.seal({ access: null, refresh: "synthetic", expiresAt: null }),
        services: { mail: { nextAt: new Date(now()).toISOString() }, calendar: { nextAt: new Date(now()).toISOString() } }, status: "ok",
      };
      list.push(c);
      return c;
    });
  }
  /** SimpleFIN: claim the setup token once, keep only the sealed access address. synthetic: the invented Bridge. */
  async function createSimplefinConn({ token, name, kind = "personal", synthetic = false }) {
    const id = newId();
    const c0 = { id, createdAt: new Date(now()).toISOString() };
    const client = synthetic ? createSimplefin({ fetchImpl: fakeFinFor(c0).fetch, allowHosts: [FAKE_SIMPLEFIN_HOST] }) : createSimplefin();
    const { access, host } = await client.claim(synthetic ? fakeSimplefinToken(id) : token);
    return update((list) => {
      const c = {
        id, provider: synthetic ? "synthfin" : "simplefin", account: synthetic ? "invented bank data" : host, name: name || (synthetic ? "Synthetic bank connection" : "SimpleFIN Bridge"),
        kind: kind === "business" ? "business" : "personal", createdAt: c0.createdAt, perms: ["fin.read"], tokens: vault.seal({ access }),
        services: { finance: { nextAt: new Date(now()).toISOString() } }, status: "ok",
      };
      list.push(c);
      return c;
    });
  }
  /** Re-seal every connection's tokens with the key in use (after TOKEN_KEY is added). → how many changed */
  async function resealTokens() {
    return update((list) => {
      let n = 0;
      for (const c of list) {
        if (!c.tokens) continue;
        try { const i = vault.openInfo(c.tokens); if (i.older || !i.sealed) { c.tokens = vault.seal(i.value); n += 1; } } catch { /* sealed with a key that's gone: Reconnect fixes it */ }
      }
      return n;
    });
  }
  async function edit(id, patch) {
    return update((list) => {
      const c = list.find((x) => x.id === id);
      if (!c) return null;
      if (typeof patch.name === "string" && patch.name.trim()) c.name = patch.name.trim().slice(0, 60);
      if (patch.kind === "personal" || patch.kind === "business") c.kind = patch.kind;
      for (const s of PROVIDERS[c.provider]?.services || []) {
        const sp = patch.services?.[s];
        if (!sp) continue;
        c.services[s] ||= {};
        if (typeof sp.on === "boolean") c.services[s].on = sp.on;
        if (sp.options && typeof sp.options === "object") c.services[s].options = { ...(c.services[s].options || {}), ...sp.options };
      }
      return c;
    });
  }
  /** Disconnect: revoke at Google (best effort), forget the tokens, remove synced copies. */
  async function remove(id, { purge }) {
    const c = await get(id);
    if (!c) return false;
    let revoked = null;
    if (c.provider === "simplefin") revoked = false; // SimpleFIN has no revoke call: access is removed at the Bridge
    if (c.provider === "google") {
      const t = tokensOf(c);
      revoked = t?.refresh ? await google.revoke(t.refresh) : t?.access ? await google.revoke(t.access) : null;
    }
    await update((list) => { const i = list.findIndex((x) => x.id === id); if (i >= 0) list.splice(i, 1); });
    fakes.delete(id); fakeFins.delete(id);
    await purge(c);
    return { revoked };
  }

  /* ── syncing ── */
  const inflight = new Map(); // a second request for the same run waits for the first
  function runService(id, service, opts = {}) {
    const key = `${id}:${service}`;
    if (inflight.has(key)) return inflight.get(key);
    const p = runOnce(id, service, opts).finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  }
  async function runOnce(id, service, { manual = false } = {}) {
    const key = `${id}:${service}`;
    const c = await get(id);
    const adapter = adapters[service];
    if (!c || !adapter) return { skipped: true };
    const pub = publicConnection(c).services[service];
    if (!pub?.allowed) return { skipped: true, reason: "permission" };
    if (!manual && pub.on === false) return { skipped: true };
    if (!manual && (c.services?.[service]?.status === "auth" || c.status === "auth")) return { skipped: true, reason: "auth" };
    running.add(key);
    const started = new Date(now()).toISOString();
    await update((list) => { const x = list.find((y) => y.id === id); if (x) { x.services[service] ||= {}; x.services[service].lastTry = started; } });
    const saveCp = (cp) => update((list) => { const x = list.find((y) => y.id === id); if (x) { x.services[service] ||= {}; x.services[service].cp = cp; } });
    try {
      const { call, endpoints } = apiFor(c);
      const r = await adapter.sync({ conn: c, call, endpoints, cp: structuredClone(c.services?.[service]?.cp || {}), save: saveCp, options: c.services?.[service]?.options || {}, now });
      await update((list) => {
        const x = list.find((y) => y.id === id); if (!x) return;
        const s = (x.services[service] ||= {});
        s.status = "ok"; s.lastOk = new Date(now()).toISOString(); s.lastError = null; s.failures = 0;
        // "initial" only while the first read has more to do; once it finished, the service is simply up to date
        s.phase = r?.more ? (r?.phase || null) : r?.phase === "initial" ? "incremental" : (r?.phase || null);
        s.stats = { fetched: r?.fetched || 0, changed: r?.changed || 0 };
        s.nextAt = new Date(now() + (r?.more ? 15_000 : SERVICE_INFO[service].every)).toISOString();
        if (x.status !== "auth") { x.status = "ok"; x.statusText = ""; }
      });
      onSynced({ id, service, result: r });
      return { ok: true, ...r };
    } catch (e) {
      const kind = e instanceof ApiError ? e.kind : "transient";
      await update((list) => {
        const x = list.find((y) => y.id === id); if (!x) return;
        const s = (x.services[service] ||= {});
        s.failures = (s.failures || 0) + 1;
        s.lastError = { at: new Date(now()).toISOString(), kind, message: String(e.message || e).slice(0, 300) };
        s.status = kind === "auth" ? "auth" : kind === "permission" ? "permission" : kind === "setup" ? "setup" : kind === "rate" ? "rate" : "error";
        const wait = kind === "rate" ? Math.max((e.retryAfter || 0) * 1000, BACKOFF[Math.min(s.failures - 1, BACKOFF.length - 1)]) : BACKOFF[Math.min(s.failures - 1, BACKOFF.length - 1)];
        s.nextAt = kind === "auth" || kind === "permission" || kind === "setup" ? null : new Date(now() + wait).toISOString();
        if (kind === "auth") { x.status = "auth"; x.statusText = "Reconnect needed"; }
      });
      log.error?.(`[sync] ${service} for ${id} failed (${kind}): ${String(e.message || e).slice(0, 200)}`);
      return { ok: false, kind, error: e.message };
    } finally {
      running.delete(key);
    }
  }
  async function tick() {
    const list = await all();
    for (const c of list) {
      for (const s of PROVIDERS[c.provider]?.services || []) {
        const v = c.services?.[s] || {};
        if (v.nextAt === null && ["auth", "permission", "setup"].includes(v.status)) continue;
        if (!v.nextAt || Date.parse(v.nextAt) <= now()) runService(c.id, s).catch(() => {});
      }
    }
  }
  function start() { if (!timer) { timer = setInterval(() => tick().catch(() => {}), 60_000); timer.unref?.(); setTimeout(() => tick().catch(() => {}), 5_000).unref?.(); } }
  function stop() { clearInterval(timer); timer = null; }

  async function list() { return (await all()).map((c) => publicConnection(c, running)); }
  return { list, get, apiFor, tokensOf, resealTokens, oauthStart, oauthFinish, createSynthetic, createSimplefinConn, edit, remove, runService, tick, start, stop, google, fakeFor, fakeFinFor };
}
