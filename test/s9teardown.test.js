// Sprint 09 review finding: intermittent ENOTEMPTY in test teardown (s7share, notify). The file store writes synced
// data on a 300 ms timer; removing the folder before that write lands let the write recreate the folder mid-removal.
// These tests show the mechanism and that close() / shutdown() remove it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const exists = (p) => stat(p).then(() => true, () => false);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("without close, a delayed write lands after the folder is removed (the old race)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ash-s9race-"));
  const store = await openStore({ file: join(dir, "data.json") });
  await store.extPut("bin", [{ id: "x1", sort: "a", data: { v: 1 } }]);
  await rm(dir, { recursive: true, force: true });
  await wait(450);
  assert.equal(await exists(dir), true, "the delayed write recreated the folder");
  await store.close();
  await rm(dir, { recursive: true, force: true });
});

test("close() flushes delayed writes at once, so nothing is written after it and removal is clean", async () => {
  for (let i = 0; i < 10; i++) {
    const dir = await mkdtemp(join(tmpdir(), "ash-s9close-"));
    const store = await openStore({ file: join(dir, "data.json") });
    await store.extPut("bin", [{ id: `x${i}`, sort: "a", data: { v: i } }]);
    await store.setMeta("k", { i });
    await store.close();
    const again = await openStore({ file: join(dir, "data.json") });
    assert.equal((await again.extGet("bin", `x${i}`))?.data.v, i, "the delayed write was flushed by close");
    await again.close();
    await rm(dir, { recursive: true, force: true });
    await wait(i === 9 ? 450 : 0);
    assert.equal(await exists(dir), false);
  }
});

test("server.shutdown() waits for work in flight, stops accepting requests and closes the store", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ash-s9shut-"));
  const store = await openStore({ file: join(dir, "data.json") });
  const server = await createApp({ store, root, password: "", secret: "t".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let slowDone = false;
  server.shutdownHooks = [...(server.shutdownHooks || []), () => wait(150).then(() => { slowDone = true; })];
  assert.equal((await fetch(`${base}/api/items/task/t1`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: "t1", title: "Kept", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }) })).status, 200);
  await server.shutdown();
  assert.equal(slowDone, true, "work in flight finished first");
  assert.equal(server.listening, false);
  await rm(dir, { recursive: true, force: true });
  await wait(450);
  assert.equal(await exists(dir), false, "nothing was written after shutdown");
  const reopened = await openStore({ file: join(await mkdtemp(join(tmpdir(), "ash-s9x-")), "d.json") });
  await reopened.close();
});
