/* ──────────────────────────────────────────────────────────────────────────
   The event editor and the event card (Sprint 07, milestones 43–44).

   The editor puts the five things most events need first: title, category,
   date, start and duration. The end time is worked out; an exact end time
   is always there too. A strip of the day shows what else is planned and the
   new event as a block you can drag, stretch, or move with the arrow keys.
   A live preview shows the event as the calendar will, with overlaps, your
   working hours, a trip that day, and free times that fit. Everything else
   (place and time zone, repeat, reminder, availability, guests and calendar,
   notes, privacy) opens when you want it.

   It's the same form underneath (data-form="record", fields named f.*), so
   saving goes through the usual path: R.hooks.event still runs, a Google
   event is still changed at Google first with a preview before anyone is
   emailed (gcalview.js), and one date of a series still detaches cleanly.

   Opening an existing event shows a read-only card first, with Edit,
   Duplicate, Delete and a quick category change.

   Categories for events you can't or shouldn't edit (Google, subscribed,
   imported) are a local layer: "show events named like this as…" rules in
   hq.calendar.rules. Nothing is written to Google for a colour.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, timeText, shortDate, dur, WD, WD_LONG, MO, MO_LONG, plural, relDays } from "./kit.js";
import { R, H, list, byId, patchRecord, saveHQ } from "./registry.js";
import { layoutFor } from "./forms.js";
import { hqOf } from "./records.js";
import { addDays, parseKey, weekdayOf, fromMin, toMin, ruleText, isKey } from "./recur.js";
import { eventsOn, eventsBetween, conflictsOn } from "./time.js";
import { dayAvailability, isMeeting } from "./schedule.js";
import { catStyle, eventStyle, catOf, daySummary, ruleCategory as displayCategory } from "./calstyle.js";
export { displayCategory };
import { previews, preview, more, toggle } from "./ix.js";

/* ── small helpers ── */
const pad = (n) => String(n).padStart(2, "0");
const hm = (m) => fromMin(Math.max(0, Math.min(1439, Math.round(m))));
const cap = (t) => String(t || "").charAt(0).toUpperCase() + String(t || "").slice(1);
const durText = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`);
const dayLabel = (k, today) => { const d = parseKey(k); return `${WD_LONG[d.getDay()]}, ${MO_LONG[d.getMonth()]} ${d.getDate()}${k.slice(0, 4) !== today.slice(0, 4) ? ` ${k.slice(0, 4)}` : ""}`; };
const workWin = (hq, k) => {
  const t = hq.time || {};
  if (!(t.workDays || [1, 2, 3, 4, 5]).includes(weekdayOf(k))) return null;
  return { s: toMin(t.workStart || "09:00"), f: toMin(t.workEnd || "17:30") };
};
/* ── the editor ─────────────────────────────────────────────────────────── */

const DURS = [15, 30, 45, 60, 90, 120, 180];
const REMINDERS = [["", "None"], ["0", "At start"], ["10", "10 min"], ["30", "30 min"], ["60", "1 hour"], ["1440", "1 day"]];
const FREQS = [["", "Once"], ["daily", "Daily"], ["weekdays", "Weekdays"], ["weekly", "Weekly"], ["monthly", "Monthly"], ["yearly", "Yearly"], ["every", "Every few days"]];

/** Event types you've used lately, for "use again": the same title once, newest first. */
function recentTypes(st, n = 6) {
  const seen = new Set(), out = [];
  for (const e of list(st, "event").filter((x) => !x.sub && !x.extId).sort((a, b) => String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || "")))) {
    const k = String(e.title || "").trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    const d = e.startTime && e.endTime ? toMin(e.endTime) - toMin(e.startTime) : null;
    out.push({ title: e.title, category: e.category || "", dur: d && d > 0 ? d : null, location: e.location || "" });
    if (out.length >= n) break;
  }
  return out;
}

function eventEditor(ctx, p) {
  const v = p.draft || {};
  const hq = hqOf(ctx.state);
  const isNew = !v.id || v._new;
  const rows = layoutFor("event", { ...ctx, _editing: isNew ? null : v.id });
  const row = (f) => rows.find((r) => r.f === f);
  const start = isKey(v.start) ? v.start : ctx.today;
  const s = v.startTime ? toMin(v.startTime) : 9 * 60;
  const e = v.endTime ? toMin(v.endTime) : s + 60;
  const d0 = Math.max(5, (e > s ? e : s + 60) - s);
  const cats = hq.time.categories || [];
  const curCat = v.category || "";
  const catTiles = [{ v: "", label: "None", color: "#8A91A1", ico: "calendar" }, ...cats.map((c) => { const st = catStyle(hq, c.name); return { v: c.name, label: c.name, color: st.color, ico: st.ico }; })];
  if (curCat && !catOf(hq, curCat)) catTiles.push({ v: curCat, label: curCat, color: catStyle(hq, curCat).color, ico: "tag" });
  const anchor = start < ctx.today ? start : ctx.today;
  const dates = Array.from({ length: 14 }, (_, i) => addDays(anchor, i));
  const rec = v.recur || null;
  const rf = rec?.freq === "months" ? "yearly" : rec?.freq || "";
  const calRow = row("_cal"), attRow = row("_att"), meetRow = row("_meet"), tzRow = row("tz");
  const recents = isNew ? recentTypes(ctx.state) : [];
  const title = isNew ? (v._dupOf ? "Duplicate event" : "New event") : "Edit event";
  return `<form data-form="record" data-kind="event" data-id="${esc(isNew ? "" : v.id)}" class="hq-form eve${calRow ? " has-cal" : ""}" data-freq="${esc(rf)}" data-allday="${v.allDay ? "1" : ""}" data-cal="${esc(calRow?.def || "")}">
    <header class="eve-hd"><div><div class="eyebrow">${esc(title)}</div><input class="eve-title" name="f.title" value="${esc(v.title || "")}" placeholder="What's happening?" maxlength="300" required aria-label="Title" autocomplete="off" ${isNew && !v.title ? "autofocus" : ""}></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    ${isNew && (hq.calendar.templates || []).length ? `<div class="eve-recent eve-tpls" role="group" aria-label="Templates"><span>Templates</span>${hq.calendar.templates.slice(0, 8).map((t) => `<button type="button" class="eve-rc" data-eve-recent="${esc(JSON.stringify({ title: t.title, category: t.category || "", dur: t.dur || 60, location: t.location || "" }))}" style="--ec:${esc(catStyle(hq, t.category || "").color)}">${icon(catStyle(hq, t.category || "").ico)}${esc(t.title)}</button>`).join("")}</div>` : ""}
    ${recents.length ? `<div class="eve-recent" role="group" aria-label="Use again"><span>Use again</span>${recents.map((r) => `<button type="button" class="eve-rc" data-eve-recent="${esc(JSON.stringify(r))}" style="--ec:${esc(catStyle(hq, r.category).color)}">${icon(catStyle(hq, r.category).ico)}${esc(r.title)}</button>`).join("")}</div>` : ""}
    ${isNew ? `<div class="eve-sugw" data-ix-prev="eve-sugg" aria-live="polite"></div>` : ""}
    <div class="eve-body">
      <div class="eve-main">
        <div class="kxf"><span class="kxf-l">Category</span><div class="eve-cats" role="radiogroup" aria-label="Category">${catTiles.map((o) => `<label class="eve-cat" style="--tc:${esc(o.color)}"><input type="radio" name="f.category" value="${esc(o.v)}"${o.v === curCat ? " checked" : ""}><span>${icon(o.ico)}<b title="${esc(o.label)}">${esc(o.label)}</b></span></label>`).join("")}</div></div>
        <div class="kxf"><span class="kxf-l">Date</span>
          <div class="eve-dates" role="group" aria-label="Pick a day">${dates.map((k) => { const d = parseKey(k); return `<button type="button" class="eve-d${k === start ? " on" : ""}${k === ctx.today ? " t" : ""}" data-eve-date="${k}" aria-pressed="${k === start}" aria-label="${esc(dayLabel(k, ctx.today))}"><small>${k === ctx.today ? "Today" : k === addDays(ctx.today, 1) ? "Tmrw" : WD[d.getDay()]}</small><b>${d.getDate()}</b>${d.getDate() === 1 || k === anchor ? `<em>${MO[d.getMonth()]}</em>` : ""}</button>`; }).join("")}</div>
          <div class="eve-dx"><label class="eve-in"><span>Exact date</span><input type="date" name="f.start" value="${esc(start)}" required></label>
          ${toggle({ name: "f.allDay", checked: !!v.allDay, label: "All day" })}
          <label class="eve-in eve-until"><span>Until</span><input type="date" name="f.end" value="${esc(v.end || "")}" min="${esc(start)}"></label></div>
        </div>
        <div class="eve-timed">
          <div class="kxf"><span class="kxf-l">Starts</span><div class="kx-time"><span class="kx-sv"><input type="time" name="f.startTime" value="${esc(hm(s))}" step="300" aria-label="Start time"></span>
            <span class="kx-pre">${[["08:00", "8 AM"], ["09:00", "9 AM"], ["12:00", "Noon"], ["14:00", "2 PM"], ["17:00", "5 PM"], ["19:00", "7 PM"]].map(([t, l]) => `<button type="button" class="kx-pb${t === hm(s) ? " on" : ""}" data-ix-set="${t}" data-ix-for="f.startTime">${l}</button>`).join("")}</span><span class="kx-pre eve-usual" data-ix-prev="eve-usual"></span></div></div>
          <div class="kxf"><span class="kxf-l">Duration</span><div class="kx-time"><span class="kx-pre">${DURS.map((m) => `<button type="button" class="kx-pb${m === d0 ? " on" : ""}" data-eve-dur="${m}">${m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? `${m % 60}` : ""}`}</button>`).join("")}</span>
            <span class="kx-sv sm"><input type="number" name="_dur" value="${d0}" min="5" max="1439" step="5" inputmode="numeric" aria-label="Duration in minutes"><em>min</em></span>
            <label class="eve-in eve-end"><span>Ends</span><input type="time" name="f.endTime" value="${esc(hm(s + d0))}" step="300" aria-label="End time"></label></div></div>
          <div class="eve-strip" data-eve-strip aria-label="The day">
            <div class="eve-track" data-eve-track></div>
            <div class="eve-blk" data-eve-blk tabindex="0" role="slider" aria-label="Event time: arrow keys move it 15 minutes, with Shift to change its length" aria-valuemin="0" aria-valuemax="1440"><span data-eve-blk-t></span><i class="eve-h" data-eve-h aria-hidden="true"></i></div>
          </div>
        </div>
        ${more("Place and time zone", `<label class="eve-in wide"><span>Location</span><input name="f.location" value="${esc(v.location || "")}" maxlength="300" placeholder="Address, room or link"></label>
          <label class="eve-in wide"><span>Time zone (only if it isn't yours)</span><input name="f.tz" value="${esc(v.tz || "")}" list="eve-tz" placeholder="e.g. Europe/London" autocomplete="off"></label><datalist id="eve-tz">${(tzRow?.opts || []).map((z) => `<option value="${esc(z)}">`).join("")}</datalist>`, { count: v.location ? "1" : "" })}
        ${more("Repeat", recurBuilder(rec, rf, start), { count: rf ? ruleText(rec, start) : "" })}
        ${more("Reminder", `<div class="kx-chips" role="radiogroup" aria-label="Reminder">${REMINDERS.map(([x, l]) => `<label class="kx-chip"><input type="radio" name="f.remind" value="${x}"${String(v.remind ?? "") === x ? " checked" : ""}><span>${l}</span></label>`).join("")}</div>`, { count: v.remind != null ? REMINDERS.find(([x]) => x === String(v.remind))?.[1] || "" : "" })}
        ${more("Availability", `<div class="kx-seg sm" role="radiogroup" aria-label="Status">${[["confirmed", "Confirmed"], ["tentative", "Tentative"], ["cancelled", "Cancelled"]].map(([x, l]) => `<label class="kx-sgo"><input type="radio" name="f.status" value="${x}"${(v.status || "confirmed") === x ? " checked" : ""}><span>${l}</span></label>`).join("")}</div>
          ${toggle({ name: "f.transparent", checked: !!v.transparent, label: "Show me as free", hint: "It stays on the calendar but never blocks a time." })}`, { count: v.status === "tentative" ? "Tentative" : v.transparent ? "Free" : "" })}
        ${calRow || attRow ? more(calRow ? "Calendar and guests" : "Guests", `${calRow ? `<div class="kxf"><span class="kxf-l">Save to</span><div class="kx-chips eve-calp" role="radiogroup" aria-label="Calendar">${calRow.opts.map(([k, l]) => `<label class="kx-chip"><input type="radio" name="f._cal" value="${esc(k)}"${String(k) === String(calRow.def || "") ? " checked" : ""}><span>${esc(l)}</span></label>`).join("")}</div></div>` : ""}
          ${attRow ? `<label class="eve-in wide eve-g"><span>Guests (emails, comma separated)</span><textarea name="f._att" rows="2" placeholder="name@example.com, …">${esc(attRow.def || "")}</textarea><em class="kxf-h">${esc(attRow.hint || "")}</em></label>` : ""}
          ${meetRow ? `<div class="eve-g">${toggle({ name: "f._meet", checked: false, label: "Add a Google Meet video link" })}</div>` : ""}`, { open: !!attRow?.def, count: attRow?.def ? plural(attRow.def.split(",").filter(Boolean).length, "guest") : "" }) : ""}
        ${more("Notes", `<label class="eve-in wide"><span class="sr-only">Notes</span><textarea name="f.notes" rows="3" maxlength="8000" placeholder="Agenda, what to bring, links">${esc(v.notes || "")}</textarea></label>`, { count: v.notes ? "1" : "" })}
        ${more("Privacy", toggle({ name: "f.private", checked: !!v.private, label: "Private", hint: "Kept off-site, out of search, and never named in notifications." }), { count: v.private ? "On" : "" })}
        ${!isNew && (v.links || []).length ? more("Linked records", `<ul class="eve-links">${v.links.map((l) => `<li>${icon("link")}<span>${esc(l.label || l.kind || "Record")}</span></li>`).join("")}</ul>`, { count: String(v.links.length) }) : ""}
      </div>
      <div class="eve-side" role="complementary" aria-label="Preview">${preview("event")}</div>
    </div>
    <footer>${!isNew ? `<button type="button" class="btn danger ghost" data-act="hq-del" data-kind="event" data-id="${esc(v.id)}">Delete</button><button type="button" class="btn ghost" data-act="ev-dup" data-id="${esc(v.id)}">${icon("copy")}<span>Duplicate</span></button>` : ""}
      <button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">${isNew ? "Add event" : "Save"}</button></footer>
  </form>`;
}

/** A visual repeat rule whose fields are the r.* names the record form already reads. */
function recurBuilder(rec, rf, start) {
  const iv = rec?.interval || 1;
  const wd = weekdayOf(start);
  const days = rec?.days?.length ? rec.days : rf === "weekdays" ? [1, 2, 3, 4, 5] : [wd];
  return `<div class="eve-rr">
    <div class="kx-seg sm eve-rf" role="radiogroup" aria-label="Repeats">${FREQS.map(([x, l]) => `<label class="kx-sgo"><input type="radio" name="r.freq" value="${x}"${x === rf ? " checked" : ""}><span>${l}</span></label>`).join("")}</div>
    <div class="eve-riv"><span>Every</span><span class="kx-step" data-ix="step"><button type="button" class="kx-sb" data-ix-step="-1" aria-label="Fewer">${icon("minus")}</button><span class="kx-sv sm"><input type="number" name="r.interval" value="${iv}" min="1" max="366" step="1" inputmode="numeric" aria-label="Every how many"></span><button type="button" class="kx-sb" data-ix-step="1" aria-label="More">${icon("plus")}</button></span><em data-eve-unit></em></div>
    <div class="eve-rdays" role="group" aria-label="On these days">${[1, 2, 3, 4, 5, 6, 0].map((i) => `<label class="eve-wd"><input type="checkbox" name="${["weekly", "weekdays"].includes(rf) ? "r.days" : "r.days-off"}" data-eve-wd value="${i}"${days.includes(i) ? " checked" : ""}><span>${WD[i].slice(0, 2)}</span></label>`).join("")}</div>
    <label class="eve-in eve-runtil"><span>Ends on (optional)</span><input type="date" name="r.until" value="${esc(rec?.until || "")}"></label>
    ${rec?.skip?.length ? `<input type="hidden" name="r.skip" value="${esc(rec.skip.join(","))}"><p class="kxf-h">${plural(rec.skip.length, "date")} skipped or changed on its own stay that way.</p>` : ""}
    <p class="eve-rtext" data-eve-rtext aria-live="polite"></p>
  </div>`;
}

/* ── reading the form as it is now ── */
function readForm(form) {
  const g = (n) => form.elements[n];
  const start = g("f.start")?.value || H.ctx().today;
  const allDay = !!g("f.allDay")?.checked;
  const s = toMin(g("f.startTime")?.value || "09:00");
  const d = Math.max(5, Number(g("_dur")?.value) || 60);
  const freq = form.querySelector('input[name="r.freq"]:checked')?.value || "";
  const rule = freq ? { freq, interval: Number(g("r.interval")?.value) || 1, days: [...form.querySelectorAll('input[data-eve-wd]:checked')].map((x) => Number(x.value)), until: g("r.until")?.value || undefined } : null;
  if (rule && !["weekly", "weekdays"].includes(freq)) delete rule.days;
  if (rule && freq === "weekdays" && !rule.days?.length) rule.days = [1, 2, 3, 4, 5];
  return {
    id: form.dataset.id || null, title: g("f.title")?.value.trim() || "", start, allDay, s, f: Math.min(1439, s + d), d,
    end: g("f.end")?.value || "", category: form.querySelector('input[name="f.category"]:checked')?.value || "",
    location: g("f.location")?.value.trim() || "", tz: g("f.tz")?.value.trim() || "", rule,
    status: form.querySelector('input[name="f.status"]:checked')?.value || "confirmed", transparent: !!g("f.transparent")?.checked,
    private: !!g("f.private")?.checked, remind: form.querySelector('input[name="f.remind"]:checked')?.value ?? "",
    cal: form.querySelector('input[name="f._cal"]:checked')?.value || "",
  };
}

/* ── the live preview (also keeps the strip and the visible sections in step) ── */
previews.event = (form) => {
  const st = H.state(), hq = hqOf(st), today = H.ctx().today;
  const x = readForm(form);
  syncForm(form, x);
  const style = catStyle(hq, x.category);
  const when = x.allDay ? (x.end && x.end > x.start ? `All day, until ${shortDate(x.end)}` : "All day") : `${timeText(hm(x.s))} – ${timeText(hm(x.f))} · ${durText(x.f - x.s)}`;
  const notes = [];
  // what else is on that day (the event itself, or its series, left out)
  const others = eventsOn(list(st, "event").filter((e) => e.id !== x.id && e.of !== x.id && e.status !== "cancelled"), x.start);
  if (!x.allDay) {
    const clash = others.filter((o) => !o.allDay && o.start != null && o.start < x.f && o.finish > x.s && !o.ev.transparent);
    for (const o of clash.slice(0, 3)) notes.push(["warn", "alert", `Overlaps “${o.ev.title}” (${timeText(fromMin(o.start))}–${timeText(fromMin(Math.min(1439, o.finish)))})`]);
    const w = workWin(hq, x.start);
    if (style.group === "work" && (!w || x.s < w.s || x.f > w.f)) notes.push(["info", "clock", w ? `Outside your working hours (${timeText(fromMin(w.s))}–${timeText(fromMin(w.f))})` : "On a day you don't usually work"]);
    if (x.f >= 1439 && x.s + x.d > 1439) notes.push(["info", "moon", "Runs to midnight. For longer, set an end date or make it all day."]);
  }
  const trip = list(st, "trip").find((t) => t.start && t.start <= x.start && (t.end || t.start) >= x.start && !["cancelled", "idea"].includes(t.status));
  if (trip) notes.push(["info", "plane", `During your trip: ${trip.name}`]);
  const timedOthers = others.filter((o) => !o.allDay && o.start != null).map((o) => ({ s: o.start, f: o.finish, kind: "event", rec: o.ev }));
  const sum = daySummary(timedOthers, workWin(hq, x.start), { isMeeting });
  if (!sum.empty) notes.push(["", "calendar", `Also that day: ${durText(sum.planned)} planned${sum.meetings ? `, ${plural(sum.meetings, "meeting")}` : ""}`]);
  // free times that fit (inside working hours for work, 8 AM–9 PM otherwise); planned time only
  let slots = [];
  if (!x.allDay) {
    const win = style.group === "work" && workWin(hq, x.start) ? workWin(hq, x.start) : { s: 8 * 60, f: 21 * 60 };
    const segs = dayAvailability(list(st, "event").filter((e) => e.id !== x.id && e.of !== x.id), x.start, win, { hqTime: hq.time });
    const nowMin = x.start === today ? new Date().getHours() * 60 + new Date().getMinutes() : -1;
    for (const sg of segs) {
      if (sg.state !== "free") continue;
      for (let m = Math.ceil(Math.max(sg.s, nowMin + 1) / 15) * 15; m + x.d <= sg.f && slots.length < 4; m += 60) if (m !== x.s) slots.push(m);
      if (slots.length >= 4) break;
    }
  }
  const rt = x.rule ? ruleText({ ...x.rule, days: x.rule.days?.length ? x.rule.days : undefined }, x.start) : "";
  const calName = x.cal ? form.querySelector(`input[name="f._cal"][value="${CSS.escape(x.cal)}"]`)?.closest("label")?.textContent.trim() : "";
  return `<div class="eve-card${x.status === "tentative" ? " tent" : ""}${x.status === "cancelled" ? " cx" : ""}" style="--ec:${esc(style.color)}">
      <div class="eve-cb"><span class="eve-ci">${icon(style.ico)}</span><span>${esc(style.name || "No category")}${x.status === "tentative" ? " · Tentative" : ""}${x.private ? ` · ${icon("lock")}Private` : ""}</span></div>
      <b class="eve-ct">${esc(x.title || "Untitled event")}</b>
      <span class="eve-cw">${esc(cap(relDays(x.start, today)))} · ${esc(dayLabel(x.start, today))}</span>
      <span class="eve-cw strong">${esc(when)}${x.tz ? ` <em>(${esc(x.tz.replace(/_/g, " "))})</em>` : ""}</span>
      ${rt ? `<span class="eve-cw">${icon("repeat")}${esc(rt)}${x.rule?.until ? `, until ${esc(shortDate(x.rule.until))}` : ""}</span>` : ""}
      ${x.location ? `<span class="eve-cw">${icon("pin")}${esc(x.location)}</span>` : ""}
      ${x.remind !== "" ? `<span class="eve-cw">${icon("bell")}${esc(REMINDERS.find(([r]) => r === String(x.remind))?.[1] || "")}${x.remind === "0" ? "" : " before"}</span>` : ""}
      ${calName ? `<span class="eve-cw">${icon("calendar")}${esc(calName)}</span>` : ""}
    </div>
    ${notes.length ? `<ul class="eve-notes">${notes.map(([c, i, t]) => `<li class="${c}">${icon(i)}<span>${esc(t)}</span></li>`).join("")}</ul>` : ""}
    ${slots.length ? `<div class="eve-slots"><span>Free at</span>${slots.map((m) => `<button type="button" class="kx-pb" data-eve-slot="${hm(m)}">${timeText(hm(m))}</button>`).join("")}</div>` : ""}
    ${x.cal ? `<p class="kxf-h">${icon("lock")} Saved to Google first. If anyone would be emailed, you'll see who before it's sent.</p>` : ""}`;
};

/** Keep what's shown in step with the form: sections for all-day and repeat, the end time, the strip. */
function syncForm(form, x) {
  form.dataset.allday = x.allDay ? "1" : "";
  form.dataset.freq = x.rule?.freq || "";
  form.dataset.cal = x.cal;
  const unit = form.querySelector("[data-eve-unit]");
  if (unit) { const n = x.rule?.interval || 1; unit.textContent = { daily: n === 1 ? "day" : "days", every: "days", weekly: n === 1 ? "week" : "weeks", monthly: n === 1 ? "month" : "months", yearly: n === 1 ? "year" : "years" }[x.rule?.freq] || ""; }
  const rtext = form.querySelector("[data-eve-rtext]");
  if (rtext) rtext.textContent = x.rule ? `${ruleText({ ...x.rule, days: x.rule.days?.length ? x.rule.days : undefined }, x.start)}${x.rule.until ? `, until ${shortDate(x.rule.until)}` : ""}` : "Happens once.";
  // weekdays only count for weekly rules: the boxes stay ticked but aren't sent for other rules
  const useDays = ["weekly", "weekdays"].includes(x.rule?.freq);
  for (const c of form.querySelectorAll('input[data-eve-wd]')) c.name = useDays ? "r.days" : "r.days-off";
  const until = form.elements["f.end"];
  if (until) until.min = x.start;
  for (const b of form.querySelectorAll("[data-eve-date]")) { const on = b.dataset.eveDate === x.start; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }
  for (const b of form.querySelectorAll("[data-eve-dur]")) b.classList.toggle("on", Number(b.dataset.eveDur) === x.d);
  for (const b of form.querySelectorAll('[data-ix-for="f.startTime"]')) b.classList.toggle("on", b.dataset.ixSet === hm(x.s));
  paintStrip(form, x);
}

/* ── the day strip ── */
function stripWin(hq, x) {
  const w = workWin(hq, x.start) || { s: 9 * 60, f: 17 * 60 };
  let a = Math.min(7 * 60, w.s - 60, Math.floor(x.s / 60) * 60), b = Math.max(21 * 60, w.f + 60, Math.ceil(x.f / 60) * 60);
  a = Math.max(0, a); b = Math.min(1440, b);
  return { a, b };
}
function paintStrip(form, x) {
  const strip = form.querySelector("[data-eve-strip]");
  if (!strip) return;
  const hq = hqOf(H.state());
  const { a, b } = stripWin(hq, x);
  strip.dataset.a = a; strip.dataset.b = b;
  const pct = (m) => `${((Math.max(a, Math.min(b, m)) - a) / (b - a)) * 100}%`;
  const track = strip.querySelector("[data-eve-track]");
  const key = `${x.start}|${a}|${b}|${x.id}`;
  if (track.dataset.key !== key) {
    track.dataset.key = key;
    const others = eventsOn(list(H.state(), "event").filter((e) => e.id !== x.id && e.of !== x.id && e.status !== "cancelled"), x.start).filter((o) => !o.allDay && o.start != null);
    const w = workWin(hq, x.start);
    const hours = [];
    for (let h = Math.ceil(a / 60); h * 60 <= b; h += h * 60 - a >= 0 && (b - a) > 12 * 60 ? 3 : 2) hours.push(h);
    track.innerHTML = `${w ? `<i class="eve-work" style="left:${pct(w.s)};width:calc(${pct(w.f)} - ${pct(w.s)})" title="Working hours"></i>` : ""}
      ${others.map((o) => { const c = eventStyle(hq, { ...o.ev, category: displayCategory(hq, o.ev) }).color; return `<i class="eve-busy" style="left:${pct(o.start)};width:calc(${pct(Math.min(1440, o.finish))} - ${pct(o.start)});--ec:${esc(c)}" title="${esc(`${o.ev.title} · ${timeText(fromMin(o.start))}–${timeText(fromMin(Math.min(1439, o.finish)))}`)}"></i>`; }).join("")}
      ${hours.map((h) => `<span class="eve-hr" style="left:${pct(h * 60)}">${esc(timeText(pad(h % 24) + ":00").replace(":00", ""))}</span>`).join("")}`;
  }
  const blk = strip.querySelector("[data-eve-blk]");
  blk.style.left = pct(x.s);
  blk.style.width = `calc(${pct(x.f)} - ${pct(x.s)})`;
  blk.style.setProperty("--ec", catStyle(hq, x.category).color);
  blk.classList.toggle("tiny", (x.f - x.s) / (b - a) < 0.09);
  blk.setAttribute("aria-valuenow", String(x.s));
  blk.setAttribute("aria-valuetext", `${timeText(hm(x.s))} to ${timeText(hm(x.f))}`);
  blk.querySelector("[data-eve-blk-t]").textContent = `${timeText(hm(x.s))}–${timeText(hm(x.f))}`;
}

/* ── behaviour: wired once on the document ── */
const fire = (el) => { el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
function setTimes(form, s, d) {
  s = Math.max(0, Math.min(1439 - 5, Math.round(s / 5) * 5));
  d = Math.max(5, Math.min(1439 - s, Math.round(d / 5) * 5));
  form.elements["f.startTime"].value = hm(s);
  form.elements["_dur"].value = d;
  form.elements["f.endTime"].value = hm(s + d);
  fire(form.elements["f.startTime"]);
}
if (typeof document !== "undefined" && !document.__eveWired) {
  document.__eveWired = true;
  document.addEventListener("click", (e) => {
    const form = e.target.closest?.("form.eve");
    if (!form) return;
    const dateB = e.target.closest("[data-eve-date]");
    if (dateB) { const inp = form.elements["f.start"]; inp.value = dateB.dataset.eveDate; fire(inp); return; }
    const durB = e.target.closest("[data-eve-dur]");
    if (durB) { setTimes(form, toMin(form.elements["f.startTime"].value || "09:00"), Number(durB.dataset.eveDur)); return; }
    const slot = e.target.closest("[data-eve-slot]");
    if (slot) { setTimes(form, toMin(slot.dataset.eveSlot), Number(form.elements["_dur"].value) || 60); return; }
    const rc = e.target.closest("[data-eve-recent]");
    if (rc) {
      let r = {}; try { r = JSON.parse(rc.dataset.eveRecent); } catch { /* ignore */ }
      form.elements["f.title"].value = r.title || "";
      const cat = form.querySelector(`input[name="f.category"][value="${CSS.escape(r.category || "")}"]`);
      if (cat) cat.checked = true;
      if (r.location && form.elements["f.location"] && !form.elements["f.location"].value) form.elements["f.location"].value = r.location;
      setTimes(form, toMin(form.elements["f.startTime"].value || "09:00"), r.dur || Number(form.elements["_dur"].value) || 60);
      return;
    }
    // a tap on the strip (not on the block) moves the start there, keeping the length
    const strip = e.target.closest("[data-eve-strip]");
    if (strip && !e.target.closest("[data-eve-blk]") && !strip.__dragged) {
      const r = strip.getBoundingClientRect(), a = Number(strip.dataset.a), b = Number(strip.dataset.b);
      const m = Math.round((a + ((e.clientX - r.left) / r.width) * (b - a)) / 15) * 15;
      setTimes(form, m, Number(form.elements["_dur"].value) || 60);
    }
  });
  document.addEventListener("input", (e) => {
    const form = e.target.closest?.("form.eve");
    if (!form) return;
    const n = e.target.name;
    if (n === "_dur" || n === "f.startTime") {
      const s = toMin(form.elements["f.startTime"].value || "09:00"), d = Math.max(5, Math.min(1439 - s, Number(form.elements["_dur"].value) || 60));
      form.elements["f.endTime"].value = hm(s + d);
    } else if (n === "f.endTime" && e.target.value) {
      const s = toMin(form.elements["f.startTime"].value || "09:00"), f = toMin(e.target.value);
      if (f > s) form.elements["_dur"].value = f - s;
    }
  });
  // dragging the block: move it, or stretch it from its right edge (pointer); snap to 15 minutes
  document.addEventListener("pointerdown", (e) => {
    const blk = e.target.closest?.("[data-eve-blk]");
    if (!blk || e.button !== 0) return;
    const form = blk.closest("form.eve"), strip = blk.closest("[data-eve-strip]");
    const r = strip.getBoundingClientRect(), a = Number(strip.dataset.a), b = Number(strip.dataset.b);
    const perPx = (b - a) / r.width;
    const s0 = toMin(form.elements["f.startTime"].value || "09:00"), d0 = Number(form.elements["_dur"].value) || 60;
    const resize = !!e.target.closest("[data-eve-h]");
    const x0 = e.clientX;
    let moved = false;
    blk.setPointerCapture(e.pointerId);
    e.preventDefault();
    const move = (m) => {
      const dm = Math.round(((m.clientX - x0) * perPx) / 15) * 15;
      if (!moved && Math.abs(m.clientX - x0) < 3) return;
      moved = true; blk.classList.add("drag");
      if (resize) setTimes(form, s0, Math.max(15, d0 + dm));
      else setTimes(form, Math.max(a, Math.min(b - d0, s0 + dm)), d0);
    };
    const up = () => {
      blk.removeEventListener("pointermove", move); blk.removeEventListener("pointerup", up); blk.removeEventListener("pointercancel", up);
      blk.classList.remove("drag");
      if (moved) { strip.__dragged = true; setTimeout(() => { strip.__dragged = false; }, 0); }
    };
    blk.addEventListener("pointermove", move); blk.addEventListener("pointerup", up); blk.addEventListener("pointercancel", up);
  });
  document.addEventListener("keydown", (e) => {
    const blk = e.target.closest?.("[data-eve-blk]");
    if (!blk || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const form = blk.closest("form.eve");
    const s = toMin(form.elements["f.startTime"].value || "09:00"), d = Number(form.elements["_dur"].value) || 60;
    const step = e.key === "ArrowLeft" || e.key === "ArrowDown" ? -15 : 15;
    if (e.shiftKey) setTimes(form, s, Math.max(15, d + step)); else setTimes(form, s + step, d);
  });
}

/* the record panel draws this editor for events */
const baseRecordPanel = R.panels.record;
R.panels.record = (ctx, p) => (p.rk === "event" ? eventEditor(ctx, p) : baseRecordPanel(ctx, p));

/* duplicate: a new event with the same details, on the same day; nothing is saved until you press Add */
R.acts["ev-dup"] = (el) => {
  const ev = byId(H.state(), "event", el.dataset.id);
  if (!ev) return false;
  const { id, createdAt, updatedAt, hist, gcal, etag, extId, ical, sub, feed, of, ofDate, attendees, organizer, video, link, prov, links, fromMail, prepFor, ...copy } = ev;
  H.openPanel({ kind: "record", rk: "event", draft: { ...copy, title: `${ev.title}`, _new: true, _dupOf: ev.id } });
  return false;
};

/* ── the event card: read-only first ────────────────────────────────────── */

/** The top of an event's card: colour band, icon, category, title and when. Shared with the repeating-event panel. */
export function evHead(ctx, ev, date, { eyebrow = "" } = {}) {
  const hq = hqOf(ctx.state);
  const st = eventStyle(hq, { ...ev, category: displayCategory(hq, ev) });
  const occ = eventsBetween([ev], date, date).find((o) => o.date === date);
  const when = occ && !occ.allDay ? `${timeText(fromMin(occ.start))} – ${timeText(fromMin(Math.min(1439, occ.finish)))} · ${durText(Math.min(1440, occ.finish) - occ.start)}` : occ?.multi ? `All day, until ${shortDate(occ.end)}` : "All day";
  return `<header class="evc-h" style="--ec:${esc(st.color)}">
    <span class="evc-i">${icon(st.ico)}</span>
    <div class="evc-t"><div class="eyebrow">${esc(eyebrow || [st.cat || "No category", ev.status === "tentative" ? "Tentative" : ""].filter(Boolean).join(" · "))}</div><h2>${esc(ev.title)}</h2>
      <p class="evc-w"><b>${esc(dayLabel(date, ctx.today))}</b><span>${esc(when)}</span><em>${esc(cap(relDays(date, ctx.today)))}</em></p></div>
    <button type="button" class="x" data-close aria-label="Close">×</button>
  </header>`;
}

R.panels.evcard = (ctx, p) => {
  const ev = byId(ctx.state, "event", p.id);
  if (!ev) return "";
  const hq = hqOf(ctx.state);
  const date = p.date || ev.start;
  const clash = conflictsOn(list(ctx.state, "event"), date).filter((c) => c.a.ev.id === ev.id || c.b.ev.id === ev.id).map((c) => (c.a.ev.id === ev.id ? c.b : c.a).ev.title);
  const trip = list(ctx.state, "trip").find((t) => t.start && t.start <= date && (t.end || t.start) >= date && !["cancelled", "idea"].includes(t.status));
  const rows = [
    ev.location ? ["pin", "Where", esc(ev.location)] : null,
    ev.tz ? ["clock", "Time zone", `Set in ${esc(ev.tz.replace(/_/g, " "))}, shown in your time`] : null,
    ev.recur ? ["repeat", "Repeats", esc(ruleText(ev.recur, ev.start))] : null,
    ev.remind != null ? ["bell", "Reminder", esc(REMINDERS.find(([r]) => r === String(ev.remind))?.[1] || `${ev.remind} min`) + (ev.remind ? " before" : "")] : null,
    ev.transparent ? ["sun", "Availability", "Shows you as free"] : null,
    clash.length ? ["alert", "Overlaps", `<span class="warn">${clash.map(esc).join(", ")}</span>`] : null,
    trip ? ["plane", "Trip", `<a href="#/trip?id=${encodeURIComponent(trip.id)}">${esc(trip.name)}</a>`] : null,
    ev.private ? ["lock", "Privacy", "Private: kept off-site, out of search and notifications"] : null,
    ev.extId ? ["file", "Source", `Imported from ${esc(ev.feed || "an .ics file")}: a copy; changes here don't reach the original`] : null,
  ].filter(Boolean);
  const cats = (hq.time.categories || []).slice(0, 12);
  return `<div class="qk evc">
    ${evHead(ctx, ev, date)}
    ${rows.length ? `<dl class="evc-dl">${rows.map(([i, t, d]) => `<div><dt>${icon(i)}<span>${t}</span></dt><dd>${d}</dd></div>`).join("")}</dl>` : ""}
    ${ev.notes ? `<div class="evc-notes">${esc(ev.notes)}</div>` : ""}
    <div class="evc-cats" role="group" aria-label="Change category"><span>Category</span>${cats.map((c) => { const s = catStyle(hq, c.name); const on = String(ev.category || "").toLowerCase() === c.name.toLowerCase() || ev.category === c.id; return `<button type="button" class="evc-cat${on ? " on" : ""}" style="--ec:${esc(s.color)}" data-act="evc-cat" data-id="${esc(ev.id)}" data-c="${esc(on ? "" : c.name)}" aria-pressed="${on}">${icon(s.ico)}<span>${esc(c.name)}</span></button>`; }).join("")}</div>
    <div class="formfoot"><button type="button" class="btn ghost danger" data-act="hq-del" data-kind="event" data-id="${esc(ev.id)}">Delete</button><button type="button" class="btn ghost" data-act="ev-dup" data-id="${esc(ev.id)}">${icon("copy")}<span>Duplicate</span></button><button type="button" class="btn ghost" data-act="ev-tpl" data-id="${esc(ev.id)}" title="Reuse it from the new-event editor and the Plan tray">${icon("star")}<span>Save as template</span></button><button type="button" class="btn primary" data-act="hq-edit" data-kind="event" data-id="${esc(ev.id)}">${icon("edit")}<span>Edit</span></button></div>
  </div>`;
};
R.acts["evc-cat"] = (el) => {
  const ev = byId(H.state(), "event", el.dataset.id);
  if (!ev) return false;
  patchRecord("event", ev.id, { category: el.dataset.c || undefined });
  H.refreshPanel();
  H.toast(el.dataset.c ? `Now ${el.dataset.c}` : "Category cleared");
  return false;
};

/* ── categories for events that aren't yours to edit: a local rule by name ── */
function ruleChips(ctx, ev) {
  const hq = hqOf(ctx.state);
  const words = String(ev.title || "").trim().slice(0, 60);
  if (!words) return "";
  const cur = (hq.calendar.rules || []).find((r) => r.m.toLowerCase() === words.toLowerCase());
  return `<div class="evc-cats" role="group" aria-label="Show events named like this as"><span>Show “${esc(words)}” as</span>${(hq.time.categories || []).slice(0, 12).map((c) => { const s = catStyle(hq, c.name); const on = cur?.c === c.name; return `<button type="button" class="evc-cat${on ? " on" : ""}" style="--ec:${esc(s.color)}" data-act="evc-rule" data-m="${esc(words)}" data-c="${esc(on ? "" : c.name)}" aria-pressed="${on}">${icon(s.ico)}<span>${esc(c.name)}</span></button>`; }).join("")}<em class="kxf-h">Only how it looks in Ash HQ. Nothing changes in the calendar it comes from.</em></div>`;
}
R.acts["evc-rule"] = (el) => {
  const hq = hqOf(H.state());
  const m = el.dataset.m, c = el.dataset.c;
  const rules = (hq.calendar.rules || []).filter((r) => r.m.toLowerCase() !== m.toLowerCase());
  if (c) rules.unshift({ m, c });
  saveHQ({ ...hq, calendar: { ...hq.calendar, rules: rules.slice(0, 60) } });
  setTimeout(() => H.refreshPanel(), 0);
  H.toast(c ? `Events named “${m}” show as ${c}` : "Rule removed");
  return false;
};
// Google and subscribed events: append the local rule chips to their own detail panels
for (const k of ["gcinfo", "evinfo"]) {
  const base = R.panels[k];
  if (!base) continue;
  R.panels[k] = (ctx, p) => {
    const html = base(ctx, p);
    const ev = byId(ctx.state, "event", p.id);
    if (!html || !ev || (!ev.gcal && !ev.sub && !ev.extId)) return html;
    const at = html.lastIndexOf("</div>");
    return at < 0 ? html : `${html.slice(0, at)}${ruleChips(ctx, ev)}${html.slice(at)}`;
  };
}
// the repeating-event panel gets the same coloured head as the card
{
  const base = R.panels.evinfo;
  if (base) R.panels.evinfo = (ctx, p) => {
    const html = base(ctx, p);
    const ev = byId(ctx.state, "event", p.id);
    if (!html || !ev) return html;
    return html.replace(/<dt>When<\/dt><dd>[\s\S]*?<\/dd>/, "").replace(/<header>[\s\S]*?<\/header>/, evHead(ctx, ev, p.date || ev.start, { eyebrow: ev.sub ? "Subscribed calendar" : ev.recur ? "Repeating event" : ev.of ? "Changed on its own" : "" }));
  };
}
