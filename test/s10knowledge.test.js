// Sprint 10: Knowledge. Wiki links and backlinks worked out (never stored), unresolved links, search, collections, a
// deterministic graph, practice quizzes from your own cards (no AI), progress by subject from what you recorded.
import { test } from "node:test";
import assert from "node:assert/strict";
import { wikiLinks, backlinks, unresolved, searchNotes, groupsOf, graph, quiz, progressBySubject, studyWeeks, revisit } from "../js/hq/knowledge.js";
import { cleanRecord } from "../js/hq/records.js";

const notes = [
  { id: "n1", title: "Stoicism", kind: "concept", body: "A school of thought. See [[Dichotomy of control]] and [[Marcus Aurelius|Marcus]].", topicId: "t1", tags: ["philosophy"], collection: "Reading" },
  { id: "n2", title: "Dichotomy of control", kind: "card", body: "Focus on what you can control\nmore", review: true, reps: 3, interval: 10, topicId: "t1" },
  { id: "n3", title: "Amor fati", kind: "card", body: "Love your fate", review: true, topicId: "t1", related: ["n1"] },
  { id: "n4", title: "Ser vs estar", kind: "vocabulary", body: "Permanent vs temporary", topicId: "t2", tags: ["spanish"] },
  { id: "n5", title: "Tener", kind: "vocabulary", body: "To have", topicId: "t2" },
  { id: "n6", title: "Old", body: "x", archived: true },
];
const topics = [{ id: "t1", name: "Philosophy", steps: [{ title: "Read Meditations", done: true }, { title: "Write an essay" }], revisitOn: "2027-01-01" }, { id: "t2", name: "Spanish" }];

test("wiki links, backlinks and unresolved titles", () => {
  assert.deepEqual(wikiLinks("a [[X]] b [[Y|why]] [[X]]"), ["X", "Y"]);
  assert.deepEqual(backlinks(notes[1], notes).map((n) => n.id), ["n1"], "Stoicism links to it by title");
  assert.deepEqual(backlinks(notes[0], notes).map((n) => n.id), ["n3"], "Amor fati chose it as related");
  assert.deepEqual(unresolved(notes[0], notes), ["Marcus Aurelius"], "a link to a note that doesn't exist yet");
});

test("search, collections and tags", () => {
  assert.deepEqual(searchNotes(notes, { q: "control" }).map((n) => n.id).sort(), ["n1", "n2"]);
  assert.deepEqual(searchNotes(notes, { kind: "vocabulary" }).map((n) => n.id), ["n4", "n5"]);
  assert.equal(searchNotes(notes, { q: "old" }).length, 0, "archived notes stay out");
  const g = groupsOf(notes);
  assert.deepEqual(g.collections, [{ name: "Reading", n: 1 }]);
  assert.ok(g.tags.some((t) => t.name === "spanish"));
});

test("the graph is deterministic and connects links, related notes and topics", () => {
  const a = graph(notes, topics), b = graph(notes, topics);
  assert.deepEqual(a, b);
  assert.equal(a.nodes.filter((n) => n.kind === "topic").length, 2);
  assert.ok(a.edges.some((e) => e.kind === "link" && [e.a, e.b].sort().join() === "n1,n2"));
  assert.ok(a.edges.some((e) => e.kind === "topic"));
  for (const n of a.nodes) assert.ok(n.x >= 20 && n.x <= 880 && n.y >= 20 && n.y <= 580, "inside the canvas");
  const f = graph(notes, topics, { focus: "n2" });
  assert.equal(f.nodes.find((n) => n.id === "n4").dim, true, "focusing dims what isn't connected");
});

test("quizzes come from your own cards: one right answer among others, same seed same quiz", () => {
  const q = quiz(notes, { seed: 7 });
  assert.ok(q.length >= 3);
  for (const x of q) { assert.ok(x.options.length >= 2); assert.ok(x.answer >= 0); assert.equal(new Set(x.options).size, x.options.length); }
  assert.deepEqual(quiz(notes, { seed: 7 }), q);
  const dc = q.find((x) => x.id === "n2");
  if (dc) assert.equal(dc.options[dc.answer], "Focus on what you can control", "the first line of the card's text");
  assert.equal(quiz([notes[1]], {}).length, 0, "a single card can't make a question");
});

test("progress by subject adds up what you recorded; nothing is graded", () => {
  const studies = [{ date: "2026-12-30", minutes: 40, topicId: "t1" }, { date: "2027-01-03", minutes: 25, topicId: "t1" }, { date: "2027-02-01", minutes: 99, topicId: "t1" }];
  const p = progressBySubject(topics, notes, studies, "2027-01-05");
  const phil = p.find((x) => x.topic.id === "t1");
  assert.equal(phil.minutes, 65, "a future session doesn't count");
  assert.equal(phil.known, 1);
  assert.equal(phil.stepsDone, 1);
  assert.ok(!("score" in phil) && !("grade" in phil));
  const w = studyWeeks(studies, "2027-01-05", 4);
  assert.equal(w.length, 4);
  assert.equal(w.at(-1).minutes, 0, "this week");
  assert.equal(w.at(-2).minutes, 65);
  assert.equal(revisit(topics, notes, "2027-01-05").topics.length, 1);
  // the records keep the new fields
  const n = cleanRecord("note", { title: "Belief", kind: "belief", stance: "I think…", related: ["n1"], confidence: 60, summary: "s", cite: "A book" });
  assert.equal(n.stance, "I think…");
  // a citation is its own field: "source" is every record's provenance and is always one of its set values
  assert.equal(n.cite, "A book");
  assert.equal(n.source, "manual");
  assert.ok(cleanRecord("study", { date: "2027-01-05", minutes: 30, topicId: "t1" }));
});

test("no record kind reuses a field every record already has (source, links, history…)", async () => {
  const { KINDS } = await import("../js/hq/records.js");
  const reserved = ["id", "createdAt", "updatedAt", "archived", "source", "links", "prov", "hist"];
  // holding and bizmetric predate this check; their `source` is listed so a new clash still fails
  const legacy = new Set(["holding.source", "bizmetric.source"]);
  const clashes = [];
  for (const [k, d] of Object.entries(KINDS)) for (const f of Object.keys(d.fields || {})) if (reserved.includes(f) && !legacy.has(`${k}.${f}`)) clashes.push(`${k}.${f}`);
  assert.deepEqual(clashes, []);
});
