/* ──────────────────────────────────────────────────────────────────────────
   Sprint 08: the calendar, further.

   - Plan (week, 3 days, day): a tray of tasks to schedule and your event
     templates beside the grid. Drag one onto a time (desktop), or tap it and
     then tap a time (phones). A task gets a time block; a template becomes a
     new event in Ash HQ (never in Google unless you open it and choose).
     Each drop can be undone.
   - Templates: save one from any event's card; use it from the new-event
     editor or the Plan tray.
   - The new-event editor suggests a category as you type (your rules, your
     past events, then common words; always with why) and offers the times you
     usually use for that category.
   - Phones: swipe sideways on the day, 3-day or agenda view to move on.
   ────────────────────────────────────────────────────────────────────────── */
import { R, H, list, byId, saveRecord, deleteRecord, saveHQ } from "./registry.js";
import { hqOf } from "./records.js";
import { esc, icon, timeText, dur, plural, shortDate } from "./kit.js";
import { previews } from "./ix.js";
import { suggestCategory, usualTimes, catStyle } from "./calstyle.js";
import { fromMin, toMin, addDays } from "./recur.js";

const SNAP = 15;
const phone = () => matchMedia("(max-width: 860px)").matches;

/* ── the Plan tray ── */
function planItems(ctx) {
  const st = ctx.state, k = ctx.today, hq = hqOf(st);
  const pr = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };
  const tasks = list(st, "task").filter((t) => t.status === "open" && t.type !== "idea" && !t.scheduledFor && (!t.due || t.due <= addDays(k, 21)))
    .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999") || (pr[a.priority] ?? 4) - (pr[b.priority] ?? 4)).slice(0, 24);
  return { tasks, tpls: hq.calendar.templates || [] };
}
R.calPlanTray = (ctx) => {
  const { tasks, tpls } = planItems(ctx), hq = hqOf(ctx.state), pick = H.ui.planPick;
  const it = (type, id, title, sub, minutes, color, ico) => `<button type="button" class="plan-it${pick?.type === type && pick?.id === id ? " on" : ""}" data-plan="${type}" data-id="${esc(id)}" data-min="${minutes}" style="--ec:${esc(color)}" aria-pressed="${pick?.type === type && pick?.id === id}">${icon(ico)}<span><b>${esc(title)}</b><small>${esc(sub)}</small></span><em>${esc(dur(minutes))}</em></button>`;
  return `<div class="plan-tray" role="complementary" aria-label="Things to schedule">
    <p class="plan-h">${phone() ? "Tap one, then tap a time." : "Drag onto a time, or click one and then a time."}${pick ? ` <button type="button" class="linkbtn" data-act="plan-cancel">Cancel</button>` : ""}</p>
    <span class="plan-l">Tasks to schedule${tasks.length ? ` · ${tasks.length}` : ""}</span>
    ${tasks.length ? `<div class="plan-list">${tasks.map((t) => it("task", t.id, t.title, t.due ? `due ${shortDate(t.due)}` : "no date", t.estimateMin || 30, "var(--a-time)", "tasks")).join("")}</div>` : `<p class="hint small">No open tasks without a time.</p>`}
    <span class="plan-l">Templates${tpls.length ? ` · ${tpls.length}` : ""}</span>
    ${tpls.length ? `<div class="plan-list">${tpls.map((t) => { const cs = catStyle(hq, t.category || ""); return it("tpl", t.id, t.title, t.category || "Event", t.dur || 60, cs.color, cs.ico); }).join("")}</div>` : `<p class="hint small">Save a template from any event's card (Save as template).</p>`}
  </div>`;
};
/** Put a picked task or template at a day and minute. */
R.planDrop = (day, minute, pick = H.ui.planPick) => {
  if (!pick) return false;
  H.ui.planPick = null;
  const st = H.state(), m = Math.max(0, Math.min(1439 - 5, Math.round(minute / SNAP) * SNAP));
  if (pick.type === "task") {
    const t = byId(st, "task", pick.id); if (!t) return false;
    const before = { ...t };
    saveRecord("task", { ...t, scheduledFor: `${day}T${fromMin(m)}`, scheduledMin: t.scheduledMin || t.estimateMin || 30 }, { silent: true });
    H.toast(`Scheduled ${shortDate(day)} at ${timeText(fromMin(m))}`, { label: "Undo", run: () => saveRecord("task", before, { silent: true }) });
  } else {
    const tp = (hqOf(st).calendar.templates || []).find((x) => x.id === pick.id); if (!tp) return false;
    const rec = saveRecord("event", { title: tp.title, category: tp.category, location: tp.location, notes: tp.notes, start: day, startTime: fromMin(m), endTime: fromMin(Math.min(1439, m + (tp.dur || 60))) }, { silent: true });
    if (rec) H.toast(`Added ${tp.title} · ${shortDate(day)} ${timeText(fromMin(m))}`, { label: "Undo", run: () => deleteRecord("event", rec.id) });
  }
  H.render();
  return true;
};
R.acts["plan-cancel"] = () => { H.ui.planPick = null; H.render(); return false; };

/** Where a point falls on the grid: { day, minute } or null. */
function slotAt(x, y) {
  const col = document.elementFromPoint(x, y)?.closest?.(".cw-col");
  if (!col) return null;
  const wk = col.closest(".cal-wk"), hour = parseFloat(getComputedStyle(wk).getPropertyValue("--hour")) || 48, from = Number(wk.dataset.from || 0);
  const r = col.getBoundingClientRect();
  return { col, day: col.dataset.day, minute: from + Math.floor((((y - r.top) / hour) * 60) / SNAP) * SNAP };
}
function mountPlan(view) {
  const tray = view.querySelector(".plan-tray");
  if (!tray) return;
  tray.addEventListener("click", (e) => {
    const b = e.target.closest(".plan-it");
    if (!b || b.__dragged) return;
    const same = H.ui.planPick?.type === b.dataset.plan && H.ui.planPick?.id === b.dataset.id;
    H.ui.planPick = same ? null : { type: b.dataset.plan, id: b.dataset.id, min: Number(b.dataset.min) };
    H.render();
  });
  if (phone()) return; // phones: tap, then tap a time (the grid's own tap calls R.planDrop)
  tray.addEventListener("pointerdown", (e) => {
    const b = e.target.closest(".plan-it");
    if (!b || e.button !== 0) return;
    const x0 = e.clientX, y0 = e.clientY;
    let ghost = null, drop = null, last = null;
    const move = (ev) => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        ghost = b.cloneNode(true); ghost.classList.add("plan-ghost"); ghost.style.width = `${b.offsetWidth}px`; document.body.appendChild(ghost);
        b.classList.add("lifted"); document.body.classList.add("plan-dragging");
      }
      ghost.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY + 8}px)`;
      const s = slotAt(ev.clientX, ev.clientY);
      last = s;
      if (!s) { drop?.remove(); drop = null; return; }
      if (!drop || drop.parentElement !== s.col) { drop?.remove(); drop = document.createElement("div"); drop.className = "plan-drop"; s.col.appendChild(drop); }
      const wk = s.col.closest(".cal-wk"), hour = parseFloat(getComputedStyle(wk).getPropertyValue("--hour")) || 48, from = Number(wk.dataset.from || 0);
      drop.style.top = `${((s.minute - from) / 60) * hour}px`; drop.style.height = `${(Number(b.dataset.min) / 60) * hour}px`;
      drop.textContent = timeText(fromMin(s.minute));
    };
    const up = () => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
      document.body.classList.remove("plan-dragging"); b.classList.remove("lifted");
      drop?.remove(); ghost?.remove();
      if (ghost) { b.__dragged = true; setTimeout(() => { b.__dragged = false; }, 50); }
      if (ghost && last) R.planDrop(last.day, last.minute, { type: b.dataset.plan, id: b.dataset.id });
    };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  });
}

/* ── phones: swipe sideways to move a day (or three) ── */
function mountSwipe(view, ctx) {
  const v = ctx.params?.v || "";
  const target = view.querySelector(".cal-dayw") || view.querySelector(".cal-wk") || view.querySelector(".ca-list, .cal-agenda");
  if (!target || !phone() || !["day", "3day", "agenda", ""].includes(v) || ctx.params?.plan) return;
  let t0 = null;
  target.addEventListener("touchstart", (e) => { if (e.touches.length === 1) t0 = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() }; }, { passive: true });
  target.addEventListener("touchend", (e) => {
    if (!t0) return;
    const t = e.changedTouches[0], dx = t.clientX - t0.x, dy = t.clientY - t0.y, ms = Date.now() - t0.t;
    t0 = null;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2 || ms > 700) return;
    const btn = view.querySelector(`.cal-nav [data-act="cal-go"][aria-label="${dx < 0 ? "Next" : "Previous"}"]`);
    if (!btn) return;
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) target.animate([{ transform: "none", opacity: 1 }, { transform: `translateX(${dx < 0 ? -24 : 24}px)`, opacity: 0.4 }], { duration: 140, easing: "ease-out" });
    setTimeout(() => btn.click(), 120);
  }, { passive: true });
}
const baseMount = R.pages.calendar.mount;
R.pages.calendar.mount = (view, ctx) => { baseMount?.(view, ctx); mountPlan(view); mountSwipe(view, ctx); };

/* ── templates: save from an event's card, remove from View options ── */
R.acts["ev-tpl"] = (el) => {
  const ev = byId(H.state(), "event", el.dataset.id);
  if (!ev) return false;
  const hq = hqOf(H.state());
  const d = ev.startTime && ev.endTime ? toMin(ev.endTime) - toMin(ev.startTime) : 60;
  const tpl = { id: `tp${Date.now().toString(36)}`, title: ev.title, category: ev.category || undefined, dur: d > 0 ? d : 60, location: ev.location || undefined };
  const rest = (hq.calendar.templates || []).filter((t) => t.title.toLowerCase() !== ev.title.toLowerCase());
  saveHQ({ ...hq, calendar: { ...hq.calendar, templates: [tpl, ...rest].slice(0, 30) } });
  H.toast(`Saved “${ev.title}” as a template`);
  return false;
};
R.acts["tpl-del"] = (el) => { const hq = hqOf(H.state()); saveHQ({ ...hq, calendar: { ...hq.calendar, templates: (hq.calendar.templates || []).filter((t) => t.id !== el.dataset.id) } }); return false; };
R.forms["cal-specular"] = (f) => {
  const hq = hqOf(H.state());
  const keywords = f.elements.kw.value.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 20);
  const categories = [...f.querySelectorAll('input[name="cat"]:checked')].map((x) => x.value);
  saveHQ({ ...hq, calendar: { ...hq.calendar, specular: { ...(hq.calendar.specular || {}), keywords, categories } } });
  H.toast(keywords.length || categories.length ? "Saved: Specular commitments are marked" : "Saved: nothing is marked as Specular");
};
/** View options: templates you saved and what counts as Specular. */
R.calOptionsExtra = (ctx) => {
  const hq = hqOf(ctx.state), cal = hq.calendar, sp = cal.specular || {};
  const cats = (hq.time.categories || []).map((c) => c.name);
  return `<span class="hs-l">Specular commitments</span>
    <form class="cal-spf" data-form="cal-specular"><input name="kw" value="${esc((sp.keywords || []).join(", "))}" placeholder="Words in a title, e.g. Specular, client" aria-label="Words that mark a Specular commitment">
      <div class="kx-chips">${cats.map((c) => `<label class="kx-chip"><input type="checkbox" name="cat" value="${esc(c)}"${(sp.categories || []).includes(c) ? " checked" : ""}><span>${esc(c)}</span></label>`).join("")}</div>
      <button class="btn sm">Save</button></form>
    <p class="hint small">Marks them with a briefcase and adds a Specular view. Nothing is copied to or from Specular HQ.</p>
    <span class="hs-l">Event templates</span>
    ${(cal.templates || []).length ? `<ul class="cal-tpls">${cal.templates.map((t) => `<li><span>${esc(t.title)}</span><em>${esc(t.category || "")} · ${esc(dur(t.dur || 60))}</em><button type="button" class="nav" data-act="tpl-del" data-id="${esc(t.id)}" aria-label="Remove ${esc(t.title)}">${icon("x")}</button></li>`).join("")}</ul>` : `<p class="hint small">None yet: open any event and choose Save as template.</p>`}`;
};

/* ── the new-event editor: a category suggestion as you type, and your usual times ── */
previews["eve-sugg"] = (form) => {
  if (form.querySelector('input[name="f.category"]:checked')?.value) return "";
  const st = H.state(), s = suggestCategory(form.elements["f.title"]?.value || "", { hq: hqOf(st), events: list(st, "event") });
  if (!s) return "";
  const cs = catStyle(hqOf(st), s.cat);
  return `<button type="button" class="eve-sg" data-eve-cat="${esc(s.cat)}" style="--ec:${esc(cs.color)}">${icon(cs.ico)}<span>Looks like <b>${esc(s.cat)}</b> <em>(${esc(s.why)})</em></span><span class="eve-sg-u">Use it</span></button>`;
};
previews["eve-usual"] = (form) => {
  const cat = form.querySelector('input[name="f.category"]:checked')?.value;
  if (!cat) return "";
  const st = H.state(), ts = usualTimes(cat, list(st, "event"), { today: H.ctx().today });
  if (!ts.length) return "";
  const cur = form.elements["f.startTime"]?.value;
  return `<span class="eve-us-l">Usually</span>${ts.map((t) => `<button type="button" class="kx-pb usual${t === cur ? " on" : ""}" data-ix-set="${esc(t)}" data-ix-for="f.startTime">${esc(timeText(t))}</button>`).join("")}`;
};
// pointerdown (and no blur): leaving the title box would repaint the suggestion and swallow a click; click covers the keyboard
function useSuggestion(e) {
  const b = e.target.closest?.("[data-eve-cat]");
  if (!b) return;
  if (e.type === "pointerdown") e.preventDefault();
  const r = b.closest("form")?.querySelector(`input[name="f.category"][value="${CSS.escape(b.dataset.eveCat)}"]`);
  if (r && !r.checked) { r.checked = true; r.dispatchEvent(new Event("change", { bubbles: true })); r.closest("label")?.scrollIntoView({ block: "nearest" }); }
}
document.addEventListener("pointerdown", useSuggestion);
document.addEventListener("click", useSuggestion);
