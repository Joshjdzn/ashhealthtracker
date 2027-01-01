// Sprint 07, milestone 2: the shared money engine. Integer minor units, conversions that never invent a
// rate, splits that add up to the cent, settlements that don't change costs, loans that separate principal
// from interest, and investment returns that aren't confused with deposits.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as M from "../js/hq/money.js";

test("minor units: no floating-point drift, currency precision respected", () => {
  assert.equal(M.toMinor(0.1 + 0.2), 30);
  assert.equal(M.sum([0.1, 0.2, 0.3]), 0.6);
  assert.equal(M.sum(Array(1000).fill(0.01)), 10);
  assert.equal(M.toMinor(1500, "JPY"), 1500);
  assert.equal(M.toMinor(1.2345, "KWD"), 1235); // three decimals
  assert.equal(M.toMinor(-2.005), -201); // half away from zero
  assert.equal(M.toMinor("x"), null);
  assert.equal(M.toMinor(null), null); assert.equal(M.toMinor(""), null);
  assert.equal(M.sum([1, null, 2]), 3); // missing skipped, not zero-filled into a total by accident
  assert.equal(M.fmt(1234.5), "$1,234.50");
  assert.equal(M.fmt(-5, "USD"), "−$5.00");
  assert.equal(M.fmt(null), "—");
  assert.equal(M.fmt(1500, "JPY"), "¥1,500");
});

test("conversion: documented, estimated and actual are labelled; a missing rate is never invented", () => {
  const rates = { EUR: { rate: 1.08, asOf: "2026-12-01", source: "ECB" }, JPY: { rate: 0.0067, estimated: true } };
  const d = M.convert(100, "EUR", "USD", rates);
  assert.equal(d.amount, 108); assert.equal(d.basis, "documented"); assert.equal(d.asOf, "2026-12-01");
  const e = M.convert(10000, "JPY", "USD", rates);
  assert.equal(e.basis, "estimated"); assert.equal(e.amount, 67);
  const x = M.convert(100, "GBP", "USD", rates);
  assert.equal(x.amount, null); assert.equal(x.missing, true); assert.match(x.why, /GBP/);
  const a = M.convert(100, "EUR", "USD", rates, { actual: 109.37 });
  assert.equal(a.basis, "actual"); assert.equal(a.amount, 109.37);
  assert.equal(M.convert(5, "USD", "USD", {}).basis, "same");
  // cross rate through the reporting currency
  const c = M.convert(108, "USD", "EUR", rates, { base: "USD" });
  assert.equal(c.amount, 100);
  const t = M.totalIn([{ amount: 10, currency: "USD" }, { amount: 100, currency: "EUR" }, { amount: 50, currency: "GBP" }], "USD", rates);
  assert.equal(t.total, 118); assert.equal(t.missing.length, 1); // GBP left out and reported, not counted as 0 or 1:1
});

test("allocation: parts always add up; the extra cent goes by a stated rule", () => {
  assert.deepEqual(M.allocate(1000, [1, 1, 1]), [334, 333, 333]);
  assert.deepEqual(M.allocate(1001, [1, 1]), [501, 500]);
  assert.deepEqual(M.allocate(-1000, [1, 1, 1]), [-334, -333, -333]);
  for (const total of [1, 7, 99, 100, 12345, 99999]) for (const w of [[1, 2, 3], [33.3, 33.3, 33.4], [1, 1, 1, 1, 1, 1, 1]]) {
    assert.equal(M.allocate(total, w).reduce((a, b) => a + b, 0), total);
  }
  assert.deepEqual(M.allocate(100, [0, 0]), [100, 0]);
});

test("splits: equal, percent and fixed validate against the total", () => {
  const eq = M.shares(100, "USD", { mode: "equal", among: ["me", "k", "s"] });
  assert.equal(eq.ok, true); assert.deepEqual(eq.shares, { me: 33.34, k: 33.33, s: 33.33 });
  const pc = M.shares(250, "USD", { mode: "percent", among: ["me", "k"], percents: { me: 60, k: 40 } });
  assert.deepEqual(pc.shares, { me: 150, k: 100 });
  const bad = M.shares(250, "USD", { mode: "percent", among: ["me", "k"], percents: { me: 60, k: 30 } });
  assert.equal(bad.ok, false); assert.match(bad.why, /90%/);
  const fx = M.shares(100, "USD", { mode: "fixed", among: ["me", "k"], amounts: { me: 70, k: 20 } });
  assert.equal(fx.ok, false); assert.equal(fx.diff, 10); assert.match(fx.why, /isn't assigned/);
  const fxo = M.shares(100, "USD", { mode: "fixed", among: ["me", "k"], amounts: { me: 70, k: 30 } });
  assert.equal(fxo.ok, true);
  const over = M.shares(100, "USD", { mode: "fixed", among: ["me", "k"], amounts: { me: 70, k: 40 } });
  assert.match(over.why, /more than the total/);
  assert.deepEqual(M.shares(80, "USD", { mode: "payer", payer: "k" }).shares, { k: 80 });
});

test("ledger: who owes whom nets out; settlements cancel debts without touching costs", () => {
  const ex = [
    { paidBy: "me", shares: { me: 50, k: 50 } },
    { paidBy: "k", shares: { me: 30, k: 30 } },
  ];
  let L = M.ledger(ex);
  assert.equal(L.pair("k", "me"), 20);
  assert.deepEqual(L.owedTo("me"), { k: 20 });
  assert.deepEqual(L.owes("me"), {});
  L = M.ledger(ex, [{ from: "k", to: "me", amount: 15 }]); // partial reimbursement
  assert.deepEqual(L.owedTo("me"), { k: 5 });
  L = M.ledger(ex, [{ from: "k", to: "me", amount: 20 }]);
  assert.deepEqual(L.owedTo("me"), {});
  assert.deepEqual(L.owes("me"), {});
  L = M.ledger(ex, [{ from: "k", to: "me", amount: 25 }]); // overpaid: now I owe the difference back
  assert.deepEqual(L.owes("me"), { k: 5 });
});

test("trip money: estimates aren't added to actuals, reservations aren't double counted, reimbursements don't change cost", () => {
  const rates = { EUR: { rate: 1.1, asOf: "2026-12-01" } };
  const reservations = [
    { id: "r1", type: "flight", estimate: 1200, currency: "USD", paidBy: "me", payment: "paid", split: { mode: "equal", among: ["me", "k"] } },
    { id: "r2", type: "lodging", estimate: 900, currency: "EUR" }, // no expense yet: counted as an estimate
    { id: "r3", type: "car", estimate: 300, status: "cancelled" },
  ];
  const expenses = [
    { id: "e1", reservationId: "r1", actual: 1180, currency: "USD", paidBy: "me", category: "flight", split: { mode: "equal", among: ["me", "k"] } },
    { id: "e2", actual: 100, currency: "EUR", paidBy: "k", category: "food", split: { mode: "equal", among: ["me", "k"] } },
    { id: "e3", estimate: 50, currency: "USD", paidBy: "me", category: "food", split: { mode: "equal", among: ["me", "k"] } },
    { id: "e4", actual: 40, currency: "GBP", paidBy: "me", category: "food" }, // no rate → reported, not counted
  ];
  const settlements = [{ from: "k", to: "me", amount: 300 }];
  const t = M.tripMoney({ expenses, reservations, settlements, me: "me", cur: "USD", rates, budget: { combined: 3000, personal: 1500 } });
  // 1180 (actual replaces r1's estimate) + 990 (r2 estimate) + 110 (e2) + 50 (e3 estimate) = 2330
  assert.equal(t.total, 2330);
  assert.equal(t.totalEstimated, 1040);
  assert.equal(t.hasEstimates, true);
  assert.deepEqual(t.missingRate, ["e4"]);
  // mine: 590 + 990 (r2 defaults to me paying, all mine) + 55 + 25 = 1660
  assert.equal(t.mine, 1660);
  assert.equal(t.upfront, 1180);
  // ledger: k owes me 590 (e1); I owe k 55 (e2); estimate e3 not in the ledger → 535; after 300 → 235
  assert.deepEqual(t.owedToMe, { k: 235 });
  assert.equal(t.owedToMeTotal, 235);
  assert.equal(t.remaining.combined, 670);
  assert.equal(t.remaining.personal, -160);
  // the reimbursement didn't change the total
  const t2 = M.tripMoney({ expenses, reservations, settlements: [], me: "me", cur: "USD", rates });
  assert.equal(t2.total, t.total);
});

test("cash flow: transfers and card payments aren't spending or income", () => {
  assert.equal(M.countsAsFlow({ kind: "transfer" }), false);
  assert.equal(M.countsAsFlow({ kind: "payment" }), false);
  assert.equal(M.countsAsFlow({ amount: -20, pairId: "t9" }), false);
  assert.equal(M.countsAsFlow({ amount: -20 }), true);
  assert.equal(M.countsAsFlow(null), false);
});

test("recurring amounts: equivalents and next dates stay on the anchor day", () => {
  assert.deepEqual(M.equivalents(9.99, "USD", { unit: "month", every: 1 }), { monthly: 9.99, yearly: 119.88, exact: true });
  assert.equal(M.equivalents(99, "USD", { unit: "year", every: 1 }).monthly, 8.25);
  assert.equal(M.equivalents(30, "USD", { unit: "quarter", every: 1 }).yearly, 120);
  assert.equal(M.equivalents(5, "USD", { unit: "week", every: 1 }).exact, false);
  assert.equal(M.nextDate("2026-01-31", { unit: "month" }, "2026-02-05"), "2026-02-28");
  assert.equal(M.nextDate("2026-01-31", { unit: "month" }, "2026-03-05"), "2026-03-31");
  assert.equal(M.nextDate("2024-02-29", { unit: "year" }, "2025-01-01"), "2025-02-28");
  assert.equal(M.nextDate("2026-12-01", { unit: "week", every: 2 }, "2026-12-10"), "2026-12-15");
  assert.equal(M.nextDate("2026-12-20", { unit: "month" }, "2026-12-01"), "2026-12-20"); // not started yet
  assert.equal(M.daysBetween("2026-12-31", "2027-01-02"), 2);
});

test("price changes are found in either direction", () => {
  const h = [{ date: "2025-01-05", amount: 15.49 }, { date: "2025-02-05", amount: 15.49 }, { date: "2026-01-05", amount: 17.99 }, { date: "2026-06-05", amount: 16.99 }];
  const c = M.priceChanges(h);
  assert.equal(c.length, 2);
  assert.deepEqual(c[0], { date: "2026-01-05", from: 15.49, to: 17.99, change: 2.5, pct: 16.1 });
  assert.equal(c[1].change, -1);
});

test("payments against an amount: deposit, partial, paid, overpaid and refunded", () => {
  assert.equal(M.paymentState(1000, []).status, "unpaid");
  const d = M.paymentState(1000, [{ amount: 200 }], "USD", { dueDate: "2027-02-01" });
  assert.equal(d.status, "deposit"); assert.equal(d.due, 800); assert.equal(d.nextDue, "2027-02-01");
  assert.equal(M.paymentState(1000, [{ amount: 200 }, { amount: 300 }]).status, "partial");
  assert.equal(M.paymentState(1000, [{ amount: 200 }, { amount: 800 }]).status, "paid");
  const o = M.paymentState(1000, [{ amount: 1050 }]); assert.equal(o.status, "overpaid"); assert.equal(o.over, 50);
  const r = M.paymentState(500, [{ amount: 500 }, { amount: 500, kind: "refund" }]); assert.equal(r.status, "refunded"); assert.equal(r.due, 0);
  assert.equal(M.paymentState(null, [{ amount: 5 }]).total, null);
});

test("amortization: payments add up, the last one clears rounding, extra payments save interest", () => {
  const s = M.schedule({ principal: 10000, ratePct: 6, perYear: 12, n: 12, start: "2027-01-01" });
  assert.equal(s.periods, 12);
  assert.equal(s.rows.at(-1).balance, 0);
  assert.equal(s.totalInterest, 327.96);
  assert.equal(M.sum(s.rows.map((r) => r.principal)), 10000);
  assert.equal(M.sum(s.rows.map((r) => r.payment)), s.totalPaid);
  assert.equal(s.rows[0].date, "2027-02-01");
  const x = M.schedule({ principal: 10000, ratePct: 6, perYear: 12, n: 12, start: "2027-01-01", extra: 200 });
  assert.ok(x.periods < 12 && x.totalInterest < s.totalInterest);
  const io = M.schedule({ principal: 1200, ratePct: 12, perYear: 12, n: 3, method: "interest-only" });
  assert.deepEqual(io.rows.map((r) => r.payment), [12, 12, 1212]);
  const z = M.schedule({ principal: 1000, ratePct: 0, perYear: 12, n: 4, method: "zero" });
  assert.equal(z.totalInterest, 0); assert.equal(z.rows.at(-1).balance, 0);
  assert.deepEqual(z.rows.map((r) => r.payment), [250, 250, 250, 250]);
  const never = M.schedule({ principal: 10000, ratePct: 24, perYear: 12, paymentAmount: 150 });
  assert.equal(never.never, true); assert.match(never.why, /never falls/);
  const lump = M.schedule({ principal: 5000, ratePct: 5, perYear: 12, n: 24, lump: { 6: 2000 } });
  assert.ok(lump.periods < 24);
  assert.equal(M.payment(1200, 0, 12, 12), 100);
});

test("loan ledger: payments go to fees, interest, then principal; methods differ; write-offs are explicit", () => {
  // interest-free family loan: a partial repayment comes straight off principal
  let L = M.loanLedger({ principal: 1000, start: "2026-01-01", method: "zero" }, [{ date: "2026-02-01", type: "payment", amount: 250 }]);
  assert.equal(L.balance, 750); assert.equal(L.principalPaid, 250); assert.equal(L.interestPaid, 0);
  // simple daily interest, 365-day year: 10,000 at 3.65% for 31 days = 31.00
  L = M.loanLedger({ principal: 10000, start: "2026-01-01", ratePct: 3.65, method: "simple-daily" }, [{ date: "2026-02-01", type: "payment", amount: 500 }]);
  assert.equal(L.interestPaid, 31); assert.equal(L.principalPaid, 469); assert.equal(L.principal, 9531);
  // 360-day count accrues a little more
  const L360 = M.loanLedger({ principal: 10000, start: "2026-01-01", ratePct: 3.65, method: "simple-daily", dayCount: 360 }, [{ date: "2026-02-01", type: "payment", amount: 500 }]);
  assert.ok(L360.interestPaid > 31);
  // monthly method: one month's interest per whole month
  L = M.loanLedger({ principal: 12000, start: "2026-01-15", ratePct: 12, method: "monthly" }, [], "2026-03-20");
  assert.equal(L.accrued, 240); // two whole months at 1%
  // fees come first
  L = M.loanLedger({ principal: 1000, start: "2026-01-01", method: "zero" }, [{ date: "2026-01-10", type: "fee", amount: 25 }, { date: "2026-01-20", type: "payment", amount: 100 }]);
  assert.equal(L.feesPaid, 25); assert.equal(L.principalPaid, 75); assert.equal(L.balance, 925);
  // a recorded split wins over the default order
  L = M.loanLedger({ principal: 1000, start: "2026-01-01", ratePct: 10, method: "simple-daily" }, [{ date: "2026-03-01", type: "payment", amount: 100, interest: 0, principal: 100 }]);
  assert.equal(L.principalPaid, 100); assert.ok(L.accrued > 0);
  // rate change from a date
  const base = M.loanLedger({ principal: 10000, start: "2026-01-01", ratePct: 5, method: "simple-daily" }, [], "2026-12-31");
  const up = M.loanLedger({ principal: 10000, start: "2026-01-01", ratePct: 5, method: "simple-daily", rates: [{ date: "2026-01-01", ratePct: 8 }] }, [], "2026-12-31");
  assert.ok(up.accrued > base.accrued);
  // a write-off is recorded, not hidden
  L = M.loanLedger({ principal: 500, start: "2026-01-01", method: "zero" }, [{ date: "2026-06-01", type: "writeoff", amount: 200, note: "Forgave part" }]);
  assert.equal(L.writtenOff, 200); assert.equal(L.balance, 300); assert.equal(L.rows[0].note, "Forgave part");
  // an advance adds principal; a correction is signed
  L = M.loanLedger({ principal: 500, start: "2026-01-01", method: "zero" }, [{ date: "2026-02-01", type: "advance", amount: 100 }, { date: "2026-03-01", type: "correction", amount: -50, note: "Typo in original amount" }]);
  assert.equal(L.balance, 550);
  // events before the start are ignored
  L = M.loanLedger({ principal: 500, start: "2026-01-01", method: "zero" }, [{ date: "2025-12-01", type: "payment", amount: 100 }]);
  assert.equal(L.balance, 500);
});

test("investments: contributions are not returns", () => {
  const r = M.investReturn({ start: 10000, end: 12000, startDate: "2026-01-01", endDate: "2026-12-31", flows: [{ date: "2026-07-01", amount: 1000 }] });
  assert.equal(r.change, 2000); assert.equal(r.flows, 1000); assert.equal(r.gain, 1000);
  assert.ok(r.returnPct > 9 && r.returnPct < 10.5);
  const w = M.investReturn({ start: 5000, end: 4000, flows: [{ amount: -1500 }] });
  assert.equal(w.gain, 500); // took out 1,500 but it only fell 1,000: the investments gained 500
  assert.equal(M.investReturn({ start: null, end: 5 }).missing, true);
});

test("goals: overlap on one account is flagged; estimates are projections", () => {
  const goals = [{ id: "g1", accountId: "a1", allocated: 3000 }, { id: "g2", accountId: "a1", allocated: 2500 }, { id: "g3", accountId: "a2", allocated: 100 }];
  const o = M.goalOverlap(goals, [{ id: "a1", balance: 4000 }], (a) => a?.balance ?? null);
  assert.deepEqual(Object.keys(o), ["a1"]);
  assert.equal(o.a1.over, true); assert.equal(o.a1.allocated, 5500);
  const eta = M.goalEta(1000, 4000, 500, "2027-01-15");
  assert.equal(eta.months, 6); assert.equal(eta.date, "2027-07-15"); assert.equal(eta.projection, true);
  assert.equal(M.goalEta(1000, 4000, 0, "2027-01-15").date, null);
  assert.equal(M.goalEta(5000, 4000, 0, "2027-01-15").done, true);
});

test("a split in another currency is worked out in that currency, then converted so the parts add up exactly", async () => {
  const { sharesIn, tripMoney } = await import("../js/hq/money.js");
  const rates = { EUR: { rate: 1.1, asOf: "2027-03-01" } };
  const r = sharesIn(50, "EUR", "USD", { mode: "fixed", among: ["me", "sam"], amounts: { me: 20, sam: 30 } }, rates);
  assert.equal(r.ok, true);
  assert.deepEqual(r.shares, { me: 22, sam: 33 }, "€20 and €30 at 1.1");
  const odd = sharesIn(100, "EUR", "USD", { mode: "equal", among: ["a", "b", "c"] }, { EUR: { rate: 1.0842, asOf: "2027-03-01" } });
  assert.equal(Object.values(odd.shares).reduce((x, y) => Math.round((x + y) * 100) / 100, 0), 108.42, "thirds of a converted total still add up to the cent");
  assert.equal(sharesIn(50, "EUR", "USD", { mode: "equal", among: ["a"] }, {}).missing, true, "no rate: nothing guessed");
  assert.equal(sharesIn(50, "EUR", "USD", { mode: "fixed", among: ["a", "b"], amounts: { a: 10, b: 10 } }, rates).ok, false, "a split that doesn't add up is refused");
  const tm = tripMoney({ expenses: [{ id: "x", actual: 50, currency: "EUR", paidBy: "sam", split: { mode: "fixed", among: ["me", "sam"], amounts: { me: 20, sam: 30 } } }], cur: "USD", rates });
  assert.equal(tm.mine, 22); assert.equal(tm.iOwe.sam, 22, "I owe Sam my €20, in dollars");
});
