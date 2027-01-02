// Sprint 11 §29: keys for Shortcuts, widgets and a companion app. Made after a recent sign-in, shown once, stored as
// a keyed fingerprint; each key can do only its scopes; glance is counts only (no titles, names or amounts); capture
// writes one capture and nothing else; revoked keys stop at once; routes answer 401 without a key.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { ownerDay } from "../server/notify.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir, server, base, store, file, today;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-s11comp-"));
  file = join(dir, "data.json");
  store = await openStore({ file });
  server = await createApp({ store, root, password: "", secret: "c".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
  today = (await ownerDay(store, Date.now())).key;
  const at = new Date().toISOString();
  await store.putItem("task", "t1", { id: "t1", title: "Secret surprise party prep", status: "open", due: today, createdAt: at, updatedAt: at });
  await store.putItem("task", "t2", { id: "t2", title: "Pay the lawyer", status: "open", due: "2020-01-01", createdAt: at, updatedAt: at });
  await store.putItem("event", "e1", { id: "e1", title: "Therapy appointment", start: today, startTime: "23:58", endTime: "23:59", createdAt: at, updatedAt: at });
});
after(async () => { await server.shutdown(); await rm(dir, { recursive: true, force: true }); });
const call = (method, path, body, key) => fetch(base + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null), headers: r.headers }));

test("keys: made with scopes, shown once, stored as a fingerprint only", async () => {
  const bad = await call("POST", "/api/companion/devices", { name: "x", scopes: ["admin"] });
  assert.equal(bad.status, 400, "a key must have a real scope");
  const r = await call("POST", "/api/companion/devices", { name: "iPhone Shortcut", scopes: ["glance", "admin"] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.key, /^acd1_[a-f0-9]{12}_[A-Za-z0-9_-]{20,}$/);
  assert.deepEqual(r.body.scopes, ["glance"]);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const list = (await call("GET", "/api/companion/devices")).body.devices;
  assert.equal(list.length, 1);
  assert.equal(list[0].hash, undefined, "the list never includes the fingerprint");
  const raw = await readFile(file, "utf8");
  assert.ok(!raw.includes(r.body.key.split("_").slice(2).join("_")), "the secret part is never stored"); // the secret is base64url and may itself contain "_"
});

test("glance: counts only, no titles; only for a key with that scope; revocation is immediate", async () => {
  assert.equal((await call("GET", "/api/companion/v1/glance")).status, 401, "no key: refused");
  assert.equal((await call("GET", "/api/companion/v1/glance", null, "acd1_000000000000_notarealkeynotarealkey0")).status, 401);
  const g = (await call("POST", "/api/companion/devices", { name: "Widget", scopes: ["glance"] })).body;
  const r = await call("GET", "/api/companion/v1/glance", null, g.key);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.tasksDue, 1);
  assert.equal(r.body.overdue, 1);
  const text = JSON.stringify(r.body);
  for (const s of ["Secret", "surprise", "lawyer", "Therapy"]) assert.ok(!text.includes(s), `${s} never appears`);
  assert.equal((await call("POST", "/api/companion/v1/capture", { text: "x" }, g.key)).status, 403, "a glance key can't capture");
  const id = (await call("GET", "/api/companion/devices")).body.devices.find((d) => d.name === "Widget").id;
  assert.equal((await call("DELETE", `/api/companion/devices/${id}`)).status, 200);
  assert.equal((await call("GET", "/api/companion/v1/glance", null, g.key)).status, 401, "revoked: refused at once");
});

test("capture: one capture, in the inbox, labelled with the device; nothing else can be written", async () => {
  const c = (await call("POST", "/api/companion/devices", { name: "Action button", scopes: ["capture"] })).body;
  const before = (await store.listItems("capture")).length;
  const r = await call("POST", "/api/companion/v1/capture", { text: "Call the plumber about the leak", status: "filed", id: "hijack", filedKind: "task" }, c.key);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const caps = await store.listItems("capture");
  assert.equal(caps.length, before + 1);
  const cap = caps.find((x) => x.id === r.body.id);
  assert.equal(cap.text, "Call the plumber about the leak");
  assert.equal(cap.status, "inbox", "it lands in the inbox whatever was sent");
  assert.equal(cap.prov?.label, "Action button");
  assert.notEqual(cap.id, "hijack");
  assert.equal((await call("POST", "/api/companion/v1/capture", { text: "   " }, c.key)).status, 400);
  assert.equal((await call("GET", "/api/companion/v1/glance", null, c.key)).status, 403, "a capture key can't read");
  assert.equal((await call("GET", "/api/companion/v1/anything", null, c.key)).status, 404);
});
