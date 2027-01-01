// Sprint 11 §6/§20, life analytics (js/hq/analytics.js): missing days are no data (not zero) unless the metric says why,
// periods and their comparisons (same number of days; unfair comparisons refused), buckets, a side-by-side that never
// claims cause, heatmap and spread, and saved reports cleaned to known metrics.
import { test } from "node:test";
import assert from "node:assert/strict";
import { METRICS, periodsFor, summarize, buckets, compare, sideBySide, heatmap, distribution, cleanReport, daysIn } from "../js/hq/analytics.js";

const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const te = (day, min, category = "strategic") => ({ id: `${day}${category}`, start: `${day}T10:00:00`, end: `${day}T${hhmm(600 + min)}:00`, category }); // local times, whatever the machine's zone
const cats = [{ id: "strategic", group: "work" }, { id: "personal", group: "personal" }, { id: "learning", group: "growth" }];
const lib = {
  timeentrys: [te("2027-01-04", 120), te("2027-01-05", 60), te("2027-01-05", 30, "personal"), te("2026-12-28", 90)],
  tasks: [{ id: "t1", title: "A", status: "done", completedAt: "2027-01-05T15:00:00" }, { id: "t2", title: "B", status: "open" }],
  txns: [{ id: "x1", date: "2027-01-02", amount: -40, kind: "expense" }, { id: "x2", date: "2027-01-06", amount: -10, kind: "expense" }, { id: "x3", date: "2027-01-06", amount: -99, kind: "expense", scope: "business" }, { id: "x4", date: "2027-01-03", amount: 500, kind: "income" }],
  trips: [{ id: "tr", name: "Away", start: "2027-01-06", end: "2027-01-07", status: "booked" }, { id: "ti", name: "Idea", start: "2027-01-01", end: "2027-01-09", status: "idea" }],
  studys: [{ id: "s1", date: "2027-01-04", minutes: 45, what: "Spanish" }],
};
const input = { lib, cats, today: "2027-01-10", now: Date.parse("2027-01-10T12:00:00"), src: { sleepHours: (k) => ({ "2027-01-04": 7.5, "2027-01-05": 6 }[k] ?? null) } };

test("analytics: missing days are no data, not zero, unless the metric says why", () => {
  const t = summarize("time.recorded", input, "2027-01-04", "2027-01-10");
  assert.equal(t.value, 210); assert.equal(t.known, 2); assert.equal(t.byDay["2027-01-06"], null);
  const w = summarize("time.personal", input, "2027-01-04", "2027-01-10");
  assert.equal(w.byDay["2027-01-04"], 0, "a day with other time recorded is 0 personal"); assert.equal(w.byDay["2027-01-08"], null);
  assert.equal(summarize("time.learning", input, "2027-01-04", "2027-01-04").value, 45, "study sessions count as learning");
  const sp = summarize("money.spent", input, "2027-01-01", "2027-01-10");
  assert.equal(sp.byDay["2027-01-01"], null, "before the first transaction there's no data"); assert.equal(sp.byDay["2027-01-04"], 0); assert.equal(sp.value, 50, "business spending kept apart");
  assert.equal(summarize("travel.away", input, "2027-01-01", "2027-01-10").value, 2, "an idea isn't a trip");
  assert.equal(summarize("tasks.done", input, "2027-01-01", "2027-01-10").value, 1);
  const s = summarize("sleep.hours", input, "2027-01-01", "2027-01-10");
  assert.equal(s.value, 6.8, "sleep is an average of logged nights"); assert.equal(s.coverage, 0.2);
  for (const m of Object.values(METRICS)) assert.ok(m.zero && m.label && m.unit, "every metric explains missing days");
});

test("analytics: periods, buckets and comparisons that refuse to be unfair", () => {
  assert.deepEqual(periodsFor("week", "2027-01-06"), { cur: { a: "2027-01-04", b: "2027-01-06", label: "This week", full: "2027-01-10" }, prev: { a: "2027-01-01", b: "2027-01-03", label: "Last week, same days" } });
  const m = periodsFor("month", "2027-03-31");
  assert.deepEqual([m.cur.a, m.cur.b, m.prev.a, m.prev.b], ["2027-03-01", "2027-03-31", "2027-02-01", "2027-02-28"], "a shorter month is compared over its own days");
  const y = periodsFor("year", "2027-01-10", { vs: "year" });
  assert.deepEqual([y.prev.a, y.prev.b], ["2026-01-01", "2026-01-10"]);
  const q = periodsFor("quarter", "2027-05-15"); assert.deepEqual([q.cur.a, q.prev.a], ["2027-04-01", "2027-01-01"]);
  const c = periodsFor("custom", "2027-01-10", { a: "2027-01-01", b: "2027-01-05" }); assert.deepEqual([c.prev.a, c.prev.b], ["2026-12-27", "2026-12-31"]);
  const b = buckets(summarize("time.recorded", input, "2026-12-28", "2027-01-10"), "2026-12-28", "2027-01-10", "week");
  assert.deepEqual(b.list.map((x) => [x.key, x.value, x.known]), [["2026-12-28", 90, 1], ["2027-01-04", 210, 2]]);
  assert.equal(buckets(summarize("time.recorded", input, "2026-01-01", "2026-12-31"), "2026-01-01", "2026-12-31").grain, "month");
  const cmp = compare("time.recorded", input, periodsFor("week", "2027-01-10"));
  assert.equal(cmp.comparable, false); assert.match(cmp.why, /Too few days|no data/);
  const tasks = compare("tasks.done", input, periodsFor("week", "2027-01-10"));
  assert.equal(tasks.comparable, true); assert.equal(tasks.delta, 1); assert.equal(tasks.pct, null, "no percentage against zero");
});

test("analytics: side by side describes, never claims cause, and needs enough days", () => {
  const few = sideBySide("time.recorded", "sleep.hours", input, "2027-01-01", "2027-01-10");
  assert.equal(few.enough, false); assert.match(few.why, /Only 2 days have both/); assert.match(few.note, /doesn't show that one causes the other/);
  const days = daysIn("2027-02-01", "2027-02-20");
  const inp2 = { ...input, today: "2027-03-01", lib: { ...lib, timeentrys: days.map((d, i) => te(d, 60 + i * 10)) }, src: { sleepHours: (k) => (days.includes(k) ? 8 - days.indexOf(k) * 0.1 : null) } };
  const r = sideBySide("time.recorded", "sleep.hours", inp2, "2027-02-01", "2027-02-20");
  assert.equal(r.enough, true); assert.equal(r.n, 20); assert.ok(r.high.y < r.low.y); assert.equal(r.high.days + r.low.days, 20);
});

test("analytics: heatmap, spread and saved reports", () => {
  const s = summarize("time.recorded", input, "2027-01-01", "2027-01-10");
  const hm = heatmap(s, "2027-01-01", "2027-01-10");
  assert.equal(hm.weeks.length, 2); assert.equal(hm.weeks[0][0], null, "Monday before the range is outside"); assert.deepEqual(hm.weeks[1][0], { k: "2027-01-04", v: 120 });
  const d = distribution(s); assert.equal(d.n, 2); assert.equal(d.bins.reduce((a, x) => a + x.n, 0), 2);
  assert.deepEqual(distribution(summarize("sleep.hours", { ...input, src: {} }, "2027-01-01", "2027-01-03")), { bins: [], n: 0 });
  const r = cleanReport({ name: "Mine", metrics: ["sleep.hours", "nope", "sleep.hours", "tasks.done"], kind: "bogus", viz: "heatmap" });
  assert.deepEqual([r.metrics, r.kind, r.viz, r.vs], [["sleep.hours", "tasks.done"], "month", "heatmap", "prev"]);
  assert.equal(cleanReport({ metrics: ["nope"] }), null);
});

// Sprint 11 §20: exports, shared copies and recurring reports
import { reportCSV, reportSummary, shareableMetrics, reportDue, cleanReport as cleanRep, csvCell } from "../js/hq/analytics.js";
test("reports: CSV has one row a day with blanks for no data, share copies leave private figures out, repeats fall due", () => {
  const input = { lib: { tasks: [{ id: "t1", title: "=HYPERLINK(\"x\")", status: "done", doneAt: "2027-01-03T10:00:00Z", done: "2027-01-03" }] }, cats: [], today: "2027-01-05", now: Date.parse("2027-01-05T12:00:00Z"), src: {}, cur: "USD", curOf: () => "USD" };
  const csv = reportCSV(["sleep.hours", "money.spent"], input, "2027-01-01", "2027-01-03").trim().split("\r\n");
  assert.equal(csv[0], "date,Sleep (h),Personal spending (USD)");
  assert.equal(csv.length, 4);
  assert.match(csv[1], /^2027-01-01,,/, "a day with no sleep logged is an empty cell, not 0");
  assert.deepEqual(shareableMetrics(["sleep.hours", "money.spent", "social.moments", "travel.away", "nope"]), ["sleep.hours"]);
  assert.deepEqual(shareableMetrics(["sleep.hours", "money.spent"], true), ["sleep.hours", "money.spent"]);
  const rows = reportSummary(["sleep.hours"], input, { cur: { a: "2027-01-01", b: "2027-01-03" }, prev: { a: "2026-12-29", b: "2026-12-31" } });
  assert.equal(rows[0].value, null);
  assert.equal(rows[0].comparable, false);
  assert.deepEqual(reportDue("weekly", "2027-01-04"), { a: "2026-12-28", b: "2027-01-03" }, "Monday: last week");
  assert.equal(reportDue("weekly", "2027-01-05"), null);
  assert.deepEqual(reportDue("monthly", "2027-03-01"), { a: "2027-02-01", b: "2027-02-28" });
  assert.equal(reportDue("", "2027-03-01"), null);
  assert.equal(cleanRep({ metrics: ["sleep.hours"], every: "hourly" }).every, "");
  assert.equal(cleanRep({ metrics: ["sleep.hours"], every: "monthly" }).every, "monthly");
  assert.equal(csvCell("=SUM(A1)"), "'=SUM(A1)", "a spreadsheet never runs a cell as a formula");
  assert.equal(csvCell(-12.5), "-12.5", "negative numbers stay numbers");
  assert.equal(csvCell('a "b", c'), '"a ""b"", c"');
  assert.equal(csvCell(null), "");
});
