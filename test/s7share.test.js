// Sprint 07, milestone 13: sharing a trip. Only the ticked parts go; the server checks the copy again; a link
// shows the frozen copy and nothing else, expires, can be turned off, and needs a recent sign-in to create.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { DATA_META } from "../server/backup.mjs";
import { buildShare, cleanShare, shareBody, shareHtml, shareText, shareIcs, SHARE_PARTS } from "../js/hq/share.js";

const trip = { id: "tr_1", name: "Lisbon <b>& Sintra</b>", start: "2027-05-01", end: "2027-05-03", destTz: "Europe/Lisbon", with: ["p_k"], destinations: [{ name: "Lisbon", country: "Portugal" }],
  itinerary: [{ id: "a", date: "2027-05-02", time: "10:00", end: "12:00", title: "Tram 28", location: "Martim Moniz" }, { id: "b", date: "2027-05-02", time: "11:00", title: "Backup", alt: true }],
  packing: [{ id: "k1", text: "Passport" }, { id: "k2", text: "My meds", who: "me" }, { id: "k3", text: "Kim's camera", who: "p_k" }],
  highlights: [{ id: "h", title: "Sunset", rating: 5 }], memories: "private reflections", notes: "private notes" };
const reservations = [
  { id: "r1", tripId: "tr_1", type: "flight", name: "SFO–LIS", confirmation: "SECRET1", status: "confirmed", segments: [{ carrier: "TP", number: "1", from: "SFO", to: "LIS", dep: "2027-05-01T08:00", arr: "2027-05-01T22:00" }] },
  { id: "r2", tripId: "tr_1", type: "lodging", name: "Casa", location: "Rua 1", start: "2027-05-01T15:00", end: "2027-05-03T11:00", confirmation: "SECRET2", status: "confirmed" },
  { id: "r3", tripId: "tr_other", type: "lodging", name: "Another trip's hotel", status: "confirmed" },
];
const names = { me: "Me", p_k: "Kim" };

test("a share holds only the parts ticked; confirmation numbers and private notes stay out by default", () => {
  const c = buildShare(trip, { reservations, names });
  const s = JSON.stringify(c);
  assert.deepEqual(c.parts, ["itinerary", "bookings", "stays"]);
  for (const secret of ["SECRET1", "SECRET2", "private reflections", "private notes", "Another trip", "My meds"]) assert.ok(!s.includes(secret), secret);
  assert.equal(c.plan[1].items.length, 1, "alternatives aren't shared");
  const withRefs = buildShare(trip, { reservations, names, parts: { confirmations: true, packing: true }, forWho: "p_k" });
  assert.ok(JSON.stringify(withRefs).includes("SECRET1"));
  assert.deepEqual(withRefs.packing.map((x) => x.text), ["Passport", "Kim's camera"]);
  const money = buildShare(trip, { reservations, names, parts: { itinerary: false, bookings: false, stays: false, money: true }, money: { currency: "USD", total: 900, owedToMe: { p_k: 150 }, iOwe: {} } });
  assert.deepEqual(money.parts, ["money"]); assert.equal(money.money.balances[0].who, "Kim");
  assert.ok(Object.values(SHARE_PARTS).every((p) => p.label && p.hint));
});

test("the server's check keeps the known shape only; every output is escaped", () => {
  const c = buildShare(trip, { reservations, names });
  const dirty = { ...c, extra: "x", parts: [...c.parts, "secrets"], plan: [{ date: "2027-05-02", items: [{ time: "10:00", title: "<script>alert(1)</script>", evil: 1 }] }, { date: "bad" }], stays: [{ name: "Casa", ref: "SHOULD_DROP" }] };
  const clean = cleanShare(dirty);
  assert.equal(clean.extra, undefined); assert.deepEqual(clean.parts, ["itinerary", "bookings", "stays"]);
  assert.equal(clean.plan.length, 1); assert.equal(clean.plan[0].items[0].evil, undefined);
  assert.equal(clean.stays[0].ref, undefined, "a confirmation number needs the confirmations part");
  assert.equal(cleanShare({ v: 2 }), null); assert.equal(cleanShare(null), null);
  const html = shareBody(clean);
  assert.ok(!html.includes("<script>")); assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(shareHtml(clean).includes('name="robots" content="noindex'));
  assert.ok(!/<script/i.test(shareHtml(clean)));
  assert.match(shareText(c), /DAY BY DAY/);
  const ics = shareIcs(c, { now: new Date("2027-01-01T00:00:00Z") });
  assert.match(ics, /DTSTART;TZID=Europe\/Lisbon:20270502T100000/); assert.match(ics, /SUMMARY:Tram 28/);
});

/* ── links on the server ── */
const PASSWORD = "a long scratch password";
let dir, server, base, cookie = "", clock = Date.parse("2027-01-10T12:00:00Z");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-s7share-"));
  const store = await openStore({ file: join(dir, "data.json") });
  server = await createApp({ store, root, password: PASSWORD, secret: "h".repeat(32), requireAuth: true, backupSchedule: false, now: () => clock });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
  const r = await fetch(`${base}/login`, { method: "POST", body: `password=${encodeURIComponent(PASSWORD)}`, redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" } });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
// shutdown() waits for work in flight and flushes the store before the folder goes (an rm racing a delayed write was the ENOTEMPTY flake)
after(async () => { await server.shutdown(); await rm(dir, { recursive: true, force: true }); });
const call = async (method, path, body) => {
  const res = await fetch(`${base}${path}`, { method, headers: { cookie, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};

test("a link shows the copy only, expires, can be turned off, and its token is never stored or listed", async () => {
  const copy = buildShare(trip, { reservations, names });
  assert.equal((await call("POST", "/api/shares", { tripId: "tr_1", copy, days: 7 })).status, 400, "publishing needs confirming");
  const made = await call("POST", "/api/shares", { tripId: "tr_1", copy, days: 7, confirm: true, label: "For Kim" });
  assert.equal(made.status, 200); assert.match(made.body.path, /^\/s\/[A-Za-z0-9_-]{40,}$/);
  const page = await fetch(base + made.body.path);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes("Lisbon &lt;b&gt;&amp; Sintra&lt;/b&gt;")); assert.ok(html.includes("Tram 28"));
  assert.ok(!html.includes("SECRET1") && !html.includes("private"));
  assert.ok(!/<script/i.test(html));
  assert.match(page.headers.get("content-security-policy"), /default-src 'none'/);
  assert.match(page.headers.get("x-robots-tag"), /noindex/);
  assert.equal(page.headers.get("referrer-policy"), "no-referrer");
  // listed without anything secret
  const l = await call("GET", "/api/shares");
  const row = l.body.shares[0];
  assert.equal(row.views, 1); assert.equal(row.label, "For Kim");
  assert.equal(row.fp, undefined); assert.equal(row.box, undefined);
  const raw = await readFile(join(dir, "data.json"), "utf8");
  assert.ok(!raw.includes(made.body.path.slice(3)), "the token itself isn't stored");
  assert.ok(!raw.includes("Tram 28"), "the copy is sealed at rest");
  // expiry
  clock += 8 * 86_400_000;
  assert.equal((await fetch(base + made.body.path)).status, 410);
  clock -= 8 * 86_400_000;
  // revoke
  assert.equal((await call("DELETE", `/api/shares/${row.id}`)).status, 200);
  assert.equal((await fetch(base + made.body.path)).status, 404);
  assert.equal((await fetch(`${base}/s/${"x".repeat(43)}`)).status, 404);
  assert.ok(!DATA_META.includes("shares"), "links aren't carried into backups");
});

test("creating a link needs a recent sign-in, and a session at all", async () => {
  const copy = buildShare(trip, { reservations, names });
  const anon = await fetch(`${base}/api/shares`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tripId: "tr_1", copy, confirm: true }) });
  assert.equal(anon.status, 401);
  clock += 11 * 60_000; // past the 10-minute window
  const stale = await call("POST", "/api/shares", { tripId: "tr_1", copy, days: 7, confirm: true });
  assert.equal(stale.status, 403); assert.ok(stale.body.reauth);
  clock -= 11 * 60_000;
});
