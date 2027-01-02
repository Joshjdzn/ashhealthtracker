// Sprint 11 §22, Automation 3.0 on the rules engine: a schedule trigger (once per day it's due), an "otherwise" branch
// that never touches another service, "ask me first" (nothing happens until you approve; skip leaves nothing done), and
// the Sprint 11 templates. Each (rule, item) still runs once and the run log keeps the record.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { createRules } from "../server/rules.mjs";
import { cleanRule, scheduleDue, describe, TEMPLATES } from "../js/hq/rules.js";

test("automation: schedule, otherwise and review survive cleaning; describe says them; templates are valid", () => {
  const s = cleanRule({ trigger: "schedule", every: "monthly", day: 40, conds: [{ field: "x", op: "is", value: "y" }], acts: [{ type: "task.create", value: "Review money" }, { type: "txn.category", value: "x" }] });
  assert.deepEqual([s.every, s.day, s.conds.length, s.acts.map((a) => a.type)], ["monthly", 28, 0, ["task.create"]], "a scheduled rule can only create a task or notify");
  assert.equal(describe({ trigger: "schedule", every: "weekly", day: 0, acts: [{ type: "notify", value: "Plan the week" }] }), "Every Sunday, notify me: “Plan the week”.");
  const e = cleanRule({ trigger: "txn", conds: [{ field: "amount", op: "over", value: "500" }], acts: [{ type: "notify", value: "Big" }], elseActs: [{ type: "txn.category", value: "Everyday" }], review: true });
  assert.deepEqual([e.elseActs.map((a) => a.type), e.review], [["txn.category"], true]);
  assert.deepEqual(cleanRule({ trigger: "mail", conds: [{ field: "subject", op: "contains", value: "x" }], acts: [{ type: "mail.cat", value: "receipts" }], elseActs: [{ type: "mail.archive" }] }).elseActs, [], "the otherwise branch never changes Gmail");
  assert.deepEqual(cleanRule({ trigger: "txn", acts: [{ type: "notify", value: "x" }], elseActs: [{ type: "notify", value: "y" }] }).elseActs, [], "no conditions, nothing to otherwise");
  assert.match(describe({ trigger: "txn", conds: [{ field: "amount", op: "over", value: "500" }], acts: [{ type: "notify", value: "Big" }], elseActs: [{ type: "txn.category", value: "Everyday" }], review: true }), /propose to notify me: “Big”; otherwise set the category: Everyday \(after you approve\)\.$/);
  assert.equal(scheduleDue({ trigger: "schedule", every: "weekly", day: 0 }, "2027-01-10"), true, "10 Jan 2027 is a Sunday");
  assert.equal(scheduleDue({ trigger: "schedule", every: "weekly", day: 1 }, "2027-01-10"), false);
  assert.equal(scheduleDue({ trigger: "schedule", every: "monthly", day: 10 }, "2027-01-10"), true);
  assert.equal(scheduleDue({ trigger: "schedule", every: "daily" }, "2027-01-10"), true);
  assert.equal(scheduleDue({ trigger: "txn", every: "daily" }, "2027-01-10"), false);
  for (const t of TEMPLATES) { const c = cleanRule(t); assert.ok(c.acts.length, t.id); }
  assert.ok(TEMPLATES.filter((t) => t.trigger === "schedule").length >= 6);
});

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir, store, rules, server, base;
const emitted = [];
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-auto3-"));
  store = await openStore({ file: join(dir, "data.json") });
  const rawPut = store.putItem.bind(store); // the engine writes past the save hook, as in the app (a rule never sets off a rule)
  rules = createRules({ store, putItem: (k, id, v) => rawPut(k, id, v), mail: {}, gmail: {}, conns: {}, notifier: { emit: async (n) => { emitted.push(n); return n; } }, now: () => Date.parse("2027-01-10T12:00:00Z") });
  server = await createApp({ store, root, password: "", secret: "r".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { await server.shutdown?.(); await new Promise((r) => server.close(() => r())); await store.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

test("automation: otherwise runs when the conditions don't hold", async () => {
  const rule = { id: "ru_else", name: "Big or everyday", on: true, trigger: "txn", conds: [{ field: "amount", op: "over", value: "500" }], acts: [{ type: "notify", value: "Big: {merchant}" }], elseActs: [{ type: "txn.category", value: "Everyday" }], since: "2027-01-01T00:00:00Z" };
  await store.putItem("txn", "x1", { id: "x1", date: "2027-01-10", amount: -20, merchant: "Shop", kind: "expense", createdAt: "2027-01-10T11:00:00Z" });
  const r = await rules.apply(rule, "txn", await store.getItem("txn", "x1"));
  assert.equal(r.branch, "otherwise");
  assert.equal((await store.getItem("txn", "x1")).category, "Everyday");
  const big = await rules.apply(rule, "txn", { id: "x2", date: "2027-01-10", amount: -900, merchant: "Laptop store", kind: "expense" });
  assert.equal(big.branch, "then"); assert.ok(emitted.some((n) => n.title === "Your rule “Big or everyday” matched"), "money notifications are discreet");
});

test("automation: ask me first: nothing happens until approved; skip leaves nothing done", async () => {
  const rule = { id: "ru_rev", name: "Tasks from tasks", on: true, trigger: "task", conds: [{ field: "title", op: "contains", value: "passport" }], acts: [{ type: "task.create", value: "Book photo for {title}" }], review: true, since: "2027-01-01T00:00:00Z" };
  await store.putItem("autorule", rule.id, rule);
  const before = (await store.listItems("task")).length;
  const r = await rules.apply(rule, "task", { id: "t_p", title: "Renew passport", createdAt: "2027-01-10T10:00:00Z" });
  assert.equal(r.review, true);
  assert.equal((await store.listItems("task")).length, before, "nothing created yet");
  assert.ok(emitted.some((n) => n.type === "automation.review"));
  await store.putItem("task", "t_p", { id: "t_p", title: "Renew passport", status: "open" });
  const ok = await rules.decide("ru_rev:task:t_p", "approve");
  assert.equal(ok.ok, true);
  assert.ok((await store.listItems("task")).some((t) => t.title === "Book photo for Renew passport"));
  assert.match((await rules.decide("ru_rev:task:t_p", "approve")).error, /isn't waiting/, "approving twice does nothing");
  await rules.apply(rule, "task", { id: "t_q", title: "Passport photo", createdAt: "2027-01-10T10:00:00Z" });
  const n = (await store.listItems("task")).length;
  assert.equal((await rules.decide("ru_rev:task:t_q", "skip")).skipped, true);
  assert.equal((await store.listItems("task")).length, n, "skipping creates nothing");
  const log = await rules.history({ rule: "ru_rev" });
  assert.deepEqual(log.rows.map((x) => x.review).sort(), ["approved", "skipped"]);
});

test("automation: a scheduled rule runs once on its day, and the decide route checks its input", async () => {
  await store.putItem("autorule", "ru_sch", { id: "ru_sch", name: "Weekly review", on: true, trigger: "schedule", every: "weekly", day: 0, acts: [{ type: "task.create", value: "Weekly review" }] });
  const n0 = (await store.listItems("task")).filter((t) => t.title === "Weekly review").length;
  assert.equal((await rules.onSchedule("2027-01-10")).ran, 1);
  assert.equal((await rules.onSchedule("2027-01-10")).ran, 0, "once per day");
  assert.equal((await rules.onSchedule("2027-01-11")).ran, 0, "not on Monday");
  assert.equal((await store.listItems("task")).filter((t) => t.title === "Weekly review").length, n0 + 1);
  const bad = await fetch(`${base}/api/rules/decide`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: "x", verdict: "delete" }) });
  assert.equal(bad.status, 400);
});
