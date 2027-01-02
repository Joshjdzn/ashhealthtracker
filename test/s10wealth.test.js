// Sprint 10 Wealth: custom repayment plans, premiums, payment order, late-fee notes, obligations, cancel deadlines,
// shared subscriptions, and analysis that keeps transfers and distributions apart (js/hq/wealth3.js, money.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { customPlan, lateFeeNote, obligations, cancelDeadlines, myShare, flowSplit, emergencyFund, incomeSources, largePurchases, spendTrend } from "../js/hq/wealth3.js";
import { loanView, latePayments } from "../js/hq/wealth2.js";
import { loanLedger } from "../js/hq/money.js";
import { cleanRecord, cleanHQ } from "../js/hq/records.js";

const loan = (x = {}) => ({ id: "l1", name: "Car help", dir: "lent", principal: 1000, currency: "USD", start: "2026-10-01", method: "zero", status: "active", events: [], ...x });

test("a custom plan fills the earliest instalment first; late only after the grace period, only while active", () => {
  const l = loan({ graceDays: 5, custom: [{ date: "2026-11-01", amount: 300 }, { date: "2026-12-01", amount: 300 }, { date: "2027-01-01", amount: 400 }], events: [{ date: "2026-11-02", type: "payment", amount: 300 }, { date: "2026-12-20", type: "payment", amount: 100 }] });
  const p = customPlan(l, "2026-12-03");
  assert.deepEqual(p.rows.map((r) => r.status), ["paid", "due", "upcoming"], "inside the grace period it's due, not late; a payment dated later doesn't count yet");
  const q = customPlan(l, "2026-12-21");
  assert.deepEqual(q.rows.map((r) => r.status), ["paid", "late", "upcoming"]);
  assert.equal(q.late[0].short, 200);
  assert.equal(q.paid, 400); assert.equal(q.left, 600);
  // every page agrees: latePayments follows the custom plan
  assert.deepEqual(latePayments(l, "2026-12-21"), q.late);
  assert.deepEqual(latePayments({ ...l, status: "paused" }, "2026-12-21"), [], "a paused loan is never late");
  // the view uses the plan, not a level-payment projection
  const v = loanView(l, "2026-12-21");
  assert.equal(v.remaining, null); assert.equal(v.next, "2027-01-01"); assert.equal(v.payoff, "2027-01-01");
});

test("a fixed premium is owed from the start; principal-first changes only the order payments pay things off", () => {
  const base = { principal: 1000, start: "2026-10-01", method: "zero", cur: "USD", premium: 100 };
  const std = loanLedger(base, [{ date: "2026-11-01", type: "payment", amount: 300 }], "2026-11-02");
  assert.equal(std.balance, 800, "1,000 + 100 premium − 300");
  assert.equal(std.interestPaid, 100, "standard order pays the premium (interest-like) before principal");
  assert.equal(std.principalPaid, 200);
  const pf = loanLedger({ ...base, allocation: "principal-first" }, [{ date: "2026-11-01", type: "payment", amount: 300 }], "2026-11-02");
  assert.equal(pf.balance, 800, "the total owed is the same either way");
  assert.equal(pf.principalPaid, 300); assert.equal(pf.interestPaid, 0);
  assert.equal(std.rows[0].type, "premium");
});

test("a late fee is a note, never charged; non-cash obligations sort open first and know when they're overdue", () => {
  const l = loan({ lateFee: 25, graceDays: 3, custom: [{ date: "2026-11-01", amount: 500 }], events: [] });
  const late = latePayments(l, "2026-11-10");
  const n = lateFeeNote(l, late);
  assert.deepEqual(n, { amount: 25, after: "2026-11-04", currency: "USD" });
  assert.equal(loanView(l, "2026-11-10").balance, 1000, "the fee isn't added to what's owed");
  assert.equal(lateFeeNote({ ...l, lateFee: 0 }, late), null);
  const obs = obligations(loan({ noncash: [{ id: "a", text: "Done thing", done: true }, { id: "b", text: "Return the trailer", due: "2026-11-01" }, { id: "c", text: "Help move", due: "2027-03-01" }] }), "2026-12-01");
  assert.deepEqual(obs.map((o) => o.id), ["b", "c", "a"]);
  assert.equal(obs[0].late, true); assert.equal(obs[1].late, false);
  const rec = cleanRecord("loan", { name: "x", principal: 10, premium: 5, lateFee: 2, allocation: "principal-first", custom: [{ date: "2027-01-01", amount: 5 }], noncash: [{ text: "t" }], amendments: [{ date: "2027-01-01", change: "c" }], replaces: "l0" });
  assert.equal(rec.premium, 5); assert.equal(rec.custom.length, 1); assert.equal(rec.noncash[0].text, "t"); assert.equal(rec.replaces, "l0");
});

test("cancel deadlines: the day before a trial converts or a plan renews, minus notice; never for cancelled plans", () => {
  const bills = [
    { id: "a", name: "Trial", kind: "subscription", status: "trial", trialEnds: "2027-01-10", amount: 9 },
    { id: "b", name: "Annual", kind: "subscription", status: "active", renewsOn: "2027-02-01", noticeDays: 14, amount: 99 },
    { id: "c", name: "Gone", kind: "subscription", status: "cancelled", renewsOn: "2027-01-05", amount: 5 },
    { id: "d", name: "Electric", kind: "bill", status: "active", renewsOn: "2027-01-05", amount: 80 },
  ];
  const dl = cancelDeadlines(bills, "2027-01-01", 45);
  assert.deepEqual(dl.map((x) => [x.bill.id, x.date, x.basis]), [["a", "2027-01-09", "trial"], ["b", "2027-01-17", "renewal"]]);
  assert.equal(myShare({ amount: 20, sharePct: 25, currency: "USD" }), 5);
  assert.equal(myShare({ amount: 20, currency: "USD" }), 20, "without a share it's the whole amount");
});

const tx = (date, amount, kind, x = {}) => ({ id: `${date}${amount}${kind}`, date, amount, kind, ...x });
const txns = [
  tx("2026-11-03", 3000, "income", { merchant: "Studio payroll" }), tx("2026-11-05", -1200, "expense", { category: "Rent" }), tx("2026-11-09", -80, "expense", { category: "Food" }),
  tx("2026-11-10", -500, "transfer"), tx("2026-11-11", -300, "payment", { category: "Card payment" }), tx("2026-11-12", 20, "refund", { category: "Food" }),
  tx("2026-11-14", 2000, "income", { category: "Owner distribution", merchant: "Specular" }), tx("2026-11-15", -400, "expense", { scope: "business", category: "Software" }),
  tx("2026-11-16", 900, "income", { scope: "business", merchant: "Client A" }), tx("2026-11-20", -80, "expense", { category: "Food", dupOf: "x" }),
  tx("2026-12-05", -1200, "expense", { category: "Rent" }), tx("2026-12-06", -650, "expense", { category: "Travel" }),
];
test("flows kept apart: transfers, card payments and copies are never spending; distributions are their own line", () => {
  const s = flowSplit(txns, "2026-11-01", "2026-11-30", "USD");
  assert.deepEqual(s.personal, { in: 3000, out: 1260 }, "rent 1,200 + food 80 − refund 20; the copy isn't counted");
  assert.deepEqual(s.business, { in: 900, out: 400 });
  assert.equal(s.distributions, 2000);
  assert.equal(s.transfers, 800); assert.equal(s.transferCount, 2);
  const inc = incomeSources(txns, "2026-11-01", "2026-11-30", "USD");
  assert.deepEqual(inc.map((x) => [x.name, x.scope, x.amount]), [["Studio payroll", "personal", 3000], ["Specular", "distribution", 2000], ["Client A", "business", 900]]);
  assert.deepEqual(largePurchases(txns, "2026-01-01", "2026-12-31", 600, "USD").map((t) => t.amount), [-1200, -1200, -650]);
  assert.deepEqual(largePurchases(txns.map((t) => (t.category === "Rent" ? { ...t, merchant: "Rent" } : t)), "2026-01-01", "2026-12-31", 600, "USD", undefined, [{ name: "Rent" }]).map((t) => t.amount), [-650], "a regular bill isn't a purchase");
  const tr = spendTrend(txns, "2027-01-15", 3, "USD");
  assert.deepEqual(tr.map((m) => [m.month, m.total]), [["2026-10", null], ["2026-11", 1280], ["2026-12", 1850]], "a month with nothing recorded is null, not zero");
});

test("emergency fund: an estimate from whole months; unavailable (never zero) without data; other currencies left out", () => {
  const accounts = [{ id: "c", name: "Checking", type: "checking", currency: "USD", balances: [{ date: "2026-12-20", amount: 6000 }] }, { id: "e", name: "Euro savings", type: "savings", currency: "EUR", balances: [{ date: "2026-12-20", amount: 900 }] }];
  const ef = emergencyFund({ accounts, txns, today: "2027-01-15", cur: "USD" });
  assert.equal(ef.status, "ok"); assert.equal(ef.estimate, true);
  assert.equal(ef.monthly, 1555, "(1,260 + 1,850) / 2 whole months with transactions");
  assert.equal(ef.months, 3.9);
  assert.deepEqual(ef.excluded, ["Euro savings"]);
  assert.equal(emergencyFund({ accounts, txns: [], today: "2027-01-15", cur: "USD" }).status, "unavailable");
  assert.equal(emergencyFund({ accounts: [], txns, today: "2027-01-15" }).status, "unavailable");
  assert.equal(cleanHQ({ wealth: { largeAt: 750 } }).wealth.largeAt, 750);
  assert.equal(cleanHQ({ wealth: { largeAt: -1 } }).wealth.largeAt, 500);
});
