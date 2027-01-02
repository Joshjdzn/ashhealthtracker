// Sprint 12 §8: the Deployment check. It reports what the running server can show (version, database, readable
// records, sign-in, encryption, backups, jobs, connections) as counts, states and dates, needs a session, and never
// includes record content, keys, password hashes or tokens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";

test("the deployment check: what the server shows about itself, nothing private, only after sign-in", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ash-s12dc-"));
  const store = await openStore({ file: join(dir, "data.json") });
  const at = new Date().toISOString();
  await store.putItem("task", "t1", { id: "t1", title: "A very private task title", status: "open", createdAt: at, updatedAt: at });
  await store.putItem("person", "p1", { id: "p1", name: "Somebody Private", createdAt: at, updatedAt: at });
  const server = await createApp({ store, root: join(dirname(fileURLToPath(import.meta.url)), ".."), password: "a-password-for-tests", secret: "d".repeat(32), requireAuth: true, version: "abcdef1234567890", tokenKey: "k".repeat(44), backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false });
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/api/system/check`)).status, 401, "needs a session");
    const login = await fetch(`${base}/login`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: base }, body: "password=a-password-for-tests", redirect: "manual" });
    const cookie = (login.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
    const r = await fetch(`${base}/api/system/check`, { headers: { cookie } });
    assert.equal(r.status, 200);
    const txt = await r.text(), d = JSON.parse(txt);
    assert.equal(d.version, "abcdef123456");
    assert.equal(d.database.ok, true); assert.equal(d.database.kind, store.kind);
    assert.ok(d.records.total >= 2); assert.equal(d.records.unreadable, 0);
    assert.equal(d.signIn.password, true); assert.equal(d.signIn.twoStep, false); assert.ok(d.signIn.sessions >= 1);
    assert.equal(typeof d.encryption.recordsSealed, "boolean");
    assert.ok(Array.isArray(d.connections));
    for (const secret of ["A very private task title", "Somebody Private", "a-password-for-tests", "k".repeat(20), "d".repeat(20), "s2."]) assert.ok(!txt.includes(secret), `no ${secret.slice(0, 12)}… in the answer`);
    assert.ok(!/hash|salt|token"|secret/i.test(txt), "no credential fields");
  } finally { await server.shutdown(); await rm(dir, { recursive: true, force: true }); }
});
