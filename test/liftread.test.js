// Reading a workout log from a photo: what's sent to Claude, how the answer
// becomes sets, every way it can go wrong, and the route — with a stand-in client.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { checkPhotos, liftReadRequest, toLifts, createLiftReader, LIFT_SCHEMA } from "../server/liftread.mjs";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";

const JPEG = "/9j/4AAQSkZJRgABAQAAAQABAAD" + "A".repeat(40);
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" + "A".repeat(20);
const answer = {
  isWorkoutLog: true, date: "2026-12-14",
  exercises: [
    { name: "DB Bench Press", matches: "Dumbbell bench press", sets: [{ reps: 8, weight: 75, unit: "lb" }, { reps: 8, weight: 75, unit: "lb" }, { reps: 8, weight: 75, unit: "lb" }] },
    { name: "Pull-ups", matches: null, sets: [{ reps: 10, weight: 0, unit: null }, { reps: 8, weight: null, unit: null }] },
    { name: "Lat pulldown", matches: null, sets: [{ reps: 12, weight: 60, unit: "kg" }] },
  ],
  unclear: ["Treadmill 20 min — not a lift"],
};

test("photos: JPEG, PNG or WebP, up to 4; anything else is refused in words", () => {
  assert.equal(checkPhotos([JPEG, `data:image/png;base64,${PNG}`]).photos.map((p) => p.media).join(), "image/jpeg,image/png");
  assert.match(checkPhotos([]).error, /Add a photo/);
  assert.match(checkPhotos([JPEG, JPEG, JPEG, JPEG, JPEG]).error, /Up to 4/);
  assert.match(checkPhotos(["R0lGODlh" + "A".repeat(20)]).error, /JPEG, PNG or WebP/);
  assert.match(checkPhotos(["not base64!"]).error, /couldn't be read/);
});

test("the request: the photos first, then today and your exercise names; structured output; the default model falls back on a refusal", () => {
  const req = liftReadRequest(checkPhotos([JPEG, PNG]).photos, { today: "2026-12-15", known: ["Dumbbell bench press"], model: "claude-opus-5-5" });
  const [a, b, text] = req.messages[0].content;
  assert.deepEqual(a, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: JPEG } });
  assert.equal(b.source.media_type, "image/png");
  assert.equal(text.type, "text");
  assert.match(text.text, /Today is 2026-12-15/);
  assert.match(text.text, /Dumbbell bench press/);
  assert.deepEqual(req.output_config.format, { type: "json_schema", schema: LIFT_SCHEMA });
  assert.equal(req.fallbacks, "default");
  assert.equal(liftReadRequest([], { today: "2026-12-15", model: "claude-sonnet-5-5" }).fallbacks, undefined);
  // Every object in the schema is closed and lists all its fields (structured outputs need both).
  const objects = [];
  const walk = (s) => { if (!s || typeof s !== "object") return; if (s.type === "object") objects.push(s); Object.values(s).forEach(walk); };
  walk(LIFT_SCHEMA);
  for (const o of objects) { assert.equal(o.additionalProperties, false); assert.deepEqual([...o.required].sort(), Object.keys(o.properties).sort()); }
});

test("the answer → sets: 3 × 8 @ 75 is three sets, your own names kept, a missing unit is your usual one, bodyweight is 0", () => {
  const r = toLifts(answer, { known: ["Dumbbell bench press"], unit: "lb", today: "2026-12-15" });
  assert.deepEqual(r.lifts.map((l) => [l.exercise, l.sets.map((s) => `${s.reps}x${s.weight}${s.unit}`).join(" ")]), [
    ["Dumbbell bench press", "8x75lb 8x75lb 8x75lb"],
    ["Pull-ups", "10x0lb 8x0lb"],
    ["Lat pulldown", "12x60kg"],
  ]);
  assert.equal(r.date, "2026-12-14");
  assert.deepEqual(r.unclear, ["Treadmill 20 min — not a lift"]);
  assert.equal(toLifts({ ...answer, date: "2026-12-20" }, { today: "2026-12-15" }).date, null, "a date after today is ignored");
  assert.equal(toLifts({ ...answer, exercises: [{ name: "Squat", matches: "Something I never did", sets: [{ reps: 5, weight: 225, unit: "lb" }] }] }, { known: ["Bench"] }).lifts[0].exercise, "Squat");
  assert.equal(toLifts({ exercises: [{ name: "Squat", matches: null, sets: [{ reps: 0, weight: 100, unit: "lb" }] }] }).lifts.length, 0, "a set with no reps isn't a set");
});

const fakeClient = (reply) => async () => ({
  sdk: null,
  client: { beta: { messages: { create: async (req) => { fakeClient.last = req; return typeof reply === "function" ? reply(req) : reply; } } } },
});
const ok = (out) => ({ stop_reason: "end_turn", model: "claude-opus-5-5", content: [{ type: "text", text: JSON.stringify(out) }] });

test("the reader: needs a key; reads; and says why when it can't", async () => {
  const keys = (k = "sk-test") => () => ({ anthropicKey: k, anthropicModel: "" });
  await assert.rejects(createLiftReader({ keys: keys(""), makeClient: fakeClient(ok(answer)) }).read([JPEG], { today: "2026-12-15" }), /Anthropic API key/);
  const r = await createLiftReader({ keys: keys(), makeClient: fakeClient(ok(answer)) }).read([JPEG], { today: "2026-12-15", known: ["Dumbbell bench press"] });
  assert.equal(r.lifts.length, 3);
  assert.equal(r.model, "claude-opus-5-5");
  await assert.rejects(createLiftReader({ keys: keys(), makeClient: fakeClient({ stop_reason: "refusal", content: [] }) }).read([JPEG], { today: "2026-12-15" }), /declined/);
  await assert.rejects(createLiftReader({ keys: keys(), makeClient: fakeClient(ok({ ...answer, isWorkoutLog: false })) }).read([JPEG], { today: "2026-12-15" }), /doesn't look like a workout log/);
  await assert.rejects(createLiftReader({ keys: keys(), makeClient: fakeClient(ok({ ...answer, exercises: [], unclear: ["too blurry"] })) }).read([JPEG], { today: "2026-12-15" }), /No sets could be read.*too blurry/);
  await assert.rejects(createLiftReader({ keys: keys(), makeClient: fakeClient({ stop_reason: "end_turn", content: [{ type: "text", text: "{oops" }] }) }).read([JPEG], { today: "2026-12-15" }), /unreadable/);
});

let dir, store, server, base, cookie;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ashl-"));
  store = await openStore({ databaseUrl: process.env.TEST_DATABASE_URL, file: join(dir, "db.json") });
  await store.replaceDays({});
  for (const k of ["auth", "tokens", "prefs", "lastSync", "fieldsSeen", "goals", "foodApis"]) await store.setMeta(k, null);
  await store.setMeta("foodApis", { anthropicKey: "sk-test" });
  server = await createApp({ store, root: join(dirname(fileURLToPath(import.meta.url)), ".."), password: "hunter2", secret: "s".repeat(32), ingestToken: "tok123", requireAuth: true, makeClient: fakeClient(ok(answer)) });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  const res = await fetch(`${base}/login`, { method: "POST", body: "password=hunter2", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" } });
  cookie = res.headers.get("set-cookie").split(";")[0];
});
after(async () => {
  await server.shutdown(); // stops the timers, then closes the store (Sprint 12: no write can land while the folder is removed)
  await rm(dir, { recursive: true, force: true });
});

test("the route: signed in only, reads the photo, saves nothing", async () => {
  const post = (body, c = cookie) => fetch(`${base}/api/lifts/read`, { method: "POST", headers: { ...(c ? { cookie: c } : {}), "content-type": "application/json" }, body: JSON.stringify(body) });
  assert.equal((await post({ photos: [JPEG] }, null)).status, 401);
  const res = await post({ photos: [JPEG], today: "2026-12-15", known: ["Dumbbell bench press"], unit: "lb" });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.lifts.map((l) => l.exercise), ["Dumbbell bench press", "Pull-ups", "Lat pulldown"]);
  assert.equal(body.date, "2026-12-14");
  assert.deepEqual(Object.keys((await store.dump()).days), [], "nothing saved");
  assert.equal((await post({ photos: [] })).status, 400);
});
