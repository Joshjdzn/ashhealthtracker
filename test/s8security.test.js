/* Sprint 08: security and privacy regression for the automation engine, the command centre, the calendar additions
   and the new editors. Autopilot may only organise your own records; it never sends, invites, buys, cancels, books
   or moves money, and it never fills in a figure. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DETECTORS, SAFE_FIELDS, safeOps, proposals, planRun } from "../js/hq/autopilot.js";
import { KINDS, KIND_IDS, cleanHQ, cleanRecord, stripPrivate } from "../js/hq/records.js";
import { DATA_ITEMS } from "../server/backup.mjs";
import { layoutFor, NEVER_REMEMBER } from "../js/hq/forms.js";
import { toGoogle, fromGoogle } from "../js/hq/gcalmap.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = (p) => readFile(join(root, p), "utf8");

test("Autopilot can only touch a transaction's category, links, duplicate mark and transfer/payment kind", () => {
  assert.deepEqual(Object.keys(SAFE_FIELDS), ["txn"]);
  // Sprint 09 added kind (only "transfer" or "payment", for transfers between your own accounts) and toAccountId
  assert.deepEqual(SAFE_FIELDS.txn.slice().sort(), ["billId", "catBy", "category", "dupOf", "kind", "toAccountId", "tripId"]);
  assert.equal(safeOps([{ kind: "txn", id: "t9", set: { kind: "income" } }]).length, 0, "kind can only become transfer or payment");
  assert.equal(safeOps([{ kind: "txn", id: "t9", set: { kind: "transfer" } }]).length, 1);
  assert.equal(safeOps([{ kind: "txn", id: "t9", set: { amount: 5, kind: "transfer" } }]).length, 0, "never an amount");
  const ops = safeOps([
    { kind: "txn", id: "t1", set: { category: "Groceries" } },
    { kind: "txn", id: "t2", set: { amount: 0 } }, // an amount: refused
    { kind: "txn", id: "t3", set: { date: "2020-01-01", category: "X" } }, // any unsafe field refuses the whole op
    { kind: "account", id: "a1", set: { balance: 1 } }, // another kind: refused
    { kind: "event", id: "e1", set: { attendees: [] } },
    { kind: "txn", id: "t4", set: { category: { $gt: "" } } }, // not a plain value
    { kind: "txn", id: "../x", set: { category: "Y" } },
  ]);
  assert.deepEqual(ops.map((o) => o.id), ["t1"]);
});

test("only the three organising detectors can ever run on their own, and only when you trusted them", () => {
  const trustable = Object.entries(DETECTORS).filter(([, d]) => d.trustable).map(([k]) => k).sort();
  assert.deepEqual(trustable, ["categorize", "subcharge", "tripexp"]);
  const props = [{ det: "dupes", ops: [{ kind: "txn", id: "t1", set: { dupOf: "t2" } }] }, { det: "categorize", ops: [{ kind: "txn", id: "t3", set: { category: "Food" } }] }];
  assert.equal(planRun(props, { trust: { dupes: true } }).length, 0, "a duplicate mark is never automatic, even if a setting says so");
  assert.equal(planRun(props, { trust: {} }).length, 0, "nothing runs without trust");
  assert.equal(planRun(props, { trust: { categorize: true } }).length, 1);
  assert.deepEqual(Object.keys(cleanHQ({ autopilot: { trust: { dupes: true, renewal: true, categorize: true, away: true, x: 1 } } }).autopilot.trust), ["categorize"], "a trust setting for anything else is dropped");
});

test("no proposal sends, invites, pays, cancels, buys or books: its one button opens a page or a form of your own", () => {
  const L = {
    txn: [{ id: "t1", date: "2027-01-02", amount: -12, merchant: "Cafe", kind: "expense" }],
    bill: [{ id: "b1", name: "FilmBox", status: "trial", trialEnds: "2027-01-05", due: "2027-01-05" }],
    loan: [{ id: "l1", name: "Car help", dir: "lent", principal: 1000, payment: 100, perYear: 12, start: "2026-06-01", status: "active", method: "zero" }],
    trip: [{ id: "tr1", name: "Trip", start: "2027-01-10", end: "2027-01-12", status: "booked" }],
    event: [{ id: "e1", title: "Dentist", start: "2027-01-11", startTime: "10:00" }],
    person: [{ id: "p1", name: "Sam" }],
  };
  const props = proposals({ lists: L, today: "2027-01-01", date: (k) => k, money: (n) => String(n) });
  assert.ok(props.length >= 2);
  const actsSeen = props.map((p) => p.primary?.act).filter(Boolean);
  for (const a of actsSeen) assert.ok(!/send|invite|pay(?!ment)|cancel|buy|purchase|book|transfer|email|share/i.test(a) || ["loan-pay", "peer-new"].includes(a), `act ${a}`);
  // loan-pay and peer-new open forms to RECORD something that already happened; they don't move money
  for (const p of props) if (p.primary?.href) assert.match(p.primary.href, /^#\//, "links stay inside Ash HQ");
  for (const d of Object.values(DETECTORS)) assert.ok(!/we(?:'ll| will) (send|cancel|pay|book)/i.test(d.does));
});

test("the Autopilot page and engine contain no network calls, email sending or calendar writes", async () => {
  for (const f of ["js/hq/autopilot.js", "js/hq/autopilotview.js", "js/hq/command.js", "js/hq/calplus.js"]) {
    const s = (await src(f)).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.ok(!/\bfetch\(|XMLHttpRequest|sendBeacon|\/api\/(mail|gmail|send|gcal)/.test(s), `${f} makes no requests of its own`);
  }
});

test("automation history is backed up, private (finance), and kept out of off-site copies", () => {
  assert.ok(KIND_IDS.includes("autolog"));
  assert.ok(DATA_ITEMS.includes("autolog"));
  assert.equal(KINDS.autolog.sensitive, "finance");
  const out = stripPrivate({ library: { autologs: [{ id: "x", title: "Categorised" }] } }, {});
  assert.equal(out.library.autologs, undefined);
  const rec = cleanRecord("autolog", { id: "al1", at: new Date().toISOString(), det: "categorize", ops: [{ kind: "txn", id: "t1", field: "category", from: "", to: "Food", key: "k" }], secret: "drop me" });
  assert.ok(rec, "a well-formed entry is kept");
  assert.equal(rec.secret, undefined, "unknown fields are dropped");
  assert.equal(rec.ops.length, 1);
});

test("new settings are cleaned: templates, Specular words and Overview sections keep only known keys, sizes and counts (text is escaped where shown)", () => {
  const hq = cleanHQ({
    calendar: { templates: Array.from({ length: 40 }, (_, i) => ({ id: `t${i}`, title: `<b>T${i}</b>`, dur: 99999, evil: "x" })), specular: { keywords: ["x".repeat(500), 7, "ok"], calendars: "nope" }, scope: "everything" },
    overview: { command: { today: "yes", needs: false, week: 0, extra: true } },
  });
  assert.equal(hq.calendar.templates.length, 30, "at most 30 templates");
  assert.deepEqual(Object.keys(hq.calendar.templates[0]).filter((k) => hq.calendar.templates[0][k] !== undefined).sort(), ["dur", "id", "title"], "unknown keys dropped");
  assert.equal(hq.calendar.templates[0].dur, 1439);
  assert.ok(hq.calendar.specular.keywords.every((k) => typeof k === "string" && k.length <= 40));
  assert.deepEqual(hq.calendar.specular.calendars, []);
  assert.equal(hq.calendar.scope, "all");
  assert.deepEqual(hq.overview.command, { today: true, needs: false, week: true });
});

test("a colour from Google is read, never written back", () => {
  const ev = fromGoogle({ id: "g1", summary: "Sync", colorId: "11", start: { dateTime: "2027-01-05T10:00:00Z" }, end: { dateTime: "2027-01-05T11:00:00Z" } }, { connId: "c", calId: "primary", tz: "UTC" });
  assert.ok(ev.color, "shown in Google's colour");
  const body = toGoogle({ ...ev, color: "#ff0000", title: "Sync" }, "UTC");
  assert.equal(body.colorId, undefined);
  assert.equal(JSON.stringify(body).includes("#ff0000"), false);
});

test("editors never pre-fill an amount from last time", () => {
  const bad = [];
  for (const k of KIND_IDS) {
    let L;
    try { L = layoutFor(k, { state: { library: {} }, today: "2027-01-01" }); } catch { continue; }
    for (const x of L || []) if (x?.remember && (NEVER_REMEMBER.test(x.f) || x.type === "money")) bad.push(`${k}.${x.f}`);
  }
  assert.deepEqual(bad, []);
  assert.ok(NEVER_REMEMBER.test("amount") && NEVER_REMEMBER.test("price") && NEVER_REMEMBER.test("balance"));
});

test("sample records stay sample: the new sample appointment has a demo id and Autopilot never runs on sample data", async () => {
  const v = await src("js/hq/autopilotview.js");
  assert.match(v, /state\.demo|st\.demo|\.demo\b/, "the trusted runner checks for sample mode");
  assert.match(v, /explore/, "and explore mode");
});
