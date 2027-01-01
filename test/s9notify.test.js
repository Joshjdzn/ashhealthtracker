// Sprint 09: alerts from Autopilot's findings, combined when there are several, discreet when asked; new categories
// that start at the owner's Ash HQ setting; snooze; delivery history; and a real server run where a flight leaving
// tomorrow becomes a notification with no browser open.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { apAlerts, jobFailureAlert } from "../server/notify-ap.mjs";
import { createNotifier, cleanNotifySettings } from "../server/notify.mjs";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir; const opened = [];
before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-s9notify-")); });
after(async () => { for (const s of opened) await s.close?.(); await rm(dir, { recursive: true, force: true }); });
let n = 0;
const store = async () => { const s = await openStore({ file: join(dir, `n${n++}.json`) }); opened.push(s); return s; };
const P = (det, key, o = {}) => ({ det, key, dept: o.dept || "travel", when: o.when || "soon", title: o.title || `${det} ${key}`, why: o.why || "because", level: o.level || "observe", primary: { href: "#/trip?id=x" } });

test("only findings that matter soon become alerts, in their own categories", () => {
  const out = apAlerts({ day: "2027-01-15", visible: [P("checkin", "checkin:f1", { when: "now" }), P("goalpace", "goalpace:g", { dept: "goals" }), P("unusual", "unusual:x", { dept: "wealth", when: "later" }), P("loanpay", "loanpay:late:l1:2027-01-01", { dept: "wealth", when: "now" })] });
  assert.deepEqual(out.map((a) => [a.category, a.priority]).sort(), [["money", "important"], ["travel", "important"]]);
  assert.ok(out.every((a) => a.key && a.fp && a.link));
});

test("three or more in a category become one combined alert; discreet mode hides what they're about", () => {
  const vis = [P("checkin", "checkin:f1"), P("prep", "prep:t1"), P("traveldocs", "traveldocs:d1")];
  let out = apAlerts({ day: "2027-01-15", visible: vis });
  assert.equal(out.length, 1);
  assert.match(out[0].title, /3 travel things need a look/);
  out = apAlerts({ day: "2027-01-15", visible: vis, discreet: true });
  assert.equal(out[0].title, "A travel reminder");
  assert.doesNotMatch(out[0].body, /checkin|prep|traveldocs/);
  assert.equal(apAlerts({ day: "2027-01-15", visible: vis, departments: { travel: false } }).length, 0, "a department that's off stays quiet");
});

test("one quiet line for suggestions waiting for review; a failing job alerts after three attempts", () => {
  const out = apAlerts({ day: "2027-01-15", visible: [], review: 2 });
  assert.equal(out[0].category, "automation");
  assert.match(out[0].title, /2 Autopilot suggestions wait for your review/);
  assert.equal(jobFailureAlert({ id: "autopilot", label: "Autopilot" }, { failures: 2, lastError: "x" }), null);
  assert.match(jobFailureAlert({ id: "autopilot", label: "Autopilot" }, { failures: 3, lastError: "db down" }).body, /Nothing half-done was saved/);
});

test("new categories start at the owner's Ash HQ choice, so nothing new is sent that they turned off", () => {
  assert.equal(cleanNotifySettings({ categories: { hq: "off" } }).categories.travel, "off");
  assert.equal(cleanNotifySettings({ categories: { hq: "daily" } }).categories.money, "daily");
  assert.equal(cleanNotifySettings({ categories: { hq: "off", travel: "on" } }).categories.travel, "on", "an explicit choice wins");
  assert.equal(cleanNotifySettings({}).categories.automation, "on");
});

test("snooze hides a notification until its time, then it's back; delivery history records what happened", async () => {
  const s = await store();
  let clock = Date.parse("2027-01-15T12:00:00Z");
  const nt = createNotifier({ store: s, now: () => clock });
  await nt.saveSettings({ quiet: { on: false } });
  const a = await nt.emit({ type: "t", category: "travel", priority: "info", key: "k1", fp: "1", title: "Check in for your flight", body: "" });
  assert.ok(a);
  assert.equal((await nt.emit({ type: "t", category: "travel", priority: "info", key: "k1", fp: "1", title: "again" })), null, "same alert isn't sent twice");
  let l = await nt.snooze([a.id], new Date(clock + 24 * 3600_000).toISOString());
  assert.equal(l.items.length, 0);
  assert.equal(l.snoozed, 1);
  clock += 25 * 3600_000;
  l = await nt.list();
  assert.equal(l.items.length, 1, "back after the snooze");
  assert.equal(l.items[0].readAt, null);
  const h = await nt.history();
  assert.equal(h[0].title, "Check in for your flight");
  assert.ok("pushed" in h[0] && "held" in h[0] && "snoozedUntil" in h[0]);
});

test("server: a flight leaving tomorrow becomes a travel notification when Autopilot runs, with no browser open", async () => {
  const s = await store();
  const clock = Date.parse("2027-01-15T18:00:00Z");
  await s.putItem("reservation", "f1", { id: "f1", type: "flight", name: "SFO to LIS", start: "2027-01-16T09:30", startTz: "America/Los_Angeles", status: "confirmed", createdAt: "2027-01-01T00:00:00Z", updatedAt: "2027-01-01T00:00:00Z" });
  const server = await createApp({ store: s, root, password: "", secret: "n".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false, now: () => clock });
  try {
    // discreet notifications are on by default: the alert says it's about travel, not what
    await server.jobs.run("autopilot", { trigger: "schedule" });
    let items = (await createNotifier({ store: s, now: () => clock }).list()).items;
    assert.equal(items.find((i) => i.category === "travel")?.title, "A travel reminder");
    // with discreet off, it says what it is (a new alert key, so the earlier one doesn't block it)
    await createNotifier({ store: s, now: () => clock }).dismiss("all");
    const st0 = await s.getMeta("notifications"); st0.seen = {}; await s.setMeta("notifications", st0);
    await s.setMeta("hq", { privacy: { discreet: false } });
    await server.jobs.run("autopilot", { trigger: "schedule" });
    items = (await createNotifier({ store: s, now: () => clock }).list()).items;
    const a = items.find((i) => i.category === "travel");
    assert.ok(a, `got: ${items.map((i) => i.title).join(" | ")}`);
    assert.match(a.title, /SFO to LIS leaves within a day/);
    await server.jobs.run("autopilot", { trigger: "schedule" });
    const again = (await createNotifier({ store: s, now: () => clock }).list()).items.filter((i) => i.category === "travel");
    assert.equal(again.length, 1, "running again doesn't send it twice");
  } finally { await server.shutdown(); }
});
