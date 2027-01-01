// Sprint 08 calendar: hours fitted to the day, category suggestions with reasons, usual times, Specular marks,
// Google's event colours, and the settings behind them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { autoHours, suggestCategory, usualTimes, isSpecular, inScope } from "../js/hq/calstyle.js";
import { fromGoogle, GCOLORS } from "../js/hq/gcalmap.js";
import { cleanHQ } from "../js/hq/records.js";

const hq = (o = {}) => cleanHQ({ time: { categories: [{ id: "c1", name: "Meetings", group: "work" }, { id: "c2", name: "Exercise", group: "health" }, { id: "c3", name: "Relationships", group: "personal" }], workStart: "09:00", workEnd: "17:30" }, ...o });

test("hours fit the day: an hour around the first and last item, at least your working day, at least eight hours", () => {
  assert.deepEqual(autoHours([], { workStart: "09:00", workEnd: "17:30" }), { from: 8, to: 19 });
  assert.deepEqual(autoHours([{ s: 7 * 60, f: 8 * 60 }, { s: 20 * 60, f: 21 * 60 + 30 }], { workStart: "09:00", workEnd: "17:30" }), { from: 6, to: 23 });
  assert.deepEqual(autoHours([{ s: 23 * 60, f: 23 * 60 + 59 }], { workStart: "22:00", workEnd: "23:00" }), { from: 16, to: 24 }, "stretched to eight hours, within the day");
  assert.deepEqual(autoHours([{ s: 0, f: 30 }]), { from: 0, to: 19 });
});

test("a category is suggested with its reason, and only categories you have", () => {
  const h = hq({ calendar: { rules: [{ m: "northwind", c: "Meetings" }] } });
  assert.deepEqual(suggestCategory("Northwind catch-up", { hq: h }), { cat: "Meetings", why: "your rule for “northwind”" });
  const past = [{ title: "Tennis with Sam", category: "Relationships" }, { title: "Tennis with Sam", category: "Relationships" }, { title: "Tennis lesson", category: "Exercise" }];
  assert.equal(suggestCategory("Tennis with Sam", { hq: h, events: past }).cat, "Relationships", "your own history beats the word 'tennis'");
  assert.equal(suggestCategory("Tennis in the park", { hq: h, events: [] }).cat, "Exercise");
  assert.match(suggestCategory("Weekly team sync", { hq: h }).why, /sync/);
  assert.equal(suggestCategory("Dentist", { hq: h }), null, "no Health category here: nothing invented");
  assert.equal(suggestCategory("ab", { hq: h }), null);
});

test("usual times come from your own events (at least twice; a repeating event counts as a habit)", () => {
  const ev = [{ category: "Exercise", startTime: "07:00", start: "2026-12-01" }, { category: "Exercise", startTime: "07:00", start: "2026-12-08" }, { category: "Exercise", startTime: "18:00", start: "2026-12-09" },
    { category: "Exercise", startTime: "06:30", start: "2025-01-01", recur: { freq: "weekly" } }, { category: "Meetings", startTime: "09:30", start: "2026-12-10" }];
  assert.deepEqual(usualTimes("Exercise", ev, { today: "2026-12-31" }), ["06:30", "07:00"]);
  assert.deepEqual(usualTimes("Meetings", ev, { today: "2026-12-31" }), [], "once isn't a habit");
  assert.deepEqual(usualTimes("", ev), []);
});

test("Specular commitments are marked from your calendars, categories or words, and get their own view", () => {
  const h = hq({ calendar: { specular: { keywords: ["Specular", "client"], categories: ["Meetings"], calendars: ["biz@group.calendar"] } } });
  assert.equal(isSpecular(h, { title: "Specular roadmap" }), true);
  assert.equal(isSpecular(h, { title: "Clientele party" }), false, "whole words only");
  assert.equal(isSpecular(h, { title: "Standup", category: "Meetings" }), true);
  assert.equal(isSpecular(h, { title: "Lunch", gcal: "conn1|biz@group.calendar|ev9" }), true);
  assert.equal(isSpecular(h, { title: "Dinner with Sam" }), false);
  assert.equal(isSpecular(hq(), { title: "Specular roadmap" }), false, "nothing is marked until you choose");
  assert.equal(inScope(h, { kind: "event", rec: { title: "Specular roadmap" } }, "specular"), true);
  assert.equal(inScope(h, { kind: "event", rec: { title: "Dinner" } }, "specular"), false);
});

test("an event coloured in Google keeps that colour (read only)", () => {
  const f = fromGoogle({ id: "e1", summary: "Flight", colorId: "11", start: { dateTime: "2027-01-05T08:00:00Z" }, end: { dateTime: "2027-01-05T10:00:00Z" } }, { connId: "c", calId: "primary", tz: "UTC" });
  assert.equal(f.color, GCOLORS[11]);
  const g = fromGoogle({ id: "e2", summary: "Lunch", start: { dateTime: "2027-01-05T12:00:00Z" }, end: { dateTime: "2027-01-05T13:00:00Z" } }, { connId: "c", calId: "primary", tz: "UTC" });
  assert.equal(g.color, undefined);
  assert.equal(Object.keys(GCOLORS).length, 11);
});

test("calendar settings: a range you chose stays yours; templates and Specular are cleaned", () => {
  assert.equal(cleanHQ({}).calendar.auto, true);
  assert.equal(cleanHQ({ calendar: { from: 7, to: 20 } }).calendar.auto, false);
  assert.equal(cleanHQ({ calendar: { from: 7, to: 20, auto: true } }).calendar.auto, true);
  const c = cleanHQ({ calendar: { templates: [{ id: "tp1", title: "Gym", category: "Exercise", dur: 45 }, { title: "" }, { title: "x", dur: 99999 }], specular: { keywords: ["a", ""], categories: "nope" } } }).calendar;
  assert.deepEqual(c.templates.map((t) => [t.title, t.dur]), [["Gym", 45], ["x", 1439]], "a duration out of range is clamped to a day");
  assert.deepEqual(c.specular, { keywords: ["a"], categories: [], calendars: [] });
  assert.equal(cleanHQ({ calendar: { scope: "specular" } }).calendar.scope, "specular");
});
