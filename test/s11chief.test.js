// Sprint 11 §5, the chief of staff (js/hq/chiefofstaff.js) and its delivery (server/notify-hq.mjs hq.briefing):
// sections only when there's something to say; delivered briefings are discreet counts, off until switched on,
// and at the time chosen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chiefSections, briefNotice } from "../js/hq/chiefofstaff.js";
import { HQ_RULES } from "../server/notify-hq.mjs";
import { cleanHQ } from "../js/hq/records.js";

const T = "2027-01-04";
const hqTime = { workDays: [1, 2, 3, 4, 5], workStart: "09:00", workEnd: "17:00" };

test("chief of staff: attention, free time and people, only when there's something to say", () => {
  const d = { today: T, nowMin: 8 * 60, hqTime, events: [{ id: "a", title: "Lunch", start: T, startTime: "12:00", endTime: "13:00" }, { id: "b", title: "Review", start: T, startTime: "12:30", endTime: "13:30" }],
    people: [{ id: "p", name: "Sam Rivera", promises: [{ text: "Send the itinerary", due: "2027-01-05" }] }] };
  const s = chiefSections("morning", d);
  assert.deepEqual(s.map((x) => x.id), ["attention", "free", "people"]);
  assert.match(s[0].items[0].text, /overlap/);
  assert.match(s[1].items[0].text, /h of work time/);
  assert.equal(s[2].items[0].text, "Sam: Send the itinerary");
  assert.deepEqual(chiefSections("week", { today: T, hqTime }).map((x) => x.id), [], "nothing to say: nothing shown");
  const away = chiefSections("morning", { today: T, hqTime, trips: [{ name: "Away", start: T, end: "2027-01-06" }] });
  assert.match(away.find((x) => x.id === "free").items[0].text, /away/);
});

test("chief of staff: delivered briefings are counts only, and the evening one stays quiet when tomorrow is empty", () => {
  const data = { today: T, events: [{ title: "Therapy with Dr X", start: T, startTime: "10:00" }, { title: "Secret", start: T, startTime: "15:00" }], tasks: [{ title: "Pay Kevin back $400", status: "open", due: T }], bills: [{ name: "Rent", amount: 1650, status: "active", due: "2027-01-05" }] };
  const m = briefNotice("morning", data);
  assert.equal(m.title, "Your morning briefing");
  assert.equal(m.body, "2 events · 1 task due · 1 bill due soon");
  assert.ok(!/Therapy|Secret|Kevin|400|Rent|1650/.test(JSON.stringify(m)), "nothing named, no amounts");
  assert.equal(briefNotice("evening", { today: T }), null);
  assert.match(briefNotice("week", { today: T }).body, /quiet week/);
});

test("chief of staff: the server rule sends nothing until switched on, then once at the chosen time", () => {
  const rule = HQ_RULES.find((r) => r.id === "hq.briefing");
  const run = (hq, min, weekday = 1) => { const out = []; rule.run({ today: T, min, local: { weekday }, hqx: { hq: cleanHQ(hq), events: [], tasks: [], bills: [], trips: [] } }, { emit: (x) => out.push(x), cancel: () => {} }); return out; };
  assert.deepEqual(run({}, 8 * 60), [], "off by default");
  const on = { briefing: { deliver: { morning: true, weekly: true }, morningAt: "07:30", weeklyDay: 0, weeklyAt: "17:00" } };
  assert.equal(run(on, 7 * 60).length, 0, "not before its time");
  const at = run(on, 7 * 60 + 45);
  assert.equal(at.length, 1);
  assert.equal(at[0].key, `hq:brief:m:${T}`);
  assert.equal(at[0].priority, "info");
  assert.equal(run(on, 17 * 60 + 5, 0).filter((x) => x.key.startsWith("hq:brief:w")).length, 1, "weekly on its day");
  assert.equal(run(on, 17 * 60 + 5, 3).filter((x) => x.key.startsWith("hq:brief:w")).length, 0);
});
