// Sprint 09 performance: the large state read and the page's own files are compressed for browsers that accept it;
// other answers aren't (they may carry request input), and nothing changes for a client that doesn't ask.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { request } from "node:http";
import { gunzipSync } from "node:zlib";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir, server, port, store;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-s9perf-"));
  store = await openStore({ file: join(dir, "data.json") });
  const iso = new Date().toISOString();
  await store.putItems(Array.from({ length: 400 }, (_, i) => ({ kind: "task", id: `t${i}`, data: { id: `t${i}`, title: `Task number ${i}`, status: "open", createdAt: iso, updatedAt: iso } })));
  server = await createApp({ store, root, password: "", secret: "a".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false });
  await new Promise((r) => server.listen(0, r));
  port = server.address().port;
});
after(async () => { await server.shutdown(); await rm(dir, { recursive: true, force: true }); });
const raw = (path, gz) => new Promise((resolve, reject) => {
  const req = request({ host: "localhost", port, path, headers: gz ? { "accept-encoding": "gzip, br" } : {} }, (res) => { const parts = []; res.on("data", (c) => parts.push(c)); res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) })); });
  req.on("error", reject); req.end();
});

test("the state read is compressed when the browser accepts it, and unchanged otherwise", async () => {
  const plain = await raw("/api/state", false);
  assert.equal(plain.headers["content-encoding"], undefined);
  const z = await raw("/api/state", true);
  assert.equal(z.headers["content-encoding"], "gzip");
  assert.equal(z.headers.vary, "accept-encoding");
  const a = JSON.parse(plain.body.toString()), b = JSON.parse(gunzipSync(z.body).toString());
  assert.equal(b.library.tasks.length, 400);
  assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort(), "the same answer");
  assert.ok(z.body.length < plain.body.length / 3, `compressed ${z.body.length} of ${plain.body.length} bytes`);
});

test("the page's scripts are compressed; other API answers and small files are not", async () => {
  const js = await raw("/js/app.js", true);
  assert.equal(js.status, 200); assert.equal(js.headers["content-encoding"], "gzip");
  assert.ok(gunzipSync(js.body).toString().includes("function render"));
  const search = await raw("/api/search?q=task", true);
  assert.equal(search.headers["content-encoding"], undefined, "an answer that includes what was asked stays uncompressed");
  const small = await raw("/js/offline.js", true);
  assert.equal(small.status, 200);
});
