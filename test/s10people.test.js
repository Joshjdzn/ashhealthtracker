// Sprint 10: People 3.0 logic. Several relationship types at once (with their own time spans), ages and yearly
// dates, last contact, catch-up offers only where you set a rhythm (never a score), conversation prep with sources
// and dates (facts, notes, suggestions and unknowns kept apart), circles, a map that doesn't rank, shared interests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ageOf, nextYearly, relationsOf, relationLine, lastContact, catchUps, upcomingFor, prepFor, circlesOf, mapLayout, sharedAmong, openItems, giftPlan, edgesOf } from "../js/hq/people.js";
import { cleanRecord } from "../js/hq/records.js";

const today = "2027-01-05";
// an ex who is still one of your best friends: both true now, the partner years in the past
const alex = { id: "p1", name: "Alex Moreno", birthday: "1996-01-20", relations: [{ type: "partner", since: "2019-05-01", until: "2025-06-30" }, { type: "ex", since: "2025-07-01" }, { type: "best friend", since: "2025-09-01" }], circles: ["College"], movies: ["Arrival", "Past Lives"], hobbies: ["Climbing"], questions: [{ id: "q1", text: "How did the audition go?" }, { id: "q2", text: "Old one", done: true }], promises: [{ id: "pr1", text: "Send the hiking photos", due: "2027-01-03" }], updates: [{ text: "Starting a new job in February", on: "2026-12-28" }], contactEvery: 14, gifts: ["Film camera strap"] };
const sam = { id: "p2", name: "Sam Rivera", relations: [{ type: "friend" }], circles: ["College", "Climbing"], hobbies: ["climbing"], ties: [{ person: "p1", rel: "roommates" }] };
const mom = { id: "p3", name: "Mom", birthday: "03-14", relations: [{ type: "family" }], contactEvery: 7 };
const ix = [
  { id: "i1", date: "2026-12-20", type: "meal", people: ["p1"], title: "Dinner at Osteria", place: "Osteria Nove", notes: "Talked about her move" },
  { id: "i2", date: "2027-01-02", type: "call", people: ["p1"] },
  { id: "i3", date: "2026-12-30", type: "call", people: ["p3"] },
  { id: "i4", date: "2027-02-01", type: "meal", people: ["p1"], title: "Future dinner" },
];

test("several relationships at once, each with its own time span; the old single text still works", () => {
  const r = relationsOf(alex, today);
  assert.deepEqual(r.now.map((x) => x.label), ["Best friend", "Ex"]);
  assert.deepEqual(r.past.map((x) => x.label), ["Partner"]);
  assert.equal(relationLine(alex, "2024-01-01"), "Partner", "what was true then");
  assert.equal(relationLine({ relation: "Cousin" }, today), "Cousin");
  // the record keeps them
  const rec = cleanRecord("person", { name: "Alex", relations: alex.relations });
  assert.equal(rec.relations.length, 3);
});

test("ages and yearly dates: year unknown means no age; leap days fall on Feb 28", () => {
  assert.equal(ageOf("1996-01-20", today), 30);
  assert.equal(ageOf("1996-01-05", today), 31);
  assert.equal(ageOf("03-14", today), null);
  assert.equal(nextYearly("01-20", today), "2027-01-20");
  assert.equal(nextYearly("01-04", today), "2028-01-04");
  assert.equal(nextYearly("2000-02-29", "2027-02-01"), "2027-02-28");
  assert.equal(nextYearly("2000-02-29", "2028-02-01"), "2028-02-29");
});

test("last contact uses only the past; catch-up offers only where you set a rhythm, never for everyone", () => {
  const lc = lastContact("p1", ix, today);
  assert.equal(lc.seen.id, "i1", "last in person: the dinner (a future dinner doesn't count)");
  assert.equal(lc.touch.id, "i2");
  const c = catchUps([alex, sam, mom], ix, today);
  assert.deepEqual(c.map((x) => x.p.id), [], "Alex was in touch 3 days ago (rhythm 14); Mom 6 days ago (rhythm 7); Sam has no rhythm");
  const later = catchUps([alex, sam, mom], ix, "2027-01-20");
  assert.deepEqual(later.map((x) => x.p.id), ["p3", "p1"], "Mom (21 days vs 7) before Alex (18 vs 14); Sam never appears");
  assert.match(later[0].text, /Last in touch 3 weeks ago/);
  assert.ok(!later.some((x) => "score" in x || "rank" in x));
});

test("coming up: birthday, overdue promise and plans", () => {
  const up = upcomingFor(alex, today, 30);
  assert.deepEqual(up.map((x) => x.kind), ["promise", "birthday"]);
  assert.equal(up[0].overdue, true);
  assert.equal(up[1].years, 31);
});

test("conversation prep: facts with sources and dates, notes, one labelled suggestion, unknowns said plainly", () => {
  const s = prepFor(alex, { interactions: ix, events: [{ id: "e1", title: "Alex's birthday drinks", start: "2027-01-20" }], trips: [{ id: "t1", name: "Tahoe", start: "2027-02-10", end: "2027-02-12", with: ["p1"] }], me: { interests: ["arrival", "cooking"] }, today });
  const by = Object.fromEntries(s.map((x) => [x.id, x]));
  assert.match(by.last.items[0].text, /Meal: Dinner at Osteria at Osteria Nove/);
  assert.equal(by.last.items[0].date, "2026-12-20");
  assert.equal(by.last.items[0].source, "Your timeline");
  assert.equal(by.updates.items[0].text, "Starting a new job in February");
  assert.deepEqual(by.ask.items.map((x) => x.text), ["How did the audition go?"], "answered questions are left out");
  assert.equal(by.promises.items[0].overdue, true);
  assert.ok(by.coming.items.some((x) => x.source === "Your calendar") && by.coming.items.some((x) => x.source === "Travel"));
  assert.deepEqual(by.shared.items.map((x) => x.text), ["Arrival (movies)"], "matched plainly to your own interests");
  assert.equal(by.suggest.items.length, 1);
  assert.equal(by.suggest.items[0].kind, "suggestion");
  for (const sec of s) for (const it of sec.items) assert.ok(["fact", "note", "suggestion", "unknown"].includes(it.kind));
  // someone new: says what isn't known instead of guessing
  const fresh = prepFor({ id: "p9", name: "New person" }, { interactions: [], today });
  assert.equal(fresh[0].items[0].kind, "unknown");
  assert.doesNotMatch(JSON.stringify(s), /personality|score|mood|probably feels/i, "no psychological guesses");
});

test("circles, ties and a map that places people by circle, not closeness", () => {
  const c = circlesOf([alex, sam, mom], today);
  assert.equal(c[0].label, "College");
  assert.equal(c[0].people.length, 2);
  assert.ok(c.some((g) => g.label === "Family"));
  assert.deepEqual(edgesOf([alex, sam, mom]), [{ a: "p2", b: "p1", rel: "roommates", kind: "tie" }]);
  const m = mapLayout([alex, sam, mom], today);
  assert.equal(m.nodes.length, 3);
  const d = (n) => Math.round(Math.hypot(n.x - m.cx, n.y - m.cy));
  assert.equal(new Set(m.nodes.map(d)).size, 1, "everyone on the same ring: distance means nothing");
  assert.deepEqual(mapLayout([alex, sam, mom], today), m, "deterministic");
  const f = mapLayout([alex, sam, mom], today, { circle: "c:climbing" });
  assert.deepEqual(f.nodes.filter((n) => !n.dim).map((n) => n.id), ["p2"], "filtering a circle dims the others");
});

test("shared interests, open follow-ups and gift planning", () => {
  assert.deepEqual(sharedAmong([alex, sam]).map((x) => x.value), ["Climbing"], "matched case-insensitively");
  const o = openItems([alex, sam, mom], today);
  assert.equal(o[0].kind, "promise");
  const g = giftPlan([alex, mom], today);
  assert.equal(g[0].p.id, "p1");
  assert.equal(g[0].next.kind, "birthday");
});

test("interactions are records with people, links and an optional gift", () => {
  const r = cleanRecord("interaction", { date: "2027-01-04", type: "gift", people: ["p1"], gift: { dir: "given", item: "Book", cost: 18 }, tripId: "t1" });
  assert.equal(r.gift.item, "Book");
  assert.equal(cleanRecord("interaction", { type: "call" }), null, "a date is required");
});

test("privacy: boundaries are never searched; the person and interaction kinds stay in the relationships group", async () => {
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(new URL("../server/search.mjs", import.meta.url), "utf8");
  const line = src.split("\n").find((l) => l.trimStart().startsWith("person:"));
  assert.ok(line && !/boundaries/.test(line), "boundaries aren't a searched field");
  const { KINDS, groupOf } = await import("../js/hq/records.js");
  assert.equal(KINDS.person.sensitive, "relationships");
  assert.equal(groupOf("interaction", {}), "relationships", "kept out of off-site copies unless allowed");
});
