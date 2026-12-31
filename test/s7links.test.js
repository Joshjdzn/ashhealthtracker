// Sprint 07, milestone 1: one record per real thing, linked everywhere. References and extra links read the same
// way; duplicates and bank matches come with reasons; deleting never takes money records with it unless ticked;
// the server keeps a change history a page can't forge, and deleted records can be put back.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import * as L from "../js/hq/links.js";
import { KIND_IDS, KINDS, cleanRecord, sensitiveKinds, stripPrivate } from "../js/hq/records.js";
import { CLEAN } from "../js/library.js";
import { DATA_ITEMS } from "../server/backup.mjs";

const lib = {
  trips: [{ id: "tr_1", name: "Lisbon", with: ["p_k"] }],
  persons: [{ id: "p_k", name: "Kim" }],
  reservations: [
    { id: "re_f", tripId: "tr_1", type: "flight", name: "SFO–LIS", confirmation: "ABC123", travelers: ["me", "p_k"], txnIds: ["tx_1"], start: "2027-05-01T17:00" },
    { id: "re_h", tripId: "tr_1", type: "lodging", name: "Casa Azul", start: "2027-05-02T15:00" },
  ],
  expenses: [
    { id: "ex_1", tripId: "tr_1", reservationId: "re_f", title: "Flights", actual: 1400, txnIds: ["tx_1"], split: { mode: "equal", among: ["me", "p_k"] } },
    { id: "ex_2", tripId: "tr_1", title: "Snacks", estimate: 20 },
  ],
  txns: [{ id: "tx_1", date: "2027-02-01", amount: -1400, merchant: "TAP AIR", tripId: "tr_1" }],
  peers: [{ id: "pe_1", person: "p_k", dir: "received", amount: 700, tripId: "tr_1", expenseId: "ex_1" }],
};

test("kind names are lowercase letters and never collide with Health's library lists", () => {
  for (const k of KIND_IDS) assert.match(k, /^[a-z]+$/, k);
  for (const k of Object.keys(CLEAN)) assert.equal(KINDS[k], undefined, `${k} is a Health library kind`);
  for (const k of KIND_IDS) assert.ok(DATA_ITEMS.includes(k), `${k} is in backups`);
  for (const k of ["reservation", "place"]) assert.ok(sensitiveKinds("travel").includes(k));
  for (const k of ["expense", "peer", "loan", "loyalty"]) assert.ok(sensitiveKinds("finance").includes(k));
  const out = stripPrivate({ library: { reservations: [{ id: "r" }], peers: [{ id: "p" }], tasks: [{ id: "t" }] } }, {});
  assert.equal(out.library.reservations, undefined); assert.equal(out.library.peers, undefined); assert.equal(out.library.tasks.length, 1);
});

test("links: reference fields and extra links read the same way", () => {
  const l = L.linksOf("expense", lib.expenses[0]);
  assert.deepEqual(l.map((x) => `${x.k}:${x.id}:${x.via}`).sort(), ["person:p_k:split", "reservation:re_f:reservationId", "trip:tr_1:tripId", "txn:tx_1:txnIds"]);
  assert.ok(!l.some((x) => x.id === "me"));
  const extra = L.linksOf("task", { links: [{ k: "trip", id: "tr_1", rel: "prep" }] });
  assert.deepEqual(extra, [{ k: "trip", id: "tr_1", rel: "prep", via: "links" }]);
  const idx = L.buildIndex(lib);
  const toTrip = idx.to("trip", "tr_1").map((x) => `${x.k}:${x.id}`).sort();
  assert.deepEqual(toTrip, ["expense:ex_1", "expense:ex_2", "peer:pe_1", "reservation:re_f", "reservation:re_h", "txn:tx_1"]);
  assert.deepEqual(idx.to("txn", "tx_1").map((x) => x.id).sort(), ["ex_1", "re_f"]);
  assert.equal(idx.get("person", "p_k").name, "Kim");
});

test("deleting a trip offers its parts but never ticks money records; everything else is only unlinked", () => {
  const plan = L.deletePlan(L.buildIndex(lib), "trip", "tr_1");
  const owned = Object.fromEntries(plan.owned.map((o) => [o.id, o]));
  assert.equal(owned.re_f.financial, true); // linked to a bank transaction
  assert.equal(owned.re_f.suggest, false);
  assert.equal(owned.re_h.suggest, true); // a booking with no money attached
  assert.equal(owned.ex_1.financial, true);
  assert.equal(owned.ex_2.suggest, false); // expenses are financial: never pre-ticked
  assert.deepEqual(plan.unlink.map((u) => u.id).sort(), ["pe_1", "tx_1"]);
  assert.deepEqual(L.unlinkPatch("txn", lib.txns[0], { k: "trip", id: "tr_1" }), { tripId: undefined });
  assert.deepEqual(L.unlinkPatch("reservation", lib.reservations[0], { k: "txn", id: "tx_1" }), { txnIds: [] });
  assert.deepEqual(L.unlinkPatch("expense", lib.expenses[0], { k: "person", id: "p_k" }).split.among, ["me"]);
  assert.deepEqual(L.unlinkPatch("task", { links: [{ k: "trip", id: "tr_1" }, { k: "goal", id: "g" }] }, { k: "trip", id: "tr_1" }), { links: [{ k: "goal", id: "g" }] });
});

test("duplicates: same confirmation or flight is decisive; transfers between accounts aren't duplicates", () => {
  const d = L.duplicates("reservation", { id: "new", type: "flight", name: "Lisbon flight", confirmation: "abc-123" }, lib.reservations);
  assert.equal(d[0].id, "re_f"); assert.match(d[0].why.join(), /confirmation/);
  const seg = L.duplicates("reservation", { id: "n2", type: "flight", name: "x", segments: [{ carrier: "TP", number: "234", dep: "2027-05-01T17:00" }] }, [{ id: "o", type: "flight", name: "y", start: "2027-05-01T17:00", segments: [{ carrier: "TP", number: "234", dep: "2027-05-01T17:00" }] }]);
  assert.equal(seg[0].id, "o");
  const tx = [{ id: "a", date: "2027-01-02", amount: -12.5, merchant: "Blue Bottle Coffee", accountId: "chk" }];
  assert.equal(L.duplicates("txn", { id: "b", date: "2027-01-03", amount: -12.5, merchant: "BLUE BOTTLE COFFEE #12", accountId: "chk" }, tx)[0].id, "a");
  assert.equal(L.duplicates("txn", { id: "c", date: "2027-01-02", amount: -12.5, merchant: "Blue Bottle Coffee", accountId: "sav" }, tx).length, 0);
  assert.equal(L.duplicates("peer", { id: "x", platform: "venmo", ref: "V-99", person: "p", dir: "sent", amount: 5, date: "2027-01-01" }, [{ id: "y", platform: "venmo", ref: "v 99", person: "p", dir: "sent", amount: 5, date: "2027-01-01" }])[0].score, 1);
});

test("bank matches: one clear winner is automatic; close calls are for review", () => {
  const txns = [
    { id: "t1", date: "2027-02-01", amount: -1400, merchant: "TAP AIR PORTUGAL" },
    { id: "t2", date: "2027-02-10", amount: -1400, merchant: "Rent" },
    { id: "t3", date: "2027-02-01", amount: 1400, merchant: "TAP refund" },
  ];
  const m = L.matchTxns(null, txns, { amount: 1400, date: "2027-02-01", name: "TAP Air flights" });
  assert.equal(m[0].id, "t1"); assert.equal(m[0].auto, true);
  assert.ok(!m.some((x) => x.id === "t3"), "money in isn't a payment out");
  const close = L.matchTxns(null, [{ id: "a", date: "2027-02-01", amount: -50, merchant: "Shop" }, { id: "b", date: "2027-02-01", amount: -50, merchant: "Shop" }], { amount: 50, date: "2027-02-01", name: "Shop" });
  assert.equal(close.some((x) => x.auto), false);
  assert.equal(L.matchTxns(null, txns, { amount: 1400, taken: new Set(["t1"]), date: "2027-02-01" }).length, 0, "outside the date window");
  assert.equal(L.matchTxns(null, txns, { amount: 1400, taken: new Set(["t1"]), date: "2027-02-01", window: 30 })[0].id, "t2");
  const fx = L.matchTxns(null, [{ id: "c", date: "2027-02-03", amount: -110.4, merchant: "Hotel" }], { amount: 108, tolerancePct: 3, date: "2027-02-01" });
  assert.equal(fx[0].id, "c");
});

test("history entries say what changed and keep short old values only", () => {
  const prev = { id: "x", amount: 10, date: "2027-01-01", notes: "a long private note", updatedAt: "a", hist: [] };
  const next = { ...prev, amount: 12, notes: "changed", updatedAt: "b" };
  const e = L.historyEntry(prev, next, { by: "you", at: "2027-01-02T00:00:00.000Z" });
  assert.deepEqual(e, { at: "2027-01-02T00:00:00.000Z", by: "you", f: ["amount", "notes"], was: { amount: 10 } });
  assert.equal(L.historyEntry(prev, { ...prev, updatedAt: "c" }), null);
  assert.deepEqual(L.historyEntry(null, next, { at: "t" }).f, ["created"]);
  let h = [];
  for (let i = 0; i < 50; i++) h = L.withHistory({ hist: h, n: i }, { n: i + 1 }, { at: `t${i}` });
  assert.equal(h.length, 40);
  assert.equal(L.provText({ source: "import", prov: { via: "import", label: "Chase CSV" } }), "Imported · Chase CSV");
  assert.equal(L.provText({ source: "manual" }), "Recorded by you");
});

/* ── on the server ── */
const PASSWORD = "a long scratch password";
let dir, server, base, cookie = "";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-s7-"));
  const store = await openStore({ file: join(dir, "data.json") });
  server = await createApp({ store, root, password: PASSWORD, secret: "h".repeat(32), requireAuth: true, backupSchedule: false });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
  const r = await fetch(`${base}/login`, { method: "POST", body: `password=${encodeURIComponent(PASSWORD)}`, redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" } });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
after(async () => { await new Promise((r) => server.close(r)); await rm(dir, { recursive: true, force: true }); });
const call = async (method, path, body) => {
  const res = await fetch(`${base}${path}`, { method, headers: { cookie, ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};

test("the server writes the change history; a forged one is ignored", async () => {
  const a = await call("PUT", "/api/items/expense/ex_9", { title: "Dinner", actual: 80, currency: "EUR", hist: [{ at: "2020-01-01T00:00:00Z", by: "you", f: ["nothing"] }] });
  assert.equal(a.status, 200);
  assert.deepEqual(a.body.item.hist.map((h) => h.f), [["created"]]);
  const b = await call("PUT", "/api/items/expense/ex_9", { ...a.body.item, actual: 84.5, _by: "match" });
  assert.equal(b.body.item.hist.length, 2);
  assert.deepEqual(b.body.item.hist[1].f, ["actual"]);
  assert.equal(b.body.item.hist[1].was.actual, 80);
  assert.equal(b.body.item.hist[1].by, "match");
  const c = await call("PUT", "/api/items/expense/ex_9", { ...b.body.item, _by: "admin" });
  assert.equal(c.body.item.hist.length, 2, "an unchanged save adds nothing");
});

test("a deleted record can be restored once from Recently deleted, with its history", async () => {
  await call("PUT", "/api/items/peer/pe_9", { date: "2027-01-05", person: "p_k", dir: "received", amount: 250, platform: "venmo", purpose: "reimbursement" });
  const d = await call("DELETE", "/api/items/peer/pe_9");
  assert.equal(d.status, 200); assert.ok(d.body.bin);
  const binList = await call("GET", "/api/bin");
  const row = binList.body.items.find((x) => x.id === "pe_9");
  assert.equal(row.kind, "peer"); assert.equal(row.label2, "Peer payment");
  const r = await call("POST", "/api/bin/restore", { key: d.body.bin });
  assert.equal(r.status, 200);
  assert.equal(r.body.item.amount, 250);
  assert.deepEqual(r.body.item.hist.at(-1).f, ["restored"]);
  assert.equal((await call("POST", "/api/bin/restore", { key: d.body.bin })).status, 404, "only once");
  const st = (await call("GET", "/api/state")).body;
  assert.equal(st.library.peers.find((x) => x.id === "pe_9").amount, 250);
  // restoring never replaces a record that came back another way
  const d2 = await call("DELETE", "/api/items/peer/pe_9");
  await call("PUT", "/api/items/peer/pe_9", { date: "2027-01-06", dir: "sent", amount: 1, platform: "cash" });
  assert.equal((await call("POST", "/api/bin/restore", { key: d2.body.bin })).status, 409);
});

test("new kinds store and clean: reservations with segments, loans with events, splits on expenses", () => {
  const r = cleanRecord("reservation", { name: "Return", type: "flight", segments: [{ carrier: "TP", number: "235", from: "LIS", to: "SFO", dep: "2027-05-10T12:00", depTz: "Europe/Lisbon", arr: "2027-05-10T15:30", arrTz: "America/Los_Angeles", travelers: ["me", "bad id!"] }] });
  assert.deepEqual(r.segments[0].travelers, ["me"]);
  const l = cleanRecord("loan", { name: "Car help", principal: 5000, dir: "lent", method: "zero", events: [{ date: "2027-02-01", type: "payment", amount: 250 }, { type: "payment", amount: 5 }] });
  assert.equal(l.events.length, 1);
  const e = cleanRecord("expense", { title: "Hotel", actual: 600, split: { mode: "percent", among: ["me", "p_k"], percents: { me: 50, p_k: 50, "bad key!": 3 } } });
  assert.deepEqual(e.split.percents, { me: 50, p_k: 50 });
  assert.equal(cleanRecord("expense", { actual: 5 }), null, "needs a description");
  assert.equal(cleanRecord("place", { name: "Somewhere", lat: 120 }).lat, undefined, "coordinates are checked, never made up");
});
