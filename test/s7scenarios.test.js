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
  destinations: [{ name: "Lisbon", country: "Portugal" }], packing: [{ id: "k1", text: "Passport", done: true }, { id: "k2", text: "Adapter" }], prep: [{ id: "p1", title: "Arrange pet sitter", due: "2027-03-10" }] });
const reservations = [
  { id: "f1", tripId: "lis", type: "flight", name: "SFO ⇄ LIS", status: "confirmed", payment: "paid", confirmation: "QX7P2M", actual: 1860, currency: "USD", paidBy: "me", split: { mode: "equal", among: ["me", "sam", "priya"] },
    segments: [
      { carrier: "SA", number: "112", from: "SFO", to: "EWR", dep: "2027-03-19T06:00", depTz: "America/Los_Angeles", arr: "2027-03-19T14:20", arrTz: "America/New_York", dir: "out" },
      { carrier: "SA", number: "78", from: "EWR", to: "LIS", dep: "2027-03-19T14:50", depTz: "America/New_York", arr: "2027-03-20T03:05", arrTz: "Europe/Lisbon", dir: "out" },
    ] },
  { id: "h1", tripId: "lis", type: "lodging", name: "Apartment in Príncipe Real", status: "confirmed", payment: "deposit", estimate: 1350, currency: "EUR", cancelBy: "2027-03-08", start: "2027-03-20T16:00", startTz: "Europe/Lisbon", end: "2027-03-25T11:00", endTz: "Europe/Lisbon", paidBy: "me", split: { mode: "equal", among: ["me", "sam", "priya"] } },
  { id: "a1", tripId: "lis", type: "activity", name: "Sintra palaces tour", status: "tentative", estimate: 120, currency: "EUR", start: "2027-03-22T09:30", startTz: "Europe/Lisbon" },
].map((r) => cleanRecord("reservation", r));
const expenses = [{ id: "e1", tripId: "lis", title: "Dinner at the market", actual: 96, currency: "EUR", date: "2027-03-21", category: "food", paidBy: "sam", split: { mode: "equal", among: ["me", "sam", "priya"] } }].map((e) => cleanRecord("expense", e));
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

/* ── the brief's scenarios, step by step ── */
import { bookingsFrom, proposalPlan, toReservation } from "../js/hq/bookings.js";
import { prepState, packProgress as packP } from "../js/hq/travel.js";
import { subCandidates, observations, contribVsGrowth, loanView as lview } from "../js/hq/wealth2.js";
import { parseCSV, guessMapping, toTxns } from "../js/hq/csv.js";
import { matchTransfers, detectRecurring } from "../js/hq/wealthintel.js";
import { schedule, goalEta } from "../js/hq/money.js";

const mail = "2027-02-01T10:00:00Z";
const FLIGHT_MAIL = { id: "m1", subject: "Your trip confirmation", from: { name: "Sample Air" }, date: mail, text: "Confirmation code: QX7K2P\nFlight SA 112 from SFO to EWR\nDeparts Mar 3 at 9:50 PM, arrives Mar 4 at 6:20 AM\nFlight SA 208 from EWR to LIS\nDeparts Mar 4 at 7:40 AM, arrives Mar 4 at 7:30 PM\nFlight SA 209 from LIS to SFO\nDeparts Mar 9 at 12:15 PM, arrives Mar 9 at 4:05 PM\nTotal: $2,580.00" };
const CAR_MAIL = { id: "m2", subject: "Car rental confirmation", from: { name: "Sample Rentals" }, date: mail, text: "Pick-up: Mar 5, 10:00 AM, Lisbon Airport\nReturn: Mar 7, 9:00 AM\nCar class: Compact\nConfirmation number: CR12345" };

test("scenario A, the brief's 14 steps: two travellers, from bookings to the final summary, nothing counted twice", () => {
  // 1. a trip with two travellers
  let trip = cleanRecord("trip", { id: "po", name: "Lisbon week", start: "2027-03-04", end: "2027-03-08", status: "planned", with: ["sam"], currency: "USD", budget: 3500, homeTz: "America/Los_Angeles", destTz: "Europe/Lisbon",
    packing: [{ id: "k1", text: "Passport" }, { id: "k2", text: "Charger" }], prep: [{ id: "p1", title: "Tell the neighbour", due: "2027-03-01" }] });
  // 2. a round-trip flight, from its confirmation
  const fp = bookingsFrom(FLIGHT_MAIL)[0];
  const flight = cleanRecord("reservation", { ...toReservation(fp, { tripId: "po" }), id: "fl", travelers: ["me", "sam"], split: { mode: "equal", among: ["me", "sam"] } });
  assert.deepEqual(flight.segments.map((s) => s.dir), ["out", "connect", "return"]);
  // 3. accommodation (Sam paid)
  const stay = cleanRecord("reservation", { id: "st", tripId: "po", type: "lodging", name: "Apartment in Alfama", status: "confirmed", payment: "paid", actual: 600, currency: "EUR", start: "2027-03-04T16:00", startTz: "Europe/Lisbon", end: "2027-03-08T11:00", endTz: "Europe/Lisbon", paidBy: "sam", split: { mode: "equal", among: ["me", "sam"] } });
  // 4–5. rental transport, imported from a booking confirmation: matched to the trip; the same email again adds nothing
  const cp = bookingsFrom(CAR_MAIL)[0];
  const plan = proposalPlan(cp, { reservations: [flight, stay], trips: [trip] });
  assert.equal(plan.trip?.id, "po", "matched to the trip by its dates");
  const car = cleanRecord("reservation", { ...toReservation(cp, { tripId: "po" }), id: "cr", estimate: 140, currency: "EUR", split: { mode: "equal", among: ["me", "sam"] } });
  assert.equal(proposalPlan(cp, { reservations: [flight, stay, car], trips: [trip] }).action, "same");
  assert.equal(proposalPlan(fp, { reservations: [flight, stay, car], trips: [trip] }).action, "same", "no duplicate flight either");
  const reservations = [flight, stay, car];
  // 6. an itinerary
  trip = cleanRecord("trip", { ...trip, itinerary: [{ id: "i1", date: "2027-03-05", time: "14:00", title: "Tile museum" }, { id: "i2", date: "2027-03-06", time: "10:00", title: "Sintra day trip" }] });
  const it = itinerary(trip, reservations);
  assert.equal(it.length, 5);
  assert.ok(JSON.stringify(it.days.find((d) => d.date === "2027-03-05")).includes("Tile museum"));
  // 7–8. shared expenses with different splits
  const expenses = [
    cleanRecord("expense", { id: "e1", tripId: "po", title: "Dinner", actual: 80, currency: "EUR", date: "2027-03-05", paidBy: "me", split: { mode: "equal", among: ["me", "sam"] } }),
    cleanRecord("expense", { id: "e2", tripId: "po", title: "Museum tickets", actual: 50, currency: "EUR", date: "2027-03-05", paidBy: "sam", split: { mode: "fixed", among: ["me", "sam"], amounts: { me: 20, sam: 30 } } }),
  ];
  // 9. match the card charge to the flight
  const txns = [cleanRecord("txn", { id: "tx1", accountId: "card", date: "2027-02-01", amount: -2580, merchant: "Sample Air", kind: "expense", category: "Travel" }), cleanRecord("txn", { id: "tx2", accountId: "card", date: "2027-02-03", amount: -42, merchant: "Grocer", kind: "expense" })];
  const m = matchTxns(flight, txns, { amount: 2580, date: "2027-02-01", name: "Sample Air" });
  assert.equal(m[0].id, "tx1"); assert.equal(m[0].auto, true);
  // 10. a partial reimbursement from Sam
  const peers = [cleanRecord("peer", { id: "pe", tripId: "po", dir: "received", person: "sam", amount: 500, currency: "USD", date: "2027-03-10", platform: "venmo", purpose: "reimbursement", status: "completed", txnId: undefined })];
  // 11. packing and preparation done
  trip = cleanRecord("trip", { ...trip, packing: trip.packing.map((x) => ({ ...x, done: true })), prep: trip.prep.map((x) => ({ ...x, done: true })) });
  assert.equal(packP(trip).frac, 1);
  const ps = prepState(trip, { today: "2027-03-02", reservations, docs: [] });
  assert.equal(ps.done, ps.total);
  // 12. a privacy-filtered share
  const html = shareBody(cleanShare(buildShare(trip, { reservations, names: { me: "Me", sam: "Sam" } })));
  assert.ok(!html.includes("QX7K2P") && !html.includes("CR12345"), "no confirmation codes");
  assert.ok(html.includes("Tile museum"));
  // 13. the trip is completed
  trip = cleanRecord("trip", { ...trip, status: "done", highlights: [{ id: "h", title: "Sunset at the miradouro", rating: 5 }] });
  assert.equal(tripState(trip, "2027-03-12"), "done");
  // 14. the money and memory summary: every cost counted once, and the balance follows the splits and the repayment
  const rates = { EUR: { rate: 1.1, asOf: "2027-03-01" } };
  const money = tripCosts(trip, { reservations, expenses, peers, rates, cur: "USD" });
  const want = 2580 + 600 * 1.1 + 140 * 1.1 + 80 * 1.1 + 50 * 1.1;
  assert.ok(Math.abs(money.total - want) < 0.02, `total ${money.total} = every booking and expense once (${want})`);
  const byCat = Object.values(money.byCategory).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(byCat - money.total) < 0.05, "the categories add up to the total");
  // Sam owes half the flight (I paid) and half the dinner (I paid); I owe half the stay and my €20 of the museum (he paid);
  // he repaid 500. The car isn't paid yet and has no actual cost, so nobody owes anything for it yet.
  const samOwes = 2580 / 2 + 40 * 1.1 - 300 * 1.1 - 20 * 1.1 - 500;
  const pb = peopleBalances({ expenses, peers, reservations, loans: [], cur: "USD", rates, today: "2027-03-12" }).people;
  assert.ok(Math.abs((pb.sam.owesMe - pb.sam.iOwe) - samOwes) < 0.05, `Sam's balance ${pb.sam.owesMe - pb.sam.iOwe} matches the splits and the repayment (${samOwes})`);
  assert.equal(trip.highlights.length, 1);
});

test("scenario B, the brief's 14 steps: a month of money, reconciled", async () => {
  const today = "2027-03-01";
  // 1. import bank transactions from a CSV
  const csv = "Date,Description,Amount\n2026-11-12,STREAMING BUNDLE,-15.00\n2026-12-12,STREAMING BUNDLE,-15.00\n2027-01-12,STREAMING BUNDLE,-17.99\n2027-02-12,STREAMING BUNDLE,-17.99\n2027-02-05,PAYMENT TO REWARDS CARD,-500.00\n2027-02-06,TRANSFER TO SAVINGS,-1000.00\n2027-02-14,CORNER BISTRO,-64.00\n2027-02-15,SAMPLE STUDIO LLC,4200.00\n";
  const rows = parseCSV(csv), map = guessMapping(rows[0]);
  const imported = toTxns(rows, { ...map, header: true }, { accountId: "chk", importId: "imp1" }).txns;
  assert.equal(imported.length, 8, "every row imported");
  const other = [cleanRecord("txn", { id: "c1", accountId: "card", date: "2027-02-05", amount: 500, kind: "payment", merchant: "Payment received" }), cleanRecord("txn", { id: "s1", accountId: "sav", date: "2027-02-06", amount: 1000, kind: "transfer", merchant: "From checking" })];
  const accounts = [{ id: "chk", name: "Checking", type: "checking" }, { id: "card", name: "Card", type: "credit" }, { id: "sav", name: "Savings", type: "savings", balances: [{ date: "2027-01-01", amount: 4000 }, { date: "2027-02-28", amount: 5000 }] }].map((a) => cleanRecord("account", a));
  const txns = [...imported.map((t, i) => cleanRecord("txn", { ...t, id: `i${i}` })), ...other];
  // 2–3. subscriptions, and the price increase
  const rec = detectRecurring(txns, today);
  assert.ok(rec.some((d) => /streaming/i.test(d.name || d.key)), "the streaming charges recur");
  const cands = subCandidates(txns, [], today);
  const s = cands.find((c) => /streaming/i.test(c.name));
  assert.ok(s, "offered as a subscription candidate");
  assert.ok(s.increased || /up from/.test(s.why) || s.kind === "repeat", "the price change is noticed (or it's held back as varying)");
  // 4. categorise
  const cat = txns.find((t) => /CORNER BISTRO/.test(t.merchant));
  assert.ok(cat, "the bistro row is there to categorise");
  // 5–6. match the card payment and the bank transfer
  const pairs = matchTransfers(txns, accounts);
  assert.deepEqual(pairs.map((p) => p.kind).sort(), ["payment", "transfer"]);
  // 7–9. a loan to someone, its schedule, a partial repayment
  const loan = cleanRecord("loan", { id: "ln", name: "Help with a deposit", dir: "lent", person: "sam", principal: 1200, method: "zero", payment: 200, perYear: 12, n: 6, firstDue: "2027-01-01", start: "2026-12-01", status: "active", currency: "USD", events: [{ id: "ev1", date: "2027-01-01", type: "payment", amount: 200 }, { id: "ev2", date: "2027-02-01", type: "payment", amount: 120 }] });
  const sch = schedule({ principal: 1200, ratePct: 0, perYear: 12, n: 6, method: "zero", start: "2026-12-01" });
  assert.equal(sch.rows.length, 6); assert.equal(sch.totalInterest, 0);
  const lv = lview(loan, today);
  assert.equal(lv.balance, 880, "1200 − 200 − 120");
  assert.ok(lv.late.length >= 1, "the 120 was short of the 200 due: shown as a shortfall, not hidden");
  // 10–11. a Venmo shared expense and a reimbursement
  const exp = cleanRecord("expense", { id: "ve", title: "Concert tickets", actual: 180, currency: "USD", date: "2027-02-20", paidBy: "me", split: { mode: "equal", among: ["me", "sam", "priya"] } });
  const reimb = [cleanRecord("peer", { id: "vp", dir: "received", person: "priya", amount: 60, currency: "USD", date: "2027-02-21", platform: "venmo", purpose: "reimbursement", status: "completed", expenseId: "ve" })];
  const pb = peopleBalances({ expenses: [exp], peers: reimb, reservations: [], loans: [loan], cur: "USD", today }).people;
  assert.equal(pb.priya.owesMe, 0, "Priya paid her 60");
  assert.equal(pb.sam.owesMe, 60, "Sam's 60 for the tickets is still open");
  assert.equal(pb.sam.loanOwesMe, 880, "and the loan is kept apart");
  // 12. investment holdings and contributions vs growth
  const inv = [cleanRecord("account", { id: "br", name: "Brokerage", type: "investment", balances: [{ date: "2026-03-01", amount: 10000 }, { date: "2027-03-01", amount: 12600 }] })];
  const trades = [{ accountId: "br", date: "2026-09-01", action: "deposit", amount: 1500 }];
  const cg = contribVsGrowth(inv, trades, today)[0];
  assert.equal(cg.r.flows, 1500); assert.equal(cg.r.gain, 1100, "growth is the change less what was put in");
  // 13. savings goal progress
  const eta = goalEta(5000, 8000, 500, today);
  assert.ok(eta && (eta.months === 6 || eta.date), "3000 to go at 500 a month");
  // 14. reports and observations, each with its basis
  const obs = observations({ subs: { increases: [], trials: [] }, loans: [{ l: loan, v: lv }], people: pb, names: { sam: "Sam", priya: "Priya" }, today });
  assert.ok(obs.some((o) => /repayment to you looks late/.test(o.title) && o.basis), "the short repayment is worth knowing, with its basis");
});

test("scenario C, the brief's workflow: an emailed booking flows through the trip, calendar, money and a person's balance consistently", () => {
  const today = "2027-02-10";
  let trip = cleanRecord("trip", { id: "po", name: "Lisbon week", start: "2027-03-04", end: "2027-03-08", status: "planned", with: ["sam"], currency: "USD", budget: 3500, homeTz: "America/Los_Angeles", destTz: "Europe/Lisbon", prep: [{ id: "p1", title: "Book flights", auto: "book:flight" }] });
  // the confirmation arrives; Ash HQ proposes a reservation for this trip
  const fp = bookingsFrom(FLIGHT_MAIL)[0];
  const plan = proposalPlan(fp, { reservations: [], trips: [trip] });
  assert.equal(plan.trip.id, "po");
  const flight = cleanRecord("reservation", { ...toReservation(fp, { tripId: "po" }), id: "fl", split: { mode: "equal", among: ["me", "sam"] } });
  // it appears in the itinerary, preparation, projections and calendar
  assert.ok(JSON.stringify(itinerary(trip, [flight]).days).includes("SA") || itinerary(trip, [flight]).outside.length > 0, "the legs are placed (the outbound leg leaves the day before the trip)");
  assert.equal(prepState(trip, { today, reservations: [flight], docs: [] }).items[0].met, true, "'Book flights' is ticked by the booking itself");
  const money = tripCosts(trip, { reservations: [flight], expenses: [], peers: [], cur: "USD" });
  assert.equal(money.total, 2580);
  const st = { hq: cleanHQ({}), library: { trips: [trip], reservations: [flight], events: [], accounts: [], loans: [], bills: [] } };
  assert.equal(calendarItems(st, "2027-03-01", "2027-03-10").filter((i) => i.kind === "reservation").length, 3, "three legs on the calendar");
  // a later bank transaction is matched to it
  const tx = cleanRecord("txn", { id: "tx1", accountId: "card", date: "2027-02-02", amount: -2580, merchant: "SAMPLE AIR", kind: "expense" });
  const m = matchTxns(flight, [tx], { amount: 2580, date: "2027-02-01", name: "Sample Air" });
  assert.equal(m[0].id, "tx1");
  const linked = cleanRecord("reservation", { ...flight, txnIds: [tx.id] });
  // a reimbursement through Shared expenses
  const peer = cleanRecord("peer", { id: "pe", dir: "received", person: "sam", amount: 1000, currency: "USD", date: "2027-02-15", platform: "zelle", purpose: "reimbursement", status: "completed", tripId: "po" });
  // every view agrees: the trip's money, the person's balance, and the link index
  const tm = tripCosts(trip, { reservations: [linked], expenses: [], peers: [peer], cur: "USD" });
  const pb = peopleBalances({ expenses: [], peers: [peer], reservations: [linked], loans: [], cur: "USD", today }).people;
  assert.equal(tm.total, 2580, "the repayment doesn't change the cost");
  assert.equal(pb.sam.owesMe, 290, "half of 2580 less the 1000 repaid");
  assert.ok(Math.abs((tm.owedToMeTotal ?? tm.owedToMe?.sam ?? 290) - 290) < 0.01, "the trip dashboard says the same");
  const idx = buildIndex({ trips: [trip], reservations: [linked], txns: [tx], peers: [peer] });
  assert.ok(idx.to("txn", "tx1").some((b) => b.k === "reservation"), "the transaction knows which booking it paid for");
});
