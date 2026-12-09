/* ──────────────────────────────────────────────────────────────────────────
   Workouts you add yourself — for the ones Apple Health missed. Each one
   lives in the day's manual bucket (manual.workouts, cleaned by
   cleanManualWorkout in sources.js) and shows everywhere Apple's do: the
   day, Today, the week's chart, Recent workouts, streaks and the plan. If
   Apple Health later sends the same session, Apple's is shown and yours
   steps aside (mergeWorkouts).

   The day's exercise minutes and active calories aren't changed by adding
   one — they're Apple's totals (or what you type in Edit log, which wins),
   so nothing is counted twice.
   ────────────────────────────────────────────────────────────────────────── */
import { addDays, fmtInt } from "./metrics.js";
import { esc } from "./charts.js";

/** The usual Apple Health names, so yours group and colour the same way. */
export const WORKOUT_TYPES = [
  "Traditional Strength Training", "Functional Strength Training", "Core Training", "High Intensity Interval Training",
  "Running", "Walking", "Hiking", "Cycling", "Indoor Cycling", "Elliptical", "Rowing", "Stair Stepper", "Swimming",
  "Yoga", "Pilates", "Flexibility", "Boxing", "Kickboxing", "Basketball", "Soccer", "Tennis", "Dance", "Other",
];

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayText = (k) => { const [y, m, d] = k.split("-").map(Number); return `${WD[new Date(y, m - 1, d).getDay()]}, ${MONTHS[m - 1]} ${d}`; };
const clock12 = (t) => { const [h, m] = t.split(":").map(Number); return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

/**
 * The workout's real start, from the day it counts toward and the clock time:
 * a time before your day ends (3 AM by default) is that night, after
 * midnight — the next calendar date.
 */
export function manualStamp(key, time, dayStart = 0) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key || "") || !/^\d{2}:\d{2}$/.test(time || "")) return null;
  const h = Number(time.slice(0, 2));
  return `${h < dayStart ? addDays(key, 1) : key}T${time}`;
}

/** Types you've done before, most frequent first, then the usual list. */
export function knownWorkoutTypes(days) {
  const n = new Map();
  for (const d of Object.values(days || {})) for (const w of d?.workouts || []) n.set(w.type, (n.get(w.type) || 0) + 1);
  const mine = [...n].sort((a, b) => b[1] - a[1]).map(([t]) => t);
  return [...new Set([...mine, ...WORKOUT_TYPES])];
}

/** A type's name on a quick-pick chip: short, and never two chips alike. */
const chipName = (t) => ({ "Traditional Strength Training": "Strength", "Functional Strength Training": "Functional strength", "High Intensity Interval Training": "HIIT" })[t] || t;

/** A short id for a new workout of yours. */
export const newWorkoutId = () => `m_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * The form. `draft`: { key, id (when editing), type, time, durationMin,
 * kcal, distance, distanceUnit }.
 */
export function workoutForm(ctx, draft, dayStart = 0) {
  const { today } = ctx;
  const yesterday = addDays(today, -1);
  const rel = (k) => (k === today ? "Today · " : k === yesterday ? "Yesterday · " : "");
  const types = knownWorkoutTypes(ctx.days);
  const quick = types.slice(0, 6);
  const apple = (ctx.days[draft.key]?.workouts || []).filter((w) => w.src === "apple");
  return `<form data-form="workout" data-key="${draft.key}">
    <header>
      <div><div class="eyebrow">${esc(rel(draft.key) + dayText(draft.key))}</div><h2>${draft.id ? "Edit workout" : "Add a workout"}</h2></div>
      <button type="button" class="x" data-close aria-label="Close">×</button>
    </header>
    <p class="hint">For a workout Apple Health missed. It counts as a workout everywhere — the day, the week's chart, streaks and your plan.
      The day's exercise minutes and active calories stay as Apple sent them; if those are missing too, type them in <b>Edit log</b>.</p>
    ${apple.length ? `<p class="hint small">Apple Health already has ${apple.map((w) => `<b>${esc(w.type)}</b> at ${esc(clock12(w.start.slice(11, 16)))}`).join(", ")} on this day. If you add the same session, Apple's is the one shown.</p>` : ""}
    <div class="wl-grid">
      <label class="wl-f wl-type"><span>Workout</span><span class="inp"><input name="type" list="wtypes" value="${esc(draft.type || "")}" placeholder="e.g. Traditional Strength Training" maxlength="60" required data-focus></span></label>
      <div class="wl-quick" role="group" aria-label="Pick a type">${quick.map((t) => `<button type="button" class="mchip${t === draft.type ? " on" : ""}" data-act="workout-type" data-v="${esc(t)}">${esc(chipName(t))}</button>`).join("")}</div>
      <label class="wl-f"><span>Day</span><span class="inp"><input type="date" name="day" value="${draft.key}" max="${today}" required></span></label>
      <label class="wl-f"><span>Started</span><span class="inp"><input type="time" name="time" value="${esc(draft.time || "")}" required></span></label>
      <label class="wl-f"><span>Duration</span><span class="inp"><input type="number" name="durationMin" min="1" max="600" step="1" inputmode="numeric" value="${esc(draft.durationMin ?? "")}" placeholder="min" required><em>min</em></span></label>
      <label class="wl-f"><span>Calories <small>optional</small></span><span class="inp"><input type="number" name="kcal" min="0" max="5000" step="1" inputmode="numeric" value="${esc(draft.kcal ?? "")}" placeholder="kcal"><em>kcal</em></span></label>
      <label class="wl-f"><span>Distance <small>optional</small></span><span class="inp wl-dist"><input type="number" name="distance" min="0" max="500" step="0.01" inputmode="decimal" value="${esc(draft.distance ?? "")}" placeholder="—">
        <select name="distanceUnit" aria-label="Unit"><option value="mi"${draft.distanceUnit !== "km" ? " selected" : ""}>mi</option><option value="km"${draft.distanceUnit === "km" ? " selected" : ""}>km</option></select></span></label>
    </div>
    ${dayStart ? `<p class="hint small">A start time before ${dayStart} AM counts as that night, after midnight — still on the day above.</p>` : ""}
    <datalist id="wtypes">${types.map((t) => `<option value="${esc(t)}"></option>`).join("")}</datalist>
    <footer>
      ${draft.id ? `<button type="button" class="btn danger ghost" data-act="workout-delete" data-key="${draft.key}" data-id="${esc(draft.id)}">Delete</button>` : ""}
      <button type="button" class="btn" data-close>Cancel</button>
      <button type="submit" class="btn primary">${draft.id ? "Save" : "Add workout"}</button>
    </footer>
  </form>`;
}

/** "Strength · 95 min · 480 kcal" for a toast. */
export const workoutLine = (w) => [w.type.replace(/^Traditional /, "").replace(/^Functional /, ""), `${w.durationMin} min`, w.kcal ? `${fmtInt(w.kcal)} kcal` : ""].filter(Boolean).join(" · ");
