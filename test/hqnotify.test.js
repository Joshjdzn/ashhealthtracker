// Ash HQ notifications: what they say, and that private groups stay discreet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HQ_RULES } from "../server/notify-hq.mjs";
import { cleanHQ } from "../js/hq/records.js";
import { CATEGORIES, cleanNotifySettings } from "../server/notify.mjs";

const today = "2026-12-29";
const run = (id, hqx, min = 600) => {
  const out = { emit: [], cancel: [] };
  HQ_RULES.find((r) => r.id === id).run({ today, min, hqx }, { emit: (x) => out.emit.push(x), cancel: (x) => out.cancel.push(x) });
  return out;
};
const base = (o = {}, hq = {}) => ({ hq: cleanHQ(hq), tasks: [], events: [], bills: [], renewals: [], chores: [], persons: [], decisions: [], ...o });

test("Ash HQ has its own notification category, on by default", () => {
  assert.ok(CATEGORIES.hq);
  assert.equal(cleanNotifySettings({}).categories.hq, "on");
});

test("today's tasks: one summary after 8 AM, withdrawn once nothing is due", () => {
  const x = base({ tasks: [{ id: "a", title: "Call bank", status: "open", type: "task", due: today }, { id: "b", title: "Old", status: "open", type: "task", due: "2026-12-20" }] });
  assert.equal(run("hq.tasks", x, 7 * 60).emit.length, 0, "not before 8");
  const r = run("hq.tasks", x);
  assert.equal(r.emit.length, 1);
  assert.match(r.emit[0].title, /2 tasks for today \(1 overdue\)/);
  assert.equal(run("hq.tasks", base()).cancel.length, 1);
});

test("bills: autopay ones stay quiet; with discreet on, the bill isn't named", () => {
  const bills = [{ id: "e", name: "Electricity", amount: 140, status: "active", due: "2026-12-30" }, { id: "r", name: "Rent", amount: 2000, status: "active", due: "2026-12-30", autopay: true }];
  const discreet = run("hq.bills", base({ bills }));
  assert.equal(discreet.emit.length, 1);
  assert.doesNotMatch(JSON.stringify(discreet.emit), /Electricity|140/);
  const open = run("hq.bills", base({ bills }, { privacy: { discreet: false } }));
  assert.match(open.emit[0].title, /Electricity due tomorrow/);
});

test("birthdays and decisions are discreet by default", () => {
  const d = run("hq.dates", base({ persons: [{ id: "p", name: "Sam Rivera", birthday: "12-31" }] }));
  assert.equal(d.emit.length, 1);
  assert.doesNotMatch(JSON.stringify(d.emit), /Sam/);
  const dec = run("hq.decisions", base({ decisions: [{ id: "d", title: "Hire an ops lead", status: "open", reviewOn: "2026-12-01" }] }));
  assert.doesNotMatch(JSON.stringify(dec.emit), /ops lead/);
});

test("an event reminder fires in its window, not before, and goes once it's over", () => {
  const events = [{ id: "ev", title: "Board call", status: "confirmed", start: today, startTime: "16:00", endTime: "16:45", remind: 30 }];
  assert.equal(run("hq.events", base({ events }), 15 * 60).emit.length, 0);
  assert.match(run("hq.events", base({ events }), 15 * 60 + 35).emit[0].title, /Board call at 4 PM/);
  assert.equal(run("hq.events", base({ events }), 17 * 60).cancel.length, 1);
});

test("a department switched off stays silent", () => {
  const x = base({ tasks: [{ id: "a", title: "x", status: "open", type: "task", due: today }] }, { departments: { time: false } });
  assert.equal(run("hq.tasks", x).emit.length, 0);
});
