// Sprint 11 §7, personal procedures (js/hq/sops.js): seventeen templates; a run dates each step from the anchor,
// marks steps that don't apply, holds steps until their prerequisites are done, counts optional steps apart,
// finishes when the required ones are done; suggestions come from records with a reason and aren't repeated.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SOP_TEMPLATES, startRun, runState, tickStep, suggestSops } from "../js/hq/sops.js";
import { cleanRecord } from "../js/hq/records.js";

const T = "2027-01-01";

test("procedures: the templates are complete and valid records", () => {
  assert.equal(SOP_TEMPLATES.length, 17);
  for (const t of SOP_TEMPLATES) {
    assert.ok(t.steps.length >= 4 || t.id === "domestic-travel", t.id);
    for (const s of t.steps) for (const n of s.needs) assert.ok(t.steps.some((x) => x.id === n), `${t.id}: ${n}`);
    const rec = cleanRecord("sop", { id: "x", title: t.title, category: t.category, anchor: t.anchor, stages: t.stages, steps: t.steps, tpl: t.id });
    assert.ok(rec, `${t.id} is a valid sop record`);
    assert.equal(rec.steps.length, t.steps.length);
  }
});

test("procedures: a run dates steps, marks what doesn't apply, and holds steps until their prerequisites", () => {
  const intl = SOP_TEMPLATES.find((x) => x.id === "intl-travel");
  let run = startRun(intl, "2027-03-01", { today: T });
  assert.equal(run.steps[0].due, "2026-12-31", "60 days before departure");
  assert.equal(run.steps.find((x) => x.title === "Arrange pet care").skipped, true, "no pets: not applicable");
  assert.equal(startRun(intl, "2027-03-01", { today: T, conditions: ["pets"] }).steps.find((x) => x.title === "Arrange pet care").skipped, false);
  let st = runState(run, T);
  assert.equal(st.total, 9, "twelve steps, one not applicable, two optional");
  assert.equal(st.overdue[0].title, "Check passport validity (six months after return)");
  assert.ok(st.blocked.some((x) => x.title.startsWith("Check visa") && x.waits[0].startsWith("Check passport")));
  const refused = tickStep(run, "s2", T);
  assert.match(refused.error, /Waits for: Check passport/);
  run = tickStep(run, "s1", T);
  assert.equal(runState(run, T).done, 1);
  assert.ok(!tickStep(run, "s2", T).error, "now it can be done");
  for (const x of run.steps.filter((y) => !y.skipped && !y.optional)) run = tickStep(run, x.stepId, T);
  assert.equal(run.status, "done");
  assert.equal(run.completed, T);
  run = tickStep(run, "s1", T, false);
  assert.equal(run.status, "active", "unticking reopens it");
  assert.ok(cleanRecord("soprun", { id: "r", ...startRun(intl, "2027-03-01", { today: T }) }), "a run is a valid record");
});

test("procedures: suggestions from trips, appointments, renewals, birthdays and the calendar, not repeated", () => {
  const trips = [{ id: "t1", name: "Athens & Naxos", start: "2027-01-12", destinations: [{ name: "Athens", country: "Greece" }] }, { id: "t2", name: "Tahoe", start: "2027-02-10" }];
  const s = suggestSops({ today: T, trips, appointments: [{ id: "a1", title: "Dentist", date: "2027-01-05" }], renewals: [{ id: "r1", title: "Car insurance", type: "insurance", due: "2027-01-20", status: "active" }], people: [{ id: "p1", name: "Sam", birthday: "01-10", gifts: ["Book"] }] });
  assert.deepEqual(s.map((x) => x.tpl), ["intl-travel", "domestic-travel", "medical-appt", "insurance", "gift"]);
  assert.match(s[0].why, /crosses a border/);
  assert.deepEqual(s[0].link, { k: "trip", id: "t1" });
  const again = suggestSops({ today: T, trips, runs: [{ tpl: "intl-travel", status: "active", links: [{ k: "trip", id: "t1" }] }] });
  assert.ok(!again.some((x) => x.tpl === "intl-travel"), "already running for that trip");
  assert.deepEqual(suggestSops({ today: "2027-01-30" }).map((x) => x.tpl), ["finance-monthly"]);
  assert.deepEqual(suggestSops({ today: "2027-01-03", weekday: 0 }).map((x) => x.tpl), ["weekly-reset"]);
});
