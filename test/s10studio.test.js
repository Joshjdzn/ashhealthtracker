// Sprint 10 projects, collections and digital life (js/hq/studio.js): progress from what's recorded, blocked-by,
// a board and a timeline; collection totals per currency with labelled estimates; a digital security checklist where
// unknown is "check", never "fail"; and a detector that refuses passwords, recovery codes and seed phrases.
import { test } from "node:test";
import assert from "node:assert/strict";
import { projectView, board, projectTimeline, milestonesIn, collectionStats, looksSecret, digitalChecklist } from "../js/hq/studio.js";
import { cleanRecord } from "../js/hq/records.js";

test("projects: progress from milestones (or the checklist), spend vs budget, blocked by unfinished dependencies", () => {
  const all = [
    { id: "a", title: "Build a desk", status: "active", start: "2026-12-20", target: "2027-02-15", budget: 300, currency: "USD", milestones: [{ title: "Design", done: true }, { title: "Cut", done: true }, { title: "Finish", due: "2027-02-10" }], costs: [{ date: "2027-01-02", amount: 220 }, { date: "2027-01-05", amount: 95.5 }], dependsOn: ["b"] },
    { id: "b", title: "Clear the garage", status: "planned", checklist: [{ text: "Sort", done: true }, { text: "Donate" }] },
    { id: "c", title: "Learn film photography", status: "idea" },
  ];
  const v = projectView(all[0], all);
  assert.equal(Math.round(v.frac * 100), 67); assert.equal(v.basis, "milestones");
  assert.equal(v.spent, 315.5); assert.equal(v.over, 15.5);
  assert.deepEqual(v.blockedBy, ["Clear the garage"]);
  assert.equal(projectView(all[1], all).basis, "checklist");
  assert.equal(projectView(all[2], all).frac, null, "nothing recorded: no progress number");
  const b = board(all);
  assert.deepEqual([b.active.length, b.planned.length, b.idea.length, b.done.length], [1, 1, 1, 0]);
  const tl = projectTimeline(all, "2027-01-01");
  assert.equal(tl.bars.length, 1); assert.equal(tl.undated.length, 2);
  assert.deepEqual(milestonesIn(all, "2027-02").map((x) => x.m.title), ["Finish"]);
});

test("collections: paid and estimated value per currency, estimates counted and flagged when old", () => {
  const s = collectionStats([
    { name: "Watch A", price: 300, currency: "USD", value: 450, valueSource: "auction results", valueDate: "2026-11-01" },
    { name: "Watch B", price: 1200, currency: "EUR", value: 1100, valueDate: "2024-01-01" },
    { name: "Watch C", price: 90, currency: "USD" },
    { name: "Grail", status: "wishlist", price: 5000, currency: "USD" },
  ], "2027-01-01");
  assert.deepEqual(s.paid, { USD: 390, EUR: 1200 }); assert.deepEqual(s.value, { USD: 450, EUR: 1100 });
  assert.deepEqual([s.owned, s.wishlist, s.valued, s.unvalued, s.stale], [3, 1, 2, 1, 1]);
});

test("a secret is refused: passwords, recovery codes, seed phrases, private keys and random tokens", () => {
  for (const bad of ["password: hunter2", "PIN = 1234", "abandon ability able about above absent absorb abstract absurd abuse access accident", "ABCD1-EFGH2 IJKL3-MNOP4 QRST5-UVWX6 YZAB7-CDEF8", "-----BEGIN OPENSSH PRIVATE KEY-----", "tok_51HxQ9aB2cD3eF4gH5iJ6kL7mN8", "0x4f3edf983ac636a65a842ce7c78d9aa706d3b113bce9c46f30d7d21715b23b1d"]) assert.equal(looksSecret(bad), true, bad); // release-scan: synthetic (invented secrets that must be refused)
  for (const ok of ["Personal email, the one I give to family", "Entry is called 'Bank - joint' in 1Password", "Renews every March; card ending 4242", "https://example.com/account/settings/security-and-login", ""]) assert.equal(looksSecret(ok), false, ok);
});

test("the digital checklist lists what to do and what to check; unknown is never a failure", () => {
  const items = [
    { id: "1", name: "Email", kind: "account", twofa: "app", recovery: "set", secretIn: "password manager" },
    { id: "2", name: "Old forum", kind: "account", twofa: "none", recovery: "missing" },
    { id: "3", name: "Bank", kind: "account", twofa: "sms", secretIn: "password manager" },
    { id: "4", name: "Laptop", kind: "device", backupEvery: 7, lastBackup: "2026-12-01" },
    { id: "5", name: "example.com", kind: "domain", renews: "2027-01-20" },
    { id: "6", name: "Photos", kind: "service" },
  ];
  const c = digitalChecklist(items, "2027-01-01");
  assert.deepEqual(c.filter((x) => x.level === "todo").map((x) => x.id), ["2:2fa", "2:rec", "4:bk", "5:rn"]);
  assert.ok(c.some((x) => x.id === "6:2fa?" && x.level === "check"));
  assert.ok(c.some((x) => x.id === "3:sms" && x.level === "info"));
  assert.ok(!c.some((x) => x.rec.id === "1"), "a well set-up account has nothing to do");
  const rec = cleanRecord("digital", { name: "x", kind: "account", secretIn: "password manager", pmEntry: "Email (personal)" });
  assert.equal(rec.pmEntry, "Email (personal)");
  assert.ok(!("password" in rec), "there is no password field at all");
  assert.equal(cleanRecord("digital", { name: "x", notes: "password: hunter2" }), null, "the server refuses it too (cleanRecord runs on both sides)");
  assert.equal(cleanRecord("digital", { name: "x", legacy: "abandon ability able about above absent absorb abstract absurd abuse access accident" }), null);
});
