// Sprint 10 long-term health records: facts as recorded, never interpreted; reminders only from your own dates;
// a privacy group of their own that never reaches Ask Ash, a linked app, or an off-site copy unless allowed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { healthTimeline, labHistory, labTests, numberOf, screeningsDue, currentMeds, refillsSoon, healthUpcoming } from "../js/hq/medical.js";
import { cleanRecord, cleanHQ, groupOf, SENSITIVE_GROUPS, KINDS } from "../js/hq/records.js";
import { outboundItems, CATEGORIES } from "../js/hq/ecosystem.js";

const MEDICAL = ["provider", "appointment", "labresult", "medication", "vaccination", "medhistory", "screening"];

test("lab values are kept exactly as printed; a number is read only to draw, units are never converted", () => {
  const r = cleanRecord("labresult", { date: "2026-06-01", test: "Vitamin D", value: "<10", unit: "ng/mL", range: "30–100", flag: "L" });
  assert.equal(r.value, "<10"); assert.equal(r.range, "30–100"); assert.equal(r.flag, "L");
  assert.equal(cleanRecord("labresult", { date: "2026-06-01", test: "X" }), null, "a result needs its value");
  assert.equal(numberOf("5,4"), 5.4); assert.equal(numberOf("<10"), null); assert.equal(numberOf("negative"), null);
  const labs = [
    { id: "a", date: "2025-01-01", test: "Vitamin D", value: "27", unit: "ng/mL", range: "30–100", flag: "L" },
    { id: "b", date: "2026-01-01", test: "vitamin d", value: "68", unit: "nmol/L" },
    { id: "c", date: "2026-06-01", test: "Vitamin D", value: "34", unit: "ng/mL", range: "30–100" },
    { id: "d", date: "2026-06-01", test: "A1c", value: "5.2", unit: "%" },
  ];
  const h = labHistory(labs, "Vitamin D");
  assert.deepEqual(h.points.map((p) => [p.id, p.value, p.n]), [["a", "27", 27], ["b", "68", null], ["c", "34", 34]], "a different unit is listed, not drawn");
  assert.deepEqual(h.unitChanges, ["nmol/L"]);
  assert.equal(h.points[0].flag, "L", "only the lab's own flag");
  assert.ok(!JSON.stringify(h).match(/normal|high|low|abnormal/i), "no judgement words are produced");
  assert.deepEqual(labTests(labs).map((x) => [x.test, x.n]), [["Vitamin D", 3], ["A1c", 1]]);
});

test("one timeline, newest first, with medication starts and stops", () => {
  const tl = healthTimeline({
    appointments: [{ id: "ap", date: "2026-03-01", reason: "Checkup", status: "done" }],
    labresults: [{ id: "lr", date: "2026-03-02", test: "A1c", value: "5.2", unit: "%" }],
    medications: [{ id: "m", name: "Tablet", start: "2025-01-01", end: "2026-02-01" }],
    medhistorys: [{ id: "h", kind: "allergy", title: "Pollen" }],
  });
  assert.deepEqual(tl.map((x) => x.title), ["A1c", "Checkup", "Stopped Tablet", "Started Tablet", "Pollen"]);
  assert.equal(tl.at(-1).date, null, "undated entries go last");
});

test("reminders come only from dates you entered; nothing is recommended", () => {
  const s = screeningsDue([{ id: "a", title: "Dental", everyMonths: 6, last: "2026-06-15" }, { id: "b", title: "Eyes", everyMonths: 24, last: "2026-01-31" }, { id: "c", title: "New", everyMonths: 12 }, { id: "d", title: "Paused", everyMonths: 1, last: "2020-01-01", paused: true }], "2027-01-01");
  assert.deepEqual(s.map((x) => [x.rec.id, x.due, x.state]), [["a", "2026-12-15", "overdue"], ["b", "2028-01-31", "later"], ["c", null, "unknown"]]);
  const meds = [{ id: "m1", name: "B", status: "active", start: "2026-01-01", refillOn: "2027-01-05" }, { id: "m2", name: "A", kind: "supplement", start: "2026-01-01" }, { id: "m3", name: "Old", end: "2026-05-01" }, { id: "m4", name: "Later", start: "2027-03-01" }];
  assert.deepEqual(currentMeds(meds, "2027-01-01").map((m) => m.id), ["m1", "m2"], "medications before supplements; ended and future ones left out");
  assert.deepEqual(refillsSoon(meds, "2027-01-01").map((x) => [x.rec.id, x.days]), [["m1", 4]]);
  const up = healthUpcoming({ appointments: [{ id: "a1", date: "2027-01-10", time: "09:00", reason: "Checkup", status: "planned", followUp: "2027-02-01" }, { id: "a2", date: "2027-01-05", status: "cancelled" }], vaccinations: [{ id: "v", name: "Td", date: "2016-01-01", nextDue: "2026-12-01" }] }, "2027-01-01");
  assert.deepEqual(up.map((x) => [x.kind, x.date]), [["vaccination", "2026-12-01"], ["appointment", "2027-01-10"], ["followup", "2027-02-01"]]);
  assert.equal(up[0].overdue, true);
});

test("medical records are their own privacy group: not off-site by default, never to Ask Ash or a linked app", () => {
  assert.ok(SENSITIVE_GROUPS.medical);
  for (const k of MEDICAL) { assert.equal(KINDS[k].sensitive, "medical", k); assert.equal(groupOf(k, {}), "medical"); }
  assert.notEqual(cleanHQ({}).privacy.offsite.medical, true, "off-site copies leave them out unless allowed");
  // Ask Ash only sees kinds mapped to a category the owner allowed: none of these are mapped
  const src = readFileSync(new URL("../server/assistant.mjs", import.meta.url), "utf8");
  const kindCat = src.match(/const KIND_CAT = \{([^}]*)\}/)[1];
  for (const k of MEDICAL) assert.ok(!new RegExp(`\\b${k}:`).test(kindCat), `${k} must not reach Ask Ash`);
  // a linked app only gets free/busy from events: an appointment isn't one, so nothing about it leaves
  const appt = { id: "ap", date: "2027-01-10", time: "09:00", reason: "Checkup", providerId: "p1" };
  for (const [cat, c] of Object.entries(CATEGORIES)) {
    if (c.from !== "ash-hq") continue;
    const out = outboundItems(cat, { events: [], trips: [], appointments: [appt], labresults: [{ id: "l", test: "A1c", value: "5.2" }], today: "2027-01-01" });
    assert.ok(!JSON.stringify(out || []).match(/Checkup|A1c|ap\b/), `${cat} must not carry medical records`);
  }
});
