/* ──────────────────────────────────────────────────────────────────────────
   The command center's widgets. Each one is small, has one job, and acts on
   the real records through the actions that already exist (water-add,
   habit-tick, timer-start, food-add, workout-open, pri-*), so a tap here is
   the same as a tap on the department's own page: nothing is copied.

   A widget: { label, dept, ico, sizes (widths it can take, in quarters of
   the grid), href (its department page), render(ctx, w) → a card }. The card
   carries id="w-<id>" so the motion engine can roll its numbers and grow its
   bars from the last draw instead of replaying an entrance.

   Data that loads after the page (email) shows a skeleton until it arrives.
   Missing is never zero: a widget with nothing recorded says so and offers
   the one action that would fill it.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, empty, money, dur, timeText, plural, shortDate, relDays } from "./kit.js";
import { list, byId } from "./registry.js";
import { hqOf } from "./records.js";
import { taskBuckets, timeTotals, running, entryMinutes } from "./time.js";
import { tripsView } from "./lifestyle.js";
import { cashFlow, monthStart, billsSoon, prevMonth } from "./wealth.js";
import { habitStatus, goalProgress } from "./goals.js";
import { sourcesFor } from "./bridge.js";
import { addDays, daysBetween, parseKey, dayMinutes } from "./recur.js";
import { inboxCache } from "./inboxview.js";
import { hydrationOf, volText, ML_PER_OZ } from "../hydration.js";
import { hydNow, DRINK_COLOR, WATER_COLOR } from "../hydrationview.js";
import { stepsNow } from "../stepsview.js";
import { reservoir as glass } from "../checkpointview.js";
import { sleepMinutes, nightOffset, foodStatus, workoutsIn, workoutStreak, fmtInt } from "../metrics.js";
import { plannedFor } from "../training.js";
import { senderName, threadHref } from "./briefing.js";
import { tip } from "../charts.js";

/* ── pieces ────────────────────────────────────────────────────────────── */

/** A ring: frac 0–1 (null = no data, an empty track). The arc's offset is an attribute, so it animates between draws. */
export function ring(frac, { size = 64, stroke = 7, color = "", mid = "", label = "" } = {}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const f = frac == null ? 0 : Math.max(0, Math.min(1, frac));
  return `<span class="oring" style="width:${size}px;height:${size}px${color ? `;--rc:${color}` : ""}" role="img" aria-label="${esc(label || (frac == null ? "No data" : `${Math.round(f * 100)}%`))}">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle class="track" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>${frac == null ? "" : `<circle class="arc" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - f)).toFixed(2)}"/>`}</svg>
    ${mid ? `<span class="mid">${mid}</span>` : ""}</span>`;
}
/** A slim bar whose width animates from the last draw. */
export const meter = (frac, label = "", color = "") => `<span class="wmeter" role="img" aria-label="${esc(label)}"><i data-fill style="width:${(Math.max(0, Math.min(1, frac || 0)) * 100).toFixed(1)}%${color ? `;background:${color}` : ""}"></i></span>`;
/** Where a number came from, and when. */
const source = (text) => `<p class="w-src">${text}</p>`;
const ago = (iso) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const ck = (on) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>`;

/** The card every widget sits in. */
export function frame(id, w, { label, ico, href = "", body, cls = "", sub = "" }) {
  return `<section class="card w w-${id} ${cls}" id="w-${id}">
    <header class="w-h"><h2 data-ico="${ico}">${esc(label)}${sub ? ` <span class="sub">${sub}</span>` : ""}</h2>${href ? `<a class="w-open" href="${href}" aria-label="Open ${esc(label)}">${icon("chevron")}</a>` : ""}</header>
    <div class="w-b">${body}</div>
  </section>`;
}

/* ── hydration: the reservoir ──────────────────────────────────────────── */

/** The liquid (checkpointview.js): water rising in a glass column, other drinks as a band on top. */
export function reservoir(d, h, { tall = false } = {}) {
  return glass({ current: d.current, target: d.target, drinks: d.drinks?.counted || 0, points: d.points, label: `${volText(d.current, h.unit)} of ${volText(d.target, h.unit)}`, size: tall ? "tall" : "", drinkColor: DRINK_COLOR });
}

function hydrationWidget(ctx, w) {
  const h = hydrationOf(ctx.g);
  const d = hydNow(ctx);
  const f = (ml) => volText(ml, h.unit);
  const quick = (h.unit === "oz" ? [8, 16].map((oz) => [Math.round(oz * ML_PER_OZ), `${oz} oz`]) : [[250, "250 ml"], [500, "500 ml"]]);
  const bottle = h.bottles[0];
  const buttons = [
    ...quick.map(([ml, l]) => `<button type="button" class="w-act" data-act="water-add" data-ml="${ml}" data-key="${ctx.today}">+ ${esc(l)}</button>`),
    bottle ? `<button type="button" class="w-act" data-act="water-add" data-ml="${bottle.ml}" data-key="${ctx.today}">+ ${esc(bottle.name)}</button>` : "",
    ...(w >= 2 ? h.drinks.slice(0, 2).map((x) => `<button type="button" class="w-act drink" style="--k:${DRINK_COLOR}" data-act="water-add" data-ml="${x.ml}" data-drink="${esc(x.id)}" data-key="${ctx.today}">+ ${esc(x.name)}</button>`) : []),
  ].join("");
  const last = d.water.at(-1);
  const status = d.met ? "Target reached" : d.status === "behind" ? "A little behind the schedule" : d.status === "ahead" ? "Ahead of the schedule" : d.upcoming ? `Next: ${f(d.upcoming.amount)} by ${timeText(`${String(Math.floor(d.upcoming.t / 60) % 24).padStart(2, "0")}:${String(d.upcoming.t % 60).padStart(2, "0")}`)}` : "";
  const body = `<div class="hy">
      ${reservoir(d, h, { tall: w >= 2 })}
      <div class="hy-r">
        <p class="w-num"><b data-count>${esc(f(d.current).replace(/ (ml|fl oz)$/, ""))}</b><span>${h.unit === "oz" ? "fl oz" : "ml"} of ${esc(f(d.target))}</span></p>
        ${meter(d.pct, `${Math.round(d.pct * 100)}% of today's target`, WATER_COLOR)}
        <p class="w-line${d.status === "behind" ? " warn" : d.met ? " ok" : ""}">${esc(status)}</p>
        ${d.drinks?.ml ? `<p class="w-line"><i class="dot" style="background:${DRINK_COLOR}"></i>${esc(f(d.drinks.ml))} other drinks${d.drinks.counted !== d.drinks.ml ? `, ${esc(f(d.drinks.counted))} counted` : ""}</p>` : ""}
        <div class="w-acts">${buttons}</div>
      </div>
    </div>
    ${source(last ? `Logged here · last ${esc(timeText(last.t))}${last.drink ? ` (${esc(last.name || "drink")})` : ""}` : "Nothing logged yet today")}`;
  return frame("hydration", w, { label: "Hydration", ico: "water", href: "#/hydration", body });
}

/* ── steps ─────────────────────────────────────────────────────────────── */

function stepsWidget(ctx, w) {
  const d = stepsNow(ctx);
  const raw = ctx.raw?.[ctx.today];
  const synced = raw?.apple?.syncedAt;
  const week = Array.from({ length: 7 }, (_, i) => addDays(ctx.today, i - 6)).map((k) => ({ k, v: ctx.days[k]?.steps ?? null }));
  const max = Math.max(d.target, ...week.map((x) => x.v || 0));
  const bars = week.map((x) => `<i class="${x.v == null ? "none" : x.v >= d.target ? "met" : ""}${x.k === ctx.today ? " today" : ""}" style="height:${x.v == null ? 4 : Math.max(6, (x.v / max) * 100)}%" tabindex="0" ${tip(shortDate(x.k), x.v == null ? "No count" : `${fmtInt(x.v)} steps${x.v >= d.target ? " · target met" : ""}`)} aria-label="${esc(`${shortDate(x.k)}: ${x.v == null ? "no count" : `${fmtInt(x.v)} steps`}`)}"></i>`).join("");
  const body = `<div class="st">
      ${ring(d.logged ? d.pct : null, { size: w >= 2 ? 92 : 76, stroke: 8, color: "var(--a-health)", mid: d.logged ? `<b><span data-count>${Math.round(Math.min(1, d.pct) * 100)}</span>%</b>` : `<small>no count</small>`, label: "Steps toward today's target" })}
      <div class="st-r">
        <p class="w-num"><b data-count>${d.logged ? fmtInt(d.current) : "—"}</b><span>of ${fmtInt(d.target)}</span></p>
        <p class="w-line">${d.logged ? (d.met ? "Target reached" : d.walkMin ? `About ${d.walkMin} min of walking to the next checkpoint` : `${fmtInt(Math.max(0, d.target - d.current))} to go`) : "No step count yet today"}</p>
        ${w >= 2 ? `<div class="spark" aria-label="Steps, last 7 days">${bars}</div>` : ""}
      </div>
    </div>
    ${source(d.src === "apple" ? `Apple Health${synced ? ` · synced ${esc(ago(synced))}` : ""}` : d.src === "manual" ? "Typed in by you" : "Apple Health sends steps once it's set up")}`;
  return frame("steps", w, { label: "Steps", ico: "steps", href: "#/steps", body });
}

/* ── sleep ─────────────────────────────────────────────────────────────── */

/** A bedtime (nightOffset counts minutes from 8 PM) as a clock time. */
const clock = (off) => { if (off == null) return "—"; const m = (((Math.round(off) + 1200) % 1440) + 1440) % 1440; return timeText(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`); };

function sleepWidget(ctx, w) {
  const nights = Array.from({ length: 7 }, (_, i) => addDays(ctx.today, i - 6)).map((k) => {
    const d = ctx.days[k];
    return { k, min: d ? sleepMinutes(d) : null, bed: d?.bed ? nightOffset(d.bed) : null, wake: d?.wake || null, src: d?.src?.bed || null };
  });
  const have = nights.filter((n) => n.min != null);
  const last = [...nights].reverse().find((n) => n.min != null);
  const goal = (ctx.g.sleepHours || 7) * 60;
  const avg = have.length ? have.reduce((s, n) => s + n.min, 0) / have.length : null;
  // consistency: how far bedtimes wander (standard deviation), only with 3+ nights
  const beds = have.map((n) => n.bed).filter((b) => b != null);
  const spread = beds.length >= 3 ? Math.round(Math.sqrt(beds.reduce((s, b) => s + (b - beds.reduce((a, x) => a + x, 0) / beds.length) ** 2, 0) / beds.length)) : null;
  const max = Math.max(goal * 1.25, ...have.map((n) => n.min));
  const bars = nights.map((n) => `<li class="${n.min == null ? "none" : n.min >= goal ? "met" : ""}" tabindex="0" ${tip(shortDate(n.k), n.min == null ? "Not logged" : `${dur(n.min)} asleep${n.min >= goal ? " · target met" : ""}`)} aria-label="${esc(`${shortDate(n.k)}: ${n.min == null ? "not logged" : dur(n.min)}`)}"><i style="height:${n.min == null ? 4 : Math.max(8, (n.min / max) * 100)}%"></i><em>${"SMTWTFS"[parseKey(n.k).getDay()]}</em></li>`).join("");
  const body = last ? `<div class="sl">
      <div class="sl-top">
        <p class="w-num"><b data-count>${(last.min / 60).toFixed(1)}</b><span>h ${last.k === ctx.today ? "last night" : `on ${esc(shortDate(last.k))}`}</span></p>
        <p class="w-line">${esc(clock(last.bed))} → ${esc(last.wake ? timeText(last.wake) : "—")}</p>
      </div>
      <ol class="sl-bars" style="--goal:${((goal / max) * 100).toFixed(1)}%" aria-label="Sleep, last 7 nights">${bars}</ol>
      <p class="w-line">${avg != null ? `Average ${esc(dur(Math.round(avg)))} over ${plural(have.length, "night")}` : ""}${spread != null ? ` · bedtimes within ±${esc(dur(spread))}` : ""}</p>
    </div>${source(nights.some((n) => n.src === "apple") ? "Your logs; Apple Health filled the nights you didn't log" : "Logged by you")}`
    : empty({ ico: "moon", title: "No sleep logged this week", text: "Add last night's bedtime and wake time.", action: `<button type="button" class="btn" data-act="log" data-key="${ctx.today}">${icon("plus")}<span>Log last night</span></button>` });
  return frame("sleep", w, { label: "Sleep", ico: "moon", href: "#/sleep", body });
}

/* ── nutrition ─────────────────────────────────────────────────────────── */

function nutritionWidget(ctx, w) {
  const d = ctx.days[ctx.today] || {};
  const g = ctx.g;
  const status = foodStatus(d);
  const kcal = d.kcal ?? null, protein = d.protein ?? null;
  const meals = (ctx.state.library?.meals || []).slice(0, w >= 2 ? 3 : 2);
  const row = (label, v, target, unit, color) => `<div class="nu-row"><span>${label}</span><b data-count>${v == null ? "—" : fmtInt(Math.round(v))}</b><em>${v == null ? "" : `of ${fmtInt(target)}${unit}`}</em>${meter(v == null ? 0 : v / target, `${label} toward the target`, color)}</div>`;
  const body = `<div class="nu">
      ${row("Calories", kcal, g.kcalTarget, "", "var(--a-health)")}
      ${row("Protein", protein, g.protein, " g", "#F08A78")}
      <p class="w-line">${status === "complete" ? "Today's food is marked complete" : kcal != null ? "Still logging: totals so far" : "Nothing logged yet today"}</p>
      <div class="w-acts"><button type="button" class="w-act" data-act="food-add" data-key="${ctx.today}">${icon("plus")}<span>Add food</span></button>${meals.map((m) => `<button type="button" class="w-act ghost" data-act="meal-log" data-id="${esc(m.id)}">${esc(m.name)}</button>`).join("")}</div>
    </div>${source("Your food diary")}`;
  return frame("nutrition", w, { label: "Nutrition", ico: "fork", href: "#/nutrition", body });
}

/* ── training ──────────────────────────────────────────────────────────── */

function trainingWidget(ctx, w) {
  const days = ctx.days, k = ctx.today;
  const ws = addDays(k, -((parseKey(k).getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const plan = ctx.g.plan;
  const dots = week.map((x) => {
    const done = !!days[x]?.workout, planned = plannedFor(plan, x);
    const cls = done ? "done" : x > k ? (planned && planned !== "rest" ? "plan" : "rest") : planned === "rest" ? "rest" : planned ? "miss" : "";
    return `<li class="${cls}${x === k ? " today" : ""}" tabindex="0" ${tip(shortDate(x), done ? "Trained" : planned ? (planned === "rest" ? "Rest day" : `Planned: ${planned}`) : "Nothing planned")} aria-label="${esc(`${shortDate(x)}: ${done ? "trained" : planned ? (planned === "rest" ? "rest day" : `planned: ${planned}`) : "nothing planned"}`)}"><i></i><em>${"MTWTFSS"[(parseKey(x).getDay() + 6) % 7]}</em></li>`;
  }).join("");
  const n = workoutsIn(days, ws, k).length;
  const streak = workoutStreak(days, k);
  let lastK = null;
  for (let i = 0; i < 60 && !lastK; i++) { const x = addDays(k, -i); if (days[x]?.workout) lastK = x; }
  const lastW = lastK ? (days[lastK].workouts || [])[0] : null;
  const today = plannedFor(plan, k);
  const body = `<div class="tr">
      <p class="w-num"><b data-count>${n}</b><span>${n === 1 ? "session" : "sessions"} this week${streak > 1 ? ` · ${streak} days in a row` : ""}</span></p>
      <ol class="tr-week" aria-label="This week">${dots}</ol>
      <p class="w-line">${today ? (today === "rest" ? "Today is a rest day in your plan" : `Planned today: ${esc(today)}`) : "No training plan for today"}${lastK ? ` · last ${esc(lastK === k ? "today" : relDays(lastK, k))}${lastW?.type ? ` (${esc(lastW.type)})` : ""}` : ""}</p>
      <div class="w-acts"><button type="button" class="w-act" data-act="workout-open" data-key="${k}">${icon("plus")}<span>Log a workout</span></button><button type="button" class="w-act ghost" data-act="lifts-open" data-key="${k}">Lift log</button></div>
    </div>${source("Workouts from Apple Health and the ones you log")}`;
  return frame("training", w, { label: "Training", ico: "dumbbell", href: "#/fitness", body });
}

/* ── habits ────────────────────────────────────────────────────────────── */

function habitsWidget(ctx, w) {
  const src = sourcesFor(ctx);
  const rows = list(ctx.state, "habit").filter((h) => !h.paused).map((h) => ({ h, s: habitStatus(h, ctx.today, src) })).filter((x) => x.s.scheduledToday);
  if (!rows.length) return frame("habits", w, { label: "Habits", ico: "repeat", href: "#/habits", body: empty({ ico: "repeat", title: "No habits for today", text: "A habit can count itself from data you already keep, or be ticked here.", action: `<a class="btn" href="#/habits">${icon("plus")}<span>Add a habit</span></a>` }) });
  const met = rows.filter((x) => x.s.metToday).length;
  const items = rows.slice(0, w >= 2 ? 8 : 5).map(({ h, s }) => {
    const linked = !!h.link;
    const ctl = h.kind === "check" && !linked
      ? `<button type="button" class="ck${s.metToday ? " on" : ""}" data-act="habit-tick" data-id="${esc(h.id)}" aria-pressed="${!!s.metToday}" aria-label="${esc(`${s.metToday ? "Undo" : "Done"}: ${h.title}`)}">${ck()}</button>`
      : `<span class="ck${s.metToday ? " on" : ""} auto" title="${esc(linked ? `Counted from ${h.link}` : "Logged on the Habits page")}">${ck()}</span>`;
    return `<li class="hb-w${s.metToday ? " met" : ""}" id="hw-${esc(h.id)}">${ctl}<span class="hb-wt"><b>${esc(h.title)}</b><em>${esc(linked ? `from ${h.link}` : s.weekTarget ? `${s.weekMet}/${s.weekTarget} this week` : s.run > 1 ? `${s.run} in a row` : h.kind === "check" ? "" : `${h.target || ""} ${h.unit || ""}`.trim())}</em></span></li>`;
  }).join("");
  const body = `<div class="hbw">
      <div class="hbw-top">${ring(met / rows.length, { size: 62, stroke: 6, color: "var(--a-goals)", mid: `<b data-count>${met}</b><small>of ${rows.length}</small>`, label: `${met} of ${rows.length} habits done today` })}<p class="w-line">${met === rows.length ? "Every habit for today is done" : `${plural(rows.length - met, "habit")} to go today`}</p></div>
      <ul class="hbw-list">${items}</ul>
    </div>`;
  return frame("habits", w, { label: "Habits", ico: "repeat", href: "#/habits", body });
}

/* ── goals ─────────────────────────────────────────────────────────────── */

function goalsWidget(ctx, w) {
  const src = sourcesFor(ctx);
  const goals = list(ctx.state, "goal").filter((g) => g.status === "active").sort((a, b) => ({ high: 0, medium: 1, low: 2 }[a.priority] - { high: 0, medium: 1, low: 2 }[b.priority]) || String(a.target || "9").localeCompare(String(b.target || "9"))).slice(0, w >= 3 ? 4 : w >= 2 ? 3 : 2);
  if (!goals.length) return frame("goals", w, { label: "Goals", ico: "goals", href: "#/goals", body: empty({ ico: "goals", title: "No active goals", text: "Define what you're working toward, or start from the 2027 plan.", action: `<a class="btn" href="#/plan">${icon("plus")}<span>Plan 2027</span></a>` }) });
  const rows = goals.map((g) => {
    const p = goalProgress(g, src);
    return `<li class="gwi"><a href="#/goals?open=${esc(g.id)}">${ring(p.frac, { size: 46, stroke: 5, color: `var(--a-${["health", "appearance", "time", "mind", "wealth", "lifestyle"].includes(g.area) ? g.area : "goals"})`, mid: p.frac == null ? "" : `<b>${Math.round(p.frac * 100)}</b>`, label: p.label })}<span><b>${esc(g.title)}</b><em>${esc(p.label)}${g.target ? ` · by ${esc(shortDate(g.target))}` : ""}</em></span></a></li>`;
  }).join("");
  return frame("goals", w, { label: "Goals", ico: "goals", href: "#/goals", body: `<ul class="gw-list${w >= 3 ? " cols" : ""}">${rows}</ul>` });
}

/* ── focus time ────────────────────────────────────────────────────────── */

function focusWidget(ctx, w) {
  const hq = hqOf(ctx.state);
  const entries = list(ctx.state, "timeentry");
  const run = running(entries);
  const t = timeTotals(entries, hq.time.categories, ctx.today, ctx.today);
  const goal = hq.time.focusGoalMin || 0;
  const cat = run ? hq.time.categories.find((c) => c.id === run.category) : null;
  const body = `<div class="fo">
      ${ring(goal ? t.focus / goal : t.total ? 1 : null, { size: 64, stroke: 7, color: "var(--a-time)", mid: `<b data-count>${Math.round(t.focus / 6) / 10}</b><small>h</small>`, label: "Focus time today" })}
      <div class="fo-r">
        ${run ? `<p class="fo-live"><i class="live-dot" aria-hidden="true"></i>Recording ${esc(run.note || cat?.name || "time")}<span class="fo-clock" data-since="${esc(run.start)}">${esc(dur(Math.round(entryMinutes(run))))}</span></p>` : `<p class="w-line">${t.total ? `${esc(dur(Math.round(t.total)))} recorded today` : "Nothing recorded today"}${goal ? ` · goal ${esc(dur(goal))} of focus` : ""}</p>`}
        <div class="w-acts">${run ? `<button type="button" class="w-act stop" data-act="timer-stop">${icon("stop")}<span>Stop</span></button>` : `<button type="button" class="w-act" data-act="timer-start" data-cat="strategic" data-focus="1">${icon("play")}<span>Start focus</span></button><button type="button" class="w-act ghost" data-act="timer-open">Other…</button>`}</div>
      </div>
    </div>`;
  return frame("focus", w, { label: "Focus time", ico: "timer", href: "#/tracking", body });
}

/* ── money ─────────────────────────────────────────────────────────────── */

function spendingWidget(ctx, w) {
  const hq = hqOf(ctx.state);
  const txns = list(ctx.state, "txn");
  const cur = hq.wealth.currency;
  if (!txns.length) return frame("spending", w, { label: "Spending", ico: "wallet", href: "#/cashflow", body: empty({ ico: "wallet", title: "No transactions yet", text: "Import a bank file or connect SimpleFIN to see spending here.", action: `<a class="btn" href="#/transactions">Import</a>` }) });
  const a = monthStart(ctx.today);
  const accounts = list(ctx.state, "account");
  const now = cashFlow(txns, a, ctx.today, { accounts, base: cur, fx: hq.wealth.fx });
  // the same days of last month, for a fair comparison
  const pa = prevMonth(a), elapsed = daysBetween(a, ctx.today);
  const then = cashFlow(txns, pa, addDays(pa, elapsed), { accounts, base: cur, fx: hq.wealth.fx });
  const cats = Object.entries(now.byCat).sort((x, y) => y[1] - x[1]).slice(0, w >= 2 ? 4 : 3);
  const top = cats[0]?.[1] || 1;
  const diff = then.n ? now.spending - then.spending : null;
  const body = `<div class="sp">
      <p class="w-num"><b data-count>${esc(money(now.spending, cur, { cents: false }).replace(/^[^\d−-]+/, ""))}</b><span>spent this month</span></p>
      <p class="w-line${diff != null && diff > 0 ? " warn" : diff != null ? " ok" : ""}">${diff == null ? "No transactions in the same days of last month" : `${money(Math.abs(diff), cur, { cents: false })} ${diff > 0 ? "more" : "less"} than by this day last month`}</p>
      <ul class="sp-cats">${cats.map(([c, v]) => `<li ${tip(c, `${money(v, cur, { cents: false })} this month`, `${Math.round((v / Math.max(1, cats.reduce((s2, x) => s2 + x[1], 0))) * 100)}% of the top categories`)}><span>${esc(c)}</span><b>${esc(money(v, cur, { cents: false }))}</b>${meter(v / top, c, "var(--a-wealth)")}</li>`).join("")}</ul>
    </div>${source(`Recorded transactions${now.unconverted.length ? ` · ${now.unconverted.length} in another currency not counted` : ""}`)}`;
  return frame("spending", w, { label: "Spending", ico: "wallet", href: "#/cashflow", body });
}

function billsWidget(ctx, w) {
  const hq = hqOf(ctx.state);
  const soon = billsSoon(list(ctx.state, "bill"), ctx.today, 21).slice(0, w >= 2 ? 5 : 3);
  if (!soon.length) return frame("bills", w, { label: "Bills", ico: "receipt", href: "#/bills", body: `<p class="w-empty">${icon("check")}<span>No bills due in the next three weeks.</span></p>` });
  const rows = soon.map((x) => `<li class="${x.inDays < 0 ? "late" : x.inDays <= 3 ? "soon" : ""}"><span class="bl-d"><b>${x.inDays < 0 ? "!" : x.inDays}</b><em>${x.inDays < 0 ? "late" : x.inDays === 1 ? "day" : "days"}</em></span><span class="bl-t"><b>${esc(x.b.name)}</b><em>${esc(shortDate(x.due))}${x.b.autopay ? " · autopay" : ""}</em></span><b class="bl-a">${x.b.amount != null ? esc(money(x.b.amount, x.b.currency || hq.wealth.currency)) : ""}</b></li>`).join("");
  return frame("bills", w, { label: "Upcoming bills", ico: "receipt", href: "#/bills", body: `<ul class="bl-list">${rows}</ul>` });
}

/* ── email ─────────────────────────────────────────────────────────────── */

function inboxWidget(ctx, w) {
  const s = inboxCache.summary;
  if (!s) return frame("inbox", w, { label: "Inbox", ico: "mail", href: "#/inbox", body: `<span class="skel" style="height:22px;width:60%"></span><span class="skel" style="height:14px"></span><span class="skel" style="height:14px;width:80%"></span>` });
  if (!s.accounts?.length) return frame("inbox", w, { label: "Inbox", ico: "mail", href: "#/inbox", body: empty({ ico: "mail", title: "No email connected", text: "Connect Gmail on the Get connected page; nothing is read until you do.", action: `<a class="btn" href="#/activate">Get connected</a>` }) });
  const cats = s.counts?.cats || {};
  const tile = (n, label, href, cls = "") => `<a class="ib-t ${cls}" href="${href}"><b data-count>${n ?? 0}</b><span>${label}</span></a>`;
  const needs = (s.needsReply || []).slice(0, w >= 2 ? 3 : 2);
  const body = `<div class="ibw">
      <div class="ib-tiles">${tile(cats.action, "need a reply", "#/inbox?cat=action", cats.action ? "hot" : "")}${tile(cats.important, "important", "#/inbox?cat=important")}${tile(cats.awaiting, "waiting on others", "#/inbox?cat=awaiting")}${w >= 2 ? tile(s.counts?.unread, "unread", "#/inbox") : ""}</div>
      ${needs.length ? `<ul class="ib-list">${needs.map((t) => `<li><a href="${esc(threadHref(t.id))}"><b>${esc(senderName(t.from))}</b><span>${esc(t.subject || "(no subject)")}</span></a></li>`).join("")}</ul>` : ""}
    </div>${source(`${plural(s.accounts.length, "account")}${s.accounts.some((a) => a.synthetic) ? " · includes invented test data" : ""}`)}`;
  return frame("inbox", w, { label: "Inbox", ico: "mail", href: "#/inbox", body });
}

/* ── travel, reflection, business ──────────────────────────────────────── */

function travelWidget(ctx, w) {
  const v = tripsView(list(ctx.state, "trip"), ctx.today);
  const t = v.next;
  if (!t) return frame("travel", w, { label: "Travel", ico: "plane", href: "#/travel", body: `<p class="w-empty">${icon("plane")}<span>No trips planned. Ideas live on the Travel page.</span></p>` });
  const n = daysBetween(ctx.today, t.start);
  const body = `<div class="tv">
      <p class="tv-n">${v.current ? `<b>Day ${daysBetween(t.start, ctx.today) + 1}</b><span>of ${daysBetween(t.start, t.end || t.start) + 1}</span>` : `<b data-count>${n}</b><span>${n === 1 ? "day" : "days"} to go</span>`}</p>
      <p class="tv-t"><b>${esc(t.title || t.destination || "Trip")}</b><em>${esc(shortDate(t.start))}${t.end && t.end !== t.start ? ` – ${esc(shortDate(t.end))}` : ""}${t.destination && t.title ? ` · ${esc(t.destination)}` : ""}</em></p>
      ${v.upcoming.length > 1 && w >= 2 ? `<p class="w-line">Then ${esc(v.upcoming[1].title || v.upcoming[1].destination || "another trip")} on ${esc(shortDate(v.upcoming[1].start))}</p>` : ""}
    </div>`;
  return frame("travel", w, { label: "Travel", ico: "plane", href: "#/travel", body });
}

function reflectionWidget(ctx, w) {
  const hq = hqOf(ctx.state);
  const evening = dayMinutes() >= 17 * 60;
  const mode = evening ? "evening" : "morning";
  const prompts = hq.mind.promptsOn ? hq.mind.prompts[mode] : [];
  const prompt = prompts.length ? prompts[(parseKey(ctx.today).getDate()) % prompts.length] : evening ? "How did today go?" : "What matters most today?";
  const done = list(ctx.state, "journal").some((j) => j.date === ctx.today && !j.draft && (j.mode === mode || j.mode === "free"));
  const body = `<form class="rfw" data-form="w-reflect" data-mode="${mode}">
      <label class="rf-q" for="rf-a">${esc(prompt)}</label>
      <textarea id="rf-a" name="a" rows="${w >= 2 ? 3 : 2}" maxlength="4000" placeholder="A line or two…" data-p="${esc(prompt)}"></textarea>
      <div class="rf-f"><span class="hint small">${icon("lock")} Private · never scored, never sent to AI</span><button type="submit" class="btn">${done ? "Add to today" : "Save"}</button></div>
    </form>`;
  return frame("reflection", w, { label: evening ? "Evening reflection" : "Morning reflection", ico: "journal", href: "#/journal", body });
}

function businessWidget(ctx, w) {
  const rows = list(ctx.state, "bizmetric");
  if (!rows.length) return frame("business", w, { label: "Business", ico: "briefcase", href: "#/business", body: `<p class="w-empty">${icon("briefcase")}<span>Selected Specular HQ numbers appear here once you add or import them. Ash HQ doesn't manage business tasks.</span></p>` });
  const latest = {};
  for (const r of rows) if (!latest[r.metric] || r.period > latest[r.metric].period) latest[r.metric] = r;
  const hq = hqOf(ctx.state);
  const body = `<ul class="bz">${Object.values(latest).slice(0, w >= 2 ? 4 : 3).map((r) => `<li><span>${esc(r.label || r.metric)}</span><b>${r.metric === "hours" ? esc(`${r.value} h`) : esc(money(r.value, hq.wealth.currency, { cents: false }))}</b><em>${esc(r.period)}</em></li>`).join("")}</ul>${source("Entered or imported by you")}`;
  return frame("business", w, { label: "Business", ico: "briefcase", href: "#/business", body });
}

/* ── the registry ──────────────────────────────────────────────────────── */

export const WIDGET_DEFS = {
  hydration: { label: "Hydration", dept: "health", ico: "water", sizes: [1, 2], render: hydrationWidget },
  steps: { label: "Steps", dept: "health", ico: "steps", sizes: [1, 2], render: stepsWidget },
  sleep: { label: "Sleep", dept: "health", ico: "moon", sizes: [1, 2], render: sleepWidget },
  nutrition: { label: "Nutrition", dept: "health", ico: "fork", sizes: [1, 2], render: nutritionWidget },
  training: { label: "Training", dept: "health", ico: "dumbbell", sizes: [1, 2], render: trainingWidget },
  habits: { label: "Habits", dept: "goals", ico: "repeat", sizes: [1, 2], render: habitsWidget },
  goals: { label: "Goals", dept: "goals", ico: "goals", sizes: [1, 2, 3, 4], render: goalsWidget },
  focus: { label: "Focus time", dept: "time", ico: "timer", sizes: [1, 2], render: focusWidget },
  spending: { label: "Spending", dept: "wealth", ico: "wallet", sizes: [1, 2], render: spendingWidget },
  bills: { label: "Upcoming bills", dept: "wealth", ico: "receipt", sizes: [1, 2], render: billsWidget },
  inbox: { label: "Inbox", dept: "overview", ico: "mail", sizes: [1, 2], render: inboxWidget },
  travel: { label: "Travel", dept: "travel", ico: "plane", sizes: [1, 2], render: travelWidget }, // replaced by travelmore.js's (Travel Mode, bookings, countdown)
  reflection: { label: "Reflection", dept: "mind", ico: "journal", sizes: [1, 2], render: reflectionWidget },
  business: { label: "Business", dept: "wealth", ico: "briefcase", sizes: [1, 2], render: businessWidget },
};

/** The recommended layouts: the day first, then health, then the rest. Hidden widgets are the ones left out. */
export const RECOMMENDED = {
  desktop: [
    { id: "brief", w: 4 }, { id: "agenda", w: 2 }, { id: "hydration", w: 2 }, { id: "priorities", w: 1 }, { id: "habits", w: 1 }, { id: "steps", w: 1 }, { id: "sleep", w: 1 },
    { id: "goals", w: 2 }, { id: "nutrition", w: 1 }, { id: "training", w: 1 }, { id: "inbox", w: 2 }, { id: "focus", w: 1 }, { id: "bills", w: 1 },
    { id: "insights", w: 2 }, { id: "spending", w: 1 }, { id: "travel", w: 1 }, { id: "attention", w: 2 }, { id: "reflection", w: 2 },
    { id: "subscriptions", w: 1 }, { id: "networth", w: 1 }, { id: "owed", w: 1 }, { id: "loans", w: 1 }, { id: "moneyalerts", w: 2 },
  ],
  // phones: the things you tap most come first; quick numbers sit side by side as half-width tiles (w: 1)
  mobile: [
    { id: "brief", w: 4 }, { id: "hydration", w: 4 }, { id: "steps", w: 1 }, { id: "sleep", w: 1 }, { id: "habits", w: 4 }, { id: "agenda", w: 4 },
    { id: "priorities", w: 4 }, { id: "focus", w: 1 }, { id: "training", w: 1 }, { id: "nutrition", w: 4 }, { id: "inbox", w: 4 }, { id: "goals", w: 4 },
    { id: "bills", w: 4 }, { id: "attention", w: 4 }, { id: "insights", w: 4 }, { id: "reflection", w: 4 },
    { id: "travel", w: 4 }, { id: "subscriptions", w: 4 }, { id: "owed", w: 4 }, { id: "networth", w: 4 },
  ],
};
