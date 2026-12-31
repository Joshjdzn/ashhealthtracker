// Ash HQ → Lifestyle: home routines, maintenance, supplies, renewals, trips and dates.
import { test } from "node:test";
import assert from "node:assert/strict";
import { choreSummary, maintenanceDue, warrantiesEnding, shoppingList, renewalsSoon, renewDone, tripsView, travelDays, nextAnnual, datesSoon } from "../js/hq/lifestyle.js";
import { KINDS } from "../js/hq/records.js";

const today = "2026-12-29";

test("home tasks: optional and paused ones never count as due; done today is counted", () => {
  const chores = [
    { id: "a", title: "Dishes", recur: { freq: "daily", interval: 1 }, startOn: "2026-12-01", done: ["2026-12-28"] },
    { id: "b", title: "Oven", recur: { freq: "daily", interval: 1 }, startOn: "2026-12-01", optional: true },
    { id: "c", title: "Paused", recur: { freq: "daily", interval: 1 }, startOn: "2026-12-01", paused: true },
    { id: "d", title: "Bed", recur: { freq: "daily", interval: 1 }, startOn: "2026-12-01", done: [today] },
  ];
  const s = choreSummary(chores, today);
  assert.deepEqual(s.due.map((x) => x.c.id), ["a"]);
  assert.equal(s.doneToday, 1);
});

test("a skipped occasion isn't due and isn't counted as missed", () => {
  const c = { id: "w", title: "Bathroom", recur: { freq: "weekly", interval: 1, days: [2] }, startOn: "2026-12-01", skipped: [today] };
  assert.equal(choreSummary([c], today).due.length, 0);
});

test("maintenance is due its interval after it was last done", () => {
  const m = maintenanceDue([{ id: "x", name: "Dishwasher", tasks: [{ id: "t", title: "Filter", everyDays: 30, last: "2026-11-25" }] }], today);
  assert.equal(m[0].next, "2026-12-25");
  assert.equal(m[0].late, 4);
  assert.deepEqual(warrantiesEnding([{ name: "A", warrantyUntil: "2027-01-20" }, { name: "B", warrantyUntil: "2026-12-01" }], today, 60).map((a) => a.name), ["A"]);
});

test("the shopping list: on the list, out, low, or past its usual life", () => {
  const s = shoppingList([
    { name: "Soap", status: "low" }, { name: "Towels", status: "ok", purchased: "2026-11-01", everyDays: 30 },
    { name: "Bags", status: "ok", purchased: "2026-12-20", everyDays: 60 }, { name: "Beans", onList: true }, { name: "Gone", status: "out" },
  ], today);
  assert.deepEqual(s.map((x) => [x.s.name, x.reason]), [["Soap", "running low"], ["Towels", "usually runs out about now"], ["Beans", "on the list"], ["Gone", "out"]]);
});

test("renewals: repeating ones roll forward when done, one-offs close; reminders start their set days before", () => {
  const ins = { title: "Insurance", status: "active", due: "2027-01-10", remindDays: 21, recur: { freq: "yearly", interval: 1 } };
  assert.equal(renewDone(ins, today).due, "2028-01-10");
  assert.equal(renewDone({ title: "Passport", status: "active", due: "2027-01-10" }, today).status, "done");
  const soon = renewalsSoon([ins, { title: "Far", status: "active", due: "2027-09-01", remindDays: 7 }], today, 45);
  assert.deepEqual(soon.map((x) => x.r.title), ["Insurance"]);
});

test("trips: current, next and past; travel days cover booked and planned trips only", () => {
  const trips = [
    { id: "now", name: "Now", start: "2026-12-28", end: "2026-12-30", status: "booked" },
    { id: "next", name: "Next", start: "2027-02-01", end: "2027-02-03", status: "planned" },
    { id: "idea", name: "Idea", start: "2027-05-01", status: "idea" },
    { id: "old", name: "Old", start: "2026-10-01", end: "2026-10-02", status: "done" },
  ];
  const v = tripsView(trips, today);
  assert.equal(v.current.id, "now");
  assert.equal(v.next.id, "now");
  assert.deepEqual(v.past.map((t) => t.id), ["old"]);
  const days = travelDays(trips);
  assert.ok(days.has("2027-02-02"));
  assert.ok(!days.has("2027-05-01"), "an idea isn't travel yet");
});

test("birthdays and anniversaries come round every year; years are counted when the year is known", () => {
  assert.deepEqual(nextAnnual("01-05", today), { date: "2027-01-05", years: null });
  assert.deepEqual(nextAnnual("1990-12-30", today), { date: "2026-12-30", years: 36 });
  const d = datesSoon([{ name: "Sam", birthday: "01-05" }, { name: "Far", birthday: "06-01" }], today, 30);
  assert.deepEqual(d.map((x) => x.p.name), ["Sam"]);
});

test("people, experiences and trips are private kinds", () => {
  assert.equal(KINDS.person.sensitive, "relationships");
  assert.equal(KINDS.experience.sensitive, "relationships");
  assert.equal(KINDS.trip.sensitive, "travel");
});

test("trips: who's coming is a list of people from your People list, optional", async () => {
  const { cleanRecord } = await import("../js/hq/records.js");
  const t = cleanRecord("trip", { name: "Lisbon", with: ["pp_sam", "pp_priya", "", 42, "x".repeat(80)] });
  assert.deepEqual(t.with, ["pp_sam", "pp_priya"], "ids kept, junk dropped");
  assert.equal(cleanRecord("trip", { name: "Solo" }).with, undefined, "nobody is fine");
  const { layoutFor } = await import("../js/hq/forms.js");
  const ctx = { state: { library: { persons: [{ id: "pp_b", name: "Priya" }, { id: "pp_a", name: "Alex", archived: true }, { id: "pp_c", name: "Ben" }] } } };
  const field = layoutFor("trip", ctx).find((f) => f.f === "with");
  assert.equal(field.type, "multi");
  assert.deepEqual(field.opts, [["pp_c", "Ben"], ["pp_b", "Priya"]], "everyone on your list except archived, by name");
});
