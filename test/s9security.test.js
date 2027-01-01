// Sprint 09 security regressions, with real sign-in: letting Autopilot act by itself needs a recent sign-in (turning
// it off doesn't); the automation and notification routes need a session and refuse other sites; a forged duplicate
// pair can't be applied; the offline page's script is the only new file served without signing in and holds no data;
// the engine's run history is encrypted with the other sealed collections.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp, exposureWidened } from "../server/app.mjs";
import { SEALED_COLLS } from "../server/sealext.mjs";
import { cleanHQ } from "../js/hq/records.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PW = "correct horse battery staple 9";
let dir, store, server, base, T = Date.now();
const now = () => T;
const later = (ms) => { T += ms; };
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-s9sec-"));
  store = await openStore({ file: join(dir, "db.json") });
  server = await createApp({ store, root, password: PW, secret: "q".repeat(40), tokenKey: "r".repeat(48), requireAuth: true, now, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await server.shutdown(); await rm(dir, { recursive: true, force: true }); });
let ipN = 0;
async function login() {
  const res = await fetch(`${base}/login`, { method: "POST", redirect: "manual", body: new URLSearchParams({ password: PW }).toString(), headers: { "content-type": "application/x-www-form-urlencoded", "x-real-ip": `198.51.100.${(ipN += 1)}` } });
  assert.equal(res.status, 303);
  const c = Object.fromEntries((res.headers.getSetCookie?.() || []).map((x) => x.split(";")[0].split("=")).map(([k, ...v]) => [k, v.join("=")]));
  return `ash_session=${c.ash_session}`;
}
const api = (path, { method = "GET", cookie, body, headers = {} } = {}) => fetch(`${base}${path}`, { method, redirect: "manual", headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });

test("Autopilot acting by itself is a sensitive change: a recent sign-in is needed to turn it on, not to turn it off", async () => {
  const cookie = await login();
  later(11 * 60_000); // past the recent-sign-in window
  const hq = (await (await api("/api/state", { cookie })).json()).hq;
  const on = { ...hq, autopilot: { ...hq.autopilot, levels: { ...hq.autopilot.levels, categorize: "auto" } } };
  const r = await api("/api/hq", { method: "PUT", cookie, body: on });
  assert.equal(r.status, 403); assert.equal((await r.json()).reauth, true);
  assert.equal((await api("/api/security/reauth", { method: "POST", cookie, body: { password: PW } })).status, 200);
  assert.equal((await api("/api/hq", { method: "PUT", cookie, body: on })).status, 200, "allowed once confirmed");
  later(11 * 60_000);
  const off = { ...on, autopilot: { ...on.autopilot, levels: { ...on.autopilot.levels, categorize: "propose" } } };
  assert.equal((await api("/api/hq", { method: "PUT", cookie, body: off })).status, 200, "narrowing never asks");
  // and the rule itself
  const a = cleanHQ({}), b = cleanHQ({ autopilot: { levels: { tripexp: "auto" } } });
  assert.deepEqual(exposureWidened(a, b).map((x) => x.what), ["Autopilot acting by itself"]);
  assert.deepEqual(exposureWidened(b, a), []);
  assert.equal(cleanHQ({ autopilot: { levels: { dupes: "auto" } } }).autopilot.levels.dupes, undefined, "only reversible, trustable checks can be set to act by themselves");
});

test("the new routes need a session and refuse other sites", async () => {
  for (const [m, p] of [["GET", "/api/automation"], ["GET", "/api/automation/history"], ["GET", "/api/automation/proposals"], ["POST", "/api/automation/run"], ["POST", "/api/automation/apply"], ["POST", "/api/automation/undo"], ["POST", "/api/notifications/snooze"], ["GET", "/api/notifications/history"], ["GET", "/api/connections"]]) {
    const r = await api(p, { method: m, body: m === "POST" ? {} : undefined });
    assert.ok([401, 302, 303].includes(r.status), `${m} ${p} without a session: ${r.status}`);
  }
  const cookie = await login();
  const evil = await api("/api/automation/run", { method: "POST", cookie, body: { job: "autopilot" }, headers: { origin: "https://evil.example" } });
  assert.equal(evil.status, 403, "a cross-site write is refused before anything runs");
});

test("a duplicate pair that isn't a current suggestion, or one that changes anything else, is refused", async () => {
  const cookie = await login();
  const iso = new Date(T).toISOString(), day = iso.slice(0, 10);
  for (const id of ["d1", "d2", "d3"]) await api(`/api/items/txn/${id}`, { method: "PUT", cookie, body: { id, date: day, amount: -9.99, kind: "expense", merchant: id === "d3" ? "Other" : "Streamly", accountId: "a1" } });
  const props = await (await api("/api/automation/proposals", { cookie })).json();
  const dup = (props.proposals || props.props || props).find?.((p) => p.det === "dupes");
  assert.ok(dup, "a duplicate suggestion exists");
  const forgedPair = await api("/api/automation/apply", { method: "POST", cookie, body: { det: "dupes", key: dup.key, ops: [{ kind: "txn", id: "d3", set: { dupOf: "d1" } }] } });
  assert.equal(forgedPair.status, 409, "a pair the suggestion doesn't list");
  const extra = await api("/api/automation/apply", { method: "POST", cookie, body: { det: "dupes", key: dup.key, ops: [{ kind: "txn", id: "d2", set: { dupOf: "d1", amount: 0 } }] } });
  assert.equal(extra.status, 409, "an op that also changes the amount");
  const st = await (await api("/api/state", { cookie })).json();
  assert.ok(st.library.txns.every((t) => !t.dupOf && t.amount === -9.99), "nothing changed");
});

test("the offline page's script is public and holds no data; everything else still needs a session; run history is sealed", async () => {
  const off = await api("/js/offline.js");
  assert.equal(off.status, 200);
  const src = await off.text();
  assert.ok(!/fetch\(|XMLHttpRequest|\/api\//.test(src), "it reads only the copy you kept on the device");
  assert.notEqual((await api("/js/hq/ios.js")).status, 200, "the app's own scripts still need a session");
  assert.notEqual((await api("/api/state")).status, 200);
  assert.ok(SEALED_COLLS.includes("jobrun"), "the engine's run history is encrypted at rest with the other sealed collections");
  const sw = await readFile(join(root, "sw.js"), "utf8");
  assert.match(sw, /SHELL_FILES = \["\/js\/offline\.js"\]/, "the service worker keeps only that script");
});
