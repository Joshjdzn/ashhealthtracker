// Sprint 06: sign-in security. Sessions on the server, two-step sign-in, recovery codes, passkeys,
// limits on guessing, confirming it's you, cross-site requests, and that the second step can't be
// skipped by any other route. Every test drives the real server over HTTP.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { sessions as legacySessions } from "../server/auth.mjs";
import { totp, unbase32, hotp, stepAt } from "../server/totp.mjs";
import { clientIp, maskIp, deviceLabel, passwordProblem } from "../server/authcore.mjs";
import { crossSite } from "../server/authflow.mjs";
import { softAuthenticator } from "./softauthn.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PW = "hunter2-long-enough";
const SECRET = "s".repeat(40);
let dir, store, server, base, T = Date.now();
const now = () => T;
const later = (ms) => { T += ms; };

async function boot(extra = {}) {
  const s = await createApp({ store, root, password: PW, secret: SECRET, tokenKey: "k".repeat(48), requireAuth: true, now, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, ...extra });
  await new Promise((r) => s.listen(0, r));
  return s;
}
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-s6-"));
  store = await openStore({ file: join(dir, "db.json") });
  server = await boot();
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await store.close(); await rm(dir, { recursive: true, force: true }); });

let ipN = 0;
const freshIp = () => `198.51.100.${(ipN += 1) % 250}`;
const form = (o) => new URLSearchParams(o).toString();
const cookiesOf = (res) => Object.fromEntries((res.headers.getSetCookie?.() || []).map((c) => c.split(";")[0].split("=")).map(([k, ...v]) => [k, v.join("=")]));
const jar = (o) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join("; ");
async function passwordStep(pw = PW, headers = {}) {
  return fetch(`${base}/login`, { method: "POST", redirect: "manual", body: form({ password: pw }), headers: { "content-type": "application/x-www-form-urlencoded", "x-real-ip": headers.ip || freshIp(), ...(headers.cookie ? { cookie: headers.cookie } : {}) } });
}
async function login(pw = PW) {
  const res = await passwordStep(pw);
  assert.equal(res.status, 303);
  const c = cookiesOf(res);
  assert.ok(c.ash_session, "a session cookie");
  return { cookie: `ash_session=${c.ash_session}`, dev: c.ash_dev };
}
const api = (path, { method = "GET", cookie, body, headers = {} } = {}) => fetch(`${base}${path}`, { method, redirect: "manual", headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
const j = async (r) => ({ status: r.status, body: await r.json().catch(() => null), res: r });

/* ── pure pieces ── */

test("helpers: the client address comes from Railway's X-Real-IP, else the nearest proxy hop; addresses are coarsened", () => {
  assert.equal(clientIp({ headers: { "x-real-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1" }, socket: {} }), "203.0.113.7");
  assert.equal(clientIp({ headers: { "x-forwarded-for": "6.6.6.6, 203.0.113.8" }, socket: {} }), "203.0.113.8", "the spoofable first entry is ignored");
  assert.equal(clientIp({ headers: {}, socket: { remoteAddress: "::1" } }), "::1");
  assert.equal(maskIp("203.0.113.77"), "203.0.113.x");
  assert.equal(maskIp("2001:db8:abcd:12::1"), "2001:db8:abcd::/48");
  assert.equal(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"), "Safari on iPhone");
  assert.equal(passwordProblem("short"), "Use at least 12 characters. A few unrelated words is easy to remember and hard to guess.");
  assert.match(passwordProblem("password1234"), /common/);
  assert.equal(passwordProblem("correct horse battery"), null);
});

test("cross-site detection: browser fetch metadata and Origin; apps without them pass", () => {
  const r = (h) => ({ headers: { host: "ash.example", ...h } });
  assert.equal(crossSite(r({})), false);
  assert.equal(crossSite(r({ "sec-fetch-site": "same-origin", origin: "https://ash.example" })), false);
  assert.equal(crossSite(r({ "sec-fetch-site": "cross-site" })), true);
  assert.equal(crossSite(r({ "sec-fetch-site": "same-site" })), true);
  assert.equal(crossSite(r({ origin: "https://evil.example" })), true);
  assert.equal(crossSite(r({ origin: "null" })), true);
  // behind a proxy that rewrites Host, the site's configured address still counts as its own
  assert.equal(crossSite({ headers: { host: "internal.svc", origin: "https://ash.example" } }, ["https://ash.example"]), false);
  assert.equal(crossSite({ headers: { host: "internal.svc", origin: "https://evil.example" } }, ["https://ash.example"]), true);
  assert.equal(crossSite({ headers: { host: "internal.svc", "x-forwarded-host": "ash.example", origin: "https://ash.example" } }), false);
});

/* ── sessions ── */

test("cookies from before this update keep working for a while, then stop", async () => {
  const s = await store.getMeta("auth");
  const old = legacySessions(SECRET).issue(s?.epoch ?? 0);
  const r = await api("/api/state", { cookie: `ash_session=${old}` });
  assert.equal(r.status, 200, "an owner signed in before the update stays signed in");
  const upgraded = cookiesOf(r).ash_session;
  assert.match(upgraded, /^s2\./, "and gets a server session");
  assert.equal((await api("/api/state", { cookie: `ash_session=${upgraded}` })).status, 200);
  later(15 * 86_400_000); // the 14-day window passes
  assert.equal((await api("/api/state", { cookie: `ash_session=${legacySessions(SECRET).issue(s?.epoch ?? 0)}` })).status, 401, "an old-style cookie made now (e.g. from a copied database) is refused");
});

test("a sign-in is a session on the server: listed, and signing out ends it for good", async () => {
  const { cookie } = await login();
  const list = await j(await api("/api/security/sessions", { cookie }));
  assert.equal(list.status, 200);
  const me = list.body.sessions.find((s) => s.current);
  assert.ok(me && me.state === "active" && me.method === "password");
  assert.match(me.network, /^198\.51\.100\.x$/, "the address is coarsened");
  const out = await fetch(`${base}/logout`, { method: "POST", redirect: "manual", headers: { cookie } });
  assert.equal(out.status, 303);
  assert.equal((await api("/api/state", { cookie })).status, 401, "the same cookie no longer works");
});

test("signing out one session from another is enforced by the server; 'clear it' wipes that browser on contact", async () => {
  const a = await login(), b = await login();
  const bid = (await j(await api("/api/security/sessions", { cookie: b.cookie }))).body.sessions.find((s) => s.current).id;
  assert.equal((await api(`/api/security/sessions/${bid}?wipe=1`, { method: "DELETE", cookie: a.cookie })).status, 200);
  const gone = await api("/api/state", { cookie: b.cookie, headers: { "x-forwarded-proto": "https" } });
  assert.equal(gone.status, 401);
  assert.equal(gone.headers.get("clear-site-data"), '"cache", "storage"', "that browser's copy is cleared");
  const again = await api("/api/state", { cookie: b.cookie, headers: { "x-forwarded-proto": "https" } });
  assert.equal(again.headers.get("clear-site-data"), null, "only once");
  assert.equal((await api("/api/state", { cookie: a.cookie })).status, 200, "the other device carries on");
});

test("sign out everywhere ends the others and gives this device a new cookie", async () => {
  const other = await login(), me = await login();
  const r = await api("/api/security/sessions/others", { method: "POST", cookie: me.cookie, body: {} });
  assert.equal(r.status, 200);
  const fresh = `ash_session=${cookiesOf(r).ash_session}`;
  assert.equal((await api("/api/state", { cookie: other.cookie })).status, 401);
  assert.equal((await api("/api/state", { cookie: me.cookie })).status, 401, "this device's old cookie is retired too (in case it was copied)");
  assert.equal((await api("/api/state", { cookie: fresh })).status, 200);
});

test("lifetime and inactivity limits end sessions on the server", async () => {
  const { cookie } = await login();
  // shorter rules apply to sessions that already exist
  assert.equal((await api("/api/security/policy", { method: "PUT", cookie, body: { lifetimeDays: 1, idleHours: 1 } })).status, 200);
  later(50 * 60_000);
  assert.equal((await api("/api/state", { cookie })).status, 200, "used within the hour");
  later(61 * 60_000);
  assert.equal((await api("/api/state", { cookie })).status, 401, "idle for over an hour");
  const c2 = (await login()).cookie;
  for (let i = 0; i < 27; i++) { later(55 * 60_000); await api("/api/state", { cookie: c2 }); }
  assert.equal((await api("/api/state", { cookie: c2 })).status, 401, "a day after sign-in, however active");
  const c3 = (await login()).cookie;
  assert.equal((await api("/api/security/policy", { method: "PUT", cookie: c3, body: { lifetimeDays: 30, idleHours: 336 } })).status, 200);
});

test("a forged session can't be made from a copy of the database: only a keyed fingerprint is stored", async () => {
  const { cookie } = await login();
  const raw = JSON.stringify(await store.getMeta("sessions"));
  const secret = cookie.split(".")[2];
  assert.ok(!raw.includes(secret), "the cookie's secret isn't stored");
  const s = (await store.getMeta("sessions")).at(-1);
  assert.equal((await api("/api/state", { cookie: `ash_session=s2.${s.id}.${"A".repeat(43)}` })).status, 401);
});

/* ── limits on guessing ── */

test("wrong passwords: a few per address, slower each time, a shared ceiling, and the owner's own device isn't locked out", async () => {
  const ip = freshIp();
  const { dev } = await login(); // this browser has signed in before: it carries a device cookie
  for (let i = 0; i < 5; i++) assert.equal((await passwordStep("nope", { ip })).status, 401);
  assert.equal((await passwordStep(PW, { ip })).status, 429, "that address waits, even with the right password");
  // spread across many addresses, the shared ceiling stops it
  let blocked = false;
  for (let i = 0; i < 25 && !blocked; i++) blocked = (await passwordStep("nope")).status === 429;
  assert.ok(blocked, "distributed guessing hits the ceiling");
  assert.equal((await passwordStep(PW)).status, 429, "new addresses wait too");
  // the owner's device (device cookie) still signs in
  const mine = await passwordStep(PW, { ip, cookie: `ash_dev=${dev}` });
  assert.equal(mine.status, 303, "a known device has its own allowance");
  later(16 * 60_000); // and nothing is permanent
  assert.equal((await passwordStep(PW)).status, 303);
});

/* ── confirming it's you ── */

test("sensitive actions need a recent sign-in; confirming with the password opens a ten-minute window", async () => {
  const { cookie } = await login();
  const made = await j(await api("/api/tokens", { method: "POST", cookie, body: { name: "Watch" } }));
  assert.equal(made.status, 200, "fresh sign-in: allowed");
  later(11 * 60_000);
  const reveal = await j(await api(`/api/tokens/${made.body.id}`, { cookie }));
  assert.equal(reveal.status, 403);
  assert.equal(reveal.body.reauth, true);
  for (const [path, method] of [["/api/backups/bk_x/download", "GET"], ["/api/docs/archive", "GET"], ["/api/import", "POST"], ["/api/days", "DELETE"], ["/api/security/2fa/start", "POST"], ["/api/security/passkeys/options", "POST"]]) {
    assert.equal((await api(path, { method, cookie, body: method === "POST" ? {} : undefined })).status, 403, `${method} ${path}`);
  }
  assert.equal((await api("/api/security/reauth", { method: "POST", cookie, body: { password: "wrong" } })).status, 401);
  assert.equal((await api("/api/security/reauth", { method: "POST", cookie, body: { password: PW } })).status, 200);
  assert.equal((await api(`/api/tokens/${made.body.id}`, { cookie })).status, 200);
  // widening what leaves the server is sensitive too; narrowing isn't
  later(11 * 60_000);
  const hq = (await j(await api("/api/state", { cookie }))).body.hq;
  assert.equal((await api("/api/hq", { method: "PUT", cookie, body: { ...hq, ai: { ...hq.ai, on: true } } })).status, 403);
  assert.equal((await api("/api/hq", { method: "PUT", cookie, body: { ...hq, overview: hq.overview } })).status, 200);
});

test("requests from another site are refused before anything runs", async () => {
  const { cookie } = await login();
  const evil = await api("/api/goals", { method: "PUT", cookie, body: {}, headers: { origin: "https://evil.example" } });
  assert.equal(evil.status, 403);
  assert.equal((await api("/api/goals", { method: "PUT", cookie, body: {}, headers: { "sec-fetch-site": "cross-site" } })).status, 403);
  assert.equal((await api("/api/security/sessions/others", { method: "POST", cookie, body: {}, headers: { "sec-fetch-site": "cross-site" } })).status, 403);
  const page = await fetch(`${base}/login`, { method: "POST", redirect: "manual", body: form({ password: PW }), headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://evil.example" } });
  assert.equal(page.status, 403, "sign-in too (no login CSRF)");
});

test("security headers on every response", async () => {
  const r = await fetch(`${base}/login`);
  for (const h of ["strict-transport-security", "permissions-policy", "cross-origin-opener-policy", "content-security-policy", "x-frame-options", "x-content-type-options", "referrer-policy"]) assert.ok(r.headers.get(h), h);
  assert.match(r.headers.get("content-security-policy"), /object-src 'none'/);
  assert.match(r.headers.get("permissions-policy"), /camera=\(\)/);
  assert.equal((await fetch(`${base}/js/login.js`)).status, 200, "the sign-in page's script is public");
  assert.equal((await fetch(`${base}/js/app.js`, { redirect: "manual" })).status, 303, "the app itself isn't: it sends you to sign in");
});

/* ── two-step sign-in ── */

let mfaSecret = null, recoveryCodes = null;
const code = () => totp(mfaSecret, T);

test("setting up an authenticator: verified before it's on, codes shown once, password-only devices signed out", async () => {
  const bystander = await login();
  const { cookie } = await login();
  const st = await j(await api("/api/security/2fa/start", { method: "POST", cookie, body: {} }));
  assert.equal(st.status, 200);
  assert.match(st.body.qr, /^<svg/);
  assert.match(st.body.uri, /^otpauth:\/\/totp\/Ash%20HQ/);
  assert.ok(!/@/.test(decodeURIComponent(st.body.uri)), "no email address in the authenticator entry");
  const secret = unbase32(st.body.key);
  assert.equal(secret.length, 20, "160-bit secret");
  // a wrong code doesn't turn it on
  const wrong = String((Number(totp(secret, T)) + 1) % 1e6).padStart(6, "0");
  assert.equal((await api("/api/security/2fa/confirm", { method: "POST", cookie, body: { code: wrong } })).status, 400);
  assert.equal((await j(await api("/api/security", { cookie }))).body.auth.mfa.on, false);
  const ok = await j(await api("/api/security/2fa/confirm", { method: "POST", cookie, body: { code: totp(secret, T) } }));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.codes.length, 10);
  assert.ok(ok.body.codes.every((c) => /^[a-z2-9]{5}-[a-z2-9]{5}$/.test(c)));
  assert.equal(new Set(ok.body.codes).size, 10);
  mfaSecret = secret; recoveryCodes = ok.body.codes;
  assert.equal((await api("/api/state", { cookie: bystander.cookie })).status, 401, "a session that only used the password ends");
  assert.equal((await api("/api/state", { cookie })).status, 200, "this one proved the code");
  const status = (await j(await api("/api/security", { cookie }))).body.auth;
  assert.equal(status.mfa.on, true);
  assert.equal(status.mfa.recoveryLeft, 10);
  // nothing secret is stored readably
  const raw = await readFile(join(dir, "db.json"), "utf8");
  assert.ok(!raw.includes(st.body.key.replace(/ /g, "")), "the authenticator secret isn't stored in the clear");
  for (const c of recoveryCodes) assert.ok(!raw.includes(c) && !raw.includes(c.replace("-", "")), "recovery codes are only hashes");
});

test("with two-step sign-in on, a correct password alone opens nothing", async () => {
  const res = await passwordStep(PW);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), "/login/verify");
  const c = cookiesOf(res);
  assert.equal(c.ash_session, undefined, "no session yet");
  assert.ok(c.ash_mfa, "only a five-minute challenge");
  // the challenge cookie is no key to anything else
  assert.equal((await api("/api/state", { cookie: `ash_mfa=${c.ash_mfa}` })).status, 401);
  assert.equal((await api("/api/security/sessions", { cookie: `ash_mfa=${c.ash_mfa}` })).status, 401);
  // nor is a cookie from before the update, or the Google Sheet's restore with the password
  assert.equal((await api("/api/state", { cookie: `ash_session=${legacySessions(SECRET).issue(0)}` })).status, 401);
  const r = await j(await api("/api/restore", { method: "POST", body: { password: PW, backup: { days: {} } } }));
  assert.equal(r.status, 401);
  assert.equal(r.body.needsCode, true);
});

async function codeStep(challenge, value) {
  return fetch(`${base}/login/verify`, { method: "POST", redirect: "manual", body: form({ code: value }), headers: { "content-type": "application/x-www-form-urlencoded", cookie: `ash_mfa=${challenge}` } });
}
const challenge = async () => cookiesOf(await passwordStep(PW)).ash_mfa;

test("the code step: a right code signs in; the same code can't be used twice; wrong codes are limited", async () => {
  later(30_000);
  const c = await challenge();
  const value = code();
  const ok = await codeStep(c, value);
  assert.equal(ok.status, 303);
  assert.ok(cookiesOf(ok).ash_session?.startsWith("s2."), "a session only now");
  assert.equal((await codeStep(c, code())).status, 401, "the challenge was used up");
  const c2 = await challenge();
  assert.equal((await codeStep(c2, value)).status, 401, "a replayed code is refused, even on a new challenge");
  later(30_000);
  const c3 = await challenge();
  for (let i = 0; i < 4; i++) assert.equal((await codeStep(c3, "000000")).status, 401);
  assert.equal((await codeStep(c3, "000000")).status, 401);
  assert.equal((await codeStep(c3, code())).status, 401, "five wrong codes close the challenge");
});

test("the challenge expires after five minutes", async () => {
  later(30_000);
  const c = await challenge();
  later(5 * 60_000 + 1000);
  assert.equal((await codeStep(c, code())).status, 401);
});

test("recovery codes: each works once, a made-up one doesn't", async () => {
  later(30_000);
  const ok = await codeStep(await challenge(), recoveryCodes[0].toUpperCase().replace("-", " "));
  assert.equal(ok.status, 303, "typed loosely is fine");
  assert.equal(ok.headers.get("location"), "/#/security?recovery=used");
  assert.equal((await codeStep(await challenge(), recoveryCodes[0])).status, 401, "used once already");
  assert.equal((await codeStep(await challenge(), "abcde-fghjk")).status, 401);
  const cookie = `ash_session=${cookiesOf(ok).ash_session}`;
  const st = (await j(await api("/api/security", { cookie }))).body.auth;
  assert.equal(st.mfa.recoveryLeft, 9);
  const log = (await j(await api("/api/security/events?kind=recovery", { cookie }))).body.events;
  assert.ok(log.some((e) => e.type === "recovery.used" && e.detail.left === 9));
});

async function mfaLogin() {
  later(30_000);
  const r = await codeStep(await challenge(), code());
  assert.equal(r.status, 303);
  return `ash_session=${cookiesOf(r).ash_session}`;
}

test("confirming it's you with two-step on needs the code too", async () => {
  const cookie = await mfaLogin();
  later(11 * 60_000);
  assert.equal((await api("/api/security/reauth", { method: "POST", cookie, body: { password: PW } })).status, 401, "password alone isn't enough");
  later(30_000);
  assert.equal((await api("/api/security/reauth", { method: "POST", cookie, body: { password: PW, code: code() } })).status, 200);
});

test("replacing the authenticator keeps the old one working until the new one is confirmed", async () => {
  const cookie = await mfaLogin();
  const st = await j(await api("/api/security/2fa/start", { method: "POST", cookie, body: {} }));
  assert.equal(st.body.replacing, true);
  const next = unbase32(st.body.key);
  later(30_000);
  // not confirmed yet: the old authenticator still signs in
  const c = await challenge();
  assert.equal((await codeStep(c, code())).status, 303);
  later(30_000);
  const ok = await j(await api("/api/security/2fa/confirm", { method: "POST", cookie, body: { code: totp(next, T) } }));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.replaced, true);
  assert.equal(ok.body.codes, null, "recovery codes stay the same");
  later(30_000);
  assert.equal((await codeStep(await challenge(), code())).status, 401, "the old authenticator stopped");
  mfaSecret = next;
  assert.equal((await codeStep(await challenge(), code())).status, 303);
});

test("turning two-step off needs the password and a current code", async () => {
  const cookie = await mfaLogin();
  assert.equal((await api("/api/security/2fa/disable", { method: "POST", cookie, body: { password: PW } })).status, 401);
  assert.equal((await api("/api/security/2fa/disable", { method: "POST", cookie, body: { password: "nope", code: code() } })).status, 401);
  later(30_000);
  assert.equal((await api("/api/security/2fa/disable", { method: "POST", cookie, body: { password: PW, code: code() } })).status, 200);
  assert.equal((await passwordStep(PW)).headers.get("location"), "/", "the password signs in alone again");
});

/* ── the security log ── */

test("the security log records what happened, never a password or a code", async () => {
  const { cookie } = await login();
  const ev = [];
  let cursor = "";
  do {
    const page = (await j(await api(`/api/security/events?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { cookie }))).body;
    ev.push(...page.events);
    cursor = page.next;
  } while (cursor);
  const types = new Set(ev.map((e) => e.type));
  for (const t of ["login.ok", "login.fail", "logout", "session.revoked", "sessions.revoked", "mfa.enabled", "mfa.replaced", "mfa.disabled", "recovery.used", "reauth.ok", "reauth.fail", "policy.changed", "token.created"]) assert.ok(types.has(t), t);
  const raw = await readFile(join(dir, "db.json"), "utf8") + await readFile(join(dir, "db.json.ext.json"), "utf8").catch(() => "");
  assert.ok(!raw.includes(PW), "never the password");
  assert.ok(!raw.includes(recoveryCodes[1]), "never a recovery code");
  assert.ok(!/login\.ok/.test(await readFile(join(dir, "db.json.ext.json"), "utf8").catch(() => "")), "the log itself is sealed");
});

/* ── tampering and recovery ── */

test("security settings edited in the database are refused, and SECURITY_RESET is the way back", async () => {
  const { cookie } = await login();
  const sec = await store.getMeta("security");
  await store.setMeta("security", { ...sec, box: sec.box.slice(0, -6) + (sec.box.endsWith("AAAAAA") ? "BBBBBB" : "AAAAAA") });
  const s2 = await boot();
  const b2 = `http://127.0.0.1:${s2.address().port}`;
  const r = await fetch(`${b2}/login`, { method: "POST", redirect: "manual", body: form({ password: PW }), headers: { "content-type": "application/x-www-form-urlencoded" } });
  assert.equal(r.status, 503, "new sign-ins pause rather than trust edited settings");
  assert.equal((await fetch(`${b2}/api/state`, { headers: { cookie } })).status, 200, "devices already signed in keep working");
  s2.close();
  const s3 = await boot({ securityReset: "2027-01-05" });
  const b3 = `http://127.0.0.1:${s3.address().port}`;
  const r3 = await fetch(`${b3}/login`, { method: "POST", redirect: "manual", body: form({ password: PW }), headers: { "content-type": "application/x-www-form-urlencoded" } });
  assert.equal(r3.status, 303, "after SECURITY_RESET the password signs in");
  assert.equal((await fetch(`${b3}/api/state`, { headers: { cookie } })).status, 401, "and every old session ended");
  s3.close();
  // applied once per value: a restart with the variable still set changes nothing
  const fresh = `ash_session=${cookiesOf(r3).ash_session}`;
  const s4 = await boot({ securityReset: "2027-01-05" });
  assert.equal((await fetch(`http://127.0.0.1:${s4.address().port}/api/state`, { headers: { cookie: fresh } })).status, 200);
  s4.close();
});

/* ── passkeys ── */

test("passkeys: register (after confirming it's you), sign in with Face ID-style verification, and every check bites", async () => {
  const { cookie } = await login();
  const origin = base;
  const key = softAuthenticator();
  const opts = await j(await api("/api/security/passkeys/options", { method: "POST", cookie, body: {} }));
  assert.equal(opts.status, 200);
  assert.equal(opts.body.authenticatorSelection.userVerification, "required");
  assert.equal(opts.body.authenticatorSelection.residentKey, "required");
  // the wrong site can't register
  const bad = await j(await api("/api/security/passkeys/verify", { method: "POST", cookie, body: { response: key.create(opts.body, { origin: "https://evil.example" }), name: "x" } }));
  assert.equal(bad.status, 400);
  const opts2 = (await j(await api("/api/security/passkeys/options", { method: "POST", cookie, body: {} }))).body;
  const reg = await j(await api("/api/security/passkeys/verify", { method: "POST", cookie, body: { response: key.create(opts2, { origin }), name: "Test phone" } }));
  assert.equal(reg.status, 200, JSON.stringify(reg.body));
  assert.equal(reg.body.passkey.name, "Test phone");
  // the same registration answer again: its challenge was used up
  assert.equal((await api("/api/security/passkeys/verify", { method: "POST", cookie, body: { response: key.create(opts2, { origin }), name: "again" } })).status, 410);

  const start = async () => (await j(await fetch(`${base}/login/passkey/options`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }))).body;
  const finish = (response) => fetch(`${base}/login/passkey/verify`, { method: "POST", redirect: "manual", headers: { "content-type": "application/json" }, body: JSON.stringify({ response }) });

  const o1 = await start();
  assert.deepEqual(o1.allowCredentials, [], "the sign-in page doesn't list passkeys");
  const answer = key.get(o1, { origin });
  const signed = await finish(answer);
  assert.equal(signed.status, 200);
  const pkCookie = `ash_session=${cookiesOf(signed).ash_session}`;
  assert.equal((await api("/api/state", { cookie: pkCookie })).status, 200);
  assert.equal((await j(await api("/api/security/sessions", { cookie: pkCookie }))).body.sessions.find((s) => s.current).method, "passkey");

  assert.equal((await finish(answer)).status, 410, "a replayed answer finds no challenge");
  assert.equal((await finish(key.get(await start(), { origin: "https://evil.example" }))).status, 401, "another site's answer is refused");
  assert.equal((await finish(key.get(await start(), { origin, uv: false }))).status, 401, "a tap without face, fingerprint or PIN isn't enough");
  assert.equal((await finish(key.get(await start(), { origin, count: 1 }))).status, 401, "a counter going backwards (a copied key) is refused");
  const o2 = await start();
  later(3 * 60_000 + 1000);
  assert.equal((await finish(key.get(o2, { origin, count: 50 }))).status, 410, "challenges expire");
  assert.equal((await finish(key.get(await start(), { origin, challenge: "bWFkZS11cA" }))).status, 410, "a made-up challenge is refused");

  // the passkey is the second step after a password when two-step is on (set it up again quickly)
  const s = await j(await api("/api/security/2fa/start", { method: "POST", cookie: pkCookie, body: {} }));
  const sec = unbase32(s.body.key);
  assert.equal((await api("/api/security/2fa/confirm", { method: "POST", cookie: pkCookie, body: { code: totp(sec, T) } })).status, 200);
  mfaSecret = sec;
  const ch = cookiesOf(await passwordStep(PW)).ash_mfa;
  const so = (await j(await fetch(`${base}/login/passkey/options`, { method: "POST", headers: { "content-type": "application/json", cookie: `ash_mfa=${ch}` }, body: JSON.stringify({ step: true }) }))).body;
  assert.equal(so.allowCredentials.length, 1);
  const st = await fetch(`${base}/login/passkey/verify`, { method: "POST", headers: { "content-type": "application/json", cookie: `ash_mfa=${ch}` }, body: JSON.stringify({ step: true, response: key.get(so, { origin, count: 60 }) }) });
  assert.equal(st.status, 200);
  const stepCookie = `ash_session=${cookiesOf(st).ash_session}`;
  assert.equal((await j(await api("/api/security/sessions", { cookie: stepCookie }))).body.sessions.find((x) => x.current).method, "password+passkey");

  // removing it needs confirmation, and then it can't sign in
  const pkId = (await j(await api("/api/security", { cookie: stepCookie }))).body.auth.passkeys[0].id;
  later(11 * 60_000);
  assert.equal((await api(`/api/security/passkeys/${pkId}`, { method: "DELETE", cookie: stepCookie })).status, 403);
  const ro = (await j(await api("/api/security/reauth/passkey/options", { method: "POST", cookie: stepCookie, body: {} }))).body;
  assert.equal((await api("/api/security/reauth/passkey/verify", { method: "POST", cookie: stepCookie, body: { response: key.get(ro, { origin, count: 70 }) } })).status, 200, "a passkey can confirm it's you");
  assert.equal((await api(`/api/security/passkeys/${pkId}`, { method: "DELETE", cookie: stepCookie })).status, 200);
  assert.equal((await fetch(`${base}/login/passkey/options`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 409, "no passkeys left");
});

test("the security settings and session list hold no secrets in the clear", async () => {
  const raw = await readFile(join(dir, "db.json"), "utf8");
  const m = JSON.parse(raw).meta;
  assert.ok(m.security.box.startsWith("d1."), "sealed");
  // The box is base64url ciphertext, which can spell "mfa" by chance (a random failure before Sprint 10). What the
  // check means is unchanged: the box holds no readable JSON (base64url has no quotes, braces or colons), and
  // nothing outside the box names the secrets.
  const { box, ...rest } = m.security;
  assert.match(box, /^d1\.[A-Za-z0-9_-]+$/, "nothing readable inside the box");
  assert.ok(!/mfa|recovery|passkeys/.test(JSON.stringify(rest)), "nothing readable beside it");
  assert.ok(m.sessions.every((s) => /^[0-9a-f]{64}$/.test(s.h)), "sessions keep a keyed fingerprint only");
});

test("an older password hash is upgraded to the stronger settings at the next correct sign-in", async () => {
  const { scryptSync, randomBytes } = await import("node:crypto");
  const salt = randomBytes(16);
  const auth = await store.getMeta("auth");
  await store.setMeta("auth", { ...auth, salt: salt.toString("hex"), hash: scryptSync("an older password here", salt, 32).toString("hex"), N: undefined, r: undefined, p: undefined });
  const s2 = await boot();
  const b2 = `http://127.0.0.1:${s2.address().port}`;
  // two-step is on at this point: the password step is enough to trigger the upgrade
  const r = await fetch(`${b2}/login`, { method: "POST", redirect: "manual", body: form({ password: "an older password here" }), headers: { "content-type": "application/x-www-form-urlencoded" } });
  assert.equal(r.status, 303);
  const after2 = await store.getMeta("auth");
  assert.equal(after2.p, 5);
  assert.notEqual(after2.hash, auth.hash);
  s2.close();
});

test("TOTP matches the published test vectors (RFC 6238, RFC 4226)", () => {
  const s = Buffer.from("12345678901234567890");
  assert.equal(totp(s, 59_000, { digits: 8 }), "94287082");
  assert.equal(totp(s, 1111111109_000, { digits: 8 }), "07081804");
  assert.equal(totp(s, 2000000000_000, { digits: 8 }), "69279037");
  assert.deepEqual([0, 1, 2, 9].map((i) => hotp(s, i)), ["755224", "287082", "359152", "520489"]);
  assert.equal(stepAt(59_000), 1);
});

/* ── secrets at rest and request limits ── */

test("upload tokens, backup links and lookup keys are sealed in the database and still work after a restart", async () => {
  const cookie = await mfaLogin(); // two-step sign-in is on again at this point
  const tok = await j(await api("/api/tokens", { method: "POST", cookie, body: { name: "Phone" } }));
  const link = await j(await api("/api/backup-links", { method: "POST", cookie, body: { name: "Sheet" } }));
  assert.equal((await api("/api/food-apis", { method: "PUT", cookie, body: { anthropicKey: "sk-ant-test-0123456789abcdef" } })).status, 200);
  const raw = await readFile(join(dir, "db.json"), "utf8");
  assert.ok(!raw.includes(tok.body.token), "the upload token isn't stored readably");
  assert.ok(!raw.includes(link.body.token), "nor the backup link");
  assert.ok(!raw.includes("sk-ant-test-0123456789abcdef"), "nor the API key");
  const s2 = await boot();
  const b2 = `http://127.0.0.1:${s2.address().port}`;
  const up = await fetch(`${b2}/api/ingest`, { method: "POST", headers: { authorization: `Bearer ${tok.body.token}`, "content-type": "application/json" }, body: JSON.stringify({ data: { metrics: [] } }) });
  assert.equal(up.status, 200, "the phone's token still works");
  assert.equal((await fetch(`${b2}/api/ingest`, { method: "POST", headers: { authorization: "Bearer ahx_wrong", "content-type": "application/json" }, body: "{}" })).status, 401);
  const st = await (await fetch(`${b2}/api/settings`, { headers: { cookie } })).json().catch(() => null);
  s2.close();
  assert.ok(st === null || st.food?.anthropic?.set !== false);
});

test("before sign-in, request bodies stay small", async () => {
  const big = JSON.stringify({ response: { id: "x", pad: "y".repeat(200_000) } });
  // the server stops reading (413, or it simply closes the connection): either way the body isn't held in memory
  const refused = (p) => p.then((r) => r.status === 413, () => true);
  assert.ok(await refused(fetch(`${base}/login/passkey/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: big })));
  assert.ok(await refused(fetch(`${base}/login`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: `password=${"z".repeat(20_000)}` })));
  assert.equal((await fetch(`${base}/login`)).status, 200, "and keeps serving");
});
