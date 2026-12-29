// Sprint 02, milestone 2: the Setup Center's steps, templates that only add, and suggestions
// that appear only while true and never after you say no.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanHQ, cleanRecord } from "../js/hq/records.js";
import { STEPS, stepState, setupProgress, suggestionFor, repeatedTasks, cadenceOf, goalLinkFor } from "../js/hq/setup.js";
import { TEMPLATES, buildTemplate, templateLines } from "../js/hq/templates.js";
import { routineState } from "../js/hq/recur.js";

const T = "2026-12-29";
const c = (lib = {}, hq = {}, extra = {}) => ({ st: { library: lib, ...extra.st }, hq: cleanHQ(hq), settings: extra.settings || {}, pushOn: false });

test("a step is done from your data or because you confirmed it; skipped steps never count as missing", () => {
  const acct = STEPS.find((s) => s.id === "wealth-accounts");
  assert.equal(stepState(acct, c()).state, "todo");
  assert.equal(stepState(acct, c({ accounts: [{ id: "a1", name: "Checking" }] })).state, "done");
  assert.equal(stepState(acct, c({ accounts: [{ id: "demo_a1", name: "Sample" }] })).state, "todo", "samples never complete a step");
  const hours = STEPS.find((s) => s.id === "time-hours");
  assert.equal(stepState(hours, c({}, { setup: { done: { "time-hours": T } } })).state, "done");
  assert.equal(stepState(hours, c({}, { setup: { skipped: { "time-hours": T } } })).state, "skipped");
  const all = setupProgress(c());
  const skipAll = setupProgress(c({}, { setup: { skipped: Object.fromEntries(STEPS.map((s) => [s.id, T])) } }));
  assert.ok(all.total > 20);
  assert.equal(skipAll.total, 0, "skipped steps leave the count entirely");
  assert.equal(skipAll.next, null);
  const off = setupProgress(c({}, { departments: { wealth: false } }));
  assert.ok(!off.groups.some((g) => g.id === "wealth"), "a switched-off department has no setup");
});

test("setup state is cleaned: bad ids and dates are dropped; snoozes are dates or 'never'", () => {
  const s = cleanHQ({ setup: { done: { "time-hours": T, "bad id!": T, x: "soon" }, hints: { hours: "never", "import:a1": "2027-01-19", y: "later" }, hidden: true } }).setup;
  assert.deepEqual(s.done, { "time-hours": T });
  assert.deepEqual(s.hints, { hours: "never", "import:a1": "2027-01-19" });
  assert.equal(s.hidden, true);
  assert.deepEqual(cleanHQ({}).setup, { done: {}, skipped: {}, templates: {}, hints: {}, hidden: false });
});

test("every template produces valid records, only adds, and never duplicates what's there", () => {
  const hq = cleanHQ({});
  for (const id of Object.keys(TEMPLATES)) {
    const plan = buildTemplate(id, T, hq, {});
    assert.ok(plan.records.length || plan.hq, `${id} adds something`);
    for (const r of plan.records) {
      const rec = cleanRecord(r.kind, r.rec);
      assert.ok(rec, `${id}: ${r.kind} “${r.rec.title}” is a valid record`);
      assert.equal(rec.source, "template");
    }
    assert.ok(templateLines(id, T).length > 0, `${id} has a preview`);
  }
  // already there: not added twice
  const again = buildTemplate("weekly-review", T, hq, { tasks: [{ id: "t", title: "weekly review" }] });
  assert.equal(again.records.length, 0);
  assert.deepEqual(again.skipped, ["Weekly review"]);
  // blocks are added next to yours, never replacing them
  const mine = cleanHQ({ time: { blocks: [{ days: [1], start: "07:00", end: "08:00", label: "Run", kind: "exercise" }] } });
  const wd = buildTemplate("workday", T, mine, {});
  assert.equal(wd.hq.time.blocks.length, 4);
  assert.equal(wd.hq.time.blocks[0].label, "Run");
  assert.equal(buildTemplate("workday", T, cleanHQ(wd.hq), {}).hq, null, "applying twice adds nothing");
  // categories are added, none removed
  const cats = buildTemplate("finance-categories", T, hq, {});
  assert.ok(hq.wealth.spend.every((x) => cats.hq.wealth.spend.includes(x)));
  assert.ok(cats.hq.wealth.spend.includes("Pets"));
});

test("template routines don't all land on the same day, and the weekly review starts on the next Sunday", () => {
  const plan = buildTemplate("cleaning", T, cleanHQ({}), {});
  const due = plan.records.map((r) => routineState({ ...cleanRecord("chore", r.rec), createdAt: `${T}T10:00:00Z` }, T)).filter((s) => s.state === "due" || s.state === "overdue");
  assert.ok(due.length <= 2, `only a couple due on day one, not ${due.length}`);
  const wr = buildTemplate("weekly-review", T, cleanHQ({}), {}).records[0].rec;
  assert.equal(wr.due, "2027-01-03"); // 2026-12-29 is a Tuesday
  const fr = buildTemplate("finance-review", T, cleanHQ({}), {}).records[0].rec;
  assert.equal(fr.due, "2027-01-01");
  const qp = buildTemplate("goal-planning", T, cleanHQ({}), {}).records[0].rec;
  assert.equal(qp.due, "2027-01-01");
});

test("repeated tasks are noticed, with a rhythm read from when they were added", () => {
  const mk = (id, d, extra = {}) => ({ id, title: "Water the plants", createdAt: `${d}T09:00:00Z`, ...extra });
  const tasks = [mk("a", "2026-12-01"), mk("b", "2026-12-08"), mk("c", "2026-12-15"), mk("d", "2026-12-22")];
  const r = repeatedTasks(tasks, T);
  assert.equal(r.length, 1);
  assert.equal(r[0].n, 4);
  assert.deepEqual(r[0].rule, { freq: "weekly", interval: 1 });
  assert.equal(repeatedTasks([...tasks, mk("e", "2026-12-28", { recur: { freq: "weekly" } })], T).length, 0, "once one repeats, no suggestion");
  assert.equal(repeatedTasks(tasks.slice(0, 2), T).length, 0, "twice isn't a pattern");
  assert.deepEqual(cadenceOf(["2026-10-01", "2026-11-01", "2026-12-01"]), { freq: "monthly", interval: 1 });
});

test("goals are matched to the number they could measure themselves by", () => {
  assert.equal(goalLinkFor({ title: "Read 12 books this year", status: "active", measure: "milestones" }).link, "books-done");
  assert.equal(goalLinkFor({ title: "Pay off the credit card", status: "active", measure: "number" }).link, "debt");
  assert.equal(goalLinkFor({ title: "Build an emergency fund", status: "active" }).link, "savings");
  assert.equal(goalLinkFor({ title: "Read more", status: "active", measure: "linked", link: "reading-total" }), null, "already linked");
  assert.equal(goalLinkFor({ title: "Learn Spanish", status: "active" }), null);
});

test("suggestions show on their page only while true, and stay away once dismissed or snoozed", () => {
  const lib = { accounts: [{ id: "a1", name: "Checking", createdAt: `${T}T08:00:00Z` }], txns: [] };
  assert.match(suggestionFor("transactions", c(lib), T).text, /Checking has no transactions/);
  assert.equal(suggestionFor("tasks", c(lib), T), null, "other pages don't show it");
  assert.equal(suggestionFor("accounts", c(lib), T), null, "Accounts lists it under What's missing instead");
  assert.equal(suggestionFor("transactions", c({ ...lib, txns: [{ id: "x", accountId: "a1" }] }), T), null, "gone once it's no longer true");
  assert.equal(suggestionFor("transactions", c(lib, { setup: { hints: { "import:a1": "never" } } }), T), null);
  assert.equal(suggestionFor("transactions", c(lib, { setup: { hints: { "import:a1": "2027-01-19" } } }), T), null, "snoozed");
  assert.ok(suggestionFor("transactions", c(lib, { setup: { hints: { "import:a1": "2026-12-01" } } }), T), "a snooze that has passed lets it back");
  assert.match(suggestionFor("planning", c(), T).text, /default/);
  assert.equal(suggestionFor("planning", c({}, { time: { workStart: "08:00" } }), T), null, "your own hours: nothing to suggest");
  assert.equal(suggestionFor("planning", c({}, { setup: { done: { "time-hours": T } } }), T), null);
  assert.equal(suggestionFor("transactions", { ...c(lib), st: { library: lib, demo: true } }, T), null, "no suggestions about sample data");
});
