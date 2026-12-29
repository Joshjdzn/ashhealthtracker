// Sprint 03, milestone 3: the Google Calendar connector, against the stand-in API
// (server/fakegoogle.mjs, via a synthetic account). No real calendar is touched.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { fromGoogle, toGoogle, recurToRRULE, zoneParts, exdates, gEventId } from "../js/hq/gcalmap.js";
import { groupOf } from "../js/hq/records.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir, server, base, store, conn;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-gcal-"));
  store = await openStore({ file: join(dir, "data.json") });
  await store.setMeta("notifySettings", { timeZone: "America/Los_Angeles" });
  server = await createApp({ store, root, password: "", secret: "c".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { await new Promise((r) => server.close(r)); await store.close(); await rm(dir, { recursive: true, force: true }); });
const call = async (method, path, body) => {
  const res = await fetch(`${base}${path}`, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: (() => { try { return JSON.parse(text); } catch { return null; } })(), text };
};
const events = async () => (await store.listItems("event")).filter((e) => e.gcal);

test("a calendar sync brings Google events in as ordinary events, with repeats, guests and privacy", async () => {
  conn = (await call("POST", "/api/connections/synthetic", { preset: "personal" })).body.id;
  const r = await call("POST", `/api/connections/${conn}/sync`, { service: "calendar" });
  assert.equal(r.body.results.calendar.ok, true, r.text);
  const evs = await events();
  assert.equal(evs.length, 7, "six personal events (one an invitation) and the family dinner");
  const yoga = evs.find((e) => e.title === "Yoga");
  // Tuesdays and Thursdays where Google applies them (the event's own zone: the stand-in writes UTC instants);
  // in Los Angeles that can be the evening before, and the weekdays move with it
  const gp2 = new Date(Date.now()); gp2.setDate(gp2.getDate() + 1); gp2.setHours(7, 0, 0, 0);
  const shift = Math.round((Date.parse(`${yoga.start}T12:00:00Z`) - Date.parse(`${gp2.toISOString().slice(0, 10)}T12:00:00Z`)) / 86400000);
  assert.deepEqual(yoga.recur, { freq: "weekly", interval: 1, days: [2, 4].map((d) => (d + shift + 7) % 7).sort() });
  assert.equal(evs.find((e) => e.title === "Therapy").private, true, "private at Google, private here");
  const coffee = evs.find((e) => e.title === "Coffee with Priya");
  assert.equal(coffee.attendees.length, 2);
  assert.ok(coffee.attendees.some((a) => a.self && a.status === "accepted"));
  assert.equal(evs.find((e) => e.title === "Mom's birthday").allDay, true);
  assert.equal(evs.find((e) => e.title === "Family dinner").feed, "Family");
  const inv = evs.find((e) => e.title === "Book club at Priya's");
  assert.equal(inv.organizer, "priya@mail.example");
  assert.equal(inv.attendees.find((a) => a.self).status, "needsAction", "an invitation waiting for your answer");
  const rsvp = await call("POST", "/api/calendar/rsvp", { id: inv.id, response: "tentative" });
  assert.equal(rsvp.status, 200, rsvp.text);
  assert.equal(rsvp.body.item.attendees.find((a) => a.self).status, "tentative");
  assert.equal(groupOf("event", coffee), "calendars", "outside-calendar privacy group");
  const cals = await call("GET", "/api/calendar/calendars");
  assert.deepEqual(cals.body.accounts[0].calendars.map((c) => c.name), ["Personal", "Family"]);
  const again = await call("POST", `/api/connections/${conn}/sync`, { service: "calendar" });
  assert.equal(again.body.results.calendar.changed, 0, "an incremental sync with nothing new changes nothing");
});

test("changes made in Google arrive; your edits go to Google first; a stale edit is refused", async () => {
  const before = await events();
  const dental = before.find((e) => e.title === "Dental cleaning");
  const fake = (await import("../server/connections.mjs")); void fake;
  // edit here (the synthetic account may change events): it's patched at "Google", then kept
  const put = await call("PUT", `/api/items/event/${dental.id}`, { ...dental, title: "Dental cleaning (moved)", startTime: "15:00", endTime: "16:00", _base: dental.updatedAt });
  assert.equal(put.status, 200, put.text);
  assert.equal(put.body.item.title, "Dental cleaning (moved)");
  assert.equal(put.body.item.startTime, "15:00");
  assert.notEqual(put.body.item.etag, dental.etag, "Google's new version is kept");
  // a stale edit (older etag) is refused, nothing overwritten
  const stale = await call("PUT", `/api/items/event/${dental.id}`, { ...dental, title: "Stale", _base: dental.updatedAt });
  assert.equal(stale.status, 409);
  assert.equal((await store.getItem("event", dental.id)).title, "Dental cleaning (moved)");
});

test("creating with guests sends invitations only when asked, adds a video link, and never duplicates an email", async () => {
  const ev = { title: "Lunch with Dana", start: "2027-01-05", startTime: "12:30", endTime: "13:30", attendees: [{ email: "dana@clientco.example" }], fromMail: `${conn}:t-lunch` };
  const quiet = await call("POST", "/api/calendar/create", { conn, cal: "you@personal.example", event: { ...ev, fromMail: undefined, title: "Hold" }, sendUpdates: "none" });
  assert.equal(quiet.status, 200, quiet.text);
  const made = await call("POST", "/api/calendar/create", { conn, cal: "you@personal.example", event: ev, sendUpdates: "all", meet: true });
  assert.equal(made.status, 200, made.text);
  assert.match(made.body.item.video, /^https:\/\/meet\.example\//);
  assert.equal(made.body.item.attendees[0].email, "dana@clientco.example");
  assert.equal(made.body.item.fromMail, ev.fromMail);
  const dup = await call("POST", "/api/calendar/create", { conn, cal: "you@personal.example", event: ev, sendUpdates: "all" });
  assert.equal(dup.status, 409, "the same email twice is one event");
  // answering an invitation changes only your own entry
  const coffee = (await events()).find((e) => e.title === "Coffee with Priya");
  const rsvp = await call("POST", "/api/calendar/rsvp", { id: coffee.id, response: "declined" });
  assert.equal(rsvp.status, 200, rsvp.text);
  assert.equal(rsvp.body.item.attendees.find((a) => a.self).status, "declined");
  assert.equal(rsvp.body.item.attendees.find((a) => !a.self).status, "accepted", "the other guest is untouched");
  // deleting goes to Google, then here
  const del = await call("DELETE", `/api/items/event/${made.body.item.id}?notify=all`);
  assert.equal(del.status, 200);
  assert.equal(await store.getItem("event", made.body.item.id), null);
});

test("an expired sync token re-reads in full without duplicates; disconnecting removes the copies", async () => {
  const list = await store.getMeta("connections");
  const c = list.find((x) => x.id === conn);
  for (const k of Object.keys(c.services.calendar.cp.tokens)) c.services.calendar.cp.tokens[k] = "st-0";
  await store.setMeta("connections", list);
  const n = (await events()).length;
  const r = await call("POST", `/api/connections/${conn}/sync`, { service: "calendar" });
  assert.equal(r.body.results.calendar.ok, true, r.text);
  assert.equal((await events()).length, n);
  // switching a calendar off removes its copies
  await call("PUT", `/api/connections/${conn}`, { services: { calendar: { options: { cals: { "family@group.calendar.example": false } } } } });
  await call("POST", `/api/connections/${conn}/sync`, { service: "calendar" });
  assert.ok(!(await events()).some((e) => e.feed === "Family"));
  await call("DELETE", `/api/connections/${conn}`);
  assert.equal((await events()).length, 0);
});

test("read-only connections can't change Google events", async () => {
  await store.putItem("event", "ev_gaaaaaa_x1", { id: "ev_gaaaaaa_x1", title: "Read only", start: "2027-01-01", gcal: "caaaaaaaa|cal|x1", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" });
  const r = await call("PUT", "/api/items/event/ev_gaaaaaa_x1", { title: "Changed", start: "2027-01-01" });
  assert.equal(r.status, 409);
});

/* ── the mapping ── */
test("Google ⇄ Ash HQ mapping: time zones, all-day ends, repeats, exceptions, guests", () => {
  assert.deepEqual(zoneParts("2026-12-30T19:30:00Z", "America/Los_Angeles"), { date: "2026-12-30", time: "11:30" });
  assert.deepEqual(zoneParts("2026-12-31T07:30:00Z", "America/Los_Angeles"), { date: "2026-12-30", time: "23:30" });
  const allDay = fromGoogle({ id: "a", start: { date: "2027-01-02" }, end: { date: "2027-01-05" }, summary: "Trip" }, { connId: "c1", calId: "k" });
  assert.equal(allDay.allDay, true);
  assert.equal(allDay.end, "2027-01-04", "Google's end date is exclusive");
  const one = fromGoogle({ id: "b", start: { date: "2027-01-02" }, end: { date: "2027-01-03" } }, { connId: "c1", calId: "k" });
  assert.equal(one.end, undefined);
  assert.equal(one.title, "(No title)");
  const rep = fromGoogle({ id: "r", start: { dateTime: "2027-01-04T17:00:00Z" }, end: { dateTime: "2027-01-04T18:00:00Z" }, recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO", "EXDATE;TZID=America/Los_Angeles:20270111T090000"] }, { connId: "c1", calId: "k", tz: "America/Los_Angeles" });
  assert.deepEqual(rep.recur, { freq: "weekly", interval: 1, days: [1], skip: ["2027-01-11"] });
  const odd = fromGoogle({ id: "o", start: { date: "2027-01-01" }, end: { date: "2027-01-02" }, recurrence: ["RRULE:FREQ=MONTHLY;BYDAY=1MO"] }, { connId: "c1", calId: "k" });
  assert.equal(odd.recur, undefined);
  assert.match(odd.notes, /open it in Google Calendar/);
  assert.deepEqual(exdates(["EXDATE;VALUE=DATE:20270101,20270108"]), ["2027-01-01", "2027-01-08"]);
  const body = toGoogle({ title: "Standup", start: "2027-01-04", startTime: "09:30", recur: { freq: "weekdays", skip: ["2027-01-06"] }, attendees: [{ email: "a@x.example", optional: true }], remind: 10, private: true }, "America/Los_Angeles");
  assert.deepEqual(body.start, { dateTime: "2027-01-04T09:30:00", timeZone: "America/Los_Angeles" });
  assert.deepEqual(body.end, { dateTime: "2027-01-04T10:30:00", timeZone: "America/Los_Angeles" }, "an hour when no end is given");
  assert.equal(body.recurrence[0], "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR");
  assert.match(body.recurrence[1], /^EXDATE;TZID=America\/Los_Angeles:20270106T093000$/);
  assert.deepEqual(body.attendees, [{ email: "a@x.example", optional: true }]);
  assert.equal(body.visibility, "private");
  assert.deepEqual(toGoogle({ title: "Off", allDay: true, start: "2027-01-02", end: "2027-01-04" }).end, { date: "2027-01-05" });
  assert.equal(recurToRRULE({ freq: "monthly", interval: 2, until: "2027-12-31" }), "RRULE:FREQ=MONTHLY;INTERVAL=2;UNTIL=20271231");
  assert.equal(recurToRRULE({ freq: "months" }), null, "rules Google can't express aren't guessed");
  assert.equal(gEventId("c1a2b3c4d", "cal", "e"), gEventId("c1a2b3c4d", "cal", "e"));
  assert.notEqual(gEventId("c1a2b3c4d", "cal", "e"), gEventId("c1a2b3c4d", "cal2", "e"));
});

test("free/busy: a guest who shares their calendar is known, anyone else is unknown (never free)", async () => {
  const id = (await call("POST", "/api/connections/synthetic", { preset: "personal", name: "Freebusy" })).body.id;
  const from = new Date(), to = new Date(Date.now() + 7 * 86400000);
  const r = await call("POST", "/api/calendar/freebusy", { emails: ["priya@mail.example", "stranger@else.example", "not an email"], from: from.toISOString(), to: to.toISOString() });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.people.length, 2, "invalid addresses are dropped");
  const priya = r.body.people.find((p) => p.email === "priya@mail.example");
  assert.equal(priya.known, true);
  assert.ok(priya.busy.length >= 2 && priya.busy.every((b) => b.start && b.end && !b.summary), "busy times only, no details");
  const stranger = r.body.people.find((p) => p.email === "stranger@else.example");
  assert.equal(stranger.known, false);
  assert.match(stranger.why, /isn't shared/);
  const tooLong = await call("POST", "/api/calendar/freebusy", { emails: ["priya@mail.example"], from: from.toISOString(), to: new Date(Date.now() + 90 * 86400000).toISOString() });
  assert.equal(tooLong.status, 400);
  await call("DELETE", `/api/connections/${id}`);
});

test("a calendar marked private makes every event from it private, and unmarking restores Google's own setting", async () => {
  const id = (await call("POST", "/api/connections/synthetic", { preset: "personal", name: "Privacy" })).body.id;
  await call("POST", `/api/connections/${id}/sync`, { service: "calendar" });
  const mine = async () => (await store.listItems("event")).filter((e) => String(e.gcal || "").startsWith(`${id}|`));
  const fam = "family@group.calendar.example";
  assert.equal((await mine()).find((e) => e.title === "Family dinner").private, undefined);
  await call("PUT", `/api/connections/${id}`, { services: { calendar: { options: { priv: { [fam]: true } } } } });
  await call("POST", `/api/connections/${id}/sync`, { service: "calendar" });
  let evs = await mine();
  assert.equal(evs.find((e) => e.title === "Family dinner").private, true);
  assert.equal(groupOf("event", evs.find((e) => e.title === "Family dinner")), "private", "private events are their own group");
  assert.equal(evs.find((e) => e.title === "Dental cleaning").private, undefined, "other calendars unchanged");
  const cals = await call("GET", "/api/calendar/calendars");
  assert.equal(cals.body.accounts.find((a) => a.id === id).calendars.find((c) => c.id === fam).private, true);
  await call("PUT", `/api/connections/${id}`, { services: { calendar: { options: { priv: { [fam]: false } } } } });
  await call("POST", `/api/connections/${id}/sync`, { service: "calendar" });
  evs = await mine();
  assert.equal(evs.find((e) => e.title === "Family dinner").private, undefined);
  assert.equal(evs.find((e) => e.title === "Therapy").private, true, "an event private at Google stays private");
  await call("DELETE", `/api/connections/${id}`);
});

test("scheduling: availability is busy, held or free; guests unknown are never free; slots respect all of it", async () => {
  const { dayAvailability, findSlots, workload, busyByDay } = await import("../js/hq/schedule.js");
  const k = "2027-03-02"; // a Tuesday
  const hqTime = { workDays: [1, 2, 3, 4, 5], workStart: "09:00", workEnd: "17:00", blocks: [{ days: [2], start: "09:00", end: "10:00", label: "Deep work", kind: "focus" }, { days: [2], start: "12:00", end: "13:00", label: "Lunch", kind: "protected" }] };
  const evs = [
    { id: "a", title: "Standup", start: k, startTime: "10:00", endTime: "10:30", attendees: [{ email: "x@y.example" }] },
    { id: "b", title: "Cancelled", start: k, startTime: "14:00", endTime: "15:00", status: "cancelled" },
    { id: "c", title: "Shows as free", start: k, startTime: "15:00", endTime: "16:00", transparent: true },
    { id: "d", title: "Review", start: k, startTime: "16:00", endTime: "17:00", status: "tentative" },
  ];
  const segs = dayAvailability(evs, k, { s: 540, f: 1020 }, { hqTime, buffer: 10 });
  const at = (m) => segs.find((s) => m >= s.s && m < s.f);
  assert.equal(at(545).state, "held"); assert.match(at(545).why, /focus block/);
  assert.equal(at(600).state, "busy");
  assert.equal(at(632).state, "held", "buffer after the standup"); assert.match(at(632).why, /Buffer after/);
  assert.equal(at(720).state, "held"); assert.match(at(720).why, /protected/);
  assert.equal(at(850).state, "free", "a cancelled event doesn't block");
  assert.equal(at(910).state, "free", "an event that shows as free doesn't block");
  assert.equal(at(970).state, "busy"); assert.match(at(970).why, /tentative/);
  assert.equal(segs[0].s, 540); assert.equal(segs.at(-1).f, 1020);
  // travel days and days off are held all day
  assert.ok(dayAvailability([], k, { s: 540, f: 1020 }, { hqTime, away: true }).every((s) => s.state === "held"));

  const avail = () => segs;
  const win = () => ({ s: 540, f: 1020 });
  const slots = findSlots({ days: [k], duration: 60, win, avail });
  assert.ok(slots.length >= 1);
  for (const s of slots) {
    assert.ok(!(s.s < 660 && s.f > 590), "never over the standup or its buffers");
    assert.ok(!(s.s < 780 && s.f > 720), "never over protected lunch");
    assert.ok(!(s.s < 600 && s.f > 540), "not in the focus block unless allowed");
    assert.equal(s.quality, "clear");
  }
  assert.ok(findSlots({ days: [k], duration: 45, win, avail, allowFocus: true, perDay: 10 }).some((s) => s.s === 540 && s.focus), "focus time offered when allowed, and labelled (the buffer before the standup still holds)");
  // a known guest busy 13:00–15:00 removes those times; an unknown guest makes every slot unconfirmed
  const people = [{ email: "known@x.example", known: true, busy: { [k]: [{ s: 780, f: 900 }] } }, { email: "unknown@x.example", known: false }];
  const withGuests = findSlots({ days: [k], duration: 60, win, avail, people, perDay: 10 });
  assert.ok(withGuests.every((s) => !(s.s < 900 && s.f > 780)), "a known guest's busy time is respected");
  assert.ok(withGuests.every((s) => s.quality === "unconfirmed" && s.unknown.includes("unknown@x.example")), "unknown is never shown as clear");
  // today: nothing in the past
  assert.ok(findSlots({ days: [k], duration: 30, win, avail, today: k, nowMin: 840 }).every((s) => s.s >= 855));
  // ISO busy spans → local days, split at midnight
  const local = (h, d = 2) => new Date(2027, 2, d, h).toISOString();
  const by = busyByDay([{ start: local(22), end: local(2, 3) }]);
  assert.deepEqual(by["2027-03-02"], [{ s: 1320, f: 1440 }]);
  assert.deepEqual(by["2027-03-03"], [{ s: 0, f: 120 }]);

  const w = workload([...evs, { id: "e", title: "Late call", start: k, startTime: "18:00", endTime: "19:00", video: "https://meet.example/x" }, { id: "f", title: "A", start: "2027-03-03", startTime: "09:00", endTime: "10:00", attendees: [{ email: "a@b.example" }] }, { id: "g", title: "B", start: "2027-03-03", startTime: "10:00", endTime: "11:00", attendees: [{ email: "a@b.example" }] }, { id: "h", title: "C", start: "2027-03-03", startTime: "11:02", endTime: "12:00", attendees: [{ email: "a@b.example" }] }], k, "2027-03-03", hqTime);
  assert.equal(w.days[0].meetings, 2, "the standup and the video call; cancelled and free-showing events don't count");
  assert.equal(w.days[0].outside, 1, "the 18:00 call is outside working hours");
  assert.equal(w.days[0].scheduled, 30 + 60 + 60, "standup, tentative review, late call");
  assert.equal(w.days[1].chains, 1, "three back to back");
  assert.equal(w.busiest.date, "2027-03-03");
});
