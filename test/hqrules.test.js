// Sprint 03, milestone 6: automation rules. WHEN → IF → THEN, run once per item, never on older items
// unless you choose to, never in loops, and never outside Ash HQ without both permissions.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { cleanRule, viewOf, ruleMatches, condHolds, describe, fill, TEMPLATES, externalActs, ACTIONS } from "../js/hq/rules.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir, server, base, store;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-rules-"));
  store = await openStore({ file: join(dir, "data.json") });
  server = await createApp({ store, root, password: "", secret: "r".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { await new Promise((r) => setTimeout(r, 600)); await new Promise((r) => server.close(r)); await store.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
const call = async (method, path, body) => {
  const res = await fetch(`${base}${path}`, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: (() => { try { return JSON.parse(text); } catch { return null; } })(), text };
};
const settle = () => new Promise((r) => setTimeout(r, 150));
const today = new Date().toISOString().slice(0, 10);

test("rules: conditions, sizes of amounts, alternatives, and nothing that doesn't fit the trigger", () => {
  const r = cleanRule({ trigger: "txn", conds: [{ field: "amount", op: "over", value: "$100" }, { field: "merchant", op: "contains", value: "coffee, cafe" }, { field: "subject", op: "contains", value: "x" }], acts: [{ type: "txn.category", value: "Dining out" }, { type: "mail.archive" }, { type: "txn.kind", value: "bogus" }] });
  assert.equal(r.conds.length, 2, "a mail field on a transaction rule is dropped");
  assert.deepEqual(r.acts.map((a) => a.type), ["txn.category"], "actions must fit the trigger and have valid values");
  const v = viewOf("txn", { merchant: "Blue Bottle CAFE", amount: -150 });
  assert.equal(ruleMatches(r, v).ok, true, "a $150 purchase is more than 100");
  assert.equal(ruleMatches(r, viewOf("txn", { merchant: "Grocer", amount: -150 })).ok, false);
  assert.equal(ruleMatches({ ...r, match: "any" }, viewOf("txn", { merchant: "Grocer", amount: -150 })).ok, true);
  assert.equal(condHolds({ field: "subject", op: "not", value: "newsletter" }, { subject: "Hello" }), true);
  assert.equal(condHolds({ field: "attach", op: "yes", value: "" }, { attach: true }), true);
  assert.equal(condHolds({ field: "from", op: "ends", value: "@shop.example" }, viewOf("mail", { from: { email: "Orders@Shop.example" } })), true);
  assert.equal(fill("Large purchase: {merchant} ({amount})", v), "Large purchase: Blue Bottle CAFE (150.00)");
  assert.match(describe(r), /^When a transaction is added and amount is more than “\$100” and description contains “coffee, cafe”, set the category: Dining out\.$/);
  // a pathological subject can't make matching slow: there are no patterns, only plain comparisons
  const t0 = Date.now(); condHolds({ field: "subject", op: "contains", value: "a".repeat(200) }, { subject: "a".repeat(100000) }); assert.ok(Date.now() - t0 < 50);
  for (const t of TEMPLATES) assert.equal(cleanRule(t).acts.length, t.acts.length, `template ${t.id} is valid`);
  assert.ok(externalActs(cleanRule(TEMPLATES.find((t) => t.id === "newsletters"))).length === 2);
  assert.ok(!Object.keys(ACTIONS).some((k) => /send|delete|trash|pay|transfer/.test(k)), "no rule can send, delete or pay");
});

test("a rule sees only what arrives after it's on; each item once; its own changes never trigger rules", async () => {
  await store.putItem("txn", "tx_old", { id: "tx_old", date: today, amount: -9, merchant: "Corner Coffee", kind: "expense", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  const rule = { id: "ru_coffee", name: "Coffee", on: true, trigger: "txn", conds: [{ field: "merchant", op: "contains", value: "coffee" }], acts: [{ type: "txn.category", value: "Dining out" }, { type: "task.create", value: "Check {merchant}", days: 1 }] };
  const put = await call("PUT", "/api/items/autorule/ru_coffee", rule);
  assert.equal(put.status, 200, put.text);
  assert.ok(put.body.item.since, "turning it on starts its clock");
  await settle();
  assert.equal((await store.getItem("txn", "tx_old")).category, undefined, "older items aren't touched");
  await call("PUT", "/api/items/txn/tx_new", { id: "tx_new", date: today, amount: -4.5, merchant: "Daily Coffee Co", kind: "expense" });
  await settle();
  const tx = await store.getItem("txn", "tx_new");
  assert.equal(tx.category, "Dining out"); assert.equal(tx.catBy, "rule");
  let tasks = await store.listItems("task");
  assert.equal(tasks.length, 1, "one task");
  assert.match(tasks[0].title, /Check Daily Coffee Co/);
  // the task it made is a new task, but rules never react to their own writes; saving the txn again doesn't re-run
  await call("PUT", "/api/items/txn/tx_new", { ...tx, note: "edited" });
  await settle();
  assert.equal((await store.listItems("task")).length, 1, "each item once");
  // your own category always wins
  await call("PUT", "/api/items/txn/tx_mine", { id: "tx_mine", date: today, amount: -3, merchant: "Coffee cart", kind: "expense", category: "Treats", catBy: "you" });
  await settle();
  assert.equal((await store.getItem("txn", "tx_mine")).category, "Treats");
  const log = await call("GET", "/api/rules/log?rule=ru_coffee");
  assert.equal(log.body.rows.length, 2);
  assert.ok(log.body.rows.some((r) => r.actions.some((a) => a.note === "Kept your own category")));
  // a transaction a connection brings in from months ago isn't "new" to the rule
  await call("PUT", "/api/items/txn/tx_hist", { id: "tx_hist", date: "2020-01-05", amount: -3, merchant: "Old Coffee", kind: "expense" });
  await settle();
  assert.equal((await store.getItem("txn", "tx_hist")).category, undefined);
});

test("dry run changes nothing; backfill needs confirming and still acts once per item", async () => {
  const dry = await call("POST", "/api/rules/test", { rule: { trigger: "txn", conds: [{ field: "merchant", op: "contains", value: "coffee" }], acts: [{ type: "txn.category", value: "Coffee" }] }, days: 30 });
  assert.equal(dry.status, 200, dry.text);
  assert.ok(dry.body.matched >= 3);
  assert.ok(dry.body.examples.every((e) => e.actions.every((a) => /^Would/.test(a.note))));
  assert.equal((await store.getItem("txn", "tx_old")).category, undefined, "a dry run changes nothing");
  assert.equal((await call("POST", "/api/rules/ru_coffee/backfill", { days: 30 })).status, 400, "needs confirming");
  const bf = await call("POST", "/api/rules/ru_coffee/backfill", { days: 30, confirm: true });
  assert.equal(bf.body.applied, 1, "only the old one; the ones it already saw are skipped");
  assert.equal(bf.body.skipped, 2);
  assert.equal((await store.getItem("txn", "tx_old")).category, "Dining out");
  const again = await call("POST", "/api/rules/ru_coffee/backfill", { days: 30, confirm: true });
  assert.equal(again.body.applied, 0);
});

test("turning a rule off stops it; a rule that fires too often pauses itself", async () => {
  await call("PUT", "/api/items/autorule/ru_coffee", { id: "ru_coffee", name: "Coffee", on: false, trigger: "txn", conds: [{ field: "merchant", op: "contains", value: "coffee" }], acts: [{ type: "txn.category", value: "Dining out" }] });
  await call("PUT", "/api/items/txn/tx_after_off", { id: "tx_after_off", date: today, amount: -2, merchant: "More Coffee", kind: "expense" });
  await settle();
  assert.equal((await store.getItem("txn", "tx_after_off")).category, undefined);
  await call("PUT", "/api/items/autorule/ru_all", { id: "ru_all", name: "Everything", on: true, trigger: "task", conds: [], acts: [{ type: "notify", value: "A task: {title}" }] });
  for (let i = 0; i < 64; i++) await store.putItem("task", `t_flood${i}`, { id: `t_flood${i}`, title: `Flood ${i}`, status: "open", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  await settle(); await settle();
  const r = await store.getItem("autorule", "ru_all");
  assert.match(r.paused || "", /Paused itself/);
});

test("Gmail actions need the rule's own permission and the account's; never send or delete", async () => {
  const c = (await call("POST", "/api/connections/synthetic", { preset: "personal" })).body.id;
  await call("POST", `/api/connections/${c}/sync`, { service: "mail" });
  const rule = { trigger: "mail", conds: [{ field: "category", op: "contains", value: "newsletters" }], acts: [{ type: "mail.cat", value: "low" }, { type: "mail.archive" }] };
  const dry = await call("POST", "/api/rules/test", { rule, days: 365 });
  assert.ok(dry.body.matched >= 1, dry.text);
  assert.ok(dry.body.examples[0].actions.find((a) => a.type === "mail.archive").note.startsWith("Skipped: this rule isn't allowed"));
  const allowed = await call("POST", "/api/rules/test", { rule: { ...rule, external: true }, days: 365 });
  assert.equal(allowed.body.examples[0].actions.find((a) => a.type === "mail.archive").note, "Would change it in Gmail");
});
