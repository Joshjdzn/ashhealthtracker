// Ash HQ → Automation Center: every row's status comes from real facts only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appleHealthRow, calendarRow, csvRow, bankRow, aiRow, notifyRow, backupRow, offsiteRow, browserCopyRow, remindersRow, automationGroups, automationSummary } from "../js/hq/automation.js";

const NOW = Date.parse("2026-12-29T18:00:00Z");
const hoursAgo = (h) => new Date(NOW - h * 3600000).toISOString();

test("Apple Health: a token alone isn't a connection; a recent sync is", () => {
  assert.equal(appleHealthRow({ tokens: [] }, NOW).status, "unset");
  assert.equal(appleHealthRow({ tokens: [{ id: "a" }] }, NOW).status, "attention", "token but nothing received");
  assert.equal(appleHealthRow({ tokens: [{ id: "a" }], lastSync: hoursAgo(5) }, NOW).status, "ok");
  const quiet = appleHealthRow({ tokens: [{ id: "a" }], lastSync: hoursAgo(80) }, NOW);
  assert.equal(quiet.status, "attention");
  assert.match(quiet.note, /3 days/);
  assert.equal(appleHealthRow({ envToken: true, lastSync: hoursAgo(1) }, NOW).status, "ok", "a Railway token counts");
  const rec = appleHealthRow({ tokens: [{ id: "a", lastSync: { at: hoursAgo(4), days: 1 } }] }, NOW);
  assert.equal(rec.status, "ok", "sync records ({ at }) are read too");
  assert.equal(rec.last.at, hoursAgo(4));
});

test("calendar subscriptions: loading, none, paused, failing, stale, fine", () => {
  assert.equal(calendarRow({ feeds: null }, NOW).status, "loading");
  assert.equal(calendarRow({ feeds: [] }, NOW).status, "unset");
  assert.equal(calendarRow({ feeds: [{ name: "Work", enabled: false }] }, NOW).status, "off");
  const bad = calendarRow({ feeds: [{ name: "Work", enabled: true, lastOk: hoursAgo(2), lastError: "HTTP 404" }] }, NOW);
  assert.equal(bad.status, "error");
  assert.deepEqual(bad.errors, ["Work: HTTP 404"]);
  assert.equal(calendarRow({ feeds: [{ name: "Work", enabled: true, lastOk: hoursAgo(30) }] }, NOW).status, "attention");
  const ok = calendarRow({ feeds: [{ name: "Work", enabled: true, lastOk: hoursAgo(2) }] }, NOW);
  assert.equal(ok.status, "ok");
  assert.ok(ok.actions.some((a) => a.act === "auto-cal-refresh"));
});

test("things that were never set up say so, and never claim a connection", () => {
  assert.equal(bankRow({ bankConns: [{ name: "Synthetic bank connection", synthetic: true }] }).status, "unset", "the invented bank never counts as connected");
  assert.equal(bankRow({ bankConns: [{ name: "SimpleFIN Bridge", synthetic: false, services: { finance: { status: "ok", lastOk: "2026-12-01T00:00:00Z" } } }] }).status, "ok");
  assert.equal(bankRow({ bankConns: [{ name: "SimpleFIN Bridge", synthetic: false, status: "auth", services: { finance: { status: "auth" } } }] }).status, "attention");
  assert.equal(bankRow({}).actions.length, 0, "no fake connect button");
  assert.equal(aiRow({ ai: { set: false } }).status, "off");
  assert.match(aiRow({ ai: { set: true, source: "settings" } }).permissions, /Journals.*never sent/);
  assert.equal(csvRow({ imports: [] }, NOW).status, "unset");
  assert.equal(csvRow({ imports: [{ at: hoursAgo(10), file: "bank.csv", added: 12 }] }, NOW).status, "manual");
});

test("notifications: off when every category is off; failing devices need attention", () => {
  assert.equal(notifyRow({ notify: null }, NOW).status, "loading");
  assert.equal(notifyRow({ notify: { settings: { categories: { a: "off", b: "off" } }, push: { devices: [] } } }, NOW).status, "off");
  assert.equal(notifyRow({ notify: { settings: { categories: { a: "on" } }, push: { devices: [] } } }, NOW).status, "ok");
  const fail = notifyRow({ notify: { settings: { categories: { a: "on" } }, push: { devices: [{ lastOk: hoursAgo(50), lastError: { at: hoursAgo(1), message: "410 Gone" } }] } } }, NOW);
  assert.equal(fail.status, "attention");
  assert.match(fail.errors[0], /410 Gone/);
});

test("backups: overdue, temporary storage and off are flagged", () => {
  assert.equal(backupRow({ backup: { everyHours: 24, lastAt: hoursAgo(3), persistent: true } }, NOW).status, "ok");
  assert.equal(backupRow({ backup: { everyHours: 24, lastAt: hoursAgo(60), persistent: true } }, NOW).status, "attention");
  assert.equal(backupRow({ backup: { everyHours: 24, lastAt: hoursAgo(3), persistent: false } }, NOW).status, "attention");
  assert.equal(backupRow({ backup: { everyHours: 0 } }, NOW).status, "off");
});

test("off-site copies name the private groups you allowed, and only those", () => {
  const r = offsiteRow({ backupLinks: [{ lastUsedAt: hoursAgo(12) }], offsite: { journal: true, finance: false } }, NOW, { journal: "journal entries", finance: "finances" });
  assert.equal(r.status, "ok");
  assert.match(r.permissions, /journal entries/);
  assert.doesNotMatch(r.permissions, /finances/);
  assert.equal(offsiteRow({ backupLinks: [] }, NOW).status, "unset");
  assert.equal(offsiteRow({ backupLinks: [{}] }, NOW).status, "attention", "a link nobody fetched");
});

test("browser copy and reminders", () => {
  assert.equal(browserCopyRow({ copy: { on: false } }, NOW).status, "off");
  assert.equal(browserCopyRow({ copy: { on: true, savedAt: hoursAgo(1) } }, NOW).status, "ok");
  assert.equal(remindersRow({ mind: { journal: "", meditate: "" } }).status, "off");
  const r = remindersRow({ mind: { journal: "21:00", meditate: "" }, notify: { settings: { reminders: { weighIn: { on: true, time: "09:00" } } } }, eventReminders: 2 });
  assert.equal(r.status, "ok");
  assert.deepEqual(r.facts, ["Weigh-in 09:00", "Journal 21:00", "2 events with a reminder"]);
});

test("groups and summary count every row once; secrets never appear", () => {
  const x = { tokens: [{ id: "t", preview: "abcd…wxyz" }], lastSync: hoursAgo(1), feeds: [], notify: { settings: { categories: { a: "on" } }, push: { devices: [] } }, backup: { everyHours: 24, lastAt: hoursAgo(2), persistent: true }, backupLinks: [], copy: { on: true, savedAt: hoursAgo(1) }, mind: {} };
  const g = automationGroups(x, NOW);
  const s = automationSummary(g);
  assert.equal(s.total, g.flatMap((y) => y.rows).length);
  assert.equal(s.running + s.attention + s.idle + g.flatMap((y) => y.rows).filter((r) => r.status === "loading").length, s.total);
  assert.doesNotMatch(JSON.stringify(g), /abcd…wxyz|token=|https?:\/\/[^"]*\?/);
});
