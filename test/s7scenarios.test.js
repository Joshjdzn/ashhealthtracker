/* Sprint 07 acceptance scenarios, end to end on invented data (no real names, accounts or bookings).
   A: an international trip. B: a month of personal finance. C: the two together, across departments. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanHQ, cleanRecord } from "../js/hq/records.js";
import { itinerary, connections, tripCosts, bookingProgress, packProgress, deadlines, tripState } from "../js/hq/travel.js";
import { buildShare, cleanShare, shareBody } from "../js/hq/share.js";
import { resItems, calendarItems } from "../js/hq/calitems.js";
import { subsView, finCalendar, cardView, loanView, peopleBalances, netWorth2, reconcile } from "../js/hq/wealth2.js";
import { balanceOn, cashFlow } from "../js/hq/wealth.js";
import { buildIndex, deletePlan, matchTxns } from "../js/hq/links.js";
import { morningBriefing } from "../js/hq/briefing.js";
import { inScope, daySummary } from "../js/hq/calstyle.js";

const TODAY = "2027-03-01";
const people = [{ id: "sam", name: "Sam Rivera" }, { id: "priya", name: "Priya Shah" }];
const trip = cleanRecord("trip", { id: "lis", name: "Lisbon & Sintra", start: "2027-03-20", end: "2027-03-25", status: "booked", currency: "USD", budget: 4000, homeTz: "America/Los_Angeles", destTz: "Europe/Lisbon", with: ["sam", "priya"],
  destinations: [{ name: "Lisbon", country: "Portugal" }], packing: [{ id: "k1", text: "Passport", done: true }, { id: "k2", text: "Adapter" }], prep: [{ id: "p1", text: "Arrange pet sitter", due: "2027-03-10" }] });
const reservations = [
  { id: "f1", tripId: "lis", type: "flight", name: "SFO ⇄ LIS", status: "confirmed", payment: "paid", confirmation: "QX7P2M", actual: 1860, currency: "USD", paidBy: "me", split: { mode: "equal", among: ["me", "sam", "priya"] },
    segments: [
      { carrier: "SA", number: "112", from: "SFO", to: "EWR", dep: "2027-03-19T06:00", depTz: "America/Los_Angeles", arr: "2027-03-19T14:20", arrTz: "America/New_York", dir: "out" },
      { carrier: "SA", number: "78", from: "EWR", to: "LIS", dep: "2027-03-19T14:50", depTz: "America/New_York", arr: "2027-03-20T03:05", arrTz: "Europe/Lisbon", dir: "out" },
    ] },
  { id: "h1", tripId: "lis", type: "lodging", name: "Apartment in Príncipe Real", status: "confirmed", payment: "deposit", estimate: 1350, currency: "EUR", cancelBy: "2027-03-08", start: "2027-03-20T16:00", startTz: "Europe/Lisbon", end: "2027-03-25T11:00", endTz: "Europe/Lisbon", paidBy: "me", split: { mode: "equal", among: ["me", "sam", "priya"] } },
  { id: "a1", tripId: "lis", type: "activity", name: "Sintra palaces tour", status: "tentative", estimate: 120, currency: "EUR", start: "2027-03-22T09:30", startTz: "Europe/Lisbon" },
].map((r) => cleanRecord("reservation", r));
const expenses = [{ id: "e1", tripId: "lis", title: "Dinner at the market", amount: 96, currency: "EUR", date: "2027-03-21", category: "food", paidBy: "sam", split: { mode: "equal", among: ["me", "sam", "priya"] } }].map((e) => cleanRecord("expense", e));
const peers = [{ id: "pe1", tripId: "lis", dir: "in", person: "priya", amount: 300, currency: "USD", date: "2027-02-20", platform: "venmo", purpose: "reimbursement", status: "completed" }].map((x) => cleanRecord("peer", x));
const rates = { EUR: { rate: 1.08, asOf: "2027-02-28", estimated: false } };

test("scenario A: an international trip, from bookings to a shared plan", () => {
  assert.ok(trip && reservations.every(Boolean) && expenses.every(Boolean), "the records are valid");
  assert.equal(tripState(trip, TODAY), "booked");
  // a tight connection, by a stated rule, in each airport's own zone
  const c = connections(reservations[0]);
  assert.equal(c.length, 1); assert.equal(c[0].minutes, 30); assert.equal(c[0].short, true);
  // the day-by-day plan knows the trip's length and nights
  const it = itinerary(trip, reservations);
  assert.equal(it.length, 6); assert.equal(it.nights, 5);
  // money: euros converted with the documented rate; estimates labelled; nothing invented for a missing rate
  const m = tripCosts(trip, { reservations, expenses, peers, rates, cur: "USD" });
  assert.ok(m.total > 1860 + 1350, "flight plus the stay in dollars"); assert.equal(m.hasEstimates, true);
  const noRate = tripCosts(trip, { reservations, expenses, peers, rates: {}, cur: "USD" });
  assert.ok(noRate.missingRate || noRate.total < m.total, "without a rate, euro costs aren't guessed");
  // who owes whom: equal thirds, Sam's dinner, Priya's repayment
  const pb = peopleBalances({ expenses, peers, reservations, loans: [], cur: "USD", rates, today: TODAY }).people;
  assert.ok(pb.sam.owesMe > 0, "Sam owes a share of the flight and stay, less the dinner he paid for");
  assert.ok(pb.priya.owesMe < (1860 + 1350 * 1.08) / 3, "Priya's 300 repayment is counted");
  // progress and deadlines
  assert.deepEqual([bookingProgress(trip, reservations).confirmed, bookingProgress(trip, reservations).total], [2, 3]);
  assert.equal(packProgress(trip).done, 1);
  assert.ok(deadlines(trip, reservations, TODAY).some((d) => d.kind === "cancel" && d.date === "2027-03-08"), "the free-cancellation date");
  // a share for the travel companions: the plan, not the booking codes or anyone's money
  const share = cleanShare(buildShare(trip, { reservations, names: { me: "Me", sam: "Sam", priya: "Priya" } }));
  const html = shareBody(share);
  for (const secret of ["QX7P2M", "1860", "Arrange pet sitter"]) assert.ok(!html.includes(secret), `left out of the share: ${secret}`);
  assert.ok(html.includes("Sintra palaces tour"));
});

test("scenario B: a month of money: subscriptions, a card, a loan, a shared bill, reconciliation and net worth", () => {
  const accounts = [
    { id: "chk", name: "Everyday checking", type: "checking", currency: "USD", balances: [{ date: "2027-02-01", amount: 4200 }, { date: "2027-02-28", amount: 3650 }] },
    { id: "card", name: "Rewards card", type: "credit", currency: "USD", limit: 5000, dueDay: 5, minPay: 35, balances: [{ date: "2027-02-28", amount: -1240 }] },
    { id: "car", name: "Car loan", type: "loan", currency: "USD", balances: [{ date: "2027-02-28", amount: -13150 }] },
  ].map((a) => cleanRecord("account", a));
  const txns = [
    { id: "t1", accountId: "chk", date: "2027-02-03", amount: -410, kind: "expense", category: "Transport", merchant: "Sample Auto", loanId: "ln" },
    { id: "t2", accountId: "chk", date: "2027-02-05", amount: -500, kind: "payment", category: "Card payment", merchant: "Rewards card", toAccountId: "card" },
    { id: "t3", accountId: "card", date: "2027-02-12", amount: -17.99, kind: "expense", category: "Subscriptions", merchant: "Streaming bundle" },
    { id: "t4", accountId: "card", date: "2027-02-14", amount: -64, kind: "expense", merchant: "Corner Bistro" }, // no category
    { id: "t5", accountId: "chk", date: "2027-02-15", amount: 360, kind: "income", category: "Owner pay", merchant: "Sample Studio LLC" },
  ].map((t) => cleanRecord("txn", t));
  const bills = [{ id: "b1", name: "Streaming bundle", kind: "subscription", status: "active", amount: 17.99, due: "2027-03-12", recur: { freq: "monthly", interval: 1 }, prices: [{ date: "2026-12-11", amount: 17.99 }, { date: "2026-06-01", amount: 15 }] },
    { id: "b2", name: "FilmBox", kind: "subscription", status: "trial", amount: 8.99, trialEnds: "2027-03-04", due: "2027-03-04", recur: { freq: "monthly", interval: 1 } }].map((b) => cleanRecord("bill", b));
  const loans = [{ id: "ln", name: "Car loan", dir: "borrowed", type: "vehicle", principal: 18000, currency: "USD", ratePct: 5.9, method: "amortizing", start: "2025-09-01", firstDue: "2025-10-01", payment: 410, perYear: 12, n: 48, status: "active", accountId: "car",
    events: Array.from({ length: 17 }, (_, i) => ({ id: `lp${i}`, date: `${2025 + Math.floor((9 + i) / 12)}-${String(((9 + i) % 12) + 1).padStart(2, "0")}-01`, type: "payment", amount: 410 })) }].map((l) => cleanRecord("loan", l));
  assert.ok(accounts.every(Boolean) && txns.every(Boolean) && bills.every(Boolean) && loans.every(Boolean));
  const sv = subsView(bills, { txns, today: TODAY, cur: "USD" });
  assert.equal(sv.monthly, 26.98, "a trial counts toward what you'll pay each month (it bills unless cancelled)");
  assert.equal(sv.trials[0].b.name, "FilmBox", "and it's listed as a trial, with its end date");
  const cf = cashFlow(txns, "2027-02-01", "2027-02-28", { accounts, base: "USD" });
  assert.equal(Math.round(cf.spending * 100) / 100, 410 + 17.99 + 64, "the card payment isn't spending (the card purchases already are)");
  const fin = finCalendar({ bills, accounts, loans }, TODAY, "2027-03-31");
  assert.ok(fin.some((x) => x.kind === "card" && x.date === "2027-03-05" && x.minimum), "the card's minimum, labelled");
  assert.ok(fin.some((x) => x.kind === "loan" && x.date === "2027-03-01"));
  assert.ok(fin.some((x) => x.kind === "trial" && x.date === "2027-03-04"));
  const card = cardView(accounts[1], txns, TODAY, { balanceOf: balanceOn });
  assert.equal(card.owed, 1240); assert.ok(Math.abs(card.util - 0.248) < 0.001);
  const lv = loanView(loans[0], TODAY);
  assert.ok(lv.balance > 0 && lv.balance < 18000, "17 recorded payments bring the calculated balance below the principal");
  assert.equal(lv.late.length, 0, "every scheduled payment is recorded, so nothing is late");
  const nw = netWorth2({ accounts, loans, balanceOf: balanceOn, today: TODAY, cur: "USD" });
  assert.equal(nw.total, 3650 - 1240 - 13150, "the loan's account is counted once");
  const rc = reconcile({ accounts, txns, purchases: [], peers: [], docs: [], bills, today: TODAY, balanceOf: balanceOn, cur: "USD" });
  assert.deepEqual(rc.groups.find((g) => g.id === "uncat").items.map((i) => i.id), ["t4"]);
  assert.equal(rc.groups.find((g) => g.id === "balances"), undefined, "4200 → 3650 is -550, and -410 - 500 + 360 = -550: the checking balance reconciles, so nothing is listed");
  const m = matchTxns({}, txns, { amount: 64, date: "2027-02-14", name: "Corner Bistro" });
  assert.equal(m[0].id, "t4"); assert.equal(m[0].auto, true, "an exact, same-day, same-name match is the clear winner");
});

test("scenario C: across departments: the trip and money dates on the calendar, in the briefing, and safe deletion", () => {
  const hq = cleanHQ({ wealth: { expected: [{ title: "Client invoice", date: "2027-03-03", amount: 1200 }] } });
  const accounts = [cleanRecord("account", { id: "card", name: "Rewards card", type: "credit", dueDay: 5, minPay: 35 })];
  const st = { hq, library: { trips: [trip], reservations, expenses, peers, persons: people, accounts, loans: [], bills: [], events: [{ id: "ev1", title: "Design review", start: "2027-03-22", startTime: "14:00", endTime: "15:00", category: "Meetings" }] } };
  // the calendar: the flight legs at their local times, the stay across its nights, money dates as a layer
  const items = calendarItems(st, "2027-03-01", "2027-03-31");
  assert.ok(items.some((i) => i.kind === "reservation" && /SA 112: SFO → EWR/.test(i.title)));
  assert.ok(items.some((i) => i.kind === "reservation" && i.title === "Apartment in Príncipe Real" && i.s == null));
  assert.ok(items.some((i) => i.kind === "money" && /Rewards card payment due/.test(i.title)));
  assert.ok(items.some((i) => i.kind === "money" && /Client invoice/.test(i.title) && /Expected/.test(i.sub)));
  // work vs personal: the trip and money are personal; the meeting is work
  const work = items.filter((i) => inScope(hq, i, "work"));
  assert.deepEqual(work.map((i) => i.title), ["Design review"]);
  // the tour day during the trip: a meeting overlaps nothing, and the day's shape is worked out
  const tourDay = items.filter((i) => i.date === "2027-03-22");
  const d = daySummary(tourDay, { s: 540, f: 1050 });
  assert.equal(d.planned >= 60, true);
  // the briefing on the tour day
  const mb = morningBriefing({ today: "2027-03-22", nowMin: 420, hq, events: st.library.events, tasks: [], bills: [], renewals: [], trips: [trip], reservations, accounts, loans: [], days: {}, g: {} });
  const tr = mb.find((s) => s.id === "travel");
  assert.equal(tr.title, "On your trip");
  assert.ok(tr.items.some((i) => /Sintra palaces tour/.test(i.text)));
  // deleting the trip: its bookings are offered, and money-bearing ones are never pre-ticked
  const plan = deletePlan(buildIndex(st.library), "trip", "lis");
  const flight = plan.owned.find((o) => o.id === "f1"), tour = plan.owned.find((o) => o.id === "a1");
  assert.equal(flight.financial, true); assert.equal(flight.suggest, false);
  assert.equal(tour.suggest, true, "an unpaid booking with no money on it is suggested for deletion with the trip");
  assert.ok(plan.owned.some((o) => o.k === "expense") || plan.unlink.some((o) => o.k === "expense"), "the trip's expense is accounted for, not silently dropped");
});
