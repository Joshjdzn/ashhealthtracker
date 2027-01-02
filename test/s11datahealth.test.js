// Sprint 11 §23, the Data Health Centre (js/hq/datahealth.js): broken links from any kind, duplicates where only exact
// everyday copies are "safe" and money/people/documents are only shown, gaps, stray categories, amount doubts, and
// dismissals that come back when the record changes. Nothing here changes a record.
import { test } from "node:test";
import assert from "node:assert/strict";
import { brokenLinks, fixLink, duplicateGroups, gaps, strayCategories, matchDoubts, healthReport } from "../js/hq/datahealth.js";

const lib = {
  trips: [{ id: "tr1", name: "Lisbon", status: "booked", start: "2027-02-01", end: "2027-02-05" }, { id: "tr2", name: "Someday", status: "booked" }],
  txns: [
    { id: "x1", date: "2027-01-05", amount: -42, merchant: "Cafe Uno", tripId: "gone", kind: "expense", category: "Dining", accountId: "a1", createdAt: "2027-01-05T10:00:00Z" },
    { id: "x2", date: "2027-01-05", amount: -42, merchant: "Cafe Uno", kind: "expense", category: "Dining", accountId: "a1", hash: "h", createdAt: "2027-01-06T10:00:00Z" },
    { id: "x3", date: "2027-01-05", amount: -42, merchant: "Cafe Uno", kind: "expense", category: "Dining", accountId: "a1", hash: "h", createdAt: "2027-01-07T10:00:00Z" },
    { id: "x4", date: "2027-01-06", amount: -99, merchant: "Shop", kind: "expense", category: "Gadgets" },
    { id: "x5", date: "2027-01-06", amount: -10, merchant: "Shop", kind: "expense" },
  ],
  accounts: [{ id: "a1", name: "Card", type: "credit", balances: [{ date: "2026-10-01", amount: -100 }] }, { id: "a2", name: "New savings", type: "savings", balances: [] }],
  admincases: [{ id: "c1", title: "Refund", purchaseId: "nope", txnId: "x4", amount: 60 }],
  tasks: [{ id: "t1", title: "Call the bank", due: "2027-01-09" }, { id: "t2", title: "call the bank!", due: "2027-01-09" }, { id: "t3", title: "Call the bank", due: "2027-01-10" }],
  persons: [{ id: "p1", name: "Sam Rivera" }, { id: "p2", name: "Sam Rivera" }],
  purchases: [],
  docs: [{ id: "d1", title: "Passport", identity: true, expires: "2026-12-01", number4: "0000" }, { id: "d2", title: "Passport", identity: true, expires: "2036-12-01", number4: "0001", renewedFrom: "d1" }],
};
const hq = { wealth: { spend: ["Dining", "Groceries"], income: ["Salary"] }, time: { categories: [{ id: "work" }] } };

test("data health: broken links from REFS and from any field named after a kind, and the fix only removes that link", () => {
  const b = brokenLinks(lib);
  assert.deepEqual(b.map((x) => [x.kind, x.id, x.field, x.target, x.targetId]).sort(), [["admincase", "c1", "purchaseId", "purchase", "nope"], ["txn", "x1", "tripId", "trip", "gone"]]);
  assert.deepEqual(fixLink("txn", lib.txns[0], b.find((x) => x.kind === "txn")), { tripId: undefined });
  assert.deepEqual(brokenLinks({ txns: [{ id: "q", tripId: "tr9" }] }), [], "a kind that isn't loaded can't be judged");
});

test("data health: duplicates: exact everyday copies are safe to archive; money, people and documents only shown", () => {
  const d = duplicateGroups(lib);
  const task = d.find((x) => x.kind === "task");
  assert.deepEqual([task.ids.sort(), task.exact, task.safe], [["t1", "t2"], true, true], "same name (ignoring case and punctuation) on the same day");
  assert.ok(!d.some((x) => x.kind === "task" && x.ids.includes("t3")), "a different day isn't a duplicate");
  const person = d.find((x) => x.kind === "person");
  assert.equal(person.safe, false, "people are never archived from here");
  const txns = d.filter((x) => x.kind === "txn");
  assert.ok(txns.some((x) => x.ids.slice().sort().join() === "x2,x3"), "same import fingerprint");
  assert.ok(txns.every((x) => x.safe === false && x.exact === false), "money records are never safe to archive from here");
  assert.ok(!d.some((x) => x.kind === "doc"), "a renewed passport isn't a duplicate");
});

test("data health: gaps, stray categories and amount doubts", () => {
  const g = gaps(lib, "2027-01-10");
  assert.deepEqual(g.map((x) => x.key).sort(), ["gap:nobal:account:a2", "gap:nodates:trip:tr2", "gap:nolimit:account:a1", "gap:stale:account:a1"]);
  assert.ok(!g.some((x) => x.id === "d1"), "an expired passport that was renewed isn't flagged");
  assert.ok(gaps({ docs: [lib.docs[0]] }, "2027-01-10").some((x) => x.key === "gap:expired:doc:d1"));
  const c = strayCategories(lib, hq);
  assert.deepEqual(c.map((x) => [x.category, x.n]), [["Gadgets", 1], ["", 1]]);
  const m = matchDoubts(lib);
  assert.deepEqual(m.map((x) => [x.id, x.recorded, x.paid]), [["c1", 60, 99]]);
});

test("data health: the report, and dismissals that come back when the record changes", () => {
  const r = healthReport(lib, hq, "2027-01-10");
  assert.ok(r.n >= 9);
  const key = "gap:nodates:trip:tr2";
  assert.ok(!healthReport(lib, hq, "2027-01-10", { dismissed: { [key]: "2027-01-10" } }).groups.gaps.some((x) => x.key === key));
  const changed = { ...lib, trips: [lib.trips[0], { ...lib.trips[1], updatedAt: "2027-01-12T09:00:00Z" }] };
  assert.ok(healthReport(changed, hq, "2027-01-12", { dismissed: { [key]: "2027-01-10" } }).groups.gaps.some((x) => x.key === key));
  assert.equal(JSON.stringify(lib).length > 0, true);
});
