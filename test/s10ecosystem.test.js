// Sprint 10: Ecosystem Bridge v1. The contract (envelopes, schemas, versions), Ash HQ as a source (keys, source-side
// permissions, nothing private ever leaves, pagination, snapshots, tombstones, rate limits, rotation, expiry) and Ash
// HQ as a receiver against MOCK peers (idempotent imports, stale and out-of-order revisions, deletions, partial
// failures with atomic cursors, outages, reconnection, incompatible versions, restricted categories, loops, resync,
// retention, disconnect). The peers here are mocks (server/ecomock.mjs): this proves Ash HQ's side, not a live link.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { mockPeer, mockNetwork } from "../server/ecomock.mjs";
import { CATEGORIES, CONTRACT, checkEnvelope, negotiate, validate, SCHEMAS, outboundItems, diffPublished, planImport, NEVER_SHARED, INBOUND, OUTBOUND } from "../js/hq/ecosystem.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir;
before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-s10eco-")); });
after(async () => { await rm(dir, { recursive: true, force: true }); });
let n = 0;
const T0 = Date.parse("2027-01-05T15:00:00Z");

async function boot({ peers = [], clock = { t: T0 } } = {}) {
  const file = join(dir, `e${n++}.json`);
  const store = await openStore({ file });
  const server = await createApp({ store, root, password: "", secret: "e".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false, now: () => clock.t, ecosystemFetch: mockNetwork(...peers) });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, headers = {}) => { if (body === undefined && (method === "POST" || method === "PUT") && !headers.authorization) body = {}; const r = await fetch(base + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null), headers: r.headers }; };
  const asPeer = (key) => (path) => call("GET", path, null, { authorization: `Bearer ${key}` });
  return { store, server, call, asPeer, file, clock, close: () => server.shutdown() };
}
const ev = (id, o = {}) => ({ id, title: "Dentist — root canal", location: "12 Harbour St, Clinic 4", notes: "Bring the insurance card", start: "2027-01-07", startTime: "14:00", endTime: "15:30", status: "confirmed", createdAt: "2027-01-01T00:00:00.000Z", updatedAt: "2027-01-01T00:00:00.000Z", ...o });

/* ── the contract ─────────────────────────────────────────────────────── */
test("contract: envelopes are checked against the category table and the payload schema", () => {
  const good = { schema: CONTRACT, source: "specular-hq", eventId: "spq.0001", recordId: "dl_1", type: "deadline", category: "business.deadlines", rev: 1, op: "create", at: "2027-01-05T10:00:00Z", cursor: "00000001", payload: { title: "Pitch deck", due: "2027-01-09" } };
  assert.deepEqual(checkEnvelope(good, { expectFrom: "specular-hq" }), { ok: true });
  const bad = (patch, re) => { const r = checkEnvelope({ ...good, ...patch }, { expectFrom: "specular-hq" }); assert.equal(r.ok, false, JSON.stringify(patch)); if (re) assert.match(r.why.join(" "), re); };
  bad({ source: "entertainment-os" }, /can't send business\.deadlines|pulled from/);
  bad({ category: "entertainment.activity", type: "activity" }, /can't send/);
  bad({ payload: { title: "x", due: "2027-02-30" } }, /not a date/);
  bad({ payload: { title: "x", due: "2027-01-09", secret: 1 } }, /not allowed/);
  bad({ op: "delete" }, /delete carries no payload/);
  bad({ category: "business.unknown" }, /unknown/);
  bad({ rev: 0 }, /below 1/);
  bad({ at: "2027-01-05 10:00" }, /instant/);
  bad({ extra: true }, /not allowed/);
  assert.equal(checkEnvelope({ ...good, op: "delete", payload: null }).ok, true, "a tombstone");
  // money is integer minor units with a currency; never floats
  assert.deepEqual(validate(SCHEMAS.income, { date: "2027-01-31", amountMinor: 250000, currency: "USD", kind: "distribution", status: "expected" }), []);
  assert.match(validate(SCHEMAS.income, { date: "2027-01-31", amountMinor: 2500.5, currency: "USD", kind: "distribution", status: "expected" }).join(), /whole number/);
  // version negotiation
  assert.equal(negotiate({ contract: CONTRACT, app: "specular-hq", versions: [1, 2] }).version, 1);
  assert.equal(negotiate({ contract: "ecosystem-bridge/2", app: "specular-hq", versions: [2] }).ok, false);
  assert.equal(negotiate({ contract: "other", app: "x", versions: [1] }).ok, false);
  // every category Ash HQ sends is availability-style; none names a private group
  for (const c of OUTBOUND("specular-hq").concat(OUTBOUND("entertainment-os"))) assert.ok(!/health|people|journal|finance|document|location|mail/.test(c), c);
  assert.ok(NEVER_SHARED.includes("health") && NEVER_SHARED.includes("journal"));
});

test("contract: idempotent import plan: repeats, stale and out-of-order revisions, tombstones", () => {
  const e = (rev, op = "update", eventId = `x${rev}`) => ({ source: "specular-hq", category: "business.deadlines", recordId: "d1", rev, op, eventId, payload: op === "delete" ? null : { title: `v${rev}`, due: "2027-01-09" } });
  const p = planImport([e(1, "create"), e(3), e(2), e(3, "update", "x3"), e(4, "delete"), e(3, "update", "late")], new Map());
  assert.deepEqual(p.apply.map((a) => a.e.rev), [1, 3, 4], "rev 2 arrived after 3 (stale); the repeat of x3 had no effect; the late rev 3 can't undo the delete");
  assert.equal(p.stale, 2);
  assert.equal(p.dupes, 1);
  assert.equal(p.state.get("specular-hq|business.deadlines|d1").deleted, true);
  const again = planImport([e(1, "create"), e(3)], p.state, new Set(["x1", "x3"]));
  assert.equal(again.apply.length, 0, "the same events again: no effect");
});

test("contract: what Ash HQ would share is availability only: no titles, places, notes, people or reasons", () => {
  const events = [ev("e1"), ev("e2", { allDay: true, start: "2027-01-08", end: "2027-01-09", startTime: undefined, endTime: undefined, title: "Sam's birthday" }), ev("e3", { transparent: true, title: "Free-looking" }), ev("e4", { status: "cancelled" }), ev("e5", { archived: true })];
  const items = outboundItems("personal.availability", { events, today: "2027-01-05", offset: () => -300 });
  assert.equal(items.length, 2, "transparent, cancelled and archived events aren't busy time");
  const text = JSON.stringify(items);
  for (const s of ["Dentist", "Harbour", "insurance", "Sam", "birthday", "Clinic"]) assert.ok(!text.includes(s), `${s} never leaves`);
  assert.deepEqual(Object.keys(items[0].payload).sort(), ["allDay", "end", "start"]);
  assert.equal(items[0].payload.start, "2027-01-07T19:00:00.000Z", "local 14:00 in a zone five hours behind UTC");
  const trips = outboundItems("personal.travel", { trips: [{ id: "t1", name: "Greece", destination: "Athens", start: "2027-01-12", end: "2027-01-17", status: "booked" }], today: "2027-01-05" });
  assert.deepEqual(trips[0].payload, { startDate: "2027-01-12", endDate: "2027-01-17", availability: "none" }, "dates only, never where");
  // the diff: unchanged items aren't re-sent; removed ones become tombstones
  const prev = new Map();
  const d1 = diffPublished("personal.availability", prev, items);
  assert.equal(d1.length, 2);
  for (const c of d1) prev.set(c.key, { rev: c.rev, fp: c.fp, type: c.type });
  assert.equal(diffPublished("personal.availability", prev, items).length, 0, "nothing changed: nothing sent");
  const d3 = diffPublished("personal.availability", prev, items.slice(1));
  assert.equal(d3.length, 1);
  assert.equal(d3[0].op, "delete");
  assert.equal(d3[0].rev, 2);
});

/* ── Ash HQ as the source ─────────────────────────────────────────────── */
test("source: keys, source-side permissions, nothing private leaves, pagination, snapshot, tombstones", async () => {
  const a = await boot();
  try {
    for (let i = 0; i < 7; i++) await a.store.putItem("event", `ev${i}`, ev(`ev${i}`, { start: `2027-01-${String(6 + i).padStart(2, "0")}` }));
    await a.store.putItem("trip", "tr1", { id: "tr1", name: "Greece", destination: "Athens, Greece", start: "2027-01-12", end: "2027-01-17", status: "booked", createdAt: "2027-01-01T00:00:00.000Z", updatedAt: "2027-01-01T00:00:00.000Z" });
    // no key: refused, for every route and method
    for (const p of ["/api/ecosystem/v1/capabilities", "/api/ecosystem/v1/changes", "/api/ecosystem/v1/health", "/api/ecosystem/v1/anything"]) for (const m of ["GET", "POST", "DELETE"]) assert.equal((await a.call(m, p)).status, 401, `${m} ${p}`);
    assert.equal((await a.asPeer("ebk1_aaaaaaaaaaaa_guessguessguessguessguess")("/api/ecosystem/v1/capabilities")).status, 401);
    // a key for Specular HQ; nothing shared yet
    const k = (await a.call("POST", "/api/ecosystem/keys", { app: "specular-hq" })).body;
    assert.match(k.key, /^ebk1_[a-f0-9]{12}_/);
    assert.ok(!JSON.stringify(await a.store.getMeta("eco.keys")).includes(k.key.split("_").slice(2).join("_")), "only a fingerprint is kept");
    const spq = a.asPeer(k.key);
    let caps = (await spq("/api/ecosystem/v1/capabilities")).body;
    assert.deepEqual(caps.offers, [], "all sharing starts off");
    assert.equal(caps.contract, CONTRACT);
    await a.call("POST", "/api/ecosystem/sync");
    assert.equal((await spq("/api/ecosystem/v1/changes")).body.events.length, 0);
    // the owner shares busy times and travel dates with Specular HQ
    await a.call("PUT", "/api/ecosystem/peers/specular-hq", { share: { "personal.availability": true, "personal.travel": true, "business.deadlines": true } });
    caps = (await spq("/api/ecosystem/v1/capabilities")).body;
    assert.deepEqual(caps.offers.sort(), ["personal.availability", "personal.travel"], "only Ash HQ's own categories can be shared");
    await a.call("POST", "/api/ecosystem/sync");
    // paging: 3 at a time, no gaps, no repeats
    let since = "0", got = [], pages = 0, r;
    do { r = (await spq(`/api/ecosystem/v1/changes?since=${since}&limit=3`)).body; got.push(...r.events); since = r.next; pages++; } while (r.more && pages < 20);
    assert.equal(got.length, 8, "7 busy blocks and 1 trip");
    assert.ok(pages >= 3);
    assert.equal(new Set(got.map((e) => e.recordId)).size, 8);
    for (const e of got) assert.equal(checkEnvelope(e).ok, true, "every event meets the contract");
    const text = JSON.stringify(got);
    for (const s of ["Dentist", "Harbour", "insurance", "Athens", "Greece", "Clinic"]) assert.ok(!text.includes(s), `${s} never leaves Ash HQ`);
    // incremental: nothing new → nothing
    assert.equal((await spq(`/api/ecosystem/v1/changes?since=${since}`)).body.events.length, 0);
    // a change at the source: one update event
    await a.store.putItem("event", "ev0", ev("ev0", { start: "2027-01-06", startTime: "16:00", endTime: "17:00" }));
    await a.call("POST", "/api/ecosystem/sync");
    r = (await spq(`/api/ecosystem/v1/changes?since=${since}`)).body;
    assert.equal(r.events.length, 1);
    assert.equal(r.events[0].op, "update");
    assert.equal(r.events[0].rev, 2);
    since = r.next;
    // unsharing travel: the peer gets tombstones so it removes its copy
    await a.call("PUT", "/api/ecosystem/peers/specular-hq", { share: { "personal.availability": true } });
    await a.call("POST", "/api/ecosystem/sync");
    r = (await spq(`/api/ecosystem/v1/changes?since=${since}`)).body;
    assert.deepEqual(r.events.map((e) => [e.category, e.op, e.payload]), [["personal.travel", "delete", null]]);
    // Entertainment OS can't read Specular's categories with its own key
    const ke = (await a.call("POST", "/api/ecosystem/keys", { app: "entertainment-os" })).body;
    const ent = a.asPeer(ke.key);
    assert.equal((await ent("/api/ecosystem/v1/changes?since=0")).body.events.length, 0, "permissions are per app, enforced by Ash HQ");
    // a bad cursor is refused, not guessed
    assert.equal((await spq("/api/ecosystem/v1/changes?since=nonsense")).status, 400);
    // the feed is sealed at rest
    const ext = await readFile(`${a.file}.ext.json`, "utf8").catch(() => "");
    if (ext) assert.ok(!ext.includes("allDay"), "event payloads are encrypted in storage");
  } finally { await a.close(); }
});

test("source: revocation, rotation with a grace period, expiry and rate limits", async () => {
  const clock = { t: T0 };
  const a = await boot({ clock });
  try {
    const k1 = (await a.call("POST", "/api/ecosystem/keys", { app: "specular-hq" })).body;
    const p1 = a.asPeer(k1.key);
    assert.equal((await p1("/api/ecosystem/v1/health")).status, 200);
    // rotate: the old key keeps working for the grace period, then stops
    const k2 = (await a.call("POST", "/api/ecosystem/keys", { app: "specular-hq", rotate: k1.id })).body;
    assert.equal((await p1("/api/ecosystem/v1/health")).status, 200, "still fine during the grace period");
    assert.equal((await a.asPeer(k2.key)("/api/ecosystem/v1/health")).status, 200);
    clock.t += 8 * 86_400_000;
    assert.equal((await p1("/api/ecosystem/v1/health")).status, 401, "the rotated key stopped after 7 days");
    assert.equal((await a.asPeer(k2.key)("/api/ecosystem/v1/health")).status, 200);
    // revoke: refused at once
    assert.equal((await a.call("DELETE", `/api/ecosystem/keys/${k2.id}`)).status, 200);
    assert.equal((await a.asPeer(k2.key)("/api/ecosystem/v1/health")).status, 401);
    // expiry
    const k3 = (await a.call("POST", "/api/ecosystem/keys", { app: "specular-hq" })).body;
    clock.t += 181 * 86_400_000;
    assert.equal((await a.asPeer(k3.key)("/api/ecosystem/v1/health")).status, 401, "expired");
    // rate limit
    const k4 = (await a.call("POST", "/api/ecosystem/keys", { app: "specular-hq" })).body;
    const p4 = a.asPeer(k4.key);
    let last;
    for (let i = 0; i < 121; i++) last = await p4("/api/ecosystem/v1/health");
    assert.equal(last.status, 429);
    assert.ok(Number(last.headers.get("retry-after")) > 0);
    // the overview never shows a key or a fingerprint
    const ov = (await a.call("GET", "/api/ecosystem")).body;
    const s = JSON.stringify(ov);
    assert.ok(!s.includes(k4.key.split("_").slice(2).join("_")) && !/"hash"/.test(s));
    assert.deepEqual(ov.peers["specular-hq"].keys.map((k) => k.state), ["expired", "revoked", "expired", "active"], "the rotated key has since passed its expiry too");
  } finally { await a.close(); }
});

/* ── Ash HQ as the receiver (mock peers) ──────────────────────────────── */
async function connected({ peerOpts = {}, receive = ["business.deadlines", "business.meetings"] } = {}) {
  const spq = mockPeer("specular-hq", peerOpts);
  const a = await boot({ peers: [spq] });
  await a.call("PUT", "/api/ecosystem/peers/specular-hq", { url: "https://specular-hq.mockpeer.dev", receive: Object.fromEntries(receive.map((c) => [c, true])) });
  await a.call("POST", "/api/ecosystem/peers/specular-hq/key", { key: spq.key });
  return { a, spq };
}
const bridged = async (a) => (await a.store.listItems("bridged")).filter((r) => !r.deleted);

test("receiver: import once, updates by revision, stale and repeated events ignored, deletes applied", async () => {
  const { a, spq } = await connected();
  try {
    assert.equal((await a.call("POST", "/api/ecosystem/peers/specular-hq/check")).body.ok, true);
    spq.emit("business.deadlines", "dl1", { title: "Pitch deck", due: "2027-01-09" });
    spq.emit("business.meetings", "m1", { title: "Client review", start: "2027-01-06T16:00:00Z", end: "2027-01-06T17:00:00Z" });
    let r = await a.call("POST", "/api/ecosystem/sync");
    assert.equal(r.body.status, "ok", JSON.stringify(r.body));
    assert.equal((await bridged(a)).length, 2);
    const dl = (await bridged(a)).find((x) => x.recordId === "dl1");
    assert.equal(dl.app, "specular-hq");
    assert.equal(dl.payload.title, "Pitch deck");
    // the same run again: nothing new, nothing duplicated
    r = await a.call("POST", "/api/ecosystem/sync");
    assert.equal((await a.store.listItems("bridged")).length, 2);
    // an update, a repeat of an old event id, and an out-of-order older revision
    spq.emit("business.deadlines", "dl1", { title: "Pitch deck v2", due: "2027-01-10" });
    spq.emit("business.deadlines", "dl1", { title: "Pitch deck (late copy)", due: "2027-01-08" }, { rev: 1, eventId: "spq.late" });
    spq.raw({ ...spq.emit("business.meetings", "m1", { title: "dup", start: "2027-01-06T16:00:00Z", end: "2027-01-06T17:00:00Z" }, { rev: 2, eventId: "spq.same" }) });
    r = await a.call("POST", "/api/ecosystem/sync");
    const rows = await bridged(a);
    assert.equal(rows.find((x) => x.recordId === "dl1").payload.title, "Pitch deck v2", "the stale older revision didn't overwrite");
    assert.equal(rows.find((x) => x.recordId === "m1").rev, 2);
    const st = (await a.store.getMeta("eco.status.specular-hq")).last;
    assert.ok(st.stale >= 1 && st.dupes >= 1, JSON.stringify(st));
    // a tombstone removes it
    spq.emit("business.deadlines", "dl1", null, { op: "delete" });
    await a.call("POST", "/api/ecosystem/sync");
    assert.equal((await bridged(a)).some((x) => x.recordId === "dl1"), false);
    // categories not chosen are never stored; a peer can't send another app's categories
    spq.emit("business.income", "inc1", { date: "2027-01-31", amountMinor: 100000, currency: "USD", kind: "distribution", status: "expected" });
    spq.raw({ schema: CONTRACT, source: "specular-hq", eventId: "spq.x1", recordId: "a1", type: "activity", category: "entertainment.activity", rev: 1, op: "create", at: "2027-01-05T10:00:00Z", payload: { kind: "watch", title: "x", start: "2027-01-05T10:00:00Z", minutes: 30 } });
    spq.raw({ schema: CONTRACT, source: "ash-hq", eventId: "echo.1", recordId: "busy-x", type: "busy", category: "personal.availability", rev: 1, op: "create", at: "2027-01-05T10:00:00Z", payload: { start: "2027-01-05T10:00:00Z", end: "2027-01-05T11:00:00Z" } });
    await a.call("POST", "/api/ecosystem/sync");
    const all = await a.store.listItems("bridged");
    assert.ok(!all.some((x) => x.category === "business.income"), "not chosen: not stored");
    assert.ok(!all.some((x) => x.category === "entertainment.activity" || x.category === "personal.availability"), "invalid or echoed: refused");
    const st2 = (await a.store.getMeta("eco.status.specular-hq")).last;
    assert.ok(st2.invalid >= 2 && st2.ignored >= 1, JSON.stringify(st2));
  } finally { await a.close(); }
});

test("receiver: a failure mid-sync keeps what committed with its cursor, and the next run resumes without duplicates", async () => {
  const { a, spq } = await connected();
  try {
    for (let i = 0; i < 450; i++) spq.emit("business.deadlines", `d${i}`, { title: `Deadline ${i}`, due: "2027-02-01" });
    spq.failPage = 3; // the first page succeeds, the second page fails (call 1 is the capability check's sibling: pages count changes calls)
    const r1 = await a.call("POST", "/api/ecosystem/sync");
    assert.notEqual(r1.body.status, "ok");
    const mid = (await bridged(a)).length;
    assert.ok(mid > 0 && mid < 450, `part of it committed (${mid})`);
    const cur = await a.store.getMeta("eco.cursor.specular-hq");
    // Sprint 12: since=0 is a paged snapshot (the contract); its cursor is the source's own "after record n"
    assert.equal(cur, `s.450.${mid}`, "the cursor sits exactly after what was saved");
    assert.equal((await a.store.getMeta("eco.sync.specular-hq")).snap.pages, mid / 200, "the snapshot's progress is stored with it");
    const r2 = await a.call("POST", "/api/ecosystem/sync");
    assert.equal(r2.body.status, "ok");
    assert.equal((await bridged(a)).length, 450, "resumed: all of it, nothing twice");
  } finally { await a.close(); }
});

test("receiver: outage, refused key, version mismatch and junk are reported; data kept; reconnection resumes", async () => {
  const { a, spq } = await connected();
  try {
    spq.emit("business.meetings", "m1", { title: "Standup", start: "2027-01-06T14:00:00Z", end: "2027-01-06T14:15:00Z" });
    await a.call("POST", "/api/ecosystem/sync");
    assert.equal((await bridged(a)).length, 1);
    for (const [mode, re] of [["down", /couldn't be reached/], ["500", /had a problem/], ["429", /slow down/], ["v2", /Not compatible/], ["garbage", /isn't JSON|can't read/]]) {
      spq.mode = mode;
      await a.call("POST", "/api/ecosystem/sync");
      const s = await a.store.getMeta("eco.status.specular-hq");
      assert.match(s.lastError, re, mode);
      assert.equal((await bridged(a)).length, 1, `${mode}: what was received is kept`);
    }
    spq.mode = null;
    spq.key = "a-new-key-the-peer-issued-0000000000";
    await a.call("POST", "/api/ecosystem/sync");
    assert.match((await a.store.getMeta("eco.status.specular-hq")).lastError, /refused Ash HQ's key/);
    await a.call("POST", "/api/ecosystem/peers/specular-hq/key", { key: spq.key });
    spq.emit("business.meetings", "m2", { title: "Retro", start: "2027-01-07T14:00:00Z", end: "2027-01-07T15:00:00Z" });
    await a.call("POST", "/api/ecosystem/sync");
    const s = await a.store.getMeta("eco.status.specular-hq");
    assert.equal(s.lastError, null);
    assert.equal((await bridged(a)).length, 2, "reconnected and caught up");
    assert.ok(s.history.length >= 6, "each attempt is in the history");
  } finally { await a.close(); }
});

test("receiver: a compacted cursor resyncs from a snapshot; deletions missed meanwhile are applied; new categories rewind", async () => {
  const { a, spq } = await connected({ receive: ["business.deadlines"] });
  try {
    spq.emit("business.deadlines", "keep", { title: "Keep", due: "2027-02-01" });
    spq.emit("business.deadlines", "gone", { title: "Gone", due: "2027-02-01" });
    await a.call("POST", "/api/ecosystem/sync");
    assert.equal((await bridged(a)).length, 2);
    spq.emit("business.deadlines", "gone", null, { op: "delete" });
    spq.emit("business.deadlines", "new", { title: "New", due: "2027-02-02" });
    spq.compact(4); // the peer dropped its history up to its latest event, past our cursor
    await a.call("POST", "/api/ecosystem/sync");
    assert.deepEqual((await bridged(a)).map((x) => x.recordId).sort(), ["keep", "new"], "the snapshot brought the new one and the missed delete");
    // a category switched on later: its earlier events come through (the cursor rewinds to a snapshot)
    spq.emit("business.meetings", "m1", { title: "Planning", start: "2027-01-08T15:00:00Z", end: "2027-01-08T16:00:00Z" });
    await a.call("POST", "/api/ecosystem/sync");
    assert.ok(!(await bridged(a)).some((x) => x.category === "business.meetings"), "not chosen yet");
    await a.call("PUT", "/api/ecosystem/peers/specular-hq", { receive: { "business.deadlines": true, "business.meetings": true } });
    await a.call("POST", "/api/ecosystem/sync");
    assert.ok((await bridged(a)).some((x) => x.recordId === "m1"), "earlier meeting arrived after opting in");
    assert.equal((await a.call("GET", "/api/ecosystem")).body.peers["specular-hq"].url, "https://specular-hq.mockpeer.dev", "saving only the receive choices kept the address");
    assert.equal((await bridged(a)).filter((x) => x.recordId === "keep").length, 1, "no duplicates from the rewind");
  } finally { await a.close(); }
});

test("receiver: the import and the cursor are one write (a failed write leaves both as they were)", async () => {
  const { a, spq } = await connected();
  try {
    spq.emit("business.deadlines", "d1", { title: "One", due: "2027-02-01" });
    a.store.failWrite = (entries) => { if (entries.some((e) => e.meta === "eco.cursor.specular-hq")) throw new Error("disk full (simulated)"); };
    await a.call("POST", "/api/ecosystem/sync");
    a.store.failWrite = null;
    assert.equal((await bridged(a)).length, 0);
    const c0 = await a.store.getMeta("eco.cursor.specular-hq");
    assert.ok(c0 === null || c0 === "0", `cursor didn't move without the data (${c0})`);
    await a.call("POST", "/api/ecosystem/sync");
    assert.equal((await bridged(a)).length, 1);
  } finally { await a.close(); }
});

test("disconnect: keys revoked, cursor forgotten, received data deleted only if asked; nothing runs while not connected", async () => {
  const { a, spq } = await connected();
  try {
    const k = (await a.call("POST", "/api/ecosystem/keys", { app: "specular-hq" })).body;
    spq.emit("business.deadlines", "d1", { title: "One", due: "2027-02-01" });
    await a.call("POST", "/api/ecosystem/sync");
    assert.equal((await bridged(a)).length, 1);
    let r = await a.call("DELETE", "/api/ecosystem/peers/specular-hq", { deleteData: false });
    assert.equal(r.status, 200);
    assert.equal((await bridged(a)).length, 1, "kept, as chosen");
    assert.equal((await a.asPeer(k.key)("/api/ecosystem/v1/health")).status, 401, "Ash HQ's key for it is revoked");
    const calls = spq.calls;
    await a.call("POST", "/api/ecosystem/sync");
    assert.equal(spq.calls, calls, "a disconnected app isn't contacted");
    // reconnect, then disconnect deleting the data
    await a.call("PUT", "/api/ecosystem/peers/specular-hq", { url: "https://specular-hq.mockpeer.dev", receive: { "business.deadlines": true } });
    await a.call("POST", "/api/ecosystem/peers/specular-hq/key", { key: spq.key });
    r = await a.call("DELETE", "/api/ecosystem/peers/specular-hq", { deleteData: true });
    assert.equal((await a.store.listItems("bridged")).length, 0);
    // an address that isn't public https is refused
    assert.equal((await a.call("PUT", "/api/ecosystem/peers/specular-hq", { url: "http://10.0.0.5/api" })).status, 400);
    assert.equal((await a.call("PUT", "/api/ecosystem/peers/specular-hq", { url: "https://localhost/api" })).status, 400);
  } finally { await a.close(); }
});

test("every inbound category Ash HQ accepts has a schema and a use; the two directions never overlap", () => {
  for (const [c, d] of Object.entries(CATEGORIES)) {
    assert.ok(SCHEMAS[d.type], `${c} has a payload schema`);
    assert.ok(d.use && d.label, `${c} says what it's for`);
    assert.notEqual(d.from, d.to);
  }
  assert.ok(INBOUND("specular-hq").length >= 10 && INBOUND("entertainment-os").length >= 9);
  assert.ok(OUTBOUND("specular-hq").length >= 5 && OUTBOUND("entertainment-os").length >= 5);
});

test("the machine-readable contract in docs/ecosystem is generated from the code and up to date; fixtures behave", async () => {
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, ["scripts/ecosystem-spec.mjs", "--check"], { cwd: root, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  for (const f of ["valid-page", "valid-entertainment-page", "valid-ash-hq-page"]) {
    const page = JSON.parse(await readFile(join(root, "docs/ecosystem/fixtures", `${f}.json`), "utf8"));
    for (const e of page.events) assert.equal(checkEnvelope(e).ok, true, `${f}: ${e.category}`);
  }
  const invalid = JSON.parse(await readFile(join(root, "docs/ecosystem/fixtures/invalid-events.json"), "utf8"));
  for (const x of invalid) assert.equal(checkEnvelope(x.event).ok, false, x.why);
  const api = JSON.parse(await readFile(join(root, "docs/ecosystem/openapi.json"), "utf8"));
  assert.deepEqual(Object.keys(api.paths).sort(), ["/api/ecosystem/v1/capabilities", "/api/ecosystem/v1/changes", "/api/ecosystem/v1/health"]);
});
