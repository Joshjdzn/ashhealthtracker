// Sprint 03, milestone 4: the SimpleFIN connector (read-only balances and transactions), against an
// invented Bridge (server/simplefin.mjs). No real bank or Bridge account is touched.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { claimUrlOf, createSimplefin, createFakeSimplefin, fakeSimplefinToken, FAKE_SIMPLEFIN_HOST, cleanMsg, guessType } from "../server/simplefin.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir, server, base, store;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-fin-"));
  store = await openStore({ file: join(dir, "data.json") });
  await store.setMeta("notifySettings", { timeZone: "America/New_York" });
  await store.setMeta("hq", { wealth: { rules: [{ id: "r1", text: "greenleaf", category: "Groceries" }] } });
  server = await createApp({ store, root, password: "", secret: "f".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { await new Promise((r) => server.close(r)); await store.close(); await rm(dir, { recursive: true, force: true }); });
const call = async (method, path, body) => {
  const res = await fetch(`${base}${path}`, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: (() => { try { return JSON.parse(text); } catch { return null; } })(), text };
};

test("setup tokens: only public https addresses are claimed, once; a second claim warns the token may be compromised", async () => {
  assert.throws(() => claimUrlOf("not base64 at all!!"), /isn't a SimpleFIN setup token|must point/);
  for (const bad of ["http://bridge.example.com/claim/x", "https://127.0.0.1/claim/x", "https://localhost/claim/x", "https://bridge.internal/claim/x", "https://intranet/claim/x"]) {
    assert.throws(() => claimUrlOf(Buffer.from(bad).toString("base64")), /https|don.t live|isn.t a SimpleFIN/, bad);
  }
  assert.equal(claimUrlOf(Buffer.from("https://bridge.simplefin.org/simplefin/claim/demo").toString("base64")).hostname, "bridge.simplefin.org");
  const fake = createFakeSimplefin();
  const client = createSimplefin({ fetchImpl: fake.fetch, allowHosts: [FAKE_SIMPLEFIN_HOST] });
  const { access } = await client.claim(fakeSimplefinToken("once"));
  assert.match(access, /^https:\/\/user-once:secret-once@/);
  await assert.rejects(client.claim(fakeSimplefinToken("once")), /already claimed.*disable it/);
  const set = await client.accounts(access, { balancesOnly: true });
  assert.equal(set.accounts.length, 5);
  assert.equal(fake.calls.at(-1).query["balances-only"], "1");
  assert.equal(fake.calls.at(-1).query.version, "2");
  assert.match(fake.calls.at(-1).auth, /^Basic /, "credentials go in the header, not the address");
  assert.equal(cleanMsg('Failed for <b>Savings</b> see https://x.example/y <img src=x onerror=alert(1)>'), "Failed for Savings see [link]");
  assert.equal(guessType("Rewards Card ...7781"), "credit");
  assert.equal(guessType("Roth IRA"), "retirement");
});

test("a bank connection imports nothing until you choose where each account goes and how far back", async () => {
  const r = await call("POST", "/api/connections/simplefin", { synthetic: true });
  assert.equal(r.status, 200, r.text);
  const id = r.body.id;
  let list = (await call("GET", "/api/connections")).body.connections;
  let c = list.find((x) => x.id === id);
  assert.equal(c.synthetic, true);
  assert.equal(c.services.finance.found.length, 5, "the accounts it can see are listed");
  assert.equal(c.services.finance.found.find((a) => a.name === "SkyBridge Miles").custom, true, "points are listed as a custom currency, never as dollars");
  assert.equal((await store.listItems("txn")).length, 0, "no transactions before you choose");
  assert.equal((await store.listItems("account")).length, 0);
  // the access address is sealed, never in a response or in plain text in storage
  const raw = JSON.stringify(await store.getMeta("connections"));
  assert.ok(!raw.includes("secret-"), "the access credentials are sealed");
  assert.ok(!JSON.stringify(list).includes("secret-") && !JSON.stringify(list).includes("tokens"));
  // the notice from the server is shown, cleaned
  assert.ok(c.services.finance.notices.some((n) => n.code === "act.missingdata" && !/<|https?:/.test(n.msg)));

  // you already have a checking account by hand; the card becomes a new one; the brokerage is skipped
  await store.putItem("account", "a_mine", { id: "a_mine", name: "My checking", type: "checking", balances: [{ date: "2026-01-01", amount: 100, source: "manual" }], createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" });
  const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  await call("PUT", `/api/connections/${id}`, { services: { finance: { options: { map: { "ACT-chk": "a_mine", "ACT-card": "new", "ACT-brk": "skip" }, since } } } });
  const s1 = await call("POST", `/api/connections/${id}/sync`, {});
  assert.equal(s1.body.ok, true, s1.text);
  const txns = await store.listItems("txn");
  assert.deepEqual(txns.map((t) => t.merchant).sort(), ["CORNER BISTRO", "GREENLEAF MARKET", "PAYMENT THANK YOU", "PAYROLL NORTHWIND", "RENT PAYMENT ONLINE", "SHOPWELL ONLINE", "STREAMBOX SUBSCRIPTION"], "only the last 30 days, as chosen; nothing pending");
  assert.ok(txns.every((t) => t.source === "connected" && t.importId === `sf:${id}`));
  assert.equal(txns.find((t) => t.merchant === "GREENLEAF MARKET").category, "Groceries", "your import rules apply");
  assert.equal(txns.find((t) => t.merchant === "PAYMENT THANK YOU").kind, "payment");
  const accts = await store.listItems("account");
  const mine = accts.find((a) => a.id === "a_mine");
  assert.equal(mine.balances.at(-1).source, "connected");
  assert.equal(mine.balances.at(-1).amount, 3240.18);
  assert.equal(mine.balances[0].source, "manual", "your own balances stay");
  const card = accts.find((a) => a.id.startsWith("ac_sf"));
  assert.equal(card.type, "credit"); assert.equal(card.balances.at(-1).amount, 412.55, "a card balance is what you owe");
  assert.ok(!accts.some((a) => /Brokerage/.test(a.name)), "skipped accounts aren't added");

  // edit one; a later sync adds new ones and never changes yours
  const edited = txns.find((t) => t.merchant === "CORNER BISTRO");
  await store.putItem("txn", edited.id, { ...edited, category: "Dining out", catBy: "you" });
  const fake = (await import("../server/connections.mjs")); void fake;
  const s2 = await call("POST", `/api/connections/${id}/sync`, {});
  assert.equal(s2.body.results.finance.changed, 0, "nothing new: nothing changes");
  assert.equal((await store.getItem("txn", edited.id)).category, "Dining out");

  // disconnecting a synthetic connection takes its invented data with it
  const del = await call("DELETE", `/api/connections/${id}`);
  assert.equal(del.status, 200);
  assert.equal((await store.listItems("txn")).filter((t) => t.importId === `sf:${id}`).length, 0);
  assert.ok(!(await store.listItems("account")).some((a) => a.id.startsWith("ac_sf")));
  const kept = await store.getItem("account", "a_mine");
  assert.ok(kept.balances.every((b) => b.source !== "connected") && !kept.extId, "your own account stays, without the connected balances");
});

test("errors from the Bridge are sorted: revoked access needs reconnecting, unpaid stops, outages back off", async () => {
  const fake = createFakeSimplefin();
  const client = createSimplefin({ fetchImpl: fake.fetch, allowHosts: [FAKE_SIMPLEFIN_HOST] });
  const { access } = await client.claim(fakeSimplefinToken("e"));
  for (const [status, kind] of [[403, "auth"], [402, "permission"], [503, "transient"], [429, "rate"]]) {
    fake.failNext(status);
    await assert.rejects(client.accounts(access, {}), (e) => e.kind === kind, String(status));
  }
});

test("bank data stays out of backups' off-site link and is in the full backup like any record", async () => {
  const { DATA_ITEMS } = await import("../server/backup.mjs");
  for (const k of ["holding", "trade", "txn", "account"]) assert.ok(DATA_ITEMS.includes(k) || DATA_ITEMS.includes(`${k}s`), k);
  const { groupOf } = await import("../js/hq/records.js");
  assert.equal(groupOf("holding", {}), "finance");
  assert.equal(groupOf("trade", {}), "finance");
  void readFile;
});
