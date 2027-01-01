/* Ash HQ · Sprint 09: purpose-built editors for Checklists and Plans (they used the plain generic form).

   Both are lists you build a line at a time, so both use one row editor: type and press Enter to add, paste
   several lines at once, tick, reorder, remove. A plan keeps its one-per-day (or week) identity: saving a new plan
   for a date that already has one adds to that plan instead of making a second. editors.js routes "new" and
   "edit" for these kinds here. */
import { R, H, byId, list, saveRecord } from "./registry.js";
import { esc, icon, plural } from "./kit.js";
import { segmented, tiles, toggle, more } from "./ix.js";
import { addDays, weekdayOf } from "./recur.js";

const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const weekStart = (k) => addDays(k, -((weekdayOf(k) + 6) % 7)); // Monday, as Plan & review uses

/* ── the row editor ── */
const row = (it = {}) => `<li class="lxe-r">
  <label class="lxe-ck"><input type="checkbox" class="lxe-done"${it.done ? " checked" : ""}><span class="sr-only">Done</span></label>
  <input type="text" class="lxe-text" value="${esc(it.text || "")}" maxlength="300" aria-label="Item" autocomplete="off">
  <span class="lxe-tools"><button type="button" class="lxe-b" data-act="lxe-move" data-v="-1" aria-label="Move up">${icon("chevd")}</button><button type="button" class="lxe-b" data-act="lxe-move" data-v="1" aria-label="Move down">${icon("chevd")}</button><button type="button" class="lxe-b rm" data-act="lxe-rm" aria-label="Remove">${icon("x")}</button></span>
</li>`;
export function rowsEditor({ items = [], label, placeholder = "Add an item", max = 200, hint = "" }) {
  return `<div class="kxf wide lxe" data-max="${max}"><span class="kxf-l">${esc(label)}</span>
    <ol class="lxe-list">${items.map(row).join("")}</ol>
    <div class="lxe-add"><input type="text" class="lxe-new" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" maxlength="3000" autocomplete="off"><button type="button" class="btn sm" data-act="lxe-add">${icon("plus")}<span>Add</span></button></div>
    <span class="kxf-h">${esc(hint || "Press Enter to add. Paste several lines to add them all at once.")}</span>
  </div>`;
}
export const readRows = (box) => [...(box?.querySelectorAll(".lxe-r") || [])].map((r) => ({ text: clip(r.querySelector(".lxe-text").value, 300), done: r.querySelector(".lxe-done").checked })).filter((x) => x.text);
function addRows(box, lines) {
  const ol = box.querySelector(".lxe-list"), max = Number(box.dataset.max) || 200;
  let added = 0;
  for (const t of lines.map((l) => clip(l.replace(/^\s*(?:[-*•]|\[[ xX]?\]|\d+[.)])\s*/, ""), 300)).filter(Boolean)) {
    if (ol.children.length >= max) { H.toast(`A list holds up to ${max}`); break; }
    ol.insertAdjacentHTML("beforeend", row({ text: t }));
    added += 1;
  }
  update(box);
  return added;
}
function update(box) {
  const form = box.closest("form");
  const rows = readRows(box);
  const out = form?.querySelector("[data-lxe-sum]");
  if (out) out.textContent = rows.length ? `${rows.filter((r) => r.done).length} of ${plural(rows.length, "item")} done` : "Nothing on the list yet";
}
R.acts["lxe-add"] = (el) => { const box = el.closest(".lxe"), inp = box.querySelector(".lxe-new"); if (addRows(box, inp.value.split(/\n/))) inp.value = ""; inp.focus(); return false; };
R.acts["lxe-rm"] = (el) => { const box = el.closest(".lxe"); el.closest(".lxe-r").remove(); update(box); return false; };
R.acts["lxe-move"] = (el) => {
  const r = el.closest(".lxe-r"), to = Number(el.dataset.v) < 0 ? r.previousElementSibling : r.nextElementSibling;
  if (!to) return false;
  if (Number(el.dataset.v) < 0) to.before(r); else to.after(r);
  el.focus();
  return false;
};
if (typeof document !== "undefined") {
  // Enter adds (it would otherwise send the whole form); in a row it moves on to the next line
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    const t = e.target;
    if (t?.classList?.contains("lxe-new")) { e.preventDefault(); const box = t.closest(".lxe"); if (addRows(box, t.value.split(/\n/))) t.value = ""; }
    else if (t?.classList?.contains("lxe-text")) { e.preventDefault(); (t.closest(".lxe-r").nextElementSibling?.querySelector(".lxe-text") || t.closest(".lxe").querySelector(".lxe-new")).focus(); }
  });
  document.addEventListener("paste", (e) => {
    const t = e.target;
    if (!t?.classList?.contains("lxe-new")) return;
    const text = e.clipboardData?.getData("text") || "";
    if (!/\n/.test(text.trim())) return;
    e.preventDefault();
    addRows(t.closest(".lxe"), text.split(/\r?\n/));
  });
  document.addEventListener("change", (e) => { if (e.target?.classList?.contains("lxe-done")) update(e.target.closest(".lxe")); });
}

const foot = (isNew, delAct, id) => `<footer class="rse-f">${!isNew ? `<button type="button" class="btn danger ghost" data-act="${delAct}" data-id="${esc(id)}">Delete</button>` : ""}<button type="button" class="btn" data-close>Cancel</button>${isNew ? `<button type="button" class="btn" data-act="rec-next">Add and start another</button>` : ""}<button class="btn primary">${isNew ? "Add" : "Save"}</button></footer>`;

/* ── Checklist ── */
export function openChecklist(rec, isNew) {
  H.openPanel({ kind: "checkedit", draft: isNew ? { _new: true, items: [], template: false, ...rec } : structuredClone(rec), start: isNew ? rec : null });
}
R.panels.checkedit = (ctx, p) => {
  const d = p.draft, isNew = !!d._new;
  const templates = isNew ? list(ctx.state, "checklist").filter((c) => c.template && (c.items || []).length) : [];
  const done = (d.items || []).filter((x) => x.done).length;
  return `<form class="rse lxe-form" data-form="checkedit" data-id="${esc(d.id || "")}">
    <header class="rse-h"><div><div class="eyebrow">Checklist</div><h2>${isNew ? "New checklist" : esc(d.title)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <label class="kxf wide"><span class="kxf-l">Name</span><span class="kx-sv wide"><input name="title" required maxlength="200" value="${esc(d.title || "")}" placeholder="e.g. Before a trip, Weekly reset" data-focus></span></label>
    ${templates.length ? `<div class="kxf wide"><span class="kxf-l">Start from a template</span><div class="lxe-tpls">${templates.map((c) => `<button type="button" class="srcchip" data-act="ck-from" data-id="${esc(c.id)}">${icon("copy")}<span>${esc(c.title)} · ${(c.items || []).length}</span></button>`).join("")}</div></div>` : ""}
    ${rowsEditor({ items: d.items || [], label: "Items", placeholder: "Add an item" })}
    <p class="lxe-sum" data-lxe-sum aria-live="polite">${(d.items || []).length ? `${done} of ${plural(d.items.length, "item")} done` : "Nothing on the list yet"}</p>
    ${toggle({ name: "template", checked: !!d.template, label: "Keep as a template", hint: "A list you copy each time (a packing list, a weekly reset). Its own ticks stay clear." })}
    ${foot(isNew, "ck-del", d.id)}
  </form>`;
};
R.acts["ck-from"] = (el) => {
  const src = byId(H.state(), "checklist", el.dataset.id), box = el.closest("form")?.querySelector(".lxe");
  if (!src || !box) return false;
  addRows(box, (src.items || []).map((x) => x.text));
  const name = el.closest("form").elements.title;
  if (!name.value) name.value = src.title;
  H.toast(`Copied ${plural((src.items || []).length, "item")} from ${src.title}`);
  return false;
};
R.forms.checkedit = (f) => {
  const panel = H.panel(), d = panel?.draft || {};
  const { _new, ...base } = d;
  const items = readRows(f.querySelector(".lxe"));
  const template = f.elements.template.checked;
  const rec = saveRecord("checklist", { ...base, title: clip(f.elements.title.value, 200), items: template ? items.map((x) => ({ ...x, done: false })) : items, template });
  if (!rec) return;
  H.closePanel(); H.toast(_new ? "Checklist added" : "Saved");
  if (_new && f.dataset.next === "1") setTimeout(() => openChecklist(panel?.start || {}, true), 0);
};
R.acts["ck-del"] = (el) => { R.acts["hq-del"]({ dataset: { kind: "checklist", id: el.dataset.id } }); return false; };

/* ── Plan (a day's or a week's priorities, a day off, the review) ── */
const OFF = [{ v: "", label: "A normal day", ico: "calendar" }, { v: "travel", label: "Travelling", ico: "plane" }, { v: "holiday", label: "Holiday", ico: "sun" }, { v: "rest", label: "Rest", ico: "moon" }, { v: "sick", label: "Sick", ico: "pill" }, { v: "other", label: "Other", ico: "dots" }];
export function openPlan(rec, isNew) {
  const today = H.ctx().today;
  // a new plan for a date that already has one opens that one (one plan per day or week)
  if (isNew) {
    const scope = rec.scope === "week" ? "week" : "day", date = rec.date || today;
    const id = scope === "week" ? `w-${weekStart(date)}` : `d-${date}`;
    const have = byId(H.state(), "plan", id);
    if (have) return H.openPanel({ kind: "planedit", draft: structuredClone(have) });
    return H.openPanel({ kind: "planedit", draft: { _new: true, scope, date: scope === "week" ? weekStart(date) : date, priorities: [], off: "" }, start: rec });
  }
  H.openPanel({ kind: "planedit", draft: structuredClone(rec) });
}
R.panels.planedit = (ctx, p) => {
  const d = p.draft, isNew = !!d._new, week = d.scope === "week";
  const pr = (d.priorities || []).map((x) => ({ text: x.title, done: x.done }));
  const review = [d.wentWell, d.improve, d.notes].filter(Boolean).length;
  return `<form class="rse lxe-form" data-form="planedit" data-id="${esc(d.id || "")}">
    <header class="rse-h"><div><div class="eyebrow">${week ? "Week plan" : "Day plan"}</div><h2>${isNew ? "Plan a day or a week" : esc(week ? `Week of ${d.date}` : d.date)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    ${isNew ? `<div class="hf-grid">
      ${segmented({ name: "scope", value: d.scope || "day", label: "Plan", options: [["day", "A day"], ["week", "A week"]] })}
      <label class="kxf"><span class="kxf-l">Date</span><span class="kx-sv"><input type="date" name="date" value="${esc(d.date || ctx.today)}" required></span><span class="kxf-h">A week plan starts on that week's Monday.</span></label></div>`
      : `<p class="hint small">${week ? "The week starting" : "For"} ${esc(d.date)}. Plans stay one per ${week ? "week" : "day"}, so the date is fixed here.</p>`}
    ${rowsEditor({ items: pr, label: "Priorities", placeholder: "Add a priority", max: 10, hint: "Three is plenty. Press Enter to add; tick the ones you've done." })}
    <p class="lxe-sum" data-lxe-sum aria-live="polite">${pr.length ? `${pr.filter((x) => x.done).length} of ${plural(pr.length, "item")} done` : "Nothing on the list yet"}</p>
    ${!week ? `${tiles({ name: "off", value: d.off || "", label: "What kind of day", options: OFF, compact: true, cols: 3, hint: "Any choice but a normal day clears your time blocks for the day, and Planning doesn't count it as a workday." })}
      <label class="kxf wide"><span class="kxf-l">Note about the day (optional)</span><span class="kx-sv wide"><input name="offNote" maxlength="200" value="${esc(d.offNote || "")}"></span></label>` : ""}
    ${more("Review", `<label class="kxf wide"><span class="kxf-l">What went well</span><textarea name="wentWell" rows="3" maxlength="4000">${esc(d.wentWell || "")}</textarea></label>
      <label class="kxf wide"><span class="kxf-l">What to do differently</span><textarea name="improve" rows="3" maxlength="4000">${esc(d.improve || "")}</textarea></label>
      <label class="kxf wide"><span class="kxf-l">Notes</span><textarea name="notes" rows="3" maxlength="8000">${esc(d.notes || "")}</textarea></label>`, { count: review ? `${review} filled` : "" })}
    ${foot(isNew, "plan-del", d.id)}
  </form>`;
};
R.forms.planedit = (f) => {
  const panel = H.panel(), d = panel?.draft || {};
  const { _new, ...base } = d;
  const scope = _new ? (f.querySelector('input[name="scope"]:checked')?.value === "week" ? "week" : "day") : d.scope || "day";
  let date = _new ? f.elements.date.value : d.date;
  if (!date) return;
  if (scope === "week") date = weekStart(date);
  const id = _new ? `${scope === "week" ? "w" : "d"}-${date}` : d.id;
  const rows = readRows(f.querySelector(".lxe"));
  const old = _new ? byId(H.state(), "plan", id) : null; // saved meanwhile (or from another tab): add to it
  const prevPr = [...(old?.priorities || []), ...(base.priorities || [])];
  const priorities = rows.slice(0, 10).map((r) => ({ ...(prevPr.find((x) => x.title === r.text) || {}), title: r.text, done: r.done }));
  if (old) for (const x of old.priorities || []) if (!priorities.some((y) => y.title === x.title) && priorities.length < 10) priorities.push(x);
  const val = (n) => (f.elements[n] ? f.elements[n].value.trim() : undefined);
  const rec = saveRecord("plan", {
    ...(old || {}), ...base, id, date, scope, priorities,
    ...(scope === "day" ? { off: f.querySelector('input[name="off"]:checked')?.value || "", offNote: val("offNote") || undefined } : {}),
    wentWell: val("wentWell") || undefined, improve: val("improve") || undefined, notes: val("notes") || undefined,
  });
  if (!rec) return;
  H.closePanel(); H.toast(old ? "Added to that plan" : _new ? "Plan added" : "Saved");
  if (_new && f.dataset.next === "1") setTimeout(() => openPlan({ scope, date: addDays(date, scope === "week" ? 7 : 1) }, true), 0);
};
R.acts["plan-del"] = (el) => { R.acts["hq-del"]({ dataset: { kind: "plan", id: el.dataset.id } }); return false; };
