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
import { esc, icon, header, empty, timeText, clock24, shortDate, dur, WD, WD_LONG, MO, MO_LONG, plural, relDays, skeleton } from "./kit.js";
import { R, H, list, byId, saveRecord, deleteRecord } from "./registry.js";
import { hqOf } from "./records.js";
import { addDays, parseKey, weekdayOf, daysBetween, fromMin, toMin, isKey, ruleText, keyOf, dayMinutes } from "./recur.js";
import { parseEvent, eventFromParse } from "./nlparse.js";
import { detachOccurrence, skipOccurrence, shiftSeries, conflictsOn, eventsBetween } from "./time.js";
import { calendarItems, lanes, eventColor, SOURCES } from "./calitems.js";
import { tidyAllDay, inScope, daySummary, allocation, gaps, DENSITY, KIND_STYLE, autoHours } from "./calstyle.js";
import { isMeeting } from "./schedule.js";
import { saveHQ } from "./overview.js";
import { parseICS } from "./ics.js";
import { workload } from "./schedule.js";

export { calendarItems, lanes, eventColor, SOURCES };

/* ── the page ──────────────────────────────────────────────────────────── */

let HOUR = 48; // px per hour in the day and week grids: set from the density you chose (calstyle.js DENSITY)
const weekStart = (k) => addDays(k, -((weekdayOf(k) + 6) % 7));
const isPhone = () => typeof matchMedia === "function" && matchMedia("(max-width: 860px)").matches;
const VIEWS = ["day", "3day", "week", "month", "agenda"];
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
let adOpen = false; // this visit: every all-day item shown instead of "+N more"

function viewOf(ctx) {
  const pick = hqOf(ctx.state).calendar?.view || {};
  const v = VIEWS.includes(ctx.params?.v) ? ctx.params.v : isPhone() ? pick.phone || "agenda" : pick.desktop || "week";
  const d = isKey(ctx.params?.d) ? ctx.params.d : ctx.today;
  return { v, d };
}

function rangeOf(v, d) {
  if (v === "day") return [d, d];
  if (v === "3day") return [d, addDays(d, 2)];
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
  if (v === "3day") return addDays(d, 3 * n);
  if (v === "week") return addDays(d, 7 * n);
  if (v === "agenda") return addDays(d, 30 * n);
  const [y, m] = d.split("-").map(Number);
  const t = new Date(y, m - 1 + n, 1, 12);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-01`;
}

const itemAttrs = (it) => it.kind === "event" ? `data-act="ev-open" data-id="${esc(it.id)}" data-date="${it.date}"`
  : it.href && it.kind !== "task" ? `href="${it.href}"` : it.rk && it.id ? `data-act="hq-edit" data-kind="${it.rk}" data-id="${esc(it.id)}"` : "";
const itemIco = (it) => icon(it.ico || KIND_STYLE[it.kind]?.ico || "calendar");
/** Words that say what colour alone can't: tentative, repeating, private, from another calendar. */
const statusBits = (it) => [it.tentative ? "tentative" : "", it.recurs ? "repeats" : "", it.rec?.private ? "private" : "", it.google ? "Google" : it.readOnly ? "subscribed" : it.imported ? "imported" : ""].filter(Boolean);
const chipEl = (it) => {
  if (it.group) return `<details class="cchip-g" style="--ec:${esc(KIND_STYLE[it.kind]?.color || "#8A91A1")}"><summary class="cchip k-${it.kind}">${itemIco(it)}<span>${esc(it.label)}</span></summary><div class="cchip-gl">${it.items.map(chipEl).join("")}</div></details>`;
  const attrs = itemAttrs(it);
  const tag = attrs.startsWith("href") ? "a" : attrs ? "button type=\"button\"" : "div";
  const close = tag.split(" ")[0];
  const bits = statusBits(it);
  return `<${tag} class="cchip k-${it.kind}${it.tentative ? " tent" : ""}" style="--ec:${esc(it.color)}" ${attrs} title="${esc(it.title)}${it.sub ? ` · ${esc(it.sub)}` : ""}${bits.length ? ` (${bits.join(", ")})` : ""}">${itemIco(it)}<span>${it.s != null ? `<em>${timeText(fromMin(it.s))}</em> ` : ""}${esc(it.title)}</span>${it.recurs ? icon("repeat", "rp") : ""}</${close}>`;
};

function gridView(ctx, days, items) {
  const today = ctx.today;
  const hq = hqOf(ctx.state);
  const cal = hq.calendar;
  // Sprint 08: fit the hours to what's on these days (plus your working day); "Full day" shows all 24
  const fit = cal.auto && !H.ui.calFull ? autoHours(items.filter((i) => i.s != null && days.includes(i.date)), hq.time || {}) : { from: cal.from, to: cal.to };
  const from = fit.from * 60, to = fit.to * 60;
  // outside the hours shown: listed with the all-day items (with their time), never silently dropped
  const inRange = (i) => i.s != null && i.f > from && i.s < to;
  const timed = items.filter(inRange);
  const allDay = items.filter((i) => !inRange(i) && !i.block);
  const nowD = new Date(), nowMin = nowD.getHours() * 60 + nowD.getMinutes(), calNow = keyOf(nowD); // the now line follows the clock, on the real date
  const clashes = new Map();
  for (const k of days) for (const c of conflictsOn(list(ctx.state, "event"), k)) for (const [x, y] of [[c.a, c.b], [c.b, c.a]]) clashes.set(`${x.ev.id}@${k}`, y.ev.title);
  const dayClash = (k) => [...clashes.keys()].filter((x) => x.endsWith(`@${k}`)).length;
  const work = hq.time || {};
  const ws = toMin(work.workStart || "09:00"), we = toMin(work.workEnd || "17:30");
  const head = days.map((k) => { const p = parseKey(k); const n = dayClash(k); const off = !(work.workDays || [1, 2, 3, 4, 5]).includes(p.getDay()); return `<button type="button" class="cw-dh${k === today ? " today" : ""}${off ? " off" : ""}" data-act="cal-go" data-v="day" data-d="${k}" aria-label="${esc(`${WD_LONG[p.getDay()]} ${MO_LONG[p.getMonth()]} ${p.getDate()}${n ? `, ${n} overlapping` : ""}`)}"><span>${WD[p.getDay()]}</span><b>${p.getDate()}</b>${n ? `<i class="cw-hclash" title="${n} events overlap">${n}</i>` : ""}</button>`; }).join("");
  const collapsed = lsGet("ash-cal-ad") === "1";
  const perDay = days.map((k) => allDay.filter((i) => i.date <= k && i.end >= k));
  const adTotal = perDay.reduce((n, x) => n + x.length, 0);
  const ad = days.map((k, i) => {
    if (collapsed) return `<div class="cw-ad c">${perDay[i].length ? `<span class="cw-adn">${perDay[i].length}</span>` : ""}</div>`;
    const t = tidyAllDay(perDay[i], { max: adOpen ? 0 : cal.allDayMax });
    return `<div class="cw-ad">${t.shown.map(chipEl).join("")}${t.hidden ? `<button type="button" class="cw-admore" data-act="cal-admore">+${t.hidden} more</button>` : ""}</div>`;
  }).join("");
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
      const bits = statusBits(it);
      return `<${tag} class="cw-ev k-${it.kind}${it.block ? " blk" : ""}${it.tentative ? " tent" : ""}${h < 34 ? " short" : ""}${h >= 70 ? " tall" : ""}${clash ? " clash" : ""}${it.readOnly ? " ro" : ""}" style="top:${top}px;height:${h}px;left:calc(${it.lane * w}% + 2px);width:calc(${w}% - 4px);--ec:${esc(it.color)}" ${it.block ? "" : attrs}${clash ? ` title="${esc(`Overlaps “${clash}”`)}"` : ""}${it.drag ? ` data-drag="${esc(it.id)}" data-s="${it.s}" data-f="${it.f}" data-date="${it.date}"${it.recurs ? " data-series" : ""}` : ""}>
        <b>${it.block ? "" : `<i class="cw-i">${itemIco(it)}</i>`}${esc(it.title)}</b><span>${timeText(fromMin(it.s))}–${timeText(fromMin(Math.min(it.f, 1439)))}${it.sub && h >= 52 ? ` · ${esc(it.sub)}` : ""}</span>${it.specular ? `<i class="cw-sp" title="Specular">${icon("briefcase")}</i>` : ""}${it.recurs ? icon("repeat", "rp") : ""}${it.rec?.private ? icon("lock", "rp pv") : ""}${bits.length ? `<span class="sr-only">${esc(bits.join(", "))}.</span>` : ""}${clash ? `<span class="sr-only">Overlaps another event.</span>` : ""}${it.drag ? `<i class="cw-rs" aria-hidden="true"></i>` : ""}
      </${tag.split(" ")[0]}>`;
    }).join("");
    const now = k === calNow && nowMin >= from && nowMin < to ? `<i class="cw-now" style="top:${((nowMin - from) / 60) * HOUR}px" aria-hidden="true"><em>${timeText(fromMin(nowMin))}</em></i>` : "";
    const isWork = cal.shade && (work.workDays || [1, 2, 3, 4, 5]).includes(weekdayOf(k));
    const shade = cal.shade ? (isWork ? `--ws:${Math.max(0, ((ws - from) / 60) * HOUR)}px;--we:${Math.max(0, ((we - from) / 60) * HOUR)}px` : "--ws:0px;--we:0px") : "";
    return `<div class="cw-col${k === today ? " today" : ""}${cal.shade ? (isWork ? " wk" : " offd") : ""}" data-day="${k}" style="${shade}">${evs}${now}</div>`;
  }).join("");
  return `<div class="cal-wk dens-${esc(cal.density)}${days.length === 1 ? " d1" : ""}" style="--days:${days.length};--hour:${HOUR}px;--hours:${(to - from) / 60}" data-from="${from}">
    <div class="cw-top"><span class="cw-tz"></span>${head}</div>
    <div class="cw-adrow${collapsed ? " collapsed" : ""}"><button type="button" class="cw-adl" data-act="cal-adcol" aria-expanded="${!collapsed}" title="${collapsed ? "Show all-day items" : "Fold all-day items"}">${icon(collapsed ? "chevr" : "chevd")}<span>All day</span>${collapsed && adTotal ? `<em>${adTotal}</em>` : ""}</button>${ad}</div>
    <div class="cw-scroll" data-cal-scroll><div class="cw-grid"><div class="cw-hours">${hours}</div>${cols}</div></div>
  </div>`;
}

function monthView(ctx, a, d, items) {
  const month = d.slice(0, 7);
  const phone = isPhone();
  const cells = Array.from({ length: 42 }, (_, i) => addDays(a, i)).map((k) => {
    const mine = items.filter((it) => it.date <= k && it.end >= k && !it.block);
    const p = parseKey(k);
    const t = tidyAllDay(mine, { max: phone ? 2 : 3 });
    return `<div class="cm-cell${k.slice(0, 7) !== month ? " out" : ""}${k === ctx.today ? " today" : ""}${p.getDay() === 0 || p.getDay() === 6 ? " we" : ""}">
      <button type="button" class="cm-n" data-act="cal-go" data-v="day" data-d="${k}" aria-label="${WD_LONG[p.getDay()]} ${MO_LONG[p.getMonth()]} ${p.getDate()}${mine.length ? `, ${plural(mine.length, "item")}` : ""}">${p.getDate()}</button>
      ${phone ? `<span class="cm-dots" aria-hidden="true">${mine.slice(0, 5).map((it) => `<i style="--ec:${esc(it.color)}"></i>`).join("")}</span>` : t.shown.map(chipEl).join("")}
      ${!phone && t.hidden ? `<button type="button" class="cm-more" data-act="cal-go" data-v="day" data-d="${k}">+${t.hidden} more</button>` : ""}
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
    const timedToday = mine.filter((it) => it.s != null && it.date === k);
    const free = k >= ctx.today ? gaps(timedToday, 150) : [];
    const entries = [...mine.map((it) => ({ at: it.s ?? -1, html: agendaItem(it, k) })), ...free.map((g) => ({ at: g.s + 0.5, html: `<li class="ca-free"><span class="ca-t">${timeText(fromMin(g.s))}</span><span>${icon("sun")}Free for ${dur(g.f - g.s)}</span></li>` }))].sort((x, y) => x.at - y.at);
    rows.push(`<li class="ca-day${k === ctx.today ? " today" : ""}">
      <button type="button" class="ca-d" data-act="cal-go" data-v="day" data-d="${k}"><b>${p.getDate()}</b><span>${k === ctx.today ? "Today" : WD[p.getDay()]}</span><em>${MO[p.getMonth()]}</em></button>
      <ul>${entries.map((e) => e.html).join("")}</ul>
    </li>`);
  }
  return rows.length ? `<ol class="cal-ag">${rows.join("")}</ol>` : `<div class="card">${empty({ ico: "calendar", title: "Nothing in the next 30 days", text: "Events you add, and dated things from the other departments, show up here." })}</div>`;
}
function agendaItem(it, k) {
  const attrs = itemAttrs(it);
  const tag = attrs.startsWith("href") ? "a" : "button type=\"button\"";
  const bits = statusBits(it);
  return `<li><${tag} class="ca-it k-${it.kind}${it.tentative ? " tent" : ""}" style="--ec:${esc(it.color)}" ${attrs}><span class="ca-t">${it.s != null ? `${timeText(fromMin(it.s))}<em>${dur(it.f - it.s)}</em>` : it.date < k || it.end > k ? "Continues" : "All day"}</span><span class="ca-ic">${itemIco(it)}</span><span class="ca-b"><b>${esc(it.title)}</b>${it.sub || bits.length ? `<span>${esc([it.sub, ...bits].filter(Boolean).join(" · "))}</span>` : ""}</span>${it.recurs ? icon("repeat", "rp") : ""}</${tag.split(" ")[0]}></li>`;
}

/** The chosen day's shape (planned, not time spent), then what's due. */
function dayAside(ctx, d, items) {
  const hq = hqOf(ctx.state);
  const work = hq.time || {};
  const wwin = (work.workDays || [1, 2, 3, 4, 5]).includes(weekdayOf(d)) ? { s: toMin(work.workStart || "09:00"), f: toMin(work.workEnd || "17:30") } : null;
  const mine = items.filter((i) => i.date === d);
  const sum = daySummary(mine, wwin, { isMeeting });
  const alloc = allocation(hq, mine);
  const trip = list(ctx.state, "trip").find((t) => t.start && t.start <= d && (t.end || t.start) >= d && !["cancelled", "idea"].includes(t.status));
  const tasks = list(ctx.state, "task").filter((t) => t.status === "open" && t.type !== "idea" && (t.due === d || (!t.due && !t.scheduledFor && d === ctx.today)));
  const total = alloc.reduce((n, x) => n + x.min, 0);
  const shape = `<section class="card cal-sum"><div class="cardhead"><h2 data-ico="sun">${d === ctx.today ? "Your day" : "That day"}</h2></div>
    ${trip ? `<a class="cal-trip" href="#/trip?id=${encodeURIComponent(trip.id)}">${icon("plane")}<span>During <b>${esc(trip.name)}</b></span></a>` : ""}
    ${sum.empty ? `<p class="hint">Nothing planned${wwin ? `. Working hours ${timeText(fromMin(wwin.s))}–${timeText(fromMin(wwin.f))} are open.` : "."}</p>` : `<div class="cs-kpi">
      <div><b>${dur(sum.planned)}</b><span>planned</span></div>
      ${sum.meetings ? `<div><b>${sum.meetings}</b><span>${sum.meetings === 1 ? "meeting" : "meetings"}</span></div>` : ""}
      ${sum.free != null ? `<div><b>${dur(sum.free)}</b><span>free in working hours</span></div>` : ""}
    </div>
    ${total ? `<div class="cs-bar" role="img" aria-label="${esc(alloc.map((x) => `${x.name} ${dur(x.min)}`).join(", "))}">${alloc.map((x) => `<i style="--w:${(x.min / total) * 100}%;--ec:${esc(x.color)}"></i>`).join("")}</div><ul class="cs-leg">${alloc.slice(0, 5).map((x) => `<li style="--ec:${esc(x.color)}"><i></i>${esc(x.name)}<em>${dur(x.min)}</em></li>`).join("")}</ul>` : ""}
    ${sum.longest && sum.longest.f - sum.longest.s >= 30 ? `<p class="hint small">Longest free stretch: ${timeText(fromMin(sum.longest.s))}–${timeText(fromMin(sum.longest.f))} (${dur(sum.longest.f - sum.longest.s)}). <button type="button" class="linkbtn" data-act="hq-new" data-kind="event" data-preset='${esc(JSON.stringify({ start: d, startTime: fromMin(sum.longest.s), endTime: fromMin(Math.min(sum.longest.f, sum.longest.s + 60)) }))}'>Plan something</button></p>` : ""}`}
    <p class="hint small">From your calendar: planned time, not time spent.</p></section>`;
  const due = tasks.length ? `<section class="card"><div class="cardhead"><h2 data-ico="tasks">${d === ctx.today ? "Tasks for today" : `Due ${shortDate(d)}`}</h2></div>
    <ul class="hq-list">${tasks.slice(0, 12).map((t) => `<li class="hq-row"><button type="button" class="rcheck" data-act="task-done" data-id="${esc(t.id)}" aria-label="Mark ${esc(t.title)} done"></button><button type="button" class="rt linkish" data-act="hq-edit" data-kind="task" data-id="${esc(t.id)}"><b>${esc(t.title)}</b><span>${t.due ? (t.dueTime ? timeText(t.dueTime) : "Any time") : "Inbox"}${t.estimateMin ? ` · ${dur(t.estimateMin)}` : ""}</span></button></li>`).join("")}</ul></section>` : "";
  return `<div class="cal-side" role="complementary" aria-label="The day">${shape}${due}</div>`;
}

/** How heavy the week looks, from the calendar (planned, never time spent). Says nothing on an empty week. */
function weekLoad(ctx, days, items) {
  const hq = hqOf(ctx.state);
  const w = workload(list(ctx.state, "event"), days[0], days[days.length - 1], hq.time);
  if (!w.total.scheduled) return "";
  const busiest = w.busiest && w.busiest.meetingMin ? w.busiest : null;
  const alloc = allocation(hq, items.filter((i) => i.date >= days[0] && i.date <= days[days.length - 1]));
  const total = alloc.reduce((n, x) => n + x.min, 0);
  const bits = [
    `<span><b>${dur(w.total.scheduled)}</b> scheduled</span>`,
    w.total.meetings ? `<span><b>${dur(w.total.meetingMin)}</b> in ${plural(w.total.meetings, "meeting")}</span>` : "",
    w.total.outside ? `<span class="warn"><b>${w.total.outside}</b> ${w.total.outside === 1 ? "meeting" : "meetings"} outside working hours</span>` : "",
    w.total.chains ? `<span class="warn"><b>${w.total.chains}</b> ${w.total.chains === 1 ? "run" : "runs"} of 3+ back to back</span>` : "",
    busiest ? `<span>Busiest: <b>${WD[parseKey(busiest.date).getDay()]}</b> (${dur(busiest.meetingMin)} of meetings)</span>` : "",
  ].filter(Boolean);
  return `<div class="cal-load" aria-label="This week's load">${bits.join("")}
    ${total ? `<div class="cl-alloc"><div class="cs-bar" role="img" aria-label="${esc(`Planned by category: ${alloc.map((x) => `${x.name} ${dur(x.min)}`).join(", ")}`)}">${alloc.map((x) => `<i style="--w:${(x.min / total) * 100}%;--ec:${esc(x.color)}" title="${esc(`${x.name}: ${dur(x.min)}`)}"></i>`).join("")}</div><ul class="cs-leg">${alloc.slice(0, 6).map((x) => `<li style="--ec:${esc(x.color)}"><i></i>${esc(x.name)}<em>${dur(x.min)}</em></li>`).join("")}</ul></div>` : ""}
    <em>From your calendars: planned time, not time spent.</em></div>`;
}

/** A row of the week's days for switching quickly on a phone. */
function weekStrip(ctx, d, items) {
  const a = weekStart(d);
  return `<div class="cal-strip" role="group" aria-label="This week">${Array.from({ length: 7 }, (_, i) => addDays(a, i)).map((k) => { const p = parseKey(k); const n = items.filter((it) => it.date <= k && it.end >= k && !it.block).length; return `<button type="button" class="cs-d${k === d ? " on" : ""}${k === ctx.today ? " t" : ""}" data-act="cal-go" data-v="day" data-d="${k}" aria-pressed="${k === d}"><small>${WD[p.getDay()].slice(0, 2)}</small><b>${p.getDate()}</b><i>${n ? "•".repeat(Math.min(3, n)) : ""}</i></button>`; }).join("")}</div>`;
}

const SRC_ICO = { tasks: "tasks", chores: "home", renewals: "file", bills: "receipt", trips: "plane", reservations: "ticket", money: "coins", birthdays: "star", milestones: "target", blocks: "clock" };
const SRC_KIND = { tasks: "task", chores: "chore", renewals: "renewal", bills: "bill", trips: "trip", reservations: "reservation", money: "money", birthdays: "date", milestones: "milestone", blocks: "block" };

R.pages.calendar = {
  title: "Calendar",
  render: (ctx) => {
    const hq = hqOf(ctx.state);
    const cal = hq.calendar;
    HOUR = DENSITY[cal.density] || 48;
    const { v, d } = viewOf(ctx);
    const [a, b0] = rangeOf(v, d);
    const b = v === "week" && cal.workweek ? addDays(a, 4) : b0;
    const spOn = !!(cal.specular?.keywords?.length || cal.specular?.categories?.length || cal.specular?.calendars?.length);
    const scope0 = ["personal", "work", "specular"].includes(ctx.params?.scope) ? ctx.params.scope : cal.scope || "all";
    const scope = scope0 === "specular" && !spOn ? "all" : scope0;
    const all = calendarItems(ctx.state, v === "day" && isPhone() ? weekStart(d) : a, v === "day" && isPhone() ? addDays(weekStart(d), 6) : b, cal.show, { calColor: R.calColor });
    const items = all.filter((it) => inScope(hq, it, scope));
    const show = cal.show;
    const days = v === "day" ? [d] : v === "3day" ? [d, addDays(d, 1), addDays(d, 2)] : v === "week" ? Array.from({ length: cal.workweek ? 5 : 7 }, (_, i) => addDays(a, i)) : [];
    const inView = items.filter((it) => it.end >= a && it.date <= b);
    const q = String(ctx.params?.q || "").trim();
    const body = q ? searchView(ctx, q) : v === "month" ? monthView(ctx, a, d, inView) : v === "agenda" ? agendaView(ctx, a, b, inView) : gridView(ctx, days, inView);
    const imported = list(ctx.state, "event").filter((e) => e.extId && !e.sub).length;
    const fl = calFeeds();
    const preset = JSON.stringify({ start: v === "day" ? d : ctx.today, startTime: "09:00", endTime: "10:00" });
    const hidden = all.length - items.length;
    const grid = v === "day" || v === "3day" || v === "week";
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
        <button type="button" class="nav" data-act="cal-go" data-d="${step(v, d, -1)}" aria-label="Previous">${icon("chevl")}</button>
        <button type="button" class="btn sm" data-act="cal-go" data-d="${ctx.today}">Today</button>
        <button type="button" class="nav" data-act="cal-go" data-d="${step(v, d, 1)}" aria-label="Next">${icon("chevr")}</button>
        <h2 class="cal-title">${esc(title(v, d, a, b))}</h2>
        ${grid ? `<button type="button" class="btn sm ghost cal-nowb" data-act="cal-now" title="Jump to the current time">${icon("clock")}<span>Now</span></button>` : ""}
        ${grid && cal.auto ? `<button type="button" class="btn sm ghost cal-full${H.ui.calFull ? " on" : ""}" data-act="cal-full" aria-pressed="${!!H.ui.calFull}" title="${H.ui.calFull ? "Back to the hours that matter" : "Show all 24 hours"}">${icon(H.ui.calFull ? "sliders" : "clock")}<span>${H.ui.calFull ? "Fit" : "Full day"}</span></button>` : ""}
        ${grid ? `<button type="button" class="btn sm ${ctx.params?.plan ? "primary" : "ghost"} cal-planb" data-act="cal-plan" aria-pressed="${!!ctx.params?.plan}" title="Drag tasks and templates onto the week">${icon("plan")}<span>Plan</span></button>` : ""}
      </div>
      <form class="hq-search cal-q" data-form="cal-search" role="search">${icon("search")}<input name="q" value="${esc(q)}" placeholder="Search events" aria-label="Search events"></form>
      <div class="cal-vw"><div class="tabs hq-seg cal-views" role="tablist">${[["day", "Day"], ["3day", "3 days"], ["week", cal.workweek ? "Work week" : "Week"], ["month", "Month"], ["agenda", "Agenda"]].map(([id, l]) => `<button type="button" role="tab" class="tab${v === id && !q ? " on" : ""}" aria-selected="${v === id && !q}" data-act="cal-go" data-v="${id}">${l}</button>`).join("")}</div>
      <details class="cal-opts"><summary class="btn sm ghost">${icon("sliders")}<span>View</span></summary><div class="cal-optp">
        ${grid ? `<span class="hs-l">Hours shown</span><div class="tabs hq-seg"><button type="button" class="tab${cal.auto ? " on" : ""}" data-act="cal-hours" data-auto="1" title="From just before your first event (or your working day) to just after your last">Fit to the day</button>${[[0, 24, "All"], [6, 22, "6–22"], [7, 20, "7–20"], [8, 18, "8–18"]].map(([f, t, l]) => `<button type="button" class="tab${!cal.auto && cal.from === f && cal.to === t ? " on" : ""}" data-act="cal-hours" data-f="${f}" data-t="${t}">${l}</button>`).join("")}</div>
        <span class="hs-l">Density</span><div class="tabs hq-seg">${[["compact", "Compact"], ["cozy", "Comfortable"], ["roomy", "Spacious"]].map(([k, l]) => `<button type="button" class="tab${cal.density === k ? " on" : ""}" data-act="cal-set" data-k="density" data-v="${k}">${l}</button>`).join("")}</div>
        <span class="hs-l">Week</span><div class="tabs hq-seg"><button type="button" class="tab${cal.workweek ? "" : " on"}" data-act="cal-ww" data-on="0">7 days</button><button type="button" class="tab${cal.workweek ? " on" : ""}" data-act="cal-ww" data-on="1">Mon–Fri</button></div>
        <span class="hs-l">Working hours</span><div class="tabs hq-seg"><button type="button" class="tab${cal.shade ? " on" : ""}" data-act="cal-set" data-k="shade" data-v="1">Shade the rest</button><button type="button" class="tab${cal.shade ? "" : " on"}" data-act="cal-set" data-k="shade" data-v="0">Off</button></div>` : ""}
        <span class="hs-l">All-day items per day</span><div class="tabs hq-seg">${[[2, "2"], [3, "3"], [5, "5"], [0, "All"]].map(([n, l]) => `<button type="button" class="tab${cal.allDayMax === n ? " on" : ""}" data-act="cal-set" data-k="allDayMax" data-v="${n}">${l}</button>`).join("")}</div>
        <span class="hs-l">Colour events by</span><div class="tabs hq-seg"><button type="button" class="tab${cal.colorBy === "category" ? " on" : ""}" data-act="cal-set" data-k="colorBy" data-v="category">Category</button><button type="button" class="tab${cal.colorBy === "calendar" ? " on" : ""}" data-act="cal-set" data-k="colorBy" data-v="calendar">Calendar</button></div>
        ${R.calOptionsExtra?.(ctx) || ""}
        <p class="hint small">Colours only change how things look here: nothing is changed in Google. Set category colours under Time log → Categories. Items outside the hours shown are listed at the top with their time.</p></div></details></div>
    </div>
    <div class="cal-layers">
      <div class="kx-seg sm cal-scope" role="group" aria-label="Whose calendar">${[["all", "Everything"], ["personal", "Personal"], ["work", "Work"], ...(spOn ? [["specular", "Specular"]] : [])].map(([k, l]) => `<button type="button" class="kx-sgb${scope === k ? " on" : ""}" aria-pressed="${scope === k}" data-act="cal-scope" data-v="${k}">${l}</button>`).join("")}</div>
      <div class="cal-src" role="group" aria-label="Show on the calendar">${SOURCES.map(([k, l]) => `<button type="button" class="srcchip${show[k] ? " on" : ""}" data-act="cal-src" data-k="${k}" aria-pressed="${!!show[k]}" style="--ec:${esc(KIND_STYLE[SRC_KIND[k]]?.color || "#8A91A1")}">${icon(SRC_ICO[k] || "calendar")}${l}</button>`).join("")}</div>
      ${hidden && scope !== "all" ? `<span class="hint small cal-hid">${plural(hidden, "item")} hidden by the ${scope} view</span>` : ""}
    </div>
    ${(v === "week" || v === "3day") && !q ? weekLoad(ctx, days, inView) : ""}
    ${v === "day" && isPhone() && !q ? weekStrip(ctx, d, items) : ""}
    ${grid && ctx.params?.plan && !q ? `<div class="cal-planw">${body}${R.calPlanTray?.(ctx) || ""}</div>` : v === "day" && !q ? `<div class="cal-dayw">${body}${dayAside(ctx, d, inView)}</div>` : body}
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
R.acts["cal-hours"] = (el) => { const hq = hqOf(H.state()); H.ui.calFull = false; saveHQ({ ...hq, calendar: { ...hq.calendar, ...(el.dataset.auto ? { auto: true } : { auto: false, from: Number(el.dataset.f), to: Number(el.dataset.t) }) } }); return false; };
R.acts["cal-full"] = () => { H.ui.calFull = !H.ui.calFull; H.render(); return false; };
R.acts["cal-plan"] = () => { const p = { ...(H.ctx().params || {}) }; if (p.plan) delete p.plan; else p.plan = "1"; H.setRouteParams(p); return false; };
R.acts["cal-ww"] = (el) => { const hq = hqOf(H.state()); saveHQ({ ...hq, calendar: { ...hq.calendar, workweek: el.dataset.on === "1" } }); return false; };
R.acts["cal-set"] = (el) => {
  const hq = hqOf(H.state());
  const k = el.dataset.k, raw = el.dataset.v;
  const v = k === "allDayMax" ? Number(raw) : k === "shade" ? raw === "1" : raw;
  saveHQ({ ...hq, calendar: { ...hq.calendar, [k]: v } });
  return false;
};
R.acts["cal-scope"] = (el) => {
  const hq = hqOf(H.state());
  const p = { ...(H.ctx().params || {}) }; delete p.scope;
  saveHQ({ ...hq, calendar: { ...hq.calendar, scope: el.dataset.v } });
  H.setRouteParams(p);
  return false;
};
R.acts["cal-admore"] = () => { adOpen = !adOpen; H.render(); return false; };
R.acts["cal-adcol"] = () => { lsSet("ash-cal-ad", lsGet("ash-cal-ad") === "1" ? "0" : "1"); H.render(); return false; };
R.acts["cal-now"] = () => {
  const ctx = H.ctx();
  const { v } = viewOf(ctx);
  const go = () => { const sc = document.querySelector("[data-cal-scroll]"); if (!sc) return; const from = Number(document.querySelector(".cal-wk")?.dataset.from || 0); const n = new Date(); sc.scrollTo({ top: Math.max(0, ((n.getHours() * 60 + n.getMinutes() - from) / 60) * HOUR - sc.clientHeight / 3), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
  const [a, b] = rangeOf(v, viewOf(ctx).d);
  if (ctx.today < a || ctx.today > b) { H.setRouteParams({ ...(ctx.params || {}), d: ctx.today }); setTimeout(go, 60); } else go();
  return false;
};

/* ── an event: details, and the choices a repeating one needs ─────────── */

R.acts["ev-open"] = (el) => {
  const ev = byId(H.state(), "event", el.dataset.id);
  if (!ev) return false;
  if (ev.sub || ev.recur || ev.of) { H.openPanel({ kind: "evinfo", id: ev.id, date: el.dataset.date || ev.start }); return false; }
  // read-only first: the card (evedit.js) has Edit, Duplicate, Delete and a quick category change
  H.openPanel({ kind: R.panels.evcard ? "evcard" : "record", id: ev.id, date: el.dataset.date || ev.start, rk: "event", draft: { ...ev } });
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
    ${feeds == null ? skeleton({ rows: 2, label: "Loading your calendars" }) : fl.length ? `<ul class="cf-list">${fl.map(row).join("")}</ul>` : `<p class="hint">No calendars subscribed yet.</p>`}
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
    if (H.ui.planPick) { R.planDrop?.(col.dataset.day, from + Math.floor(((e.clientY - r.top) / HOUR) * 4) * 15); return; } // Plan: tap a task, then a time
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
