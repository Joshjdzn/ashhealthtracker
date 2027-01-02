/* ──────────────────────────────────────────────────────────────────────────
   Sign-in state (Sprint 06): sessions kept on the server, two-step sign-in,
   passkeys, trusted devices, the sign-in limiter and the security log.

   Sessions. A sign-in creates a session record on the server; the browser
   holds only "s2.<id>.<secret>". The server keeps a keyed fingerprint of the
   secret (HMAC with a key derived from TOKEN_KEY), never the secret, so a
   copy of the database can't be turned into a working cookie. Every request
   checks the record: signed out, expired (a fixed lifetime from sign-in) or
   idle too long means signed out, decided here and not in the page.

   Older cookies. Before this version a cookie was a signed "expiry.epoch"
   value. So nobody is signed out by the update, an older cookie still works
   for a short time (LEGACY_DAYS) and is swapped for a session on first use.
   It stops working at once when two-step sign-in is switched on, when every
   other device is signed out, or when the owner ends the window.

   Two-step sign-in. Off until the owner sets it up. Then a correct password
   only opens a five-minute challenge: a separate cookie good for nothing but
   the code page. A session exists only after the second step (an
   authenticator code, a recovery code or a passkey), so a password alone
   never reaches the data, through any route.

   The security settings (the authenticator secret, recovery code hashes,
   passkeys, session rules) are one record sealed by the vault (AES-GCM with
   its own key). Editing it in the database breaks the seal: sign-in then
   refuses rather than trusting it, and SECURITY_RESET (Railway) is the way
   back. The password stays where it always was (meta "auth"), as a scrypt
   hash.

   Limits on guessing. Wrong passwords are counted per trusted device, per
   network address and across everyone. A device that has signed in before
   carries a device cookie and is limited on its own, so someone guessing
   from elsewhere can't lock the owner out of their own phone. Other
   addresses get a few tries, slower each time, and a shared ceiling.
   Everything resets after the window: there's no permanent lockout.
   ────────────────────────────────────────────────────────────────────────── */
import { randomBytes } from "node:crypto";
import * as T from "./totp.mjs";

export const DEFAULT_POLICY = { lifetimeDays: 30, idleHours: 336 };
export const LIFETIMES = [1, 7, 14, 30, 60, 90];
export const IDLES = [1, 8, 24, 72, 168, 336, 720];
export const REAUTH_MS = 10 * 60_000;
export const LEGACY_DAYS = 14;
export const CHALLENGE_MS = 5 * 60_000;
export const CODE_TRIES = 5;
const DAY = 86_400_000, HOUR = 3_600_000;
const WINDOW = 15 * 60_000;
const LIMITS = { device: 5, ip: 5, global: 20, codes: 15 };
const MAX_SESSIONS = 100, MAX_DEVICES = 20;
const LOG_KEEP_DAYS = 400, LOG_MAX = 2000;

/* ── small helpers ─────────────────────────────────────────────────────── */

/** A short label for a browser, from its user agent. Only the label is kept, never the whole string. */
export function deviceLabel(ua = "") {
  const s = String(ua);
  const os = /iPhone/.test(s) ? "iPhone" : /iPad/.test(s) ? "iPad" : /Android/.test(s) ? "Android" : /Mac OS X|Macintosh/.test(s) ? "Mac" : /Windows/.test(s) ? "Windows" : /CrOS/.test(s) ? "Chromebook" : /Linux/.test(s) ? "Linux" : "";
  const br = /Edg\//.test(s) ? "Edge" : /SamsungBrowser/.test(s) ? "Samsung Internet" : /Firefox\/|FxiOS/.test(s) ? "Firefox" : /CriOS|Chrome\//.test(s) ? "Chrome" : /Safari\//.test(s) ? "Safari" : /auto.?export/i.test(s) ? "Health Auto Export" : /HeadlessChrome|Playwright/i.test(s) ? "Automated browser" : "";
  return [br, os].filter(Boolean).join(" on ") || "Unknown browser";
}
/** The network address, coarsened: IPv4 to its /24, IPv6 to its /48. Approximate, never proof of who or where. */
export function maskIp(ip = "") {
  const s = String(ip).replace(/^::ffff:/, "").trim();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return s.split(".").slice(0, 3).join(".") + ".x";
  if (s.includes(":")) return s.split(":").slice(0, 3).join(":") + "::/48";
  return s ? "unknown" : "";
}
/** The client's address. Railway's edge sets X-Real-IP (and replaces any copy the caller sent); otherwise
 *  the last X-Forwarded-For hop (added by the nearest proxy), otherwise the connection itself. */
export function clientIp(req) {
  const real = String(req.headers["x-real-ip"] || "").trim();
  if (real) return real;
  const xff = String(req.headers["x-forwarded-for"] || "").split(",").map((x) => x.trim()).filter(Boolean);
  return xff.at(-1) || req.socket?.remoteAddress || "";
}

const COMMON = new Set(["password", "password1", "password12", "password123", "password1234", "123456789012", "qwertyuiop12", "iloveyou1234", "letmein12345", "welcome12345", "adminadmin12", "changeme1234", "ashhq1234567", "ashhealth123", "abcdefghijkl", "111111111111", "000000000000", "qwerty123456", "passw0rd1234", "1q2w3e4r5t6y"]);
/** Why a new password isn't good enough, or null. Long beats complicated (NIST SP 800-63B). */
export function passwordProblem(pw) {
  const s = String(pw ?? "");
  if (s.length < 12) return "Use at least 12 characters. A few unrelated words is easy to remember and hard to guess.";
  if (s.length > 256) return "That's longer than 256 characters";
  if (/^(.)\1+$/.test(s)) return "That's one character repeated";
  if (COMMON.has(s.toLowerCase())) return "That's one of the most common passwords";
  return null;
}

/* ── the core ───────────────────────────────────────────────────────────── */

export function createAuthCore({ store, vault, now = () => Date.now(), onEvent = () => {} }) {
  const secBox = vault.domain("security"); // the sealed security settings
  const sessKey = vault.domain("sessions"); // session and device fingerprints
  const state = {
    sec: null, broken: false, sessions: [], devices: [],
    pendingEnroll: new Map(), // session id → { secret, at }
    challenges: new Map(), // challenge id → { h, exp, tries, ip, ua, dev }
    seenFlush: null,
  };

  const blank = () => ({ v: 1, mfa: { on: false }, passkeys: [], webauthnUser: null, policy: { ...DEFAULT_POLICY }, legacy: { until: new Date(now() + LEGACY_DAYS * DAY).toISOString(), closedAt: null }, setup: {} });

  async function load() {
    const raw = await store.getMeta("security");
    if (raw == null) {
      state.sec = blank();
      await saveSec();
    } else {
      try {
        const r = secBox.openInfo(raw?.box, "config");
        state.sec = { ...blank(), ...r.value, policy: { ...DEFAULT_POLICY, ...(r.value?.policy || {}) } };
        if (r.older) await saveSec(); // re-sealed with TOKEN_KEY
      } catch {
        state.broken = true; // edited in the database, or the key changed: refuse rather than trust it
        state.sec = null;
      }
    }
    state.sessions = Array.isArray(await store.getMeta("sessions")) ? await store.getMeta("sessions") : [];
    state.devices = Array.isArray(await store.getMeta("authDevices")) ? await store.getMeta("authDevices") : [];
    return api;
  }
  async function saveSec() {
    if (!state.sec) return;
    await store.setMeta("security", { box: secBox.seal(state.sec, "config"), keyId: secBox.keyId, at: new Date(now()).toISOString() });
  }
  /**
   * Sprint 12: sessions are written as a merge with what's stored (one atomic read-modify-write), never as this
   * process's copy over the top: a sign-out made by another worker can't be undone by this one noting "last seen",
   * and sessions another worker created aren't dropped. What's stored then flows back into memory (absorb).
   */
  async function saveSessions() {
    if (!store.updateMeta) return store.setMeta("sessions", state.sessions.map(stripLocal));
    const r = await store.updateMeta("sessions", (cur) => pruneList(mergeSessions(Array.isArray(cur) ? cur : [], state.sessions.map(stripLocal)), now()));
    absorb(r.value);
  }
  const saveDevices = async () => {
    if (!store.updateMeta) return store.setMeta("authDevices", state.devices);
    const r = await store.updateMeta("authDevices", (cur) => {
      const byId = new Map((Array.isArray(cur) ? cur : []).map((d) => [d.id, d]));
      for (const d of state.devices) { const o = byId.get(d.id); byId.set(d.id, o ? { ...o, ...d, lastAt: [o.lastAt, d.lastAt].sort().at(-1) } : d); }
      return [...byId.values()].slice(-MAX_DEVICES);
    });
    state.devices = Array.isArray(r.value) ? r.value : state.devices;
  };
  /** Fold the stored sessions into memory, in place (requests part-way keep their objects). */
  function absorb(stored) {
    if (!Array.isArray(stored)) return;
    const mine = new Map(state.sessions.map((x) => [x.id, x]));
    const next = [];
    for (const st of stored) {
      const m = mine.get(st.id);
      if (m) { const keepP = m._p; Object.assign(m, mergeOne(st, stripLocal(m))); if (keepP) m._p = keepP; next.push(m); } else next.push({ ...st });
    }
    state.sessions = next;
  }
  let freshAt = 0;
  /** Sprint 12: re-read sessions (at most every two seconds) so a sign-out on another worker is honoured here too. */
  async function freshen() {
    const t = now();
    if (t - freshAt < 2000 && t >= freshAt) return;
    freshAt = t;
    try { absorb(await store.getMeta("sessions")); } catch { /* keep what's in memory */ }
  }

  /** SECURITY_RESET on Railway: two-step sign-in off, recovery codes and passkeys removed, every session ended. */
  async function reset(reason = "SECURITY_RESET") {
    state.sec = { ...blank(), legacy: { until: null, closedAt: new Date(now()).toISOString() } };
    state.broken = false;
    await saveSec();
    // Sprint 12: every session is ended in the stored list itself (one atomic step), not just forgotten in this
    // process's memory, so no worker's later merge can bring one back
    const at = new Date(now()).toISOString();
    if (store.updateMeta) {
      const r = await store.updateMeta("sessions", (cur) => (Array.isArray(cur) ? cur : []).map((x) => (x.revokedAt ? x : { ...x, revokedAt: at, endedBy: reason })));
      state.sessions = [];
      absorb(r.value);
      for (const x of state.sessions) if (!x.revokedAt) Object.assign(x, { revokedAt: at, endedBy: reason });
    } else { state.sessions = []; await saveSessions(); }
    await log("security.reset", { reason });
  }

  /* ── policy ── */
  const policy = () => state.sec?.policy || DEFAULT_POLICY;
  async function setPolicy(p) {
    const lifetimeDays = LIFETIMES.includes(Number(p?.lifetimeDays)) ? Number(p.lifetimeDays) : policy().lifetimeDays;
    const idleHours = IDLES.includes(Number(p?.idleHours)) ? Number(p.idleHours) : policy().idleHours;
    state.sec.policy = { lifetimeDays, idleHours };
    await saveSec();
    return state.sec.policy;
  }

  /* ── sessions ── */
  const expiresAt = (s) => {
    const p = policy();
    return Math.min(Date.parse(s.createdAt) + p.lifetimeDays * DAY, Date.parse(s.lastSeenAt) + p.idleHours * HOUR, s.capAt ? Date.parse(s.capAt) : Infinity);
  };
  const alive = (s) => !!s && !s.revokedAt && now() < expiresAt(s);
  const fp = (secret) => sessKey.mac(`s|${secret}`);

  async function issue({ method, req, capAt = null }) {
    const id = randomBytes(12).toString("base64url"), secret = randomBytes(32).toString("base64url");
    const at = new Date(now()).toISOString();
    const s = { id, h: fp(secret), createdAt: at, lastSeenAt: at, reauthAt: at, method, ua: deviceLabel(req?.headers?.["user-agent"]), ip: maskIp(clientIp(req || { headers: {} })), ...(capAt ? { capAt } : {}) };
    state.sessions.push(s);
    prune();
    await saveSessions();
    return { s, token: `s2.${id}.${secret}` };
  }
  /** A cookie value → { s } (a live session), { revoked } (one signed out from elsewhere, maybe to be wiped), { legacy } or null. */
  function lookup(token) {
    const t = String(token || "");
    if (t.startsWith("s2.")) {
      const [, id, secret] = t.split(".");
      const s = state.sessions.find((x) => x.id === id);
      if (!s || !secret || !sessKey.macMatches(`s|${secret}`, s.h)) return null;
      if (s.revokedAt) return { revoked: s };
      return alive(s) ? { s } : null;
    }
    return t.split(".").length === 3 ? { legacy: t } : null;
  }
  const legacyOpen = () => !!state.sec && !state.sec.mfa?.on && !state.sec.legacy?.closedAt && !!state.sec.legacy?.until && now() < Date.parse(state.sec.legacy.until);
  /** Last seen, written at most every five minutes per session (and on sign-in and sign-out). */
  function touch(s) {
    const t = now();
    if (t - Date.parse(s.lastSeenAt) < 60_000) return;
    const persisted = s._p || Date.parse(s.lastSeenAt);
    s.lastSeenAt = new Date(t).toISOString();
    if (t - persisted > 5 * 60_000) {
      s._p = t;
      clearTimeout(state.seenFlush);
      state.seenFlush = setTimeout(() => { state.seenFlush = null; saveSessions().catch(() => {}); }, 1500);
      state.seenFlush.unref?.();
    }
  }
  /** Sprint 12: write a pending "last seen" now (on shutdown), so nothing is written after the store closes. */
  async function flushPending() {
    if (!state.seenFlush) return;
    clearTimeout(state.seenFlush);
    state.seenFlush = null;
    await saveSessions().catch(() => {});
  }
  async function revoke(id, { wipe = false, by = "you" } = {}) {
    const s = state.sessions.find((x) => x.id === id);
    if (!s || s.revokedAt) return false;
    s.revokedAt = new Date(now()).toISOString();
    s.endedBy = by;
    if (wipe) s.wipe = true;
    await saveSessions();
    return true;
  }
  async function revokeAll({ except = null, by = "you", onlyWeak = false } = {}) {
    let n = 0;
    for (const s of state.sessions) {
      if (s.revokedAt || s.id === except || (onlyWeak && strong(s))) continue;
      s.revokedAt = new Date(now()).toISOString(); s.endedBy = by; n += 1;
    }
    await saveSessions();
    return n;
  }
  const strong = (s) => /totp|recovery|passkey/.test(s.method || "");
  /** The wipe was delivered (Clear-Site-Data sent): don't send it again. */
  async function wiped(s) { s.wipe = false; s.wipedAt = new Date(now()).toISOString(); await saveSessions(); }
  function prune() { state.sessions = pruneList(state.sessions, now()); }
  function pruneList(list, t) {
    return list.filter((s) => {
      if (s.wipe) return t < expiresAt({ ...s, revokedAt: null }) + 30 * DAY; // still waiting to clear that browser
      const ended = s.revokedAt ? Date.parse(s.revokedAt) : expiresAt(s);
      return t - ended < 30 * DAY; // ended ones stay listed for a month ("signed out 3 days ago")
    }).slice(-MAX_SESSIONS);
  }
  function list(currentId) {
    prune();
    return state.sessions.slice().reverse().map((s) => ({
      id: s.id, current: s.id === currentId, method: s.method, device: s.ua, network: s.ip,
      createdAt: s.createdAt, lastSeenAt: s.lastSeenAt, expiresAt: new Date(expiresAt(s)).toISOString(),
      state: s.revokedAt ? "signed-out" : alive(s) ? "active" : "expired", endedAt: s.revokedAt || null, endedBy: s.endedBy || null,
      wipe: !!s.wipe, wipedAt: s.wipedAt || null,
    }));
  }
  /** A new secret for this session (the old cookie stops working): after "sign out everywhere" or a password change. */
  async function rotate(s) {
    const secret = randomBytes(32).toString("base64url");
    s.h = fp(secret);
    s.reauthAt = s.secAt = stampAfter(s.secAt || s.createdAt, now());
    await saveSessions();
    return `s2.${s.id}.${secret}`;
  }
  async function markReauth(s) { s.reauthAt = new Date(now()).toISOString(); await saveSessions(); }
  const recent = (s) => !!s?.reauthAt && now() - Date.parse(s.reauthAt) < REAUTH_MS;
  async function setMethod(s, method) { s.method = method; s.reauthAt = s.secAt = stampAfter(s.secAt || s.createdAt, now()); await saveSessions(); }

  /* ── trusted devices (only for the guessing limits: a device cookie alone grants nothing) ── */
  function deviceOf(cookie) {
    const [id, secret] = String(cookie || "").split(".");
    const d = id && secret && state.devices.find((x) => x.id === id);
    return d && sessKey.macMatches(`d|${secret}`, d.h) ? d.id : null;
  }
  async function trustDevice(existing) {
    const at = new Date(now()).toISOString();
    if (existing) { const d = state.devices.find((x) => x.id === existing); if (d) { d.lastAt = at; await saveDevices(); return null; } }
    const id = randomBytes(9).toString("base64url"), secret = randomBytes(24).toString("base64url");
    state.devices.push({ id, h: sessKey.mac(`d|${secret}`), createdAt: at, lastAt: at });
    state.devices = state.devices.slice(-MAX_DEVICES);
    await saveDevices();
    return `${id}.${secret}`;
  }

  /* ── guessing limits ── */
  const tally = { device: new Map(), ip: new Map(), global: [], codes: [] };
  const live = (m, k) => { const f = m.get(k); if (f && f.reset < now()) { m.delete(k); return null; } return f; };
  const recentList = (arr) => { const t = now() - WINDOW; while (arr.length && arr[0] < t) arr.shift(); return arr; };
  /** → { blocked: ms until it lifts (0 if not), fails } for a password attempt. */
  function gate({ ip, dev }) {
    if (dev) { const f = live(tally.device, dev); return { blocked: f && f.n >= LIMITS.device ? f.reset - now() : 0, fails: f?.n || 0 }; }
    const f = live(tally.ip, ip);
    if (f && f.n >= LIMITS.ip) return { blocked: f.reset - now(), fails: f.n };
    const g = recentList(tally.global);
    if (g.length >= LIMITS.global) return { blocked: g[0] + WINDOW - now(), fails: f?.n || 0, global: true };
    return { blocked: 0, fails: f?.n || 0 };
  }
  function fail({ ip, dev }) {
    const bump = (m, k) => { const f = live(m, k); if (f) f.n += 1; else m.set(k, { n: 1, reset: now() + WINDOW }); if (m.size > 2000) for (const [x] of m) live(m, x); return m.get(k).n; };
    const n = dev ? bump(tally.device, dev) : bump(tally.ip, ip);
    if (!dev) tally.global.push(now());
    return n;
  }
  function cleared({ ip, dev }) { if (dev) tally.device.delete(dev); if (ip) tally.ip.delete(ip); }
  /** How long a wrong answer waits before it's answered: nothing for the first two, then doubling, at most two seconds. */
  const delayFor = (n) => (n <= 2 ? 0 : Math.min(2000, 250 * 2 ** (n - 3)));
  const codeGate = () => recentList(tally.codes).length >= LIMITS.codes;
  const codeFail = () => tally.codes.push(now());

  /* ── the two-step challenge ── */
  function openChallenge({ req, dev }) {
    const id = randomBytes(12).toString("base64url"), secret = randomBytes(24).toString("base64url");
    for (const [k, c] of state.challenges) if (c.exp < now()) state.challenges.delete(k);
    if (state.challenges.size > 50) state.challenges.delete(state.challenges.keys().next().value);
    state.challenges.set(id, { h: sessKey.mac(`c|${secret}`), exp: now() + CHALLENGE_MS, tries: 0, ip: clientIp(req), ua: req.headers["user-agent"] || "", dev: dev || null });
    return `${id}.${secret}`;
  }
  function challengeOf(cookie) {
    const [id, secret] = String(cookie || "").split(".");
    const c = id && secret && state.challenges.get(id);
    if (!c || c.exp < now() || !sessKey.macMatches(`c|${secret}`, c.h)) return null;
    return { id, c };
  }
  const closeChallenge = (id) => state.challenges.delete(id);

  /* ── two-step sign-in ── */
  const mfaOn = () => !!state.sec?.mfa?.on;
  function startEnroll(sessionId) {
    const secret = T.newTotpSecret();
    state.pendingEnroll.set(sessionId, { secret, at: now() });
    for (const [k, p] of state.pendingEnroll) if (now() - p.at > 15 * 60_000) state.pendingEnroll.delete(k);
    return secret;
  }
  /** Confirm the code from the new authenticator. Turns two-step sign-in on (or replaces the old secret). → recovery codes, shown once. */
  async function confirmEnroll(sessionId, code) {
    const p = state.pendingEnroll.get(sessionId);
    if (!p || now() - p.at > 15 * 60_000) return { error: "That setup expired. Start again.", status: 410 };
    const step = T.verifyTotp(p.secret, code, { now: now() });
    if (step === null) return { error: "That code didn't match. Check the time on your phone is set automatically, then try the newest code.", status: 400 };
    state.pendingEnroll.delete(sessionId);
    const replacing = mfaOn();
    const codes = replacing && state.sec.mfa.recovery?.some((r) => !r.usedAt) ? null : T.newRecoveryCodes();
    state.sec.mfa = {
      on: true, secret: p.secret.toString("base64url"), lastStep: step, enabledAt: replacing ? state.sec.mfa.enabledAt : new Date(now()).toISOString(), replacedAt: replacing ? new Date(now()).toISOString() : null,
      recovery: codes ? codes.map(T.hashRecovery) : state.sec.mfa.recovery, recoveryAt: codes ? new Date(now()).toISOString() : state.sec.mfa.recoveryAt,
    };
    state.sec.legacy = { ...state.sec.legacy, closedAt: state.sec.legacy?.closedAt || new Date(now()).toISOString() };
    await saveSec();
    return { ok: true, replaced: replacing, codes };
  }
  /** A second step: an authenticator code or a recovery code. → { ok, method, left } or { ok: false }. */
  async function verifySecond(code) {
    const m = state.sec?.mfa;
    if (!m?.on) return { ok: false };
    const given = String(code ?? "").trim();
    if (/^\d[\d\s]{5,8}$/.test(given)) {
      const step = T.verifyTotp(Buffer.from(m.secret, "base64url"), given, { now: now(), after: m.lastStep ?? -1 });
      if (step === null) return { ok: false, why: "code" };
      m.lastStep = step;
      await saveSec();
      return { ok: true, method: "totp" };
    }
    if (T.looksLikeRecovery(given)) {
      const i = T.matchRecovery(m.recovery, given);
      if (i === -1) return { ok: false, why: "recovery" };
      m.recovery[i].usedAt = new Date(now()).toISOString();
      await saveSec();
      return { ok: true, method: "recovery", left: m.recovery.filter((r) => !r.usedAt).length };
    }
    return { ok: false, why: "format" };
  }
  async function disableMfa() {
    state.sec.mfa = { on: false, disabledAt: new Date(now()).toISOString() };
    await saveSec();
  }
  async function newRecovery() {
    const codes = T.newRecoveryCodes();
    state.sec.mfa.recovery = codes.map(T.hashRecovery);
    state.sec.mfa.recoveryAt = new Date(now()).toISOString();
    state.sec.setup = { ...state.sec.setup, codesSavedAt: null };
    await saveSec();
    return codes;
  }

  /* ── passkeys (the ceremony is in passkeys.mjs; this keeps the list) ── */
  const passkeys = () => state.sec?.passkeys || [];
  async function webauthnUser() {
    if (!state.sec.webauthnUser) { state.sec.webauthnUser = randomBytes(16).toString("base64url"); await saveSec(); }
    return state.sec.webauthnUser;
  }
  async function addPasskey(pk) { state.sec.passkeys = [...passkeys().filter((x) => x.id !== pk.id), pk].slice(-20); await saveSec(); }
  async function updatePasskey(id, patch) { const p = passkeys().find((x) => x.id === id); if (!p) return null; Object.assign(p, patch); await saveSec(); return p; }
  async function removePasskey(id) { const before = passkeys().length; state.sec.passkeys = passkeys().filter((x) => x.id !== id); await saveSec(); return before !== state.sec.passkeys.length; }

  /* ── setup checklist and the older-cookie window ── */
  async function setSetup(patch) { state.sec.setup = { ...state.sec.setup, ...patch }; await saveSec(); return state.sec.setup; }
  async function closeLegacy() { state.sec.legacy = { ...state.sec.legacy, closedAt: new Date(now()).toISOString() }; await saveSec(); }

  /* ── the security log (sealed: "seclog", see sealext.mjs) ── */
  async function log(type, detail = {}, req = null) {
    const at = new Date(now()).toISOString();
    const row = { at, type, ...(req ? { device: deviceLabel(req.headers?.["user-agent"]), network: maskIp(clientIp(req)) } : {}), detail };
    try {
      await store.extPut("seclog", [{ id: `e${Date.parse(at).toString(36)}${randomBytes(3).toString("hex")}`, sort: at, tags: [`t:${type.split(".")[0]}`], search: "", data: row }]);
      if (Math.random() < 0.05) await trimLog();
    } catch (e) { console.error("[security] couldn't record an event:", e.message); }
    try { onEvent(type, detail, row); } catch { /* notifications are best effort */ }
  }
  async function trimLog() {
    const old = await store.extIds("seclog", { until: new Date(now() - LOG_KEEP_DAYS * DAY).toISOString() });
    if (old.length) await store.extDelete("seclog", old.map((x) => x.id));
    const all = await store.extIds("seclog");
    if (all.length > LOG_MAX) await store.extDelete("seclog", all.sort((a, b) => String(a.sort).localeCompare(String(b.sort))).slice(0, all.length - LOG_MAX).map((x) => x.id));
  }
  async function events({ cursor, limit = 30, kind } = {}) {
    const r = await store.extList("seclog", { cursor, limit: Math.min(100, limit), ...(kind ? { tags: [`t:${kind}`] } : {}) });
    return { events: r.rows.map((x) => x.data), next: r.next };
  }

  /** The state the Privacy & security page shows: facts only, never a secret. */
  function status() {
    const m = state.sec?.mfa || {};
    return {
      broken: state.broken,
      mfa: { on: !!m.on, enabledAt: m.enabledAt || null, replacedAt: m.replacedAt || null, recoveryLeft: m.on ? (m.recovery || []).filter((r) => !r.usedAt).length : 0, recoveryTotal: m.on ? (m.recovery || []).length : 0, recoveryAt: m.recoveryAt || null },
      passkeys: passkeys().map((p) => ({ id: p.id, name: p.name, createdAt: p.createdAt, lastUsedAt: p.lastUsedAt || null, synced: !!p.backedUp, type: p.deviceType || null })),
      policy: policy(), choices: { lifetimes: LIFETIMES, idles: IDLES },
      legacy: { open: legacyOpen(), until: state.sec?.legacy?.until || null, closedAt: state.sec?.legacy?.closedAt || null },
      setup: state.sec?.setup || {},
      reauthMinutes: REAUTH_MS / 60_000,
    };
  }

  const api = {
    load, reset, status, policy, setPolicy,
    issue, lookup, touch, rotate, revoke, revokeAll, wiped, list, alive, expiresAt, markReauth, recent, setMethod, legacyOpen, closeLegacy, freshen, flushPending,
    deviceOf, trustDevice, gate, fail, cleared, delayFor, codeGate, codeFail,
    openChallenge, challengeOf, closeChallenge,
    mfaOn, startEnroll, confirmEnroll, verifySecond, disableMfa, newRecovery,
    passkeys, webauthnUser, addPasskey, updatePasskey, removePasskey,
    setSetup, log, events,
    get broken() { return state.broken; },
    get sec() { return state.sec; },
    get sessions() { return state.sessions; },
  };
  return api;
}


/* ── Sprint 12: merging session lists from several workers ─────────────── */
/** Drop fields that only make sense in one process's memory. */
export const stripLocal = (s) => { const { _p, ...rest } = s || {}; return rest; };
const later = (a, b) => (!a ? b || null : !b ? a : a > b ? a : b);
/** A timestamp strictly after prev (so a rotation always reads as newer). */
export const stampAfter = (prev, at) => { const p = prev ? Date.parse(prev) : NaN; return new Date(Number.isFinite(p) && p >= at ? p + 1 : at).toISOString(); };
/**
 * One session as two workers know it → the merged truth. A sign-out is never undone (the earliest revocation
 * stands); the secret and method come from whichever side changed them last (secAt); activity times take the later;
 * a wipe that was delivered stays delivered.
 */
export function mergeOne(a, b) {
  const out = { ...a, ...b };
  const rv = [a.revokedAt, b.revokedAt].filter(Boolean).sort()[0] || null;
  if (rv) { out.revokedAt = rv; out.endedBy = a.revokedAt === rv ? a.endedBy : b.endedBy; } else { delete out.revokedAt; delete out.endedBy; }
  out.lastSeenAt = later(a.lastSeenAt, b.lastSeenAt);
  out.reauthAt = later(a.reauthAt, b.reauthAt);
  const sa = a.secAt || a.createdAt || "", sb = b.secAt || b.createdAt || "";
  const src = sb > sa ? b : a;
  out.h = src.h; out.method = src.method;
  if (src.secAt) out.secAt = src.secAt; else delete out.secAt;
  const wipedAt = a.wipedAt || b.wipedAt || null;
  if (wipedAt) { out.wipedAt = wipedAt; out.wipe = false; } else if (a.wipe || b.wipe) out.wipe = true;
  return out;
}
/** stored + local → merged list (sessions only one side knows are kept). */
export function mergeSessions(stored, local) {
  const byId = new Map(stored.filter((x) => x && x.id).map((x) => [x.id, x]));
  for (const l of local) { if (!l?.id) continue; const st = byId.get(l.id); byId.set(l.id, st ? mergeOne(st, l) : l); }
  return [...byId.values()];
}
