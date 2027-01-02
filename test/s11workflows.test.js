// Sprint 11 §39: end-to-end workflows A–F through the real server (records saved over the items API, exactly as the
// page does) and the same shared logic the pages draw from. Workflow G (offline capture: close, reopen, reconnect,
// conflicts) needs a browser and is checked with Playwright (DEVELOPMENT_PROGRESS.md, D4).
// Synthetic data only; no outside service is contacted (the ecosystem peer is a mock, labelled as such).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { mockPeer, mockNetwork } from "../server/ecomock.mjs";
import { addDays } from "../js/hq/recur.js";
import { tripCosts, packProgress } from "../js/hq/travel.js";
import { SOP_TEMPLATES, startRun, runState, tickStep } from "../js/hq/sops.js";
import { outboundItems } from "../js/hq/ecosystem.js";
import { activityItems, relatedTo } from "../js/hq/activity.js";
import { parseCSV, guessMapping, toTxns, markDuplicates } from "../js/hq/csv.js";
import { reportSummary, reportCSV } from "../js/hq/analytics.js";
import { caseState, refundMatches } from "../js/hq/lifeadmin.js";
import { coordinate } from "../js/hq/orchestrator.js";
import { linksOf } from "../js/hq/links.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const T = "2027-03-01";
let dir, server, base, store, spq;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-s11wf-"));
  store = await openStore({ file: join(dir, "data.json") });
  spq = mockPeer("specular-hq");
  server = await createApp({ store, root, password: "", secret: "w".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false, ecosystemFetch: mockNetwork(spq) });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { await server.shutdown(); await rm(dir, { recursive: true, force: true }); });
const put = async (kind, rec) => { const r = await fetch(`${base}/api/items/${kind}/${rec.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(rec) }); const b = await r.json(); assert.equal(r.status, 200, `${kind} ${rec.id}: ${JSON.stringify(b)}`); return b.item; };
const all = (kind) => store.listItems(kind).then((l) => l.filter((x) => !x.archived));

test("A · international trip: trip, bookings on the calendar, prep procedure, packing, shared costs, work availability, timeline, memories", async () => {
  await put("person", { id: "pA", name: "Priya Shah" });
  const trip = await put("trip", { id: "trA", name: "Lisbon & Sintra", start: addDays(T, 10), end: addDays(T, 15), status: "booked", currency: "EUR", with: ["pA"], packing: [{ text: "Passport", done: true }, { text: "Adapter", done: false }] });
  await put("reservation", { id: "rA1", tripId: "trA", type: "flight", name: "Flight to Lisbon", start: `${addDays(T, 10)}T07:30`, status: "confirmed", actual: 400, currency: "EUR", travelers: ["me", "pA"] });
  await put("expense", { id: "xA1", tripId: "trA", title: "Dinner in Alfama", date: addDays(T, 11), amount: 90, currency: "EUR", paidBy: "me", split: { mode: "equal", among: ["me", "pA"] } });
  // the prep procedure runs against the trip's start
  const sop = SOP_TEMPLATES.find((s) => s.category === "travel") || SOP_TEMPLATES[0];
  let run = startRun(sop, trip.start, { today: T, link: { k: "trip", id: "trA" } });
  assert.ok(runState(run, T).total > 0);
  run = tickStep(run, run.steps[0].stepId, T);
  assert.equal(runState(run, T).done, 1);
  // packing and the money
  assert.deepEqual([packProgress(trip).done, packProgress(trip).total], [1, 2]);
  const costs = tripCosts(trip, { reservations: await all("reservation"), expenses: await all("expense") });
  assert.ok(costs.total > 0, "bookings and expenses add up to the trip's cost");
  // Specular sees dates only: never where or with whom
  const away = outboundItems("personal.travel", { trips: await all("trip"), today: T });
  assert.ok(away.length >= 1);
  assert.ok(!JSON.stringify(away).match(/Lisbon|Sintra|Priya/), "work availability carries dates only");
  // the timeline links the booking to its trip, and the memory afterwards
  await put("experience", { id: "eA", title: "Sunset at Pena Palace", date: addDays(T, 12), status: "done", tripId: "trA", people: ["pA"], highlight: true });
  const items = activityItems({ trips: await all("trip"), reservations: await all("reservation"), experiences: await all("experience"), people: await all("person") }, { from: addDays(T, 9), to: addDays(T, 16), today: addDays(T, 20), privateOk: true });
  const flight = items.find((x) => x.title === "Flight to Lisbon");
  assert.ok(relatedTo(flight, items).some((x) => x.title === "Lisbon & Sintra"));
  assert.ok(items.some((x) => x.title === "Sunset at Pena Palace" && x.highlight));
  assert.ok(linksOf("experience", (await all("experience"))[0]).some((l) => l.k === "trip" && l.id === "trA"));
});

test("B · financial review: import, duplicates flagged not merged, a report of the month, money left out of a shared copy", async () => {
  const csv = "Date,Description,Amount\n2027-02-03,Fresh Market,-54.20\n2027-02-03,Fresh Market,-54.20\n2027-02-10,Transfer to savings,-500.00\n2027-02-14,Salary,3000.00\n";
  const rows = parseCSV(csv);
  const map = guessMapping(rows[0]);
  const { txns } = toTxns(rows.slice(1), map, { accountId: "acB", importId: "imp1" });
  assert.equal(txns.length, 4);
  assert.ok(markDuplicates(txns, []).every((t) => !t.duplicate), "a first import has nothing to clash with");
  await put("account", { id: "acB", name: "Everyday", type: "checking", currency: "USD" });
  for (const [i, t] of txns.entries()) await put("txn", { ...t, id: `tB${i}` });
  assert.equal((await all("txn")).length, 4, "nothing was merged on its own");
  // the same statement imported again: every line is flagged for you to decide, none is saved or merged by itself
  const again = markDuplicates(toTxns(rows.slice(1), map, { accountId: "acB", importId: "imp2" }).txns, await all("txn"));
  assert.ok(again.every((t) => t.duplicate), "a re-imported statement is recognised line by line");
  assert.equal((await all("txn")).length, 4);
  const lib = { txns: await all("txn"), accounts: await all("account") };
  const input = { lib, cats: [], today: "2027-03-01", now: Date.parse("2027-03-01T12:00:00Z"), src: {}, cur: "USD", curOf: () => "USD" };
  const rows2 = reportSummary(["money.spent"], input, { cur: { a: "2027-02-01", b: "2027-02-28" }, prev: { a: "2027-01-01", b: "2027-01-31" } });
  assert.equal(rows2[0].group, "finance", "money is marked private for shared copies");
  assert.ok(rows2[0].value > 0);
  assert.match(reportCSV(["money.spent"], input, "2027-02-01", "2027-02-05"), /^date,/);
});

test("C · social: a person, a place, an event, a shared expense, a memory and a follow-up, all linked", async () => {
  await put("person", { id: "pC", name: "Sam Rivera", contactEvery: 30 });
  await put("place", { id: "plC", name: "Osteria Nove", category: "restaurant", city: "Oakland", status: "visited", personIds: ["pC"] });
  await put("event", { id: "evC", title: "Dinner with Sam", start: addDays(T, -3), startTime: "19:00", endTime: "21:00" });
  await put("expense", { id: "xC", title: "Dinner at Osteria Nove", date: addDays(T, -3), amount: 80, currency: "USD", paidBy: "me", split: { mode: "equal", among: ["me", "pC"] } });
  await put("interaction", { id: "iC", date: addDays(T, -3), type: "meal", people: ["pC"], place: "Osteria Nove", title: "Dinner" });
  await put("task", { id: "tC", title: "Send Sam the recipe", status: "open", due: addDays(T, 2), links: [{ k: "person", id: "pC" }] });
  assert.ok(linksOf("place", (await all("place")).find((p) => p.id === "plC")).some((l) => l.k === "person" && l.id === "pC"));
  assert.ok(linksOf("task", (await all("task")).find((t) => t.id === "tC")).some((l) => l.id === "pC"));
  const items = activityItems({ events: await all("event"), interactions: await all("interaction"), people: await all("person"), expenses: [] }, { from: addDays(T, -3), to: addDays(T, -3), today: T, privateOk: true });
  assert.ok(items.some((x) => x.src === "people" && x.title === "Dinner"));
  assert.ok(relatedTo(items.find((x) => x.title === "Dinner with Sam"), items).length >= 1, "the event and the moment together share the day");
});

test("D · learning: a goal, sources, flashcards due, study time counted in analytics", async () => {
  await put("goal", { id: "gD", title: "Conversational Spanish", status: "active", horizon: "year", hoursPerWeek: 3 });
  await put("note", { id: "nD1", title: "Ser vs estar", kind: "card", review: true, due: T, body: "Permanent vs temporary" });
  await put("note", { id: "nD2", title: "Podcast: Coffee Break Spanish", kind: "podcast" });
  for (let i = 0; i < 4; i++) await put("study", { id: `sD${i}`, date: addDays(T, -i - 1), minutes: 30, what: "Spanish" });
  const due = (await all("note")).filter((n) => n.review && n.due <= T);
  assert.equal(due.length, 1);
  const input = { lib: { studys: await all("study") }, cats: [], today: T, now: Date.parse(`${T}T12:00:00Z`), src: {}, cur: "USD", curOf: () => "USD" };
  const r = reportSummary(["time.learning"], input, { cur: { a: addDays(T, -7), b: addDays(T, -1) }, prev: null });
  assert.equal(r[0].value, 120, "four 30-minute sessions");
});

test("E · ecosystem: Specular commitments against a trip, shared as busy times only, with the live status honest", async () => {
  spq.emit("business.deadlines", "dE", { title: "Investor update", due: addDays(T, 12) });
  await fetch(`${base}/api/ecosystem/peers/specular-hq`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: "https://specular-hq.mockpeer.dev", receive: { "business.deadlines": true } }) });
  await fetch(`${base}/api/ecosystem/peers/specular-hq/key`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: spq.key }) });
  assert.equal((await (await fetch(`${base}/api/ecosystem/sync`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json()).status, "ok");
  const bridged = await all("bridged");
  const out = coordinate({ today: T, trips: await all("trip"), bridged, events: [], tasks: [] });
  assert.ok(out.some((x) => x.id === "trip-biz:trA" && /during Lisbon/.test(x.title)), "a business deadline during the trip is flagged");
  const v = await (await fetch(`${base}/api/ecosystem/peers/specular-hq/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json();
  assert.equal(v.live, false, "a mock is never reported as a live connection");
  const busy = outboundItems("personal.availability", { events: [{ id: "eE", title: "Therapy", start: addDays(T, 2), startTime: "10:00", endTime: "11:00" }], today: T });
  assert.ok(busy.length && !JSON.stringify(busy).includes("Therapy"), "private titles never leave");
});

test("F · admin: a refund case with a deadline and expected amount, followed up, then reconciled to the bank", async () => {
  await put("admincase", { id: "cF", title: "Refund for returned headphones", kind: "refund", status: "waiting", org: "Sound Shop", amount: 129.99, currency: "USD", submitted: addDays(T, -20), expectedBy: addDays(T, -2), deadline: addDays(T, 10) });
  let c = (await all("admincase")).find((x) => x.id === "cF");
  const st = caseState(c, T);
  assert.equal(st.waitingLong, true, "past the date they promised");
  assert.match(st.next, /said they'd reply/);
  await put("txn", { id: "tF", date: addDays(T, -1), amount: 129.99, merchant: "SOUND SHOP REFUND", kind: "refund" });
  const m = refundMatches(c, await all("txn"));
  assert.ok(m.length && m[0].t.id === "tF", "the refund is found in the transactions, for you to confirm");
  c = await put("admincase", { ...c, status: "resolved", resolvedOn: T, links: [{ k: "txn", id: "tF", rel: "refund" }] });
  assert.equal(caseState(c, T).open, false);
  assert.ok(linksOf("admincase", c).some((l) => l.k === "txn" && l.id === "tF"));
});
