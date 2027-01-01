// Sprint 09: Ask Ash's grounded, cross-department tools (attention, spending change, travel conflicts, the week
// ahead). Tested with a stand-in Claude client: each tool sits behind the existing "What Ash may see" categories,
// private records and health never reach it, and the answer comes back with links to the records the tools used.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { ownerDay } from "../server/notify.mjs";
import { addDays } from "../js/hq/recur.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir, server, base, store, today;
const seen = [];
let script = [];
const fakeClaude = () => ({ messages: { create: async (req) => { seen.push(JSON.parse(JSON.stringify(req))); return script.shift() || { stop_reason: "end_turn", content: [{ type: "text", text: "Done." }] }; } } });
const ask = async (tools, text = "What needs my attention?") => {
  script = [
    { stop_reason: "tool_use", content: tools.map((name, i) => ({ type: "tool_use", id: `u${i}`, name, input: {} })) },
    { stop_reason: "end_turn", content: [{ type: "text", text: "Here's what I found." }] },
  ];
  seen.length = 0;
  const res = await fetch(`${base}/api/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", text }] }) });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  const results = seen[1]?.messages.at(-1).content.map((c) => JSON.parse(c.content)) || [];
  return { body, results, offered: seen[0].tools.map((t) => t.name), all: JSON.stringify(seen) };
};

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-s9ask-"));
  store = await openStore({ file: join(dir, "data.json") });
  server = await createApp({ store, root, password: "", secret: "a".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false, assistantClient: fakeClaude });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
  today = (await ownerDay(store, Date.now())).key;
  const now = new Date().toISOString();
  const put = (kind, rec) => store.putItem(kind, rec.id, { createdAt: now, updatedAt: now, ...rec });
  const m = today.slice(0, 8) + "01", pm = addDays(m, -1).slice(0, 8) + "02";
  await put("trip", { id: "tr1", name: "Lisbon weekend", start: addDays(today, 2), end: addDays(today, 5), status: "booked" });
  await put("trip", { id: "tr2", name: "Secret anniversary trip", start: addDays(today, 3), end: addDays(today, 4), status: "booked", private: true });
  await put("task", { id: "t1", title: "Submit expense report", status: "open", due: addDays(today, 3), estimateMin: 45 });
  await put("task", { id: "t2", title: "Hidden gift errand", status: "open", due: addDays(today, 3), private: true });
  await put("event", { id: "e1", title: "Dentist", start: addDays(today, 4), startTime: "10:00", endTime: "11:00" });
  await put("event", { id: "e2", title: "Planning block", start: addDays(today, 1), startTime: "09:00", endTime: "12:00" });
  await put("bill", { id: "b1", name: "Electric bill", amount: 80, due: addDays(today, 3), status: "active" });
  await put("txn", { id: "x1", date: m, amount: -120, merchant: "Grocer", kind: "expense", category: "Groceries" });
  await put("txn", { id: "x2", date: pm, amount: -60, merchant: "Grocer", kind: "expense", category: "Groceries" });
  await put("journal", { id: "j1", date: today, title: "Tired", body: "Very private worries about the trip" });
  await store.setMeta("lastSync", { at: new Date(Date.now() - 12 * 86400000).toISOString(), source: "Health Auto Export" });
});
after(async () => { await server.shutdown(); await rm(dir, { recursive: true, force: true }); });

test("attention: Autopilot's findings in allowed categories only, never health or private records, with links", async () => {
  await store.setMeta("hq", { ai: { on: true, allow: { time: true, travel: true } } });
  const { body, results, offered, all } = await ask(["attention"]);
  assert.ok(offered.includes("attention"));
  const items = results[0].items;
  assert.ok(items.length >= 1, "something needs attention");
  assert.ok(items.every((x) => ["time", "travel"].includes(x.department)), `only allowed departments: ${items.map((x) => x.department)}`);
  assert.ok(!all.includes("Apple Health"), "health is never sent, even though Apple Health stopped 12 days ago");
  assert.ok(!all.includes("Electric bill"), "money wasn't allowed");
  assert.ok(!all.includes("Secret anniversary trip") && !all.includes("Hidden gift errand"), "private records never reach Ask Ash");
  assert.ok(!all.includes("Very private worries"), "journals are never sent");
  assert.ok(body.links.length >= 1 && body.links.every((l) => l.href.startsWith("#/")), "links to the records come back with the answer");
  assert.ok(items.some((x) => /Lisbon weekend/.test(x.title) && /Submit expense report/.test(x.why)), "what lands during the trip");
  assert.ok(body.links.some((l) => l.label === items[0].title && l.href === items[0].link), "each item's own link comes back as a chip");
});

test("spending_change compares this month with last month only when money is allowed", async () => {
  await store.setMeta("hq", { ai: { on: true, allow: { time: true } } });
  const off = await ask(["spending_change"], "How has my spending changed?");
  assert.ok(!off.offered.includes("spending_change"), "not offered without money");
  assert.match(JSON.stringify(off.results[0]), /isn't allowed/, "asking anyway is refused, with no data");
  assert.ok(!off.all.includes("Groceries"));
  await store.setMeta("hq", { ai: { on: true, allow: { finance: true } } });
  const on = await ask(["spending_change"], "How has my spending changed?");
  const r = on.results[0];
  assert.equal(r.thisMonth.spending, 120);
  assert.equal(r.lastMonth.spending, 60);
  assert.ok("spendingToSameDay" in r.lastMonth, "a like-for-like figure is included because the month isn't over");
  assert.deepEqual(r.byCategory[0], { category: "Groceries", thisMonthSoFar: 120, lastMonth: 60 });
  assert.ok(on.body.links.some((l) => l.href === "#/cashflow"));
});

test("travel_conflicts lists what lands during a trip; bills only when money is allowed", async () => {
  await store.setMeta("hq", { ai: { on: true, allow: { time: true, travel: true } } });
  const a = await ask(["travel_conflicts"], "Do I have anything during my trip?");
  const lisbon = a.results[0].trips.find((t) => t.trip === "Lisbon weekend");
  const titles = lisbon.during.map((d) => d.title);
  assert.ok(titles.includes("Submit expense report") && titles.includes("Dentist"));
  assert.ok(!titles.some((t) => /Electric/.test(t)), "no bills without money");
  assert.ok(!a.all.includes("Hidden gift errand") && !a.all.includes("Secret anniversary trip"));
  await store.setMeta("hq", { ai: { on: true, allow: { time: true, travel: true, finance: true } } });
  const b = await ask(["travel_conflicts"]);
  assert.ok(b.results[0].trips[0].during.some((d) => d.what === "bill"), "bills without autopay are included with money allowed");
  await store.setMeta("hq", { ai: { on: true, allow: { travel: true } } });
  const c = await ask(["travel_conflicts"]);
  assert.ok(!c.offered.includes("travel_conflicts"), "needs both trips and the calendar");
});

test("week_ahead: booked hours, open working time and tasks due, from recorded events only", async () => {
  await store.setMeta("hq", { ai: { on: true, allow: { time: true } } });
  const { results, body } = await ask(["week_ahead"], "Where could I save time next week?");
  const r = results[0];
  assert.equal(r.days.length, 7);
  const d1 = r.days.find((d) => d.date === addDays(today, 1));
  assert.equal(d1.bookedHours, 3);
  assert.equal(d1.openWorkHours, 5.5, "09:00–17:30 minus a three-hour block");
  assert.ok(r.tasksDue.some((t) => t.title === "Submit expense report" && t.estimateMin === 45));
  assert.ok(!JSON.stringify(r).includes("Hidden gift errand"));
  assert.ok(body.links.some((l) => l.href.startsWith("#/calendar")));
});

test("links are internal addresses only, de-duplicated and capped", async () => {
  await store.setMeta("hq", { ai: { on: true, allow: { time: true, travel: true, finance: true } } });
  const { body } = await ask(["attention", "travel_conflicts", "attention", "week_ahead", "spending_change"]);
  const hrefs = body.links.map((l) => l.href);
  assert.equal(new Set(hrefs).size, hrefs.length, "no duplicates");
  assert.ok(hrefs.length <= 8);
  assert.ok(hrefs.every((h) => /^#\/[\w?=&%.-]*$/.test(h)), "nothing external, no scripts");
});
