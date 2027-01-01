// Sprint 09: Autopilot 2.0. Levels per detector (Off, Observe, Propose, Auto), departments, a source and limits for
// every detector, and the new checks: Apple Health gaps, unscheduled tasks, price rises, transfers and card payments,
// unusual spending, refunds, loan repayments, flight check-in, travel documents, supplies, goal pace, birthdays and
// warranties. Nothing is guessed: each says where its facts come from.
import { test } from "node:test";
import assert from "node:assert/strict";
import { proposals, levelOf, DETECTORS, AP_DEPTS, transferPairs, unusualSpending, refundMatches, loanMatches, behindPace, safeOps, planRun } from "../js/hq/autopilot.js";
import { cleanHQ } from "../js/hq/records.js";

const T = "2027-01-15";
const run = (lists, o = {}) => proposals({ lists, today: T, date: (k) => k, money: (n) => `$${Number(n).toFixed(2)}`, ...o });
const one = (props, det) => props.filter((p) => p.det === det);

test("every detector belongs to a department, says where its facts come from and what it can't know", () => {
  const depts = new Set(AP_DEPTS.map(([d]) => d));
  for (const [id, d] of Object.entries(DETECTORS)) {
    assert.ok(depts.has(d.dept), `${id} has a department`);
    assert.ok(d.source && d.limits && d.does, `${id} explains itself`);
  }
  assert.ok(AP_DEPTS.every(([d]) => Object.values(DETECTORS).some((x) => x.dept === d)), "every department has at least one check");
  assert.deepEqual(Object.entries(DETECTORS).filter(([, d]) => d.trustable).map(([k]) => k).sort(), ["categorize", "subcharge", "tripexp"], "the new checks can't act by themselves");
});

test("levels: defaults, Sprint 08 trust reads as Auto, Auto only where allowed, Off hides, Observe offers no change", () => {
  const hq = cleanHQ({});
  assert.equal(levelOf(hq, "categorize"), "propose");
  assert.equal(levelOf(hq, "unusual"), "observe");
  assert.equal(levelOf(cleanHQ({ autopilot: { trust: { categorize: true } } }), "categorize"), "auto");
  assert.equal(levelOf({ autopilot: { levels: { dupes: "auto" } } }, "dupes"), "propose", "a detector that can't be trusted never reads as auto");
  assert.equal(levelOf(cleanHQ({ autopilot: { levels: { dupes: "auto" } } }), "dupes"), "propose", "and cleaning drops it");
  const lists = { txn: [
    { id: "a", date: "2027-01-01", amount: -10, merchant: "Cafe", category: "Eating out" },
    { id: "b", date: "2027-01-03", amount: -12, merchant: "Cafe", category: "Eating out" },
    { id: "c", date: "2027-01-10", amount: -9, merchant: "Cafe" }] };
  assert.equal(one(run(lists, { hq: cleanHQ({}) }), "categorize")[0].ops.length, 1);
  assert.equal(one(run(lists, { hq: cleanHQ({ autopilot: { levels: { categorize: "observe" } } }) }), "categorize")[0].ops, undefined, "observe: no change offered");
  assert.equal(one(run(lists, { hq: cleanHQ({ autopilot: { levels: { categorize: "off" } } }) }), "categorize").length, 0, "off: silent");
  const auto = cleanHQ({ autopilot: { levels: { categorize: "auto" } } });
  const props = run(lists, { hq: auto });
  assert.equal(planRun(props, { trust: { categorize: levelOf(auto, "categorize") === "auto" } }).length, 1);
});

test("transfers between your own accounts, and card payments, are found and can only be marked as such", () => {
  const accounts = [{ id: "chk", name: "Checking", type: "checking" }, { id: "sav", name: "Savings", type: "savings" }, { id: "cc", name: "Card", type: "credit" }];
  const txns = [
    { id: "o1", accountId: "chk", date: "2027-01-05", amount: -500, merchant: "Transfer to savings" },
    { id: "i1", accountId: "sav", date: "2027-01-06", amount: 500, merchant: "Transfer from checking" },
    { id: "o2", accountId: "chk", date: "2027-01-08", amount: -320.45, merchant: "Card payment" },
    { id: "i2", accountId: "cc", date: "2027-01-09", amount: 320.45, merchant: "Payment thank you" },
    { id: "x", accountId: "chk", date: "2027-01-08", amount: -40, merchant: "Groceries" },
    { id: "late", accountId: "sav", date: "2027-01-20", amount: 40, merchant: "Interest" }, // 12 days later: not a pair
  ];
  const pairs = transferPairs(txns, accounts, { today: T });
  assert.deepEqual(pairs.map((p) => [p.out.id, p.in.id, p.payment]), [["o1", "i1", false], ["o2", "i2", true]]);
  const p = one(run({ txn: txns, account: accounts }), "transfers")[0];
  assert.equal(p.ops.length, 4);
  assert.deepEqual(p.ops.find((o) => o.id === "o2").set, { kind: "payment", toAccountId: "cc" });
  assert.equal(safeOps(p.ops).length, 4, "only allowed fields and values");
  assert.equal(transferPairs(txns.map((t) => (t.id === "i1" ? { ...t, kind: "transfer" } : t)), accounts, { today: T }).length, 1, "already-marked ones are left alone");
});

test("unusual spending needs history; a month with nothing to compare isn't called unusual", () => {
  const mk = (id, date, amount, category = "Dining") => ({ id, date, amount: -amount, merchant: "x", category });
  const txns = [mk("n1", "2027-01-05", 300), mk("n2", "2027-01-12", 200), mk("d1", "2026-12-10", 150), mk("o1", "2026-11-10", 160), mk("s1", "2026-10-10", 140)];
  const u = unusualSpending(txns, { today: T });
  assert.equal(u.length, 1);
  assert.equal(u[0].category, "Dining");
  assert.equal(Math.round(u[0].avg), 150);
  assert.deepEqual(unusualSpending([mk("n1", "2027-01-05", 900), mk("d1", "2026-12-10", 100)], { today: T }), [], "one month of history isn't enough");
  assert.deepEqual(unusualSpending(txns.map((t) => (t.id === "n1" ? { ...t, dupOf: "n2" } : t)), { today: T }), [], "a marked duplicate doesn't count");
  assert.match(one(run({ txn: txns }), "unusual")[0].why, /calculated/);
});

test("refunds match an earlier charge of the same amount from the same merchant", () => {
  const txns = [{ id: "c", date: "2026-12-20", amount: -89.99, merchant: "Outdoor Shop" }, { id: "r", date: "2027-01-10", amount: 89.99, merchant: "Outdoor Shop", kind: "refund" }, { id: "r2", date: "2027-01-11", amount: 5, merchant: "Other", kind: "refund" }];
  assert.deepEqual(refundMatches(txns, { today: T }).map((x) => [x.refund.id, x.charge.id]), [["r", "c"]]);
});

test("loan repayments: money from the borrower, for the usual amount, not yet recorded", () => {
  const people = [{ id: "p1", name: "Sam Rivera" }];
  const loan = { id: "l1", name: "Car help for Sam", dir: "lent", status: "active", person: "p1", payment: 150, events: [{ date: "2026-12-10", type: "payment", amount: 150 }] };
  const txns = [
    { id: "t1", date: "2027-01-10", amount: 150, merchant: "Venmo", note: "From Sam R" },
    { id: "t2", date: "2027-01-11", amount: 80, merchant: "Venmo", note: "From Sam" }, // not the usual amount
    { id: "t3", date: "2027-01-12", amount: 150, merchant: "Venmo", note: "From Priya" }, // not the borrower
  ];
  assert.deepEqual(loanMatches(txns, [loan], people, { today: T }).map((m) => m.t.id), ["t1"]);
  assert.equal(loanMatches(txns, [{ ...loan, events: [...loan.events, { date: "2027-01-10", type: "payment", amount: 150 }] }], people, { today: T }).length, 0, "already recorded");
  const p = one(run({ txn: txns, loan: [loan], person: people }), "loanmatch")[0];
  assert.equal(p.primary.act, "loan-pay");
  assert.equal(p.ops, undefined, "recording the payment is yours to do");
});

test("flight check-in uses the flight's own time zone; past flights and non-flights are ignored", () => {
  const now = Date.parse("2027-01-15T12:00:00Z");
  const res = [
    { id: "f1", type: "flight", name: "SFO to LIS", start: "2027-01-16T09:30", startTz: "America/Los_Angeles", status: "confirmed" }, // 17:30Z → 29.5h
    { id: "f2", type: "flight", name: "Old", start: "2027-01-14T09:30", startTz: "UTC" },
    { id: "h1", type: "lodging", name: "Hotel", start: "2027-01-15T15:00", startTz: "UTC" },
  ];
  const ps = one(run({ reservation: res }, { now }), "checkin");
  assert.deepEqual(ps.map((p) => p.key.split(":")[1]), ["f1"]);
  assert.match(ps[0].why, /09:30 local time \(America\/Los_Angeles\)/);
  assert.match(ps[0].why, /check with the airline/);
});

test("a passport that expires within six months of returning is flagged; one valid long after isn't", () => {
  const trips = [{ id: "tr", name: "Lisbon", start: "2027-03-01", end: "2027-03-10", status: "booked" }];
  const docs = [{ id: "d1", title: "Passport", identity: true, expires: "2027-07-01" }, { id: "d2", title: "Old passport", identity: true, expires: "2032-01-01" }, { id: "d3", title: "Insurance", expires: "2027-03-05" }];
  const ps = one(run({ trip: trips, doc: docs }), "traveldocs");
  assert.deepEqual(ps.map((p) => p.key.split(":")[1]), ["d1"]);
});

test("supplies, birthdays, warranties, goal pace, unscheduled tasks, price rises and Apple Health gaps", () => {
  const L = {
    supply: [{ id: "s1", name: "Coffee", status: "low" }, { id: "s2", name: "Soap", purchased: "2026-11-01", everyDays: 30 }, { id: "s3", name: "Salt", purchased: "2027-01-01", everyDays: 300 }],
    person: [{ id: "p1", name: "Priya Shah", birthday: "01-20", gifts: "Tea set" }, { id: "p2", name: "Mom", birthday: "06-01" }],
    asset: [{ id: "a1", name: "Laptop", warrantyUntil: "2027-02-01" }],
    goal: [{ id: "g1", title: "Read 24 books", measure: "number", start: "2026-07-01", target: "2027-07-01", startValue: 0, targetValue: 24, log: [{ date: "2027-01-01", value: 3 }] }, { id: "g2", title: "No dates", measure: "number", targetValue: 5 }],
    task: [{ id: "t1", title: "Draft plan", due: "2027-01-17", estimateMin: 60 }, { id: "t2", title: "Call bank", due: "2027-01-18", estimateMin: 15 }, { id: "t3", title: "Scheduled", due: "2027-01-18", estimateMin: 30, scheduledFor: "2027-01-16T10:00" }],
    bill: [{ id: "b1", name: "Streamly", recur: { freq: "monthly" }, prices: [{ date: "2026-06-01", amount: 12.99 }, { date: "2027-01-05", amount: 15.99 }] }],
  };
  const ps = run(L, { healthSync: { last: "2027-01-10T08:00:00Z", source: "Health Auto Export" } });
  assert.match(one(ps, "supplies")[0].why, /Coffee \(running low\); Soap \(usually runs out about now\)/);
  assert.match(one(ps, "birthdays")[0].title, /Priya Shah's birthday is in 5 days/);
  assert.match(one(ps, "birthdays")[0].why, /Tea set/);
  assert.equal(one(ps, "warranty").length, 1);
  assert.equal(one(ps, "goalpace").length, 1, "3 of 24 with half the time gone");
  assert.match(one(ps, "goalpace")[0].why, /guide, not a verdict/);
  assert.equal(behindPace(L.goal[1], T), null, "no dates, no pace");
  assert.match(one(ps, "unscheduled")[0].title, /2 tasks due this week/);
  assert.match(one(ps, "pricechange")[0].why, /about \$36\.00 more a year/);
  assert.match(one(ps, "healthsync")[0].title, /5 days/);
  assert.equal(one(run(L, { healthSync: { last: "2027-01-14T08:00:00Z" } }), "healthsync").length, 0, "a day's gap is normal");
  assert.equal(one(run(L), "healthsync").length, 0, "never set up: nothing said");
});
