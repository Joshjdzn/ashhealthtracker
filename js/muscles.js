/* ──────────────────────────────────────────────────────────────────────────
   Muscle recovery: which muscles your training has worked, and how far each
   has come back since — Fresh, Recovering or Sore, shaded from no red to deep.

   Each exercise works some of 23 muscles, the main ones fully and the
   helpers in part (bench press: mid chest fully; upper and lower chest,
   front delts and triceps in part). A session's working sets (warm-ups left
   out) load each muscle, with diminishing returns: 3–4 hard sets takes most
   out of a muscle, more sets add less and less.

   Recovery isn't a steady fade from the moment you stop: a trained muscle
   stays mostly spent for the first day, comes back over the second and
   third, and the last bit trickles in. So what's left of a session's load
   after t hours is 1 / (1 + (t / half)³), where `half` is when it's half back:

     big (quads, hamstrings, glutes, lats, mid & lower back, chest)  40 h  → back in ~72 h
     medium (delts, traps, arms, hips)                                32 h  → ~60 h
     small (forearms, calves, abs, neck)                              26 h  → ~48 h

   A normal leg day reads Sore the next day, Recovering the day after, and
   Fresh by about the third. Two sessions close together stack. It's a guide
   from what you logged, not a measurement: how you feel wins.

   Shared by the page and the tests.
   ────────────────────────────────────────────────────────────────────────── */
import { workingSets } from "./liftstats.js";
import { exerciseKey } from "./training.js";
import { addDays } from "./metrics.js";

/** The muscles, grouped the way the page lists them. */
export const MUSCLE_GROUPS = [
  { id: "abs", label: "Abs", muscles: ["lowerAbs", "obliques", "upperAbs"] },
  { id: "arms", label: "Arms", muscles: ["biceps", "forearms", "triceps"] },
  { id: "back", label: "Back", muscles: ["lats", "lowerBack", "midBack", "traps"] },
  { id: "chest", label: "Chest", muscles: ["lowerChest", "midChest", "upperChest"] },
  { id: "legs", label: "Legs", muscles: ["abductors", "adductors", "calves", "glutes", "hamstrings", "quads"] },
  { id: "neck", label: "Neck", muscles: ["neck"] },
  { id: "shoulders", label: "Shoulders", muscles: ["frontDelts", "rearDelts", "sideDelts"] },
];

/** Hours until a muscle is half recovered from a session. */
const BIG = 40, MED = 32, SMALL = 26;
export const MUSCLE_INFO = {
  lowerAbs: { label: "Lower abs", half: SMALL }, obliques: { label: "Obliques", half: SMALL }, upperAbs: { label: "Upper abs", half: SMALL },
  biceps: { label: "Biceps", half: MED }, forearms: { label: "Forearms", half: SMALL }, triceps: { label: "Triceps", half: MED },
  lats: { label: "Lats", half: BIG }, lowerBack: { label: "Lower back", half: BIG }, midBack: { label: "Mid back", half: BIG }, traps: { label: "Traps", half: MED },
  lowerChest: { label: "Lower chest", half: BIG }, midChest: { label: "Mid chest", half: BIG }, upperChest: { label: "Upper chest", half: BIG },
  abductors: { label: "Abductors", half: MED }, adductors: { label: "Adductors", half: MED }, calves: { label: "Calves", half: SMALL },
  glutes: { label: "Glutes", half: BIG }, hamstrings: { label: "Hamstrings", half: BIG }, quads: { label: "Quads", half: BIG },
  neck: { label: "Neck", half: SMALL },
  frontDelts: { label: "Front delts", half: MED }, rearDelts: { label: "Rear delts", half: MED }, sideDelts: { label: "Side delts", half: MED },
};
export const MUSCLE_IDS = MUSCLE_GROUPS.flatMap((g) => g.muscles);

/*
   What each exercise works: first match wins, so the specific come before
   the general ("leg curl" before "curl", "incline fly" before "fly" before
   "incline", "reverse fly" before "fly", "lat pulldown" before "lateral raise").
*/
const RULES = [
  [/neck/, { neck: 1, traps: 0.3 }],
  [/rear delt|reverse (fly|flye|pec)|face ?pull|band pull[- ]?apart/, { rearDelts: 1, midBack: 0.5, traps: 0.3 }],
  [/calf|calves/, { calves: 1 }],
  [/abduct|clamshell|band walk|lateral walk|fire hydrant/, { abductors: 1, glutes: 0.4 }],
  [/adduct|copenhagen/, { adductors: 1 }],
  [/leg curl|hamstring curl|nordic|glute[- ]ham/, { hamstrings: 1, calves: 0.2 }],
  [/hip thrust|glute bridge|glute kick|kickback.*glute|cable kickback|donkey kick|glute/, { glutes: 1, hamstrings: 0.3, abductors: 0.2 }],
  [/romanian|\brdl\b|stiff[- ]?leg|good ?morning/, { hamstrings: 1, glutes: 0.6, lowerBack: 0.6, forearms: 0.2 }],
  [/leg extension|sissy/, { quads: 1 }],
  [/back extension|hyperextension|reverse hyper|superman/, { lowerBack: 1, glutes: 0.5, hamstrings: 0.4 }],
  [/rack pull/, { lowerBack: 0.8, traps: 0.7, glutes: 0.5, hamstrings: 0.4, midBack: 0.4, forearms: 0.4 }],
  [/sumo/, { glutes: 1, adductors: 0.7, hamstrings: 0.6, quads: 0.5, lowerBack: 0.6, traps: 0.4, forearms: 0.4 }],
  [/deadlift|trap bar/, { glutes: 1, hamstrings: 0.7, lowerBack: 0.8, quads: 0.5, traps: 0.5, forearms: 0.4, midBack: 0.3, adductors: 0.3 }],
  [/lunge|split squat|bulgarian|step[- ]?up|pistol/, { quads: 1, glutes: 0.8, adductors: 0.3, abductors: 0.2, hamstrings: 0.2 }],
  [/leg press|hack/, { quads: 1, glutes: 0.5, adductors: 0.3 }],
  [/squat/, { quads: 1, glutes: 0.7, adductors: 0.4, lowerBack: 0.3, upperAbs: 0.2 }],
  [/pullover|straight[- ]arm/, { lats: 1, midChest: 0.3, triceps: 0.2 }],
  [/chin[- ]?up/, { lats: 1, biceps: 0.8, midBack: 0.4, forearms: 0.3 }],
  [/lat ?pull|pull[- ]?down|pull[- ]?up/, { lats: 1, biceps: 0.5, midBack: 0.4, rearDelts: 0.3, forearms: 0.3 }],
  [/upright row/, { sideDelts: 1, traps: 0.7, frontDelts: 0.3 }],
  [/row\b|rows\b|t[- ]?bar|seal row|inverted row|meadows/, { midBack: 1, lats: 0.7, rearDelts: 0.5, biceps: 0.5, traps: 0.4, forearms: 0.3, lowerBack: 0.2 }],
  [/close[- ]grip (bench|press)|\bjm press/, { triceps: 1, midChest: 0.5, frontDelts: 0.3 }],
  [/farmer|suitcase|carry/, { forearms: 1, traps: 0.6, obliques: 0.3, upperAbs: 0.2 }],
  [/wrist|gripper|grip (trainer|strength|squeeze)|forearm|reverse curl|dead hang/, { forearms: 1, biceps: 0.3 }],
  [/hammer/, { forearms: 0.8, biceps: 0.7 }],
  [/curl/, { biceps: 1, forearms: 0.4 }],
  [/shrug/, { traps: 1, forearms: 0.3, neck: 0.2 }],
  [/side plank|oblique|side bend|russian twist|wood ?chop|pallof|bicycle/, { obliques: 1, upperAbs: 0.3, lowerAbs: 0.2 }],
  [/leg raise|knee raise|hanging|reverse crunch|flutter|scissor|toes to bar|v[- ]?up/, { lowerAbs: 1, upperAbs: 0.4, obliques: 0.3 }],
  [/crunch|sit[- ]?up|ab machine/, { upperAbs: 1, lowerAbs: 0.4, obliques: 0.2 }],
  [/ab wheel|rollout/, { upperAbs: 1, lowerAbs: 0.7, lats: 0.3 }],
  [/plank|dead bug|hollow|\babs?\b|core|mountain climber/, { upperAbs: 0.7, lowerAbs: 0.7, obliques: 0.4 }],
  [/lateral raise|side raise|\blat raise|y[- ]raise/, { sideDelts: 1, traps: 0.3 }],
  [/front raise/, { frontDelts: 1, upperChest: 0.2 }],
  [/overhead press|shoulder press|military|\bohp\b|arnold|push press|landmine press|z press/, { frontDelts: 1, sideDelts: 0.5, triceps: 0.5, traps: 0.3, upperChest: 0.2 }],
  [/dip/, { lowerChest: 0.8, triceps: 0.8, frontDelts: 0.4 }],
  [/incline.*(fly|flye)|low[- ]to[- ]high/, { upperChest: 1, frontDelts: 0.2 }],
  [/decline.*(fly|flye)|high[- ]to[- ]low/, { lowerChest: 1 }],
  [/fly|flye|pec deck|crossover|cable cross/, { midChest: 1, upperChest: 0.3, lowerChest: 0.3, frontDelts: 0.2 }],
  [/incline/, { upperChest: 1, midChest: 0.4, frontDelts: 0.6, triceps: 0.5 }],
  [/decline/, { lowerChest: 1, midChest: 0.4, triceps: 0.5, frontDelts: 0.3 }],
  [/bench|chest press|floor press|push[- ]?up|press[- ]?up|svend/, { midChest: 1, upperChest: 0.4, lowerChest: 0.4, frontDelts: 0.5, triceps: 0.5 }],
  [/tricep|pushdown|push[- ]down|skull ?crusher|kickback|overhead extension|french press/, { triceps: 1 }],
];

/** What a muscle group you picked for a lift (Strength → exercise list) means here. */
const FROM_GROUP = {
  chest: { midChest: 1, upperChest: 0.5, lowerChest: 0.5 },
  shoulders: { frontDelts: 1, sideDelts: 0.7, rearDelts: 0.5 },
  triceps: { triceps: 1 },
  back: { lats: 1, midBack: 1, traps: 0.4, lowerBack: 0.3 },
  biceps: { biceps: 1, forearms: 0.3 },
  quads: { quads: 1 },
  hamstrings: { hamstrings: 1 },
  glutes: { glutes: 1 },
  calves: { calves: 1 },
  abs: { upperAbs: 1, lowerAbs: 0.7, obliques: 0.5 },
};

/**
 * The muscles an exercise works: { muscle: 1 … 0.2 }. Your own pick for it
 * (the exercise groups in Strength) wins; "none" means it trains nothing here.
 */
export function musclesOf(name, overrides = {}) {
  const k = exerciseKey(name);
  const o = overrides?.[k];
  if (o === "none") return {};
  if (o && FROM_GROUP[o]) return FROM_GROUP[o];
  for (const [re, m] of RULES) if (re.test(k)) return m;
  return {};
}

/** Cardio, by Apple Health's type: set-equivalents per 45 minutes. Walking doesn't count. */
const CARDIO = [
  [/walk/, null],
  [/run|jog/, { calves: 4, quads: 3, hamstrings: 2.5, glutes: 2 }],
  [/cycl|bike|spin/, { quads: 4, glutes: 2, calves: 1.5, hamstrings: 1 }],
  [/hik|stair|step/, { quads: 3, glutes: 3, calves: 3, hamstrings: 1.5 }],
  [/row/, { lats: 2.5, midBack: 2.5, quads: 2, biceps: 1, lowerBack: 1, glutes: 1 }],
  [/swim/, { lats: 3, frontDelts: 1.5, sideDelts: 1.5, triceps: 1.5 }],
  [/elliptical|cross ?train/, { quads: 2, glutes: 1.5, calves: 1 }],
  [/high intensity|hiit|interval|boot ?camp|cross ?fit/, { quads: 2, glutes: 2, upperAbs: 1.5, frontDelts: 1, calves: 1.5 }],
  [/box|kickbox|martial/, { frontDelts: 2.5, sideDelts: 1.5, obliques: 2, triceps: 1, calves: 1 }],
  [/yoga|pilates/, { upperAbs: 1.5, lowerAbs: 1.5, obliques: 1.5 }],
];
const STRENGTH_TYPE = /strength|weight|functional|core training/i;

/** How much a session takes out of a muscle, from its sets: 3 sets ≈ 0.58, 4 ≈ 0.68, 6 ≈ 0.82, 8 ≈ 0.9. */
export const loadOf = (sets) => (sets > 0 ? 1 - Math.exp(-sets / 3.5) : 0);
/** What's left of a session's load `hours` later: most of it for the first day, then it comes back. */
export const remainingAfter = (hours, half) => (hours < 0 ? 0 : 1 / (1 + (hours / half) ** 3));
export const SORE_AT = 0.5;
export const RECOVERING_AT = 0.15;

/** A level (0–1) → its state and shade: 0 none, 1–2 recovering, 3–4 sore. */
export function stateOf(level) {
  if (level >= SORE_AT) return { state: "sore", shade: level >= 0.75 ? 4 : 3 };
  if (level >= RECOVERING_AT) return { state: "recovering", shade: level >= 0.3 ? 2 : 1 };
  return { state: "fresh", shade: 0 };
}

const localTime = (key, hhmm = "18:00") => {
  const [y, m, d] = key.split("-").map(Number), [h, mi] = hhmm.split(":").map(Number);
  return new Date(y, m - 1, d, h, mi).getTime();
};
const stampTime = (stamp) => localTime(stamp.slice(0, 10), stamp.slice(11, 16));
const endOf = (w) => (w.end ? stampTime(w.end) : stampTime(w.start) + (w.durationMin || 45) * 60_000);

/**
 * Every muscle's recovery now, from the last `lookback` days of lifts and
 * workouts. A day's lifts are timed by its strength workout when it has one
 * (Apple's or yours), else 6 PM. Returns { muscles: { id: { level, state,
 * shade, last, hoursToFresh, from } }, unmapped, strengthWithoutLifts }.
 */
export function muscleRecovery(days, { today, now = new Date(), overrides = {}, lookback = 7 } = {}) {
  const t = now.getTime();
  // Each muscle's sessions: when, and how much each took out of it.
  const sessions = Object.fromEntries(MUSCLE_IDS.map((m) => [m, []]));
  const last = {}, from = Object.fromEntries(MUSCLE_IDS.map((m) => [m, []]));
  const unmapped = new Set(), strengthWithoutLifts = [];
  const add = (key, at, loads, what) => {
    if (at > t) return;
    for (const [m, sets] of Object.entries(loads)) {
      if (!(m in sessions) || sets <= 0) continue;
      sessions[m].push({ at, load: loadOf(sets) });
      // "Trained" means at least a set's worth: three sets of RDLs barely touch the forearms.
      if (sets < 1) continue;
      if (!last[m] || at > last[m].at) last[m] = { key, at };
      from[m].push(what);
    }
  };
  for (let i = lookback; i >= 0; i--) {
    const key = addDays(today, -i);
    const d = days?.[key];
    if (!d) continue;
    const ws = d.workouts || [];
    const lifts = d.lifts || [];
    if (lifts.length) {
      const strength = ws.filter((w) => STRENGTH_TYPE.test(w.type)).sort((a, b) => (a.start < b.start ? 1 : -1))[0];
      const at = strength ? endOf(strength) : localTime(key);
      const loads = {};
      for (const l of lifts) {
        const m = musclesOf(l.exercise, overrides);
        if (!Object.keys(m).length) { if (overrides?.[exerciseKey(l.exercise)] !== "none") unmapped.add(l.exercise); continue; }
        const n = workingSets(l.sets).length;
        for (const [k, w] of Object.entries(m)) loads[k] = (loads[k] || 0) + n * w;
      }
      add(key, at, loads, `${key}|lifts`);
    } else if (ws.some((w) => STRENGTH_TYPE.test(w.type))) strengthWithoutLifts.push(key);
    for (const w of ws) {
      const c = CARDIO.find(([re]) => re.test(w.type.toLowerCase()));
      if (!c || !c[1]) continue;
      const f = Math.min(120, w.durationMin || 30) / 45;
      add(key, endOf(w), Object.fromEntries(Object.entries(c[1]).map(([m, s]) => [m, s * f])), `${key}|${w.type}`);
    }
  }
  // How spent a muscle is at a moment: sessions close together stack, never past fully spent.
  const levelAt = (m, at) => 1 - sessions[m].reduce((keep, s) => keep * (1 - s.load * remainingAfter((at - s.at) / 3_600_000, MUSCLE_INFO[m].half)), 1);
  const muscles = {};
  for (const m of MUSCLE_IDS) {
    const lv = levelAt(m, t);
    const s = stateOf(lv);
    // Hours until it's Fresh again: looked ahead hour by hour, up to a week.
    let toFresh = 0;
    if (lv >= RECOVERING_AT) while (toFresh < 168 && levelAt(m, t + toFresh * 3_600_000) >= RECOVERING_AT) toFresh += 1;
    muscles[m] = {
      level: Math.round(lv * 100) / 100, ...s,
      last: last[m] ? { key: last[m].key, hoursAgo: Math.round((t - last[m].at) / 3_600_000) } : null,
      hoursToFresh: toFresh,
      from: [...new Set(from[m])],
    };
  }
  return { muscles, unmapped: [...unmapped], strengthWithoutLifts };
}
