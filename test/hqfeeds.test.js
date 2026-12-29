// Sprint 02, milestone 3: calendar subscriptions. Read-only, the address never leaves the
// server, nothing private can be reached, refreshing never duplicates, failures keep the last copy.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { isPrivateIp, checkFeedUrl, guardedLookup, isFeedEvent } from "../server/calfeeds.mjs";
import { parseICS } from "../js/hq/ics.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SECRET_URL = "https://calendar.example.com/calendar/ical/me%40example.com/private-abc123secret/basic.ics";
const ics = (events) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${events.join("")}END:VCALENDAR\r\n`;
const vevent = (uid, start, summary, extra = "") => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART:${start}\r\nDTEND:${start.replace(/T(\d\d)/, (m, h) => `T${String(+h + 1).padStart(2, "0")}`)}\r\nSUMMARY:${summary}\r\n${extra}END:VEVENT\r\n`;

let feedText = ics([vevent("a@x", "20261230T090000Z", "Standup"), vevent("b@x", "20261231T150000Z", "Review")]);
let feedFails = false;
const calFetch = async (url) => { if (feedFails) throw new Error("The calendar refused (404). The link may have been reset or removed at its source."); assert.equal(url, SECRET_URL); return feedText; };

let dir, server, base, store;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-feeds-"));
  store = await openStore({ file: join(dir, "data.json") });
  server = await createApp({ store, root, password: "", secret: "f".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, calFetch });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
  await store.setMeta("notifySettings", { timeZone: "America/New_York" });
});
after(async () => { await new Promise((r) => server.close(r)); await rm(dir, { recursive: true, force: true }); });
const call = async (method, path, body) => {
  const res = await fetch(`${base}${path}`, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, body: (() => { try { return JSON.parse(text); } catch { return null; } })() };
};

test("only public https addresses can be subscribed to", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.9", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ["8.8.8.8", "142.250.80.46", "2606:4700::1111"]) assert.equal(isPrivateIp(ip), false, ip);
  assert.ok(checkFeedUrl("http://example.com/a.ics") instanceof Error, "plain http");
  assert.ok(checkFeedUrl("https://user:pw@example.com/a.ics") instanceof Error, "credentials in the address");
  assert.ok(checkFeedUrl("https://example.com:8443/a.ics") instanceof Error, "other ports");
  assert.ok(checkFeedUrl("https://localhost/a.ics") instanceof Error);
  assert.ok(checkFeedUrl("https://127.0.0.1/a.ics") instanceof Error);
  assert.ok(checkFeedUrl("https://[::1]/a.ics") instanceof Error);
  assert.ok(checkFeedUrl("https://169.254.169.254/latest/meta-data") instanceof Error, "cloud metadata");
  assert.ok(checkFeedUrl("ftp://example.com/a.ics") instanceof Error);
  assert.equal(checkFeedUrl("webcal://calendar.example.com/a.ics").toString(), "https://calendar.example.com/a.ics", "webcal becomes https");
  assert.ok(!(checkFeedUrl(SECRET_URL) instanceof Error));
});

test("a name that resolves to a private address is refused at connection time", async () => {
  const err = await new Promise((resolve) => guardedLookup("localhost", {}, (e) => resolve(e)));
  assert.equal(err?.code, "EPRIVATE");
});

test("subscribing reads the calendar once, stores read-only events, and never shows the address", async () => {
  assert.equal((await call("POST", "/api/calfeeds", { name: "Work", url: "https://127.0.0.1/x.ics" })).status, 400);
  const r = await call("POST", "/api/calfeeds", { name: "Work", url: SECRET_URL });
  assert.equal(r.status, 200);
  assert.equal(r.body.count, 2);
  assert.ok(!r.text.includes("private-abc123secret"), "the token isn't sent back");
  const list = await call("GET", "/api/calfeeds");
  assert.equal(list.body.feeds[0].host, "calendar.example.com");
  assert.ok(!list.text.includes("private-abc123secret"));
  assert.equal((await call("POST", "/api/calfeeds", { name: "Again", url: SECRET_URL })).status, 409, "the same calendar twice");

  const st = (await call("GET", "/api/state")).body;
  assert.ok(!JSON.stringify(st).includes("private-abc123secret"), "not in the page's state either");
  const evs = st.library.events;
  assert.equal(evs.length, 2);
  assert.ok(evs.every((e) => isFeedEvent(e.id) && e.sub === list.body.feeds[0].id && e.feed === "Work" && e.source === "external"));
  const standup = evs.find((e) => e.title === "Standup");
  assert.equal(standup.startTime, "04:00", "09:00 UTC is 04:00 in the owner's New York time");
  assert.equal(standup.tz, "America/New_York");

  // read-only: neither edits nor deletes get through
  assert.equal((await call("PUT", `/api/items/event/${standup.id}`, { ...standup, title: "Changed" })).status, 409);
  assert.equal((await call("DELETE", `/api/items/event/${standup.id}`)).status, 409);
});

test("refreshing updates and removes without duplicating; a failed refresh keeps the last good copy", async () => {
  const id = (await call("GET", "/api/calfeeds")).body.feeds[0].id;
  feedText = ics([vevent("a@x", "20261230T100000Z", "Standup (moved)"), vevent("c@x", "20270104T140000Z", "Planning")]);
  const r = await call("POST", `/api/calfeeds/${id}/refresh`, {});
  assert.equal(r.status, 200);
  assert.equal(r.body.results[0].removed, 1);
  let evs = (await call("GET", "/api/state")).body.library.events;
  assert.deepEqual(evs.map((e) => e.title).sort(), ["Planning", "Standup (moved)"]);
  await call("POST", `/api/calfeeds/${id}/refresh`, {});
  assert.equal((await call("GET", "/api/state")).body.library.events.length, 2, "no duplicates");

  feedFails = true;
  const bad = await call("POST", `/api/calfeeds/${id}/refresh`, {});
  assert.equal(bad.body.results[0].ok, false);
  const f = (await call("GET", "/api/calfeeds")).body.feeds[0];
  assert.match(f.lastError, /refused/);
  assert.ok(!f.lastError.includes("secret"));
  evs = (await call("GET", "/api/state")).body.library.events;
  assert.equal(evs.length, 2, "events stay when a refresh fails");
  feedFails = false;
});

test("the address isn't in backups or the off-site copy; disconnecting removes the events and forgets it", async () => {
  await call("POST", "/api/backups", {});
  const snaps = (await call("GET", "/api/backups")).body.snapshots;
  const dl = await fetch(`${base}/api/backups/${snaps[0].id}/download`);
  const backup = await dl.text();
  assert.ok(!backup.includes("private-abc123secret"), "not in a backup");
  assert.ok(backup.includes("Standup"), "the events themselves are backed up");

  const id = (await call("GET", "/api/calfeeds")).body.feeds[0].id;
  const r = await call("DELETE", `/api/calfeeds/${id}`);
  assert.equal(r.body.removed, 2);
  assert.equal((await call("GET", "/api/calfeeds")).body.feeds.length, 0);
  assert.equal(((await call("GET", "/api/state")).body.library.events || []).length, 0);
  assert.equal(await store.getMeta("calfeeds").then((l) => l.length), 0, "the address is gone from the server too");
});

test(".ics: excluded dates, a changed occurrence and counts come through", () => {
  const text = ics([
    vevent("s@x", "20261228T140000Z", "Weekly sync", "RRULE:FREQ=WEEKLY;COUNT=10\r\nEXDATE:20270104T140000Z\r\n"),
    `BEGIN:VEVENT\r\nUID:s@x\r\nRECURRENCE-ID:20270111T140000Z\r\nDTSTART:20270111T160000Z\r\nDTEND:20270111T170000Z\r\nSUMMARY:Weekly sync (later)\r\nEND:VEVENT\r\n`,
  ]);
  const { events } = parseICS(text, "Work", { tz: "UTC" });
  const series = events.find((e) => e.recur);
  assert.equal(series.recur.count, 10);
  assert.deepEqual(series.recur.skip, ["2027-01-04", "2027-01-11"]);
  const moved = events.find((e) => !e.recur);
  assert.equal(moved.start, "2027-01-11");
  assert.equal(moved.startTime, "16:00");
  assert.equal(moved.extId, "s@x#2027-01-11");
});
