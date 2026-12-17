// Muscle recovery: which muscles each exercise works, how a session's load
// fades into Sore → Recovering → Fresh, what counts and what doesn't, and
// that the body map draws every one of the 23 muscles.
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveDay } from "../js/sources.js";
import { addDays } from "../js/metrics.js";
import { MUSCLE_GROUPS, MUSCLE_IDS, musclesOf, muscleRecovery, stateOf } from "../js/muscles.js";
import { muscleCard } from "../js/muscleview.js";

const TODAY = "2026-12-15";
const sets = (n, reps, weight) => Array.from({ length: n }, () => ({ reps, weight, unit: "lb" }));
const day = (k, lifts = [], workouts = []) => resolveDay({ manual: { lifts: lifts.map((l, i) => ({ id: `${k}${i}`, ...l })) }, apple: { workouts } }, k);
const at = (key, hhmm) => { const [y, m, d] = key.split("-").map(Number), [h, mi] = hhmm.split(":").map(Number); return new Date(y, m - 1, d, h, mi); };
const hoursAfter = (date, h) => new Date(date.getTime() + h * 3_600_000);

test("the 23 muscles, in the groups asked for", () => {
  assert.deepEqual(MUSCLE_GROUPS.map((g) => g.label), ["Abs", "Arms", "Back", "Chest", "Legs", "Neck", "Shoulders"]);
  assert.equal(MUSCLE_IDS.length, 23);
  assert.deepEqual(MUSCLE_GROUPS.find((g) => g.id === "legs").muscles, ["abductors", "adductors", "calves", "glutes", "hamstrings", "quads"]);
});

test("each exercise works its main muscle fully and its helpers in part; your own pick wins", () => {
  assert.deepEqual(Object.keys(musclesOf("Incline dumbbell press")).slice(0, 2), ["upperChest", "midChest"]);
  assert.equal(musclesOf("Decline bench press").lowerChest, 1);
  assert.equal(musclesOf("Bench press").midChest, 1);
  assert.equal(musclesOf("Incline dumbbell curl").biceps, 1, "an incline curl is a curl");
  assert.equal(musclesOf("Glute-ham raise").hamstrings, 1);
  assert.equal(musclesOf("Close-grip bench press").triceps, 1);
  assert.equal(musclesOf("Wide grip bench press").midChest, 1, "grip isn't forearm work");
  assert.equal(musclesOf("Hanging leg raise").lowerAbs, 1);
  assert.equal(musclesOf("Russian twist").obliques, 1);
  assert.equal(musclesOf("Face pull").rearDelts, 1);
  assert.equal(musclesOf("Lateral raise").sideDelts, 1);
  assert.equal(musclesOf("Lat pulldown").lats, 1);
  assert.equal(musclesOf("Hip abduction machine").abductors, 1);
  assert.equal(musclesOf("Copenhagen plank").adductors, 1);
  assert.equal(musclesOf("Shrugs").traps, 1);
  assert.equal(musclesOf("Neck curl").neck, 1);
  assert.equal(musclesOf("Back extension").lowerBack, 1);
  assert.equal(musclesOf("Seated cable row").midBack, 1);
  assert.deepEqual(musclesOf("Mystery machine"), {});
  assert.equal(musclesOf("Mystery machine", { "mystery machine": "back" }).lats, 1);
  assert.deepEqual(musclesOf("Bench press", { "bench press": "none" }), {});
});

test("a hard push day: Sore the next morning, Recovering the day after, Fresh by the third", () => {
  const key = addDays(TODAY, -1);
  const days = { [key]: day(key, [{ exercise: "Bench press", sets: sets(5, 8, 185) }, { exercise: "Incline dumbbell press", sets: sets(4, 10, 60) }]) };
  const trained = at(key, "18:00");
  const read = (h) => muscleRecovery(days, { today: TODAY, now: hoursAfter(trained, h) }).muscles.midChest;
  assert.equal(read(14).state, "sore");
  assert.equal(read(40).state, "recovering");
  assert.equal(read(80).state, "fresh");
  assert.ok(read(14).level > read(40).level && read(40).level > read(80).level);
  assert.equal(read(14).last.key, key);
  assert.ok(read(14).hoursToFresh > 26 && read(14).hoursToFresh < 60, String(read(14).hoursToFresh));
  // Small muscles come back sooner than big ones from the same session.
  const r = muscleRecovery(days, { today: TODAY, now: hoursAfter(trained, 30) }).muscles;
  assert.ok(r.triceps.level < r.midChest.level);
});

test("warm-ups don't count; untrained muscles stay fresh", () => {
  const key = addDays(TODAY, -1);
  const now = hoursAfter(at(key, "18:00"), 12);
  const withWarmups = muscleRecovery({ [key]: day(key, [{ exercise: "Back squat", sets: [...sets(3, 10, 45), ...sets(1, 5, 225)] }]) }, { today: TODAY, now }).muscles;
  const oneSet = muscleRecovery({ [key]: day(key, [{ exercise: "Back squat", sets: sets(1, 5, 225) }]) }, { today: TODAY, now }).muscles;
  const real = muscleRecovery({ [key]: day(key, [{ exercise: "Back squat", sets: sets(4, 5, 225) }]) }, { today: TODAY, now }).muscles;
  assert.equal(withWarmups.quads.level, oneSet.quads.level, "three warm-ups add nothing to one working set");
  assert.ok(real.quads.level > withWarmups.quads.level * 2);
  assert.equal(real.biceps.state, "fresh");
  assert.equal(real.biceps.last, null);
});

test("trained yesterday is mostly spent: an ordinary 4 sets reads Sore at 20 hours, and comes back by about 3 days", () => {
  const key = addDays(TODAY, -1);
  const days = { [key]: day(key, [{ exercise: "Back squat", sets: sets(4, 8, 185) }]) };
  const trained = at(key, "18:00");
  const q = (h) => muscleRecovery(days, { today: TODAY, now: hoursAfter(trained, h) }).muscles.quads;
  assert.equal(q(20).state, "sore");
  assert.ok(q(20).level >= 0.55, String(q(20).level));
  assert.ok(q(24).level > 0.5 && q(12).level > q(24).level, "mostly spent for the whole first day");
  assert.equal(q(48).state, "recovering");
  assert.equal(q(72).state, "fresh");
  assert.ok(q(20).hoursToFresh >= 30 && q(20).hoursToFresh <= 50, String(q(20).hoursToFresh));
  // A helper muscle (glutes, from squats) is worked less, so it's Recovering, not Sore.
  assert.equal(muscleRecovery(days, { today: TODAY, now: hoursAfter(trained, 20) }).muscles.glutes.state, "recovering");
  // A second session before it's back stacks on top, never past fully spent.
  const twice = { ...days, [TODAY]: day(TODAY, [{ exercise: "Leg press", sets: sets(4, 10, 300) }]) };
  const both = muscleRecovery(twice, { today: TODAY, now: at(TODAY, "20:00") }).muscles.quads.level;
  assert.ok(both > 0.75 && both <= 1, String(both));
});

test("a day's lifts are timed by its strength workout, else 6 PM; cardio counts (walking doesn't)", () => {
  const key = addDays(TODAY, -1);
  const lift = [{ exercise: "Bench press", sets: sets(5, 8, 185) }];
  const late = { type: "Traditional Strength Training", start: `${key}T22:00`, end: `${key}T23:30`, durationMin: 90 };
  const now = at(TODAY, "08:00");
  const at6 = muscleRecovery({ [key]: day(key, lift) }, { today: TODAY, now }).muscles.midChest.level;
  const at1130 = muscleRecovery({ [key]: day(key, lift, [late]) }, { today: TODAY, now }).muscles.midChest.level;
  assert.ok(at1130 > at6, "a later session is fresher in the muscle the next morning");
  const run = { type: "Running", start: `${key}T07:00`, end: `${key}T07:45`, durationMin: 45 };
  const walk = { type: "Walking", start: `${key}T12:00`, end: `${key}T13:30`, durationMin: 90 };
  const r = muscleRecovery({ [key]: day(key, [], [run, walk]) }, { today: TODAY, now }).muscles;
  assert.ok(r.calves.level > 0 && r.quads.level > 0);
  assert.equal(muscleRecovery({ [key]: day(key, [], [walk]) }, { today: TODAY, now }).muscles.calves.level, 0);
});

test("what can't be shown says so: an exercise it doesn't know, a strength workout with no lifts", () => {
  const a = addDays(TODAY, -1), b = addDays(TODAY, -2);
  const r = muscleRecovery({
    [a]: day(a, [{ exercise: "Mystery machine", sets: sets(3, 10, 50) }]),
    [b]: day(b, [], [{ type: "Functional Strength Training", start: `${b}T18:00`, durationMin: 50 }]),
  }, { today: TODAY, now: at(TODAY, "09:00") });
  assert.deepEqual(r.unmapped, ["Mystery machine"]);
  assert.deepEqual(r.strengthWithoutLifts, [b]);
  assert.deepEqual([stateOf(0).state, stateOf(0.2).shade, stateOf(0.4).shade, stateOf(0.6).shade, stateOf(0.9).shade], ["fresh", 1, 2, 3, 4]);
});

test("the card draws all 23 muscles on the body, front and back together, and lists each one", () => {
  const key = addDays(TODAY, -1);
  const html = muscleCard({ today: TODAY, days: { [key]: day(key, [{ exercise: "Bench press", sets: sets(8, 8, 185) }]) }, g: {} }, at(TODAY, "08:00"));
  const drawn = new Set([...html.matchAll(/<g class="mm s\d" data-m="(\w+)"/g)].map((m) => m[1]));
  assert.deepEqual([...drawn].sort(), [...MUSCLE_IDS].sort());
  const listed = new Set([...html.matchAll(/class="mmrow s\d" data-m="(\w+)"/g)].map((m) => m[1]));
  assert.equal(listed.size, 23);
  assert.match(html, /<b>Sore:<\/b> [^<]*Mid chest/);
  assert.match(muscleCard({ today: TODAY, days: {}, g: {} }), /Nothing logged in the last week/);
});
