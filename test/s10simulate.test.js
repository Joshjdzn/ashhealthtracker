// Sprint 10 life simulator (js/hq/simulate.js): month-by-month money with raises, inflation, debt, contributions,
// draw-downs and events; three variants from a spread you set; the 168-hour week; what moves the result most; goal
// checks; side-by-side comparison; and a starting point from records that says where each number came from.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, simulate, variantOf, withDefaults, timeBudget, sensitivity, goalChecks, compareScenarios, startFrom, savingsRate, eventsOf } from "../js/hq/simulate.js";

const flat = { returnPct: 0, inflationPct: 0, raisePct: 0, cashPct: 0, contribution: 0, housing: 0, travel: 0 };
const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test("simulate: savings, debt, draw-downs and shortfalls, month by month", () => {
  let r = run({ ...flat, years: 2, income: 1000, spending: 600 });
  assert.deepEqual(r.points.map((p) => p.cash), [0, 4800, 9600]);
  assert.equal(r.debtFreeYear, 0);
  assert.deepEqual(r.firstMonth, { in: 1000, out: 600, left: 400 });
  assert.equal(savingsRate({ ...flat, years: 2, income: 1000, spending: 600 }), 40);
  // a 1000 debt at 0% with 100 a month is gone in ten months; the payment then stays in cash
  r = run({ ...flat, years: 1, income: 1000, spending: 600, debt: 1000, debtPayment: 100 });
  assert.equal(r.debtFreeYear, 1);
  assert.equal(r.points[1].cash, 3800);
  // spending with nothing coming in draws on investments first, then runs short (reported, not hidden)
  r = run({ ...flat, years: 1, spending: 100, startInvested: 1000 });
  assert.equal(r.points[1].invested, 0);
  assert.equal(r.points[1].cash, -200);
  assert.equal(r.shortfallYear, 1);
  assert.equal(r.lowestLiquid, -200);
  // contributions move cash into investments
  r = run({ ...flat, years: 1, income: 500, spending: 0, contribution: 200 });
  assert.deepEqual([r.points[1].cash, r.points[1].invested], [3600, 2400]);
});

test("simulate: inflation grows costs and event amounts; raises grow income; today's money is reported", () => {
  let r = run({ ...flat, years: 2, spending: 100, inflationPct: 10, startCash: 10000 });
  near(r.points[1].cash, 8800);
  near(r.points[2].cash, 7480);
  near(r.points[2].real, 7480 / 1.21);
  r = run({ ...flat, years: 2, income: 100, raisePct: 10 });
  near(r.points[2].cash, 2520);
  // a cost in year 0 is as typed; a repeating one in year 1 is in today's money, grown by inflation
  r = run({ ...flat, years: 2, inflationPct: 10, events: [{ label: "Now", year: 0, amount: -500 }, { label: "Yearly", year: 1, amount: -500, every: 1 }] });
  near(r.points[1].cash, -500);
  near(r.points[2].cash, -1050);
  // goal costs join the events; zero amounts are ignored
  assert.deepEqual(eventsOf(withDefaults({ events: [{ label: "x", year: 1, amount: 0 }], goals: [{ title: "Trip", cost: 3000, year: 2 }] })).map((e) => [e.label, e.amount, e.year]), [["Trip", -3000, 2]]);
});

test("simulate: variants follow the spread; the optimistic one ends highest", () => {
  const s = { years: 10, startInvested: 50000, income: 4000, spending: 3000, returnPct: 5 };
  assert.equal(variantOf(s, "optimistic").returnPct, 7);
  assert.equal(variantOf(s, "pessimistic").returnPct, 2);
  assert.equal(variantOf(s, "pessimistic").spending, 3150);
  assert.equal(variantOf({ ...s, spread: { upReturn: 1 } }, "optimistic").returnPct, 6);
  const sims = simulate(s);
  const end = (v) => sims[v].points.at(-1).real;
  assert.ok(end("optimistic") > end("baseline") && end("baseline") > end("pessimistic"));
  assert.equal(withDefaults({ years: 500 }).years, 60);
});

test("simulate: the week in hours, over 168 reported as a fact", () => {
  let tb = timeBudget({});
  assert.equal(tb.used, 113.5);
  assert.equal(tb.free, 54.5);
  tb = timeBudget({ goals: [{ title: "Book", hours: 3 }] });
  assert.equal(tb.rows.at(-1).label, "Goals");
  assert.equal(tb.free, 51.5);
  tb = timeBudget({ workHours: 100 });
  assert.equal(tb.over, true);
  assert.equal(tb.free, -5.5);
});

test("simulate: what moves it most, goal checks and side by side", () => {
  const s = { years: 10, income: 5000, spending: 3000, startInvested: 10000 };
  const sens = sensitivity(s);
  const keys = sens.map((x) => x.key);
  for (const k of ["income", "spending", "returnPct", "inflationPct", "raisePct"]) assert.ok(keys.includes(k), k);
  for (const k of ["housing", "travel", "contribution"]) assert.ok(!keys.includes(k), `${k} at zero is skipped`);
  for (let i = 1; i < sens.length; i++) assert.ok(sens[i - 1].span >= sens[i].span);
  assert.ok(sens.find((x) => x.key === "income").high > 0);
  assert.ok(sens.find((x) => x.key === "spending").high < 0);
  const withGoal = { ...flat, years: 3, income: 1000, spending: 500, goals: [{ title: "Course", cost: 2000, year: 1, hours: 4 }] };
  const gc = goalChecks(withGoal);
  const p = simulate(withGoal).baseline.points[2];
  assert.equal(gc[0].left.baseline, p.cash + p.invested);
  assert.equal(gc[0].left.baseline, 12000 - 2000);
  assert.equal(gc[0].fits, true);
  const cmp = compareScenarios([{ id: "a", name: "A", years: 10 }, { id: "b", name: "B", years: 3, debt: 100 }]);
  assert.deepEqual(cmp[0].marks.map((m) => m.y), [1, 5, 10]);
  assert.deepEqual(cmp[1].marks.map((m) => m.y), [1, 3]);
  assert.ok(cmp[0].marks.every((m) => m.lo <= m.base && m.base <= m.hi));
});

test("simulate: a starting point from records, each number labelled with where it came from", () => {
  const fr = startFrom({
    balances: [{ type: "checking", amount: 2000 }, { type: "savings", amount: 3000 }, { type: "investment", amount: 10000 }, { type: "credit", amount: -500 }],
    months: [{ income: 5000, spending: 3000 }, { income: 5100, spending: 3200 }],
    bills: [{ name: "Rent", category: "housing", monthly: 1500 }, { name: "Streaming", category: "subscriptions", monthly: 15 }],
    sleepAvg: 7.3,
  });
  assert.deepEqual(fr.values, { startCash: 5000, startInvested: 10000, debt: 500, income: 5050, spending: 1600, housing: 1500, sleep: 7.5 });
  assert.equal(fr.basis.income, "average");
  assert.equal(fr.basis.housing, "bills");
  assert.equal(fr.basis.startCash, "recorded");
  assert.equal(fr.basis.returnPct, "default");
  assert.equal(fr.basis.workHours, "default");
  assert.ok(fr.notes.some((n) => /housing bills taken out of spending/.test(n)));
  // nothing recorded: nothing invented
  const none = startFrom({});
  assert.deepEqual(none.values, {});
  assert.deepEqual(none.notes, []);
});
