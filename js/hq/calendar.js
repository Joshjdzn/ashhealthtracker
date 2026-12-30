/* ──────────────────────────────────────────────────────────────────────────
   The calendar: one view of everything dated in Ash HQ. Events are its own;
   the rest is gathered from the departments (tasks due, task blocks, home
   tasks, renewals, bills, trips, birthdays, goal milestones, your time-block
   template). Each source can be switched off (Settings → hq.calendar.show).

   Day, week (or work week), month and agenda views, an hours range, and
   search. On a desktop pointer an event can be dragged to another time or
   day and resized from its bottom edge; for a repeating event you choose
   whether that moves only this occurrence or the whole series, so a series
   is never changed by accident. Clicking a repeating event offers the same
   choice (edit or skip just this one, or the series). Overlapping events
   are marked.

   Subscribed calendars (server/calfeeds.mjs) are read-only: their events
   open a details view, never a form, and can't be dragged.

   Planned only: what actually happened lives in the time log.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, empty, timeText, clock24, shortDate, dur, WD, WD_LONG, MO, MO_LONG, plural, relDays } from "./kit.js";
import { R, H, list, byId, saveRecord, deleteRecord } from "./registry.js";
import { hqOf } from "./records.js";
import { addDays, parseKey, weekdayOf, daysBetween, fromMin, isKey, ruleText, keyOf, dayMinutes } from "./recur.js";
import { parseEvent, eventFromParse } from "./nlparse.js";
import { detachOccurrence, skipOccurrence, shiftSeries, conflictsOn, eventsBetween } from "./time.js";
import { calendarItems, lanes, eventColor, SOURCES } from "./calitems.js";
import { saveHQ } from "./overview.js";
import { parseICS } from "./ics.js";
import { workload } from "./schedule.js";

export { calendarItems, lanes, eventColor, SOURCES };

/* ── the page ──────────────────────────────────────────────────────────── */

const HOUR = 48; // px per hour in day and week views
const weekStart = (k) => addDays(k, -((weekdayOf(k) + 6) % 7));
const isPhone = () => typeof matchMedia === "function" && matchMedia("(max-width: 860px)").matches;

function viewOf(ctx) {
  const pick = hqOf(ctx.state).calendar?.view || {};
  const v = ["day", "week", "month", "agenda"].includes(ctx.params?.v) ? ctx.params.v : isPhone() ? pick.phone || "agenda" : pick.desktop || "week";
  const d = isKey(ctx.params?.d) ? ctx.params.d : ctx.today;
  return { v, d };
}

function rangeOf(v, d) {
  if (v === "day") return [d, d];
  if (v === "week") { const a = weekStart(d); return [a, addDays(a, 6)]; }
  if (v === "agenda") return [d, addDays(d, 29)];
  const first = `${d.slice(0, 7)}-01`;
  const a = weekStart(first);
  return [a, addDays(a, 41)];
}

function title(v, d, a, b) {
  const pd = parseKey(d);
  if (v === "day") return `${WD_LONG[pd.getDay()]}, ${MO_LONG[pd.getMonth()]} ${pd.getDate()}`;
  if (v === "month") return `${MO_LONG[pd.getMonth()]} ${pd.getFullYear()}`;
  const pa = parseKey(a), pb = parseKey(b);
  return pa.getMonth() === pb.getMonth() ? `${MO_LONG[pa.getMonth()]} ${pa.getDate()}–${pb.getDate()}` : `${MO[pa.getMonth()]} ${pa.getDate()} – ${MO[pb.getMonth()]} ${pb.getDate()}`;
}

function step(v, d, n) {
  if (v === "day") return addDays(d, n);
  if (v === "week") return addDays(d, 7 * n);
  if (v === "agenda") return addDays(d, 30 * n);
  const [y, m] = d.split("-").map(Number);
  const t = new Date(y, m - 1 + n, 1, 12);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-01`;
}

const itemAttrs = (it) => it.kind === "event" ? `data-act="ev-open" data-id="${esc(it.id)}" data-date="${it.date}"`
  : it.href && it.kind !== "task" ? `href="${it.href}"` : it.rk && it.id ? `data-act="hq-edit" data-kind="${it.rk}" data-id="${esc(it.id)}"` : "";
const chipEl = (it) => {
  const attrs = itemAttrs(it);
  const tag = attrs.startsWith("href") ? "a" : attrs ? "button type=\"button\"" : "div";
  const close = tag.split(" ")[0];
  return `<${tag} class="cchip k-${it.kind}${it.tentative ? " tent" : ""}" style="--ec:${esc(it.color)}" ${attrs} title="${esc(it.title)}${it.sub ? ` · ${esc(it.sub)}` : ""}">${it.kind === "task" && it.due ? icon("tasks") : it.kind === "trip" ? icon("plane") : it.kind === "bill" ? icon("receipt") : it.kind === "renewal" ? icon("file") : it.kind === "date" ? icon("people") : it.kind === "milestone" ? icon("target") : it.kind === "chore" ? icon("home") : ""}<span>${it.s != null ? `<em>${timeText(fromMin(it.s))}</em> ` : ""}${esc(it.title)}</span></${close}>`;
};

function gridView(ctx, days, items) {
  const today = ctx.today;
  const hq = hqOf(ctx.state);
  const from = hq.calendar.from * 60, to = hq.calendar.to * 60;
  // outside the hours shown: listed with the all-day items (with their time), never silently dropped
  const inRange = (i) => i.s != null && i.f > from && i.s < to;
  const timed = items.filter(inRange);
  const allDay = items.filter((i) => !inRange(i) && !i.block);
  const nowD = new Date(), nowMin = nowD.getHours() * 60 + nowD.getMinutes(), calNow = keyOf(nowD); // the now line follows the clock, on the real date
  const clashes = new Map();
  for (const k of days) for (const c of conflictsOn(list(ctx.state, "event"), k)) for (const [x, y] of [[c.a, c.b], [c.b, c.a]]) clashes.set(`${x.ev.id}@${k}`, y.ev.title);
  const dayClash = (k) => [...clashes.keys()].filter((x) => x.endsWith(`@${k}`)).length;
  const head = days.map((k) => { const p = parseKey(k); const n = dayClash(k); return `<button type="button" class="cw-dh${k === today ? " today" : ""}" data-act="cal-go" data-v="day" data-d="${k}"><span>${WD[p.getDay()]}</span><b>${p.getDate()}</b>${n ? `<i class="cw-hclash" title="${n} events overlap">${n}</i>` : ""}</button>`; }).join("");
  const ad = days.map((k) => `<div class="cw-ad">${allDay.filter((i) => i.date <= k && i.end >= k).map(chipEl).join("")}</div>`).join("");
  const hours = Array.from({ length: (to - from) / 60 }, (_, i) => { const h = from / 60 + i; return `<span style="top:${i * HOUR}px">${i ? (clock24() ? timeText(fromMin(h * 60)) : timeText(fromMin(h * 60)).replace(":00", "")) : ""}</span>`; }).join("");
  const cols = days.map((k) => {
    const mine = lanes(timed.filter((i) => i.date === k));
    const evs = mine.map((it) => {
      const s = Math.max(from, it.s), f = Math.min(to, it.f);
      const top = ((s - from) / 60) * HOUR, h = Math.max(18, ((f - s) / 60) * HOUR - 2);
      const clash = it.kind === "event" ? clashes.get(`${it.id}@${k}`) : null;
      const w = 100 / it.lanes;
      const attrs = itemAttrs(it);
      const tag = it.block ? "div" : attrs.startsWith("href") ? "a" : "button type=\"button\"";
      return `<${tag} class="cw-ev k-${it.kind}${it.block ? " blk" : ""}${it.tentative ? " tent" : ""}${h < 34 ? " short" : ""}${clash ? " clash" : ""}${it.readOnly ? " ro" : ""}" style="top:${top}px;height:${h}px;left:calc(${it.lane * w}% + 2px);width:calc(${w}% - 4px);--ec:${esc(it.color)}" ${it.block ? "" : attrs}${clash ? ` title="${esc(`Overlaps “${clash}”`)}"` : ""}${it.drag ? ` data-drag="${esc(it.id)}" data-s="${it.s}" data-f="${it.f}" data-date="${it.date}"${it.recurs ? " data-series" : ""}` : ""}>
        <b>${esc(it.title)}</b><span>${timeText(fromMin(it.s))}–${timeText(fromMin(Math.min(it.f, 1439)))}${it.sub && h >= 52 ? ` · ${esc(it.sub)}` : ""}</span>${it.recurs ? icon("repeat", "rp") : ""}${clash ? `<span class="sr-only">Overlaps another event.</span>` : ""}${it.drag ? `<i class="cw-rs" aria-hidden="true"></i>` : ""}
      </${tag.split(" ")[0]}>`;
    }).join("");
    const now = k === calNow && nowMin >= from && nowMin < to ? `<i class="cw-now" style="top:${((nowMin - from) / 60) * HOUR}px" aria-hidden="true"></i>` : "";
    return `<div class="cw-col${k === today ? " today" : ""}" data-day="${k}">${evs}${now}</div>`;
  }).join("");
  return `<div class="cal-wk" style="--days:${days.length};--hour:${HOUR}px;--hours:${(to - from) / 60}" data-from="${from}">
    <div class="cw-top"><span class="cw-tz"></span>${head}</div>
    <div class="cw-adrow"><span class="cw-adl">All day</span>${ad}</div>
    <div class="cw-scroll" data-cal-scroll><div class="cw-grid"><div class="cw-hours">${hours}</div>${cols}</div></div>
  </div>`;
}

function monthView(ctx, a, d, items) {
  const month = d.slice(0, 7);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(a, i)).map((k) => {
    const mine = items.filter((it) => it.date <= k && it.end >= k && !it.block);
    const p = parseKey(k);
    return `<div class="cm-cell${k.slice(0, 7) !== month ? " out" : ""}${k === ctx.today ? " today" : ""}">
      <button type="button" class="cm-n" data-act="cal-go" data-v="day" data-d="${k}" aria-label="${WD_LONG[p.getDay()]} ${MO_LONG[p.getMonth()]} ${p.getDate()}">${p.getDate()}</button>
      ${mine.slice(0, 3).map(chipEl).join("")}
      ${mine.length > 3 ? `<button type="button" class="cm-more" data-act="cal-go" data-v="day" data-d="${k}">+${mine.length - 3} more</button>` : ""}
    </div>`;
  }).join("");
  return `<div class="cal-mo"><div class="cm-wd">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w) => `<span>${w}</span>`).join("")}</div><div class="cm-grid">${cells}</div></div>`;
}

function agendaView(ctx, a, b, items) {
  const rows = [];
  for (let k = a; k <= b; k = addDays(k, 1)) {
    const mine = items.filter((it) => it.date <= k && it.end >= k && !it.block);
    if (!mine.length) continue;
    const p = parseKey(k);
    rows.push(`<li class="ca-day${k === ctx.today ? " today" : ""}">
      <button type="button" class="ca-d" data-act="cal-go" data-v="day" data-d="${k}"><b>${p.getDate()}</b><span>${k === ctx.today ? "Today" : WD[p.getDay()]}</span><em>${MO[p.getMonth()]}</em></button>
      <ul>${mine.map((it) => {
        const attrs = itemAttrs(it);
        const tag = attrs.startsWith("href") ? "a" : "button type=\"button\"";
        return `<li><${tag} class="ca-it k-${it.kind}" style="--ec:${esc(it.color)}" ${attrs}><span class="ca-t">${it.s != null ? `${timeText(fromMin(it.s))}<em>${dur(it.f - it.s)}</em>` : it.date < k || it.end > k ? "Continues" : "All day"}</span><span class="ca-b"><b>${esc(it.title)}</b>${it.sub ? `<span>${esc(it.sub)}</span>` : ""}</span>${it.recurs ? icon("repeat", "rp") : ""}</${tag.split(" ")[0]}></li>`;
      }).join("")}</ul>
    </li>`);
  }
  return rows.length ? `<ol class="cal-ag">${rows.join("")}</ol>` : `<div class="card">${empty({ ico: "calendar", title: "Nothing in the next 30 days", text: "Events you add, and dated things from the other departments, show up here." })}</div>`;
}

function dayAside(ctx, d) {
  const tasks = list(ctx.state, "task").filter((t) => t.status === "open" && t.type !== "idea" && (t.due === d || (!t.due && !t.scheduledFor && d === ctx.today)));
  if (!tasks.length) return "";
  return `<aside class="cal-side card"><div class="cardhead"><h2 data-ico="tasks">${d === ctx.today ? "Tasks for today" : `Due ${shortDate(d)}`}</h2></div>
    <ul class="hq-list">${tasks.slice(0, 12).map((t) => `<li class="hq-row"><button type="button" class="rcheck" data-act="task-done" data-id="${esc(t.id)}" aria-label="Mark ${esc(t.title)} done"></button><button type="button" class="rt linkish" data-act="hq-edit" data-kind="task" data-id="${esc(t.id)}"><b>${esc(t.title)}</b><span>${t.due ? (t.dueTime ? timeText(t.dueTime) : "Any time") : "Inbox"}${t.estimateMin ? ` · ${dur(t.estimateMin)}` : ""}</span></button></li>`).join("")}</ul>
    <p class="hint small">Drag isn't needed to plan: give a task a scheduled block in its form and it appears on the grid.</p>
  </aside>`;
}

/** How heavy the week looks, from the calendar (planned, never time spent). Says nothing on an empty week. */
function weekLoad(ctx, days) {
  const hq = hqOf(ctx.state);
  const w = workload(list(ctx.state, "event"), days[0], days[days.length - 1], hq.time);
  if (!w.total.scheduled) return "";
  const busiest = w.busiest && w.busiest.meetingMin ? w.busiest : null;
  const bits = [
    `<span><b>${dur(w.total.scheduled)}</b> scheduled</span>`,
    w.total.meetings ? `<span><b>${dur(w.total.meetingMin)}</b> in ${plural(w.total.meetings, "meeting")}</span>` : "",
    w.total.outside ? `<span class="warn"><b>${w.total.outside}</b> ${w.total.outside === 1 ? "meeting" : "meetings"} outside working hours</span>` : "",
    w.total.chains ? `<span class="warn"><b>${w.total.chains}</b> ${w.total.chains === 1 ? "run" : "runs"} of 3+ back to back</span>` : "",
    busiest ? `<span>Busiest: <b>${WD[parseKey(busiest.date).getDay()]}</b> (${dur(busiest.meetingMin)} of meetings)</span>` : "",
  ].filter(Boolean);
  return `<div class="cal-load" aria-label="This week's load">${bits.join("")}<em>From your calendars: planned time, not time spent.</em></div>`;
}

R.pages.calendar = {
  title: "Calendar",
  render: (ctx) => {
    const hq = hqOf(ctx.state);
    const { v, d } = viewOf(ctx);
    const [a, b0] = rangeOf(v, d);
    const b = v === "week" && hq.calendar.workweek ? addDays(a, 4) : b0;
    const items = calendarItems(ctx.state, a, b);
    const show = hq.calendar.show;
    const days = v === "day" ? [d] : v === "week" ? Array.from({ length: hq.calendar.workweek ? 5 : 7 }, (_, i) => addDays(a, i)) : [];
    const q = String(ctx.params?.q || "").trim();
    const body = q ? searchView(ctx, q) : v === "month" ? monthView(ctx, a, d, items) : v === "agenda" ? agendaView(ctx, a, b, items) : gridView(ctx, days, items);
    const imported = list(ctx.state, "event").filter((e) => e.extId && !e.sub).length;
    const fl = calFeeds();
    const preset = JSON.stringify({ start: v === "day" ? d : ctx.today, startTime: "09:00", endTime: "10:00" });
    return `${header(ctx, {
      title: "Calendar",
      actions: `<button type="button" class="btn ghost" data-act="cf-open">${icon("link")}<span>Calendars${fl?.length ? ` · ${fl.length}` : ""}</span></button>
        <button type="button" class="btn ghost" data-act="ft-open">${icon("search")}<span>Find a time</span></button>
        <button type="button" class="btn primary" data-act="hq-new" data-kind="event" data-preset='${esc(preset)}'>${icon("plus")}<span>New event</span></button>`,
    })}
    ${fl?.some((f) => f.lastError && f.enabled) ? `<div class="banner soft"><span><b>A subscribed calendar couldn't be read.</b> ${esc(fl.find((f) => f.lastError).name)}: ${esc(fl.find((f) => f.lastError).lastError)} Its last good copy is still shown.</span><button type="button" class="btn" data-act="cf-open">Calendars</button></div>` : ""}
    <form class="cal-nl" data-form="cal-nl" autocomplete="off">
      <span class="cap-ico">${icon("plus")}</span>
      <input name="t" maxlength="300" placeholder="Add in plain words: “Gym tomorrow at 2 PM”, “Call every Sunday at 11 AM”" aria-label="Add an event in plain words" data-nl-input enterkeyhint="done">
      <button type="submit" class="btn">Add</button>
      <div class="cal-nl-pre" data-nl-preview aria-live="polite" hidden></div>
    </form>
    <div class="cal-bar">
      <div class="cal-nav">
        <button type="button" class="nav" data-act="cal-go" data-d="${step(v, d, -1)}" aria-label="Previous">‹</button>
        <button type="button" class="btn sm" data-act="cal-go" data-d="${ctx.today}">Today</button>
        <button type="button" class="nav" data-act="cal-go" data-d="${step(v, d, 1)}" aria-label="Next">›</button>
        <h2 class="cal-title">${esc(title(v, d, a, b))}</h2>
      </div>
      <form class="hq-search cal-q" data-form="cal-search" role="search">${icon("search")}<input name="q" value="${esc(q)}" placeholder="Search events" aria-label="Search events"></form>
      <div class="tabs hq-seg" role="tablist">${[["day", "Day"], ["week", hq.calendar.workweek ? "Work week" : "Week"], ["month", "Month"], ["agenda", "Agenda"]].map(([id, l]) => `<button type="button" role="tab" class="tab${v === id && !q ? " on" : ""}" aria-selected="${v === id && !q}" data-act="cal-go" data-v="${id}">${l}</button>`).join("")}</div>
      ${v === "day" || v === "week" ? `<details class="cal-opts"><summary class="btn sm ghost">${icon("sliders")}<span>View</span></summary><div class="cal-optp">
        <span class="hs-l">Hours shown</span><div class="tabs hq-seg">${[[0, 24, "All"], [6, 22, "6–22"], [7, 20, "7–20"], [8, 18, "8–18"]].map(([f, t, l]) => `<button type="button" class="tab${hq.calendar.from === f && hq.calendar.to === t ? " on" : ""}" data-act="cal-hours" data-f="${f}" data-t="${t}">${l}</button>`).join("")}</div>
        <span class="hs-l">Week</span><div class="tabs hq-seg"><button type="button" class="tab${hq.calendar.workweek ? "" : " on"}" data-act="cal-ww" data-on="0">7 days</button><button type="button" class="tab${hq.calendar.workweek ? " on" : ""}" data-act="cal-ww" data-on="1">Mon–Fri</button></div>
        <p class="hint small">Events outside the hours shown are listed at the top with their time.</p></div></details>` : ""}
    </div>
    <div class="cal-src" role="group" aria-label="Show on the calendar">${SOURCES.map(([k, l]) => `<button type="button" class="srcchip${show[k] ? " on" : ""}" data-act="cal-src" data-k="${k}" aria-pressed="${!!show[k]}">${l}</button>`).join("")}</div>
    ${v === "week" && !q ? weekLoad(ctx, days) : ""}
    ${v === "day" ? `<div class="cal-dayw">${body}${dayAside(ctx, d)}</div>` : body}
    ${imported ? `<p class="hint small cal-foot">${plural(imported, "event")} imported from .ics files: copies, edited at their source and imported again.</p>` : ""}`;
  },
  mount: (view) => { mountGrid(view); mountNl(view); if (calFeeds() == null) loadFeeds().then(() => { if (H.ctx().page === "calendar") H.render(); }); },
};

/** Events matching a search, a year either side of today, soonest first. */
function searchView(ctx, q) {
  const needle = q.toLowerCase();
  const hits = eventsBetween(list(ctx.state, "event").filter((e) => `${e.title} ${e.location || ""} ${e.notes || ""} ${e.feed || ""}`.toLowerCase().includes(needle)), addDays(ctx.today, -365), addDays(ctx.today, 365));
  const upcoming = hits.filter((o) => o.date >= ctx.today).slice(0, 40), past = hits.filter((o) => o.date < ctx.today).slice(-10).reverse();
  const row = (o) => `<li><button type="button" class="ca-it" style="--ec:${esc(eventColor(hqOf(ctx.state), o.ev))}" data-act="ev-open" data-id="${esc(o.ev.id)}" data-date="${o.date}"><span class="ca-t">${shortDate(o.date)}${o.start != null ? `<em>${timeText(fromMin(o.start))}</em>` : ""}</span><span class="ca-b"><b>${esc(o.ev.title)}</b>${o.ev.location || o.ev.feed ? `<span>${esc([o.ev.location, o.ev.feed].filter(Boolean).join(" · "))}</span>` : ""}</span>${o.ev.recur ? icon("repeat", "rp") : ""}</button></li>`;
  return `<section class="card cal-res"><div class="cardhead"><h2 data-ico="list">Events matching “${esc(q)}”</h2><button type="button" class="linkbtn" data-act="cal-q-clear">Clear</button></div>
    ${upcoming.length ? `<h3 class="sub-h">Coming up</h3><ul class="cal-hits">${upcoming.map(row).join("")}</ul>` : ""}
    ${past.length ? `<h3 class="sub-h">Earlier</h3><ul class="cal-hits">${past.map(row).join("")}</ul>` : ""}
    ${!hits.length ? `<p class="hint">No events match. Search looks at titles, places, notes and which calendar they're from.</p>` : ""}</section>`;
}
R.forms["cal-search"] = (f) => { const q = f.elements.q.value.trim(); H.setRouteParams({ ...(H.ctx().params || {}), q: q || undefined }); };
R.acts["cal-q-clear"] = () => { const p = { ...(H.ctx().params || {}) }; delete p.q; H.setRouteParams(p); return false; };
R.acts["cal-hours"] = (el) => { const hq = hqOf(H.state()); saveHQ({ ...hq, calendar: { ...hq.calendar, from: Number(el.dataset.f), to: Number(el.dataset.t) } }); return false; };
R.acts["cal-ww"] = (el) => { const hq = hqOf(H.state()); saveHQ({ ...hq, calendar: { ...hq.calendar, workweek: el.dataset.on === "1" } }); return false; };

/* ── an event: details, and the choices a repeating one needs ─────────── */

R.acts["ev-open"] = (el) => {
  const ev = byId(H.state(), "event", el.dataset.id);
  if (!ev) return false;
  if (ev.sub || ev.recur || ev.of) { H.openPanel({ kind: "evinfo", id: ev.id, date: el.dataset.date || ev.start }); return false; }
  H.runAct("hq-edit", { kind: "event", id: ev.id });
  return false;
};
R.panels.evinfo = (ctx, p) => {
  const ev = byId(ctx.state, "event", p.id);
  if (!ev) return "";
  const date = p.date || ev.start;
  const occ = eventsBetween([ev], date, date).find((o) => o.date === date);
  const pd = parseKey(date);
  const when = occ && !occ.allDay ? `${timeText(fromMin(occ.start))}–${timeText(fromMin(Math.min(1439, occ.finish)))}` : "All day";
  const clash = conflictsOn(list(ctx.state, "event"), date).filter((c) => c.a.ev.id === ev.id || c.b.ev.id === ev.id).map((c) => (c.a.ev.id === ev.id ? c.b : c.a).ev.title);
  const feed = ev.sub ? (calFeeds() || []).find((f) => f.id === ev.sub) : null;
  const series = ev.of ? byId(ctx.state, "event", ev.of) : null;
  const acts = ev.sub
    ? `<p class="hint small">${icon("lock")} From the subscribed calendar “${esc(feed?.name || ev.feed || "Subscribed")}”${feed?.lastOk ? `, last read ${esc(timeAgo(feed.lastOk))}` : ""}. It's read-only here: change it in that calendar and it updates on the next refresh.</p><div class="formfoot"><button type="button" class="btn primary" data-close>Close</button></div>`
    : ev.recur ? `<p class="hint small">This event repeats (${esc(ruleText(ev.recur, ev.start))}). Change only ${WD_LONG[pd.getDay()]}'s, or the whole series?</p>
      <div class="ev-choice">
        <button type="button" class="btn" data-act="ev-detach" data-id="${esc(ev.id)}" data-date="${date}">${icon("edit")}<span>Edit only this one</span></button>
        <button type="button" class="btn" data-act="ev-skip" data-id="${esc(ev.id)}" data-date="${date}">Skip this one</button>
        <button type="button" class="btn" data-act="hq-edit" data-kind="event" data-id="${esc(ev.id)}">${icon("repeat")}<span>Edit the series</span></button>
        <button type="button" class="btn ghost danger" data-act="ev-del-series" data-id="${esc(ev.id)}">Delete the series</button>
      </div>`
    : `<p class="hint small">Changed on its own from ${series ? `“${esc(series.title)}”` : "a repeating event"} (${shortDate(ev.ofDate || ev.start)}).</p><div class="formfoot"><button type="button" class="btn ghost" data-act="hq-del" data-kind="event" data-id="${esc(ev.id)}">Delete</button><button type="button" class="btn primary" data-act="hq-edit" data-kind="event" data-id="${esc(ev.id)}">Edit</button></div>`;
  return `<div class="qk evinfo">
    <header><div><div class="eyebrow">${esc(WD_LONG[pd.getDay()])}, ${esc(MO_LONG[pd.getMonth()])} ${pd.getDate()}</div><h2>${esc(ev.title)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <dl class="ev-dl"><dt>When</dt><dd>${esc(when)}${ev.tz && occ && !occ.allDay ? ` <span class="hint small">(set in ${esc(ev.tz.replace(/_/g, " "))}, shown in your time)</span>` : ""}</dd>
      ${ev.location ? `<dt>Where</dt><dd>${esc(ev.location)}</dd>` : ""}
      ${ev.status === "tentative" ? `<dt>Status</dt><dd>Tentative</dd>` : ""}
      ${clash.length ? `<dt>Overlaps</dt><dd class="warn">${clash.map(esc).join(", ")}</dd>` : ""}
      ${ev.notes ? `<dt>Notes</dt><dd class="ev-notes">${esc(ev.notes)}</dd>` : ""}</dl>
    ${acts}
  </div>`;
};
const timeAgo = (iso) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

R.acts["ev-detach"] = (el) => {
  const ev = byId(H.state(), "event", el.dataset.id);
  if (!ev) return false;
  const { single } = detachOccurrence(ev, el.dataset.date);
  // the series only skips this date once the single one is saved (R.hooks.event)
  H.openPanel({ kind: "record", rk: "event", draft: { ...single, _new: true, _detach: { id: ev.id, date: el.dataset.date } } });
  return false;
};
R.hooks.event = (raw) => {
  const d = raw._detach;
  if (d) {
    const series = byId(H.state(), "event", d.id);
    if (series) saveRecord("event", skipOccurrence(series, d.date), { silent: true });
  }
  return raw;
};
R.acts["ev-skip"] = (el) => {
  const ev = byId(H.state(), "event", el.dataset.id);
  if (!ev) return false;
  saveRecord("event", skipOccurrence(ev, el.dataset.date), { silent: true });
  H.closePanel();
  H.toast(`“${ev.title}” skipped on ${shortDate(el.dataset.date)}. The rest of the series is unchanged.`);
  return false;
};
R.acts["ev-del-series"] = (el) => {
  const ev = byId(H.state(), "event", el.dataset.id);
  if (!ev) return false;
  const singles = list(H.state(), "event").filter((x) => x.of === ev.id);
  if (!confirm(`Delete every “${ev.title}”?${singles.length ? ` ${plural(singles.length, "occurrence")} you changed on ${singles.length === 1 ? "its" : "their"} own will go too.` : ""}`)) return false;
  H.closePanel();
  for (const x of [ev, ...singles]) deleteRecord("event", x.id);
  H.toast("Series deleted");
  return false;
};

/* a dragged occurrence of a repeating event: this one, or all of them? */
R.panels.evmove = (ctx, p) => `<div class="qk evinfo">
  <header><div><div class="eyebrow">Repeating event</div><h2>Move “${esc(p.title)}”?</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
  <p>To ${esc(shortDate(p.date))} at ${esc(timeText(p.startTime))}–${esc(timeText(p.endTime))}.</p>
  <div class="ev-choice"><button type="button" class="btn primary" data-act="ev-move" data-how="one">Only this one</button><button type="button" class="btn" data-act="ev-move" data-how="all">Every one in the series</button><button type="button" class="btn ghost" data-close>Cancel</button></div>
</div>`;
R.acts["ev-move"] = (el) => {
  const p = H.panel();
  const ev = p && byId(H.state(), "event", p.id);
  if (!ev) return false;
  H.closePanel();
  if (el.dataset.how === "one") {
    const { series, single } = detachOccurrence(ev, p.from, { start: p.date, startTime: p.startTime, endTime: p.endTime });
    saveRecord("event", series, { silent: true });
    saveRecord("event", single, { silent: true });
    H.toast(`Only this one moved, to ${shortDate(p.date)} at ${timeText(p.startTime)}`);
  } else {
    saveRecord("event", shiftSeries(ev, daysBetween(p.from, p.date), p.startTime, p.endTime), { silent: true });
    H.toast("The whole series moved");
  }
  return false;
};

/* ── calendar subscriptions (read-only; the address stays on the server) ─ */

let feeds = null, feedsLoading = null;
export const calFeeds = () => feeds;
async function loadFeeds() {
  if (!feedsLoading) feedsLoading = H.api.calFeeds().then((r) => { feeds = r.feeds || []; }).catch(() => { feeds = feeds || []; }).finally(() => { feedsLoading = null; });
  return feedsLoading;
}
R.acts["cf-open"] = () => { H.openPanel({ kind: "calfeeds" }); if (feeds == null) loadFeeds().then(() => H.refreshPanel()); return false; };
R.panels.calfeeds = (ctx, p) => {
  const fl = feeds || [];
  const row = (f) => `<li class="cf">
    <div class="cf-h"><b>${esc(f.name)}</b><span>${esc(f.host)}</span></div>
    <span class="cf-s ${!f.enabled ? "off" : f.lastError ? "bad" : "ok"}">${!f.enabled ? "Paused" : f.lastError ? `Couldn't read it: ${esc(f.lastError)}` : f.lastOk ? `${plural(f.count ?? 0, "event")} · read ${esc(timeAgo(f.lastOk))}` : "Not read yet"}</span>
    <div class="cf-a"><button type="button" class="btn sm" data-act="cf-refresh" data-id="${esc(f.id)}"${f.enabled ? "" : " disabled"}>Refresh</button><button type="button" class="btn sm ghost" data-act="cf-toggle" data-id="${esc(f.id)}">${f.enabled ? "Pause" : "Resume"}</button><button type="button" class="btn sm ghost danger" data-act="cf-del" data-id="${esc(f.id)}">Disconnect</button></div>
  </li>`;
  return `<div class="qk cfp">
    <header><div><div class="eyebrow">Calendar</div><h2>Your other calendars</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <p class="hint">Subscribed calendars are read every few hours and shown here, read-only: Ash HQ never adds, moves or deletes anything in them.</p>
    ${feeds == null ? `<p class="hint">Loading…</p>` : fl.length ? `<ul class="cf-list">${fl.map(row).join("")}</ul>` : `<p class="hint">No calendars subscribed yet.</p>`}
    ${p.busy ? `<p class="hint">${esc(p.busy)}</p>` : ""}
    <form data-form="cf-add" class="cf-add">
      <h3 class="sub-h">Subscribe to a calendar</h3>
      <label class="field"><span>Name</span><span class="inp"><input name="name" maxlength="60" placeholder="Work"></span></label>
      <label class="field wide"><span>Private ICS address</span><span class="inp"><input name="url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://…/basic.ics or webcal://…" required></span></label>
      <details class="cf-how"><summary>Where to find it</summary><ul>
        <li><b>Google Calendar:</b> Settings → your calendar → Integrate calendar → Secret address in iCal format.</li>
        <li><b>iCloud:</b> Calendar → share the calendar → Public Calendar → copy the link (webcal://).</li>
        <li><b>Outlook:</b> Settings → Calendar → Shared calendars → Publish a calendar → ICS link.</li></ul></details>
      <p class="hint small">${icon("lock")} The address works like a password for that calendar, so it's kept on the server only: it's never shown again, never sent to this page, and left out of backups and exports. Disconnect any time; resetting the address at its source also cuts it off.</p>
      <div class="formfoot"><span class="hint small">Or bring in a one-time copy: <label class="linkbtn">import an .ics file<input type="file" accept=".ics,text/calendar" data-ics hidden></label></span><button type="submit" class="btn primary">Subscribe</button></div>
    </form>
  </div>`;
};
const feedBusy = (msg) => { const p = H.panel(); if (p) { p.busy = msg; H.refreshPanel(); } };
async function afterFeeds(res, msg) {
  if (res?.feeds) feeds = res.feeds; else await loadFeeds();
  feedBusy("");
  await H.refresh();
  H.refreshPanel();
  if (msg) H.toast(msg);
}
R.forms["cf-add"] = async (f) => {
  if (H.state().explore) { H.toast("Calendars can't be subscribed while you're exploring sample data."); return; }
  const name = f.elements.name.value.trim(), url = f.elements.url.value.trim();
  if (!url) return;
  feedBusy("Reading that calendar…");
  try {
    const r = await H.api.addCalFeed({ name, url });
    f.reset();
    await afterFeeds(null, `Subscribed: ${plural(r.count, "event")} from ${r.feed.name}`);
  } catch (e) { feedBusy(""); H.toast(e.message); }
};
R.acts["cf-refresh"] = (el) => {
  feedBusy("Refreshing…");
  H.api.refreshCalFeed(el.dataset.id).then((r) => afterFeeds(r, r.results?.[0]?.ok === false ? `Couldn't read it: ${r.results[0].error}` : "Up to date")).catch((e) => { feedBusy(""); H.toast(e.message); });
  return false;
};
R.acts["cf-toggle"] = (el) => {
  const f = (feeds || []).find((x) => x.id === el.dataset.id);
  if (!f) return false;
  if (f.enabled && !confirm(`Pause “${f.name}”? Its events are hidden until you resume it; the address stays saved.`)) return false;
  H.api.putCalFeed(f.id, { enabled: !f.enabled }).then(() => afterFeeds(null, f.enabled ? "Paused" : "Resumed")).catch((e) => H.toast(e.message));
  return false;
};
R.acts["cf-del"] = (el) => {
  const f = (feeds || []).find((x) => x.id === el.dataset.id);
  if (!f || !confirm(`Disconnect “${f.name}”? Its events are removed from Ash HQ and the address is forgotten. Nothing changes in the calendar itself.`)) return false;
  H.api.deleteCalFeed(f.id).then((r) => afterFeeds(null, `Disconnected: ${plural(r.removed, "event")} removed`)).catch((e) => H.toast(e.message));
  return false;
};

/* ── actions ───────────────────────────────────────────────────────────── */

R.acts["cal-go"] = (el) => {
  const p = { ...(H.ctx().params || {}) };
  if (el.dataset.v) p.v = el.dataset.v;
  if (el.dataset.d) p.d = el.dataset.d;
  if (!p.v) p.v = viewOf(H.ctx()).v;
  H.setRouteParams(p);
  return false;
};
R.acts["cal-src"] = (el) => {
  const hq = hqOf(H.state());
  saveHQ({ ...hq, calendar: { ...hq.calendar, show: { ...hq.calendar.show, [el.dataset.k]: !hq.calendar.show[el.dataset.k] } } });
  return false;
};

/* ── drag, resize and click-to-add on the grid (desktop pointers) ─────── */

const SNAP = 15;
let mountedScroll = null;
let refocus = null; // the event moved from the keyboard, focused again after the redraw
function mountGrid(view) {
  const sc = view.querySelector("[data-cal-scroll]");
  if (!sc) return;
  // open at the morning (or keep where you were within the same visit)
  const from = Number(view.querySelector(".cal-wk")?.dataset.from || 0);
  if (mountedScroll == null) {
    const now = new Date().getHours();
    sc.scrollTop = Math.max(0, Math.min(now - 2, 7) - from / 60) * HOUR;
  } else sc.scrollTop = mountedScroll;
  sc.addEventListener("scroll", () => { mountedScroll = sc.scrollTop; }, { passive: true });
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  sc.addEventListener("click", (e) => {
    if (e.target.closest(".cw-ev")) return;
    const col = e.target.closest(".cw-col");
    if (!col) return;
    const r = col.getBoundingClientRect();
    const m = Math.max(0, Math.min(1410, from + Math.floor(((e.clientY - r.top) / HOUR) * 2) * 30));
    H.runAct("hq-new", { kind: "event", preset: JSON.stringify({ start: col.dataset.day, startTime: fromMin(m), endTime: fromMin(Math.min(1439, m + 60)) }) });
  });
  // the keyboard way to drag: Alt+↑/↓ moves a focused event 15 minutes, Alt+←/→ a day, Alt+Shift+↑/↓ changes its length
  sc.addEventListener("keydown", (e) => {
    const ev = e.target.closest?.(".cw-ev[data-drag]");
    if (!ev || !e.altKey || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
    e.preventDefault();
    const rec = byId(H.state(), "event", ev.dataset.drag);
    if (!rec) return;
    const s0 = Number(ev.dataset.s), f0 = Number(ev.dataset.f);
    const dd = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    const dm = e.key === "ArrowUp" ? -SNAP : e.key === "ArrowDown" ? SNAP : 0;
    const resize = e.shiftKey && !!dm;
    if (!resize && (s0 + dm < 0 || f0 + dm > 1440)) return;
    const occ = ev.dataset.date;
    const startTime = fromMin(resize ? s0 : s0 + dm), endTime = fromMin(resize ? Math.max(s0 + SNAP, Math.min(1439, f0 + dm)) : Math.min(1439, f0 + dm));
    if (rec.recur) { H.openPanel({ kind: "evmove", id: rec.id, title: rec.title, from: occ, date: addDays(occ, dd), startTime, endTime }); H.render(); return; }
    const span = rec.end && rec.end > rec.start ? daysBetween(rec.start, rec.end) : 0;
    const start = addDays(rec.start, dd);
    refocus = { id: rec.id, date: addDays(occ, dd) };
    saveRecord("event", resize ? { ...rec, endTime } : { ...rec, start, end: span ? addDays(start, span) : rec.end, startTime, endTime });
    H.toast(resize ? `Ends at ${timeText(endTime)}` : `Moved to ${shortDate(start)} at ${timeText(startTime)}`);
  });
  if (refocus) { sc.querySelector(`.cw-ev[data-drag="${CSS.escape(refocus.id)}"][data-date="${refocus.date}"]`)?.focus(); refocus = null; }
  if (!fine) return;
  sc.addEventListener("pointerdown", (e) => {
    const ev = e.target.closest(".cw-ev[data-drag]");
    if (!ev || e.button !== 0) return;
    const resize = !!e.target.closest(".cw-rs");
    const cols = [...sc.querySelectorAll(".cw-col")];
    const colW = cols[0].getBoundingClientRect().width;
    const startX = e.clientX, startY = e.clientY;
    const s0 = Number(ev.dataset.s), f0 = Number(ev.dataset.f);
    let dm = 0, dd = 0, moved = false;
    ev.setPointerCapture(e.pointerId);
    const move = (m) => {
      const dy = m.clientY - startY, dx = m.clientX - startX;
      if (!moved && Math.abs(dy) < 4 && Math.abs(dx) < 4) return;
      moved = true;
      ev.classList.add("dragging");
      dm = Math.round(((dy / HOUR) * 60) / SNAP) * SNAP;
      if (resize) {
        dm = Math.max(SNAP - (f0 - s0), dm);
        ev.style.height = `${(((f0 + dm) - s0) / 60) * HOUR - 2}px`;
      } else {
        dm = Math.max(-s0, Math.min(1440 - f0, dm));
        const idx = cols.findIndex((c) => c.dataset.day === ev.dataset.date);
        dd = Math.max(-idx, Math.min(cols.length - 1 - idx, Math.round(dx / colW)));
        ev.style.transform = `translate(${dd * colW}px, ${(dm / 60) * HOUR}px)`;
      }
      ev.querySelector("span").textContent = `${timeText(fromMin(resize ? s0 : s0 + dm))}–${timeText(fromMin(Math.min(1439, f0 + dm)))}`;
    };
    const up = () => {
      ev.removeEventListener("pointermove", move);
      ev.removeEventListener("pointerup", up);
      ev.removeEventListener("pointercancel", up);
      if (!moved) return; // a plain click: the button's own action opens the form
      ev.addEventListener("click", (c) => { c.stopPropagation(); c.preventDefault(); }, { capture: true, once: true });
      const rec = byId(H.state(), "event", ev.dataset.drag);
      if (!rec) return;
      if (rec.recur) {
        // a repeating event: ask whether this moves one occurrence or the series (nothing changes until you choose)
        const occ = ev.dataset.date;
        const p = { kind: "evmove", id: rec.id, title: rec.title, from: occ, date: addDays(occ, resize ? 0 : dd), startTime: fromMin(resize ? s0 : s0 + dm), endTime: fromMin(Math.min(1439, f0 + dm)) };
        setTimeout(() => { H.openPanel(p); H.render(); }, 0);
        return;
      }
      const span = rec.end && rec.end > rec.start ? daysBetween(rec.start, rec.end) : 0;
      const start = addDays(rec.start, dd);
      const next = resize
        ? { ...rec, endTime: fromMin(Math.min(1439, f0 + dm)) }
        : { ...rec, start, end: span ? addDays(start, span) : rec.end, startTime: fromMin(s0 + dm), endTime: fromMin(Math.min(1439, f0 + dm)) };
      // after the click that ends this drag has been swallowed, so it can't open the form
      setTimeout(() => {
        saveRecord("event", next);
        H.toast(resize ? "Event length changed" : `Moved to ${shortDate(start)} at ${timeText(next.startTime)}`);
      }, 0);
    };
    ev.addEventListener("pointermove", move);
    ev.addEventListener("pointerup", up);
    ev.addEventListener("pointercancel", up);
  });
}

/* ── .ics import: a read-only copy of another calendar's events ───────── */

document.addEventListener("change", async (e) => {
  const input = e.target.closest?.("input[data-ics]");
  if (!input || !input.files?.[0]) return;
  const file = input.files[0];
  input.value = "";
  if (file.size > 5e6) { H.toast("That file is over 5 MB: export a shorter date range."); return; }
  const text = await file.text();
  const feed = file.name.replace(/\.ics$/i, "").slice(0, 60) || "Imported";
  const { events, skipped } = parseICS(text, feed);
  if (!events.length) { H.toast(skipped ? "Nothing in that file could be read as an event." : "No events found in that file."); return; }
  if (!confirm(`Import ${plural(events.length, "event")} from “${file.name}”? They're copies: Ash HQ never writes back to that calendar.${skipped ? ` ${plural(skipped, "item")} couldn't be read and will be skipped.` : ""}`)) return;
  const existing = list(H.state(), "event", { archived: true });
  let added = 0, updated = 0;
  for (const ev of events) {
    const same = existing.find((x) => x.extId && x.extId === ev.extId && x.feed === ev.feed);
    saveRecord("event", same ? { ...same, ...ev, id: same.id } : ev, { silent: true });
    if (same) updated += 1; else added += 1;
  }
  H.toast(`${plural(added, "event")} imported${updated ? `, ${updated} updated` : ""}`);
});

/* ── adding in plain words (nlparse.js; no AI) ─────────────────────────── */

function nlPreview(form) {
  const input = form.querySelector("[data-nl-input]"), out = form.querySelector("[data-nl-preview]");
  const text = input.value.trim();
  if (!text) { out.hidden = true; return null; }
  const p = parseEvent(text, H.ctx().today, { nowMin: dayMinutes() });
  out.hidden = false;
  const when = [relDays(p.date, H.ctx().today), shortDate(p.date), p.allDay ? "all day" : `${timeText(p.startTime)}–${timeText(p.endTime)}`, p.recur ? ruleText(p.recur) : ""].filter(Boolean).join(" · ");
  out.innerHTML = `<span class="nl-read"><b>${esc(p.title)}</b><span>${esc(when)}</span></span>${p.ambiguous.length ? `<em class="cap-amb">${icon("alert")}${esc(p.ambiguous.join("; "))}. Add opens the form to check.</em>` : `<em class="nl-ok">${icon("check")}Ready to add</em>`}`;
  return p;
}
function mountNl(view) {
  const form = view.querySelector("form.cal-nl");
  if (!form) return;
  form.querySelector("[data-nl-input]").addEventListener("input", () => nlPreview(form));
}
R.forms["cal-nl"] = (f) => {
  const text = f.elements.t.value.trim();
  if (!text) return;
  const p = parseEvent(text, H.ctx().today, { nowMin: dayMinutes() });
  const rec = eventFromParse(p);
  f.reset();
  f.querySelector("[data-nl-preview]").hidden = true;
  // anything unsure: show the reading in the event form first; nothing is saved until you do
  if (p.ambiguous.length) { H.runAct("hq-new", { kind: "event", preset: JSON.stringify(rec) }); return; }
  saveRecord("event", rec, { silent: true });
  H.toast(`Added: ${rec.title}, ${relDays(rec.start, H.ctx().today)}${rec.startTime ? ` at ${timeText(rec.startTime)}` : ""}${rec.recur ? ` (${ruleText(rec.recur).toLowerCase()})` : ""}`);
};
