/* ──────────────────────────────────────────────────────────────────────────
   Steps on the page: a card on Today beside hydration (the same checkpoint
   panel), and the Steps page — the day against its checkpoints with walking
   time, the target selector, manual steps, week / month / year, and the
   targets by day type and weekday with their history.
   ────────────────────────────────────────────────────────────────────────── */
import { stepPlanOf, stepTarget, stepsDay, stepsStats, entryAt, PRESETS, WEEKDAY_KEYS, stepsShort, DEFAULT_STEP_CHECKPOINTS, MAX_WALK_MIN_PER_HOUR } from "./steps.js";
import { nowMinutes, clock12, toMin } from "./checkpoints.js";
import { checkpointPanel } from "./checkpointview.js";
import { esc, tip } from "./charts.js";
import { weekStartOf } from "./week.js";
import { getDayStart, addDays, streak } from "./metrics.js";

export const STEP_COLOR = "#5CC8F0"; // the steps series colour (metrics.js), not a lime that fights the Health accent
export const STEPS_BACK = 60;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WD_LONG = { sun: "Sunday", mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday" };
const parse = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d, 12); };
const short = (k) => { const d = parse(k); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
const dayName = (k) => { const d = parse(k); return `${WD[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`; };
const int = (v) => Math.round(v).toLocaleString("en-US");
const WHY = { training: "training day", rest: "rest day", recovery: "recovery day", weekday: "this weekday's target", base: "daily target" };

export const stepsDayOf = (ctx) => { const k = ctx.ui.stepsDay; return k && k < ctx.today && k >= addDays(ctx.today, -STEPS_BACK) ? k : ctx.today; };
export function stepsNow(ctx, k = ctx.today) {
  const isToday = k === ctx.today;
  return stepsDay(ctx.days[k], ctx.g, k, { isToday, min: isToday ? nowMinutes(new Date(), getDayStart()) : 0 });
}

function guidance(d) {
  if (!d.status) return d.met ? "Target reached that day." : d.logged ? `${int(d.target - d.current)} short of the target that day — tomorrow is its own day.` : "No step count for that day.";
  const walk = (m) => `about ${m} minute${m === 1 ? "" : "s"} of walking`;
  switch (d.status) {
    case "done": return "Target reached — anything more is up to you; there's nothing extra to earn.";
    case "ahead": return d.upcoming ? `Ahead of the schedule. The next checkpoint is ${int(d.upcoming.amount)} by ${clock12(d.upcoming.t)}.` : "Ahead of the schedule.";
    case "on": return d.upcoming && d.walkMin ? `On track. Next: ${int(d.upcoming.amount)} by ${clock12(d.upcoming.t)} — ${walk(d.walkMin)} at your pace.` : "On track.";
    case "early": return `The first checkpoint is ${int(d.points[0]?.amount || 0)} by ${clock12(d.points[0]?.t || 720)}. Short walks through the day get there without a long session.`;
    case "behind": {
      const c = d.catchUp;
      if (!c || c.capped) return "A little behind — no need to make it all up. A 10-minute walk when it suits, and another later, is plenty.";
      return `A little behind — ${walk(Math.ceil(c.suggest / d.pace))} before ${clock12(c.by)} gets you back on schedule. No need for more than that.`;
    }
    default: return "";
  }
}

/** Which target the selector changes today: the one that set today's number. */
const bucketOf = (why) => (why === "weekday" ? "weekday" : ["training", "rest", "recovery"].includes(why) ? why : "base");

function selector(ctx, d, k) {
  const b = bucketOf(d.why);
  const label = b === "weekday" ? `${WD_LONG[WEEKDAY_KEYS[parse(k).getDay()]]}s` : b === "base" ? "every day" : `${b} days`;
  const custom = !PRESETS.includes(d.target);
  return `<div class="ssel"><span>Target for ${esc(label)}</span>
    <div class="tabs">${PRESETS.map((v) => `<button type="button" class="tab${v === d.target ? " on" : ""}" data-act="steps-preset" data-v="${v}" data-b="${b}" data-key="${k}">${stepsShort(v)}</button>`).join("")}</div>
    <form class="scustom" data-form="stepscustom" data-b="${b}" data-key="${k}"><label class="field"><span class="sr-only">Custom target</span><span class="inp"><input type="number" name="target" min="500" max="100000" step="any" inputmode="numeric" placeholder="Custom" value="${custom ? d.target : ""}"></span></label><button type="submit" class="btn sm">Set</button></form>
  </div>`;
}

/** The card on Today. */
export function stepsTodayCard(ctx) {
  const d = stepsNow(ctx);
  return checkpointPanel({
    id: "steps-today", title: "Steps", color: STEP_COLOR, compact: true,
    sub: `${esc(stepsShort(d.target))} · ${WHY[d.why]}${d.src === "manual" ? " · your count" : ""}`,
    value: d.current, target: d.target, fmt: int, st: d, met: d.met,
    guidance: guidance(d),
    foot: `<div class="cp-foot"><span>${d.logged ? "" : "No step count yet today"}</span><a class="linkbtn" href="#/steps">Targets, history &amp; manual entry</a></div>`,
  });
}

/* ── the Steps page ────────────────────────────────────────────────────── */

export function stepsDayCard(ctx) {
  const k = stepsDayOf(ctx);
  const isToday = k === ctx.today;
  const d = stepsNow(ctx, k);
  const nav = `<div class="pager">
      <button type="button" class="nav" data-act="steps-day" data-v="-1" aria-label="Previous day"${k <= addDays(ctx.today, -STEPS_BACK) ? " disabled" : ""}>‹</button>
      <button type="button" class="nav" data-act="steps-day" data-v="0"${isToday ? " disabled" : ""}>Today</button>
      <button type="button" class="nav" data-act="steps-day" data-v="1" aria-label="Next day"${isToday ? " disabled" : ""}>›</button>
    </div>`;
  const override = ctx.days[k]?.dayType || "";
  const seg = [["", `Auto (${override ? "plan" : d.type})`], ["training", "Training"], ["rest", "Rest"], ["recovery", "Recovery"]]
    .map(([v, l]) => `<button type="button" class="tab${v === override ? " on" : ""}" data-act="daytype-set" data-v="${v}" data-key="${k}" aria-pressed="${v === override}">${esc(l)}</button>`).join("");
  const manual = ctx.raw[k]?.manual?.steps;
  const entry = `<form class="sset" data-form="stepsset" data-key="${k}">
      <label class="field"><span>${manual != null ? "Your count for the day" : "Enter steps yourself"}</span><span class="inp"><input type="number" name="steps" min="0" max="200000" step="1" inputmode="numeric" value="${manual ?? ""}" placeholder="${d.logged ? int(d.current) : "e.g. 8,400"}"></span></label>
      <button type="submit" class="btn">${manual != null ? "Update" : "Save"}</button>
      ${manual != null ? `<button type="button" class="btn ghost" data-act="steps-clear" data-key="${k}">Use Apple Health's</button>` : ""}
    </form>`;
  return checkpointPanel({
    id: "steps-day", title: isToday ? "Today" : dayName(k), color: STEP_COLOR,
    sub: `${WHY[d.why]}${d.src ? ` · ${d.src === "manual" ? "your count" : "from Apple Health"}` : ""}`,
    value: d.current, target: d.target, fmt: int, st: isToday ? d : null, met: d.met, nav,
    guidance: guidance(d),
    actions: `${isToday ? selector(ctx, d, k) : ""}${entry}<div class="hday"><span>Day type</span><div class="tabs">${seg}</div></div>`,
    foot: `<p class="hint small">Walking time uses your pace (${stepPlanOf(ctx.g).pace} steps a minute). Being behind never means a long catch-up walk — the most it ever suggests is about ${MAX_WALK_MIN_PER_HOUR} minutes an hour. A day you mark as rest or recovery uses that day type's target (hydration follows too).</p>`,
  });
}

export function stepsStatsCard(ctx) {
  const { g, today } = ctx;
  const range = ["month", "year"].includes(ctx.ui.stepsRange) ? ctx.ui.stepsRange : "week";
  const cell = (label, v, note) => `<div><span>${label}</span><b>${v}</b>${note ? `<em>${note}</em>` : ""}</div>`;
  const st = streak("steps", ctx.days, g, today);
  let bars, s, title;
  if (range === "year") {
    const y = Number(today.slice(0, 4));
    const months = Array.from({ length: 12 }, (_, m) => {
      const a = `${y}-${String(m + 1).padStart(2, "0")}-01`;
      const last = new Date(y, m + 1, 0).getDate();
      return { m, a, s: a > today ? null : stepsStats(ctx.days, g, a, `${y}-${String(m + 1).padStart(2, "0")}-${String(last).padStart(2, "0")}`, today) };
    });
    s = stepsStats(ctx.days, g, `${y}-01-01`, `${y}-12-31`, today);
    const top = Math.max(1, ...months.map((x) => x.s?.avg || 0), ...months.map(() => 0));
    bars = months.map(({ m, s: ms }) => `<div class="hb${ms?.avg ? "" : " future"}" ${ms ? tip(`${MONTHS[m]} ${y}`, ms.avg == null ? "No step data" : `${int(ms.avg)} a day`, ms.rate == null ? "" : `Target reached ${ms.met} of ${ms.logged} days`) : ""}><span style="height:${ms?.avg ? ((ms.avg / top) * 100).toFixed(0) : 0}%"></span><em>${MONTHS[m][0]}</em></div>`).join("");
    title = String(y);
  } else {
    const a = range === "week" ? weekStartOf(today) : `${today.slice(0, 8)}01`;
    const end = range === "week" ? addDays(a, 6) : `${today.slice(0, 8)}${String(new Date(parse(a).getFullYear(), parse(a).getMonth() + 1, 0).getDate()).padStart(2, "0")}`;
    s = stepsStats(ctx.days, g, a, end, today);
    const byKey = Object.fromEntries(s.rows.map((r) => [r.key, r]));
    const keys = [];
    for (let k = a; k <= end; k = addDays(k, 1)) keys.push(k);
    bars = keys.map((k) => {
      const r = byKey[k];
      const p = r?.logged ? Math.min(1, r.current / r.target) : 0;
      return `<div class="hb${r?.met ? " met" : ""}${k > today ? " future" : ""}" ${r ? tip(dayName(k), r.logged ? `${int(r.current)} of ${int(r.target)}${r.met ? " · target reached" : ""}` : "No step count", WHY[r.why]) : ""}><span style="height:${(p * 100).toFixed(0)}%"></span><em>${range === "week" ? WD[parse(k).getDay()][0] : parse(k).getDate()}</em></div>`;
    }).join("");
    title = range === "week" ? `week of ${short(a)}` : `${MONTHS[parse(a).getMonth()]} ${a.slice(0, 4)}`;
  }
  return `<section class="card hstats sstats" style="--c:${STEP_COLOR}">
    <div class="cardhead"><h2>Steps <span class="sub">${esc(title)}</span></h2>
      <div class="tabs">${[["week", "Week"], ["month", "Month"], ["year", "Year"]].map(([v, l]) => `<button type="button" class="tab${v === range ? " on" : ""}" data-act="steps-range" data-v="${v}">${l}</button>`).join("")}</div></div>
    <div class="hstat-cells">
      ${cell("Average a day", s.avg == null ? "—" : int(s.avg), `${s.logged} day${s.logged === 1 ? "" : "s"} with steps`)}
      ${cell("Target reached", s.logged ? `${s.met} of ${s.logged}` : "—", s.rate == null ? "" : `${Math.round(s.rate * 100)}% of days`)}
      ${cell("Total", s.total ? int(s.total) : "—", "steps")}
      ${cell("Streak", `${st.current} day${st.current === 1 ? "" : "s"}`, `best ${st.best}`)}
    </div>
    <div class="hbars${range === "month" ? " month" : ""}">${bars}</div>
    <p class="foot-note">${range === "year" ? "Each bar is that month's average a day." : "A full bar is the day's target; more looks the same."} Days without a step count are left out; today counts once it's reached its target. The streak is days in a row at target (a day without data pauses it).</p>
  </section>`;
}

export function stepsSettingsCard(ctx) {
  const g = ctx.g;
  const plan = stepPlanOf(g);
  const e = entryAt(plan, ctx.today);
  const open = !!ctx.ui.stepsSettingsOpen;
  const head = `<div class="cardhead"><h2>Targets &amp; checkpoints <span class="sub">by day type and weekday</span></h2><button type="button" class="btn" data-act="steps-settings">${open ? "Close" : "Change"}</button></div>`;
  const hist = [...plan.history].reverse().map((x) => `<li><b>${x.from ? `From ${esc(short(x.from))}` : "From the start"}</b><span>${esc([`${int(x.base)} a day`, x.training ? `training ${int(x.training)}` : "", x.rest ? `rest ${int(x.rest)}` : "", x.recovery ? `recovery ${int(x.recovery)}` : "", ...WEEKDAY_KEYS.filter((d) => x.days?.[d]).map((d) => `${WD_LONG[d].slice(0, 3)} ${int(x.days[d])}`)].filter(Boolean).join(" · "))}</span></li>`).join("");
  if (!open) {
    return `<section class="card ssettings" id="steps-settings">${head}
      <p class="hint small">${plan.implicit ? `Every day aims for ${int(e.base)} (your Steps goal in Settings → Goals).` : `Now: ${int(e.base)} a day${e.training ? `, ${int(e.training)} on training days` : ""}${e.rest ? `, ${int(e.rest)} on rest days` : ""}${e.recovery ? `, ${int(e.recovery)} on recovery days` : ""}.`} Checkpoints at ${plan.checkpoints.map((p) => `${clock12(toMin(p.at))} (${p.pct}%)`).join(", ")}. Reminders ${plan.reminders ? "on" : "off"}.</p>
      ${plan.history.length > 1 ? `<details class="howto"><summary>Target history</summary><ul class="shist">${hist}</ul></details>` : ""}
    </section>`;
  }
  const num = (name, label, v, ph = "") => `<label class="field"><span>${label}</span><span class="inp"><input type="number" name="${name}" min="500" max="100000" step="any" inputmode="numeric" value="${v ?? ""}" placeholder="${ph}"><em>steps</em></span></label>`;
  const pts = [...plan.checkpoints, { at: "", pct: "" }, { at: "", pct: "" }];
  return `<section class="card ssettings" id="steps-settings">${head}
    <form data-form="stepplan">
      <h3>Daily targets <span class="sub">changes apply from today; past days keep theirs</span></h3>
      <div class="fields">
        ${num("base", "Every day", e.base)}
        ${num("training", "Training days", e.training, "same as every day")}
        ${num("rest", "Rest days", e.rest, "same as every day")}
        ${num("recovery", "Recovery days", e.recovery, "same as rest days")}
      </div>
      <h3>By weekday <span class="sub">optional — beats training/rest unless you set the day yourself</span></h3>
      <div class="fields seven">${WEEKDAY_KEYS.map((d) => `<label class="field"><span>${WD_LONG[d].slice(0, 3)}</span><span class="inp"><input type="number" name="day-${d}" min="500" max="100000" step="any" inputmode="numeric" value="${e.days?.[d] ?? ""}" placeholder="—"></span></label>`).join("")}</div>
      <h3>Checkpoints <span class="sub">share of the day's target by each time — they scale with the target. Clear a row to remove it.</span></h3>
      <div class="hcp scp">${pts.map((p, i) => `<div class="hcp-row">
        <label class="field"><span class="sr-only">Time</span><span class="inp"><input type="time" name="cp-at-${i}" value="${esc(p.at)}"></span></label>
        <label class="field"><span class="sr-only">Share</span><span class="inp"><input type="number" name="cp-pct-${i}" min="1" max="100" step="1" value="${p.pct}"><em>%</em></span></label>
      </div>`).join("")}</div>
      <p class="hint small">Defaults: ${DEFAULT_STEP_CHECKPOINTS.map((p) => `${clock12(toMin(p.at))} ${p.pct}%`).join(", ")}.</p>
      <div class="fields">
        <label class="field"><span>Walking pace</span><span class="inp"><input type="number" name="pace" min="40" max="200" step="1" value="${plan.pace}"><em>steps a minute</em></span></label>
      </div>
      <label class="chk"><input type="checkbox" name="reminders"${plan.reminders ? " checked" : ""}><i style="--c:${STEP_COLOR}"></i>Nudge me at a checkpoint I haven't reached (within 45 minutes of it, never later)</label>
      <div class="actions"><button type="submit" class="btn primary">Save</button><span class="saved" data-saved hidden>Saved</span></div>
    </form>
    <details class="howto"><summary>Target history</summary><ul class="shist">${hist}</ul></details>
  </section>`;
}

/** Read the targets form: the entry from today, and the rest of the plan. */
export function readStepPlanForm(f) {
  const v = (name) => { const x = f.elements[name]?.value; return x === "" || x == null ? undefined : Math.round(Number(x)); };
  const days = {};
  for (const d of WEEKDAY_KEYS) { const x = v(`day-${d}`); if (x) days[d] = x; }
  const checkpoints = [];
  for (let i = 0; f.elements[`cp-at-${i}`]; i++) {
    const at = f.elements[`cp-at-${i}`].value, pct = v(`cp-pct-${i}`);
    if (at && pct) checkpoints.push({ at, pct });
  }
  return {
    entry: { base: v("base"), training: v("training"), rest: v("rest"), recovery: v("recovery"), days },
    checkpoints, pace: v("pace"), reminders: f.elements.reminders.checked,
  };
}

export function stepsPage(ctx) {
  return `${stepsDayCard(ctx)}
    ${stepsStatsCard(ctx)}
    ${stepsSettingsCard(ctx)}`;
}

export function stepsPct(ctx) {
  const d = stepsNow(ctx);
  return d.logged ? Math.round(Math.min(1, d.current / d.target) * 100) : null;
}

export { stepTarget };
