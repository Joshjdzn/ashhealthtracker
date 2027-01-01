// Sprint 07, Wealth 2.0: subscriptions (equivalents, price increases, what-if, detection that tells subscriptions from
// payment plans and shopping), the financial calendar (expected isn't received), credit cards (payments aren't
// purchases), loans (methods, partial repayments, late detection), what people owe (Venmo not double counted, gifts
// owe nothing), net worth (a loan counted once, ownership shares), tax years, rewards and observations with a basis.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as W from "../js/hq/wealth2.js";
import { balanceOn } from "../js/hq/wealth.js";

const today = "2027-03-15";
const monthly = (n = 1) => ({ freq: "monthly", interval: n });

test("subscriptions: monthly and yearly equivalents, next charge, trials, price increases and a what-if", () => {
  const bills = [
    { id: "b1", name: "StreamCo", kind: "subscription", amount: 17.99, recur: monthly(), due: "2026-06-05", status: "active", category: "Video", merchantKey: "streamco", prices: [{ date: "2026-06-05", amount: 15.49 }] },
    { id: "b2", name: "Cloud Drive", kind: "subscription", amount: 99, recur: { freq: "yearly", interval: 1 }, due: "2026-09-01", status: "active", category: "Software", scope: "business" },
    { id: "b3", name: "FlixPlus", kind: "subscription", amount: 9.99, recur: monthly(), due: "2027-02-20", status: "trial", trialEnds: "2027-03-20", category: "Video" },
    { id: "b4", name: "Old gym", kind: "subscription", amount: 40, recur: monthly(), due: "2026-01-01", status: "cancelled", category: "Fitness" },
    { id: "b5", name: "Rent", kind: "bill", amount: 2000, recur: monthly(), due: "2027-01-01", status: "active" },
  ];
  const txns = [{ id: "t1", date: "2027-02-05", amount: -17.99, merchant: "STREAMCO*", kind: "expense" }];
  const v = W.subsView(bills, { txns, today, cur: "USD" });
  assert.equal(v.live.length, 3, "cancelled and ordinary bills aren't live subscriptions");
  const s1 = v.rows.find((r) => r.b.id === "b1");
  assert.equal(s1.monthly, 17.99); assert.equal(s1.yearly, 215.88); assert.equal(s1.next, "2027-04-05");
  assert.equal(s1.priceUp.from, 15.49); assert.equal(s1.priceUp.to, 17.99);
  assert.equal(v.rows.find((r) => r.b.id === "b2").monthly, 8.25);
  assert.equal(v.monthly, 36.23); assert.equal(v.business, 8.25); assert.equal(v.personal, 27.98);
  assert.equal(v.trials[0].trialIn, 5);
  assert.deepEqual(W.overlaps(v).map((o) => o.category), ["Video"]);
  const wi = W.whatIf(v, ["b1", "b3"]);
  assert.equal(wi.monthly, 27.98); assert.equal(wi.yearly, 335.76); assert.equal(wi.after, 8.25);
  assert.equal(W.freqText({ unit: "month", every: 3 }), "Every 3 months");
});

test("subscription detection: subscriptions, payment plans and ordinary shopping are told apart; card payments ignored", () => {
  const tx = (m, amt, dates, extra = {}) => dates.map((d, i) => ({ id: `${m}${i}`, date: d, amount: -amt[i % amt.length], merchant: m, kind: "expense", ...extra }));
  const txns = [
    ...tx("MUSICBOX", [10.99], ["2026-12-03", "2027-01-03", "2027-02-03", "2027-03-03"]),
    ...tx("KLARNA*SHOES", [45], ["2026-12-10", "2027-01-10", "2027-02-10"]),
    ...tx("CORNER GROCER", [62, 118, 81, 140], ["2026-12-01", "2027-01-01", "2027-02-01", "2027-03-01"]),
    ...tx("CARD PAYMENT", [500], ["2026-12-20", "2027-01-20", "2027-02-20"], { kind: "payment" }),
  ];
  const c = W.subCandidates(txns, [], today);
  const kinds = Object.fromEntries(c.map((x) => [x.name.toUpperCase(), x.kind]));
  assert.equal(kinds.MUSICBOX, "subscription");
  assert.equal(Object.entries(kinds).find(([k]) => k.includes("KLARNA"))?.[1], "installment");
  assert.ok(!c.some((x) => /CARD PAYMENT/i.test(x.name)), "card payments aren't candidates");
  assert.ok(!c.some((x) => x.kind === "subscription" && /GROCER/i.test(x.name)), "varying amounts aren't a subscription");
  assert.equal(W.subCandidates(txns, [{ merchantKey: c.find((x) => x.kind === "subscription").key }], today).filter((x) => x.kind === "subscription").length, 0, "already tracked");
});

test("financial calendar: bills, renewals, card due dates, loan payments and expected money together; expected stays expected", () => {
  const cal = W.finCalendar({
    bills: [{ id: "b1", name: "Rent", kind: "bill", amount: 2000, recur: monthly(), due: "2027-01-01", status: "active" }, { id: "b2", name: "FlixPlus", kind: "subscription", status: "trial", trialEnds: "2027-03-20", recur: monthly(), due: "2027-03-20", amount: 9.99 }],
    accounts: [{ id: "a1", name: "Sample card", type: "credit", dueDay: 28, minPay: 35, annualFee: 95, feeMonth: 4 }],
    loans: [{ id: "l1", name: "Car loan to Sam", dir: "lent", status: "active", payment: 250, firstDue: "2027-01-15", perYear: 12, currency: "USD" }],
    expected: [{ date: "2027-03-31", kind: "income", title: "Paycheck", amount: 4200 }],
    owedToMe: [{ name: "Sam", amount: 120 }],
  }, "2027-03-15", "2027-04-15");
  const kinds = cal.map((x) => `${x.date} ${x.kind}`);
  assert.ok(kinds.includes("2027-04-01 bill")); assert.ok(kinds.includes("2027-03-20 trial")); assert.ok(kinds.includes("2027-03-28 card"));
  assert.ok(kinds.includes("2027-04-01 fee")); assert.ok(kinds.includes("2027-03-15 loan") && kinds.includes("2027-04-15 loan"));
  for (const x of cal.filter((y) => ["income", "reimburse"].includes(y.kind) || (y.kind === "loan" && y.dir === "in"))) assert.equal(x.expected, true, `${x.title} is expected, not received`);
  assert.equal(cal.find((x) => x.kind === "reimburse").undated, true);
});

test("credit cards: utilization, available credit, due date; payments to the card aren't purchases", () => {
  const a = { id: "c1", name: "Sample card", type: "credit", limit: 5000, dueDay: 28, apr: 24.99, balances: [{ date: "2027-03-14", amount: -1200 }], statements: [{ close: "2027-02-28", balance: 900, min: 35, due: "2027-03-28", interest: 0 }] };
  const txns = [
    { id: "p", date: "2027-03-01", amount: 900, kind: "payment", accountId: "c1", pairId: "x" },
    { id: "q", date: "2027-03-05", amount: -60, kind: "expense", accountId: "c1", merchant: "Shop" },
    { id: "i", date: "2027-01-30", amount: -12.4, kind: "expense", accountId: "c1", merchant: "INTEREST CHARGE" },
  ];
  const v = W.cardView(a, txns, today, { balanceOf: balanceOn });
  assert.equal(v.owed, 1200); assert.equal(v.available, 3800); assert.equal(v.util, 0.24);
  assert.equal(v.due, "2027-03-28"); assert.equal(v.dueIn, 13); assert.equal(v.minPay, 35);
  assert.equal(v.spent30, 60, "the payment isn't spending"); assert.equal(v.paid12, 900); assert.equal(v.interest12, 12.4);
  assert.deepEqual(v.missing, []);
  assert.ok(W.cardView({ id: "c2", name: "x", type: "credit" }, [], today, { balanceOf: balanceOn }).missing.includes("credit limit"));
  const u = W.utilization([v, { owed: 300, limit: null }]);
  assert.equal(u.cards, 1); assert.equal(u.of, 2);
});

test("loans: an interest-free loan to a friend, partial repayment, the rest scheduled, a late payment noticed", () => {
  const l = { id: "l1", name: "Car help for Sam", dir: "lent", person: "p_s", principal: 3000, currency: "USD", method: "zero", start: "2026-12-01", payment: 250, firstDue: "2027-01-01", perYear: 12, status: "active",
    events: [{ date: "2027-01-02", type: "payment", amount: 250 }, { date: "2027-02-01", type: "payment", amount: 100, note: "partial" }] };
  const v = W.loanView(l, today);
  assert.equal(v.balance, 2650); assert.equal(v.principalPaid, 350); assert.equal(v.interestPaid, 0);
  assert.ok(v.late.length && v.late[0].short > 0, "behind the schedule");
  assert.equal(v.next, "2027-04-01");
  assert.equal(v.remaining.rows[0].date, "2027-04-01");
  assert.equal(v.remaining.rows.at(-1).balance, 0);
  assert.equal(v.payoff, "2028-02-01"); // 2650 / 250 → 11 payments from April
  // a borrowed loan with interest: payments split into interest then principal
  const car = { id: "l2", name: "Car loan", dir: "borrowed", principal: 18000, ratePct: 6, method: "amortizing", start: "2026-12-01", payment: 400, firstDue: "2027-01-01", perYear: 12, status: "active", events: [{ date: "2027-01-01", type: "payment", amount: 400 }] };
  const cv = W.loanView(car, "2027-01-02");
  assert.equal(cv.interestPaid, 90); assert.equal(cv.principalPaid, 310);
  assert.ok(cv.payoff > "2030-01-01");
});

test("what people owe: shared expenses and repayments, Venmo counted once, gifts owe nothing, loans kept apart", () => {
  const expenses = [
    { id: "e1", title: "Dinner", actual: 120, currency: "USD", paidBy: "me", split: { mode: "equal", among: ["me", "p_k"] } },
    { id: "e2", title: "Groceries", actual: 80, currency: "USD", paidBy: "p_k", split: { mode: "percent", among: ["me", "p_k"], percents: { me: 75, p_k: 25 } } },
    { id: "e3", title: "Planned", estimate: 50, paid: "planned", paidBy: "me", split: { mode: "equal", among: ["me", "p_k"] } },
  ];
  const peers = [
    { id: "v1", person: "p_k", dir: "received", amount: 30, purpose: "reimbursement", status: "completed", platform: "venmo", txnId: "tx_chase" },
    { id: "v2", person: "p_k", dir: "sent", amount: 25, purpose: "gift", status: "completed", platform: "venmo" },
  ];
  const loans = [{ id: "l1", person: "p_k", dir: "lent", principal: 500, method: "zero", start: "2027-01-01", status: "active", currency: "USD" }];
  const { people } = W.peopleBalances({ expenses, peers, loans, today });
  const k = people.p_k;
  // dinner: k owes 60; groceries: I owe 60 → 0; k repaid 30 → I owe 30 back? No: 60 − 60 = 0, then their 30 makes me owe 30
  assert.equal(k.owesMe, 0); assert.equal(k.iOwe, 30);
  assert.equal(k.sharedPaidByMe, 60); assert.equal(k.sharedPaidByThem, 60);
  assert.equal(k.settledIn, 30); assert.equal(k.gifts.length, 1);
  assert.equal(k.loanOwesMe, 500, "the loan is separate from shared-expense balances");
});

test("net worth: assets at your share, a loan counted once, receivables optional, stale and estimated flagged", () => {
  const accounts = [
    { id: "chk", name: "Checking", type: "checking", balances: [{ date: "2027-03-14", amount: 5000 }] },
    { id: "card", name: "Card", type: "credit", balances: [{ date: "2027-03-14", amount: -1200 }] },
    { id: "car", name: "Car", type: "asset", ownership: 50, valueSource: "Your estimate", balances: [{ date: "2026-10-01", amount: 20000 }] },
    { id: "mort", name: "Mortgage", type: "loan", balances: [{ date: "2027-03-01", amount: 200000 }] },
  ];
  const loans = [
    { id: "lm", name: "Mortgage", dir: "borrowed", principal: 210000, accountId: "mort", status: "active", method: "zero", start: "2020-01-01" },
    { id: "ls", name: "Lent to Sam", dir: "lent", principal: 1000, status: "active", method: "zero", start: "2027-01-01" },
  ];
  const nw = W.netWorth2({ accounts, loans, balanceOf: balanceOn, today });
  assert.equal(nw.total, 5000 - 1200 + 10000 - 200000 + 1000);
  assert.ok(!nw.rows.some((r) => r.id === "lm"), "the mortgage counts once, through its account");
  assert.deepEqual(nw.stale, ["car"]); assert.deepEqual(nw.estimated, ["car"]);
  assert.equal(nw.liquid, 5000);
  assert.equal(W.netWorth2({ accounts, loans, balanceOf: balanceOn, today, includeLent: false }).total, nw.total - 1000);
});

test("tax years organise without judging; rewards are cash only at your value", () => {
  const ty = W.taxYear(2026, {
    docs: [{ id: "d1", title: "W-2", category: "income", taxYear: 2026 }, { id: "d2", title: "Old", category: "tax", taxYear: 2025 }],
    txns: [{ id: "t1", date: "2026-05-01", amount: -200, merchant: "Charity", tags: ["tax-donation"] }, { id: "t2", date: "2026-06-01", amount: 3000, kind: "income", merchant: "Employer" }, { id: "t3", date: "2027-01-01", amount: -5, tags: ["tax-donation"] }],
  });
  assert.equal(ty.docs.length, 1); assert.equal(ty.byTag["tax-donation"], -200); assert.equal(ty.income, 3000);
  const csv = W.taxCsv(ty);
  assert.match(csv, /Charity/); assert.ok(!/deductible/i.test(csv));
  assert.equal(W.rewardView({ program: "Miles", balances: [{ date: "2027-01-01", amount: 40000 }] }).value, null);
  const rv = W.rewardView({ program: "Miles", valuePer: 1.2, balances: [{ date: "2027-01-01", amount: 40000 }, { date: "2027-02-01", amount: 42000 }] });
  assert.equal(rv.value, 504); assert.match(rv.basis, /your figure/); assert.equal(rv.change, 2000);
});

test("observations say what they're based on", () => {
  const v = W.subsView([{ id: "b3", name: "FlixPlus", kind: "subscription", amount: 9.99, recur: monthly(), due: "2027-02-20", status: "trial", trialEnds: "2027-03-18", category: "Video" }], { today });
  const obs = W.observations({ subs: v, people: { p_k: { owesMe: 40 } }, names: { p_k: "Kim" }, flows: { this: { n: 5, spending: 2000 }, last: { n: 30, spending: 1200 } }, stale: ["a"], today });
  assert.ok(obs.length >= 4);
  for (const o of obs) { assert.ok(o.basis && o.basis.length > 10, o.id); assert.ok(o.href); }
  assert.equal(obs[0].id, "trial:b3");
});

test("investments: contributions are split from growth, and unrecorded contributions aren't treated as zero", async () => {
  const { contribVsGrowth } = await import("../js/hq/wealth2.js");
  const today = "2026-12-31";
  const acc = [
    { id: "b", name: "Brokerage", type: "investment", balances: [{ date: "2026-08-03", amount: 41000 }, { date: "2026-12-31", amount: 46900 }] },
    { id: "r", name: "401k", type: "retirement", balances: [{ date: "2026-12-31", amount: 9000 }] },
    { id: "c", name: "Checking", type: "checking", balances: [{ date: "2026-12-31", amount: 100 }] },
  ];
  const trades = ["2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"].map((date) => ({ accountId: "b", date, action: "deposit", amount: 500 }))
    .concat([{ accountId: "b", date: "2026-10-15", action: "dividend", amount: 40 }]);
  const rows = contribVsGrowth(acc, trades, today);
  assert.deepEqual(rows.map((x) => x.a.id), ["b", "r"], "only investment and retirement accounts");
  const b = rows[0];
  assert.equal(b.from, "2026-08-03", "starts at the first balance within the year when there isn't one from a year ago");
  assert.equal(b.r.flows, 2000, "deposits are contributions; a dividend is growth, not a contribution");
  assert.equal(b.r.gain, 3900);
  assert.equal(b.r.change, 5900);
  assert.equal(rows[1].r.missing, true, "one balance only: no invented starting value");
});

test("reconciliation lists what needs a look, with why, and never links or changes anything itself", async () => {
  const { reconcile } = await import("../js/hq/wealth2.js");
  const { balanceOn } = await import("../js/hq/wealth.js");
  const today = "2027-01-01";
  const accounts = [
    { id: "chk", name: "Checking", type: "checking", balances: [{ date: "2026-12-01", amount: 1000 }, { date: "2026-12-31", amount: 850 }] },
    { id: "card", name: "Card", type: "credit", balances: [{ date: "2026-12-01", amount: -200 }, { date: "2026-12-31", amount: 300 }] }, // typed positive: still a debt
    { id: "old", name: "Old savings", type: "savings", balances: [{ date: "2026-09-01", amount: 50 }] },
  ];
  const txns = [
    { id: "t1", accountId: "chk", date: "2026-12-10", amount: -100, merchant: "Groceries", category: "Groceries" },
    { id: "t2", accountId: "chk", date: "2026-12-12", amount: -30, merchant: "Cafe" }, // no category
    { id: "t3", accountId: "card", date: "2026-12-15", amount: -100, merchant: "Store", category: "Shopping" },
    { id: "t4", accountId: "chk", date: "2026-12-20", amount: -400, merchant: "Laptop shop", category: "Shopping", scope: "business" },
    { id: "t5", accountId: "chk", date: "2026-12-21", amount: -400, merchant: "Laptop shop", category: "Shopping" },
  ];
  const purchases = [{ id: "p1", item: "Laptop", merchant: "Laptop shop", date: "2026-12-20", amount: 400, status: "delivered" }, { id: "p2", item: "Jacket", date: "2026-12-05", amount: 80, refund: "pending", refundAmount: 80, status: "returned", txnId: "x" }];
  const r = reconcile({ accounts, txns, purchases, today, balanceOf: balanceOn, people: { sam: { owesMe: 50, loanOwesMe: 0, iOwe: 0, loanIOwe: 0 } }, names: { sam: "Sam" }, dupIds: new Set(["t4", "t5"]) });
  const grp = (id) => r.groups.find((x) => x.id === id);
  assert.deepEqual(grp("uncat").items.map((i) => i.id), ["t2"]);
  assert.equal(grp("dups").items.length, 2);
  assert.ok(grp("history").items.some((i) => i.text === "Old savings"), "a balance over 45 days old");
  const bal = grp("balances").items;
  assert.ok(bal.some((i) => i.text === "Checking" && /off by 780/.test(i.sub)), "1000 → 850 is -150, but the transactions between add to -930");
  assert.ok(!bal.some((i) => i.text === "Card"), "a debt typed as 300 is -300: -200 → -300 is the -100 purchase, so it matches");
  assert.equal(grp("owed").items[0].text, "Sam");
  assert.match(grp("refunds").items[0].sub, /Refund pending \(80\)/);
  const un = grp("unmatched").items[0];
  assert.equal(un.id, "p1");
  assert.ok(un.suggest && ["t4", "t5"].includes(un.suggest.txnId), "a suggestion to review, not a link");
  assert.ok(grp("receipts").items.some((i) => i.id === "t4"), "a business expense with no receipt");
  assert.equal(purchases[0].txnId, undefined, "nothing was linked");
});
