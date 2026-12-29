// Sprint 02, milestone 1.4: money arithmetic that stays honest. Debt goals count down,
// other currencies are never added at face value, old balances are flagged, splits add up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { netWorth, cashFlow, catsOf, goalProgress, budgetFor, budgetView, flowOf } from "../js/hq/wealth.js";
import { goalProgress as lifeGoal } from "../js/hq/goals.js";
import { cleanHQ } from "../js/hq/records.js";

const acct = (id, type, balances, extra = {}) => ({ id, name: id, type, balances: balances.map(([date, amount]) => ({ date, amount })), ...extra });

test("a debt goal measures a falling balance: progress is what's been paid off, never the balance itself", () => {
  const card = acct("card", "credit", [["2026-09-01", -5000], ["2026-12-01", -2000]]);
  const g = { kind: "debt", target: 5000, accountId: "card", deadline: "2027-06-01" };
  const p = goalProgress(g, [card], "2026-12-15");
  assert.equal(p.debt, true);
  assert.equal(p.owed, 2000);
  assert.equal(p.paid, 3000);
  assert.equal(p.frac, 0.6, "3,000 of 5,000 paid off");
  assert.equal(p.remaining, 2000);
  assert.ok(p.needMonthly > 0 && p.needMonthly < 2000);
  const earlier = goalProgress(g, [card], "2026-10-01");
  assert.equal(earlier.frac, 0, "nothing paid yet at the start");
  // payments recorded by hand when no account is linked
  const byHand = goalProgress({ kind: "debt", target: 1200, contributions: [{ date: "2026-12-01", amount: 300 }, { date: "2026-12-10", amount: -100 }] }, [], "2026-12-15");
  assert.equal(byHand.paid, 400, "payments count whichever sign they were typed with");
  assert.equal(byHand.owed, 800);
  // nothing recorded: missing, not zero
  const none = goalProgress({ kind: "debt", target: 1000, accountId: "nope" }, [], "2026-12-15");
  assert.equal(none.owed, null);
  assert.equal(none.frac, null);
});

test("a savings goal still counts up", () => {
  const sav = acct("sav", "savings", [["2026-12-01", 2500]]);
  const p = goalProgress({ kind: "savings", target: 10000, accountId: "sav" }, [sav], "2026-12-15");
  assert.equal(p.current, 2500);
  assert.equal(p.frac, 0.25);
});

test("net worth never adds another currency at face value; converted ones show the rate, its source and date", () => {
  const usd = acct("chk", "checking", [["2026-12-10", 1000]]);
  const eur = acct("eur", "savings", [["2026-12-10", 500]], { currency: "EUR" });
  const gbp = acct("gbp", "savings", [["2026-12-10", 300]], { currency: "GBP" });
  const without = netWorth([usd, eur, gbp], "2026-12-15", "USD", {});
  assert.equal(without.total, 1000, "no rate: left out, not counted as dollars");
  assert.equal(without.noRate.length, 2);
  assert.deepEqual(without.noRate.map((x) => x.currency).sort(), ["EUR", "GBP"]);
  assert.equal(without.coverage, 1 / 3);
  const withRate = netWorth([usd, eur], "2026-12-15", "USD", { EUR: { rate: 1.1, date: "2026-12-14", source: "entered by you" } });
  assert.equal(Math.round(withRate.total), 1550);
  assert.equal(withRate.converted[0].original, 500);
  assert.equal(Math.round(withRate.converted[0].value), 550);
  assert.equal(withRate.converted[0].source, "entered by you");
  assert.equal(withRate.converted[0].date, "2026-12-14");
  assert.equal(withRate.converted[0].rateStale, false);
  assert.equal(withRate.coverage, 1);
  const oldRate = netWorth([eur], "2026-12-15", "USD", { EUR: { rate: 1.1, date: "2026-06-01" } });
  assert.equal(oldRate.converted[0].rateStale, true, "a rate from months ago is flagged");
});

test("old balances are used as of their date but flagged; accounts without one are listed, not zeroed", () => {
  const fresh = acct("a", "checking", [["2026-12-10", 100]]);
  const old = acct("b", "savings", [["2026-08-01", 900]]);
  const empty = acct("c", "investment", []);
  const nw = netWorth([fresh, old, empty], "2026-12-15", "USD");
  assert.equal(nw.total, 1000);
  assert.equal(nw.stale.length, 1);
  assert.equal(nw.stale[0].a.id, "b");
  assert.equal(nw.missing.length, 1);
  assert.equal(nw.oldest, "2026-08-01");
  assert.equal(nw.asOf, "2026-12-10");
});

test("transfers and card payments never count; refunds and reimbursements reduce spending; splits always add up", () => {
  const tx = [
    { date: "2026-12-01", amount: -100, kind: "expense", category: "Groceries" },
    { date: "2026-12-02", amount: -500, kind: "payment" }, // paying the card: the purchases counted already
    { date: "2026-12-03", amount: -200, kind: "transfer" },
    { date: "2026-12-04", amount: 30, kind: "refund", category: "Groceries" },
    { date: "2026-12-05", amount: 40, kind: "reimbursement", category: "Travel" },
    { date: "2026-12-06", amount: 3000, kind: "income", category: "Salary" },
    { date: "2026-12-07", amount: -120, kind: "expense", category: "Shopping", splits: [{ category: "Gifts", amount: 50 }, { category: "Household", amount: 30 }] },
  ];
  const f = cashFlow(tx, "2026-12-01", "2026-12-31");
  assert.equal(f.spending, 100 - 30 - 40 + 120);
  assert.equal(f.income, 3000, "money back isn't income");
  assert.equal(f.transfers, 2);
  assert.equal(f.byCat.Groceries, 70);
  assert.equal(f.byCat.Travel, -40);
  assert.equal(f.byCat.Gifts, 50);
  assert.equal(f.byCat.Household, 30);
  assert.equal(f.byCat.Shopping, 40, "what the splits don't cover stays with its own category");
  const sum = Object.values(f.byCat).reduce((n, v) => n + v, 0);
  assert.equal(Math.round(sum * 100) / 100, f.spending, "categories add up to spending");
  assert.deepEqual(catsOf({ kind: "expense", amount: -50, category: "X", splits: [{ category: "A", amount: 40 }, { category: "B", amount: 20 }] }), { A: 40, B: 20, "Split difference": -10 });
  assert.deepEqual(flowOf({ kind: "payment", amount: -10 }), { in: 0, out: 0 });
});

test("transactions in another currency are converted with your rate or left out and listed", () => {
  const accounts = [{ id: "us", currency: "USD" }, { id: "eu", currency: "EUR" }];
  const tx = [
    { date: "2026-12-01", amount: -100, kind: "expense", accountId: "us", category: "Dining" },
    { date: "2026-12-02", amount: -100, kind: "expense", accountId: "eu", category: "Dining" },
  ];
  const none = cashFlow(tx, "2026-12-01", "2026-12-31", { accounts, base: "USD", fx: {} });
  assert.equal(none.spending, 100, "EUR isn't added as dollars");
  assert.equal(none.unconverted.length, 1);
  assert.equal(none.foreign.EUR.spending, 100, "the EUR spending is still reported, in EUR");
  const rated = cashFlow(tx, "2026-12-01", "2026-12-31", { accounts, base: "USD", fx: { EUR: { rate: 1.2 } } });
  assert.equal(Math.round(rated.spending), 220);
  assert.equal(rated.converted, 1);
  assert.equal(Math.round(rated.byCat.Dining), 220);
});

test("budgets keep their history: a change applies from its month, earlier months keep theirs", () => {
  const budgets = cleanHQ({ wealth: { budgets: [{ from: "2026-11-01", amounts: { Dining: 300 } }, { from: "2026-06-01", amounts: { Dining: 200 } }] } }).wealth.budgets;
  assert.deepEqual(budgets.map((b) => b.from), ["2026-06-01", "2026-11-01"]);
  assert.equal(budgetFor(budgets, "2026-08-15").amounts.Dining, 200);
  assert.equal(budgetFor(budgets, "2026-12-15").amounts.Dining, 300);
  assert.equal(budgetFor(budgets, "2026-01-15"), null, "before any budget: none, not zero");
  const bv = budgetView(budgets, [{ date: "2026-08-03", amount: -50, kind: "expense", category: "Dining" }], "2026-08-15");
  assert.equal(bv.rows[0].budget, 200);
  assert.equal(bv.rows[0].spent, 50);
});

test("a life goal that counts down needs a real starting point; it never reads as done because the start was missing", () => {
  const src = { linked: () => 4000, linkedTarget: () => 0, linkedStart: () => 10000 };
  const debt = lifeGoal({ measure: "linked", link: "debt", status: "active" }, src);
  assert.equal(debt.frac, 0.6, "from 10,000 down to 4,000 of the way to 0");
  assert.equal(debt.down, true);
  const noStart = lifeGoal({ measure: "linked", link: "debt", status: "active" }, { linked: () => 4000, linkedTarget: () => 0 });
  assert.equal(noStart.frac, null, "without a start it can't be measured");
  assert.equal(noStart.needsStart, true);
  const weight = lifeGoal({ measure: "number", status: "active", targetValue: 170, log: [{ date: "2026-10-01", value: 190 }, { date: "2026-12-01", value: 180 }] }, {});
  assert.equal(weight.frac, 0.5, "the first recorded value is the start");
  const books = lifeGoal({ measure: "number", status: "active", targetValue: 12, log: [{ date: "2026-12-01", value: 3 }] }, {});
  assert.equal(books.frac, 0.25, "counting up still starts from zero");
});
