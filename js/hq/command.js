/* ──────────────────────────────────────────────────────────────────────────
   Sprint 08: the Overview's command centre. What the day holds and what
   needs you come first, then the week ahead; your widgets follow.

     Today      one timeline: events, task blocks, tasks due (timed first,
                then "any time"), all-day items (a trip, a birthday, a bill)
                on top, a line at now; earlier items fold away; the next one
                stands out. Your priorities sit underneath.
     Needs you  the top five from the Action Center (Autopilot's
                suggestions included), each with one obvious next step.
     Coming up  the next seven days, a few items each.

   Each section can be switched off in Customize (hq.overview.command).
   Nothing here counts missing data as failure: an empty day is just clear.
   ────────────────────────────────────────────────────────────────────────── */
import { R, H, list } from "./registry.js";
import { hqOf } from "./records.js";
import { esc, icon, section, empty, money, dur, timeText, plural, shortDate, WD } from "./kit.js";
import { agendaFor, prioritiesWidget } from "./overview.js";
import { actionItems } from "./actioncenter.js";
import { taskBuckets } from "./time.js";
import { eventStyle } from "./calstyle.js";
import { addDays, parseKey, fromMin, dayMinutes } from "./recur.js";

const DEPT_ACC = { time: "time", inbox: "inbox", wealth: "wealth", travel: "travel", lifestyle: "lifestyle", mind: "mind", goals: "goals", health: "health", appearance: "appearance", system: "overview", overview: "overview" };
const ALLDAY_ICO = { trip: "plane", date: "people", bill: "receipt", renewal: "file", event: "calendar", task: "tasks" };
const inMin = (m) => (m < 1 ? "now" : m < 60 ? `in ${Math.round(m)} min` : `in ${dur(Math.round(m))}`);

/** Today's items in one list: [{ s, f, kind, title, sub, color, ico, open }] with timed first, then any-time tasks. */
function todayItems(ctx) {
  const st = ctx.state, hq = hqOf(st), k = ctx.today;
  const ag = agendaFor(ctx, k);
  const timed = ag.timed.map((x) => {
    const sty = x.kind === "event" ? eventStyle(hq, x.rec, { colorBy: hq.calendar.colorBy, calColor: R.calColor }) : null;
    return { ...x, color: sty?.color || x.color || "", ico: sty?.ico || (x.kind === "task" ? "tasks" : "clock"),
      open: x.kind === "event" || x.kind === "task" ? { act: "hq-edit", kind: x.kind, id: x.rec.id } : null };
  });
  const scheduled = new Set(timed.filter((x) => x.kind === "task").map((x) => x.rec.id));
  const b = taskBuckets(list(st, "task"), k);
  const any = b.today.filter((t) => !scheduled.has(t.id)).map((t) => {
    const s = t.dueTime ? Number(t.dueTime.slice(0, 2)) * 60 + Number(t.dueTime.slice(3, 5)) : null;
    return { kind: "task", s, f: s != null ? s + (t.estimateMin || 30) : null, title: t.title, sub: t.estimateMin ? `about ${dur(t.estimateMin)}` : t.category || "Task", ico: "tasks", rec: t, done: { act: "task-done", id: t.id }, open: { act: "hq-edit", kind: "task", id: t.id } };
  });
  const withTime = [...timed, ...any.filter((x) => x.s != null)].sort((a, b2) => a.s - b2.s);
  return { allDay: ag.allDay, withTime, anyTime: any.filter((x) => x.s == null), overdue: b.overdue.length };
}

function row(x, nowMin, { next = false } = {}) {
  const past = x.f != null && x.f <= nowMin, live = x.s != null && x.s <= nowMin && x.f > nowMin;
  const tag = x.open ? `button type="button" data-act="${x.open.act}" data-kind="${x.open.kind}" data-id="${esc(x.open.id)}"` : "div";
  return `<li class="cmt-r cmt-${x.kind}${past ? " past" : ""}${live ? " live" : ""}${next ? " next" : ""}" data-flip="cmt:${esc(x.kind)}:${esc(x.rec?.id || x.title)}:${x.s ?? "any"}" style="${x.color ? `--ec:${esc(x.color)}` : ""}">
    <span class="cmt-t">${x.s != null ? esc(timeText(fromMin(x.s))) : ""}${x.s != null && x.f != null ? `<em>${esc(dur(x.f - x.s))}</em>` : ""}</span>
    <${tag} class="cmt-b">${icon(x.ico || "calendar")}<span><b>${esc(x.title)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ""}${next && x.s != null ? `<small class="cmt-in">${esc(x.s <= nowMin ? "Happening now" : `Next · ${inMin(x.s - nowMin)}`)}</small>` : ""}</span></${tag.split(" ")[0]}>
    ${x.done ? `<button type="button" class="cmt-do" data-act="${x.done.act}" data-id="${esc(x.done.id)}" aria-label="Mark ${esc(x.title)} done">${icon("check")}</button>` : ""}
  </li>`;
}

function todaySection(ctx) {
  const it = todayItems(ctx);
  const nowMin = dayMinutes(new Date());
  const upcoming = it.withTime.filter((x) => x.f == null || x.f > nowMin);
  const earlier = it.withTime.filter((x) => x.f != null && x.f <= nowMin);
  const next = upcoming.find((x) => x.kind !== "block");
  const phone = typeof matchMedia === "function" && matchMedia("(max-width: 640px)").matches;
  const shownUp = phone && !H.ui.cmdAll ? upcoming.slice(0, 4) : upcoming;
  const hidden = upcoming.length - shownUp.length;
  const allDay = it.allDay.length ? `<ul class="cmt-all">${it.allDay.map((x) => `<li class="cmt-a-${x.kind}">${icon(ALLDAY_ICO[x.kind] || "calendar")}<b>${esc(x.title)}</b>${x.sub ? `<span>${esc(x.sub)}</span>` : ""}</li>`).join("")}</ul>` : "";
  const nowLine = earlier.length && upcoming.length ? `<li class="cmt-now" aria-hidden="true"><span>${esc(timeText(fromMin(nowMin)))}</span></li>` : "";
  const list = [
    earlier.length ? `<li class="cmt-earlier"><details${H.ui.cmdEarlier ? " open" : ""} data-ui-toggle="cmdEarlier"><summary>${plural(earlier.length, "earlier item")}</summary><ol class="cmt-list">${earlier.map((x) => row(x, nowMin)).join("")}</ol></details></li>` : "",
    nowLine,
    ...shownUp.map((x) => row(x, nowMin, { next: x === next })),
  ].join("");
  const any = it.anyTime.length ? `<div class="cmt-any"><span class="cmt-l">Any time today</span><ol class="cmt-list">${it.anyTime.map((x) => row(x, nowMin)).join("")}</ol></div>` : "";
  // the next item speaks for itself (it's highlighted); otherwise say how the rest of the day looks
  const sub = next ? "" : it.withTime.length ? "Nothing else timed today" : it.anyTime.length ? "Nothing timed today" : "";
  const body = it.withTime.length || it.allDay.length || it.anyTime.length
    ? `${allDay}${it.withTime.length ? `<ol class="cmt-list cmt-main">${list}</ol>` : ""}${hidden > 0 ? `<button type="button" class="linkbtn cmt-more" data-act="cmd-all">Show ${plural(hidden, "more item")}</button>` : ""}${any}${it.overdue ? `<a class="cmt-over" href="#/tasks">${icon("alert")}<span>${plural(it.overdue, "overdue task")}</span></a>` : ""}`
    : empty({ ico: "sun", title: "A clear day", text: "Nothing scheduled and no tasks due.", action: `<button type="button" class="btn" data-act="hq-new" data-kind="event" data-preset='${esc(JSON.stringify({ start: ctx.today }))}'>${icon("plus")}<span>Add an event</span></button>` });
  return `<section class="card cmd-today" aria-labelledby="cmd-today-h">
    <div class="cardhead"><h2 id="cmd-today-h" data-ico="calendar">Today</h2>${R.todayChip?.(ctx) || ""}<a class="linkbtn" href="#/calendar?v=day">Day view</a></div>
    ${sub ? `<p class="cmd-sub">${esc(sub)}</p>` : ""}
    ${body}
    <div class="cmd-pri">${prioritiesWidget(ctx).replace(/<section class="card[^"]*"/, '<div class="cmd-pri-in"').replace(/<\/section>\s*$/, "</div>")}</div>
  </section>`;
}

function needsSection(ctx) {
  let items = [];
  try { items = actionItems(ctx); } catch (err) { console.warn("actions", err); }
  const top = items.slice(0, 5);
  for (const x of top) R.shownNeeds.add(String(x.title).toLowerCase());
  const urgent = items.filter((x) => x.when === "now").length; // the same count as the Action Center's badge
  const btn = (p) => (!p ? "" : p.href ? `<a class="btn sm" href="${esc(p.href)}">${esc(p.label)}</a>` : `<button type="button" class="btn sm" data-act="${esc(p.act)}"${Object.entries(p.data || {}).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("")}>${esc(p.label)}</button>`);
  const body = top.length
    ? `<ul class="cmn-list" data-flip-list>${top.map((x) => `<li class="cmn-r" data-key="${esc(x.key)}" style="--ac:var(--a-${DEPT_ACC[x.dept] || "overview"})">
        <span class="cmn-i">${icon(x.ico || "bell")}</span>
        <span class="cmn-b"><b>${esc(x.title)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ""}</span>
        <span class="cmn-a">${x.done ? `<button type="button" class="cmn-do" data-act="${esc(x.done.act)}"${Object.entries(x.done.data || {}).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("")} aria-label="Done">${icon("check")}</button>` : ""}${btn(x.primary)}</span>
      </li>`).join("")}</ul>`
    : `<div class="cmn-clear">${icon("check")}<div><b>Nothing needs you right now.</b><span>Overdue tasks, bills, renewals and suggestions show up here.</span></div></div>`;
  return `<section class="card cmd-needs" aria-labelledby="cmd-needs-h">
    <div class="cardhead"><h2 id="cmd-needs-h" data-ico="bell">Needs you${urgent ? ` <em class="cmd-n" title="${plural(urgent, "item")} to deal with now, as on the Action Center">${urgent}</em>` : ""}</h2><a class="linkbtn" href="#/actions">Action Center</a></div>
    ${body}
    ${items.length > top.length ? `<a class="cmn-more" href="#/actions">${items.length - top.length} more in the Action Center</a>` : ""}
  </section>`;
}

function weekSection(ctx) {
  const st = ctx.state, hq = hqOf(st), k = ctx.today;
  const tasks = list(st, "task").filter((t) => t.status === "open" && t.due && t.type !== "idea");
  const days = Array.from({ length: 7 }, (_, i) => addDays(k, i + 1)).map((d) => {
    const ag = agendaFor(ctx, d);
    const items = [
      ...ag.allDay.map((x) => ({ t: x.kind === "trip" && x.rec?.start !== d ? null : x.title, ico: ALLDAY_ICO[x.kind] || "calendar", cls: x.kind, sub: x.kind === "bill" && x.rec?.amount ? money(Math.abs(x.rec.amount), hq.wealth.currency) : "" })).filter((x) => x.t),
      ...ag.timed.filter((x) => x.kind !== "block").map((x) => ({ t: x.title, ico: x.kind === "task" ? "tasks" : eventStyle(hq, x.rec, { colorBy: hq.calendar.colorBy }).ico, time: timeText(fromMin(x.s)), color: x.kind === "event" ? eventStyle(hq, x.rec, { colorBy: hq.calendar.colorBy, calColor: R.calColor }).color : "", rep: !!x.rec?.recur?.freq })),
      ...tasks.filter((t) => t.due === d).map((t) => ({ t: t.title, ico: "tasks", cls: "task" })),
    ].map((x, i) => ({ ...x, i })).sort((a, b2) => (a.rep ? 1 : 0) - (b2.rep ? 1 : 0) || a.i - b2.i); // one-offs before routine repeats
    return { d, items };
  });
  const dt = (d) => { const x = parseKey(d); return { wd: WD[x.getDay()], n: x.getDate() }; };
  return `<section class="card cmd-week" aria-labelledby="cmd-week-h">
    <div class="cardhead"><h2 id="cmd-week-h" data-ico="calendar">Coming up</h2><a class="linkbtn" href="#/calendar?v=week">Week</a></div>
    <ol class="cmw">${days.map(({ d, items }) => { const x = dt(d); return `<li class="cmw-d${items.length ? "" : " empty"}"><a class="cmw-h" href="#/calendar?v=day&d=${d}"><span>${esc(x.wd)}</span><b>${x.n}</b></a>
      ${items.length ? `<ul>${items.slice(0, 3).map((i) => `<li class="cmw-i${i.cls ? ` cmw-${i.cls}` : ""}" style="${i.color ? `--ec:${esc(i.color)}` : ""}">${icon(i.ico)}<span>${i.time ? `<em>${esc(i.time)}</em> ` : ""}${esc(i.t)}${i.sub ? ` <em>${esc(i.sub)}</em>` : ""}</span></li>`).join("")}${items.length > 3 ? `<li class="cmw-more">+${items.length - 3} more</li>` : ""}</ul>` : `<p class="cmw-free">Free</p>`}
    </li>`; }).join("")}</ol>
  </section>`;
}

/** The command centre, as the Overview draws it (sections you switched off are left out). */
R.command = (ctx) => {
  R.shownNeeds = new Set();
  const c = hqOf(ctx.state).overview.command || {};
  const today = c.today !== false, needs = c.needs !== false, week = c.week !== false;
  if (!today && !needs && !week) return "";
  return `<div class="cmd${today && needs ? "" : " one"}">${today ? todaySection(ctx) : ""}${needs ? needsSection(ctx) : ""}</div>${week ? weekSection(ctx) : ""}`;
};
/** Widgets the command centre already shows, left out of the grid while it's on. */
R.commandCovers = (ctx) => {
  const c = hqOf(ctx.state).overview.command || {};
  // the Morning briefing widget repeats Today, Needs you and Coming up: while all three show, it stays on its own page
  const all = c.today !== false && c.needs !== false && c.week !== false;
  return new Set([...(c.today !== false ? ["agenda", "priorities"] : []), ...(c.needs !== false ? ["attention"] : []), ...(all ? ["brief"] : [])]);
};
R.acts["cmd-all"] = () => { H.ui.cmdAll = true; H.render(); return false; };
document.addEventListener("toggle", (e) => { const d = e.target; if (d?.dataset?.uiToggle) H.ui[d.dataset.uiToggle] = d.open; }, true);
