// Sprint 11 §11, advanced wealth (js/hq/wealth4.js): a card's statement next to its current balance, benefits with
// their period and expiry, money owed to you with its basis, and a year in review that lists gaps instead of zeros.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardCycle, periodOf, benefitsView, receivables, receivableTotals, annualReport } from "../js/hq/wealth4.js";

const card = { id: "c1", name: "Card", type: "credit", currency: "USD", annualFee: 95, limit: 5000,
  balances: [{ date: "2027-01-09", amount: -900 }], statements: [{ close: "2026-12-05", balance: 700, due: "2026-12-30" }, { close: "2027-01-05", balance: 1000, due: "2027-01-30", min: 35 }],
  benefits: [
    { id: "b1", name: "Travel credit", value: 300, period: "annual", resetMonth: 7, uses: [{ date: "2026-08-01", amount: 200 }, { date: "2026-06-01", amount: 300 }] },
    { id: "b2", name: "Streaming", value: 10, period: "monthly", uses: [{ date: "2027-01-02", amount: 10 }] },
    { id: "b3", name: "Lounge", period: "once", expires: "2027-01-20" },
    { id: "b4", name: "Old perk", value: 50, period: "once", expires: "2026-12-01" },
  ] };
const txns = [
  { id: "t1", accountId: "c1", date: "2027-01-07", amount: 400, kind: "payment" },
  { id: "t2", accountId: "c1", date: "2027-01-08", amount: -320, kind: "expense" },
  { id: "t3", accountId: "c1", date: "2027-01-08", amount: 20, kind: "refund" },
  { id: "t4", accountId: "c1", date: "2027-01-04", amount: -50, kind: "expense" },
  { id: "t5", accountId: "c1", date: "2027-01-08", amount: -100, kind: "expense", dupOf: "t2" },
];

test("cards: the statement, what's been paid since, what's left to pay it in full, and the current balance", () => {
  const x = cardCycle(card, txns, "2027-01-10");
  assert.deepEqual(x.statement, { close: "2027-01-05", balance: 1000, due: "2027-01-30", min: 35, paid: null });
  assert.equal(x.paidSince, 400); assert.equal(x.newSince, 300, "spending since, less the refund; copies ignored");
  assert.equal(x.toPayStatement, 600); assert.equal(x.dueIn, 20);
  assert.deepEqual(x.current, { amount: 900, asOf: "2027-01-09", source: "manual" });
  assert.equal(x.gap, 0, "statement − payments + new spending matches the current balance");
  assert.deepEqual(cardCycle({ id: "c2", currency: "USD" }, [], "2027-01-10").missing, ["a statement", "a current balance"]);
});

test("benefits: periods, what's left, expiry, and the fee against logged use", () => {
  assert.deepEqual(periodOf("annual", "2027-01-10", 7), { start: "2026-07-01", end: "2027-06-30" });
  assert.deepEqual(periodOf("quarterly", "2027-05-10"), { start: "2027-04-01", end: "2027-06-30" });
  assert.deepEqual(periodOf("monthly", "2027-01-10"), { start: "2027-01-01", end: "2027-01-31" });
  const v = benefitsView([card], "2027-01-10");
  const by = Object.fromEntries(v.items.map((x) => [x.b.id, x]));
  assert.equal(by.b1.used, 200, "June's use belongs to the last card year"); assert.equal(by.b1.left, 100); assert.equal(by.b1.status, "available");
  assert.equal(by.b2.status, "used"); assert.equal(by.b3.status, "expiring"); assert.equal(by.b4.status, "expired");
  assert.equal(v.items[0].b.id, "b3", "ending soon comes first");
  assert.deepEqual([v.cards[0].usedYear, v.cards[0].covers], [510, true], "logged use in 12 months against the fee; a fact, not a verdict");
});

test("owed to you: one list with its basis, overdue first, totals per currency", () => {
  const rows = receivables({
    loans: [{ l: { id: "l1", name: "Loan to Sam", dir: "lent", counterparty: "Sam", currency: "USD" }, v: { balance: 800, late: [{ date: "2027-01-01" }], next: "2027-02-01" } }, { l: { id: "l2", name: "My car", dir: "borrowed" }, v: { balance: 9000 } }],
    owed: [{ id: "p1", name: "Priya", amount: 45, currency: "USD" }],
    cases: [{ id: "c1", title: "Refund", amountKind: "expected", amount: 129, currency: "USD", status: "waiting", expectedBy: "2027-01-20" }, { id: "c2", title: "Claim", amountKind: "disputed", amount: 60, currency: "EUR", status: "open" }, { id: "c3", title: "Old refund", amountKind: "refunded", amount: 35, currency: "USD", status: "resolved", resolvedOn: "2026-12-20" }],
    expected: [{ id: "e1", name: "Invoice", amount: 1200, date: "2027-01-05" }, { id: "e2", name: "Done", amount: 5, received: true }],
    cur: "USD", today: "2027-01-10" });
  assert.deepEqual(rows.map((r) => [r.key, r.status, r.basis]), [["loan:l1", "overdue", "contractual"], ["exp:e1", "overdue", "expected"], ["case:c1", "open", "expected"], ["person:p1", "open", "agreed"], ["case:c2", "open", "disputed"], ["case:c3", "received", "verified"]]);
  const t = receivableTotals(rows);
  assert.deepEqual(t.USD, { total: 2174, overdue: 2000, byBasis: { contractual: 800, expected: 1329, agreed: 45 } });
  assert.deepEqual(t.EUR, { total: 60, overdue: 0, byBasis: { disputed: 60 } }, "currencies are never added together");
});

test("year in review: from your records, with gaps said out loud", () => {
  const accounts = [{ id: "chk", name: "Checking", type: "checking", currency: "USD", balances: [{ date: "2025-12-31", amount: 1000 }, { date: "2026-12-31", amount: 3000 }] },
    { id: "inv", name: "Brokerage", type: "investment", currency: "USD", balances: [{ date: "2025-12-20", amount: 10000 }, { date: "2026-12-30", amount: 12500 }] }];
  const tx = [
    { id: "1", date: "2026-01-15", amount: 4000, kind: "income", merchant: "Employer", accountId: "chk" },
    { id: "2", date: "2026-02-15", amount: -1500, kind: "expense", category: "Housing", accountId: "chk" },
    { id: "3", date: "2026-03-01", amount: -1000, kind: "transfer", accountId: "chk", toAccountId: "inv" },
    { id: "4", date: "2026-05-01", amount: -900, kind: "expense", category: "Travel", tripId: "t1", accountId: "chk" },
    { id: "5", date: "2026-06-01", amount: -15, kind: "expense", category: "Subscriptions", billId: "b1", accountId: "chk" },
  ];
  const r = annualReport("2026", { txns: tx, accounts, bills: [{ id: "b1", name: "Music", kind: "subscription" }], loans: [{ dir: "lent", events: [{ type: "payment", date: "2026-04-01", amount: 200, interest: 10 }] }], cur: "USD", today: "2027-01-10", largeAt: 500 });
  assert.equal(r.partial, false);
  assert.deepEqual([r.flow.personal.in, r.flow.personal.out], [4000, 2415]);
  assert.deepEqual(r.savings, { amount: 1585, rate: 39.6 });
  assert.deepEqual([r.netWorth.start, r.netWorth.end, r.netWorth.change], [11000, 15500, 4500]);
  assert.deepEqual(r.invest, { contributions: 1000, startBal: 10000, endBal: 12500, reported: 1500 });
  assert.deepEqual(r.subscriptions, { paid: 15, count: 1 });
  assert.deepEqual(r.travel, { spent: 900, trips: 1 });
  assert.deepEqual([r.loans.paidIn, r.loans.interestIn], [200, 10]);
  assert.deepEqual(r.large.map((t) => t.id), ["2", "4"]);
  assert.match(r.gaps[0], /cover 5 of 12 months/);
  const empty = annualReport("2020", { txns: tx, accounts, cur: "USD", today: "2027-01-10" });
  assert.equal(empty.savings, null, "no records: no savings figure, not zero");
  assert.equal(empty.netWorth.change, null);
  assert.ok(empty.gaps.includes("No transactions recorded for this year."));
  assert.equal(annualReport("2027", { txns: tx, accounts, cur: "USD", today: "2027-01-10" }).partial, true);
});
