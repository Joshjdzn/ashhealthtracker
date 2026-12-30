/* ──────────────────────────────────────────────────────────────────────────
   The Overview — Ash HQ's home. It answers, in this order: how am I doing
   today, what's coming up, what needs me, what matters most, am I moving
   toward what I care about, and what have I already done.

   It summarises; it doesn't repeat every number. Each department adds one
   line of what's true today, from what's actually recorded. No overall
   life score. Widgets can be reordered and hidden (Customize).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, chip, bar, money, dur, hours, dateText, timeText, plural, relDays, shortDate, WD_LONG, MO_LONG } from "./kit.js";
import { R, H, list, byId, saveRecord, patchRecord, isDemo, saveHQ } from "./registry.js";
import { hqOf, OVERVIEW_WIDGETS, cleanHQ } from "./records.js";
import { DEPARTMENTS, visibleDepts } from "./depts.js";
import { eventsOn, taskBuckets, timeTotals, blocksOn, running, entryMinutes, completeTask } from "./time.js";
import { choreSummary, renewalsSoon, shoppingList, tripsView, datesSoon, maintenanceDue, travelDays } from "./lifestyle.js";
import { netWorth, cashFlow, monthStart, billsSoon } from "./wealth.js";
import { journalOn, mindfulTotals, dueForReview, decisionsToReview } from "./mind.js";
import { habitStatus, goalProgress, habitScheduled } from "./goals.js";
import { planDay } from "./planner.js";
import { visibleRecs } from "./insights.js";
import { recommendations } from "./insightsview.js";
import { sourcesFor } from "./bridge.js";
import { addDays, parseKey, weekdayOf, toMin, fromMin, daysBetween, dayMinutes } from "./recur.js";
import { dayAt, dayScore, goalProgress as weightGoal, fmt1 } from "../metrics.js";
import { readingDay } from "../reading.js";
import { hydrationDay } from "../hydration.js";
import { groomLeft } from "../groomview.js";
import { demoBanner } from "../views.js";
import { setupStrip } from "./setupview.js";

/* ── the day's agenda (shared with Time) ───────────────────────────────── */

/**
 * Everything on a day, in order: timed events and scheduled task blocks,
 * then the day's all-day items (all-day events, trips, birthdays, things
 * due). Planned items only — what actually happened is in the time log.
 */
export function agendaFor(ctx, k) {
  const st = ctx.state, hq = hqOf(st);
  const timed = [], allDay = [];
  for (const o of eventsOn(list(st, "event"), k)) {
    if (o.allDay || o.start == null || o.date !== k) allDay.push({ kind: "event", title: o.ev.title, sub: o.multi ? `${shortDate(o.date)} – ${shortDate(o.end)}` : o.ev.location || "", rec: o.ev, color: o.ev.color });
    else timed.push({ kind: "event", s: o.start, f: o.finish, title: o.ev.title, sub: o.ev.location || o.ev.category || "", rec: o.ev, color: o.ev.color });
  }
  for (const t of list(st, "task")) {
    if (t.status !== "open" || !t.scheduledFor || t.scheduledFor.slice(0, 10) !== k) continue;
    const s = toMin(t.scheduledFor.slice(11, 16));
    timed.push({ kind: "task", s, f: s + (t.scheduledMin || t.estimateMin || 30), title: t.title, sub: "Task block", rec: t });
  }
  const plan = byId(st, "plan", `d-${k}`) || byId(st, "plan", `demo_d-${k}`);
  if (hq.calendar.show.blocks && !travelDays(list(st, "trip")).has(k)) for (const b of blocksOn(hq.time, k, plan)) timed.push({ kind: "block", s: b.s, f: b.f, title: b.label, sub: b.kind, block: b });
  const show = hq.calendar.show;
  if (show.trips) for (const t of list(st, "trip")) if (t.status !== "cancelled" && t.status !== "idea" && t.start && t.start <= k && (t.end || t.start) >= k) allDay.push({ kind: "trip", title: t.name, sub: t.destination || "Travel", rec: t });
  if (show.birthdays) for (const x of datesSoon(list(st, "person"), k, 0)) allDay.push({ kind: "date", title: `${x.p.name} — ${x.label.toLowerCase()}`, sub: x.years ? `${x.years} years` : "", rec: x.p });
  if (show.renewals) for (const r of list(st, "renewal")) if (r.status === "active" && r.due === k) allDay.push({ kind: "renewal", title: r.title, sub: "Due today", rec: r });
  if (show.bills) for (const x of billsSoon(list(st, "bill"), k, 0)) allDay.push({ kind: "bill", title: x.b.name, sub: x.b.autopay ? "Autopay" : "Due today", rec: x.b });
  timed.sort((a, b) => a.s - b.s);
  return { timed, allDay, plan };
}

/* ── what needs attention ──────────────────────────────────────────────── */

export function attentionItems(ctx) {
  const st = ctx.state, k = ctx.today, hq = hqOf(st), on = hq.departments;
  const out = [];
  if (on.time !== false) {
    const b = taskBuckets(list(st, "task"), k);
    for (const t of b.overdue.slice(0, 4)) out.push({ dept: "time", ico: "tasks", title: t.title, sub: `Overdue · was due ${relDays(t.due, k)}`, act: { act: "task-done", id: t.id }, open: { kind: "task", id: t.id }, weight: 3 });
    const todayN = b.today.length;
    if (todayN) out.push({ dept: "time", ico: "tasks", title: `${plural(todayN, "task")} due today`, sub: b.today.slice(0, 3).map((t) => t.title).join(" · "), href: "#/tasks", weight: 2 });
  }
  if (on.lifestyle !== false) {
    const c = choreSummary(list(st, "chore"), k);
    if (c.due.length) out.push({ dept: "lifestyle", ico: "home", title: `${plural(c.due.length, "home task")} due`, sub: c.due.slice(0, 3).map((x) => x.c.title).join(" · "), href: "#/home", weight: c.overdue.length ? 2 : 1 });
    for (const x of renewalsSoon(list(st, "renewal"), k, 30).filter((x) => x.remindFrom <= k).slice(0, 3)) out.push({ dept: "lifestyle", ico: "file", title: x.r.title, sub: x.inDays < 0 ? `Was due ${relDays(x.due, k)}` : `Due ${relDays(x.due, k)} · ${shortDate(x.due)}`, href: "#/admin", weight: x.inDays <= 7 ? 2 : 1 });
    const shop = shoppingList(list(st, "supply"), k).filter((x) => x.reason === "out");
    if (shop.length) out.push({ dept: "lifestyle", ico: "box", title: `Out of ${shop.map((x) => x.s.name).slice(0, 3).join(", ")}`, sub: "Add to your shopping", href: "#/supplies", weight: 1 });
    const maint = maintenanceDue(list(st, "asset"), k).filter((x) => x.late >= 0).slice(0, 2);
    for (const x of maint) out.push({ dept: "lifestyle", ico: "home", title: `${x.t.title} — ${x.a.name}`, sub: x.late > 0 ? `${plural(x.late, "day")} past its interval` : "Due today", href: "#/home", weight: 1 });
  }
  if (on.wealth !== false) for (const x of billsSoon(list(st, "bill"), k, 3).filter((x) => !x.b.autopay)) out.push({ dept: "wealth", ico: "receipt", title: `${x.b.name}${x.b.amount ? ` · ${money(x.b.amount, hq.wealth.currency)}` : ""}`, sub: `Bill due ${relDays(x.due, k)}`, href: "#/budget", weight: 2 });
  if (on.mind !== false) {
    const due = dueForReview(list(st, "note"), k).length;
    if (due) out.push({ dept: "mind", ico: "bulb", title: `${plural(due, "note")} ready to review`, sub: "A few minutes of spaced review", href: "#/learning", weight: 0 });
    for (const d of decisionsToReview(list(st, "decision"), k).slice(0, 2)) out.push({ dept: "mind", ico: "decision", title: `Review: ${d.title}`, sub: "Decision review date reached", href: `#/decisions`, weight: 1 });
  }
  if (on.goals !== false) for (const g of list(st, "goal").filter((g) => g.status === "active" && g.reviewOn && g.reviewOn <= k).slice(0, 2)) out.push({ dept: "goals", ico: "goals", title: `Review goal: ${g.title}`, sub: "Review date reached", href: "#/goals", weight: 1 });
  return out.sort((a, b) => b.weight - a.weight);
}

/* ── department lines ──────────────────────────────────────────────────── */

function deptLines(ctx) {
  const st = ctx.state, k = ctx.today, hq = hqOf(st), src = sourcesFor(ctx);
  const day = dayAt(ctx.days, k);
  const lines = {};
  {
    const s = dayScore(day, ctx.g, true);
    const w = weightGoal(ctx.days, ctx.g, k);
    const h = hydrationDay(day, ctx.g, k);
    lines.health = { value: `${s.hit}<small>/${s.total}</small>`, label: "goals hit today", detail: [w.current != null ? `${fmt1(w.current)} lb ${w.basis === "7-day average" ? "7-day avg" : ""}` : "No weigh-ins yet", h.logged ? `${Math.round(h.pct * 100)}% water` : "No water yet"].filter(Boolean).join(" · "), frac: s.total ? s.hit / s.total : null };
  }
  {
    const left = groomLeft(ctx);
    lines.appearance = { value: left ? String(left) : "✓", label: left ? `routine step${left === 1 ? "" : "s"} left` : "routine done today", detail: "Grooming & self-care", frac: null };
  }
  {
    const tt = timeTotals(list(st, "timeentry"), hq.time.categories, k, k);
    const b = taskBuckets(list(st, "task"), k);
    const run = running(list(st, "timeentry"));
    lines.time = { value: tt.total ? hours(tt.total) : "—", label: run ? "recorded · timer running" : "recorded today", detail: `${plural(b.today.length + b.overdue.length, "task")} for today${tt.focus ? ` · ${dur(tt.focus)} focus` : ""}`, frac: null };
  }
  {
    const r = readingDay(ctx.days[k], ctx.g, k);
    const mt = mindfulTotals(list(st, "mindful"), k, k);
    const j = journalOn(list(st, "journal"), k).length;
    lines.mind = { value: `${r.min || 0}<small>m</small>`, label: `read of ${r.target}`, detail: [mt.minutes ? `${dur(mt.minutes)} mindful` : null, j ? "journal written" : "no journal yet"].filter(Boolean).join(" · "), frac: r.target ? Math.min(1, (r.min || 0) / r.target) : null };
  }
  {
    const accts = list(st, "account");
    const nw = netWorth(accts, k, hq.wealth.currency, hq.wealth.fx);
    const cf = cashFlow(list(st, "txn"), monthStart(k), k, { accounts: accts, base: hq.wealth.currency, fx: hq.wealth.fx });
    lines.wealth = accts.length
      ? { value: nw.asOf ? money(nw.total, hq.wealth.currency, { cents: false }) : "—", label: nw.asOf ? `net worth · as of ${shortDate(nw.asOf)}${nw.missing.length ? " · incomplete" : ""}` : "no balances recorded", detail: cf.n ? `${money(cf.spending, hq.wealth.currency, { cents: false })} spent this month` : "No transactions this month", frac: null }
      : { value: "—", label: "no accounts yet", detail: "Add accounts to see your position", frac: null };
  }
  {
    const c = choreSummary(list(st, "chore"), k);
    const tv = tripsView(list(st, "trip"), k);
    const nChores = list(st, "chore").filter((x) => !x.archived).length;
    lines.lifestyle = { value: nChores ? String(c.due.length) : "—", label: nChores ? `home task${c.due.length === 1 ? "" : "s"} due` : "no home tasks set up", detail: tv.next ? `${tv.current ? "Travelling" : "Next trip"}: ${tv.next.name}${tv.current ? "" : ` · ${relDays(tv.next.start, k)}`}` : "No trips planned", frac: null };
  }
  {
    const goals = list(st, "goal").filter((g) => g.status === "active");
    const habits = list(st, "habit").filter((h) => !h.paused);
    const today = habits.map((h) => habitStatus(h, k, src)).filter((s) => s.scheduledToday);
    const met = today.filter((s) => s.metToday).length;
    lines.goals = habits.length
      ? { value: `${met}<small>/${today.length}</small>`, label: "habits today", detail: goals.length ? plural(goals.length, "active goal") : "No active goals", frac: today.length ? met / today.length : null }
      : goals.length
        ? { value: String(goals.length), label: `active goal${goals.length === 1 ? "" : "s"}`, detail: "No habits yet", frac: null }
        : { value: "—", label: "no goals yet", detail: "Set a goal or a habit to see it here", frac: null };
  }
  return lines;
}

/* ── widgets ───────────────────────────────────────────────────────────── */

const DAYPART = (h) => (h < 5 ? "night" : h < 12 ? "morning" : h < 17 ? "afternoon" : h < 22 ? "evening" : "night");

function briefing(ctx) {
  const now = new Date();
  const part = DAYPART(now.getHours());
  const name = hqOf(ctx.state).profile.name;
  const d = parseKey(ctx.today);
  const ag = agendaFor(ctx, ctx.today);
  const nowMin = dayMinutes(now); // after midnight, today's agenda is already behind you
  const next = ag.timed.find((x) => x.f > nowMin && x.kind !== "block");
  const att = attentionItems(ctx);
  const b = taskBuckets(list(ctx.state, "task"), ctx.today);
  const bits = [];
  if (next) bits.push(`${next.s <= nowMin ? "Now" : `Next at ${timeText(fromMin(next.s))}`}: <b>${esc(next.title)}</b>`);
  else if (ag.timed.length) bits.push("Nothing else scheduled today");
  else bits.push("A clear calendar today");
  if (att.length) bits.push(`${plural(att.length, "thing")} need${att.length === 1 ? "s" : ""} attention`);
  if (b.today.length) bits.push(`${plural(b.today.length, "task")} due`);
  return `<section class="ov-brief" data-part="${part}">
    <div class="ob-sky" aria-hidden="true"></div>
    <div class="ob-txt">
      <div class="ob-date">${WD_LONG[d.getDay()]} · ${MO_LONG[d.getMonth()]} ${d.getDate()}</div>
      <h1 class="ob-hi">Good ${part === "night" ? "evening" : part}${name ? `, ${esc(name)}` : ""}.</h1>
      <p class="ob-line">${bits.join(" <span>·</span> ")}</p>
      ${briefMore(ctx, ag, att, b)}
    </div>
    <div class="ob-act">
      <button type="button" class="btn ghost" data-act="ov-edit" title="Rearrange or hide sections">${icon("sliders")}<span>Customize</span></button>
    </div>
  </section>`;
}

/** The briefing's details, folded away: priorities, how the day fits, what's due soon, and one suggestion. */
function briefMore(ctx, ag, att, b) {
  const st = ctx.state, k = ctx.today;
  if (st.demo) return "";
  const plan = byId(st, "plan", `d-${k}`);
  const pr = (plan?.priorities || []).filter((p) => !p.done);
  const now = new Date();
  const p = planDay({ events: list(st, "event"), tasks: list(st, "task"), entries: list(st, "timeentry"), hqTime: hqOf(st).time, day: k, today: k, nowMin: dayMinutes(now) });
  const habitsDue = list(st, "habit").filter((h) => !h.paused && !h.archived && habitScheduled(h, k)).length;
  const top = visibleRecs(recommendations(ctx), hqOf(st).recs, k)[0];
  const lines = [
    pr.length ? `Priorities: ${pr.slice(0, 3).map((x) => `<b>${esc(x.title)}</b>`).join(", ")}` : "",
    p.workday ? `${dur(p.available)} open in work hours${p.estimated ? `, ${dur(p.estimated)} of tasks estimated` : ""} <a href="#/planning">Plan</a>` : "",
    habitsDue ? `${plural(habitsDue, "habit")} for today <a href="#/habits">Habits</a>` : "",
    att.length ? `Needs a look: ${att.slice(0, 2).map((x) => esc(x.title)).join("; ")}` : "",
    top ? `Suggestion: ${esc(top.title)} <a href="#/insights">Insights</a>` : "",
  ].filter(Boolean);
  if (!lines.length) return "";
  return `<details class="ob-more"><summary>More about today</summary><ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul></details>`;
}

function agendaWidget(ctx) {
  const ag = agendaFor(ctx, ctx.today);
  const now = new Date();
  const nowMin = dayMinutes(now); // after midnight, today's agenda is already behind you
  const rows = ag.timed.filter((x) => x.kind !== "block" || x.f > nowMin).map((x) => {
    const past = x.f <= nowMin, live = x.s <= nowMin && x.f > nowMin;
    const open = x.kind === "event" ? ` data-act="hq-edit" data-kind="event" data-id="${esc(x.rec.id)}"` : x.kind === "task" ? ` data-act="hq-edit" data-kind="task" data-id="${esc(x.rec.id)}"` : "";
    return `<li class="ag-row ag-${x.kind}${past ? " past" : ""}${live ? " live" : ""}"${x.color ? ` style="--ec:${esc(x.color)}"` : ""}>
      <span class="ag-t">${timeText(fromMin(x.s))}<em>${dur(x.f - x.s)}</em></span>
      <${open ? "button type=\"button\"" : "div"} class="ag-b"${open}><b>${esc(x.title)}</b>${x.sub ? `<span>${esc(x.sub)}</span>` : ""}</${open ? "button" : "div"}>
    </li>`;
  }).join("");
  const allDay = ag.allDay.map((x) => `<li class="ag-all ag-${x.kind}">${icon(x.kind === "trip" ? "plane" : x.kind === "date" ? "people" : x.kind === "bill" ? "receipt" : x.kind === "renewal" ? "file" : "calendar")}<b>${esc(x.title)}</b>${x.sub ? `<span>${esc(x.sub)}</span>` : ""}</li>`).join("");
  const body = rows || allDay
    ? `${allDay ? `<ul class="ag-alls">${allDay}</ul>` : ""}${rows ? `<ol class="ag-list">${rows}</ol>` : `<p class="hint">Nothing timed today.</p>`}`
    : empty({ ico: "calendar", title: "Nothing scheduled today", text: "Events, task blocks and your time-block template appear here.", action: `<button type="button" class="btn" data-act="hq-new" data-kind="event" data-preset='${esc(JSON.stringify({ start: ctx.today, startTime: "09:00", endTime: "10:00" }))}'>${icon("plus")}<span>Add an event</span></button>` });
  return section("Today's agenda", body, { cls: "ov-agenda", ico: "calendar", action: `<a class="linkbtn" href="#/calendar">Calendar</a>` });
}

function attentionWidget(ctx) {
  if (R.overviewAttention) return R.overviewAttention(ctx); // the Action Center's list (actioncenter.js)
  const items = attentionItems(ctx);
  const body = items.length ? `<ul class="att-list">${items.slice(0, 6).map((x) => `<li class="att" style="--acc:var(--a-${deptAccent(x.dept)})">
      ${icon(x.ico)}
      <${x.href ? `a href="${x.href}"` : x.open ? `button type="button" data-act="hq-edit" data-kind="${x.open.kind}" data-id="${esc(x.open.id)}"` : "div"} class="att-b"><b>${esc(x.title)}</b><span>${esc(x.sub)}</span></${x.href ? "a" : x.open ? "button" : "div"}>
      ${x.act ? `<button type="button" class="att-do" data-act="${x.act.act}" data-id="${esc(x.act.id)}" title="Mark done" aria-label="Mark ${esc(x.title)} done">${icon("check")}</button>` : ""}
    </li>`).join("")}</ul>${items.length > 6 ? `<p class="hint small">+${items.length - 6} more</p>` : ""}`
    : `<div class="att-clear">${icon("check")}<div><b>Nothing needs you right now.</b><span>Overdue tasks, due bills, renewals and home tasks show up here.</span></div></div>`;
  return section("Needs attention", body, { cls: "ov-att", ico: "bell" });
}

function prioritiesWidget(ctx) {
  const k = ctx.today;
  const plan = byId(ctx.state, "plan", `d-${k}`) || byId(ctx.state, "plan", `demo_d-${k}`);
  const pr = plan?.priorities || [];
  const rows = pr.map((p, i) => `<li class="pri${p.done ? " done" : ""}"><button type="button" class="pri-chk" data-act="pri-toggle" data-i="${i}" aria-pressed="${!!p.done}" aria-label="${p.done ? "Mark not done" : "Mark done"}">${p.done ? icon("check") : ""}</button><span class="pri-n">${i + 1}</span><span class="pri-t">${esc(p.title)}</span><button type="button" class="pri-x" data-act="pri-del" data-i="${i}" aria-label="Remove">${icon("x")}</button></li>`).join("");
  const add = pr.length < 5 ? `<form class="pri-add" data-form="pri-add"><input name="title" placeholder="${pr.length ? "Add another priority" : "What matters most today?"}" maxlength="200" autocomplete="off" aria-label="Add a priority"><button type="submit" class="btn">Add</button></form>` : "";
  return section("Today's priorities", `${rows ? `<ol class="pri-list">${rows}</ol>` : ""}${add}<p class="hint small">Three is plenty. They're for today only — tomorrow starts clean.</p>`, { cls: "ov-pri", ico: "target", action: `<a class="linkbtn" href="#/planning">Plan the week</a>` });
}

function departmentsWidget(ctx) {
  const lines = deptLines(ctx);
  const tiles = visibleDepts(hqOf(ctx.state)).filter((d) => d.id !== "overview").map((d) => {
    const l = lines[d.id];
    if (!l) return "";
    return `<a class="dtile" href="#/${d.home}" data-d="${d.id}">
      <span class="dt-h">${icon(d.icon)}<span>${esc(d.name)}</span></span>
      <span class="dt-v">${l.value}</span>
      <span class="dt-l">${esc(l.label)}</span>
      ${l.frac != null ? bar(l.frac, `${d.name}: ${Math.round(l.frac * 100)}%`, "dt-bar") : ""}
      <span class="dt-d">${esc(l.detail)}</span>
    </a>`;
  }).join("");
  const review = `<a class="dtile dt-review" href="#/review" data-d="overview">
      <span class="dt-h">${icon("review")}<span>Weekly review</span></span>
      <span class="dt-v dt-serif">Look back</span>
      <span class="dt-l">${WD_LONG[parseKey(ctx.today).getDay()] === "Sunday" ? "It's Sunday: a good day for it" : "The week so far, and what's next"}</span>
    </a>`;
  return `<section class="ov-depts" aria-label="Departments">${tiles}${review}</section>`;
}

function progressWidget(ctx) {
  const src = sourcesFor(ctx);
  const goals = list(ctx.state, "goal").filter((g) => g.status === "active").sort((a, b) => ({ high: 0, medium: 1, low: 2 }[a.priority] - { high: 0, medium: 1, low: 2 }[b.priority])).slice(0, 4);
  const habits = list(ctx.state, "habit").filter((h) => !h.paused);
  const hs = habits.map((h) => ({ h, s: habitStatus(h, ctx.today, src) })).filter((x) => x.s.scheduledToday);
  const goalRows = goals.map((g) => {
    const p = goalProgress(g, src);
    return `<li class="gp"><a href="#/goals"><b>${esc(g.title)}</b><span>${esc(p.label)}${g.target ? ` · by ${shortDate(g.target)}` : ""}</span></a>${bar(p.frac, p.label)}</li>`;
  }).join("");
  const habitChips = hs.map(({ h, s }) => `<button type="button" class="hchip${s.metToday ? " on" : ""}${h.link ? " linked" : ""}" ${h.link ? `title="Counted from ${esc(h.link)} — nothing to tick"` : `data-act="habit-tick" data-id="${esc(h.id)}" aria-pressed="${!!s.metToday}"`}>${s.metToday ? icon("check") : ""}<span>${esc(h.title)}</span>${s.weekTarget ? `<em>${s.weekMet}/${s.weekTarget} this week</em>` : s.run > 1 ? `<em>${s.run} in a row</em>` : ""}</button>`).join("");
  if (!goalRows && !habitChips) return section("Progress", empty({ ico: "goals", title: "No goals or habits yet", text: "Set one goal that matters and a habit or two that move it.", action: `<a class="btn" href="#/goals">${icon("plus")}<span>Set a goal</span></a>` }), { cls: "ov-prog", ico: "goals" });
  return section("Progress", `${goalRows ? `<ul class="gp-list">${goalRows}</ul>` : ""}${habitChips ? `<div class="hchips"><span class="hc-l">Habits today</span>${habitChips}</div>` : ""}`, { cls: "ov-prog", ico: "goals", action: `<a class="linkbtn" href="#/goals">All goals</a>` });
}

function accomplishedWidget(ctx) {
  const st = ctx.state, k = ctx.today;
  const items = [];
  for (const t of list(st, "task")) if (t.status === "done" && t.completedAt && t.completedAt.slice(0, 10) >= addDays(k, -1)) items.push({ ico: "tasks", text: t.title, when: t.completedAt.slice(0, 10) === k ? "today" : "yesterday" });
  for (const c of list(st, "chore")) if ((c.done || []).includes(k)) items.push({ ico: "home", text: c.title, when: "today" });
  for (const j of journalOn(list(st, "journal"), k)) if (!j.draft) items.push({ ico: "journal", text: j.mode === "morning" ? "Morning reflection" : j.mode === "evening" ? "Evening reflection" : "Journal entry", when: "today" });
  const mt = mindfulTotals(list(st, "mindful"), k, k);
  if (mt.minutes) items.push({ ico: "lotus", text: `${dur(mt.minutes)} of mindfulness`, when: "today" });
  const r = readingDay(ctx.days[k], ctx.g, k);
  if (r.met) items.push({ ico: "book", text: `Reading goal (${r.min} min)`, when: "today" });
  const s = dayScore(dayAt(ctx.days, k), ctx.g, true);
  for (const x of s.detail.filter((x) => x.status === "hit")) items.push({ ico: "health", text: `${x.id[0].toUpperCase()}${x.id.slice(1)} goal hit`, when: "today" });
  const recent = (ctx.ach?.recent || ctx.ach?.unlocked || []).filter?.((t) => t.unlockedOn && t.unlockedOn >= addDays(k, -7)).slice(0, 2) || [];
  for (const t of recent) items.push({ ico: "trophy", text: `Unlocked ${t.name}`, when: relDays(t.unlockedOn, k) });
  if (!items.length) return section("Done so far", `<p class="hint">Finished tasks, routines and goals you hit today collect here.</p>`, { cls: "ov-done", ico: "check" });
  return section("Done so far", `<ul class="done-list">${items.slice(0, 10).map((x) => `<li>${icon(x.ico)}<span>${esc(x.text)}</span><em>${esc(x.when)}</em></li>`).join("")}</ul>`, { cls: "ov-done", ico: "check" });
}

function quickWidget(ctx) {
  const hq = hqOf(ctx.state);
  const items = R.quick.filter((q) => (!q.dept || hq.departments[q.dept] !== false) && (!q.when || q.when(ctx))).slice(0, 10);
  return `<section class="ov-quick" aria-label="Quick actions">${items.map((q) => `<button type="button" class="qa" style="--acc:var(--a-${deptAccent(q.dept)})" data-act="quick-run" data-q="${q.id}">${icon(q.icon)}<span>${esc(q.label)}</span></button>`).join("")}</section>`;
}

const deptAccent = (id) => DEPARTMENTS.find((d) => d.id === id)?.accent || "overview";

const WIDGETS = {
  briefing: { label: "Daily briefing", render: briefing, fixed: true },
  quick: { label: "Quick actions", render: quickWidget },
  departments: { label: "Departments", render: departmentsWidget },
  agenda: { label: "Today's agenda", render: agendaWidget, col: "main" },
  attention: { label: "Needs attention", render: attentionWidget, col: "side" },
  priorities: { label: "Today's priorities", render: prioritiesWidget, col: "side" },
  progress: { label: "Progress", render: progressWidget, col: "main" },
  accomplished: { label: "Done so far", render: accomplishedWidget, col: "main" },
};

function editor(ctx) {
  const ov = hqOf(ctx.state).overview;
  return `<section class="card ov-editor">
    <div class="cardhead"><h2 data-ico="sliders">Customize the overview</h2><button type="button" class="btn primary" data-act="ov-edit">Done</button></div>
    <ol class="ove-list">${ov.order.filter((id) => WIDGETS[id] && !WIDGETS[id].fixed).map((id, i, arr) => `<li class="${ov.hidden.includes(id) ? "off" : ""}" data-w="${id}">
      <span class="ove-grip" aria-hidden="true" title="Drag to reorder">${icon("grip")}</span>
      <span class="ove-n">${esc(WIDGETS[id].label)}</span>
      <button type="button" class="nav" data-act="ov-move" data-w="${id}" data-v="-1"${i === 0 ? " disabled" : ""} aria-label="Move ${esc(WIDGETS[id].label)} up">↑</button>
      <button type="button" class="nav" data-act="ov-move" data-w="${id}" data-v="1"${i === arr.length - 1 ? " disabled" : ""} aria-label="Move ${esc(WIDGETS[id].label)} down">↓</button>
      <button type="button" class="switch${ov.hidden.includes(id) ? "" : " on"}" role="switch" aria-checked="${!ov.hidden.includes(id)}" data-act="ov-hide" data-w="${id}" aria-label="Show ${esc(WIDGETS[id].label)}"><i></i></button>
    </li>`).join("")}</ol>
    <p class="hint small">Drag the handles, or use the arrows. Departments you switch off in Settings → Departments leave the overview too.</p>
  </section>`;
}

/* Drag to reorder in the editor: the row follows the pointer (mouse or
   finger), its neighbours make room, and the order saves on release. The
   arrow buttons stay for keyboards and screen readers. */
function mountEditor(view) {
  const listEl = view.querySelector(".ove-list");
  if (!listEl) return;
  listEl.addEventListener("pointerdown", (e) => {
    const grip = e.target.closest(".ove-grip");
    if (!grip || e.button > 0) return;
    const row = grip.closest("li");
    const rows = [...listEl.children];
    const from = rows.indexOf(row);
    const tops = rows.map((r) => r.getBoundingClientRect());
    const startY = e.clientY;
    const h = tops[from].height + 6;
    let to = from;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    row.classList.add("dragging");
    const move = (ev) => {
      const dy = ev.clientY - startY;
      row.style.transform = `translateY(${dy}px)`;
      const mid = tops[from].top + tops[from].height / 2 + dy;
      to = tops.filter((r) => r.top + r.height / 2 < mid).length - (tops[from].top + tops[from].height / 2 < mid ? 1 : 0);
      to = Math.max(0, Math.min(rows.length - 1, to));
      rows.forEach((r, i) => {
        if (r === row) return;
        const shift = from < to && i > from && i <= to ? -h : from > to && i >= to && i < from ? h : 0;
        r.style.transform = shift ? `translateY(${shift}px)` : "";
      });
    };
    const up = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
      rows.forEach((r) => { r.style.transform = ""; });
      row.classList.remove("dragging");
      if (to === from) return;
      const ids = rows.map((r) => r.dataset.w);
      ids.splice(to, 0, ids.splice(from, 1)[0]);
      const hq = hqOf(H.state());
      const fixed = hq.overview.order.filter((id) => !ids.includes(id));
      saveHQ({ ...hq, overview: { ...hq.overview, order: [...fixed, ...ids] } });
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  });
}

R.pages.overview = {
  title: "Overview",
  render: (ctx) => {
    const ov = hqOf(ctx.state).overview;
    const order = ov.order.filter((id) => WIDGETS[id] && !ov.hidden.includes(id));
    // Full-width widgets keep their place; the two-column ones gather in a grid where they first appear.
    let out = "", cols = null;
    const flush = () => { if (cols) { out += `<div class="ov-grid"><div class="ov-main">${cols.main}</div><div class="ov-side">${cols.side}</div></div>`; cols = null; } };
    for (const id of ["briefing", ...order.filter((x) => x !== "briefing")]) {
      const w = WIDGETS[id];
      if (w.col) { cols ||= { main: "", side: "" }; cols[w.col] += w.render(ctx); }
      else { flush(); out += w.render(ctx); }
    }
    flush();
    return `${demoBanner(ctx)}${setupStrip(ctx)}${ctx.ui.ovEdit ? editor(ctx) : ""}<div class="overview">${out}</div>`;
  },
  mount: (view) => mountEditor(view),
};

/* ── actions ───────────────────────────────────────────────────────────── */

export { saveHQ };

R.acts["ov-edit"] = () => { H.ui.ovEdit = !H.ui.ovEdit; };
R.acts["ov-move"] = (el) => {
  const hq = hqOf(H.state());
  const order = [...hq.overview.order];
  const i = order.indexOf(el.dataset.w);
  const movable = order.filter((id) => WIDGETS[id] && !WIDGETS[id].fixed);
  const a = movable.indexOf(el.dataset.w), b = a + Number(el.dataset.v);
  if (i < 0 || b < 0 || b >= movable.length) return false;
  const target = movable[b];
  const ti = order.indexOf(target);
  [order[i], order[ti]] = [order[ti], order[i]];
  saveHQ({ ...hq, overview: { ...hq.overview, order } });
  return false;
};
R.acts["ov-hide"] = (el) => {
  const hq = hqOf(H.state());
  const hidden = new Set(hq.overview.hidden);
  hidden.has(el.dataset.w) ? hidden.delete(el.dataset.w) : hidden.add(el.dataset.w);
  saveHQ({ ...hq, overview: { ...hq.overview, hidden: [...hidden] } });
  return false;
};
R.acts["quick-run"] = (el) => {
  const q = R.quick.find((x) => x.id === el.dataset.q);
  if (!q) return false;
  if (q.act) H.runAct(q.act, q.data || {});
  if (q.href) location.hash = q.href;
  return false;
};

/* today's priorities live in the day's plan record */
function dayPlan(k) {
  const st = H.state();
  return byId(st, "plan", `d-${k}`) || byId(st, "plan", `demo_d-${k}`) || { id: `d-${k}`, date: k, scope: "day", priorities: [] };
}
R.forms["pri-add"] = (f) => {
  const title = f.elements.title.value.trim();
  if (!title) return;
  const k = f.dataset.d || H.ctx().today;
  const p = dayPlan(k);
  saveRecord("plan", { ...p, priorities: [...(p.priorities || []), { title }] });
  f.reset();
};
R.acts["pri-toggle"] = (el) => {
  const k = el.dataset.d || H.ctx().today;
  const p = dayPlan(k);
  const pr = (p.priorities || []).map((x, i) => (i === Number(el.dataset.i) ? { ...x, done: !x.done } : x));
  saveRecord("plan", { ...p, priorities: pr });
  return false;
};
R.acts["pri-del"] = (el) => {
  const k = el.dataset.d || H.ctx().today;
  const p = dayPlan(k);
  saveRecord("plan", { ...p, priorities: (p.priorities || []).filter((_, i) => i !== Number(el.dataset.i)) });
  return false;
};

/** Done from anywhere (attention list, agenda, task lists): repeating tasks roll to their next date. */
R.acts["task-done"] = (el) => {
  const st = H.state();
  const t = byId(st, "task", el.dataset.id);
  if (!t) return false;
  if (t.status === "done") { patchRecord("task", t.id, { status: "open", completedAt: undefined }); return false; }
  const { done, next } = completeTask(t, H.ctx().today);
  // the next one of a sample task is a sample too: it must never reach real data
  if (next && isDemo(t)) next.id = `demo_${Math.random().toString(36).slice(2, 10)}`;
  saveRecord("task", done, { silent: true });
  if (next) { saveRecord("task", next, { silent: true }); H.toast(`Done. The next one is ${next.due ? `due ${relDays(next.due, H.ctx().today)}` : "added"}`); }
  else H.toast("Done");
  return false;
};

/** Tick a habit you track yourself (linked habits count themselves). */
R.acts["habit-tick"] = (el) => {
  const h = byId(H.state(), "habit", el.dataset.id);
  if (!h || h.link) return false;
  const k = H.ctx().today;
  const log = { ...(h.log || {}) };
  if (log[k]) delete log[k]; else log[k] = h.kind === "check" ? 1 : h.target || 1;
  saveRecord("habit", { ...h, log });
  return false;
};

export { daysBetween, weekdayOf, entryMinutes };
