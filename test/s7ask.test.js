/* Sprint 07, milestone 32: Ask Ash on Travel and Wealth, inside the same permission boundaries.
   Only what a category allows is offered; trips never carry confirmation codes, seats, notes or passport checks;
   money tools are read-only summaries of recorded facts. Uses a fake model client: nothing leaves the machine. */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { ownerDay } from "../server/notify.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir, file;
before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-ask7-")); file = join(dir, "data.json"); });
after(async () => { await rm(dir, { recursive: true, force: true }); });

async function boot(client) {
  const store = await openStore({ file });
  const server = await createApp({ store, root, password: "", secret: "s".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, tokenKey: "ask-test-key-0123456789abcdefghij", assistantClient: client });
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  const call = async (method, path, body) => { const res = await fetch(`${base}${path}`, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); const text = await res.text(); return { status: res.status, body: (() => { try { return JSON.parse(text); } catch { return null; } })(), text }; };
  const stop = async () => { await new Promise((r) => server.close(r)); await new Promise((r) => setTimeout(r, 300)); await store.close(); };
  return { store, call, stop };
}

test("Ask Ash reads trips and money only where allowed, and never sees booking codes, seats, notes or passports", async () => {
  const seen = [];
  let script = [];
  const fake = () => ({ messages: { create: async (req) => { seen.push(JSON.parse(JSON.stringify(req))); return script.shift() || { stop_reason: "end_turn", content: [{ type: "text", text: "Done." }], usage: { input_tokens: 10, output_tokens: 5 } }; } } });
  const e = await boot(fake);
  const today = (await ownerDay(e.store)).key;
  const now = new Date().toISOString();
  const put = (k, r) => e.store.putItem(k, r.id, { createdAt: now, updatedAt: now, ...r });
  await put("trip", { id: "t1", name: "Lisbon", start: "2030-05-10", end: "2030-05-14", status: "booked", budget: 3000, currency: "USD", prep: [{ id: "p1", text: "Check passport validity", auto: "passport" }, { id: "p2", text: "Arrange pet sitter", due: "2030-05-01" }] });
  await put("reservation", { id: "r1", tripId: "t1", type: "flight", name: "SFO ⇄ LIS", status: "confirmed", confirmation: "ZX9QK2", notes: "Seat 14C, frequent flyer 88231", estimate: 900, segments: [{ carrier: "SA", number: "100", from: "SFO", to: "LIS", dep: "2030-05-10T18:00", depTz: "America/Los_Angeles", arr: "2030-05-11T13:30", arrTz: "Europe/Lisbon", seat: "14C" }] });
  await put("doc", { id: "d1", title: "Passport", category: "identity", identity: true, number4: "4321", expires: "2031-01-01" });
  await put("bill", { id: "b1", name: "Streaming", kind: "subscription", status: "active", amount: 17.99, due: "2030-05-12", recur: { freq: "monthly", interval: 1 } });
  await put("account", { id: "a1", name: "Rewards card", type: "credit", dueDay: 3, minPay: 35, number4: "9876" });
  // travel allowed, finance not
  await e.store.setMeta("hq", { ai: { on: true, allow: { travel: true }, limits: { daily: 20 } } });
  script = [{ stop_reason: "tool_use", content: [{ type: "tool_use", id: "u1", name: "trips", input: {} }, { type: "tool_use", id: "u2", name: "money_overview", input: {} }], usage: { input_tokens: 10, output_tokens: 5 } }];
  const r = await e.call("POST", "/api/ask", { messages: [{ role: "user", text: "What's left for Lisbon?" }] });
  assert.equal(r.status, 200, r.text);
  const names = seen[0].tools.map((t) => t.name);
  assert.ok(names.includes("trips") && !names.includes("subscriptions") && !names.includes("money_overview"), "finance tools aren't offered without finance");
  const results = seen[1].messages.at(-1).content;
  const trips = JSON.parse(results.find((x) => x.tool_use_id === "u1").content);
  assert.equal(trips.trips[0].bookings[0].name, "SFO ⇄ LIS");
  assert.deepEqual(trips.trips[0].preparationLeft.map((p) => p.item), ["Arrange pet sitter"], "the passport check isn't sent at all");
  assert.match(results.find((x) => x.tool_use_id === "u2").content, /isn't allowed/);
  const all = JSON.stringify(seen);
  for (const secret of ["ZX9QK2", "14C", "88231", "4321", "9876"]) assert.ok(!all.includes(secret), `never sent: ${secret}`);
  // finance allowed: subscriptions and money dates, read-only
  await e.store.setMeta("hq", { ai: { on: true, allow: { finance: true }, limits: { daily: 20 } } });
  seen.length = 0;
  script = [{ stop_reason: "tool_use", content: [{ type: "tool_use", id: "s1", name: "subscriptions", input: {} }, { type: "tool_use", id: "s2", name: "money_overview", input: {} }], usage: { input_tokens: 10, output_tokens: 5 } }];
  const r2 = await e.call("POST", "/api/ask", { messages: [{ role: "user", text: "Review my subscriptions" }] });
  assert.equal(r2.status, 200, r2.text);
  const res2 = seen[1].messages.at(-1).content;
  const subs = JSON.parse(res2.find((x) => x.tool_use_id === "s1").content);
  assert.equal(subs.subscriptions[0].name, "Streaming");
  assert.match(subs.note, /never cancels/);
  const mo = JSON.parse(res2.find((x) => x.tool_use_id === "s2").content);
  assert.ok(mo.upcoming.some((m) => /Rewards card payment due/.test(m.what)));
  assert.ok(!JSON.stringify(seen).includes("9876"), "no account digits");
  assert.ok(!seen[0].tools.some((t) => /pay|transfer|book|send|cancel/i.test(t.name)), "no tool can move money, book or send");
  await e.stop();
  void today;
});
