/* ──────────────────────────────────────────────────────────────────────────
   The Weekly goals card (Today page) and its section in Settings → Goals.

   One bar per goal you've switched on: the fill is the week so far, the
   tick is the target and the lighter band is the margin around it — land
   in the band and the week counts. Totals also show a notch for where an
   even pace would have you by now. Under each bar: what the rest of the
   week needs, and the last eight weeks as dots.
   ────────────────────────────────────────────────────────────────────────── */
import { addDays, parseKey, fmtInt, weekStartOf } from "./metrics.js";
import { esc, tip } from "./charts.js";
import {
  WEEKLY_IDS, WEEKLY, weeklyGoalsOf, weeklyGoals, weeklyGoalHistory, weeklyText, weeklyValueText, weeklyColor, TOTAL_MIN,
} from "./weekgoals.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const short = (k) => { const d = parseKey(k); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
const dayName = (k) => WD[parseKey(k).getDay()];
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const pct = (v, max) => `${Math.max(0, Math.min(100, (v / max) * 100)).toFixed(1)}%`;
/** "3,500 steps", "250 kcal", "2" — an amount of this goal's thing. */
const amount = (x, v) => (x.id === "steps" ? `${weeklyText(x, v)} steps` : x.id === "workouts" ? plural(Math.round(v), "workout day") : weeklyText(x, v));
/** Columns that leave no orphan: four goals sit in one row, five or six in rows of three, seven or eight in fours. */
const COLS = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 3, 6: 3, 7: 4, 8: 4, 9: 3 };
/** Short units for the Settings boxes, and how each goal is counted. */
const PER_SHORT = { steps: "a week", weight: "lb a week", calories: "kcal a day", protein: "g a day", fiber: "g a day", active: "kcal a week", exercise: "min a week", workouts: "days a week", sleep: "h a night" };
const KIND_WORD = { total: "weekly total", count: "weekly count", average: "daily average", change: "vs last week" };
const MARGIN_UNIT = { steps: "steps", weight: "lb", calories: "kcal", protein: "g", fiber: "g", active: "kcal", exercise: "min", workouts: "days", sleep: "h" };

const STATUS = {
  hit: ["hit", "Hit"],
  near: ["near", "Met · inside the margin"],
  miss: ["miss", "Missed"],
  none: ["none", "Not enough data"],
};

/** The label and tone for a goal's state this week. */
function stateOf(x) {
  if (x.status !== "pending") {
    if (x.status === "miss" && x.band) return ["miss", x.over ? "Missed · ran high" : "Missed · ran low"];
    return STATUS[x.status];
  }
  if (x.onTrack == null) return ["none", "Waiting for data"];
  if (x.onTrack) return ["on", "On track"];
  if (x.band) return ["behind", x.value > x.target ? "Running high" : "Running low"];
  return ["behind", "Behind"];
}

/** What's behind the number, and what the rest of the week needs. */
function noteOf(x, g, finished) {
  const food = ["calories", "protein", "fiber"].includes(x.id);
  if (x.kind === "change") {
    if (x.value == null) {
      const now = x.n < 3 ? `${x.n} of 3 weigh-ins this week` : "";
      const before = x.prevN < 3 ? `last week had ${x.prevN} of the 3 needed` : "";
      return [now, before].filter(Boolean).join(" · ") || "Not enough weigh-ins";
    }
    return `Average ${x.thisAvg.toFixed(1)} lb against ${x.lastAvg.toFixed(1)} lb the week before`;
  }
  if (x.kind === "average") {
    if (!x.n) return food ? "No complete food days yet — partial days aren't counted" : "No nights logged yet";
    const over = `Over ${plural(x.n, food ? "complete day" : x.id === "sleep" ? "night" : "day")}`;
    if (finished && x.status === "near") return `${over} · ${weeklyText(x, x.target - x.value)} under ${weeklyText(x, x.target, { target: true })} — inside the margin, so it counts`;
    if (finished || x.perDay == null) return over;
    if (x.id === "calories") {
      const range = `${fmtInt(g.kcalLow)}–${fmtInt(g.kcalHigh)}`;
      if (x.perDay < g.kcalLow) return `${over} so far, running high. Your daily range (${range}) still stands — no need to eat less than it to make up.`;
      if (x.perDay > g.kcalHigh) return `${over} so far, running low. Your daily range (${range}) still stands.`;
    }
    const left = plural(x.open, x.id === "sleep" ? "night" : "day");
    if (x.id !== "calories" && x.perDay > x.target * 1.5) return `${over} so far · out of reach for the ${left} left, but every day at your target still lifts the average`;
    const unit = x.id === "sleep" ? "night" : "day";
    if (x.id !== "calories" && x.perDay < x.target) return `${over} so far · ahead: ${weeklyText(x, Math.max(0, x.perDay))} a ${unit} for the ${left} left would still land on ${weeklyText(x, x.target, { target: true })}`;
    return `${over} so far · about ${weeklyText(x, Math.max(0, x.perDay))} a ${unit} for the ${left} left lands on ${weeklyText(x, x.target, { target: true })}`;
  }
  // totals and counts
  if (x.status === "hit") return x.value > x.target ? `${x.current ? "Reached" : "Done"}, ${amount(x, x.value - x.target)} over` : x.current ? "Reached" : "Done";
  if (finished) {
    if (x.status === "none") return `Only ${plural(x.n, "day")} with data — not enough to call it (needs ${TOTAL_MIN})`;
    const short = `${amount(x, x.target - (x.value || 0))} short of ${weeklyText(x, x.target, { target: true })}`;
    return x.status === "near" ? `${short} — inside the margin, so it counts` : short;
  }
  if (x.kind === "count") {
    if (x.left > x.daysLeft) return `${x.left} more needed with ${plural(x.daysLeft, "day")} left — out of reach this week`;
    return `${x.left} more in the ${plural(x.daysLeft, "day")} left, today included`;
  }
  return `About ${amount(x, x.perDay)} a day for the ${plural(x.daysLeft, "day")} left, today included`;
}

/** The bar: fill to the value, band for the margin, tick at the target, notch for an even pace. */
function bar(x) {
  const v = Math.max(0, x.value ?? 0);
  const top = x.band ? x.target + x.margin : x.target;
  const max = Math.max(top * (x.band ? 1.18 : 1.12), v * 1.04) || 1;
  const lo = x.target - x.margin;
  const hi = x.band ? x.target + x.margin : x.target;
  const pace = x.expected != null && x.dayIndex > 0 && x.status === "pending"
    ? `<span class="pace" style="left:${pct(x.expected, max)}" ${tip("Even pace", `${weeklyText(x, x.expected)} by the end of yesterday`)}></span>` : "";
  return `<div class="wg-bar" role="img" aria-label="${esc(`${x.label}: ${weeklyValueText(x)} of ${weeklyText(x, x.target, { target: true })}`)}">
    <span class="zone" style="left:${pct(lo, max)};width:${pct(hi - lo, max)}"></span>
    <span class="fill" style="width:${x.value == null ? "0%" : pct(v, max)}"></span>
    ${pace}
    <span class="tgt" style="left:${pct(x.target, max)}"></span>
  </div>`;
}

/** Dots for the weeks before: filled = met, ring = missed, dash = not enough data. */
function history(x, h) {
  if (!h) return "";
  const dots = h.weeks.map((w) => `<i class="${w.status}" ${tip(`Week of ${short(w.start)}`, w.status === "none" ? "Not enough data" : `${weeklyValueText(x, w.value)} · ${STATUS[w.status][1]}`)}></i>`).join("");
  const words = h.judged ? `${h.met} of ${h.judged} weeks${h.run >= 2 ? ` · ${h.run} in a row` : ""}` : "No finished weeks yet";
  return `<div class="wg-hist"><span class="dots">${dots}</span><span>${esc(words)}</span></div>`;
}

export function weeklyGoalsCard(ctx) {
  const { g, today } = ctx;
  const offset = Math.min(0, ctx.ui.wgWeek || 0);
  const start = addDays(weekStartOf(today), offset * 7);
  const r = weeklyGoals(ctx.days, g, today, start);
  const finished = !r.current;
  const edit = `<a class="linkbtn" href="#/settings" data-jump="sec-wgoals">Edit</a>`;
  const pager = `<div class="pager">
      <button type="button" class="nav" data-act="wgweek" data-v="-1" aria-label="Previous week">‹</button>
      <button type="button" class="nav" data-act="wgweek" data-v="0"${offset === 0 ? " disabled" : ""}>This week</button>
      <button type="button" class="nav" data-act="wgweek" data-v="1" aria-label="Next week"${offset >= 0 ? " disabled" : ""}>›</button>
    </div>`;
  const when = `${short(r.start)} – ${short(r.end)}${r.current ? ` · day ${r.dayIndex + 1} of 7` : ""}`;
  const head = `<div class="cardhead"><h2>Weekly goals <span class="sub">${esc(when)}</span></h2>${r.goals.length ? pager : ""}</div>`;
  if (!r.goals.length) {
    return `<section class="card wgoals" id="weekly-goals">${head}
      <div class="nodata">No weekly goals switched on. ${edit}</div></section>`;
  }
  const hist = offset === 0 ? weeklyGoalHistory(ctx.days, g, today) : null;
  const summary = finished
    ? [r.judged ? `<b>${r.met} of ${r.judged}</b> met` : "", r.goals.length - r.judged ? `${r.goals.length - r.judged} without enough data` : "", "judged against today's targets"]
    : [r.goals.some((x) => x.status === "hit") ? `<b>${r.goals.filter((x) => x.status === "hit").length}</b> reached` : "",
      r.onTrack ? `<b>${r.onTrack}</b> on track` : "", r.behind ? `<b>${r.behind}</b> behind` : "", r.waiting ? `${r.waiting} waiting for data` : ""];
  const rows = r.goals.map((x) => {
    const [tone, word] = stateOf(x);
    const tt = (v) => weeklyText(x, v, { target: true });
    const target = x.band ? `${Number(x.target).toLocaleString("en-US")} ± ${tt(x.margin)}` : tt(x.target);
    // The big number goes bare; the unit rides on the target beside it.
    const value = x.value == null ? "—" : x.kind === "change" ? weeklyValueText(x) : x.id === "sleep" ? weeklyText(x, x.value) : Math.round(x.value).toLocaleString("en-US");
    const daily = x.daily.filter((d) => d.v != null).map((d) => `${dayName(d.key)} ${x.kind === "change" ? `${d.v.toFixed(1)} lb` : x.id === "workouts" ? (d.v ? "workout" : "none") : weeklyText(x, d.v)}`);
    return `<div class="wg ${tone}" style="--c:${weeklyColor(x.id)}">
      <div class="wg-h">
        <span class="nm">${esc(x.short || x.label)}</span>
        <span class="st">${esc(word)}</span>
      </div>
      <div class="wg-v">
        <span class="v" ${tip(x.label, `${x.kind === "average" ? "Average" : x.kind === "change" ? "Change in average weight" : "Total"}: ${weeklyValueText(x)}`, `Target ${weeklyText(x, x.target, { target: true })} ${x.per}, give or take ${weeklyText(x, x.margin, { target: true })}`, ...daily)}><b>${esc(value)}</b><small>/ ${esc(target)}</small></span>
      </div>
      ${bar(x)}
      <div class="wg-note">${esc(noteOf(x, g, finished))}</div>
      ${hist ? history(x, hist[x.id]) : ""}
    </div>`;
  }).join("");
  return `<section class="card wgoals" id="weekly-goals">
    ${head}
    <div class="wg-sum">${summary.filter(Boolean).join(" · ")} ${edit}</div>
    <div class="wg-list" style="--cols:${COLS[r.goals.length] || 3}">${rows}</div>
    <p class="foot-note">Judged on the whole week, so one big day or one lazy day doesn't decide it. Inside the margin (the lighter band) counts as met. Days with no data are left out of averages, never counted as zero; food averages use complete days only.</p>
  </section>`;
}

/* ── Settings → Goals ──────────────────────────────────────────────────── */

/** The weekly goals rows inside the goals form: on/off, target and margin for each. */
export function weeklyGoalsSettings(g) {
  const rows = weeklyGoalsOf(g).map((x) => {
    const def = WEEKLY[x.id];
    return `<div class="wgs-row">
      <label class="chk"><input type="checkbox" name="wk_${x.id}_on"${x.on ? " checked" : ""}><i style="--c:${weeklyColor(x.id)}"></i>${esc(x.label)}<span class="kind">${KIND_WORD[x.kind]}</span></label>
      <label class="field"><span class="sr-only">Target</span><span class="inp"><input type="number" name="wk_${x.id}_target" value="${x.target}" step="${def.step}" min="${def.step}" max="${def.max}" required aria-label="${esc(x.label)} weekly target: ${esc(x.per)}"><em>${esc(x.id === "weight" ? `lb ${x.toward} a week` : PER_SHORT[x.id])}</em></span></label>
      <label class="field"><span class="sr-only">Give or take</span><span class="inp"><em class="pre">±</em><input type="number" name="wk_${x.id}_margin" value="${x.margin}" step="${def.step}" min="0" required aria-label="${esc(x.label)} margin"><em>${MARGIN_UNIT[x.id]}</em></span></label>
    </div>`;
  }).join("");
  return `<h3 id="sec-wgoals">Weekly goals <span class="sub">judged on the whole week — the margin is how close still counts</span></h3>
    <div class="wgs">${rows}</div>
    <p class="hint small">Totals add up the week; calories, protein, fiber and sleep are the average of the days you logged; weight compares this week's average weigh-in with last week's. A weekly goal follows your daily targets (change daily steps and weekly steps move with it) until you give it a number of your own.</p>`;
}

/** Read the weekly goals rows back out of the goals form. */
export function readWeeklyGoals(form) {
  const out = {};
  for (const id of WEEKLY_IDS) {
    const t = form.elements[`wk_${id}_target`], m = form.elements[`wk_${id}_margin`], on = form.elements[`wk_${id}_on`];
    if (!t) continue;
    out[id] = { on: !!on?.checked, target: Number(t.value), margin: Number(m?.value) || 0 };
  }
  return out;
}
