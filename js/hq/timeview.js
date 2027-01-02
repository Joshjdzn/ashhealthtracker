/* ──────────────────────────────────────────────────────────────────────────
   Time → Dashboard, Time log, Plan & review, Leverage.

   Three kinds of numbers, never mixed: planned (calendar and time blocks),
   recorded (the time log) and estimated (task estimates, leverage savings).
   Each is labelled where it's shown.
   ────────────────────────────────────────────────────────────────────────── */
import { catStyle, CAT_DEFAULTS, GROUP_STYLE } from "./calstyle.js";
import { esc, icon, header, section, empty, chip, bar, dur, hours, money, timeText, shortDate, relDays, plural, WD, WD_LONG, MO, MO_LONG } from "./kit.js";
import { R, H, list, byId, saveRecord, patchRecord, isDemo } from "./registry.js";
import { hqOf, TIME_CLASSES } from "./records.js";
import { repeatedTasks } from "./setup.js";
import { taskBuckets, timeTotals, entryMinutes, localKey, running, blocksOn, plannedMinutes, freeWindows, leverageMath, leverageTotals, eventsBetween, eventsOn, entryOverlaps, unrecordedEvents, weeklyHours, estimateVsRecorded, hoursByClass } from "./time.js";
import { addDays, parseKey, weekdayOf, toMin, fromMin, isKey, daysBetween, dayKey, dayMinutes } from "./recur.js";
import { agendaFor, saveHQ } from "./overview.js";
import { planDay, deadlineRisk, workLifeBalance } from "./planner.js";
import { eventColor } from "./calitems.js";
import { seriesChart } from "./chart.js";

const GROUPS = [["work", "Work", "#72BBFF"], ["growth", "Growth", "#B09EFF"], ["health", "Health", "#FF8A7A"], ["personal", "Personal", "#62D4AE"]];
const groupColor = (g) => GROUPS.find((x) => x[0] === g)?.[2] || "#8A91A1";
const catOf = (hq, id) => hq.time.categories.find((c) => c.id === id);
const catColor = (hq, id) => (catOf(hq, id) ? catStyle(hq, id).color : groupColor());
const weekStart = (k) => addDays(k, -((weekdayOf(k) + 6) % 7));
const hhmm = (iso) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const clock = (min) => { const s = Math.max(0, Math.round(min * 60)); return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };

/* ── the running timer (shared by the dashboard, the time log and quick add) ── */

function timerCard(ctx, { compact = false } = {}) {
  const hq = hqOf(ctx.state);
  const run = running(list(ctx.state, "timeentry"));
  const cats = hq.time.categories;
  if (run) {
    const c = catOf(hq, run.category);
    return `<section class="card tmr on" style="--ec:${esc(catColor(hq, run.category))}">
      <div class="tmr-h"><span><span class="tmr-dot" aria-hidden="true"></span>Recording${run.focus ? " · focus session" : ""}</span><a class="linkbtn" href="#/tracking">Time log</a></div>
      <div class="tmr-main"><b class="tmr-clock" data-clock="${esc(run.start)}">${clock(entryMinutes(run))}</b>
        <div class="tmr-what"><b>${esc(c?.name || "Unclassified")}</b><span>since ${timeText(hhmm(run.start))}${run.note ? ` · ${esc(run.note)}` : ""}</span></div>
        <button type="button" class="btn primary" data-act="timer-stop">${icon("stop")}<span>Stop</span></button></div>
      ${compact ? "" : `<div class="tmr-switch"><span>Switch to</span>${cats.filter((x) => x.id !== run.category).slice(0, 8).map((x) => `<button type="button" class="catchip" style="--ec:${esc(catColor(hq, x.id))}" data-act="timer-start" data-cat="${esc(x.id)}">${esc(x.name)}</button>`).join("")}</div>`}
    </section>`;
  }
  const entries = list(ctx.state, "timeentry").sort((a, b) => b.start.localeCompare(a.start));
  const recent = [...new Set(entries.map((e) => e.category).filter(Boolean))];
  const order = [...recent, ...cats.map((c) => c.id)].filter((id, i, a) => a.indexOf(id) === i && catOf(hq, id)).slice(0, compact ? 6 : 12);
  // context: an event happening now, today's tasks, and what you were doing lately (category + project)
  const now = new Date(), nowMin = dayMinutes(now);
  const live = eventsOn(list(ctx.state, "event"), ctx.today).filter((o) => !o.allDay && o.date === ctx.today && o.start <= nowMin + 5 && o.finish > nowMin)[0];
  const todays = taskBuckets(list(ctx.state, "task"), ctx.today);
  const doing = [...todays.overdue, ...todays.today.filter((t) => !todays.overdue.includes(t))].slice(0, 4);
  const resume = [];
  for (const e of entries) { const k = `${e.category}|${e.project || ""}`; if (e.project && !resume.some((r) => r.k === k)) resume.push({ k, e }); if (resume.length >= 3) break; }
  const ctxRow = compact ? "" : [
    live ? `<button type="button" class="catchip now" style="--ec:${esc(eventColor(hq, live.ev))}" data-act="timer-start" data-cat="${esc(catIdByName(hq, live.ev.category) || "")}" data-event="${esc(live.ev.id)}" data-note="${esc(live.ev.title)}">${icon("play")}Now: ${esc(live.ev.title)}</button>` : "",
    ...doing.map((t) => `<button type="button" class="catchip" style="--ec:#FFA466" data-act="timer-start" data-cat="${esc(catIdByName(hq, t.category) || "")}" data-task="${esc(t.id)}" data-note="${esc(t.title)}">${icon("tasks")}${esc(t.title)}</button>`),
    ...resume.map(({ e }) => `<button type="button" class="catchip" style="--ec:${esc(catColor(hq, e.category))}" data-act="timer-start" data-cat="${esc(e.category || "")}" data-project="${esc(e.project)}">${icon("repeat")}${esc(catOf(hq, e.category)?.name || "Time")} · ${esc(e.project)}</button>`),
  ].filter(Boolean).join("");
  return `<section class="card tmr">
    <div class="tmr-h"><span>Not recording</span>${compact ? "" : `<button type="button" class="linkbtn" data-act="hq-new" data-kind="timeentry">Add time by hand</button>`}</div>
    ${ctxRow ? `<div class="tmr-ctx"><span class="hs-l">Start on</span>${ctxRow}</div>` : ""}
    <div class="tmr-start">${order.map((id) => `<button type="button" class="catchip" style="--ec:${esc(catColor(hq, id))}" data-act="timer-start" data-cat="${esc(id)}">${icon("play")}${esc(catOf(hq, id).name)}</button>`).join("")}</div>
    ${compact ? "" : `<label class="chk tmr-focus"><input type="checkbox" data-timer-focus><i></i>Start as a focus session</label>`}
  </section>`;
}

R.acts["timer-start"] = (el) => {
  const st = H.state();
  const now = new Date().toISOString();
  const run = running(list(st, "timeentry"));
  if (run) saveRecord("timeentry", { ...run, end: now }, { silent: true });
  const focus = !!document.querySelector("[data-timer-focus]")?.checked;
  const d = el.dataset;
  saveRecord("timeentry", { start: now, category: d.cat || undefined, focus, from: "timer", taskId: d.task || undefined, eventId: d.event || undefined, note: d.note || undefined, project: d.project || undefined }, { silent: true });
  H.closePanel?.();
  H.toast(`Recording ${d.note ? `“${d.note}”` : catOf(hqOf(st), d.cat)?.name || "time"}`);
  return false;
};
R.acts["timer-stop"] = () => {
  const run = running(list(H.state(), "timeentry"));
  if (!run) return false;
  const min = entryMinutes(run);
  if (min < 1) { // a timer stopped within a minute was almost certainly a mis-tap
    saveRecord("timeentry", { ...run, end: new Date().toISOString(), archived: true }, { silent: true });
    H.toast("Stopped under a minute: not kept");
    return false;
  }
  saveRecord("timeentry", { ...run, end: new Date().toISOString() }, { silent: true });
  H.toast(`Recorded ${dur(min)}`);
  return false;
};
/** Quick add → Start a timer: pick what you're doing. */
R.panels.timer = (ctx) => `<div class="qk"><header><div><div class="eyebrow">Time log</div><h2>What are you starting?</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>${timerCard(ctx, { compact: false })}</div>`;
R.acts["timer-open"] = () => {
  if (running(list(H.state(), "timeentry"))) { location.hash = "#/tracking"; return false; }
  H.openPanel({ kind: "timer" });
  return false;
};

/** A time category whose name matches (an event's or task's category), so a timer started from it is filed the same way. */
const catIdByName = (hq, name) => (name ? hq.time.categories.find((c) => c.name.toLowerCase() === String(name).toLowerCase() || c.id === String(name).toLowerCase())?.id : null) || null;

/* time entries are edited as a date and two times */
R.drafts.timeentry = (r) => {
  const start = r.start || new Date(Date.now() - 3600000).toISOString();
  return { ...r, _date: localKey(start), _start: hhmm(start), _end: r.end ? hhmm(r.end) : r._new ? hhmm(new Date().toISOString()) : "" };
};
R.hooks.timeentry = (rec) => {
  const out = { ...rec };
  if (isKey(rec._date) && rec._start) {
    out.start = new Date(`${rec._date}T${rec._start}:00`).toISOString();
    if (rec._end) {
      let end = new Date(`${rec._date}T${rec._end}:00`);
      if (end <= new Date(out.start)) end = new Date(end.getTime() + 86400000); // past midnight
      out.end = end.toISOString();
    } else if (!rec._new) out.end = rec.end;
  }
  delete out._date; delete out._start; delete out._end;
  return out;
};

/* a live clock: one interval, replaced on every draw */
let tick = null;
function mountClock(view) {
  clearInterval(tick);
  const els = view.querySelectorAll("[data-clock]");
  if (!els.length) return;
  tick = setInterval(() => {
    if (!document.body.contains(els[0])) { clearInterval(tick); return; }
    for (const el of els) el.textContent = clock((Date.now() - Date.parse(el.dataset.clock)) / 60000);
  }, 1000);
}

/* ── week numbers (recorded) ───────────────────────────────────────────── */

function weekTotals(ctx, k = ctx.today) {
  const hq = hqOf(ctx.state);
  const a = weekStart(k), elapsed = daysBetween(a, k);
  const entries = list(ctx.state, "timeentry");
  const cur = timeTotals(entries, hq.time.categories, a, k);
  const prev = timeTotals(entries, hq.time.categories, addDays(a, -7), addDays(a, -7 + elapsed)); // same days last week
  return { a, cur, prev, elapsed };
}

function groupBars(hq, t) {
  if (!t.total) return "";
  return `<div class="gbars">${GROUPS.filter(([g]) => t.byGroup[g]).map(([g, l, c]) => `<span style="flex:${t.byGroup[g]};--ec:${c}" title="${l}: ${hours(t.byGroup[g])}"></span>`).join("")}${t.unclassified ? `<span style="flex:${t.unclassified};--ec:#4A505C" title="Unclassified: ${hours(t.unclassified)}"></span>` : ""}</div>
    <ul class="glegend">${GROUPS.filter(([g]) => t.byGroup[g]).map(([g, l, c]) => `<li style="--ec:${c}">${l}<b>${hours(t.byGroup[g])}</b></li>`).join("")}${t.unclassified ? `<li style="--ec:#4A505C">Unclassified<b>${hours(t.unclassified)}</b></li>` : ""}</ul>`;
}

/** Transparent observations: each one says what it's computed from. Needs a few days of data. */
function insights(ctx) {
  const hq = hqOf(ctx.state);
  const { cur, prev, elapsed } = weekTotals(ctx);
  const out = [];
  const daysLogged = Object.keys(cur.byDay).length;
  if (daysLogged >= 2) {
    const work = cur.byGroup.work || 0, meet = cur.byCat.meetings || 0;
    if (work >= 120 && meet) out.push({ t: `Meetings took ${Math.round((meet / work) * 100)}% of your recorded work time this week`, s: `${hours(meet)} of ${hours(work)} recorded as work` });
    if (cur.focus || prev.focus) {
      const d = cur.focus - prev.focus;
      out.push({ t: `Focus time is ${d >= 0 ? "up" : "down"} ${dur(Math.abs(d))} on the same days last week`, s: `${dur(cur.focus)} this week vs ${dur(prev.focus)}, ${elapsed + 1} day${elapsed ? "s" : ""} each` });
    }
    const top = Object.entries(cur.byCat).sort((a, b) => b[1] - a[1])[0];
    if (top) out.push({ t: `Most recorded time went to ${catOf(hq, top[0])?.name || top[0]}`, s: `${hours(top[1])} of ${hours(cur.total)} this week` });
    if (cur.unclassified > 30) out.push({ t: `${hours(cur.unclassified)} this week has no category`, s: "Categorise entries to make these numbers more useful" });
  }
  const b = taskBuckets(list(ctx.state, "task"), ctx.today);
  if (b.overdue.length) out.push({ t: `${plural(b.overdue.length, "task")} overdue`, s: `Oldest was due ${relDays(b.overdue[0].due, ctx.today)}: ${b.overdue[0].title}` });
  const lt = leverageTotals(list(ctx.state, "leverage"));
  if (lt.potential) out.push({ t: `About ${hours(lt.potential)} a week could come back through leverage`, s: "Estimate from your own numbers on the Leverage page", est: true });
  return out;
}

/* ── Dashboard ─────────────────────────────────────────────────────────── */

R.pages.time = {
  title: "Time",
  render: (ctx) => {
    const hq = hqOf(ctx.state), k = ctx.today;
    const ag = agendaFor(ctx, k);
    const nowMin = dayMinutes();
    const next = ag.timed.find((x) => x.kind !== "block" && x.f > nowMin);
    const wd = weekdayOf(k);
    const workday = hq.time.workDays.includes(wd) && !ag.plan?.off;
    const free = workday ? freeWindows(list(ctx.state, "event"), k, hq.time.workStart, hq.time.workEnd, 30).filter((w) => w.f > nowMin).map((w) => ({ s: Math.max(w.s, nowMin), f: w.f })).filter((w) => w.f - w.s >= 30) : [];
    const b = taskBuckets(list(ctx.state, "task"), k);
    const due = [...b.overdue, ...b.today.filter((t) => !b.overdue.includes(t))];
    const { cur, prev } = weekTotals(ctx);
    const today = timeTotals(list(ctx.state, "timeentry"), hq.time.categories, k, k);
    const lv = leverageTotals(list(ctx.state, "leverage"));
    const ins = insights(ctx);
    const schedule = ag.timed.filter((x) => x.f > nowMin).slice(0, 6);

    return `${header(ctx, { title: "Time", actions: `<button type="button" class="btn" data-act="hq-new" data-kind="event">${icon("calendar")}<span>Event</span></button><button type="button" class="btn primary" data-act="hq-new" data-kind="task">${icon("plus")}<span>Task</span></button>` })}
    <div class="tm-top">
      ${timerCard(ctx, { compact: true })}
      <section class="card tm-next">
        <div class="tmr-h"><span>Next</span><a class="linkbtn" href="#/calendar?v=day">Day view</a></div>
        ${next ? `<div class="tn-ev" style="--ec:${esc(next.color || (next.rec && next.kind === "event" ? eventColor(hq, next.rec) : "#72BBFF"))}"><b>${esc(next.title)}</b><span>${next.s <= nowMin ? "Now" : `${timeText(fromMin(next.s))} · in ${dur(next.s - nowMin)}`}${next.sub ? ` · ${esc(next.sub)}` : ""}</span></div>` : `<p class="tn-none">Nothing else on the calendar today.</p>`}
        <div class="tn-free">${workday ? (free.length ? `<span>Open in your work hours</span>${free.slice(0, 3).map((w) => `<em>${timeText(fromMin(w.s))}–${timeText(fromMin(w.f))}</em>`).join("")}` : `<span>No open windows left in your work hours</span>`) : `<span>${ag.plan?.off ? `Marked as ${ag.plan.off} — no work hours today` : "Not a work day"}</span>`}</div>
      </section>
    </div>
    <div class="hq-cols">
      <div class="col">
        ${section("Today", schedule.length || ag.allDay.length ? `${ag.allDay.length ? `<ul class="ag-alls">${ag.allDay.map((x) => `<li class="ag-all">${icon(x.kind === "trip" ? "plane" : x.kind === "bill" ? "receipt" : "calendar")}<b>${esc(x.title)}</b></li>`).join("")}</ul>` : ""}
          <ol class="ag-list">${schedule.map((x) => `<li class="ag-row ag-${x.kind}${x.s <= nowMin ? " live" : ""}" style="--ec:${esc(x.kind === "event" ? eventColor(hq, x.rec) : x.kind === "block" ? "#8A91A1" : "#FFA466")}"><span class="ag-t">${timeText(fromMin(x.s))}<em>${dur(x.f - x.s)}</em></span><${x.rec ? `button type="button" data-act="hq-edit" data-kind="${x.kind}" data-id="${esc(x.rec.id)}"` : "div"} class="ag-b"><b>${esc(x.title)}</b>${x.sub ? `<span>${esc(x.sub)}</span>` : ""}</${x.rec ? "button" : "div"}></li>`).join("")}</ol>`
          : empty({ ico: "calendar", title: "Nothing else planned today", text: "Add an event, or set a time-block template under Plan & review." }), { ico: "calendar", action: `<a class="linkbtn" href="#/calendar">Calendar</a>` })}
        ${section("Tasks", due.length ? `<ul class="tlist">${due.slice(0, 7).map((t) => `<li class="trow"><button type="button" class="rcheck" data-act="task-done" data-id="${esc(t.id)}" aria-label="Mark ${esc(t.title)} done"></button><button type="button" class="tbody" data-act="hq-edit" data-kind="task" data-id="${esc(t.id)}"><b>${esc(t.title)}</b><span class="tmeta">${t.due < k ? `<span class="late">Overdue · ${relDays(t.due, k)}</span>` : t.dueTime ? timeText(t.dueTime) : "Today"}${t.estimateMin ? `<i>·</i><span class="est">~${dur(t.estimateMin)}</span>` : ""}</span></button></li>`).join("")}</ul>${due.length > 7 ? `<p class="hint small">+${due.length - 7} more on the Tasks page</p>` : ""}`
          : empty({ ico: "check", title: "Nothing due today", text: b.inbox.length ? `${plural(b.inbox.length, "task")} waiting in your inbox.` : "" }), { ico: "tasks", action: `<a class="linkbtn" href="#/tasks">All tasks</a>` })}
      </div>
      <div class="col">
        ${section("This week", cur.total ? `<div class="hq-stats">
            <div class="hq-stat"><span class="hs-l">Recorded</span><b class="hs-v">${hours(cur.total)}</b><span class="hs-s">${prev.total ? `${cur.total >= prev.total ? "+" : "−"}${hours(Math.abs(cur.total - prev.total))} vs same days last week` : "nothing recorded last week to compare"}</span></div>
            <div class="hq-stat"><span class="hs-l">Focus</span><b class="hs-v">${hours(cur.focus)}</b><span class="hs-s">${today.focus ? `${dur(today.focus)} today` : "none today yet"}</span></div>
          </div>${groupBars(hq, cur)}<p class="hint small">Recorded time from your time log. Breaks aren't counted.</p>`
          : empty({ ico: "timer", title: "No time recorded this week", text: "Start a timer above, or add time by hand on the Time log page." }), { ico: "timer", action: `<a class="linkbtn" href="#/tracking">Time log</a>` })}
        ${section("Insights", ins.length ? `<ul class="ins-list">${ins.map((x) => `<li><b>${esc(x.t)}</b><span>${esc(x.s)}${x.est ? " · estimate" : ""}</span></li>`).join("")}</ul>` : `<p class="hint">Insights appear once there are a few days of recorded time. Each one shows what it's calculated from.</p>`, { ico: "spark" })}
        ${lv.n ? section("Leverage", `<div class="hq-stats"><div class="hq-stat"><span class="hs-l">Reclaimed</span><b class="hs-v">${hours(lv.reclaimed)}<small>/wk</small></b><span class="hs-s est">estimate</span></div><div class="hq-stat"><span class="hs-l">Still possible</span><b class="hs-v">${hours(lv.potential + lv.inProgress)}<small>/wk</small></b><span class="hs-s est">estimate</span></div></div>`, { ico: "leverage", action: `<a class="linkbtn" href="#/leverage">Leverage</a>` }) : ""}
      </div>
    </div>`;
  },
  mount: (view) => mountClock(view),
};

/* ── Time log ──────────────────────────────────────────────────────────── */

R.pages.tracking = {
  title: "Time log",
  render: (ctx) => {
    const hq = hqOf(ctx.state);
    const d = isKey(ctx.params?.d) && ctx.params.d <= ctx.today ? ctx.params.d : ctx.today;
    const entries = list(ctx.state, "timeentry");
    const dayEntries = entries.filter((e) => dayKey(e.start) === d).sort((a, b) => a.start.localeCompare(b.start));
    const day = timeTotals(entries, hq.time.categories, d, d);
    const overlaps = entryOverlaps(dayEntries);
    const nowD = new Date();
    const toConfirm = unrecordedEvents(list(ctx.state, "event"), entries, d, d === ctx.today ? dayMinutes(nowD) : null, ctx.today).slice(0, 5);
    const unclassified = dayEntries.filter((e) => !e.isBreak && (!e.category || !catOf(hq, e.category)));
    const evr = estimateVsRecorded(list(ctx.state, "task"), entries, weekStart(d), addDays(weekStart(d), 6));
    const a = weekStart(d), z = addDays(a, 6);
    const wk = timeTotals(entries, hq.time.categories, a, z > ctx.today ? ctx.today : z);
    const maxDay = Math.max(60, ...Object.values(wk.byDay));
    const byDayGroup = (k) => {
      const t = timeTotals(entries, hq.time.categories, k, k);
      return { t, segs: [...GROUPS.map(([g, , c]) => [t.byGroup[g] || 0, c]), [t.unclassified, "#4A505C"]].filter(([m]) => m) };
    };
    // planned (calendar) vs recorded (log) for the week, by category name
    const plannedByCat = {};
    for (let k = a; k <= z; k = addDays(k, 1)) for (const [c, m] of Object.entries(plannedMinutes(list(ctx.state, "event"), k).byCat)) plannedByCat[c] = (plannedByCat[c] || 0) + m;
    const pvr = hq.time.categories.map((c) => ({ c, planned: plannedByCat[c.name] || 0, rec: wk.byCat[c.id] || 0 })).filter((x) => x.planned || x.rec).sort((x, y) => (y.planned + y.rec) - (x.planned + x.rec));
    const maxPvr = Math.max(1, ...pvr.map((x) => Math.max(x.planned, x.rec)));
    const pd = parseKey(d);
    return `${header(ctx, { title: "Time log", actions: `<button type="button" class="btn" data-act="hq-new" data-kind="timeentry">${icon("plus")}<span>Add time</span></button>` })}
    ${timerCard(ctx)}
    <div class="hq-cols">
      <div class="col">
        <section class="card">
          <div class="cardhead"><h2 data-ico="timer">${d === ctx.today ? "Today" : `${WD_LONG[pd.getDay()]}, ${MO[pd.getMonth()]} ${pd.getDate()}`} <span class="sub">${day.total ? `${hours(day.total)} recorded${day.breaks ? ` · ${dur(day.breaks)} breaks` : ""}` : ""}</span></h2>
            <div class="daynav"><button type="button" class="nav" data-act="tl-day" data-d="${addDays(d, -1)}" aria-label="Previous day">‹</button><button type="button" class="nav" data-act="tl-day" data-d="${addDays(d, 1)}" aria-label="Next day"${d >= ctx.today ? " disabled" : ""}>›</button></div></div>
          ${dayEntries.length ? `<ul class="te-list">${dayEntries.map((e) => {
            const c = catOf(hq, e.category);
            return `<li><button type="button" class="te" data-act="hq-edit" data-kind="timeentry" data-id="${esc(e.id)}" style="--ec:${esc(catColor(hq, e.category))}">
              <span class="te-t">${timeText(hhmm(e.start))}<em>${e.end ? timeText(hhmm(e.end)) : "now"}</em></span>
              <span class="te-b"><b>${esc(c?.name || "Unclassified")}${e.project ? ` · ${esc(e.project)}` : ""}</b>${e.note ? `<span>${esc(e.note)}</span>` : ""}</span>
              ${e.focus ? chip("Focus", "acc") : ""}${e.isBreak ? chip("Break", "calm") : ""}${overlaps.has(e.id) ? chip("Overlaps", "warn") : ""}${e.from === "event" ? chip("From calendar", "est") : ""}
              <span class="te-d">${e.end ? dur(entryMinutes(e)) : `<span data-clock="${esc(e.start)}">${clock(entryMinutes(e))}</span>`}</span>
            </button></li>`;
          }).join("")}</ul>` : empty({ ico: "timer", title: "Nothing recorded", text: d === ctx.today ? "Start a timer above when you begin something, or add time by hand." : "No entries on this day." })}
          ${overlaps.size ? `<p class="hint small warnline">${plural(overlaps.size, "entry", "entries")} overlap, so some time is counted twice. Edit one to fix it.</p>` : ""}
          ${unclassified.length > 1 ? `<form class="te-bulk" data-form="te-bulk" data-ids="${esc(unclassified.map((e) => e.id).join(","))}"><span>${plural(unclassified.length, "entry", "entries")} without a category:</span><span class="inp"><select name="cat" aria-label="Category">${hq.time.categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}</select></span><button type="submit" class="btn sm">File them all</button></form>` : ""}
        </section>
        ${toConfirm.length ? section("From your calendar", `<ul class="te-confirm">${toConfirm.map((o) => `<li><span class="te-t">${timeText(fromMin(o.start))}<em>${dur(o.finish - o.start)}</em></span><b>${esc(o.ev.title)}</b><button type="button" class="btn sm" data-act="te-from-event" data-id="${esc(o.ev.id)}" data-d="${d}" data-s="${o.start}" data-f="${Math.min(1439, o.finish)}">Record it</button></li>`).join("")}</ul>
          <p class="hint small">These events have ended and nothing in your log covers them. Scheduled isn't the same as spent, so nothing is recorded until you confirm it.</p>`, { ico: "calendar" }) : ""}
        ${section("Planned vs recorded", pvr.length ? `<ul class="pvr">${pvr.map((x) => `<li><span class="pvr-n">${esc(x.c.name)}</span>
            <span class="pvr-bars"><i class="pl" style="width:${(x.planned / maxPvr) * 100}%"></i><i class="rc" style="width:${(x.rec / maxPvr) * 100}%;--ec:${esc(catColor(hq, x.c.id))}"></i></span>
            <span class="pvr-v">${x.planned ? hours(x.planned) : "—"}<em>${x.rec ? hours(x.rec) : "—"}</em></span></li>`).join("")}</ul>
            <p class="hint small"><b>Planned</b> is timed events in your calendar with that category name; <b>recorded</b> is your time log. Week of ${shortDate(a)}.</p>`
          : `<p class="hint">Give calendar events a category (like Meetings) and record time against the same category to compare them here.</p>`, { ico: "calendar" })}
      </div>
      <div class="col">
        ${section("This week", wk.total ? `<div class="wkbars">${Array.from({ length: 7 }, (_, i) => {
            const k = addDays(a, i);
            const { t, segs } = byDayGroup(k);
            return `<button type="button" class="wkb${k === d ? " on" : ""}" data-act="tl-day" data-d="${k}"${k > ctx.today ? " disabled" : ""} title="${shortDate(k)}: ${hours(t.total)}"><span class="wkb-bar" style="height:${(t.total / maxDay) * 100}%">${segs.map(([m, c]) => `<i style="flex:${m};--ec:${c}"></i>`).join("")}</span><em>${WD[parseKey(k).getDay()][0]}</em></button>`;
          }).join("")}</div>
          <div class="hq-stats"><div class="hq-stat"><span class="hs-l">Recorded</span><b class="hs-v">${hours(wk.total)}</b></div><div class="hq-stat"><span class="hs-l">Focus</span><b class="hs-v">${hours(wk.focus)}</b></div></div>
          <ul class="catlist">${Object.entries(wk.byCat).sort((x, y) => y[1] - x[1]).map(([id, m]) => `<li style="--ec:${esc(catColor(hq, id))}"><span>${esc(catOf(hq, id)?.name || id)}</span>${bar(m / wk.total, "")}<b>${hours(m)}</b></li>`).join("")}${wk.unclassified ? `<li style="--ec:#4A505C"><span>Unclassified</span>${bar(wk.unclassified / wk.total, "")}<b>${hours(wk.unclassified)}</b></li>` : ""}</ul>`
          : empty({ ico: "timer", title: "Nothing recorded this week" }), { ico: "pie" })}
        ${weeksCard(ctx)}
        ${evr.length ? section("Estimated vs recorded", `<ul class="evr">${evr.map((x) => `<li><span>${esc(x.task.title)}</span><b>${dur(x.recorded)}</b><em>estimated ${dur(x.estimate)}${x.recorded > x.estimate * 1.25 ? " · took longer" : x.recorded < x.estimate * 0.75 ? " · quicker" : ""}</em></li>`).join("")}</ul><p class="hint small">Tasks finished this week that had an estimate and time recorded against them (start a timer from a task to link it).</p>`, { ico: "target" }) : ""}
        ${categoriesCard(hq)}
      </div>
    </div>`;
  },
  mount: (view) => mountClock(view),
};
R.forms["te-bulk"] = (f) => {
  const ids = f.dataset.ids.split(",").filter(Boolean);
  const cat = f.elements.cat.value;
  for (const id of ids) { const e = byId(H.state(), "timeentry", id); if (e) saveRecord("timeentry", { ...e, category: cat }, { silent: true }); }
  H.toast(`${plural(ids.length, "entry", "entries")} filed under ${catOf(hqOf(H.state()), cat)?.name || cat}`);
};
R.acts["te-from-event"] = (el) => {
  const ev = byId(H.state(), "event", el.dataset.id);
  if (!ev) return false;
  const d = el.dataset.d, s = fromMin(Number(el.dataset.s)), f = fromMin(Number(el.dataset.f));
  saveRecord("timeentry", { start: new Date(`${d}T${s}:00`).toISOString(), end: new Date(`${d}T${f}:00`).toISOString(), category: catIdByName(hqOf(H.state()), ev.category) || undefined, note: ev.title, eventId: ev.id, from: "event" }, { silent: true });
  H.toast(`“${ev.title}” recorded, ${timeText(s)}–${timeText(f)}`);
  return false;
};
/** Twelve weeks of recorded time on the shared chart; weeks with nothing recorded are gaps. */
function weeksCard(ctx) {
  const w = weeklyHours(list(ctx.state, "timeentry"), ctx.today, 12);
  const known = w.filter((x) => x.total != null);
  if (!known.length) return "";
  const h = (m) => (m == null ? null : Math.round((m / 60) * 10) / 10);
  const avg = known.filter((x) => !x.partial);
  const label = `Recorded hours per week over 12 weeks: ${known.length} weeks with entries${avg.length ? `, about ${hours(avg.reduce((n, x) => n + x.total, 0) / avg.length)} a week` : ""}.`;
  return section("Week by week", `${seriesChart({
    keys: w.map((x) => x.a),
    series: [
      { name: "Recorded", values: w.map((x) => h(x.total)), color: "var(--a-time)" },
      { name: "Focus", values: w.map((x) => h(x.focus)), color: "var(--a-mind)", dashed: true },
    ],
    fmt: (v) => `${v} h`, short: (k) => shortDate(k), long: (k) => `Week of ${shortDate(k)}${k === w.at(-1).a ? " (so far)" : ""}`,
    href: (k) => `#/tracking?d=${k}`, label, zero: true, h: 120,
  })}<p class="hint small">${avg.length ? `About ${hours(avg.reduce((n, x) => n + x.total, 0) / avg.length)} a week over ${plural(avg.length, "full week")} with entries (calculated). ` : ""}Weeks with nothing recorded are left as gaps, not counted as zero.</p>`, { ico: "trend" });
}

R.acts["tl-day"] = (el) => { H.setRouteParams({ d: el.dataset.d }); return false; };

function categoriesCard(hq) {
  return section("Categories", `<form data-form="tcats" class="tcats">
      <ul>${hq.time.categories.map((c, i) => `<li><label class="sw sw-pick" style="--ec:${esc(catStyle(hq, c.id).color)}" title="Colour for ${esc(c.name)}"><input type="color" name="k${i}" value="${esc(catStyle(hq, c.id).color)}" aria-label="Colour for ${esc(c.name)}"></label><input name="n${i}" value="${esc(c.name)}" maxlength="40" aria-label="Category name"><input type="hidden" name="id${i}" value="${esc(c.id)}"><span class="inp"><select name="g${i}" aria-label="Group">${GROUPS.map(([g, l]) => `<option value="${g}"${g === c.group ? " selected" : ""}>${l}</option>`).join("")}</select></span><span class="inp"><select name="c${i}" aria-label="Leverage class"><option value="none">No class</option>${Object.entries(TIME_CLASSES).map(([k, l]) => `<option value="${k}"${k === c.cls ? " selected" : ""}>${l}</option>`).join("")}</select></span></li>`).join("")}
        <li class="is-new"><span class="sw"></span><input name="nnew" placeholder="Add a category" maxlength="40" aria-label="New category"><span class="inp"><select name="gnew" aria-label="Group">${GROUPS.map(([g, l]) => `<option value="${g}">${l}</option>`).join("")}</select></span></li></ul>
      <div class="formfoot"><span class="hint small">Clear a name to remove it. Entries keep their history; a removed category shows as unclassified. The class (strategic, routine operations, could be delegated…) is used on the Leverage page.</span><button type="submit" class="btn">Save categories</button></div>
    </form>`, { ico: "sliders" });
}
R.forms.tcats = (f) => {
  const hq = hqOf(H.state());
  const cats = [];
  for (let i = 0; f.elements[`id${i}`]; i++) {
    const name = f.elements[`n${i}`].value.trim();
    if (!name) continue;
    const old = hq.time.categories.find((c) => c.id === f.elements[`id${i}`].value);
    // a colour is kept only when it isn't the default, so a default can improve later
    const id = f.elements[`id${i}`].value, group = f.elements[`g${i}`].value;
    const pick = String(f.elements[`k${i}`]?.value || "").toUpperCase();
    const def = String((CAT_DEFAULTS[id] || GROUP_STYLE[group] || {}).color || "").toUpperCase();
    cats.push({ ...old, id, name, group, cls: f.elements[`c${i}`]?.value || old?.cls, color: pick && pick !== def ? pick : undefined });
  }
  const nn = f.elements.nnew.value.trim();
  if (nn) {
    let id = nn.toLowerCase().replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "cat";
    while (cats.some((c) => c.id === id)) id += "-2";
    cats.push({ id, name: nn, group: f.elements.gnew.value });
  }
  if (!cats.length) { H.toast("Keep at least one category"); return; }
  saveHQ({ ...hq, time: { ...hq.time, categories: cats } });
  H.toast("Categories saved");
};

/* ── Plan & review ─────────────────────────────────────────────────────── */

const OFF = [["", "Normal day"], ["travel", "Travel"], ["holiday", "Holiday"], ["rest", "Rest day"], ["sick", "Sick"], ["other", "Other"]];
const planFor = (st, id, date, scope) => byId(st, "plan", id) || byId(st, "plan", `demo_${id}`) || { id, date, scope, priorities: [] };
const BLOCK_KINDS = [["focus", "Focus"], ["work", "Work"], ["exercise", "Exercise"], ["break", "Break"], ["personal", "Personal"], ["protected", "Protected"]];
const STARTERS = {
  focus: { name: "Focus mornings", blocks: [{ days: [1, 2, 3, 4, 5], start: "08:30", end: "11:00", label: "Deep work", kind: "focus" }, { days: [1, 2, 3, 4, 5], start: "12:30", end: "13:15", label: "Lunch", kind: "break" }, { days: [1, 2, 3, 4, 5], start: "16:30", end: "17:00", label: "Plan tomorrow", kind: "work" }] },
  maker: { name: "Maker / manager", blocks: [{ days: [1, 3, 5], start: "09:00", end: "12:30", label: "Maker time", kind: "focus" }, { days: [2, 4], start: "09:00", end: "12:00", label: "Meetings window", kind: "work" }, { days: [1, 2, 3, 4, 5], start: "12:30", end: "13:30", label: "Lunch", kind: "break" }] },
};

R.pages.planning = {
  title: "Plan & review",
  render: (ctx) => {
    const st = ctx.state, hq = hqOf(st);
    const d = isKey(ctx.params?.d) ? ctx.params.d : ctx.today;
    const dp = planFor(st, `d-${d}`, d, "day");
    const a = weekStart(d), z = addDays(a, 6);
    const wp = planFor(st, `w-${a}`, a, "week");
    const ag = agendaFor(ctx, d);
    const wd = weekdayOf(d);
    const workday = hq.time.workDays.includes(wd) && !dp.off;
    // the week, as it happened
    const tasksDone = list(st, "task").filter((t) => t.status === "done" && t.completedAt && dayKey(t.completedAt) >= a && dayKey(t.completedAt) <= z).length;
    const wk = timeTotals(list(st, "timeentry"), hq.time.categories, a, z);
    const evN = eventsBetween(list(st, "event"), a, z).length;
    const pd = parseKey(d);
    const pr = dp.priorities || [];
    const wpr = wp.priorities || [];
    return `${header(ctx, { title: "Plan & review" })}
    <div class="plan-bar">
      <div class="cal-nav"><button type="button" class="nav" data-act="pl-day" data-d="${addDays(d, -1)}" aria-label="Previous day">‹</button><button type="button" class="btn sm" data-act="pl-day" data-d="${ctx.today}">Today</button><button type="button" class="nav" data-act="pl-day" data-d="${addDays(d, 1)}" aria-label="Next day">›</button>
      <h2 class="cal-title">${d === ctx.today ? "Today" : d === addDays(ctx.today, 1) ? "Tomorrow" : WD_LONG[pd.getDay()]}, ${MO_LONG[pd.getMonth()]} ${pd.getDate()}</h2></div>
    </div>
    <div class="hq-cols">
      <div class="col">
        <section class="card">
          <div class="cardhead"><h2 data-ico="target">Priorities</h2></div>
          ${pr.length ? `<ol class="pri-list">${pr.map((p, i) => `<li class="pri${p.done ? " done" : ""}"><button type="button" class="pri-chk" data-act="pri-toggle" data-d="${d}" data-i="${i}" aria-pressed="${!!p.done}" aria-label="${p.done ? "Mark not done" : "Mark done"}">${p.done ? icon("check") : ""}</button><span class="pri-t">${esc(p.title)}</span><button type="button" class="pri-x" data-act="pri-del" data-d="${d}" data-i="${i}" aria-label="Remove">${icon("x")}</button></li>`).join("")}</ol>` : ""}
          ${pr.length < 5 ? `<form class="pri-add" data-form="pri-add" data-d="${d}"><input name="title" placeholder="${pr.length ? "Add another" : "What matters most that day?"}" maxlength="200" autocomplete="off" aria-label="Add a priority"><button type="submit" class="btn">Add</button></form>` : ""}
        </section>
        <section class="card">
          <div class="cardhead"><h2 data-ico="sun">The day</h2></div>
          <div class="offseg tabs" role="group" aria-label="What kind of day">${OFF.map(([v, l]) => `<button type="button" class="tab${(dp.off || "") === v ? " on" : ""}" data-act="pl-off" data-d="${d}" data-v="${v}" aria-pressed="${(dp.off || "") === v}">${l}</button>`).join("")}</div>
          <p class="hint small">${dp.off ? "An exception: your time-block template is set aside for this day, and nothing counts as missed." : workday ? `Work hours ${timeText(hq.time.workStart)}–${timeText(hq.time.workEnd)}.` : "Not one of your work days."}</p>
          ${ag.timed.length ? `<ol class="ag-list">${ag.timed.map((x) => `<li class="ag-row ag-${x.kind}" style="--ec:${esc(x.kind === "event" ? eventColor(hq, x.rec) : x.kind === "block" ? "#8A91A1" : "#FFA466")}"><span class="ag-t">${timeText(fromMin(x.s))}<em>${dur(x.f - x.s)}</em></span><div class="ag-b"><b>${esc(x.title)}</b>${x.sub ? `<span>${esc(x.sub)}</span>` : ""}</div></li>`).join("")}</ol>` : `<p class="hint">Nothing timed on the calendar.</p>`}
        </section>
        ${assistantCard(ctx, d)}
        ${blocksCard(hq)}
      </div>
      <div class="col">
        <section class="card">
          <div class="cardhead"><h2 data-ico="review">Week of ${shortDate(a)}</h2>${wp.reviewedAt ? `<span class="hq-chip ok">Reviewed ${shortDate(localKey(wp.reviewedAt))}</span>` : ""}</div>
          <div class="hq-stats"><div class="hq-stat"><span class="hs-l">Tasks done</span><b class="hs-v">${tasksDone}</b></div><div class="hq-stat"><span class="hs-l">Recorded</span><b class="hs-v">${hours(wk.total)}</b></div><div class="hq-stat"><span class="hs-l">Focus</span><b class="hs-v">${hours(wk.focus)}</b></div><div class="hq-stat"><span class="hs-l">Events</span><b class="hs-v">${evN}</b></div></div>
          <h3 class="sub-h">Week priorities</h3>
          ${wpr.length ? `<ol class="pri-list">${wpr.map((p, i) => `<li class="pri${p.done ? " done" : ""}"><button type="button" class="pri-chk" data-act="wpri-toggle" data-w="${a}" data-i="${i}" aria-pressed="${!!p.done}" aria-label="${p.done ? "Mark not done" : "Mark done"}">${p.done ? icon("check") : ""}</button><span class="pri-t">${esc(p.title)}</span><button type="button" class="pri-x" data-act="wpri-del" data-w="${a}" data-i="${i}" aria-label="Remove">${icon("x")}</button></li>`).join("")}</ol>` : ""}
          ${wpr.length < 7 ? `<form class="pri-add" data-form="wpri-add" data-w="${a}"><input name="title" placeholder="A priority for the week" maxlength="200" autocomplete="off" aria-label="Add a week priority"><button type="submit" class="btn">Add</button></form>` : ""}
          <form class="review-f" data-form="wreview" data-w="${a}">
            <label class="field wide"><span>What went well</span><span class="inp ta"><textarea name="wentWell" rows="3">${esc(wp.wentWell || "")}</textarea></span></label>
            <label class="field wide"><span>What to change next week</span><span class="inp ta"><textarea name="improve" rows="3">${esc(wp.improve || "")}</textarea></span></label>
            <label class="field wide"><span>Notes</span><span class="inp ta"><textarea name="notes" rows="2">${esc(wp.notes || "")}</textarea></span></label>
            <div class="formfoot"><span class="hint small">Your words, kept with the week. Nothing here is scored.</span><button type="submit" class="btn primary">${wp.reviewedAt ? "Update review" : "Save review"}</button></div>
          </form>
        </section>
        <section class="card">
          <div class="cardhead"><h2 data-ico="sliders">Work week</h2></div>
          <form data-form="workweek" class="workweek">
            <div class="r-days">${WD.map((w, i) => `<label class="dchip"><input type="checkbox" name="wd" value="${i}"${hq.time.workDays.includes(i) ? " checked" : ""}><span>${w}</span></label>`).join("")}</div>
            <div class="hq-fields"><label class="field"><span>Work starts</span><span class="inp"><input type="time" name="ws" value="${hq.time.workStart}"></span></label><label class="field"><span>Work ends</span><span class="inp"><input type="time" name="we" value="${hq.time.workEnd}"></span></label></div>
            <div class="formfoot"><span class="hint small">Used for open windows and planning. Change it whenever your week changes.</span><button type="submit" class="btn">Save</button></div>
          </form>
        </section>
      </div>
    </div>`;
  },
};

/* ── the planning assistant (js/hq/planner.js): observations with their basis, suggestions you act on ── */

const NOTE_ICO = { conflict: "x", buffer: "pause", over: "flame", estimate: "timer", focus: "target", block: "grid", batch: "repeat", risk: "flame", balance: "sliders" };
function assistantCard(ctx, d) {
  const st = ctx.state, hq = hqOf(st);
  const plans = Object.fromEntries(list(st, "plan").filter((p) => p.scope === "day").map((p) => [p.date.slice(0, 10), p]));
  const nowMin = dayMinutes();
  const base = { events: list(st, "event"), tasks: list(st, "task"), entries: list(st, "timeentry"), hqTime: hq.time, categories: hq.time.categories, plans, today: ctx.today, nowMin };
  const p = planDay({ ...base, day: d });
  const past = d < ctx.today;
  const risk = d === ctx.today ? deadlineRisk(base) : [];
  const bal = d === ctx.today ? workLifeBalance({ entries: base.entries, categories: base.categories, today: ctx.today }) : null;
  const stat = (label, v, tag, title) => `<div class="pa-s" title="${esc(title)}"><span class="hs-l">${label}</span><b>${v}</b><em class="${tag}">${tag}</em></div>`;
  const notes = [...p.notes];
  for (const r of risk.filter((x) => !(x.day === d && p.notes.some((n) => n.kind === "over")))) notes.push({ kind: "risk", text: `By ${shortDate(r.day)}: ${r.tasks.map((t) => `“${t.title}”`).join(", ")} need about ${dur(r.need)} with ${dur(r.free)} open until then (${dur(r.short)} short).`, basis: "estimates and open work hours over the coming days" });
  if (bal) notes.push({ kind: "balance", text: `Last ${bal.days} days: ${hours(bal.work)} of work recorded and ${hours(bal.personal)} of personal, health and learning time${bal.unclassified ? ` (${hours(bal.unclassified)} without a category)` : ""}.`, basis: `your time log, ${plural(bal.daysRecorded, "day")} with entries` });
  if (past) return section("How the day went", `<div class="pa-stats">${stat("Scheduled", dur(p.scheduled), "planned", "Calendar events in work hours")}${stat("Recorded", dur(p.recorded), "recorded", "Time entries in your time log")}</div>
    <p class="hint small">Scheduled time is what the calendar planned; only recorded time says what happened. ${p.recorded ? "" : "Nothing was recorded that day, so it's unknown, not zero."}</p>`, { ico: "history" });
  if (!p.workday) return section("Planning", `<p class="hint">${p.off ? "Marked as a day off, so nothing is planned against it and nothing counts as missed." : "Not one of your work days."}${p.due.length ? ` ${plural(p.due.length, "task")} due all the same.` : ""}</p>`, { ico: "plan" });
  return section("Planning assistant", `
    <div class="pa-stats">
      ${stat("Scheduled", dur(p.scheduled), "planned", "Calendar events in your work hours")}
      ${stat(d === ctx.today ? "Available" : "Open", dur(p.available), "available", d === ctx.today ? "Work hours still ahead with nothing scheduled" : "Work hours with nothing scheduled")}
      ${stat("Tasks due", `${p.due.length}${p.estimated ? ` · ${dur(p.estimated)}` : ""}`, "estimated", "Your own estimates for the tasks due")}
      ${d === ctx.today ? stat("Recorded", dur(p.recorded), "recorded", "Time entries so far today") : ""}
      ${p.unrecorded ? stat("Unrecorded", dur(p.unrecorded), "unknown", "Work hours already past today with nothing in the time log") : ""}
    </div>
    ${p.fits.length ? `<h3 class="sub-h">Could fit today</h3><ul class="pa-fits">${p.fits.map((x) => `<li><span class="pa-t">${timeText(fromMin(x.s))}–${timeText(fromMin(x.f))}</span><b>${esc(x.task.title)}</b><em>${dur(x.task.estimateMin)} estimated</em><button type="button" class="btn sm" data-act="pa-block" data-id="${esc(x.task.id)}" data-d="${d}" data-s="${x.s}" data-m="${x.task.estimateMin}">Block it</button></li>`).join("")}</ul>
      <p class="hint small">A suggestion from your estimates and the open windows. “Block it” adds a task block in Ash HQ only; no other calendar is changed.</p>` : ""}
    ${notes.length ? `<ul class="pa-notes">${notes.map((n) => `<li class="pa-${n.kind}">${icon(NOTE_ICO[n.kind] || "spark")}<div><p>${esc(n.text)}</p><span>Based on ${esc(n.basis)}</span></div></li>`).join("")}</ul>` : `<p class="hint">Nothing to flag: no overlaps, and the estimates fit the open time.</p>`}`, { ico: "spark" });
}
R.acts["pa-block"] = (el) => {
  const t = byId(H.state(), "task", el.dataset.id);
  if (!t) return false;
  patchRecord("task", t.id, { scheduledFor: `${el.dataset.d}T${fromMin(Number(el.dataset.s))}`, scheduledMin: Number(el.dataset.m) });
  H.toast(`“${t.title}” blocked at ${timeText(fromMin(Number(el.dataset.s)))}`);
  return false;
};

function blocksCard(hq) {
  const bl = hq.time.blocks;
  return section("Time-block template", `${bl.length ? `<form data-form="tblocks" class="tblocks"><ul>${bl.map((b, i) => `<li>
      <div class="r-days">${WD.map((w, j) => `<label class="dchip"><input type="checkbox" name="d${i}" value="${j}"${b.days.includes(j) ? " checked" : ""}><span>${w[0]}</span></label>`).join("")}</div>
      <span class="inp"><input type="time" name="s${i}" value="${b.start}" aria-label="Starts"></span><span class="inp"><input type="time" name="e${i}" value="${b.end}" aria-label="Ends"></span>
      <span class="inp grow"><input name="l${i}" value="${esc(b.label)}" maxlength="60" aria-label="Label"></span>
      <span class="inp"><select name="k${i}" aria-label="Kind">${BLOCK_KINDS.map(([v, l]) => `<option value="${v}"${v === b.kind ? " selected" : ""}>${l}</option>`).join("")}</select></span>
      <button type="button" class="pri-x" data-act="tb-del" data-i="${i}" aria-label="Remove block">${icon("x")}</button>
    </li>`).join("")}</ul><div class="formfoot"><button type="button" class="btn ghost" data-act="tb-add">${icon("plus")}<span>Add a block</span></button><button type="submit" class="btn">Save template</button></div></form>`
    : `<p class="hint">A template of recurring blocks (focus, meetings, exercise, breaks) that shows on your calendar and agenda. Days marked as travel or holiday skip it.</p>
       <div class="starters">${Object.entries(STARTERS).map(([k, s]) => `<button type="button" class="btn" data-act="tb-starter" data-k="${k}">Start from “${s.name}”</button>`).join("")}<button type="button" class="btn ghost" data-act="tb-add">${icon("plus")}<span>Blank block</span></button></div>`}`, { ico: "grid" });
}

/* plan actions */
R.acts["pl-day"] = (el) => { H.setRouteParams({ d: el.dataset.d }); return false; };
R.acts["pl-off"] = (el) => {
  const d = el.dataset.d;
  const p = planFor(H.state(), `d-${d}`, d, "day");
  saveRecord("plan", { ...p, off: el.dataset.v || "" }, { silent: true });
  return false;
};
const weekPlan = (w) => planFor(H.state(), `w-${w}`, w, "week");
R.forms["wpri-add"] = (f) => {
  const title = f.elements.title.value.trim();
  if (!title) return;
  const p = weekPlan(f.dataset.w);
  saveRecord("plan", { ...p, priorities: [...(p.priorities || []), { title }] }, { silent: true });
  f.reset();
};
R.acts["wpri-toggle"] = (el) => {
  const p = weekPlan(el.dataset.w);
  saveRecord("plan", { ...p, priorities: (p.priorities || []).map((x, i) => (i === Number(el.dataset.i) ? { ...x, done: !x.done } : x)) }, { silent: true });
  return false;
};
R.acts["wpri-del"] = (el) => {
  const p = weekPlan(el.dataset.w);
  saveRecord("plan", { ...p, priorities: (p.priorities || []).filter((_, i) => i !== Number(el.dataset.i)) }, { silent: true });
  return false;
};
R.forms.wreview = (f) => {
  const p = weekPlan(f.dataset.w);
  saveRecord("plan", { ...p, wentWell: f.elements.wentWell.value, improve: f.elements.improve.value, notes: f.elements.notes.value, reviewedAt: new Date().toISOString() }, { silent: true });
  H.toast("Week review saved");
};
R.forms.workweek = (f) => {
  const hq = hqOf(H.state());
  const days = [...f.querySelectorAll('input[name="wd"]:checked')].map((x) => Number(x.value));
  if (f.elements.ws.value >= f.elements.we.value) { H.toast("Work has to end after it starts"); return; }
  saveHQ({ ...hq, time: { ...hq.time, workDays: days, workStart: f.elements.ws.value, workEnd: f.elements.we.value } });
  H.toast("Work week saved");
};
function readBlocks(f) {
  const out = [];
  for (let i = 0; f.elements[`s${i}`]; i++) {
    out.push({ days: [...f.querySelectorAll(`input[name="d${i}"]:checked`)].map((x) => Number(x.value)), start: f.elements[`s${i}`].value, end: f.elements[`e${i}`].value, label: f.elements[`l${i}`].value.trim() || "Block", kind: f.elements[`k${i}`].value });
  }
  return out;
}
R.forms.tblocks = (f) => {
  const hq = hqOf(H.state());
  const blocks = readBlocks(f);
  const bad = blocks.find((b) => !b.start || !b.end || b.start >= b.end);
  if (bad) { H.toast(`“${bad.label}” has to end after it starts`); return; }
  saveHQ({ ...hq, time: { ...hq.time, blocks } });
  H.toast("Template saved");
};
R.acts["tb-add"] = () => {
  const hq = hqOf(H.state());
  const f = document.querySelector('form[data-form="tblocks"]');
  const cur = f ? readBlocks(f) : hq.time.blocks;
  saveHQ({ ...hq, time: { ...hq.time, blocks: [...cur, { days: [1, 2, 3, 4, 5], start: "09:00", end: "10:00", label: "Focus", kind: "focus" }] } });
  return false;
};
R.acts["tb-del"] = (el) => {
  const hq = hqOf(H.state());
  const f = document.querySelector('form[data-form="tblocks"]');
  const cur = f ? readBlocks(f) : hq.time.blocks;
  saveHQ({ ...hq, time: { ...hq.time, blocks: cur.filter((_, i) => i !== Number(el.dataset.i)) } });
  return false;
};
R.acts["tb-starter"] = (el) => {
  const hq = hqOf(H.state());
  const s = STARTERS[el.dataset.k];
  if (!s) return false;
  saveHQ({ ...hq, time: { ...hq.time, blocks: s.blocks } });
  H.toast(`“${s.name}” added. Adjust it to fit your week.`);
  return false;
};

/* ── Leverage ──────────────────────────────────────────────────────────── */

const LTYPE = { delegate: "Delegate", automate: "Automate", eliminate: "Eliminate", simplify: "Simplify", batch: "Batch" };
const LSTAT = { idea: ["Idea", ""], evaluating: ["Evaluating", "calm"], "in-progress": ["In progress", "acc"], done: ["Done", "ok"], kept: ["Keeping it", ""] };

R.pages.leverage = {
  title: "Leverage",
  render: (ctx) => {
    const hq = hqOf(ctx.state), cur = hq.wealth.currency;
    const items = list(ctx.state, "leverage");
    const t = leverageTotals(items);
    const done = items.filter((l) => l.status === "done");
    const doneCost = done.reduce((n, l) => n + (l.costMonthly || 0), 0);
    const flagged = list(ctx.state, "task").filter((x) => x.status === "open" && x.leverage);
    const order = { "in-progress": 0, evaluating: 1, idea: 2, done: 3, kept: 4 };
    const sorted = [...items].sort((a, b) => order[a.status] - order[b.status] || leverageMath(b).weekly - leverageMath(a).weekly);
    const W = (m) => `${hours(m)}<small>/wk</small>`;
    return `${header(ctx, { title: "Leverage", sub: "Work you could delegate, automate, simplify, batch or drop: what it costs you in time, and what it would cost to hand off.", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="leverage">${icon("plus")}<span>Add an opportunity</span></button>` })}
    ${items.length ? `<section class="card lv-sum">
      <div class="hq-stats">
        <div class="hq-stat"><span class="hs-l">Reclaimed</span><b class="hs-v">${W(t.reclaimed)}</b><span class="hs-s">${hours(t.reclaimed * 52 / 12)} a month · ${hours(t.reclaimed * 52)} a year</span></div>
        <div class="hq-stat"><span class="hs-l">In progress</span><b class="hs-v">${W(t.inProgress)}</b><span class="hs-s">${hours(t.inProgress * 52)} a year if it lands</span></div>
        <div class="hq-stat"><span class="hs-l">Still on the table</span><b class="hs-v">${W(t.potential)}</b><span class="hs-s">ideas and options being weighed</span></div>
        <div class="hq-stat"><span class="hs-l">Cost of what's handed off</span><b class="hs-v">${doneCost ? money(doneCost, cur, { cents: false }) : "—"}<small>${doneCost ? "/mo" : ""}</small></b><span class="hs-s">${doneCost && t.reclaimed ? `≈ ${money(doneCost / ((t.reclaimed * 52 / 12) / 60), cur, { cents: false })} per hour reclaimed` : "nothing paid yet"}</span></div>
      </div>
      <p class="hint small">All estimates, from your own numbers: times a week × minutes each, 52 weeks a year. Nothing here is a recommendation to spend.</p>
    </section>
    <ul class="lv-list">${sorted.map((l) => {
      const m = leverageMath(l);
      const [sl, sc] = LSTAT[l.status] || ["", ""];
      return `<li><button type="button" class="lv card" data-act="hq-edit" data-kind="leverage" data-id="${esc(l.id)}">
        <span class="lv-h"><b>${esc(l.name)}</b><span>${chip(LTYPE[l.type] || l.type, "calm")}${chip(sl, sc)}</span></span>
        <span class="lv-n">${l.oneTime ? `<b>${dur(m.once)}</b><em>one-time</em>` : `<b>${dur(m.weekly)}</b><em>a week · ${hours(m.yearly)} a year</em>`}</span>
        <span class="lv-m">${[l.owner ? `Now: ${esc(l.owner)}` : "", l.delegate ? `Could be: ${esc(l.delegate)}` : "", m.cost.monthly ? `${money(m.cost.monthly, cur, { cents: false })}/mo` : "", m.cost.once ? `${money(m.cost.once, cur, { cents: false })} once` : "", m.perHour ? `≈ ${money(m.perHour, cur, { cents: false })}/hour saved` : ""].filter(Boolean).join(" · ")}</span>
      </button></li>`;
    }).join("")}</ul>` : `<section class="card">${empty({ ico: "leverage", title: "No opportunities yet", text: "List recurring work that might not need you: how often it happens and how long it takes. Ash HQ works out the time involved; you decide what to do with it.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="leverage">${icon("plus")}<span>Add the first one</span></button>` })}</section>`}
    ${leverageHours(ctx)}
    ${flagged.length ? section("Tasks you flagged", `<ul class="tlist">${flagged.map((x) => `<li class="trow"><button type="button" class="tbody" data-act="hq-edit" data-kind="task" data-id="${esc(x.id)}"><b>${esc(x.title)}</b><span class="tmeta">${esc(LTYPE[x.leverage])}${x.estimateMin ? `<i>·</i><span class="est">~${dur(x.estimateMin)} each time</span>` : ""}${x.recur ? `<i>·</i>repeats` : ""}</span></button><button type="button" class="btn sm" data-act="lv-from-task" data-id="${esc(x.id)}">Track as opportunity</button></li>`).join("")}</ul>`, { ico: "tasks", sub: "marked “could be handled with less of you”" }) : ""}`;
  },
};
/* where the recorded hours go, by class; repetitive work; what's only yours; and what reclaiming it is worth to you */
const CLASS_COLOR = { strategic: "#72BBFF", creative: "#B09EFF", operations: "#E7C56A", admin: "#9FB5CB", meetings: "#FFA466", delegatable: "#62D4AE", automatable: "#F0A9CF", personal: "#8A91A1" };
function leverageHours(ctx) {
  const st = ctx.state, hq = hqOf(st), cur = hq.wealth.currency;
  const weeks = hoursByClass(list(st, "timeentry"), hq.time.categories, ctx.today, 8);
  const last4 = weeks.slice(-4);
  const tot = {};
  for (const w of last4) for (const [c, m] of Object.entries(w.byClass)) tot[c] = (tot[c] || 0) + m;
  const all = last4.reduce((n, w) => n + w.total, 0), unclassed = last4.reduce((n, w) => n + w.unclassed, 0);
  const items = list(st, "leverage");
  const t = leverageTotals(items);
  const reclaimable = t.potential + t.inProgress; // minutes a week, by your estimates
  const handOff = (tot.delegatable || 0) + (tot.automatable || 0);
  const value = hq.time.hourValue;
  const bottlenecks = items.filter((l) => !l.archived && l.involvement === "required" && l.status !== "done" && leverageMath(l).weekly >= 60).sort((a, b) => leverageMath(b).weekly - leverageMath(a).weekly).slice(0, 4);
  const auto = [...repeatedTasks(list(st, "task"), ctx.today).slice(0, 3).map((r) => ({ t: r.title, s: `added by hand ${r.n} times in 90 days` })), ...items.filter((l) => l.type === "automate" && l.status !== "done" && !l.archived).slice(0, 3).map((l) => ({ t: l.name, s: `${dur(leverageMath(l).weekly)} a week, by your estimate` }))];
  const maxW = Math.max(60, ...weeks.map((w) => (w.byClass.strategic || 0) + (w.byClass.creative || 0) + (w.byClass.operations || 0) + (w.byClass.admin || 0) + (w.byClass.meetings || 0)));
  const body = all ? `
    <div class="gbars">${Object.entries(tot).sort((a, b) => b[1] - a[1]).map(([c, m]) => `<span style="flex:${m};--ec:${CLASS_COLOR[c] || "#8A91A1"}" title="${esc(TIME_CLASSES[c] || c)}: ${hours(m)}"></span>`).join("")}${unclassed ? `<span style="flex:${unclassed};--ec:#4A505C" title="No class: ${hours(unclassed)}"></span>` : ""}</div>
    <ul class="glegend">${Object.entries(tot).sort((a, b) => b[1] - a[1]).map(([c, m]) => `<li style="--ec:${CLASS_COLOR[c] || "#8A91A1"}">${esc(TIME_CLASSES[c] || c)}<b>${hours(m / 4)}<small>/wk</small></b></li>`).join("")}${unclassed ? `<li style="--ec:#4A505C">No class<b>${hours(unclassed / 4)}<small>/wk</small></b></li>` : ""}</ul>
    <h3 class="sub-h">Strategic and operational, week by week</h3>
    <div class="lv-trend">${weeks.map((w) => { const sg = (w.byClass.strategic || 0) + (w.byClass.creative || 0), op = (w.byClass.operations || 0) + (w.byClass.admin || 0) + (w.byClass.meetings || 0); return `<div class="lvt" title="Week of ${shortDate(w.a)}: ${hours(sg)} strategic and creative, ${hours(op)} operations, admin and meetings${w.total ? "" : " (nothing recorded)"}"><span class="lvt-bar">${w.total ? `<i class="op" style="height:${(op / maxW) * 100}%"></i><i class="sg" style="height:${(sg / maxW) * 100}%"></i>` : `<i class="none"></i>`}</span><em>${shortDate(w.a).replace(/^\w+ /, "")}</em></div>`; }).join("")}</div>
    <p class="hint small"><b>Recorded</b> time from your log, last 4 weeks, by the class you gave each category. A week with nothing recorded is shown empty, not as zero.</p>`
    : `<p class="hint">Record time against categories and give each a class (Time log → Categories) to see where your hours go.</p>`;
  return `<section class="card lv-hours"><div class="cardhead"><h2 data-ico="pie">Where your hours go</h2></div>${body}</section>
  <div class="hq-cols">
    <div class="col">${section("Reclaimable time", `<div class="hq-stats"><div class="hq-stat"><span class="hs-l">From your opportunities</span><b class="hs-v">${hours(reclaimable)}<small>/wk</small></b><span class="hs-s">estimated, not yet reclaimed</span></div><div class="hq-stat"><span class="hs-l">Recorded as hand-off-able</span><b class="hs-v">${all ? `${hours(handOff / 4)}<small>/wk</small>` : "—"}</b><span class="hs-s">“could be delegated” or “automated” classes</span></div></div>
      ${value ? `<p class="hint small">At <b>${money(value, cur, { cents: false })} an hour</b> (your assumption), the estimated reclaimable time is worth about ${money((reclaimable / 60) * value * 52 / 12, cur, { cents: false })} a month. Compare it with what handing it off would cost; this is arithmetic on your numbers, not advice.</p>` : ""}
      <form class="su-form" data-form="lv-value"><span class="inp unit"><input type="number" name="v" min="0" step="1" value="${value || ""}" placeholder="optional" aria-label="Your hourly value"><em>${esc(cur)} an hour, your assumption</em></span><button type="submit" class="btn sm">Save</button></form>`, { ico: "timer" })}</div>
    <div class="col">${section("Bottlenecks and automation", `${bottlenecks.length ? `<h3 class="sub-h">Only you, for now</h3><ul class="hq-list">${bottlenecks.map((l) => `<li><button type="button" class="hq-row" data-act="hq-edit" data-kind="leverage" data-id="${esc(l.id)}"><span class="rt"><b>${esc(l.name)}</b><span>${dur(leverageMath(l).weekly)} a week · marked as needing you</span></span></button></li>`).join("")}</ul>` : ""}
      ${auto.length ? `<h3 class="sub-h">Automation candidates</h3><ul class="hq-list">${auto.map((x) => `<li class="hq-row"><span class="rt"><b>${esc(x.t)}</b><span>${esc(x.s)}</span></span></li>`).join("")}</ul>` : ""}
      ${!bottlenecks.length && !auto.length ? `<p class="hint">Nothing stands out yet. Opportunities marked “needs me” and work you keep adding by hand show here.</p>` : ""}`, { ico: "leverage" })}</div>
  </div>`;
}
R.forms["lv-value"] = (f) => {
  const hq = hqOf(H.state());
  const v = Math.max(0, Number(f.elements.v.value) || 0);
  saveHQ({ ...hq, time: { ...hq.time, hourValue: v } });
  H.toast(v ? "Saved as your assumption" : "No hourly value");
};

R.acts["lv-from-task"] = (el) => {
  const t = byId(H.state(), "task", el.dataset.id);
  if (!t) return false;
  const perWeek = t.recur ? ({ daily: 7, weekdays: (t.recur.days || [1, 2, 3, 4, 5]).length, weekly: (t.recur.days?.length || 1) / (t.recur.interval || 1), monthly: 0.23 / (t.recur.interval || 1) }[t.recur.freq] ?? 1) : undefined;
  H.runAct("hq-new", { kind: "leverage", preset: JSON.stringify({ name: t.title, type: t.leverage, minutes: t.estimateMin, perWeek, oneTime: !t.recur, status: "idea", owner: "Me" }) });
  return false;
};

export { isDemo, toMin };
