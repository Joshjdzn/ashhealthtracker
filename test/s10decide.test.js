// Sprint 10 decisions and reflections: the matrix sums your own scores (missing isn't zero), measured and felt are
// kept apart, sensitivity says how much the leader leans on one criterion, lessons are gathered (js/hq/decide.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { matrix, sensitivity, lessonsAcross, moodTimeline } from "../js/hq/decide.js";
import { cleanRecord } from "../js/hq/records.js";

const d = {
  options: ["A", "B", "C"],
  criteria: [{ name: "Time", weight: 5, kind: "objective" }, { name: "Cost", weight: 3, kind: "objective" }, { name: "Feel", weight: 2, kind: "subjective" }],
  scores: [["A", "Time", 5], ["A", "Cost", 3], ["A", "Feel", 4], ["B", "Time", 1], ["B", "Cost", 5], ["B", "Feel", 5], ["C", "Time", 3]].map(([option, criterion, score]) => ({ option, criterion, score })),
};

test("the matrix: weighted averages of your scores; a missing score is left out, not zero; measured and felt apart", () => {
  const m = matrix(d);
  assert.deepEqual(m.options.map((o) => [o.option, o.total, o.missing]), [["A", 4.2, 0], ["B", 3, 0], ["C", 3, 2]], "B: (5×1 + 3×5 + 2×5) / 10; C only scored on Time");
  const a = m.options.find((o) => o.option === "A");
  assert.equal(a.objective, 4.25, "(5×5 + 3×3) / 8"); assert.equal(a.subjective, 4);
  assert.equal(m.leader, "A"); assert.equal(m.tie, false);
  assert.equal(matrix({ options: ["X", "Y"], criteria: [{ name: "Q", weight: 1 }], scores: [{ option: "X", criterion: "Q", score: 3 }, { option: "Y", criterion: "Q", score: 3 }] }).leader, null, "a tie names no leader");
});

test("sensitivity shows whether one criterion carries the result, without recommending anything", () => {
  const s = sensitivity(d);
  assert.deepEqual(s.map((x) => [x.criterion, x.leader, x.changes]), [["Time", "B", true], ["Cost", "A", false], ["Feel", "A", false]]);
  const rec = cleanRecord("decision", { title: "x", criteria: [{ name: "Time", weight: 5, kind: "objective" }], scores: [{ option: "A", criterion: "Time", score: 5 }], deadline: "2027-02-01", sources: ["a"] });
  assert.equal(rec.criteria[0].weight, 5); assert.equal(rec.scores[0].score, 5); assert.equal(rec.deadline, "2027-02-01");
  assert.equal(cleanRecord("decision", { title: "x", scores: [{ option: "A", criterion: "T", score: 9 }] }).scores?.[0]?.score, undefined, "scores stay 1–5");
});

test("lessons from decisions, goals, trips and principles in one list; moods are your words, never scored", () => {
  const l = lessonsAcross({ decisions: [{ id: "d1", title: "Hire", lessons: "Hire slower", reviewOn: "2026-10-01" }], goals: [{ id: "g1", title: "Run", lessons: "Rest days matter", completedOn: "2026-11-01" }], trips: [{ id: "t1", name: "Ski", lessons: "Book lessons early", end: "2026-02-10" }], principles: [{ id: "p1", kind: "lesson", text: "Sleep on it", date: "2026-12-01" }, { id: "p2", kind: "value", text: "Family" }] });
  assert.deepEqual(l.map((x) => x.kind), ["principle", "goal", "decision", "trip"]);
  assert.ok(!l.some((x) => x.text === "Family"), "values aren't lessons");
  const moods = moodTimeline([{ date: "2026-12-30", mood: "steady" }, { date: "2026-12-31", mood: "tired", draft: true }, { date: "2026-10-01", mood: "old" }], "2026-12-01", "2027-01-01");
  assert.deepEqual(moods, [{ date: "2026-12-30", mood: "steady" }], "drafts and entries outside the window are left out");
  assert.equal(cleanRecord("principle", { kind: "boundary", text: "No email after 8" }).kind, "boundary");
});
