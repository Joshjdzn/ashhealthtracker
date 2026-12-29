// Ash HQ → Wealth: net worth from recorded balances, cash flow without double counting,
// budgets that keep their history, CSV import, savings goals and transparent projections.
import { test } from "node:test";
import assert from "node:assert/strict";
import { balanceOn, netWorth, cashFlow, budgetFor, budgetView, goalProgress, project, yearsToIndependence, monthlyCommitments, billsSoon } from "../js/hq/wealth.js";
import { parseCSV, guessMapping, parseAmount, parseDate, guessDateOrder, toTxns, markDuplicates, guessKind } from "../js/hq/csv.js";
import { KIND_IDS, KINDS } from "../js/hq/records.js";

const today = "2026-12-29";
const acct = (o) => ({ id: o.id || o.name, currency: "USD", ...o });

test("net worth uses the latest recorded balance on or before the date; a missing one stays missing, never zero", () => {
  const accts = [
    acct({ name: "chk", type: "checking", balances: [{ date: "2026-11-01", amount: 1000 }, { date: "2026-12-20", amount: 1500 }, { date: "2027-01-05", amount: 9999 }] }),
    acct({ name: "card", type: "credit", balances: [{ date: "2026-12-15", amount: 300 }] }),
    acct({ name: "new", type: "savings", balances: [] }),
    acct({ name: "house", type: "asset", exclude: true, balances: [{ date: "2026-01-01", amount: 500000 }] }),
    acct({ name: "eur", type: "savings", currency: "EUR", balances: [{ date: "2026-12-01", amount: 100 }] }),
  ];
  assert.equal(balanceOn(accts[0], today).amount, 1500, "a future balance isn't used");
  const nw = netWorth(accts, today, "USD", {});
  assert.equal(nw.total, 1200, "the card counts as a liability whichever way it was typed");
  assert.equal(nw.liquid, 1500);
  assert.deepEqual(nw.missing.map((a) => a.name).sort(), ["eur", "new"], "no balance, or no exchange rate: left out and listed");
  assert.deepEqual(nw.excluded.map((a) => a.name), ["house"]);
  assert.equal(netWorth(accts, today, "USD", { EUR: { rate: 1.1 } }).total, 1310);
});

test("transfers and card payments are never income or spending; refunds reduce spending; one-offs are shown apart", () => {
  const tx = [
    { date: "2026-12-02", amount: -50, kind: "expense", category: "Dining" },
    { date: "2026-12-03", amount: 4000, kind: "income" },
    { date: "2026-12-04", amount: -1000, kind: "transfer" },
    { date: "2026-12-05", amount: -1500, kind: "payment" },
    { date: "2026-12-06", amount: 20, kind: "refund", category: "Dining" },
    { date: "2026-12-07", amount: -600, kind: "expense", category: "Travel", exceptional: true },
    { date: "2026-12-08", amount: -90, kind: "expense", splits: [{ category: "Groceries", amount: -60 }, { category: "Household", amount: -30 }] },
  ];
  const f = cashFlow(tx, "2026-12-01", "2026-12-31");
  assert.equal(f.income, 4000);
  assert.equal(f.spending, 50 - 20 + 600 + 90);
  assert.equal(f.exceptional, 600);
  assert.equal(f.transfers, 2);
  assert.equal(f.byCat.Dining, 30);
  assert.equal(f.byCat.Groceries, 60);
});

test("a budget change applies from its month on; earlier months keep theirs", () => {
  const budgets = [{ from: "2026-10-01", amounts: { Dining: 300 } }, { from: "2026-12-01", amounts: { Dining: 200 } }];
  assert.equal(budgetFor(budgets, "2026-11-15").amounts.Dining, 300);
  assert.equal(budgetFor(budgets, "2026-12-15").amounts.Dining, 200);
  assert.equal(budgetFor(budgets, "2026-09-15"), null, "no budget before the first one");
  const v = budgetView(budgets, [{ date: "2026-12-02", amount: -80, kind: "expense", category: "Dining" }], "2026-12-20");
  assert.deepEqual(v.rows, [{ cat: "Dining", budget: 200, spent: 80 }]);
});

test("bills: the next date of a repeating bill, and its monthly equivalent", () => {
  const bills = [{ name: "Rent", status: "active", amount: 2000, due: "2026-11-01", recur: { freq: "monthly", interval: 1 } }, { name: "Domain", status: "active", amount: 120, due: "2027-06-01", recur: { freq: "yearly", interval: 1 } }];
  assert.equal(billsSoon(bills, today, 10)[0].due, "2027-01-01");
  assert.equal(monthlyCommitments(bills), 2010);
});

test("savings goals follow a linked account or recorded contributions, and say which", () => {
  const accts = [acct({ name: "sav", type: "savings", balances: [{ date: "2026-12-01", amount: 6000 }] })];
  const linked = goalProgress({ target: 12000, accountId: "sav", deadline: "2027-12-29" }, accts, today);
  assert.equal(linked.current, 6000);
  assert.equal(linked.frac, 0.5);
  assert.match(linked.basis, /sav balance/);
  assert.ok(Math.abs(linked.needMonthly - 6000 / (365 / 30.44)) < 1);
  const contrib = goalProgress({ target: 1000, contributions: [{ date: "2026-12-01", amount: 300 }] }, accts, today);
  assert.equal(contrib.current, 300);
  assert.equal(goalProgress({ target: 1000 }, accts, today).current, null, "nothing recorded is nothing, not zero");
});

test("projections are plain arithmetic on your assumptions", () => {
  const p = project({ start: 1000, monthly: 0, rate: 12, inflation: 0, years: 1 });
  assert.ok(Math.abs(p[1].nominal - 1000 * Math.pow(1.01, 12)) < 0.01);
  const real = project({ start: 1000, rate: 0, inflation: 10, years: 1 })[1].real;
  assert.ok(Math.abs(real - 1000 / 1.1) < 0.01);
  assert.equal(yearsToIndependence({ start: 100000, monthly: 0, rate: 0, annualExpenses: 40000, withdrawal: 4 }).years, null, "never, at 0% and nothing added");
  assert.equal(yearsToIndependence({ start: 1000000, monthly: 0, rate: 0, annualExpenses: 40000, withdrawal: 4 }).years, 0);
});

/* ── CSV ─────────────────────────────────────────────────────────────────── */

test("CSV: quoted commas, escaped quotes, semicolons and blank lines", () => {
  assert.deepEqual(parseCSV('a,b\n"x, y","say ""hi"""\n\n'), [["a", "b"], ["x, y", 'say "hi"']]);
  assert.deepEqual(parseCSV("Date;Amount\r\n2026-12-01;-5,20\r\n"), [["Date", "Amount"], ["2026-12-01", "-5,20"]]);
});

test("CSV: amounts in the forms banks use, and dates in three orders", () => {
  assert.equal(parseAmount("1,234.56"), 1234.56);
  assert.equal(parseAmount("(12.00)"), -12);
  assert.equal(parseAmount("-€5,20", true), -5.2);
  assert.equal(parseAmount("12.00 CR"), 12);
  assert.equal(parseAmount("45.10 DR"), -45.1);
  assert.equal(parseAmount("abc"), null);
  assert.equal(parseDate("2026-12-05"), "2026-12-05");
  assert.equal(parseDate("12/05/2026", "mdy"), "2026-12-05");
  assert.equal(parseDate("12/05/2026", "dmy"), "2026-05-12");
  assert.equal(parseDate("02/30/2026", "mdy"), null, "no 30 February");
  assert.equal(guessDateOrder(["13/01/2026", "02/02/2026"]), "dmy");
  assert.equal(guessDateOrder(["01/13/2026"]), "mdy");
});

test("CSV: the mapping guess, separate in/out columns, and transfers or card payments suggested from the text", () => {
  const rows = parseCSV("Posted Date,Description,Debit,Credit\n12/26/2026,Grocer,54.20,\n12/27/2026,PAYMENT THANK YOU,,1500.00\n12/28/2026,Transfer to savings,1000,\n12/28/2026,,,\n");
  const map = { ...guessMapping(rows[0]), header: true, order: "mdy" };
  assert.equal(map.debit, 2); assert.equal(map.credit, 3); assert.equal(map.amount, null);
  const { txns, errors } = toTxns(rows, map, { accountId: "a", importId: "i1" });
  assert.deepEqual(txns.map((t) => [t.amount, t.kind]), [[-54.2, "expense"], [1500, "payment"], [-1000, "transfer"]]);
  assert.equal(errors.length, 1);
  assert.ok(txns.every((t) => t.importId === "i1" && t.hash));
  assert.equal(guessKind("Salary", 3000), "income");
});

test("CSV: duplicates are rows you already have; two identical rows in one file are two purchases", () => {
  const rows = parseCSV("Date,Description,Amount\n2026-12-26,Coffee,-4.50\n2026-12-26,Coffee,-4.50\n2026-12-27,Lunch,-12\n");
  const map = { ...guessMapping(rows[0]), header: true, order: "ymd" };
  const first = toTxns(rows, map, { accountId: "a" }).txns;
  assert.equal(markDuplicates(first, []).filter((t) => t.duplicate).length, 0);
  const existing = [first[0]]; // one coffee already recorded
  const marked = markDuplicates(first, existing);
  assert.deepEqual(marked.map((t) => t.duplicate), [true, false, false]);
  assert.equal(markDuplicates(first, [{ ...first[0], accountId: "other" }]).filter((t) => t.duplicate).length, 0, "another account's coffee isn't this one");
});

test("every finance kind is private and in the backup list", () => {
  for (const k of ["account", "txn", "bill", "fgoal", "bizmetric"]) {
    assert.equal(KINDS[k].sensitive, "finance", k);
    assert.ok(KIND_IDS.includes(k));
  }
});
