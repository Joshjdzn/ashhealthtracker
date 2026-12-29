// Ash HQ → Mind: journaling (never scored), mindfulness minutes, spaced review, decisions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journalDays, searchJournal, mindfulTotals, dueForReview, reviewed, decisionsToReview } from "../js/hq/mind.js";
import { cleanRecord, KINDS } from "../js/hq/records.js";

test("the journal and decisions are private kinds; a journal entry has no score field", () => {
  assert.equal(KINDS.journal.sensitive, "journal");
  assert.equal(KINDS.decision.sensitive, "private");
  const j = cleanRecord("journal", { date: "2026-12-29", body: "x", score: 9, rating: 3 });
  assert.equal(j.score, undefined);
  assert.equal(j.rating, undefined);
});

test("journal days are a count of days written, not a grade; drafts and archived entries don't count", () => {
  const js = [
    { date: "2026-12-29" }, { date: "2026-12-29" }, { date: "2026-12-27" },
    { date: "2026-12-28", draft: true }, { date: "2026-12-26", archived: true }, { date: "2026-10-01" },
  ];
  assert.equal(journalDays(js, "2026-12-29", 30), 2);
});

test("journal search matches every word across titles, bodies, answers and tags", () => {
  const js = [
    { id: 1, title: "On delegation", body: "Approvals take my week" },
    { id: 2, answers: [{ prompt: "What went well?", answer: "The long run" }], tags: ["health"] },
  ];
  assert.deepEqual(searchJournal(js, "delegation week").map((j) => j.id), [1]);
  assert.deepEqual(searchJournal(js, "run health").map((j) => j.id), [2]);
  assert.equal(searchJournal(js, "").length, 2);
});

test("mindfulness minutes add up sessions in range", () => {
  const s = [{ date: "2026-12-28", minutes: 10 }, { date: "2026-12-29", minutes: 5 }, { date: "2026-12-29", minutes: 7.5 }, { date: "2026-12-20", minutes: 30 }];
  assert.deepEqual(mindfulTotals(s, "2026-12-28", "2026-12-29"), { minutes: 22.5, n: 3, days: 2 });
});

test("spaced review: 1 day, then 3, then growing by ease; forgetting starts again", () => {
  const today = "2026-12-29";
  let n = { review: true };
  n = reviewed(n, "good", today);
  assert.equal(n.interval, 1); assert.equal(n.due, "2026-12-30");
  n = reviewed(n, "good", today);
  assert.equal(n.interval, 3);
  n = reviewed(n, "good", today);
  assert.equal(n.interval, 8, "3 × 2.5, rounded");
  const forgot = reviewed(n, "again", today);
  assert.equal(forgot.interval, 1);
  assert.equal(forgot.reps, 0);
  assert.ok(forgot.ease < n.ease, "harder next time");
  assert.ok(reviewed({}, "easy", today).interval > reviewed({}, "good", today).interval);
  assert.deepEqual(dueForReview([{ id: "a", review: true, due: "2026-12-29" }, { id: "b", review: true, due: "2026-12-30" }, { id: "c", review: false }], today).map((x) => x.id), ["a"]);
});

test("decisions come up for review on their date, and only while open", () => {
  const d = [{ id: 1, status: "open", reviewOn: "2026-12-20" }, { id: 2, status: "open", reviewOn: "2027-02-01" }, { id: 3, status: "reviewed", reviewOn: "2026-12-01" }, { id: 4, status: "open" }];
  assert.deepEqual(decisionsToReview(d, "2026-12-29").map((x) => x.id), [1]);
});

test("journal Markdown is rendered safely: formatting only, nothing that loads or runs", async () => {
  const { miniMarkdown, journalTags } = await import("../js/hq/mind.js");
  const html = miniMarkdown("# Today\n**good** and *calm*\n- one\n- two\n> quoted\n<script>alert(1)</script> [link](http://x)");
  assert.match(html, /<h3>Today<\/h3>/);
  assert.match(html, /<strong>good<\/strong>/);
  assert.match(html, /<em>calm<\/em>/);
  assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  assert.match(html, /<blockquote>quoted<\/blockquote>/);
  assert.ok(!html.includes("<script"), "raw HTML is escaped");
  assert.ok(!html.includes("<a "), "no links");
  assert.deepEqual(journalTags([{ tags: ["work", "calm"] }, { tags: ["work"] }]), [["work", 2], ["calm", 1]]);
});

test("journal and meditation reminders are optional, discreet, and skip days already done", async () => {
  const { HQ_RULES } = await import("../server/notify-hq.mjs");
  const { cleanHQ } = await import("../js/hq/records.js");
  const rule = HQ_RULES.find((r) => r.id === "hq.journal");
  const sent = [], cancelled = [];
  const n = { emit: (x) => sent.push(x), cancel: (k) => cancelled.push(k) };
  const hqx = (journals, at = "21:00") => ({ hq: cleanHQ({ mind: { reminder: { journal: at } } }), journals, mindfuls: [] });
  rule.run({ today: "2026-12-29", min: 21 * 60 + 5, hqx: hqx([]) }, n);
  assert.equal(sent.length, 1);
  assert.ok(!/journal entry|wrote/i.test(sent[0].body), "nothing about what was written");
  rule.run({ today: "2026-12-29", min: 20 * 60, hqx: hqx([]) }, n);
  assert.equal(sent.length, 1, "not before the time you chose");
  rule.run({ today: "2026-12-29", min: 22 * 60, hqx: hqx([{ date: "2026-12-29" }]) }, n);
  assert.equal(sent.length, 1, "not on a day you've written");
  assert.equal(cancelled.length, 1);
  rule.run({ today: "2026-12-29", min: 22 * 60, hqx: hqx([], "") }, n);
  assert.equal(sent.length, 1, "off unless you set a time");
});
