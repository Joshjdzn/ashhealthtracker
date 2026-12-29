// Sprint 02, milestone 4: import intelligence and what transactions say over time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { merchantKey, merchantName, categorize, matchTransfers, likelyRefund, reconcile, detectRecurring, monthlyFlow, freshness } from "../js/hq/wealthintel.js";

test("merchants are recognised however the bank writes them", () => {
  assert.equal(merchantKey("SQ *BLUE BOTTLE #123 OAKLAND CA"), merchantKey("Blue Bottle 4421"));
  assert.equal(merchantKey("NETFLIX.COM 866-579-7172 CA"), merchantKey("Netflix.com"));
  assert.equal(merchantKey("POS DEBIT CARD PURCHASE WHOLE FOODS 10234"), merchantKey("WHOLE FOODS MARKET"));
  assert.equal(merchantName("SPOTIFY P1A2B3C4D5 STOCKHOLM"), "Spotify");
});

test("your rules come first, then your history; a category you set yourself is never changed", () => {
  const rules = [{ match: "contains", text: "uber", category: "Transport" }, { match: "starts", text: "amazon", category: "Shopping", rename: "Amazon" }];
  assert.deepEqual(categorize({ merchant: "UBER *TRIP 8XYZ", kind: "expense" }, rules), { merchant: "UBER *TRIP 8XYZ", kind: "expense", category: "Transport", catBy: "rule" });
  assert.equal(categorize({ merchant: "AMAZON MKTP US*2K3", kind: "expense" }, rules).merchant, "Amazon");
  const mine = { merchant: "UBER *EATS", kind: "expense", category: "Dining", catBy: "you" };
  assert.deepEqual(categorize(mine, rules), mine, "yours stays yours");
  const history = [{ merchant: "Blue Bottle 4421", kind: "expense", category: "Coffee", catBy: "you" }, { merchant: "BLUE BOTTLE #9", kind: "expense", category: "Coffee", catBy: "you" }, { merchant: "Blue bottle", kind: "expense", category: "Dining", catBy: "history" }];
  const t = categorize({ merchant: "SQ *BLUE BOTTLE #123", kind: "expense" }, [], history);
  assert.equal(t.category, "Coffee");
  assert.equal(t.catBy, "history", "said where it came from");
  const bank = categorize({ merchant: "Corner shop", kind: "expense", category: "Groceries" }, [], []);
  assert.equal(bank.catBy, "bank", "the bank's own category is kept and labelled");
});

test("money moving between your accounts is matched; to a card it's a payment", () => {
  const accts = [{ id: "chk", type: "checking" }, { id: "sav", type: "savings" }, { id: "card", type: "credit" }];
  const tx = [
    { id: 1, accountId: "chk", date: "2026-12-01", amount: -500, kind: "expense", merchant: "Online transfer" },
    { id: 2, accountId: "sav", date: "2026-12-02", amount: 500, kind: "income", merchant: "Transfer from checking" },
    { id: 3, accountId: "chk", date: "2026-12-10", amount: -240.5, kind: "expense", merchant: "CARD PMT" },
    { id: 4, accountId: "card", date: "2026-12-11", amount: 240.5, kind: "income", merchant: "Payment thank you" },
    { id: 5, accountId: "chk", date: "2026-12-12", amount: -40, kind: "expense", merchant: "Shop" },
  ];
  const pairs = matchTransfers(tx, accts);
  assert.equal(pairs.length, 2);
  assert.deepEqual(pairs.map((p) => [p.out.id, p.into.id, p.kind]), [[1, 2, "transfer"], [3, 4, "payment"]]);
});

test("money back from a merchant you paid is a likely refund; salary isn't", () => {
  const hist = [{ merchant: "ZARA 123", amount: -80, kind: "expense", date: "2026-12-01" }];
  assert.ok(likelyRefund({ merchant: "ZARA RETURN", amount: 40, date: "2026-12-08" }, hist));
  assert.equal(likelyRefund({ merchant: "ZARA", amount: 120, date: "2026-12-08" }, hist), null, "more than was paid");
  assert.equal(likelyRefund({ merchant: "ACME PAYROLL", amount: 3000, date: "2026-12-08" }, hist), null);
});

test("reconciliation compares the transactions between two balances with the change", () => {
  const acct = { id: "chk", type: "checking", balances: [{ date: "2026-12-01", amount: 1000 }, { date: "2026-12-31", amount: 1300 }] };
  const tx = [{ accountId: "chk", date: "2026-12-05", amount: 500 }, { accountId: "chk", date: "2026-12-20", amount: -150 }];
  const r = reconcile(acct, tx);
  assert.equal(r[0].change, 300);
  assert.equal(r[0].txns, 350);
  assert.equal(r[0].gap, -50, "50 more in transactions than the balance moved: something's doubled or missing");
  const card = { id: "cc", type: "credit", balances: [{ date: "2026-12-01", amount: -200 }, { date: "2026-12-31", amount: -260 }] };
  assert.equal(reconcile(card, [{ accountId: "cc", date: "2026-12-10", amount: -60 }])[0].gap, 0, "a card's owed amount rises with spending");
});

test("recurring charges are detected with their rhythm, yearly cost and price rises; one-offs aren't", () => {
  const mk = (d, a, m = "NETFLIX.COM 866") => ({ id: `${m}${d}`, merchant: m, date: d, amount: -a, kind: "expense" });
  const tx = [mk("2026-08-03", 15.49), mk("2026-09-03", 15.49), mk("2026-10-03", 15.49), mk("2026-11-03", 15.49), mk("2026-12-03", 17.99),
    mk("2026-12-05", 9, "Cafe A"), mk("2026-12-20", 40, "Cafe A"), mk("2026-10-01", 120, "Domain renewal"), mk("2025-10-01", 120, "Domain renewal")];
  const r = detectRecurring(tx, "2026-12-29");
  const nf = r.find((x) => x.name === "Netflix");
  assert.equal(nf.freq, "monthly");
  assert.equal(nf.amount, 15.49);
  assert.deepEqual(nf.increased, { from: 15.49, to: 17.99, on: "2026-12-03" });
  assert.equal(nf.next, "2027-01-03");
  assert.equal(Math.round(nf.annual), 186);
  assert.equal(nf.active, true);
  assert.ok(!r.some((x) => x.name === "Cafe A"), "irregular amounts and times aren't a subscription");
  assert.equal(r.find((x) => x.key.startsWith("domain")).freq, "yearly");
});

test("a month with no transactions is unknown, not zero; other currencies need a rate", () => {
  const rows = monthlyFlow([{ date: "2026-12-02", amount: -10, kind: "expense" }, { date: "2026-10-05", amount: 100, kind: "income", accountId: "eu" }], "2026-12-29", 3, { accounts: [{ id: "eu", currency: "EUR" }], base: "USD", fx: {} });
  assert.deepEqual(rows.map((r) => [r.m, r.n]), [["2026-10", 1], ["2026-11", 0], ["2026-12", 1]]);
  assert.equal(rows[0].income, 0, "the EUR income isn't added as dollars");
  assert.equal(rows[2].spending, 10);
  const f = freshness([{ id: "a", balances: [{ date: "2026-12-20", amount: 1 }] }, { id: "b", balances: [{ date: "2026-09-01", amount: 1 }] }, { id: "c", balances: [] }], "2026-12-29");
  assert.deepEqual([f.fresh.length, f.stale.length, f.missing.length], [1, 1, 1]);
});

test("a what-if plan pays debt down, saves the rest, and takes a purchase out in its year", async () => {
  const { projectPlan } = await import("../js/hq/wealth.js");
  const r = projectPlan({ start: 10000, income: 5000, spending: 4000, returnPct: 0, inflationPct: 0, years: 3, debt: 6000, debtRatePct: 0, debtPayment: 500, purchase: 5000, purchaseYear: 1 });
  assert.equal(r.debtFreeYear, 1, "6,000 at 500 a month is gone in a year");
  assert.equal(r.points[1].savings, 10000 + 12 * 500, "year 1: 500 a month left after spending and the payment");
  assert.equal(r.points[2].savings, 16000 - 5000 + 12 * 1000, "year 2: the purchase, then 1,000 a month once the debt is gone");
  assert.equal(r.points[3].net, r.points[3].savings, "no debt left");
  const real = projectPlan({ start: 1000, returnPct: 0, inflationPct: 10, years: 1 });
  assert.equal(Math.round(real.points[1].real), 909, "today's money");
  const short = projectPlan({ start: 1000, income: 0, spending: 500, returnPct: 0, years: 1 });
  assert.ok(short.lowest < 0, "running out is shown, not hidden");
});
