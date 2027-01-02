/* ──────────────────────────────────────────────────────────────────────────
   Goals → Goals, Habits (Achievements keeps its own page), and Overview →
   Weekly review.

   A goal measures itself from milestones, a number you update, or a number
   another department already keeps. Changing a goal's target is recorded as
   a revision, so its history still says what you were aiming for then.
   Habits read existing data where they can; days a habit doesn't ask for,
   optional and paused habits never count against you.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, chip, bar, dur, hours, money, plural, relDays, shortDate, timeText, WD, WD_LONG, MO, MO_LONG } from "./kit.js";
import { celebrate } from "../motion.js";
import { R, H, list, byId, saveRecord, patchRecord } from "./registry.js";
import { hqOf, GOAL_AREAS } from "./records.js";
import { habitStatus, habitMet, habitScheduled, habitValue, goalProgress, timeElapsed, quietGoals, explainProgress } from "./goals.js";
import { sourcesFor } from "./bridge.js";
import { addDays, parseKey, daysBetween, isKey, weekdayOf, dayKey } from "./recur.js";
import { taskBuckets, timeTotals, eventsBetween } from "./time.js";
import { mindfulTotals, journalDays } from "./mind.js";
import { cashFlow, billsSoon } from "./wealth.js";
import { renewalsSoon } from "./lifestyle.js";
import { dayAt, dayScore } from "../metrics.js";
import { readingDay } from "../reading.js";

const AREA_DEPT = Object.fromEntries(GOAL_AREAS.map((a) => [a.id, a.dept]));
const LINK_LABEL = { weight: "your weight log", "reading-total": "your reading log", "books-done": "books you've finished", savings: "your savings goal", networth: "your recorded balances", debt: "your card and loan balances", "focus-week": "your time log" };
const HABIT_LINK = { reading: "Reading", workout: "Workouts", grooming: "Grooming routine", focus: "Focus time", meditation: "Meditation", journal: "Journal", steps: "Steps", water: "Water", sleep: "Sleep" };
const weekStart = (k) => addDays(k, -((weekdayOf(k) + 6) % 7));

/* ── Goals ─────────────────────────────────────────────────────────────── */

function goalCard(ctx, g, src) {
  const k = ctx.today;
  const p = goalProgress(g, src);
  const te = timeElapsed(g, k);
  const quiet = quietGoals([g], k).length > 0;
  const ms = g.milestones || [];
  return `<li class="card goal" data-d="${AREA_DEPT[g.area] || "goals"}">
    <div class="goal-h">
      <button type="button" class="linkish" data-act="hq-edit" data-kind="goal" data-id="${esc(g.id)}"><b>${esc(g.title)}</b><span>${[g.area, g.horizon === "multi-year" ? "multi-year" : g.horizon === "open" ? "open-ended" : `this ${g.horizon}`, g.target ? `by ${shortDate(g.target)}${g.target.slice(0, 4) !== k.slice(0, 4) ? ` ${g.target.slice(0, 4)}` : ""}` : ""].filter(Boolean).map(esc).join(" · ")}</span></button>
      <span class="goal-c">${g.priority === "high" ? chip("High priority", "acc") : ""}${g.status !== "active" ? chip(g.status, g.status === "completed" ? "ok" : "") : ""}${quiet ? chip("Quiet for 3 weeks", "calm") : ""}</span>
    </div>
    ${g.parent && byId(ctx.state, "goal", g.parent) ? `<p class="goal-up">${icon("map")}Part of <b>${esc(byId(ctx.state, "goal", g.parent).title)}</b></p>` : ""}
    ${g.measure !== "done" ? `<div class="goal-p"><span class="goal-bar">${bar(p.frac, p.label)}${te != null && g.status === "active" ? `<i class="goal-tm" style="left:${te * 100}%" title="${Math.round(te * 100)}% of the time to the target date has passed"></i>` : ""}</span><span class="goal-l"><b>${esc(p.label)}</b>${g.measure === "linked" && LINK_LABEL[g.link] ? `<em>from ${LINK_LABEL[g.link]}</em>` : g.measure === "number" ? `<em>numbers you log</em>` : ""}</span></div>` : ""}
    <p class="goal-ex">${esc(explainProgress(g, src))}</p>
    ${te != null && g.status === "active" && g.measure !== "done" ? `<p class="goal-t">${Math.round(te * 100)}% of the time to ${shortDate(g.target)} has passed. Context, not a verdict.</p>` : ""}
    ${ms.length ? `<ul class="cl-items goal-ms">${ms.map((m) => `<li><button type="button" class="cl-i${m.done ? " on" : ""}" data-act="goal-ms" data-id="${esc(g.id)}" data-m="${esc(m.id)}" aria-pressed="${!!m.done}"><span class="box">${m.done ? icon("check") : ""}</span>${esc(m.title)}${m.done && m.doneOn ? `<em>${shortDate(m.doneOn)}</em>` : m.due ? `<em>due ${relDays(m.due, k)}</em>` : ""}</button></li>`).join("")}</ul>` : ""}
    ${g.measure === "number" && g.status === "active" ? `<form class="mt-add" data-form="goal-log" data-id="${esc(g.id)}"><input name="value" inputmode="decimal" placeholder="Today's number${g.unit ? ` (${esc(g.unit)})` : ""}" aria-label="Log a value"><button type="submit" class="btn sm">Log</button></form>` : ""}
    ${(g.dependsOn || []).length ? `<p class="goal-dep">${icon("link")}Waits on ${g.dependsOn.map((id) => { const d = byId(ctx.state, "goal", id); return d ? `<b class="${d.status === "completed" ? "ok" : ""}">${esc(d.title)}${d.status === "completed" ? " (done)" : ""}</b>` : ""; }).filter(Boolean).join(", ")}</p>` : ""}
    ${g.motivation ? `<p class="goal-why">“${esc(g.motivation)}”</p>` : ""}
    ${g.status === "active" ? `<div class="goal-a"><button type="button" class="btn sm ghost" data-act="goal-complete" data-id="${esc(g.id)}">Mark complete</button>${(g.revisions || []).length ? `<span class="hint small">${plural(g.revisions.length, "revision")}</span>` : ""}</div>` : ""}
    ${g.status === "completed" && g.completedOn ? `<p class="goal-t">Completed ${shortDate(g.completedOn)}${g.reflection ? ` · “${esc(g.reflection)}”` : ""}</p>` : ""}
  </li>`;
}

R.pages.goals = {
  title: "Goals",
  render: (ctx) => {
    const st = ctx.state, src = sourcesFor(ctx);
    const all = list(st, "goal");
    const f = ["active", "planned", "paused", "completed"].includes(ctx.params?.s) ? ctx.params.s : "active";
    const timeline = ctx.params?.v === "timeline";
    const counts = Object.fromEntries(["active", "planned", "paused", "completed"].map((s) => [s, all.filter((g) => g.status === s).length]));
    const order = { high: 0, medium: 1, low: 2 };
    const hz = ["week", "month", "quarter", "year", "long"].includes(ctx.params?.h) ? ctx.params.h : "all";
    const inHz = (g) => hz === "all" || (hz === "long" ? ["multi-year", "open"].includes(g.horizon) : g.horizon === hz);
    const shown = all.filter((g) => g.status === f && inHz(g)).sort((a, b) => order[a.priority] - order[b.priority] || (a.target || "9999").localeCompare(b.target || "9999"));
    return `${header(ctx, { title: "Goals", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="goal" data-preset='${esc(JSON.stringify({ status: "active", start: ctx.today, measure: "milestones" }))}'>${icon("plus")}<span>Set a goal</span></button>` })}
    <div class="goal-bar-row"><nav class="tabs ttabs" aria-label="Goal status">${["active", "planned", "paused", "completed"].map((s) => `<button type="button" class="tab${s === f && !timeline ? " on" : ""}" data-act="goal-filter" data-s="${s}" aria-pressed="${s === f && !timeline}">${s[0].toUpperCase() + s.slice(1)}${counts[s] ? `<em>${counts[s]}</em>` : ""}</button>`).join("")}</nav>
      <span class="seg" role="group" aria-label="Horizon">${[["all", "All"], ["week", "Week"], ["month", "Month"], ["quarter", "Quarter"], ["year", "Year"], ["long", "Longer"]].map(([v, l]) => `<button type="button" data-act="goal-hz" data-v="${v}" aria-pressed="${v === hz}">${l}</button>`).join("")}</span>
      <a class="btn sm ghost" href="#/lifemap">${icon("map")}<span>Life Map</span></a><a class="btn sm ghost" href="#/plan">${icon("target")}<span>Year plan</span></a>
      <button type="button" class="btn sm${timeline ? " primary" : " ghost"}" data-act="goal-timeline">${icon("history")}<span>Timeline</span></button></div>
    ${!timeline && f === "active" ? upcomingMilestones(ctx, all) : ""}
    ${timeline ? goalTimeline(ctx, all, src) : shown.length ? `<ul class="goals">${shown.map((g) => goalCard(ctx, g, src)).join("")}</ul>`
      : `<section class="card">${empty({ ico: "goals", title: f === "active" ? "No active goals" : `Nothing ${f}`, text: f === "active" ? "Pick one thing that matters. Measure it by milestones, a number you update, or a number Ash HQ already keeps (weight, reading, savings, net worth, focus time)." : "" })}</section>`}
    <p class="hint small">The small mark on a progress bar shows how much of the time to the target date has passed. Changing a target is kept as a revision, so earlier progress isn't rewritten.</p>`;
  },
};
R.acts["goal-filter"] = (el) => { H.setRouteParams({ ...(H.ctx().params || {}), s: el.dataset.s, v: undefined }); return false; };
R.acts["goal-hz"] = (el) => { H.setRouteParams({ ...(H.ctx().params || {}), h: el.dataset.v === "all" ? undefined : el.dataset.v }); return false; };

/** The next milestones with dates across active goals: what's coming, in order. */
function upcomingMilestones(ctx, all) {
  const k = ctx.today;
  const rows = all.filter((g) => g.status === "active").flatMap((g) => (g.milestones || []).filter((m) => !m.done && m.due).map((m) => ({ g, m }))).sort((a, b) => a.m.due.localeCompare(b.m.due)).slice(0, 5);
  if (!rows.length) return "";
  return `<section class="card up-ms"><h2 data-ico="target">Coming up <span class="sub">milestones with dates</span></h2><ul>${rows.map(({ g, m }) => `<li class="${m.due < k ? "late" : ""}"><button type="button" class="ck" data-act="goal-ms" data-id="${esc(g.id)}" data-m="${esc(m.id)}" aria-label="${esc(`Done: ${m.title}`)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg></button><span><b>${esc(m.title)}</b><em>${esc(g.title)}</em></span><time>${m.due < k ? "overdue · " : ""}${esc(relDays(m.due, k))}</time></li>`).join("")}</ul></section>`;
}
R.acts["goal-timeline"] = () => { H.setRouteParams(H.ctx().params?.v === "timeline" ? {} : { v: "timeline" }); return false; };

/** Goals on a time axis: start to target, today marked, milestones as dots, dependencies named. */
function goalTimeline(ctx, all, src) {
  const k = ctx.today;
  const gs = all.filter((g) => g.status !== "archived" && (g.start || g.target)).sort((a, b) => (a.start || a.target).localeCompare(b.start || b.target));
  const undated = all.filter((g) => g.status !== "archived" && !g.start && !g.target);
  if (!gs.length) return `<section class="card">${empty({ ico: "history", title: "Nothing to place on a timeline", text: "Give goals a start or a target date and they line up here." })}</section>`;
  const lo = [k, ...gs.map((g) => g.start || g.target)].sort()[0];
  const hi = [k, ...gs.map((g) => g.target || g.start), ...gs.flatMap((g) => (g.milestones || []).map((m) => m.due).filter(Boolean))].sort().at(-1);
  const span = Math.max(30, daysBetween(lo, hi));
  const X = (d) => `${(daysBetween(lo, d) / span) * 100}%`;
  const years = [];
  for (let y = Number(lo.slice(0, 4)); y <= Number(hi.slice(0, 4)); y++) for (const m of [1, 4, 7, 10]) { const d = `${y}-${String(m).padStart(2, "0")}-01`; if (d >= lo && d <= hi) years.push(d); }
  return `<section class="card gtl"><div class="gtl-axis">${years.map((d) => `<span style="left:${X(d)}">${d.slice(5, 7) === "01" ? d.slice(0, 4) : `Q${(Number(d.slice(5, 7)) + 2) / 3}`}</span>`).join("")}</div>
    <ul class="gtl-rows">${gs.map((g) => {
      const a = g.start || g.target, b = g.target || g.start;
      const p = goalProgress(g, src);
      const deps = (g.dependsOn || []).map((id) => byId(ctx.state, "goal", id)?.title).filter(Boolean);
      return `<li data-d="${AREA_DEPT[g.area] || "goals"}"><button type="button" class="gtl-n linkish" data-act="hq-edit" data-kind="goal" data-id="${esc(g.id)}"><b>${esc(g.title)}</b><span>${esc([g.status, deps.length ? `waits on ${deps.join(", ")}` : ""].filter(Boolean).join(" · "))}</span></button>
        <span class="gtl-track"><i class="gtl-now" style="left:${X(k)}" aria-hidden="true"></i><span class="gtl-bar${g.status === "completed" ? " done" : g.status === "paused" ? " paused" : ""}" style="left:${X(a)};width:calc(${X(b)} - ${X(a)} + 6px)" title="${esc(`${shortDate(a)} → ${shortDate(b)}${p.frac != null ? ` · ${Math.round(p.frac * 100)}%` : ""}`)}">${p.frac != null ? `<i style="width:${p.frac * 100}%"></i>` : ""}</span>${(g.milestones || []).filter((m) => m.due).map((m) => `<i class="gtl-ms${m.done ? " done" : ""}" style="left:${X(m.due)}" title="${esc(`${m.title}: ${shortDate(m.due)}${m.done ? " (done)" : ""}`)}"></i>`).join("")}</span></li>`;
    }).join("")}</ul>
    <p class="hint small">Bars run from a goal's start to its target date; the fill is its measured progress, and dots are milestones with dates. The line is today.${undated.length ? ` ${plural(undated.length, "goal")} without dates ${undated.length === 1 ? "isn't" : "aren't"} shown.` : ""}</p></section>`;
}
R.acts["goal-ms"] = (el) => {
  const g = byId(H.state(), "goal", el.dataset.id);
  if (!g) return false;
  const k = H.ctx().today;
  const ms = g.milestones.map((m) => (m.id === el.dataset.m ? { ...m, done: !m.done, doneOn: m.done ? undefined : k } : m));
  if (ms.find((m) => m.id === el.dataset.m)?.done) { celebrate(el); if (ms.every((m) => m.done)) H.toast(`Every milestone of “${g.title}” is done`); }
  patchRecord("goal", g.id, { milestones: ms });
  return false;
};
R.forms["goal-log"] = (f) => {
  const g = byId(H.state(), "goal", f.dataset.id);
  const v = Number(String(f.elements.value.value).replace(/[^\d.-]/g, ""));
  if (!g || !f.elements.value.value.trim() || !Number.isFinite(v)) { H.toast("Type a number"); return; }
  const k = H.ctx().today;
  patchRecord("goal", g.id, { log: [...(g.log || []).filter((l) => l.date !== k), { date: k, value: v }].sort((a, b) => a.date.localeCompare(b.date)) });
  H.toast("Logged");
};
R.acts["goal-complete"] = (el) => {
  const g = byId(H.state(), "goal", el.dataset.id);
  if (!g) return false;
  const reflection = prompt(`Marking “${g.title}” complete. Anything you want to remember about it? (optional)`, "");
  if (reflection === null) return false;
  patchRecord("goal", g.id, { status: "completed", completedOn: H.ctx().today, reflection: reflection.trim() || undefined });
  celebrate(el);
  H.toast("Goal completed");
  return false;
};
/* a changed target is a revision, not a rewrite */
R.hooks.goal = (rec, prev) => {
  if (!prev) return rec;
  const notes = [];
  if (prev.targetValue != null && rec.targetValue != null && Number(prev.targetValue) !== Number(rec.targetValue)) notes.push(`Target changed from ${prev.targetValue} to ${rec.targetValue}${rec.unit ? ` ${rec.unit}` : ""}`);
  if (prev.target && rec.target && prev.target !== rec.target) notes.push(`Target date moved from ${prev.target} to ${rec.target}`);
  if (prev.measure && rec.measure && prev.measure !== rec.measure) notes.push(`Now measured by ${rec.measure} (was ${prev.measure})`);
  if (prev.status && rec.status && prev.status !== rec.status) notes.push(`Status: ${prev.status} → ${rec.status}`);
  if (!notes.length) return rec;
  const date = dayKey(); // your day, not the UTC date (which turns over in the evening in the Americas)
  return { ...rec, revisions: [...(rec.revisions || []), ...notes.map((note) => ({ date, note }))] };
};

/* ── Habits ────────────────────────────────────────────────────────────── */

function habitDots(h, today, src) {
  return Array.from({ length: 7 }, (_, i) => {
    const k = addDays(today, i - 6);
    const before = h.start && k < h.start;
    const met = before ? null : habitMet(h, k, src);
    const asked = habitScheduled(h, k) || h.freq === "perWeek" || h.freq === "perMonth";
    const cls = before ? "pre" : met ? "met" : asked ? (k === today ? "today" : "open") : "off";
    return `<span class="hd ${cls}" title="${WD_LONG[parseKey(k).getDay()]}: ${before ? "before it started" : met ? "done" : met === false ? "not met" : asked ? "nothing recorded" : "not asked for"}"><em>${WD[parseKey(k).getDay()][0]}</em></span>`;
  }).join("");
}

R.pages.habits = {
  title: "Habits",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, src = sourcesFor(ctx);
    const habits = list(st, "habit");
    const live = habits.filter((h) => !h.paused);
    const paused = habits.filter((h) => h.paused);
    const row = (h) => {
      const s = habitStatus(h, k, src);
      const v = habitValue(h, k, src);
      const freq = h.freq === "perWeek" ? `${h.times || 1}× a week` : h.freq === "perMonth" ? `${h.times || 1}× a month` : h.freq === "weekdays" ? (h.days || []).map((d) => WD[Number(d)]).join(" ") : "every day";
      const goal = h.kind === "check" ? "" : `${h.target || 1}${h.unit ? ` ${h.unit}` : h.kind === "duration" ? " min" : ""}`;
      return `<li class="card habit">
        <div class="hb-h">
          ${h.link ? `<span class="hb-link" title="Counted from ${esc(HABIT_LINK[h.link] || h.link)}: nothing to tick">${icon("link")}</span>`
            : h.kind === "check" ? `<button type="button" class="rcheck${s.metToday ? " on" : ""}" data-act="habit-tick" data-id="${esc(h.id)}" aria-pressed="${!!s.metToday}" aria-label="${s.metToday ? "Undo today" : `Done today: ${esc(h.title)}`}">${s.metToday ? icon("check") : ""}</button>`
            : `<form class="hb-q" data-form="habit-log" data-id="${esc(h.id)}"><input name="v" inputmode="decimal" value="${v ?? ""}" placeholder="0" aria-label="Today's ${esc(h.unit || "amount")}"><em>${esc(h.unit || (h.kind === "duration" ? "min" : ""))}</em></form>`}
          <button type="button" class="linkish hb-t" data-act="hq-edit" data-kind="habit" data-id="${esc(h.id)}"><b>${esc(h.title)}</b><span>${[freq, goal ? `goal ${goal}` : "", h.link ? `from ${HABIT_LINK[h.link] || h.link}` : "", h.optional ? "optional" : ""].filter(Boolean).map(esc).join(" · ")}</span></button>
          <span class="hb-dots">${habitDots(h, k, src)}</span>
        </div>
        <div class="hb-s">${s.weekTarget ? `<span><b>${s.weekMet}/${s.weekTarget}</b> this week</span>` : ""}${s.run > 1 ? `<span><b>${s.run}</b> in a row</span>` : ""}${s.due ? `<span>${s.rate == null ? `${s.met} times in the last 4 weeks · not counted` : h.freq === "perWeek" || h.freq === "perMonth" ? `on target <b>${s.met}</b> of the last ${plural(s.due, "week")}` : `<b>${s.met}</b> of ${s.due} asked-for days, last 4 weeks`}</span>` : `<span>Just started</span>`}${h.link && v != null && h.kind !== "check" ? `<span>today ${h.link === "sleep" ? `${v}h` : h.link === "water" ? `${Math.round(v)} ml` : v}</span>` : ""}</div>
      </li>`;
    };
    return `${header(ctx, { title: "Habits", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="habit" data-preset='${esc(JSON.stringify({ kind: "check", freq: "daily", start: k }))}'>${icon("plus")}<span>Add a habit</span></button>` })}
    ${live.length ? `<ul class="habits">${live.map(row).join("")}</ul>` : `<section class="card">${empty({ ico: "repeat", title: "No habits yet", text: "A habit can count itself from data you already keep (reading, workouts, meditation, journal, grooming, steps, water, sleep, focus time) or be ticked by hand." })}</section>`}
    ${paused.length ? section("Paused", `<ul class="hq-list">${paused.map((h) => `<li><button type="button" class="hq-row" data-act="hq-edit" data-kind="habit" data-id="${esc(h.id)}"><span class="rt"><b>${esc(h.title)}</b><span>paused · not counted</span></span></button></li>`).join("")}</ul>`, { ico: "pause" }) : ""}
    <p class="hint small">Filled dots: done. Rings: asked for but nothing recorded yet. Dashes: days the habit doesn't ask for. Rest days, optional and paused habits never count against you.</p>`;
  },
};
R.forms["habit-log"] = (f) => {
  const h = byId(H.state(), "habit", f.dataset.id);
  if (!h) return;
  const k = H.ctx().today;
  const raw = f.elements.v.value.trim();
  const log = { ...(h.log || {}) };
  if (raw === "") delete log[k];
  else { const v = Number(raw.replace(/[^\d.]/g, "")); if (!Number.isFinite(v)) { H.toast("Type a number"); return; } log[k] = v; }
  saveRecord("habit", { ...h, log }, { silent: true });
};

/* ── Weekly review (Overview) ──────────────────────────────────────────── */

R.pages.review = {
  title: "Weekly review",
  render: (ctx) => {
    const st = ctx.state, hq = hqOf(st), k = ctx.today, src = sourcesFor(ctx);
    const a = isKey(ctx.params?.w) ? weekStart(ctx.params.w) : weekStart(k);
    const z = addDays(a, 6), end = z > k ? k : z;
    const days = Array.from({ length: daysBetween(a, end) + 1 }, (_, i) => addDays(a, i));
    const c = hq.wealth.currency;
    // health: facts per day, only where something was logged
    // only goals with data count: a missing number is neither a hit nor a miss
    const scored = days.map((d) => dayScore(dayAt(ctx.days, d), ctx.g, d === k)).filter((s) => s.logged);
    const hit = scored.reduce((n, s) => n + s.hit, 0), of = scored.reduce((n, s) => n + s.judged, 0);
    const workouts = days.filter((d) => { const day = ctx.days[d]; return day && ((day.workouts?.length || 0) > 0 || day.workout); }).length;
    const sleeps = days.map((d) => src.sleepHours(d)).filter((v) => v != null);
    const reading = days.reduce((n, d) => n + (readingDay(ctx.days[d], ctx.g, d).min || 0), 0);
    const mind = mindfulTotals(list(st, "mindful"), a, end);
    const jDays = new Set(list(st, "journal").filter((j) => !j.draft && j.date >= a && j.date <= end).map((j) => j.date)).size;
    const tasksDone = list(st, "task").filter((t) => t.status === "done" && t.completedAt && dayKey(t.completedAt) >= a && dayKey(t.completedAt) <= z).length;
    const tt = timeTotals(list(st, "timeentry"), hq.time.categories, a, end);
    const chores = list(st, "chore").reduce((n, ch) => n + (ch.done || []).filter((d) => d >= a && d <= end).length, 0);
    const mo = { accounts: list(st, "account"), base: hqOf(st).wealth.currency, fx: hqOf(st).wealth.fx };
    const flow = cashFlow(list(st, "txn"), a, end, mo);
    const flowPrev = cashFlow(list(st, "txn"), addDays(a, -7), addDays(end, -7), mo);
    const msDone = list(st, "goal").flatMap((g) => (g.milestones || []).filter((m) => m.done && m.doneOn >= a && m.doneOn <= z).map((m) => ({ g, m })));
    const habits = list(st, "habit").filter((h) => !h.paused);
    const habitRows = habits.map((h) => ({ h, n: days.filter((d) => habitMet(h, d, src)).length, asked: days.filter((d) => habitScheduled(h, d)).length }));
    const wp = byId(st, "plan", `w-${a}`) || byId(st, "plan", `demo_w-${a}`);
    // next week
    const na = addDays(a, 7), nz = addDays(a, 13);
    const nEvents = eventsBetween(list(st, "event"), na, nz).filter((o) => !o.allDay).length;
    const nTasks = list(st, "task").filter((t) => t.status === "open" && t.type !== "idea" && t.due && t.due >= na && t.due <= nz);
    const nBills = billsSoon(list(st, "bill"), na, 6).filter((x) => x.due >= na);
    const nRenew = renewalsSoon(list(st, "renewal"), na, 6).filter((x) => x.due >= na && x.due <= nz);
    const nMs = list(st, "goal").flatMap((g) => (g.milestones || []).filter((m) => !m.done && m.due && m.due >= na && m.due <= nz).map((m) => ({ g, m })));
    const overdue = taskBuckets(list(st, "task"), k).overdue;
    const pa = parseKey(a), pz = parseKey(z);
    const cell = (label, value, sub, href) => `<a class="rv-c" href="${href}"><span>${label}</span><b>${value}</b>${sub ? `<em>${sub}</em>` : ""}</a>`;
    return `${header(ctx, { title: "Weekly review", sub: "The week as it happened, from what you logged, and what's ahead. Facts only: nothing here is scored." })}
    <div class="plan-bar"><div class="cal-nav"><button type="button" class="nav" data-act="rv-week" data-w="${addDays(a, -7)}" aria-label="Previous week">‹</button><button type="button" class="nav" data-act="rv-week" data-w="${addDays(a, 7)}" aria-label="Next week"${a >= weekStart(k) ? " disabled" : ""}>›</button><h2 class="cal-title">${MO[pa.getMonth()]} ${pa.getDate()} – ${MO[pz.getMonth()]} ${pz.getDate()}</h2></div>${z > k ? `<span class="hs-s">So far: ${plural(days.length, "day")}</span>` : ""}</div>
    <section class="rv-grid">
      ${cell("Health goals met", of ? `${hit}<small>/${of}</small>` : "—", scored.length ? `goals with data, ${plural(scored.length, "day")}` : "nothing logged", "#/history")}
      ${cell("Workouts", workouts || "—", workouts ? plural(workouts, "day") : "none logged", "#/fitness")}
      ${cell("Sleep", sleeps.length ? `${(sleeps.reduce((x, y) => x + y, 0) / sleeps.length).toFixed(1)}<small>h</small>` : "—", sleeps.length ? `average of ${plural(sleeps.length, "night")}` : "no nights logged", "#/sleep")}
      ${cell("Reading", reading ? dur(reading) : "—", "", "#/reading")}
      ${cell("Mindfulness", mind.minutes ? dur(mind.minutes) : "—", jDays ? `journal on ${plural(jDays, "day")}` : "", "#/mind")}
      ${cell("Tasks done", tasksDone || "—", overdue.length ? `${overdue.length} overdue now` : "", "#/tasks")}
      ${cell("Recorded time", tt.total ? hours(tt.total) : "—", tt.focus ? `${hours(tt.focus)} focus` : "", "#/tracking")}
      ${cell("Home tasks", chores || "—", chores ? "times done" : "", "#/home")}
      ${cell("Spending", flow.n ? money(flow.spending, c, { cents: false }) : "—", flowPrev.n ? `${money(flowPrev.spending, c, { cents: false })} the week before` : "", "#/transactions")}
    </section>
    <div class="hq-cols">
      <div class="col">
        ${section("Your review", wp && (wp.wentWell || wp.improve || wp.priorities?.length) ? `${wp.priorities?.length ? `<h3 class="sub-h first">Week priorities</h3><ul class="cl-items">${wp.priorities.map((p) => `<li><span class="cl-i${p.done ? " on" : ""}"><span class="box">${p.done ? icon("check") : ""}</span>${esc(p.title)}</span></li>`).join("")}</ul>` : ""}
            ${wp.wentWell ? `<h3 class="sub-h">What went well</h3><p class="rv-txt">${esc(wp.wentWell).replace(/\n/g, "<br>")}</p>` : ""}
            ${wp.improve ? `<h3 class="sub-h">What to change</h3><p class="rv-txt">${esc(wp.improve).replace(/\n/g, "<br>")}</p>` : ""}
            <a class="btn" href="#/planning?d=${a}">${wp.reviewedAt ? "Edit" : "Write"} the review</a>`
          : `<p class="hint">Three questions, in your own words: what went well, what to change, anything else. Kept with the week.</p><a class="btn primary" href="#/planning?d=${a}">Write the review</a>`, { ico: "review" })}
        ${section("Habits this week", habitRows.length ? `<ul class="hq-list">${habitRows.map(({ h, n, asked }) => `<li class="hq-row"><span class="rt"><b>${esc(h.title)}</b><span>${h.freq === "perWeek" ? `${n} of ${h.times || 1} this week` : asked ? `${n} of ${asked} asked-for days` : `${n} days`}${h.optional ? " · optional" : ""}</span></span></li>`).join("")}</ul>` : `<p class="hint">No habits set up.</p>`, { ico: "repeat" })}
        ${msDone.length ? section("Milestones reached", `<ul class="hq-list">${msDone.map(({ g, m }) => `<li class="hq-row"><span class="rt"><b>${esc(m.title)}</b><span>${esc(g.title)} · ${shortDate(m.doneOn)}</span></span></li>`).join("")}</ul>`, { ico: "trophy" }) : ""}
      </div>
      <div class="col">
        ${section("Next week", `<ul class="hq-list">
            <li class="hq-row"><span class="rt"><b>${plural(nEvents, "timed event")}</b><span>on the calendar</span></span><a class="linkbtn" href="#/calendar?v=week&d=${na}">Calendar</a></li>
            ${nTasks.length ? `<li class="hq-row"><span class="rt"><b>${plural(nTasks.length, "task")} due</b><span>${esc(nTasks.slice(0, 3).map((t) => t.title).join(" · "))}</span></span></li>` : ""}
            ${nMs.map(({ g, m }) => `<li class="hq-row"><span class="rt"><b>${esc(m.title)}</b><span>milestone · ${esc(g.title)} · ${shortDate(m.due)}</span></span></li>`).join("")}
            ${nBills.map((x) => `<li class="hq-row"><span class="rt"><b>${esc(x.b.name)}</b><span>bill · ${shortDate(x.due)}${x.b.autopay ? " · autopay" : ""}</span></span></li>`).join("")}
            ${nRenew.map((x) => `<li class="hq-row"><span class="rt"><b>${esc(x.r.title)}</b><span>renewal · ${shortDate(x.due)}</span></span></li>`).join("")}
          </ul>${overdue.length ? `<p class="hint small">${plural(overdue.length, "task")} still overdue. Worth a decision: do, move or drop.</p>` : ""}`, { ico: "calendar" })}
      </div>
    </div>`;
  },
};
R.acts["rv-week"] = (el) => { H.setRouteParams({ w: el.dataset.w }); return false; };

export { timeText, MO_LONG };
