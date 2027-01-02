// Sprint 12 §2: Ecosystem Bridge interoperability with Specular's actual contract. Specular (Joshjdzn/ashspecular,
// branch claude/sprint-02-review-1798855454, commit 7f59551, src/ecosystem/) implements "specular-bridge/provisional-1":
// signed messages PUSHED to /bridge/v1/<sender>/inbound. Ash HQ translates rather than asking either side to rewrite.
// The double below re-implements Specular's inbound checks as its source states them (kill switch, credentials,
// ±300 s timestamp, single-use nonce, HMAC signature, strict envelope, scope, strict payload, duplicate message id,
// revision/tombstone rules). A run against Specular's REAL code on a scratch database is recorded separately
// (docs/ECOSYSTEM_COMPATIBILITY_REPORT.md); neither is a live production connection.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { signBridge, parseCredential, fromSpecular } from "../server/ecoadapt.mjs";
import { toSpecularWindows, planPush, specularEnvelope, extId, civil, PROVISIONAL } from "../js/hq/ecoadapt.js";
import { outboundItems } from "../js/hq/ecosystem.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir, n = 0;
before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-s12adapt-")); });
after(async () => { await rm(dir, { recursive: true, force: true }); });

/* ── a double of Specular's inbound handler (bridge.ts handleInbound at 7f59551) ── */
function specularDouble({ keyId, secret, scopes = ["in:availability"] }) {
  const sp = { live: true, active: true, keyId, secret, scopes, nonces: new Set(), records: new Map(), windows: new Map(), messages: [], onRequest: null, clock: () => Date.now() };
  const ID = /^[A-Za-z0-9._:-]+$/, DAY = /^\d{4}-\d{2}-\d{2}$/, HM = /^([01]\d|2[0-3]):[0-5]\d$/;
  const iso = (v) => typeof v === "string" && /T.*(Z|[+-]\d{2}:\d{2})$/.test(v) && !Number.isNaN(Date.parse(v));
  const sign = (s, method, path, ts, nonce, body) => createHmac("sha256", s).update(`${method.toUpperCase()}\n${path}\n${ts}\n${nonce}\n${createHash("sha256").update(body).digest("hex")}`).digest("hex");
  const res = (status, body) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => body });
  sp.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    if (sp.onRequest) await sp.onRequest(sp);
    if (!sp.live) return res(503, { ok: false, error: "the bridge is switched off" });
    const h = (k) => init.headers?.[k] ?? "";
    const body = init.body || "";
    if (!/^\/bridge\/v1\/ash-hq\/inbound$/.test(path)) return res(404, { ok: false, error: "unknown peer" });
    if (!sp.active) return res(403, { ok: false, error: "connection is disabled" });
    if (h("x-bridge-key") !== sp.keyId) return res(401, { ok: false, error: "invalid or revoked credentials" });
    const ts = h("x-bridge-timestamp");
    if (!/^\d{9,11}$/.test(ts) || Math.abs(sp.clock() / 1000 - Number(ts)) > 300) return res(401, { ok: false, error: "stale or missing timestamp" });
    if (!/^[A-Za-z0-9_-]{16,80}$/.test(h("x-bridge-nonce"))) return res(401, { ok: false, error: "missing nonce" });
    const exp = Buffer.from(sign(sp.secret, "POST", path, ts, h("x-bridge-nonce"), body)), given = Buffer.from(h("x-bridge-signature"));
    if (exp.length !== given.length || !timingSafeEqual(exp, given)) return res(401, { ok: false, error: "bad signature" });
    if (sp.nonces.has(h("x-bridge-nonce"))) return res(409, { ok: false, error: "replayed request" });
    sp.nonces.add(h("x-bridge-nonce"));
    let m; try { m = JSON.parse(body); } catch { return res(400, { ok: false, error: "not JSON" }); }
    const keys = ["protocol", "messageId", "kind", "occurredAt", "sentAt", "revision", "payload"];
    if (!m || Object.keys(m).some((k) => !keys.includes(k)) || m.protocol !== "specular-bridge/provisional-1" || typeof m.messageId !== "string" || !ID.test(m.messageId) || m.messageId.length > 120 || !iso(m.occurredAt) || !iso(m.sentAt) || !Number.isInteger(m.revision) || m.revision < 1) return res(400, { ok: false, error: "invalid envelope" });
    if (m.kind !== "availability.window") return res(422, { ok: false, error: `unsupported kind ${m.kind}` });
    if (!sp.scopes.includes("in:availability")) return res(403, { ok: false, error: "scope in:availability not granted" });
    const p = m.payload;
    const del = p && Object.keys(p).length === 2 && p.deleted === true && typeof p.externalId === "string";
    const okWin = p && !del && Object.keys(p).every((k) => ["externalId", "kind", "startsOn", "endsOn", "startTime", "endTime", "confidence"].includes(k)) && ID.test(p.externalId) && ["time_off", "unavailable", "working_hours"].includes(p.kind) && DAY.test(p.startsOn) && DAY.test(p.endsOn) && p.endsOn >= p.startsOn && (p.startTime === undefined || HM.test(p.startTime)) && (p.endTime === undefined || HM.test(p.endTime)) && ["confirmed", "tentative"].includes(p.confidence ?? "confirmed");
    if (!del && !okWin) return res(422, { ok: false, error: "invalid payload" });
    if (sp.messages.some((x) => x.id === m.messageId && x.status === "accepted")) return res(200, { ok: true, duplicate: true });
    const prior = sp.records.get(p.externalId);
    if (prior && prior.revision >= m.revision) { sp.messages.push({ id: m.messageId, status: "stale" }); return res(200, { ok: true, stale: true }); }
    if (del) sp.windows.delete(p.externalId); else sp.windows.set(p.externalId, { ...p });
    sp.records.set(p.externalId, { revision: m.revision, deleted: !!del });
    sp.messages.push({ id: m.messageId, status: "accepted" });
    return res(200, { ok: true });
  };
  return sp;
}

async function boot(sp) {
  const store = await openStore({ file: join(dir, `a${n++}.json`) });
  const server = await createApp({ store, root, password: "", secret: "a".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false, ecosystemFetch: (u, i) => sp.fetch(u, i) });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (m, p, b) => { if (b === undefined && m !== "GET") b = {}; const r = await fetch(base + p, { method: m, headers: b ? { "content-type": "application/json" } : {}, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
  await store.setMeta("notifySettings", { timeZone: "America/New_York" });
  return { store, server, call, base, close: () => server.shutdown() };
}
const day = (n0) => new Date(Date.now() + n0 * 86_400_000).toISOString().slice(0, 10);

/* ── the pure mapping ── */
test("Ash HQ's shared items become Specular availability windows (dates and New York times, nothing else)", () => {
  assert.deepEqual(toSpecularWindows("personal.vacation", "vac-tr1", { startDate: "2027-01-20", endDate: "2027-01-24" }), [{ externalId: "ash.vac.vac-tr1", payload: { externalId: "ash.vac.vac-tr1", kind: "time_off", startsOn: "2027-01-20", endsOn: "2027-01-24", confidence: "confirmed" } }]);
  assert.equal(toSpecularWindows("personal.travel", "away-1", { startDate: "2027-02-02", endDate: "2027-02-03", availability: "limited" })[0].payload.confidence, "tentative");
  assert.equal(toSpecularWindows("personal.unavailable", "off-1", { startDate: "2027-01-12", endDate: "2027-01-12" })[0].payload.kind, "unavailable");
  // 14:00–15:30 New York on 7 Jan (EST, UTC−5)
  const b = toSpecularWindows("personal.availability", "busy-ev1", { start: "2027-01-07T19:00:00.000Z", end: "2027-01-07T20:30:00.000Z" });
  assert.deepEqual(b.map((w) => [w.payload.startsOn, w.payload.startTime, w.payload.endTime]), [["2027-01-07", "14:00", "15:30"]]);
  // over midnight: one window per day
  const m = toSpecularWindows("personal.availability", "busy-ev2", { start: "2027-01-09T04:00:00.000Z", end: "2027-01-09T06:00:00.000Z" });
  assert.deepEqual(m.map((w) => [w.payload.startsOn, w.payload.startTime, w.payload.endTime]), [["2027-01-08", "23:00", "23:59"], ["2027-01-09", "00:00", "01:00"]]);
  // the daylight-saving change (14 Mar 2027, New York): 01:30 EST to 03:30 EDT is one hour
  const d = toSpecularWindows("personal.availability", "busy-dst", { start: "2027-03-14T06:30:00.000Z", end: "2027-03-14T07:30:00.000Z" });
  assert.deepEqual(d.map((w) => [w.payload.startTime, w.payload.endTime]), [["01:30", "03:30"]]);
  assert.equal(civil("2027-07-01T16:00:00Z", "America/New_York").time, "12:00", "summer time");
  // all day; junk; categories with no Specular equivalent
  assert.equal(toSpecularWindows("personal.availability", "busy-x", { start: "2027-01-10T05:00:00.000Z", end: "2027-01-12T05:00:00.000Z", allDay: true })[0].payload.endsOn, "2027-01-11");
  assert.deepEqual(toSpecularWindows("personal.vacation", "v", { startDate: "2027-01-05", endDate: "2027-01-01" }), []);
  assert.deepEqual(toSpecularWindows("personal.capacity", "c", { weekStart: "2027-01-04", availableMinutes: 600 }), []);
  // ids Specular accepts, stable, short even for long record ids
  const long = extId("personal.availability", "x".repeat(300) + "/ä", "2027-01-05");
  assert.match(long, /^[A-Za-z0-9._:-]+$/); assert.ok(long.length <= 120); assert.equal(long, extId("personal.availability", "x".repeat(300) + "/ä", "2027-01-05"));
});

test("the push plan: nothing twice, a change goes up a revision, a removal becomes a tombstone, exactly Specular's envelope", () => {
  const pub = [{ key: "personal.vacation|vac-1", category: "personal.vacation", recordId: "vac-1", rev: 1, deleted: false, payload: { startDate: "2027-01-20", endDate: "2027-01-24" } }];
  const p1 = planPush(pub, {});
  assert.equal(p1.length, 1);
  const pushed = { [p1[0].externalId]: { rev: 1, del: false, rid: "personal.vacation|vac-1" } };
  assert.deepEqual(planPush(pub, pushed), [], "already there");
  const p2 = planPush([{ ...pub[0], rev: 2, payload: { startDate: "2027-01-21", endDate: "2027-01-25" } }], pushed);
  assert.deepEqual([p2[0].revision, p2[0].payload.startsOn], [2, "2027-01-21"]);
  const p3 = planPush([], pushed);
  assert.deepEqual([p3[0].deleted, p3[0].revision], [true, 2], "a tombstone, newer than what Specular holds");
  const env = specularEnvelope(p3[0], Date.parse("2027-01-05T10:00:00Z"));
  assert.deepEqual(Object.keys(env).sort(), ["kind", "messageId", "occurredAt", "payload", "protocol", "revision", "sentAt"]);
  assert.deepEqual(env.payload, { externalId: p3[0].externalId, deleted: true });
  assert.equal(env.protocol, PROVISIONAL);
  assert.equal(specularEnvelope(p3[0], 1).messageId, env.messageId, "the same message has the same id (a retry is a duplicate there)");
});

test("the signature matches Specular's sign() for a known input; its printed credential parses", () => {
  const theirs = (s, m, p, t, nn, b) => createHmac("sha256", s).update(`${m.toUpperCase()}\n${p}\n${t}\n${nn}\n${createHash("sha256").update(b).digest("hex")}`).digest("hex");
  assert.equal(signBridge("secret-abc", "post", "/bridge/v1/ash-hq/inbound", "1800000000", "n0n0n0n0n0n0n0n0", "{}"), theirs("secret-abc", "POST", "/bridge/v1/ash-hq/inbound", "1800000000", "n0n0n0n0n0n0n0n0", "{}"));
  assert.deepEqual(parseCredential("spec_ashhq_0123456789ab:AbC-_123456789012345678901234567890123"), { keyId: "spec_ashhq_0123456789ab", secret: "AbC-_123456789012345678901234567890123" });
  assert.equal(parseCredential("not-a-credential"), null);
});

test("sharing fixes found by the interoperability run: vacations are shared; business trips mean limited availability", () => {
  const today = "2027-01-05";
  const trips = [{ id: "t1", purpose: "leisure", status: "booked", start: "2027-01-20", end: "2027-01-24" }, { id: "t2", purpose: "business", status: "booked", start: "2027-02-02", end: "2027-02-03" }];
  assert.deepEqual(outboundItems("personal.vacation", { trips, today }).map((x) => x.recordId), ["vac-t1"]);
  assert.deepEqual(outboundItems("personal.travel", { trips, today }).map((x) => x.payload.availability), ["none", "limited"]);
});

/* ── end to end, through the app, against the double ── */
async function connected(extra = {}) {
  const keyId = `spec_ashhq_${randomBytes(6).toString("hex")}`, secret = randomBytes(32).toString("base64url");
  const sp = specularDouble({ keyId, secret, ...extra });
  const a = await boot(sp);
  const at = new Date().toISOString();
  await a.call("PUT", "/api/items/trip/tr1", { id: "tr1", name: "Lisbon", purpose: "leisure", status: "booked", start: day(14), end: day(18), createdAt: at });
  await a.call("PUT", "/api/items/plan/pl1", { id: "pl1", scope: "day", date: day(6), off: "holiday", createdAt: at });
  await a.call("PUT", "/api/items/event/ev1", { id: "ev1", title: "Dentist", start: day(2), startTime: "14:00", endTime: "15:30", createdAt: at });
  assert.equal((await a.call("PUT", "/api/ecosystem/peers/specular-hq", { protocol: PROVISIONAL, url: "https://specular.mockpeer.dev", share: { "personal.vacation": true, "personal.unavailable": true, "personal.availability": true } })).status, 200);
  assert.equal((await a.call("POST", "/api/ecosystem/peers/specular-hq/key", { key: `${keyId}:${secret}` })).status, 200);
  return { a, sp, keyId, secret };
}

test("push: windows arrive, nothing twice, changes update, cancellations leave tombstones; no titles leave", async () => {
  const { a, sp } = await connected();
  try {
    const s1 = (await a.call("POST", "/api/ecosystem/sync")).body;
    assert.match(s1.explain.join(" "), /3 windows sent/);
    assert.equal(sp.windows.size, 3);
    assert.ok(!JSON.stringify([...sp.windows.values()]).includes("Dentist"));
    await a.call("POST", "/api/ecosystem/sync");
    assert.equal(sp.messages.length, 3, "nothing new, nothing sent");
    const ev = (await a.call("GET", "/api/state")).body.library.events.find((e) => e.id === "ev1");
    await a.call("PUT", "/api/items/event/ev1", { ...ev, status: "cancelled" });
    await a.call("PUT", "/api/items/trip/tr1", { id: "tr1", name: "Lisbon", purpose: "leisure", status: "booked", start: day(15), end: day(19) });
    await a.call("POST", "/api/ecosystem/sync");
    assert.equal(sp.windows.size, 2);
    assert.ok([...sp.records.values()].some((r) => r.deleted), "a tombstone for the cancelled block");
    assert.ok([...sp.windows.values()].some((w) => w.kind === "time_off" && w.startsOn === day(15)));
    const ov = (await a.call("GET", "/api/ecosystem")).body.peers["specular-hq"];
    assert.deepEqual([ov.protocol, ov.pushedLive], [PROVISIONAL, 2]);
  } finally { await a.close(); }
});

test("push: Specular's refusals are reported honestly and nothing is marked sent", async () => {
  const { a, sp } = await connected();
  try {
    sp.live = false;
    let s = (await a.call("POST", "/api/ecosystem/sync")).body;
    assert.match(JSON.stringify(s), /isn't accepting/);
    assert.equal(sp.windows.size, 0);
    sp.live = true; sp.scopes = [];
    s = (await a.call("POST", "/api/ecosystem/sync")).body;
    assert.match(JSON.stringify(s), /in:availability not granted/);
    sp.scopes = ["in:availability"]; sp.secret = "rotated-at-specular-000000000000000000";
    s = (await a.call("POST", "/api/ecosystem/sync")).body;
    assert.match(JSON.stringify(s), /refused the signature/);
    assert.equal(Object.keys((await a.store.getMeta("eco.pushed.specular-hq")) || {}).length, 0, "nothing was recorded as sent");
  } finally { await a.close(); }
});

test("push: a disconnect mid-run stops it after the current message", async () => {
  const { a, sp } = await connected();
  try {
    let calls = 0;
    sp.onRequest = async () => { if (++calls === 2) await a.call("DELETE", "/api/ecosystem/peers/specular-hq", {}); };
    await a.call("POST", "/api/ecosystem/sync");
    assert.ok(sp.messages.length <= 2, `stopped (${sp.messages.length} sent)`);
    // the answer to the message in flight may be noted afterwards, but only under the old connection's epoch
    const pm = await a.store.getMeta("eco.pushed.specular-hq");
    const peer = (await a.call("GET", "/api/ecosystem")).body.peers["specular-hq"];
    assert.ok(!pm || pm.epoch < (await a.store.getMeta("eco.peers"))["specular-hq"].epoch, "nothing recorded against the new epoch");
    assert.equal(peer.pushedLive, 0, "the page shows nothing sent for the connection as it is now");
  } finally { await a.close(); }
});

test("push: the contract check probes Specular without sending data", async () => {
  const { a, sp } = await connected();
  try {
    const v = (await a.call("POST", "/api/ecosystem/peers/specular-hq/verify")).body;
    const c = Object.fromEntries(v.checks.map((x) => [x.id, x.state]));
    assert.deepEqual([c.reach, c.authRequired, c.contract], ["pass", "pass", "pass"]);
    assert.equal(v.live, false, "a double is never reported as a live connection");
    assert.equal(sp.windows.size, 0, "nothing was sent by the check");
    const pv = (await a.call("GET", "/api/ecosystem/peers/specular-hq/push-preview")).body;
    assert.equal(pv.pending, 3, "the preview counts what the next sync would send, before any sync");
  } finally { await a.close(); }
});

/* ── receiving from Specular (ready for when it sends) ── */
test("receive: signed messages from Specular land as received records; replays, bad signatures and unchosen kinds are refused", async () => {
  const sp = specularDouble({ keyId: "x", secret: "y" });
  const a = await boot(sp);
  try {
    await a.call("PUT", "/api/ecosystem/peers/specular-hq", { protocol: PROVISIONAL, url: "https://specular.mockpeer.dev", receive: { "business.commitments": true, "business.alerts": true } });
    const iss = (await a.call("POST", "/api/ecosystem/peers/specular-hq/signing")).body;
    assert.match(iss.credential, /^ash_specularhq_[a-f0-9]{12}:/);
    const { keyId, secret } = parseCredential(iss.credential);
    const path = "/bridge/v1/specular-hq/inbound";
    const send = async (env, { nonce = randomBytes(18).toString("base64url"), ts = Math.floor(Date.now() / 1000), sec = secret } = {}) => {
      const body = JSON.stringify(env);
      const r = await fetch(a.base + path, { method: "POST", headers: { "content-type": "application/json", "x-bridge-key": keyId, "x-bridge-timestamp": String(ts), "x-bridge-nonce": nonce, "x-bridge-signature": signBridge(sec, "POST", path, String(ts), nonce, body) }, body });
      return { status: r.status, body: await r.json() };
    };
    const env = { protocol: PROVISIONAL, messageId: "out-0123456789abcdef", kind: "owner.deadlines", occurredAt: new Date().toISOString(), sentAt: new Date().toISOString(), revision: 3, payload: { days: [{ day: day(3), channel: "Main", videos: 2, late: false }], titles: "withheld (unreleased)" } };
    const nonce = randomBytes(18).toString("base64url");
    assert.deepEqual(await send(env, { nonce }), { status: 200, body: { ok: true } });
    const got = (await a.store.listItems("bridged")).filter((r) => !r.deleted);
    assert.deepEqual(got.map((r) => [r.category, r.payload.title]), [["business.commitments", "2 videos due · Main"]]);
    assert.equal((await send(env, { nonce })).status, 409, "the same request again: a replay");
    assert.deepEqual((await send({ ...env, messageId: "out-older" , revision: 2 })).body, { ok: true, stale: true }, "an older revision changes nothing");
    assert.equal((await send(env, { sec: "wrong-secret-wrong-secret-0000000000" })).status, 401);
    assert.equal((await send(env, { ts: Math.floor(Date.now() / 1000) - 900 })).status, 401, "fifteen minutes old");
    assert.equal((await send({ ...env, messageId: "out-vo", kind: "vo.workload", payload: { narrators: [{ ref: "person:1", open: 2, toReview: 1 }] } })).status, 403, "metrics weren't chosen");
    assert.equal((await send({ ...env, messageId: "out-fin", kind: "finance.summary", payload: { revenue: 1 } })).status, 422, "a kind Ash HQ doesn't read");
    assert.equal(fromSpecular({ kind: "alerts", occurredAt: new Date().toISOString(), payload: { publicationReviews: 3 } }, day(0)).items[0].payload.severity, "warning");
    await a.call("DELETE", "/api/ecosystem/peers/specular-hq", {});
    assert.equal((await send({ ...env, messageId: "out-after" })).status, 403, "after disconnect: refused");
  } finally { await a.close(); }
});
