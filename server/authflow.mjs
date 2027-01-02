/* ──────────────────────────────────────────────────────────────────────────
   Sign-in over HTTP (Sprint 06): the sign-in pages, the cookies, checking a
   request's session, confirming it's you before sensitive changes, and the
   /api/security/* routes for two-step sign-in, passkeys and sessions.
   The state itself lives in authcore.mjs; passkey checks in passkeys.mjs.

     GET  /login                       the password page (and "Use a passkey")
     POST /login                       password → a session, or the code step when two-step sign-in is on
     GET  /login/verify                the code step (needs the five-minute challenge cookie)
     POST /login/verify                an authenticator or recovery code → a session
     POST /login/passkey/options       { step } a passkey challenge (sign-in, or the second step)
     POST /login/passkey/verify        the passkey's answer → a session
     POST /logout                      ends this session (?forget=1 also clears this browser's copy)

     GET  /api/security/sessions                 every session, this one marked
     DELETE /api/security/sessions/:id?wipe=1    sign that session out (and clear its browser when it next connects)
     POST /api/security/sessions/others          sign out every other session
     PUT  /api/security/policy                   { lifetimeDays, idleHours }            confirm first
     POST /api/security/reauth                   { password, code }  confirming it's you (ten minutes)
     POST /api/security/reauth/passkey/options · /verify
     POST /api/security/2fa/start                → QR code and key for an authenticator    confirm first
     POST /api/security/2fa/confirm              { code } → turns it on; recovery codes, once
     POST /api/security/2fa/disable              { password, code }
     POST /api/security/recovery                 new recovery codes (the old ones stop)  confirm first
     POST /api/security/passkeys/options         register a passkey                      confirm first
     POST /api/security/passkeys/verify          { response, name }
     PUT  /api/security/passkeys/:id             { name }
     DELETE /api/security/passkeys/:id                                                   confirm first
     GET  /api/security/events?cursor&kind       the security log
     POST /api/security/legacy/close             stop accepting cookies from before this update
     PUT  /api/security/setup                    { codesSaved, sessionsReviewed, backupChecked } the guided checklist

   "Confirm first" means a 403 { reauth: true } unless this session signed in
   or confirmed it's you in the last ten minutes; the page asks and retries.
   ────────────────────────────────────────────────────────────────────────── */
import { readCookies } from "./auth.mjs";
import { clientIp, maskIp, deviceLabel, passwordProblem, REAUTH_MS } from "./authcore.mjs";
import { PasskeyError } from "./passkeys.mjs";
import { otpauthUri, groupKey } from "./totp.mjs";

export const SESSION = "ash_session", SESSION_HOST = "__Host-ash_session";
export const DEVICE = "ash_dev", DEVICE_HOST = "__Host-ash_dev";
export const CHALLENGE = "ash_mfa";
const YEAR_S = 400 * 86_400;

const isHttps = (req) => String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https" || !!req.socket?.encrypted;
/** A Set-Cookie value. On https the session and device cookies use the __Host- prefix (Secure, whole site, this host only). */
export function cookieFor(req, which, value, maxAge, { path = "/", sameSite = "Lax" } = {}) {
  const https = isHttps(req);
  const name = which === "session" ? (https ? SESSION_HOST : SESSION) : which === "device" ? (https ? DEVICE_HOST : DEVICE) : which;
  return `${name}=${encodeURIComponent(value)}; Path=${path}; HttpOnly; SameSite=${sameSite}; Max-Age=${maxAge}${https ? "; Secure" : ""}`;
}
const expire = (req, name, path = "/") => `${name}=; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=0${isHttps(req) ? "; Secure" : ""}`;
export const sessionCookieOf = (req) => { const c = readCookies(req.headers.cookie); return c[SESSION_HOST] || c[SESSION] || null; };
const deviceCookieOf = (req) => { const c = readCookies(req.headers.cookie); return c[DEVICE_HOST] || c[DEVICE] || null; };

/**
 * Is a state-changing request from another site? (Fetch metadata and Origin, OWASP's CSRF defence in depth;
 * the JSON-only rule for the API is the first layer.) Requests without these headers (apps, scripts) pass.
 */
export function crossSite(req, allowed = []) {
  const sfs = String(req.headers["sec-fetch-site"] || "");
  if (sfs && sfs !== "same-origin" && sfs !== "none") return true;
  const origin = req.headers.origin;
  if (origin === undefined) return false;
  if (origin === "null") return true;
  // the site's own configured address always counts (so a proxy that rewrites Host can't lock the owner out)
  if (allowed.includes(origin)) return false;
  const hosts = [req.headers["x-forwarded-host"], req.headers.host].map((h) => String(h || "").split(",")[0].trim()).filter(Boolean);
  try { return !hosts.includes(new URL(origin).host); } catch { return true; }
}

const appendCookie = (res, c) => {
  const prev = res.getHeader("set-cookie");
  res.setHeader("set-cookie", [...(Array.isArray(prev) ? prev : prev ? [prev] : []), c]);
};

export function createAuthFlow({ core, passkeys, notifier, origins = [], checkPassword, onPasswordOk = async () => {}, hasPassword, isOpen, legacyVerify, json, send, redirect, readText, readJson, now = () => Date.now() }) {
  const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : null);
  /** Before sign-in, bodies are small: a passkey answer is a few KB. */
  const readSmall = async (req) => { try { return JSON.parse(await readText(req, 64 * 1024)); } catch (e) { if (e.status === 413) throw e; return {}; } };

  /* ── which session is this? ── */
  /**
   * → { s } for a signed-in request, { open: true } when no password exists (local use), or null.
   * Upgrades a cookie from before this version (while that's allowed), sends Clear-Site-Data to a
   * browser whose session was signed out with "clear it", and records the visit.
   */
  async function authenticate(req, res) {
    if (isOpen()) return { open: true };
    const token = sessionCookieOf(req);
    if (!token) return null;
    await core.freshen?.(); // Sprint 12: a sign-out made by another worker counts here within two seconds
    const r = core.lookup(token);
    if (r?.s) { core.touch(r.s); return { s: r.s }; }
    if (r?.revoked) req.signedOutElsewhere = true; // Sprint 12: the page then clears private data kept on this device
    if (r?.revoked?.wipe && isHttps(req)) {
      res.setHeader("clear-site-data", '"cache", "storage"');
      await core.wiped(r.revoked);
      await core.log("session.cleared", { id: r.revoked.id.slice(0, 6) }, req);
      return null;
    }
    if (r?.legacy && core.legacyOpen() && legacyVerify(r.legacy)) {
      // a cookie from before this update: swapped for a session (no longer than it had left)
      const capAt = new Date(Number(r.legacy.split(".")[0])).toISOString();
      const { s, token: fresh } = await core.issue({ method: "legacy", req, capAt });
      const fresh2 = cookieFor(req, "session", fresh, Math.max(60, Math.floor((core.expiresAt(s) - now()) / 1000)));
      // on https the new cookie is __Host-ash_session, so the old-style one is removed; on plain http they share a name
      res.setHeader("set-cookie", isHttps(req) ? [fresh2, expire(req, SESSION)] : fresh2);
      await core.log("session.upgraded", { id: s.id.slice(0, 6) }, req);
      return { s };
    }
    return null;
  }

  /** Has this session signed in or confirmed it's you in the last ten minutes? If not, answers 403 { reauth } and returns false. */
  function recent(who, res) {
    if (who?.open || core.recent(who?.s)) return true;
    json(res, 403, { error: "Confirm it's you first.", reauth: true, mfa: core.mfaOn(), passkey: core.passkeys().length > 0 });
    return false;
  }

  /** A session for a finished sign-in: cookie first (so it's the first Set-Cookie), then the trusted-device cookie. */
  async function signIn(req, res, method, { dev } = {}) {
    const { s, token } = await core.issue({ method, req });
    const maxAge = Math.floor((core.expiresAt(s) - now()) / 1000);
    res.setHeader("set-cookie", [cookieFor(req, "session", token, maxAge), expire(req, CHALLENGE, "/login")]);
    const newDev = await core.trustDevice(dev);
    if (newDev) appendCookie(res, cookieFor(req, "device", newDev, YEAR_S));
    core.cleared({ ip: clientIp(req), dev });
    await core.log("login.ok", { method, id: s.id.slice(0, 6), newDevice: !!newDev }, req);
    if (newDev) notifier?.event("sec-new-signin", { device: deviceLabel(req.headers["user-agent"]), method, network: maskIp(clientIp(req)) });
    return s;
  }

  /* ── the public pages ── */
  async function handlePublic(req, res, path, method) {
    if (path === "/login" && method === "GET") {
      if (core.broken) return send(res, 503, loginPage({ error: BROKEN }), "text/html; charset=utf-8");
      return send(res, 200, loginPage({ passkey: core.passkeys().length > 0 }), "text/html; charset=utf-8");
    }
    if (path === "/login" && method === "POST") {
      if (crossSite(req, origins)) return send(res, 403, loginPage({ error: "That sign-in came from another site, so it was refused." }), "text/html; charset=utf-8");
      if (core.broken) return send(res, 503, loginPage({ error: BROKEN }), "text/html; charset=utf-8");
      const ip = clientIp(req), dev = core.deviceOf(deviceCookieOf(req));
      const g = core.gate({ ip, dev });
      if (g.blocked) return send(res, 429, loginPage({ error: `Too many tries. Wait ${mins(g.blocked)}${core.passkeys().length ? ", or use a passkey" : ""}.`, passkey: core.passkeys().length > 0 }), "text/html; charset=utf-8");
      const form = new URLSearchParams(await readText(req, 10_000));
      const given = form.get("password");
      if (!checkPassword(given)) {
        const n = core.fail({ ip, dev });
        await sleep(core.delayFor(n));
        await core.log("login.fail", { step: "password", tries: n }, req);
        if (core.gate({ ip, dev }).blocked) notifier?.event("login-burst", { ip: maskIp(ip), hour: new Date(now()).toISOString().slice(0, 13) });
        return send(res, 401, loginPage({ error: "That's not it.", passkey: core.passkeys().length > 0 }), "text/html; charset=utf-8");
      }
      await onPasswordOk(given);
      if (core.mfaOn()) {
        const c = core.openChallenge({ req, dev });
        res.setHeader("set-cookie", cookieFor(req, CHALLENGE, c, 300, { path: "/login", sameSite: "Strict" }));
        await core.log("login.password", { next: "code" }, req);
        return redirect(res, "/login/verify");
      }
      await signIn(req, res, "password", { dev });
      return redirect(res, "/");
    }
    if (path === "/login/verify" && method === "GET") {
      const ch = core.challengeOf(readCookies(req.headers.cookie)[CHALLENGE]);
      if (!ch) return redirect(res, "/login");
      return send(res, 200, codePage({ passkey: core.passkeys().length > 0 }), "text/html; charset=utf-8");
    }
    if (path === "/login/verify" && method === "POST") {
      if (crossSite(req, origins)) return send(res, 403, codePage({ error: "That came from another site, so it was refused." }), "text/html; charset=utf-8");
      const ch = core.challengeOf(readCookies(req.headers.cookie)[CHALLENGE]);
      if (!ch) return send(res, 401, loginPage({ error: "That step expired. Enter your password again." }), "text/html; charset=utf-8");
      if (core.codeGate()) return send(res, 429, codePage({ error: "Too many wrong codes recently. Wait a few minutes, or use a passkey.", passkey: core.passkeys().length > 0 }), "text/html; charset=utf-8");
      const form = new URLSearchParams(await readText(req, 2_000));
      const r = await core.verifySecond(form.get("code"));
      if (!r.ok) {
        ch.c.tries += 1;
        core.codeFail();
        await sleep(core.delayFor(ch.c.tries + 1));
        await core.log("login.fail", { step: "code", tries: ch.c.tries }, req);
        if (ch.c.tries >= 5) { core.closeChallenge(ch.id); res.setHeader("set-cookie", expire(req, CHALLENGE, "/login")); return send(res, 401, loginPage({ error: "Too many wrong codes. Enter your password again." }), "text/html; charset=utf-8"); }
        return send(res, 401, codePage({ error: r.why === "format" ? "Enter the 6-digit code, or a recovery code like abcde-fghij." : "That code didn't work. Codes change every 30 seconds, and each works once.", passkey: core.passkeys().length > 0 }), "text/html; charset=utf-8");
      }
      core.closeChallenge(ch.id);
      await signIn(req, res, r.method === "recovery" ? "password+recovery" : "password+totp", { dev: ch.c.dev });
      if (r.method === "recovery") {
        await core.log("recovery.used", { left: r.left }, req);
        notifier?.event("sec-recovery-used", { left: r.left });
      }
      return redirect(res, r.method === "recovery" ? "/#/security?recovery=used" : "/");
    }
    if (path === "/login/passkey/options" && method === "POST") {
      if (crossSite(req, origins)) return json(res, 403, { error: "Refused: another site" });
      if (core.broken) return json(res, 503, { error: BROKEN });
      const body = await readSmall(req);
      const step = body?.step === true;
      const ch = step ? core.challengeOf(readCookies(req.headers.cookie)[CHALLENGE]) : null;
      if (step && !ch) return json(res, 401, { error: "That step expired. Enter your password again." });
      try { return json(res, 200, await passkeys.authOptions({ req, purpose: step ? "step" : "login", bind: step ? ch.id : "" })); } catch (e) { return pkFail(res, e); }
    }
    if (path === "/login/passkey/verify" && method === "POST") {
      if (crossSite(req, origins)) return json(res, 403, { error: "Refused: another site" });
      if (core.broken) return json(res, 503, { error: BROKEN });
      const body = await readSmall(req);
      const step = body?.step === true;
      const ch = step ? core.challengeOf(readCookies(req.headers.cookie)[CHALLENGE]) : null;
      if (step && !ch) return json(res, 401, { error: "That step expired. Enter your password again." });
      const ip = clientIp(req), dev = core.deviceOf(deviceCookieOf(req));
      try {
        const pk = await passkeys.authVerify({ req, purpose: step ? "step" : "login", bind: step ? ch.id : "", response: body?.response });
        if (step) core.closeChallenge(ch.id);
        await signIn(req, res, step ? "password+passkey" : "passkey", { dev: step ? ch.c.dev : dev });
        await core.log("passkey.used", { name: pk.name }, req);
        return json(res, 200, { ok: true, redirect: "/" });
      } catch (e) {
        if (e instanceof PasskeyError) { core.fail({ ip, dev }); await core.log("login.fail", { step: "passkey", why: e.message.slice(0, 80) }, req); }
        return pkFail(res, e);
      }
    }
    if (path === "/logout" && method === "POST") {
      if (crossSite(req, origins)) return send(res, 403, "Refused: another site", "text/plain");
      const r = core.lookup(sessionCookieOf(req));
      if (r?.s) { await core.revoke(r.s.id, { by: "signed out" }); await core.log("logout", { id: r.s.id.slice(0, 6) }, req); }
      res.setHeader("set-cookie", isHttps(req) ? [expire(req, SESSION_HOST), expire(req, SESSION)] : expire(req, SESSION));
      if (new URL(req.url, "http://x").searchParams.get("forget") === "1" && isHttps(req)) res.setHeader("clear-site-data", '"cache", "storage"');
      return redirect(res, "/login");
    }
    return false;
  }

  /* ── /api/security/* (signed in) ── */
  async function handleApi(req, res, method, path, who) {
    const s = who?.s || null;
    if (path === "/api/security/fresh" && method === "GET") {
      // can this session do a sensitive thing right now? (the page asks before a download link)
      return json(res, 200, { recent: !!(who?.open || core.recent(s)), open: !!who?.open, mfa: core.mfaOn(), passkey: core.passkeys().length > 0, until: s?.reauthAt ? new Date(Date.parse(s.reauthAt) + REAUTH_MS).toISOString() : null });
    }
    if (path === "/api/security/sessions" && method === "GET") return json(res, 200, { sessions: core.list(s?.id), policy: core.policy() });
    const sm = path.match(/^\/api\/security\/sessions\/([\w-]{8,40})$/);
    if (sm && method === "DELETE") {
      const wipe = new URL(req.url, "http://x").searchParams.get("wipe") === "1";
      const ok = await core.revoke(sm[1], { wipe, by: "you" });
      if (!ok) return json(res, 404, { error: "That session isn't active" });
      await core.log("session.revoked", { id: sm[1].slice(0, 6), wipe, self: sm[1] === s?.id }, req);
      notifier?.event("sec-session-revoked", { wipe });
      return json(res, 200, { ok: true, self: sm[1] === s?.id });
    }
    if ((path === "/api/security/sessions/others" || path === "/api/sessions/revoke") && method === "POST") {
      const n = await core.revokeAll({ except: s?.id, by: "you" });
      await core.closeLegacy();
      await core.log("sessions.revoked", { count: n }, req);
      notifier?.event("sessions-revoked");
      return json(res, 200, { ok: true, count: n });
    }
    if (path === "/api/security/policy" && method === "PUT") {
      if (!recent(who, res)) return;
      const p = await core.setPolicy(await readJson(req));
      await core.log("policy.changed", p, req);
      return json(res, 200, { ok: true, policy: p });
    }
    if (path === "/api/security/reauth" && method === "POST") {
      if (who?.open) return json(res, 200, { ok: true });
      const ip = clientIp(req), dev = core.deviceOf(deviceCookieOf(req));
      const g = core.gate({ ip, dev });
      if (g.blocked) return json(res, 429, { error: `Too many tries. Wait ${mins(g.blocked)}.` });
      const b = await readJson(req);
      if (!checkPassword(b?.password)) {
        const n = core.fail({ ip, dev }); await sleep(core.delayFor(n));
        await core.log("reauth.fail", { step: "password" }, req);
        return json(res, 401, { error: "That's not your password.", field: "password" });
      }
      if (core.mfaOn()) {
        if (core.codeGate()) return json(res, 429, { error: "Too many wrong codes recently. Wait a few minutes, or use a passkey." });
        const r = await core.verifySecond(b?.code);
        if (!r.ok) { core.codeFail(); await core.log("reauth.fail", { step: "code" }, req); return json(res, 401, { error: "That code didn't work.", field: "code" }); }
        if (r.method === "recovery") { await core.log("recovery.used", { left: r.left }, req); notifier?.event("sec-recovery-used", { left: r.left }); }
      }
      await core.markReauth(s);
      await core.log("reauth.ok", { with: core.mfaOn() ? "password and code" : "password" }, req);
      return json(res, 200, { ok: true, until: new Date(now() + REAUTH_MS).toISOString() });
    }
    if (path === "/api/security/reauth/passkey/options" && method === "POST") {
      try { return json(res, 200, await passkeys.authOptions({ req, purpose: "reauth", bind: s?.id })); } catch (e) { return pkFail(res, e); }
    }
    if (path === "/api/security/reauth/passkey/verify" && method === "POST") {
      try {
        await passkeys.authVerify({ req, purpose: "reauth", bind: s?.id, response: (await readJson(req))?.response });
        await core.markReauth(s);
        await core.log("reauth.ok", { with: "passkey" }, req);
        return json(res, 200, { ok: true, until: new Date(now() + REAUTH_MS).toISOString() });
      } catch (e) { await core.log("reauth.fail", { step: "passkey" }, req); return pkFail(res, e); }
    }
    if (path === "/api/security/2fa/start" && method === "POST") {
      if (!s) return json(res, 409, { error: "Set a password first: two-step sign-in needs one." });
      if (!recent(who, res)) return;
      const secret = core.startEnroll(s.id);
      const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].replace(/:\d+$/, "");
      const uri = otpauthUri(secret, { issuer: "Ash HQ", account: host || "Ash HQ" });
      const { renderSVG } = await import("uqr");
      return json(res, 200, { qr: renderSVG(uri, { ecc: "M", border: 2 }), uri, key: groupKey(secret), replacing: core.mfaOn(), period: 30, digits: 6 });
    }
    if (path === "/api/security/2fa/confirm" && method === "POST") {
      if (!s) return json(res, 409, { error: "Set a password first." });
      const r = await core.confirmEnroll(s.id, (await readJson(req))?.code);
      if (r.error) { await core.log("mfa.fail", { step: "confirm" }, req); return json(res, r.status, { error: r.error }); }
      // this session just proved the new factor; sessions that only ever used the password end now
      await core.setMethod(s, "password+totp");
      const ended = await core.revokeAll({ except: s.id, by: "two-step sign-in", onlyWeak: true });
      await core.log(r.replaced ? "mfa.replaced" : "mfa.enabled", { endedSessions: ended }, req);
      notifier?.event(r.replaced ? "sec-2fa-replaced" : "sec-2fa-on", {});
      return json(res, 200, { ok: true, replaced: r.replaced, codes: r.codes, endedSessions: ended });
    }
    if (path === "/api/security/2fa/disable" && method === "POST") {
      if (!core.mfaOn()) return json(res, 200, { ok: true, already: true });
      const b = await readJson(req);
      const ip = clientIp(req), dev = core.deviceOf(deviceCookieOf(req));
      if (core.gate({ ip, dev }).blocked) return json(res, 429, { error: "Too many tries. Wait a few minutes." });
      if (!checkPassword(b?.password)) { core.fail({ ip, dev }); await core.log("mfa.fail", { step: "disable", why: "password" }, req); return json(res, 401, { error: "That's not your password.", field: "password" }); }
      const r = await core.verifySecond(b?.code);
      if (!r.ok) { core.codeFail(); await core.log("mfa.fail", { step: "disable", why: "code" }, req); return json(res, 401, { error: "That code didn't work.", field: "code" }); }
      await core.disableMfa();
      await core.log("mfa.disabled", {}, req);
      notifier?.event("sec-2fa-off", {});
      return json(res, 200, { ok: true });
    }
    if (path === "/api/security/recovery" && method === "POST") {
      if (!core.mfaOn()) return json(res, 409, { error: "Turn on two-step sign-in first." });
      if (!recent(who, res)) return;
      const codes = await core.newRecovery();
      await core.log("recovery.regenerated", {}, req);
      notifier?.event("sec-recovery-new", {});
      return json(res, 200, { ok: true, codes });
    }
    if (path === "/api/security/passkeys/options" && method === "POST") {
      if (!recent(who, res)) return;
      try { return json(res, 200, await passkeys.registerOptions({ req, bind: s?.id || "open" })); } catch (e) { return pkFail(res, e); }
    }
    if (path === "/api/security/passkeys/verify" && method === "POST") {
      if (!recent(who, res)) return;
      const b = await readJson(req);
      try {
        const pk = await passkeys.registerVerify({ req, bind: s?.id || "open", response: b?.response, name: b?.name });
        await core.log("passkey.added", { name: pk.name, synced: pk.backedUp }, req);
        notifier?.event("sec-passkey-added", { name: pk.name });
        return json(res, 200, { ok: true, passkey: { id: pk.id, name: pk.name, createdAt: pk.createdAt, synced: pk.backedUp } });
      } catch (e) { await core.log("passkey.fail", { step: "register", why: String(e.message).slice(0, 80) }, req); return pkFail(res, e); }
    }
    const pm = path.match(/^\/api\/security\/passkeys\/([\w-]{8,1400})$/);
    if (pm && method === "PUT") {
      const name = String((await readJson(req))?.name ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 40);
      if (!name) return json(res, 400, { error: "Give it a name" });
      const p = await core.updatePasskey(pm[1], { name });
      if (!p) return json(res, 404, { error: "No such passkey" });
      await core.log("passkey.renamed", { name }, req);
      return json(res, 200, { ok: true });
    }
    if (pm && method === "DELETE") {
      if (!recent(who, res)) return;
      const p = core.passkeys().find((x) => x.id === pm[1]);
      if (!p) return json(res, 404, { error: "No such passkey" });
      await core.removePasskey(pm[1]);
      await core.log("passkey.removed", { name: p.name }, req);
      notifier?.event("sec-passkey-removed", { name: p.name });
      return json(res, 200, { ok: true });
    }
    if (path === "/api/security/events" && method === "GET") {
      const u = new URL(req.url, "http://x");
      const kind = /^[a-z]{2,20}$/.test(u.searchParams.get("kind") || "") ? u.searchParams.get("kind") : undefined;
      return json(res, 200, await core.events({ cursor: u.searchParams.get("cursor") || undefined, kind }));
    }
    if (path === "/api/security/legacy/close" && method === "POST") {
      await core.closeLegacy();
      await core.log("legacy.closed", {}, req);
      return json(res, 200, { ok: true });
    }
    if (path === "/api/security/setup" && method === "PUT") {
      const b = await readJson(req);
      const at = new Date(now()).toISOString(), patch = {};
      for (const [k, f] of [["codesSaved", "codesSavedAt"], ["sessionsReviewed", "sessionsReviewedAt"], ["backupChecked", "backupCheckedAt"], ["financeReady", "financeReadyAt"]]) {
        if (b?.[k] === true) patch[f] = at; else if (b?.[k] === false) patch[f] = null;
      }
      return json(res, 200, { ok: true, setup: await core.setSetup(patch) });
    }
    return false;
  }

  function pkFail(res, e) {
    if (e instanceof PasskeyError) return json(res, e.status, { error: e.message });
    console.error("[passkeys]", e.message);
    return json(res, 500, { error: "Passkeys aren't available right now. Use your password." });
  }

  return { authenticate, recent, handlePublic, handleApi, signIn };
}

const mins = (ms) => { const m = Math.max(1, Math.ceil(ms / 60_000)); return `${m} minute${m === 1 ? "" : "s"}`; };
const BROKEN = "Ash HQ's security settings couldn't be read, so new sign-ins are paused. Devices already signed in keep working. If TOKEN_KEY was changed on Railway, put the previous value back. Otherwise see the recovery guide (SECURITY_RESET).";

/* ── the pages (no data in them; the passkey button is wired by /js/login.js) ── */
function shell(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#0B0C10">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title" content="Ash HQ">
<meta name="referrer" content="same-origin">
<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<title>${title} · Ash HQ</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400..700&family=Instrument+Serif&display=swap" rel="stylesheet">
<style>
  :root { color-scheme: dark; }
  body { margin: 0; min-height: 100vh; min-height: 100dvh; display: grid; place-items: center; color: #EEF0F4; padding: 16px; box-sizing: border-box;
    font: 400 14px/1.5 "Geist", ui-sans-serif, system-ui, sans-serif; -webkit-font-smoothing: antialiased;
    background: radial-gradient(70vmax 46vmax at 50% -12%, rgba(232,213,168,.16), transparent 70%), #0B0C10; }
  form, .panel { box-sizing: border-box; width: min(380px, 100%); border-radius: 22px; padding: 32px 28px 28px; animation: rise 520ms cubic-bezier(0.23, 1, 0.32, 1) both;
    background: #13151B; box-shadow: inset 0 0 0 1px rgba(236,240,248,.08), 0 40px 90px -40px rgba(0,0,0,.95); }
  @keyframes rise { from { opacity: 0; transform: translateY(12px) scale(.98); } }
  @media (prefers-reduced-motion: reduce) { form, .panel { animation: none; } }
  .mark { font: 700 14px "Geist", sans-serif; letter-spacing: .26em; margin: 0 0 18px; }
  .mark span { color: #E8D5A8; }
  h1 { font: 400 40px/1 "Instrument Serif", Georgia, serif; letter-spacing: -0.01em; margin: 0 0 10px; }
  .lede { color: #8A91A1; margin: 0 0 22px; }
  label { display: block; font-size: 12.5px; font-weight: 500; color: #8A91A1; margin-bottom: 6px; }
  input { width: 100%; box-sizing: border-box; padding: 13px 14px; border-radius: 12px; border: 0;
    background: #191C23; box-shadow: inset 0 0 0 1px rgba(236,240,248,.11); color: #EEF0F4; font: inherit; font-size: 16px; outline: 0; }
  input.code { font: 600 24px/1.2 ui-monospace, "SF Mono", Menlo, monospace; letter-spacing: .28em; text-align: center; }
  input:focus { box-shadow: inset 0 0 0 1px #E8D5A8, 0 0 0 3px rgba(232,213,168,.18); }
  button { margin-top: 16px; width: 100%; padding: 13px; border: 0; border-radius: 12px; cursor: pointer;
    background: #E8D5A8; color: #0D0F13; font: 650 15px "Geist", sans-serif; transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1), filter 160ms ease; }
  button.alt { background: transparent; color: #EEF0F4; box-shadow: inset 0 0 0 1px rgba(236,240,248,.16); }
  button[hidden] { display: none; }
  @media (hover: hover) and (pointer: fine) { button:hover { filter: brightness(1.06); } }
  button:active { transform: scale(0.97); }
  button:disabled { opacity: .6; cursor: default; }
  .or { display: flex; align-items: center; gap: 10px; color: #5E6576; font-size: 12px; margin: 18px 0 0; }
  .or::before, .or::after { content: ""; flex: 1; height: 1px; background: rgba(236,240,248,.09); }
  .err { color: #FF8A7A; font-weight: 600; margin: -6px 0 14px; }
  .note { color: #8A91A1; font-size: 12.5px; margin: 14px 0 0; }
  .note a { color: #E8D5A8; }
</style></head><body>${body}</body></html>`;
}

export function loginPage({ error = "", passkey = false } = {}) {
  return shell("Sign in", `<form method="post" action="/login" data-login>
  <p class="mark">ASH<span>/</span>HQ</p>
  <h1>Welcome back.</h1>
  ${error ? `<p class="err" role="alert">${escHtml(error)}</p>` : ""}
  <label for="pw">Password</label>
  <input id="pw" type="password" name="password" autocomplete="current-password" autofocus required>
  <button type="submit">Sign in</button>
  ${passkey ? `<p class="or">or</p><button type="button" class="alt" data-passkey hidden>Sign in with a passkey</button><p class="err" data-pk-err hidden></p>` : ""}
</form>${passkey ? `<script type="module" src="/js/login.js"></script>` : ""}`);
}

export function codePage({ error = "", passkey = false } = {}) {
  return shell("Two-step sign-in", `<form method="post" action="/login/verify" data-code>
  <p class="mark">ASH<span>/</span>HQ</p>
  <h1>One more step.</h1>
  <p class="lede">Enter the 6-digit code from your authenticator app.</p>
  ${error ? `<p class="err" role="alert">${escHtml(error)}</p>` : ""}
  <label for="code">Code</label>
  <input id="code" class="code" name="code" inputmode="numeric" autocomplete="one-time-code" autocapitalize="off" spellcheck="false" maxlength="14" autofocus required>
  <button type="submit">Continue</button>
  ${passkey ? `<button type="button" class="alt" data-passkey data-step hidden>Use a passkey instead</button><p class="err" data-pk-err hidden></p>` : ""}
  <p class="note">Lost your phone? Type one of your recovery codes in the box instead (like <b>abcde-fghij</b>). Each works once.</p>
  <p class="note"><a href="/login">Start again</a></p>
</form>${passkey ? `<script type="module" src="/js/login.js"></script>` : ""}`);
}

const escHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
