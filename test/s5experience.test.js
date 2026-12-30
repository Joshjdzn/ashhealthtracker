// Sprint 05: the experience layer's logic — personal records only when genuinely earned,
// dashboard layouts that clean up after themselves, and the shared reservoir.
import { test } from "node:test";
import assert from "node:assert/strict";
import { newRecords } from "../js/liftstats.js";
import { cleanHQ, CC_WIDGETS } from "../js/hq/records.js";
import { reservoir } from "../js/checkpointview.js";

const lift = (exercise, ...sets) => ({ exercise, sets: sets.map(([reps, weight, unit = "lb"]) => ({ reps, weight, unit })) });

test("a personal record needs an earlier session to beat, and has to beat it", () => {
  const days = {
    "2026-12-01": { lifts: [lift("Bench press", [5, 165], [5, 165])] },
    "2026-12-08": { lifts: [lift("Bench press", [5, 175], [4, 175]), lift("Pull-up", [8, 0])] },
  };
  assert.deepEqual(newRecords(days, "2026-12-15", [lift("Bench press", [5, 180], [5, 175])]), [{ exercise: "Bench press", weighted: true, weight: 180, unit: "lb", reps: 5 }]);
  assert.deepEqual(newRecords(days, "2026-12-15", [lift("Bench press", [6, 175])]), [], "matching the best isn't a record");
  assert.deepEqual(newRecords(days, "2026-12-15", [lift("Squat", [5, 225])]), [], "a first session has nothing to beat");
  assert.deepEqual(newRecords(days, "2026-12-15", [lift("pull-up", [10, 0])]).map((r) => [r.weighted, r.reps]), [[false, 10]], "bodyweight: more reps, name matched loosely");
  assert.deepEqual(newRecords(days, "2026-12-05", [lift("Bench press", [5, 170])]), [{ exercise: "Bench press", weighted: true, weight: 170, unit: "lb", reps: 5 }], "an old day is compared only with what came before it");
  assert.deepEqual(newRecords(days, "2026-12-15", [lift("Bench press", [5, 82, "kg"])]).map((r) => r.unit), ["kg"], "82 kg beats 175 lb");
  assert.deepEqual(newRecords(days, "2026-12-15", [lift("Bench press", [5, 79, "kg"])]), [], "79 kg doesn't");
});

test("dashboard layouts keep only known widgets, once each, with a width of 1–4, per screen", () => {
  const hq = cleanHQ({ overview: { layouts: {
    desktop: [{ id: "hydration", w: 2 }, { id: "hydration", w: 1 }, { id: "nope", w: 2 }, { id: "steps", w: 9 }, "goals"],
    mobile: [{ id: "habits", w: 4 }],
  } } });
  assert.deepEqual(hq.overview.layouts.desktop, [{ id: "hydration", w: 2 }, { id: "steps", w: 1 }, { id: "goals", w: 1 }]);
  assert.deepEqual(hq.overview.layouts.mobile, [{ id: "habits", w: 4 }]);
  assert.deepEqual(cleanHQ({}).overview.layouts, { desktop: null, mobile: null }, "nothing saved: the recommended layout");
  assert.ok(CC_WIDGETS.includes("hydration") && CC_WIDGETS.includes("lifemap") && CC_WIDGETS.includes("capture"));
});

test("the reservoir's level is the share of the target, capped; other drinks sit on top of the water", () => {
  const html = reservoir({ current: 1500, target: 3000, drinks: 500, points: [{ amount: 1000 }, { amount: 2000 }, { amount: 3000 }] });
  assert.match(html, /--p:0\.500/);
  assert.match(html, /rv-drink" style="height:16\.7%"/, "a third of the water, of the half that's full");
  assert.equal((html.match(/rv-mark/g) || []).length, 2, "the target itself isn't a tick");
  assert.equal((html.match(/rv-mark on/g) || []).length, 1);
  assert.match(reservoir({ current: 5000, target: 3000 }), /--p:1\.000/, "more than the target looks the same as reaching it");
  assert.match(reservoir({ current: 0, target: 3000 }), /--p:0\.000/);
});

// ── the Life Map ───────────────────────────────────────────────────────────
import { buildMap, layoutMap, pathTo, searchMap, CORE_AREAS } from "../js/hq/lifemap.js";
import { explainProgress } from "../js/hq/goals.js";

const goals = [
  { id: "g1", title: "Run a half marathon", area: "fitness", horizon: "year", status: "active", measure: "milestones", milestones: [{ id: "m1", title: "10 km", done: true }, { id: "m2", title: "15 km" }], related: ["g3"] },
  { id: "g2", title: "Run 3 times a week", area: "fitness", horizon: "quarter", status: "active", parent: "g1", measure: "done" },
  { id: "g3", title: "Save an emergency fund", area: "wealth", horizon: "year", status: "active", measure: "number", startValue: 0, targetValue: 10000, unit: "USD", log: [{ date: "2026-12-01", value: 2500 }], dependsOn: ["g1"] },
  { id: "g4", title: "Old goal", area: "wealth", status: "archived", measure: "done" },
];
const habits = [{ id: "h1", title: "Stretch", area: "health", kind: "check" }, { id: "h2", title: "Long run", goalId: "g1", kind: "check" }];

test("the map holds only real records: areas, goals, subgoals, milestones, habits and their links", () => {
  const m = buildMap({ goals, habits, name: "Ash" });
  assert.equal(m.root.label, "Ash");
  assert.deepEqual(m.root.children.map((id) => id.slice(5)), CORE_AREAS.filter((a) => true).sort((a, b) => ["health", "fitness", "appearance", "mind", "learning", "relationships", "family", "wealth", "business", "time", "travel", "lifestyle", "recreation", "personal", "professional"].indexOf(a) - ["health", "fitness", "appearance", "mind", "learning", "relationships", "family", "wealth", "business", "time", "travel", "lifestyle", "recreation", "personal", "professional"].indexOf(b)), "core areas, in order; no empty extras");
  assert.deepEqual(m.nodes.get("goal:g2").parent, "goal:g1", "a subgoal hangs off its goal");
  assert.deepEqual(m.nodes.get("goal:g1").children, ["ms:g1:m1", "ms:g1:m2", "goal:g2", "habit:h2"]);
  assert.equal(m.nodes.get("habit:h1").parent, "area:health");
  assert.ok(!m.nodes.has("goal:g4"), "archived goals stay off the map");
  assert.equal(m.nodes.get("area:fitness").frac, 0.5, "an area's progress averages its measured goals only (the qualitative one has none)");
  assert.equal(m.nodes.get("area:wealth").frac, 0.25);
  assert.equal(m.nodes.get("area:travel").frac, null, "an empty area has no progress, not zero");
  assert.deepEqual(m.links.map((l) => `${l.kind}:${l.a}>${l.b}`), ["related:goal:g1>goal:g3", "depends:goal:g3>goal:g1"]);
  assert.deepEqual(pathTo(m, "ms:g1:m2"), ["root", "area:fitness", "goal:g1"]);
  assert.deepEqual(searchMap(m, "run").map((n) => n.id), ["goal:g2", "goal:g1", "habit:h2"], "goals first, then by name");
  const q = buildMap({ goals, habits, horizon: "quarter" });
  assert.equal(q.nodes.get("goal:g2").parent, "area:fitness", "filtered to a horizon, a subgoal whose goal isn't shown sits under its area");
  assert.ok(!buildMap({ goals, habits, hidden: ["wealth"] }).nodes.has("goal:g3"), "a hidden area hides its goals");
});

test("the layout is stable: expanding a branch adds nodes without moving the rest", () => {
  const m = buildMap({ goals, habits });
  const a = layoutMap(m, new Set());
  const b = layoutMap(m, new Set(["area:fitness"]));
  const pos = (l, id) => { const n = l.nodes.find((x) => x.id === id); return n && [Math.round(n.x), Math.round(n.y)]; };
  assert.equal(a.nodes.length, 1 + m.root.children.length);
  assert.deepEqual(pos(a, "area:wealth"), pos(b, "area:wealth"));
  assert.ok(pos(b, "goal:g1") && !pos(a, "goal:g1"));
  assert.equal(b.links.length, 0, "a link shows only when both ends are visible");
  const c = layoutMap(m, new Set(["area:fitness", "area:wealth"]));
  assert.equal(c.links.length, 2);
  const g1 = c.nodes.find((n) => n.id === "goal:g1");
  assert.ok(Math.hypot(g1.x, g1.y) > Math.hypot(...pos(c, "area:fitness")), "children sit on the next ring out");
});

test("derived progress explains itself", () => {
  assert.match(explainProgress(goals[0]), /Calculated from milestones: 1 of 2 ticked off \(50%\)/);
  assert.match(explainProgress(goals[1]), /qualitative/);
  assert.match(explainProgress(goals[2]), /Calculated from the numbers you log: 2500 USD on 2026-12-01, from 0 USD toward 10000 USD/);
  assert.match(explainProgress({ measure: "linked", link: "weight", status: "active" }, { linked: () => null }), /nothing recorded yet/);
});

// ── plain words → events, captures → where they belong ────────────────────
import { parseEvent, classifyCapture, eventFromParse, readTime } from "../js/hq/nlparse.js";
const WED = "2026-12-30"; // a Wednesday

test("the four scheduling phrases read exactly, with nothing flagged", () => {
  const r = (t) => { const p = parseEvent(t, WED); return [p.title, p.date, p.startTime, p.endTime, JSON.stringify(p.recur), p.ambiguous.length]; };
  assert.deepEqual(r("Gym tomorrow at 2 PM"), ["Gym", "2026-12-31", "14:00", "15:00", "null", 0]);
  assert.deepEqual(r("Dinner Friday at 7 PM"), ["Dinner", "2027-01-01", "19:00", "20:00", "null", 0]);
  assert.deepEqual(r("Call every Sunday at 11 AM"), ["Call", "2027-01-03", "11:00", "12:00", JSON.stringify({ freq: "weekly", days: [0] }), 0]);
  assert.deepEqual(r("Focus time Wednesday from 10 AM to noon"), ["Focus time", WED, "10:00", "12:00", "null", 0]);
  assert.equal(eventFromParse(parseEvent("Focus time Wednesday from 10 AM to noon", WED)).category, "strategic", "focus time is deep work");
});

test("anything unsure is said, so the page shows its reading before saving", () => {
  assert.match(parseEvent("Lunch with Sam at 1", WED).ambiguous.join(" "), /1 PM assumed: AM or PM\?.*no day given/);
  assert.match(parseEvent("Party tonight", WED).ambiguous.join(" "), /7 PM assumed/);
  assert.equal(parseEvent("Dentist Jan 12 at 9:30am", WED).date, "2027-01-12", "a date that's passed this year means next year");
  assert.equal(parseEvent("Review Wednesday at 9am", WED, { nowMin: 15 * 60 }).date, "2027-01-06", "today's weekday with its time gone is next week");
  assert.deepEqual([parseEvent("Run for 45 min tomorrow at 6am", WED).endTime, parseEvent("Late show Friday 10pm to 1am", WED).endTime], ["06:45", "01:00"]);
  assert.deepEqual(eventFromParse(parseEvent("Late show Friday 10pm to 1am", WED)).end, "2027-01-02", "past midnight: it ends the next day");
  assert.equal(parseEvent("Offsite on 3/14", WED).date, "2027-03-14");
  assert.equal(parseEvent("Holiday party", WED).allDay, true);
  assert.deepEqual([readTime("noon").min, readTime("12am").min, readTime("14:30").meridiem, readTime("25:00")], [720, 0, true, null]);
});

test("a capture is suggested a home, with the reason; a prefix always wins", () => {
  const k = (t) => classifyCapture(t, WED).kind;
  assert.equal(k("buy oat milk"), "shopping");
  assert.deepEqual(classifyCapture("remind me to call mom tomorrow", WED).fields, { title: "Call mom", due: "2026-12-31" });
  assert.equal(k("renew passport"), "admin");
  assert.equal(k("trip to Lisbon in spring"), "trip");
  assert.equal(k("Dinner with Alex Friday 7pm"), "event");
  assert.equal(k("I want to run a half marathon"), "goal");
  assert.equal(k("grateful for a quiet morning"), "journal");
  assert.equal(k("what if we moved the gym days"), "idea");
  assert.equal(k("call the plumber"), "task");
  assert.equal(k("the blue notebook on the shelf"), "note", "no signal: a note");
  assert.equal(k("e: something"), "event");
  assert.equal(k("s: dinner friday 7pm"), "shopping", "the prefix beats the time in it");
  assert.match(classifyCapture("buy oat milk", WED).why, /shopping/);
});

/* ── briefings: unavailable is never zero, and every observation has a basis ── */
import { morningBriefing, eveningReview, weeklyReview } from "../js/hq/briefing.js";
import { monthlyFlow } from "../js/hq/wealthintel.js";

const BD = "2027-01-06"; // a Wednesday
const byId = (secs) => Object.fromEntries(secs.map((s) => [s.id, s]));

test("an empty briefing says what isn't connected instead of showing zeros", () => {
  const m = byId(morningBriefing({ today: BD, nowMin: 8 * 60, hq: {}, days: {}, mail: null }));
  for (const id of ["schedule", "priorities", "mail", "health", "money"]) assert.equal(m[id].status, "unavailable", id);
  assert.ok(!JSON.stringify(m).match(/\b0 steps|\$0\b/), "no invented zeros");
  const e = byId(eveningReview({ today: BD, hq: {}, days: {} }));
  assert.equal(e.activity.status, "unavailable");
  assert.equal(e.done.status, "empty", "nothing done is said gently, not as a failure");
  const w = byId(weeklyReview({ today: BD, hq: {}, days: {} }));
  assert.deepEqual(["time", "habits", "goals", "health", "money"].map((id) => w[id].status), Array(5).fill("unavailable"));
});

test("the morning briefing reads the day's schedule, clashes, priorities and bills", () => {
  const events = [
    { id: "a", title: "Standup", start: BD, startTime: "09:00", endTime: "09:30" },
    { id: "b", title: "Dentist", start: BD, startTime: "09:15", endTime: "10:00" },
    { id: "c", title: "Gone", start: BD, startTime: "11:00", endTime: "12:00", status: "cancelled" },
    { id: "d", title: "Dinner", start: "2027-01-07", startTime: "19:00" },
  ];
  const tasks = [{ id: "t1", title: "Send invoice", status: "open", due: "2027-01-04" }, { id: "t2", title: "Later", status: "open", due: "2027-02-01" }];
  const bills = [{ id: "b1", name: "Rent", status: "active", due: "2027-01-08", amount: 1000 }];
  const m = byId(morningBriefing({ today: BD, nowMin: 7 * 60, events, tasks, bills, hq: {}, days: { "2027-01-05": { steps: 8123, src: { steps: "apple" } } }, mail: null, sleepOf: () => null }));
  assert.deepEqual(m.schedule.items.map((i) => i.text), ["9 AM Standup", "9:15 AM Dentist"], "cancelled events are left out");
  assert.match(m.conflicts.items[0].text, /Standup overlaps Dentist/);
  assert.match(m.soon.items[0].text, /Tomorrow 7 PM: Dinner/);
  assert.equal(m.priorities.items[0].text, "Send invoice");
  assert.equal(m.priorities.items[0].tag, "overdue");
  assert.match(m.priorities.note, /Basis:/);
  assert.equal(m.health.items[0].basis, "Apple Health");
  assert.match(m.money.items[0].text, /Rent: due in 2 days/);
});

test("the weekly review only compares weeks with three days of data on each side", () => {
  const days = {};
  // this week: Mon–Wed counted; last week only two days counted
  for (const [k, s] of [["2027-01-04", 9000], ["2027-01-05", 10000], ["2027-01-06", 11000], ["2026-12-28", 5000], ["2026-12-29", 6000]]) days[k] = { steps: s };
  let w = byId(weeklyReview({ today: BD, hq: {}, days }));
  assert.equal(w.health.status, "unavailable", "two days last week isn't enough to compare");
  days["2026-12-30"] = { steps: 7000 };
  w = byId(weeklyReview({ today: BD, hq: {}, days }));
  assert.match(w.health.items[0].text, /Steps averaged 10,000 a day, 4,000 more than the week before/);
  assert.equal(w.health.items[0].basis, "3 and 3 days with a count");
  assert.doesNotMatch(JSON.stringify(w), /because|caused/i, "patterns are never called causes");
});

test("weekly spending leaves transfers out and needs two earlier weeks to compare", () => {
  const tx = (id, date, amount, kind = "expense", category = "Food") => ({ id, date, amount, kind, category, accountId: "x" });
  const txns = [tx("1", "2027-01-05", -40), tx("2", "2027-01-05", -500, "transfer"), tx("3", "2026-12-29", -20)];
  let w = byId(weeklyReview({ today: BD, hq: {}, days: {}, txns }));
  assert.match(w.money.items[0].text, /^\$40 spent so far this week$/, "one earlier week isn't a baseline");
  assert.equal(w.money.items[0].basis, "recorded transactions");
  txns.push(tx("4", "2026-12-22", -60));
  w = byId(weeklyReview({ today: BD, hq: {}, days: {}, txns }));
  assert.match(w.money.items[0].text, /\$40 spent so far this week, 0% above the same days of recent weeks/);
  assert.equal(w.money.items[0].basis, "2 earlier weeks with transactions");
});

test("cash flow months with nothing recorded are gaps, and this month is partial", () => {
  const txns = [{ id: "1", date: "2026-11-03", amount: 2000, kind: "income" }, { id: "2", date: "2027-01-02", amount: -30, kind: "expense" }, { id: "3", date: "2027-01-03", amount: -900, kind: "transfer" }];
  const rows = monthlyFlow(txns, BD, 3, { base: "USD" });
  assert.deepEqual(rows.map((r) => [r.m, r.n, r.income, r.spending, r.partial]), [["2026-11", 1, 2000, 0, false], ["2026-12", 0, 0, 0, false], ["2027-01", 2, 0, 30, true]]);
});

/* ── Personalize: new settings clean up after themselves, and the clock follows them ── */
import { timeText, setClockSource } from "../js/hq/kit.js";

test("personalization settings are cleaned: clock, calendar views, evening hour", () => {
  const d = cleanHQ({});
  assert.deepEqual([d.display.clock, d.calendar.view, d.briefing.evening], ["12", { desktop: "week", phone: "agenda" }, 16]);
  const c = cleanHQ({ display: { clock: "24" }, calendar: { view: { desktop: "month", phone: "nonsense" } }, briefing: { evening: 30, depts: { health: false, made: false } } });
  assert.equal(c.display.clock, "24");
  assert.deepEqual(c.calendar.view, { desktop: "month", phone: "agenda" });
  assert.equal(c.briefing.evening, 23, "hours outside the day are clamped");
  assert.deepEqual(c.briefing.depts, { health: false }, "only real departments can be left out");
});

test("times read on a 12- or 24-hour clock", () => {
  assert.deepEqual([timeText("14:30"), timeText("09:00"), timeText("00:05")], ["2:30 PM", "9 AM", "12:05 AM"]);
  setClockSource(() => "24");
  try { assert.deepEqual([timeText("14:30"), timeText("09:00"), timeText("00:05")], ["14:30", "09:00", "00:05"]); }
  finally { setClockSource(() => "12"); }
  const m = morningBriefing({ today: BD, nowMin: 0, hq: { display: { clock: "24" } }, days: {}, events: [{ id: "a", title: "Run", start: BD, startTime: "07:15" }] });
  assert.equal(m[0].items[0].text, "07:15 Run");
});
