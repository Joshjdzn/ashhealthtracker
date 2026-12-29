/* ──────────────────────────────────────────────────────────────────────────
   The calendar: one view of everything dated in Ash HQ. Events are its own;
   the rest is gathered from the departments (tasks due, task blocks, home
   tasks, renewals, bills, trips, birthdays, goal milestones, your time-block
   template). Each source can be switched off (Settings → hq.calendar.show).

   Day, week, month and agenda views. On a desktop pointer, a one-off event
   can be dragged to another time or day and resized from its bottom edge;
   repeating events open their form instead, so a series is never changed
   by accident.

   Planned only: what actually happened lives in the time log.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, empty, timeText, shortDate, dur, WD, WD_LONG, MO, MO_LONG, plural } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hqOf } from "./records.js";
import { addDays, parseKey, weekdayOf, daysBetween, fromMin, isKey } from "./recur.js";
import { calendarItems, lanes, eventColor, SOURCES } from "./calitems.js";
import { saveHQ } from "./overview.js";
import { parseICS } from "./ics.js";

export { calendarItems, lanes, eventColor, SOURCES };

/* ── the page ──────────────────────────────────────────────────────────── */

const HOUR = 48; // px per hour in day and week views
const weekStart = (k) => addDays(k, -((weekdayOf(k) + 6) % 7));
const isPhone = () => typeof matchMedia === "function" && matchMedia("(max-width: 860px)").matches;

function viewOf(ctx) {
  const v = ["day", "week", "month", "agenda"].includes(ctx.params?.v) ? ctx.params.v : isPhone() ? "agenda" : "week";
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

const itemAttrs = (it) => it.href && it.kind !== "task" ? `href="${it.href}"` : it.rk && it.id ? `data-act="hq-edit" data-kind="${it.rk}" data-id="${esc(it.id)}"` : "";
const chipEl = (it) => {
  const attrs = itemAttrs(it);
  const tag = attrs.startsWith("href") ? "a" : attrs ? "button type=\"button\"" : "div";
  const close = tag.split(" ")[0];
  return `<${tag} class="cchip k-${it.kind}${it.tentative ? " tent" : ""}" style="--ec:${esc(it.color)}" ${attrs} title="${esc(it.title)}${it.sub ? ` · ${esc(it.sub)}` : ""}">${it.kind === "task" && it.due ? icon("tasks") : it.kind === "trip" ? icon("plane") : it.kind === "bill" ? icon("receipt") : it.kind === "renewal" ? icon("file") : it.kind === "date" ? icon("people") : it.kind === "milestone" ? icon("target") : it.kind === "chore" ? icon("home") : ""}<span>${it.s != null ? `<em>${timeText(fromMin(it.s))}</em> ` : ""}${esc(it.title)}</span></${close}>`;
};

function gridView(ctx, days, items) {
  const today = ctx.today;
  const timed = items.filter((i) => i.s != null);
  const allDay = items.filter((i) => i.s == null);
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const head = days.map((k) => { const p = parseKey(k); return `<button type="button" class="cw-dh${k === today ? " today" : ""}" data-act="cal-go" data-v="day" data-d="${k}"><span>${WD[p.getDay()]}</span><b>${p.getDate()}</b></button>`; }).join("");
  const ad = days.map((k) => `<div class="cw-ad">${allDay.filter((i) => i.date <= k && i.end >= k).map(chipEl).join("")}</div>`).join("");
  const hours = Array.from({ length: 24 }, (_, h) => `<span style="top:${h * HOUR}px">${h ? timeText(fromMin(h * 60)).replace(":00", "") : ""}</span>`).join("");
  const cols = days.map((k) => {
    const mine = lanes(timed.filter((i) => i.date === k));
    const evs = mine.map((it) => {
      const top = (it.s / 60) * HOUR, h = Math.max(18, ((Math.min(1440, it.f) - it.s) / 60) * HOUR - 2);
      const w = 100 / it.lanes;
      const attrs = itemAttrs(it);
      const tag = it.block ? "div" : attrs.startsWith("href") ? "a" : "button type=\"button\"";
      return `<${tag} class="cw-ev k-${it.kind}${it.block ? " blk" : ""}${it.tentative ? " tent" : ""}${h < 34 ? " short" : ""}" style="top:${top}px;height:${h}px;left:calc(${it.lane * w}% + 2px);width:calc(${w}% - 4px);--ec:${esc(it.color)}" ${it.block ? "" : attrs}${it.drag ? ` data-drag="${esc(it.id)}" data-s="${it.s}" data-f="${it.f}" data-date="${it.date}"` : ""}>
        <b>${esc(it.title)}</b><span>${timeText(fromMin(it.s))}–${timeText(fromMin(Math.min(it.f, 1439)))}${it.sub && h >= 52 ? ` · ${esc(it.sub)}` : ""}</span>${it.recurs ? icon("repeat", "rp") : ""}${it.drag ? `<i class="cw-rs" aria-hidden="true"></i>` : ""}
      </${tag.split(" ")[0]}>`;
    }).join("");
    const now = k === today ? `<i class="cw-now" style="top:${(nowMin / 60) * HOUR}px" aria-hidden="true"></i>` : "";
    return `<div class="cw-col${k === today ? " today" : ""}" data-day="${k}">${evs}${now}</div>`;
  }).join("");
  return `<div class="cal-wk" style="--days:${days.length};--hour:${HOUR}px">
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

R.pages.calendar = {
  title: "Calendar",
  render: (ctx) => {
    const hq = hqOf(ctx.state);
    const { v, d } = viewOf(ctx);
    const [a, b] = rangeOf(v, d);
    const items = calendarItems(ctx.state, a, b);
    const show = hq.calendar.show;
    const days = v === "day" ? [d] : v === "week" ? Array.from({ length: 7 }, (_, i) => addDays(a, i)) : [];
    const body = v === "month" ? monthView(ctx, a, d, items) : v === "agenda" ? agendaView(ctx, a, b, items) : gridView(ctx, days, items);
    const imported = list(ctx.state, "event").filter((e) => e.extId).length;
    const preset = JSON.stringify({ start: v === "day" ? d : ctx.today, startTime: "09:00", endTime: "10:00" });
    return `${header(ctx, {
      title: "Calendar",
      actions: `<label class="btn ghost" title="Import events from an .ics file (read-only copy)">${icon("upload")}<span>Import .ics</span><input type="file" accept=".ics,text/calendar" data-ics hidden></label>
        <button type="button" class="btn primary" data-act="hq-new" data-kind="event" data-preset='${esc(preset)}'>${icon("plus")}<span>New event</span></button>`,
    })}
    <div class="cal-bar">
      <div class="cal-nav">
        <button type="button" class="nav" data-act="cal-go" data-d="${step(v, d, -1)}" aria-label="Previous">‹</button>
        <button type="button" class="btn sm" data-act="cal-go" data-d="${ctx.today}">Today</button>
        <button type="button" class="nav" data-act="cal-go" data-d="${step(v, d, 1)}" aria-label="Next">›</button>
        <h2 class="cal-title">${esc(title(v, d, a, b))}</h2>
      </div>
      <div class="tabs hq-seg" role="tablist">${[["day", "Day"], ["week", "Week"], ["month", "Month"], ["agenda", "Agenda"]].map(([id, l]) => `<button type="button" role="tab" class="tab${v === id ? " on" : ""}" aria-selected="${v === id}" data-act="cal-go" data-v="${id}">${l}</button>`).join("")}</div>
    </div>
    <div class="cal-src" role="group" aria-label="Show on the calendar">${SOURCES.map(([k, l]) => `<button type="button" class="srcchip${show[k] ? " on" : ""}" data-act="cal-src" data-k="${k}" aria-pressed="${!!show[k]}">${l}</button>`).join("")}</div>
    ${v === "day" ? `<div class="cal-dayw">${body}${dayAside(ctx, d)}</div>` : body}
    ${imported ? `<p class="hint small cal-foot">${plural(imported, "event")} imported from .ics files: read-only copies, edited at their source and imported again.</p>` : ""}`;
  },
  mount: (view) => mountGrid(view),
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
function mountGrid(view) {
  const sc = view.querySelector("[data-cal-scroll]");
  if (!sc) return;
  // open at the morning (or keep where you were within the same visit)
  if (mountedScroll == null) {
    const now = new Date().getHours();
    sc.scrollTop = Math.max(0, Math.min(now - 2, 7)) * HOUR;
  } else sc.scrollTop = mountedScroll;
  sc.addEventListener("scroll", () => { mountedScroll = sc.scrollTop; }, { passive: true });
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  sc.addEventListener("click", (e) => {
    if (e.target.closest(".cw-ev")) return;
    const col = e.target.closest(".cw-col");
    if (!col) return;
    const r = col.getBoundingClientRect();
    const m = Math.max(0, Math.min(1410, Math.floor(((e.clientY - r.top) / HOUR) * 2) * 30));
    H.runAct("hq-new", { kind: "event", preset: JSON.stringify({ start: col.dataset.day, startTime: fromMin(m), endTime: fromMin(Math.min(1439, m + 60)) }) });
  });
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
