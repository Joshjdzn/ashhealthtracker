// Sprint 08: the automation engine. Proposals come with reasons; trusted changes are limited to safe
// internal fields, applied once, logged and undoable; missing data is never filled with a guess.
import { test } from "node:test";
import assert from "node:assert/strict";
import { categorySuggestions, chargeLinks, tripLinks, duplicatePairs, proposals, planRun, logOps, undoPatches, safeOps, opKey, DETECTORS, SAFE_FIELDS, whileAway } from "../js/hq/autopilot.js";
import { cleanHQ, cleanRecord, KIND_IDS, KINDS } from "../js/hq/records.js";
import { countsAsFlow } from "../js/hq/money.js";
import { cashFlow } from "../js/hq/wealth.js";

const T = "2027-01-15";
const tx = (id, o) => ({ id, date: "2027-01-10", amount: -20, kind: "expense", ...o });

test("a category is suggested only when your own history agrees (twice, three in four)", () => {
  const hist = [tx("h1", { merchant: "Fresh Market", category: "Groceries" }), tx("h2", { merchant: "Fresh Market", category: "Groceries" }), tx("h3", { merchant: "FRESH MARKET", category: "Groceries" }), tx("h4", { merchant: "Fresh Market", category: "Dining" })];
  const out = categorySuggestions([...hist, tx("n1", { merchant: "Fresh Market" })], { today: T });
  assert.equal(out.length, 1); assert.equal(out[0].category, "Groceries"); assert.equal(out[0].n, 3); assert.equal(out[0].total, 4);
  // only one earlier example: nothing
  assert.equal(categorySuggestions([tx("h1", { merchant: "Cafe Uno", category: "Dining" }), tx("n1", { merchant: "Cafe Uno" })], { today: T }).length, 0);
  // split history (2 vs 2): nothing
  assert.equal(categorySuggestions([tx("a", { merchant: "Shop", category: "A" }), tx("b", { merchant: "Shop", category: "A" }), tx("c", { merchant: "Shop", category: "B" }), tx("d", { merchant: "Shop", category: "B" }), tx("n", { merchant: "Shop" })], { today: T }).length, 0);
  // categories filled in from history (by Autopilot or an import) or from the bank don't count (no self-reinforcing)
  assert.equal(categorySuggestions([tx("a", { merchant: "Shop", category: "A", catBy: "history" }), tx("b", { merchant: "Shop", category: "A", catBy: "bank" }), tx("n", { merchant: "Shop" })], { today: T }).length, 0);
  assert.equal(categorySuggestions([tx("a", { merchant: "Shop", category: "A", catBy: "you" }), tx("b", { merchant: "Shop", category: "A", catBy: "rule" }), tx("n", { merchant: "Shop" })], { today: T }).length, 1);
  // old transactions are left alone; transfers are never categorised this way
  assert.equal(categorySuggestions([...hist, tx("old", { merchant: "Fresh Market", date: "2026-06-01" })], { today: T }).length, 0);
  assert.equal(categorySuggestions([...hist, tx("tr", { merchant: "Fresh Market", kind: "transfer" })], { today: T }).length, 0);
});

test("charges link to a bill by a close name and an amount within 20%", () => {
  const bills = [{ id: "b1", name: "Music Plus", amount: 10.99, status: "active" }, { id: "b2", name: "Gym", amount: 50, status: "cancelled" }];
  const txns = [tx("t1", { merchant: "MUSIC PLUS*SUB", amount: -10.99 }), tx("t2", { merchant: "Music Plus", amount: -30 }), tx("t3", { merchant: "Gym", amount: -50 }), tx("t4", { merchant: "Music Plus", amount: -10.99, billId: "b1" })];
  const out = chargeLinks(txns, bills, { today: T });
  assert.deepEqual(out.map((x) => [x.t.id, x.b.id]), [["t1", "b1"]]);
});

test("spending during a trip links to it only with a clear reason", () => {
  const trips = [{ id: "tr", name: "Lisbon", start: "2027-01-05", end: "2027-01-12", currency: "EUR", status: "booked" }];
  const txns = [tx("a", { merchant: "Tasca", origCurrency: "EUR" }), tx("b", { merchant: "Grocer" }), tx("c", { merchant: "Airline", category: "Travel" }), tx("d", { merchant: "Tasca", origCurrency: "EUR", date: "2027-01-20" })];
  assert.deepEqual(tripLinks(txns, trips, { home: "USD", today: T }).map((x) => x.t.id), ["a", "c"]);
  // a trip still in the future links nothing
  assert.equal(tripLinks(txns, [{ ...trips[0], start: "2027-02-01", end: "2027-02-05" }], { home: "USD", today: T }).length, 0);
});

test("possible duplicates: same account, amount and merchant within a day; 'both real' is remembered", () => {
  const txns = [tx("a", { accountId: "x", merchant: "Shop" }), tx("b", { accountId: "x", merchant: "Shop", date: "2027-01-11" }), tx("c", { accountId: "y", merchant: "Shop" }), tx("d", { accountId: "x", merchant: "Shop", date: "2027-01-14" })];
  assert.deepEqual(duplicatePairs(txns, { today: T }).map(([p, q]) => `${p.id}~${q.id}`), ["a~b"]);
  assert.equal(duplicatePairs(txns, { today: T, dismissed: new Set(["a~b"]) }).length, 0);
});

test("ops can only change safe internal fields", () => {
  assert.deepEqual(Object.keys(SAFE_FIELDS), ["txn"]);
  const ok = { kind: "txn", id: "t1", set: { category: "Groceries", catBy: "history" } };
  assert.equal(safeOps([ok]).length, 1);
  for (const bad of [{ kind: "txn", id: "t1", set: { amount: 0 } }, { kind: "txn", id: "t1", set: { date: "2027-01-01" } }, { kind: "bill", id: "b", set: { status: "cancelled" } },
    { kind: "txn", id: "t1", set: { category: { x: 1 } } }, { kind: "txn", id: 5, set: { category: "A" } }, { kind: "txn", id: "t1", set: {} }, { kind: "peer", id: "p", set: { amount: 100 } }]) assert.equal(safeOps([bad]).length, 0, JSON.stringify(bad));
});

test("trusted runs: only detectors you trust, only trustable ones, never an op applied before (even undone)", () => {
  const hist = [tx("h1", { merchant: "Fresh Market", category: "Groceries" }), tx("h2", { merchant: "Fresh Market", category: "Groceries" })];
  const props = proposals({ lists: { txn: [...hist, tx("n1", { merchant: "Fresh Market" }), tx("n2", { merchant: "Fresh Market" })] }, today: T });
  const cat = props.find((p) => p.det === "categorize");
  assert.equal(cat.ops.length, 2);
  assert.equal(planRun(props, { trust: {} }).length, 0, "off until you choose");
  assert.equal(planRun(props, { trust: { categorize: true } }).length, 2);
  const once = new Set([opKey("categorize", cat.ops[0])]);
  assert.equal(planRun(props, { trust: { categorize: true }, applied: once }).length, 1, "an applied (or undone) op isn't applied again");
  // a detector that isn't trustable never runs, whatever the settings say
  assert.equal(planRun([{ det: "dupes", ops: [{ kind: "txn", id: "a", set: { dupOf: "b" } }] }], { trust: { dupes: true } }).length, 0);
  assert.deepEqual(Object.entries(DETECTORS).filter(([, d]) => d.trustable).map(([k]) => k).sort(), ["categorize", "subcharge", "tripexp"]);
});

test("proposals that involve people, money or outside services carry no ops", () => {
  const props = proposals({ today: T, lists: {
    txn: [tx("a", { accountId: "x", merchant: "Shop" }), tx("b", { accountId: "x", merchant: "Shop", date: "2027-01-11" })],
    bill: [{ id: "b1", name: "FilmBox", trialEnds: "2027-01-18", status: "active" }],
    person: [{ id: "p1", name: "Sam" }],
    expense: [{ id: "e1", title: "Dinner", actual: 90, currency: "USD", paidBy: "me", split: { mode: "equal", among: ["me", "p1"] } }],
  } });
  const dets = new Set(props.map((p) => p.det));
  for (const d of ["dupes", "renewal", "reimburse"]) assert.ok(dets.has(d), d);
  for (const p of props.filter((x) => !DETECTORS[x.det].trustable)) assert.ok(!p.ops?.length, `${p.det} has no ops`);
  const r = props.find((p) => p.det === "reimburse");
  assert.match(r.why, /Nothing is sent/);
  assert.equal(r.primary.act, "peer-new");
});

test("a log keeps what each field was; undo puts back only what Autopilot still holds", () => {
  const recs = { t1: { id: "t1", category: undefined }, t2: { id: "t2", category: "Dining" } };
  const by = (k, id) => recs[id];
  const entries = [{ det: "categorize", key: "k1", op: { kind: "txn", id: "t1", set: { category: "Groceries" } } }, { det: "categorize", key: "k2", op: { kind: "txn", id: "t2", set: { category: "Dining" } } }];
  const ops = logOps(entries, by);
  assert.deepEqual(ops, [{ kind: "txn", id: "t1", field: "category", from: "", to: "Groceries", key: "k1", det: "categorize" }], "no entry for a field already at its value");
  recs.t1.category = "Groceries";
  assert.deepEqual(undoPatches(ops, by), [{ kind: "txn", id: "t1", patch: { category: undefined } }]);
  recs.t1.category = "Household"; // you changed it since: undo leaves it alone
  assert.deepEqual(undoPatches(ops, by), []);
});

test("the history kind is private and backed up; trust settings accept only trustable detectors", () => {
  assert.ok(KIND_IDS.includes("autolog"));
  assert.equal(KINDS.autolog.sensitive, "finance");
  const r = cleanRecord("autolog", { at: "2027-01-15T10:00:00Z", det: "categorize", ops: [{ kind: "txn", id: "t1", field: "category", from: "", to: "Groceries", key: "k" }] });
  assert.equal(r.ops.length, 1);
  assert.deepEqual(cleanHQ({ autopilot: { trust: { categorize: true, dupes: true, reimburse: true, subcharge: "yes" } } }).autopilot, { trust: { categorize: true }, levels: {} });
  assert.deepEqual(cleanHQ({}).autopilot, { trust: {}, levels: {} }, "Sprint 09 adds levels, empty by default: nothing acts by itself");
});

test("the values Autopilot writes survive the record schema", () => {
  const r = cleanRecord("txn", { id: "t1", date: "2027-01-10", amount: -5, kind: "expense", merchant: "Shop", category: "Groceries", catBy: "history", billId: "b1", tripId: "tr", dupOf: "t0" });
  assert.equal(r.catBy, "history"); assert.equal(r.billId, "b1"); assert.equal(r.tripId, "tr"); assert.equal(r.dupOf, "t0");
});

test("a transaction marked as a copy is kept but not counted twice", () => {
  const a = tx("a", { amount: -40, category: "Groceries" }), b = tx("b", { amount: -40, category: "Groceries", dupOf: "a" });
  assert.equal(countsAsFlow(b), false);
  const f = cashFlow([a, b], "2027-01-01", "2027-01-31");
  assert.equal(f.spending, 40);
});

test("while you're away: bills without autopay, open tasks and one-off appointments during an upcoming trip", () => {
  const trip = { id: "tr1", name: "Lisbon", destination: "Lisbon", start: "2027-01-10", end: "2027-01-17", status: "booked" };
  const L = {
    trip: [trip],
    bill: [
      { id: "b1", name: "Rent", due: "2026-12-15", recur: { freq: "monthly" }, status: "active" }, // falls on Jan 15
      { id: "b2", name: "Phone", due: "2027-01-12", status: "active", autopay: true }, // autopay: nothing to do
      { id: "b3", name: "Gym", due: "2027-01-11", status: "paused" },
    ],
    task: [
      { id: "t1", title: "Renew parking permit", due: "2027-01-13", status: "open" },
      { id: "t2", title: "Pack", due: "2027-01-12", status: "open", tripId: "tr1" }, // the trip's own
      { id: "t3", title: "Done already", due: "2027-01-12", status: "done" },
      { id: "t4", title: "An idea", due: "2027-01-12", status: "open", type: "idea" },
    ],
    event: [
      { id: "e1", title: "Dentist", start: "2027-01-14", startTime: "10:00", status: "confirmed" },
      { id: "e2", title: "Weekly sync", start: "2027-01-05", startTime: "09:00", recur: { freq: "weekly" } }, // repeating: left out
      { id: "e3", title: "Dinner in Lisbon", start: "2027-01-11", startTime: "20:00" }, // part of the trip
      { id: "e4", title: "Cancelled call", start: "2027-01-12", startTime: "09:00", status: "cancelled" },
      { id: "e5", title: "Holiday", start: "2027-01-12", allDay: true },
    ],
  };
  const hits = whileAway(trip, L);
  assert.deepEqual(hits.map((h) => h.text), ["Renew parking permit", "Dentist", "Rent due"]);
  const p = proposals({ lists: L, today: "2027-01-04", date: (k) => k }).find((x) => x.det === "away");
  assert.ok(p, "a proposal for the trip");
  assert.equal(p.ops, undefined, "it only proposes: nothing to apply");
  assert.match(p.title, /3 things land while you're away on Lisbon/);
  assert.equal(p.when, "soon");
  assert.equal(DETECTORS.away.trustable, false);
  // too far ahead, cancelled, or already started: no proposal
  assert.ok(!proposals({ lists: L, today: "2026-12-01", date: (k) => k }).some((x) => x.det === "away"));
  assert.ok(!proposals({ lists: { ...L, trip: [{ ...trip, status: "cancelled" }] }, today: "2027-01-04" }).some((x) => x.det === "away"));
  assert.ok(!proposals({ lists: L, today: "2027-01-10" }).some((x) => x.det === "away"));
});
