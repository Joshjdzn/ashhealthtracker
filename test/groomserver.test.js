// The server side of grooming: the routine and products are saved and backed
// up, checklist taps merge, appearance photos are accepted, and saving the day
// dialog no longer erases what it doesn't edit.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { DEFAULT_ROUTINE, DEFAULT_PRODUCTS } from "../js/grooming.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir, store, server, base;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-groom-"));
  store = await openStore({ file: join(dir, "db.json") });
  server = await createApp({ store, root, password: "", secret: "s".repeat(32), ingestToken: "", requireAuth: false });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await server.shutdown(); // stops the timers, then closes the store (Sprint 12: no write can land while the folder is removed)
  await rm(dir, { recursive: true, force: true });
});
const call = async (method, path, body) => {
  const res = await fetch(`${base}${path}`, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const K = "2026-12-21";

test("saving the day dialog keeps measurements, body fat, the check-in, grooming and notes", async () => {
  await call("PATCH", `/api/days/${K}`, {
    meas: { waist: 34 }, bodyFat: 23.5, bodyFatMethod: "visual", checkin: { soreness: 2 },
    groom: { brush_am: true }, look: { skin: "Smoother" },
  });
  // What the Log a day dialog sends: its own fields only.
  await call("PUT", `/api/days/${K}`, { weight: 171.2, kcal: 1980, foodDone: true });
  const m = (await call("GET", "/api/state")).body.days[K].manual;
  assert.equal(m.weight, 171.2);
  assert.deepEqual(m.meas, { waist: 34 });
  assert.equal(m.bodyFat, 23.5);
  assert.equal(m.bodyFatMethod, "visual");
  assert.deepEqual(m.checkin, { soreness: 2 });
  assert.deepEqual(m.groom, { brush_am: true });
  assert.deepEqual(m.look, { skin: "Smoother" });
  // Sending a field still replaces it.
  await call("PUT", `/api/days/${K}`, { weight: 171, look: null });
  assert.equal((await call("GET", "/api/state")).body.days[K].manual.look, undefined);
});

test("checklist taps merge step by step; null clears one", async () => {
  const k = "2026-12-22";
  await Promise.all([
    call("PATCH", `/api/days/${k}`, { groom: { floss_am: true } }),
    call("PATCH", `/api/days/${k}`, { groom: { mouthwash: true } }),
    call("PATCH", `/api/days/${k}`, { groom: { spf: { skip: "Indoors all day" } } }),
  ]);
  let m = (await call("GET", "/api/state")).body.days[k].manual;
  assert.deepEqual(m.groom, { floss_am: true, mouthwash: true, spf: { skip: "Indoors all day" } });
  await call("PATCH", `/api/days/${k}`, { groom: { mouthwash: null, spf_re: { times: ["13:10", "15:20"] } } });
  m = (await call("GET", "/api/state")).body.days[k].manual;
  assert.deepEqual(m.groom, { floss_am: true, spf: { skip: "Indoors all day" }, spf_re: { times: ["13:10", "15:20"] } });
});

test("the routine is saved and checked; your products start as listed and are yours to edit", async () => {
  let s = (await call("GET", "/api/state")).body;
  assert.equal(s.grooming, null); // the default routine until you change it
  assert.deepEqual(s.library.products.map((p) => p.id).sort(), DEFAULT_PRODUCTS.map((p) => p.id).sort());
  assert.ok(s.library.products.every((p) => p.example));
  const routine = { ...DEFAULT_ROUTINE, start: K, items: DEFAULT_ROUTINE.items.map((x) => (x.id === "chin" ? { ...x, removed: K } : x)) };
  const saved = await call("PUT", "/api/grooming", routine);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.grooming.items.find((x) => x.id === "chin").removed, K);
  assert.equal((await call("PUT", "/api/grooming", { items: "nope" })).status, 400);
  // A product edited from the page is yours (no longer marked as a starting one).
  const p = s.library.products.find((x) => x.id === "p_toothbrush");
  const put = await call("PUT", "/api/items/product/p_toothbrush", { ...p, example: undefined, price: 49.99, purchased: "2026-11-01" });
  assert.equal(put.status, 200);
  s = (await call("GET", "/api/state")).body;
  const after = s.library.products.find((x) => x.id === "p_toothbrush");
  assert.deepEqual([after.price, after.purchased, after.example], [49.99, "2026-11-01", undefined]);
  // Deleted products don't come back.
  await call("DELETE", "/api/items/product/p_styling");
  s = (await call("GET", "/api/state")).body;
  assert.equal(s.library.products.some((x) => x.id === "p_styling"), false);
  assert.deepEqual(s.grooming.start, K);
});

test("appearance photos go in the same private store, with their own poses", async () => {
  // The smallest well-formed JPEG: SOI, a quantisation segment, SOS, two bytes of data, EOI.
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x03, 0x00, 0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]).toString("base64");
  for (const pose of ["face", "left", "right", "skin", "teeth", "hair"]) {
    const r = await call("POST", "/api/photos", { date: K, pose, data: jpeg, width: 10, height: 10 });
    assert.equal(r.status, 200, pose);
  }
  assert.equal((await call("POST", "/api/photos", { date: K, pose: "elbow", data: jpeg })).status, 400);
  const poses = (await call("GET", "/api/photos")).body.photos.map((p) => p.pose).sort();
  assert.deepEqual(poses, ["face", "hair", "left", "right", "skin", "teeth"]);
});

test("backups and exports carry the routine and products, and import brings them back", async () => {
  const snap = (await call("POST", "/api/backups", {})).body.snapshot;
  const file = (await call("GET", `/api/backups/${snap.id}/download`)).body;
  assert.equal(file.grooming.start, K);
  assert.ok(file.library.products.some((p) => p.id === "p_toothbrush" && p.price === 49.99));
  await call("PUT", "/api/grooming", null);
  assert.equal((await call("GET", "/api/state")).body.grooming, null);
  const imp = await call("POST", "/api/import", file);
  assert.equal(imp.status, 200);
  const s = (await call("GET", "/api/state")).body;
  assert.equal(s.grooming.start, K);
  assert.ok(s.library.products.find((p) => p.id === "p_toothbrush").price === 49.99);
});
