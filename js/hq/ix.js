/* ──────────────────────────────────────────────────────────────────────────
   The interaction kit (Sprint 07, milestones 39 and 45): purpose-built
   controls for entering things, used by every new editor.

   Rules every control here keeps:
     - exact entry is always there: a slider or stepper has a number box
       beside it, a time preset has a time box, a split has amount boxes;
     - it's a real form control underneath (radio, checkbox, number, date),
       so keyboard, screen readers and readRecordForm work unchanged;
     - touch targets are at least 40px, inputs are 16px on phones;
     - motion is small and goes through the tokens, and stops with reduced
       motion (css/os.css).

   Each function returns HTML. Behaviour is wired once, by delegation on the
   document (see the bottom of this file), so a control works in a page, a
   panel or a sheet without mounting anything.
   ────────────────────────────────────────────────────────────────────────── */
import { esc } from "../charts.js";
import { icon } from "./icons.js";
import { shares, toMinor, fromMinor, fmt } from "./money.js";

const attrs = (o = {}) => Object.entries(o).filter(([, v]) => v != null && v !== false).map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${esc(v)}"`)).join("");
let uid = 0;
const nid = (p = "ix") => `${p}${(uid = (uid + 1) % 1e6).toString(36)}`;
const field = (label, inner, { cls = "", hint = "", id = "" } = {}) =>
  `<div class="kxf ${cls}"${id ? ` id="${id}"` : ""}>${label ? `<span class="kxf-l">${esc(label)}</span>` : ""}${inner}${hint ? `<em class="kxf-h">${hint}</em>` : ""}</div>`;

/* ── numbers ── */
/** − [ exact number ] +  with an optional unit. Holding a button repeats. */
export function stepper({ name, value = "", min = 0, max = 9999, step = 1, unit = "", label = "", hint = "", big = false, required = false }) {
  return field(label, `<span class="kx-step${big ? " big" : ""}" data-ix="step">
    <button type="button" class="kx-sb" data-ix-step="-1" aria-label="Less">${icon("minus")}</button>
    <span class="kx-sv"><input type="number" name="${esc(name)}" value="${esc(value)}" min="${min}" max="${max}" step="${step}" inputmode="decimal"${required ? " required" : ""} aria-label="${esc(label || name)}">${unit ? `<em>${esc(unit)}</em>` : ""}</span>
    <button type="button" class="kx-sb" data-ix-step="1" aria-label="More">${icon("plus")}</button>
  </span>`, { hint });
}
/** A slider for getting close fast, with the exact number box beside it. */
export function slider({ name, value = 0, min = 0, max = 100, step = 1, unit = "", label = "", hint = "", marks = [] }) {
  const v = value === "" || value == null ? min : value;
  return field(label, `<span class="kx-slide" data-ix="slide" style="--p:${pctOf(v, min, max)}%">
    <input type="range" min="${min}" max="${max}" step="${step}" value="${esc(v)}" data-ix-range aria-label="${esc(label || name)} slider" tabindex="-1">
    <span class="kx-sv sm"><input type="number" name="${esc(name)}" value="${esc(value)}" min="${min}" max="${max}" step="any" inputmode="decimal" aria-label="${esc(label || name)}">${unit ? `<em>${esc(unit)}</em>` : ""}</span>
    ${marks.length ? `<span class="kx-marks">${marks.map(([m, l]) => `<button type="button" data-ix-mark="${m}" style="--m:${pctOf(m, min, max)}%">${esc(l)}</button>`).join("")}</span>` : ""}
  </span>`, { hint });
}
const pctOf = (v, a, b) => Math.max(0, Math.min(100, ((Number(v) - a) / (b - a || 1)) * 100));

/* ── choosing ── */
/** A segmented control (radios). options: [[value, label, icon?]] */
export function segmented({ name, value, options, label = "", hint = "", size = "" }) {
  const id = nid("sg");
  return field(label, `<div class="kx-seg ${size}" role="radiogroup"${label ? ` aria-label="${esc(label)}"` : ""}>${options.map(([v, l, ico]) =>
    `<label class="kx-sgo"><input type="radio" name="${esc(name)}" value="${esc(v)}"${String(v) === String(value ?? "") ? " checked" : ""} id="${id}-${esc(v)}"><span>${ico ? icon(ico) : ""}${esc(l)}</span></label>`).join("")}</div>`, { hint });
}
/** Big colourful tiles for a category or a type. options: [{ v, label, ico, color, sub }]. multi: checkboxes. */
export function tiles({ name, value, options, label = "", hint = "", multi = false, cols = 0, compact = false }) {
  const on = new Set((Array.isArray(value) ? value : [value]).filter((x) => x != null).map(String));
  return field(label, `<div class="kx-tiles${compact ? " compact" : ""}" role="${multi ? "group" : "radiogroup"}"${label ? ` aria-label="${esc(label)}"` : ""}${cols ? ` style="--cols:${cols}"` : ""}>${options.map((o) =>
    `<label class="kx-tile" style="${o.color ? `--tc:${o.color}` : ""}"><input type="${multi ? "checkbox" : "radio"}" name="${esc(name)}" value="${esc(o.v)}"${on.has(String(o.v)) ? " checked" : ""}${multi ? " data-multi" : ""}><span class="kx-tb">${o.ico ? icon(o.ico) : ""}<b>${esc(o.label)}</b>${o.sub ? `<small>${esc(o.sub)}</small>` : ""}</span></label>`).join("")}</div>`, { hint });
}
/** Chips: several (or one) of a list. options: [[value, label]] */
export function chips({ name, value, options, label = "", hint = "", multi = true, add = "" }) {
  const on = new Set((Array.isArray(value) ? value : [value]).filter((x) => x != null).map(String));
  return field(label, `<div class="kx-chips" role="${multi ? "group" : "radiogroup"}"${label ? ` aria-label="${esc(label)}"` : ""}>${options.map(([v, l]) =>
    `<label class="kx-chip"><input type="${multi ? "checkbox" : "radio"}" name="${esc(name)}" value="${esc(v)}"${on.has(String(v)) ? " checked" : ""}${multi ? " data-multi" : ""}><span>${esc(l)}</span></label>`).join("")}${add}</div>`, { hint });
}
/** People as avatars to tick. people: [{ id, name }]; "me" first when withMe. Stored as ids. */
export function people({ name, value = [], list = [], label = "", hint = "", withMe = true, empty = "" }) {
  const on = new Set((Array.isArray(value) ? value : []).map(String));
  const all = [...(withMe ? [{ id: "me", name: "Me" }] : []), ...list];
  if (!all.length) return field(label, `<p class="kxf-h">${esc(empty || "Add people on the People page to choose them here.")}</p>`);
  return field(label, `<div class="kx-people" role="group"${label ? ` aria-label="${esc(label)}"` : ""}>${all.map((p) =>
    `<label class="kx-pp"><input type="checkbox" name="${esc(name)}" value="${esc(p.id)}" data-multi${on.has(String(p.id)) ? " checked" : ""}><span class="kx-av" style="--h:${hue(p.id)}">${esc(initials(p.name))}</span><b>${esc(p.name)}</b></label>`).join("")}</div>`, { hint });
}
export const initials = (n) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
export const hue = (id) => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
export const avatar = (p, size = "") => `<span class="kx-av ${size}" style="--h:${hue(p?.id || p?.name)}" title="${esc(p?.name || "")}">${esc(initials(p?.name))}</span>`;
/** An on/off switch (a checkbox with role="switch"). */
export function toggle({ name, checked = false, label, hint = "" }) {
  return `<label class="kx-tog"><input type="checkbox" role="switch" name="${esc(name)}"${checked ? " checked" : ""}><i aria-hidden="true"></i><span><b>${esc(label)}</b>${hint ? `<small>${hint}</small>` : ""}</span></label>`;
}
/** Stars (radios), 0 = not rated. */
export function rating({ name, value = 0, max = 5, label = "" }) {
  return field(label, `<div class="kx-rate" role="radiogroup"${label ? ` aria-label="${esc(label)}"` : ""}>
    <label class="kx-r0"><input type="radio" name="${esc(name)}" value=""${!value ? " checked" : ""}><span>None</span></label>
    ${Array.from({ length: max }, (_, i) => i + 1).map((n) => `<label><input type="radio" name="${esc(name)}" value="${n}"${Number(value) === n ? " checked" : ""} aria-label="${n} of ${max}"><span>${icon("star")}</span></label>`).join("")}
  </div>`);
}
/** Low / normal / high, coloured, with words (colour is never the only cue). */
export const priority = ({ name, value = "normal", label = "Priority", values = ["low", "normal", "high"] }) =>
  segmented({ name, value, label, options: values.map((v) => [v, v[0].toUpperCase() + v.slice(1)]), size: `kx-prio` });

/* ── time ── */
/** A time box with quick presets. */
export function timePick({ name, value = "", label = "Time", presets = [["09:00", "9 AM"], ["12:00", "Noon"], ["15:00", "3 PM"], ["18:00", "6 PM"], ["20:00", "8 PM"]], hint = "" }) {
  return field(label, `<div class="kx-time"><span class="kx-sv"><input type="time" name="${esc(name)}" value="${esc(value)}"></span>
    <span class="kx-pre">${presets.map(([v, l]) => `<button type="button" class="kx-pb${v === value ? " on" : ""}" data-ix-set="${esc(v)}" data-ix-for="${esc(name)}">${esc(l)}</button>`).join("")}</span></div>`, { hint });
}
/** Minutes, with presets and an exact box. */
export function durationPick({ name, value = 60, label = "Duration", presets = [15, 30, 45, 60, 90, 120, 180] }) {
  const t = (m) => (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`);
  return field(label, `<div class="kx-time"><span class="kx-pre">${presets.map((m) => `<button type="button" class="kx-pb${Number(value) === m ? " on" : ""}" data-ix-set="${m}" data-ix-for="${esc(name)}">${t(m)}</button>`).join("")}</span>
    <span class="kx-sv sm"><input type="number" name="${esc(name)}" value="${esc(value)}" min="0" max="10080" step="5" inputmode="numeric" aria-label="Minutes"><em>min</em></span></div>`);
}
/**
 * A month calendar to pick a date range (or one date): two date boxes stay underneath for exact entry.
 * names: [startName, endName]; end may be omitted for a single date.
 */
export function dateRange({ start = "", end = "", names = ["f.start", "f.end"], label = "Dates", today, single = false, hint = "" }) {
  const anchor = (start || today || new Date().toISOString().slice(0, 10)).slice(0, 7);
  return field(label, `<div class="kx-cal" data-ix="cal" data-month="${anchor}" data-today="${esc(today || "")}"${single ? " data-single" : ""}>
    <div class="kx-cal-grid">${calGrid(anchor, start, single ? start : end, today)}</div>
    <div class="kx-cal-in">
      <label><span>${single ? "Date" : "From"}</span><input type="date" name="${esc(names[0])}" value="${esc(start)}" data-ix-cal="a"></label>
      ${single ? "" : `<label><span>To</span><input type="date" name="${esc(names[1])}" value="${esc(end)}" data-ix-cal="b"></label>`}
      <output class="kx-cal-n" data-ix-cal-n>${single ? "" : nightsText(start, end)}</output>
    </div>
  </div>`, { hint });
}
const MO = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function nightsText(a, b) {
  if (!a || !b || b < a) return "";
  const n = Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
  return `${n + 1} day${n ? "s" : ""} · ${n} night${n === 1 ? "" : "s"}`;
}
function calGrid(ym, a, b, today) {
  const [y, m] = ym.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(`<span></span>`);
  for (let d = 1; d <= days; d++) {
    const k = `${ym}-${String(d).padStart(2, "0")}`;
    const cls = [k === a ? "a" : "", k === b ? "b" : "", a && b && k > a && k < b ? "in" : "", k === today ? "t" : ""].filter(Boolean).join(" ");
    cells.push(`<button type="button" data-ix-day="${k}" class="${cls}" aria-pressed="${k === a || k === b}" aria-label="${MO[m - 1]} ${d}">${d}</button>`);
  }
  const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7), next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
  return `<div class="kx-cal-h"><button type="button" data-ix-mon="${prev}" aria-label="Previous month">${icon("chevl")}</button><b>${MO[m - 1]} ${y}</b><button type="button" data-ix-mon="${next}" aria-label="Next month">${icon("chevr")}</button></div>
    <div class="kx-cal-w">${["M", "T", "W", "T", "F", "S", "S"].map((d) => `<span>${d}</span>`).join("")}</div>
    <div class="kx-cal-d">${cells.join("")}</div>`;
}

/* ── money ── */
/**
 * A split editor for one amount: who it's for and how it divides. Equal, by percent (slider + exact) or by exact
 * amounts; the line underneath says whether it adds up, to the cent. Writes the split as JSON into `name`.
 * people: [{ id, name }] including "me". totalFrom: the name of the input holding the total.
 */
export function splitEditor({ name = "f.split", split = {}, people: ppl = [], currency = "USD", total = null, totalFrom = "f.actual", label = "How it splits", payerName = "f.paidBy", paidBy = "me" }) {
  const mode = split.mode || (split.among?.length ? "equal" : "payer");
  const among = new Set(split.among || ppl.map((p) => p.id));
  const row = (p) => `<div class="kx-spr" data-pid="${esc(p.id)}">
    <label class="kx-spw"><input type="checkbox" data-ix-sp-in${among.has(p.id) ? " checked" : ""} aria-label="Include ${esc(p.name)}">${avatar(p, "sm")}<b>${esc(p.name)}</b></label>
    <span class="kx-sp-pct"><input type="range" min="0" max="100" step="1" value="${esc(split.percents?.[p.id] ?? "")}" data-ix-sp-r tabindex="-1" aria-hidden="true"><span class="kx-sv xs"><input type="number" min="0" max="100" step="any" value="${esc(split.percents?.[p.id] ?? "")}" data-ix-sp-p aria-label="${esc(p.name)} percent"><em>%</em></span></span>
    <span class="kx-sp-amt"><span class="kx-sv xs"><input type="number" step="any" value="${esc(split.amounts?.[p.id] ?? "")}" data-ix-sp-a aria-label="${esc(p.name)} amount" inputmode="decimal"><em>${esc(currency)}</em></span></span>
    <output class="kx-sp-o" data-ix-sp-o></output>
  </div>`;
  return field(label, `<div class="kx-split" data-ix="split" data-mode="${esc(mode)}" data-cur="${esc(currency)}" data-total-from="${esc(totalFrom)}"${total != null ? ` data-total="${esc(total)}"` : ""}>
    <div class="kx-seg sm" role="radiogroup" aria-label="Split">${[["payer", "One person"], ["equal", "Equally"], ["percent", "By %"], ["fixed", "Exact amounts"]].map(([v, l]) =>
      `<label class="kx-sgo"><input type="radio" name="kx-split-mode-${esc(name)}" value="${v}" data-ix-sp-mode${mode === v ? " checked" : ""}><span>${l}</span></label>`).join("")}</div>
    <div class="kx-payer"><span>Paid by</span><select name="${esc(payerName)}" data-ix-sp-payer>${ppl.map((p) => `<option value="${esc(p.id)}"${p.id === paidBy ? " selected" : ""}>${esc(p.name)}</option>`).join("")}</select></div>
    <div class="kx-sprs">${ppl.map(row).join("")}</div>
    <div class="kx-sp-bar" data-ix-sp-bar aria-hidden="true"></div>
    <output class="kx-sp-sum" data-ix-sp-sum role="status"></output>
    <input type="hidden" name="${esc(name)}" value="${esc(JSON.stringify(split || {}))}" data-json>
  </div>`);
}
/** Read a split editor: → { split, result } (result from money.shares, with ok/why). */
export function readSplit(box) {
  const mode = box.querySelector("[data-ix-sp-mode]:checked")?.value || "payer";
  const payer = box.querySelector("[data-ix-sp-payer]")?.value || "me";
  const rows = [...box.querySelectorAll(".kx-spr")];
  const among = rows.filter((r) => r.querySelector("[data-ix-sp-in]")?.checked).map((r) => r.dataset.pid);
  const percents = {}, amounts = {};
  for (const r of rows) {
    const p = r.querySelector("[data-ix-sp-p]")?.value, a = r.querySelector("[data-ix-sp-a]")?.value;
    if (p !== "" && p != null && among.includes(r.dataset.pid)) percents[r.dataset.pid] = Number(p);
    if (a !== "" && a != null && among.includes(r.dataset.pid)) amounts[r.dataset.pid] = Number(a);
  }
  const split = mode === "payer" ? { mode, among: [payer] } : { mode, among, ...(mode === "percent" ? { percents } : {}), ...(mode === "fixed" ? { amounts } : {}) };
  const form = box.closest("form");
  const tf = box.dataset.totalFrom && form?.elements?.[box.dataset.totalFrom];
  const total = tf && tf.value !== "" ? Number(tf.value) : box.dataset.total != null ? Number(box.dataset.total) : null;
  const cur = box.dataset.cur || "USD";
  const result = total == null ? { ok: false, why: "Enter the amount to see the split", shares: {} } : shares(total, cur, { ...split, payer });
  return { split, result, total, cur, payer };
}
function paintSplit(box) {
  const { split, result, total, cur } = readSplit(box);
  box.dataset.mode = split.mode;
  const hidden = box.querySelector("input[data-json]");
  if (hidden) hidden.value = JSON.stringify(split);
  const rows = [...box.querySelectorAll(".kx-spr")];
  const T = toMinor(total, cur) || 0;
  for (const r of rows) {
    const o = r.querySelector("[data-ix-sp-o]");
    const v = result.shares?.[r.dataset.pid];
    r.classList.toggle("off", !(split.among || []).includes(r.dataset.pid));
    if (o) o.textContent = v != null ? fmt(v, cur) : "—";
    const rg = r.querySelector("[data-ix-sp-r]");
    if (rg && split.mode === "percent") { const p = r.querySelector("[data-ix-sp-p]").value; rg.value = p || 0; rg.style.setProperty("--p", `${p || 0}%`); }
  }
  const bar = box.querySelector("[data-ix-sp-bar]");
  if (bar) bar.innerHTML = T ? Object.entries(result.shares || {}).map(([id, v]) => `<i style="--w:${Math.max(0, (toMinor(v, cur) / T) * 100)}%;--h:${hue(id)}"></i>`).join("") : "";
  const sum = box.querySelector("[data-ix-sp-sum]");
  if (sum) {
    sum.className = `kx-sp-sum ${result.ok ? "ok" : "bad"}`;
    sum.textContent = result.ok ? (total == null ? "" : `Adds up to ${fmt(total, cur)}${split.mode === "equal" && T % Math.max(1, split.among.length) ? " · the extra cent goes to the first person" : ""}`) : result.why || "";
  }
}

/* ── previews ── */
/** A live preview, redrawn as the form changes: previews[name](form) → html. */
export const previews = {};
export const preview = (name, html = "") => `<div class="kx-prev" data-ix-prev="${esc(name)}" aria-live="polite">${html}</div>`;
function paintPreviews(form) {
  for (const el of form.querySelectorAll("[data-ix-prev]")) {
    const fn = previews[el.dataset.ixPrev];
    if (fn) { try { el.innerHTML = fn(form); } catch { /* a half-typed form */ } }
  }
}

/** Fields that matter only for some answers: data-when="f.kind=quantity,duration" on a field shows it
 *  only while that control has one of those values (a radio, a select or a box). */
function paintWhen(form) {
  for (const el of form.querySelectorAll("[data-when]")) {
    const [name, vals] = el.dataset.when.split("=");
    const ctl = form.querySelector(`[name="${CSS.escape(name)}"]:checked`) || form.querySelector(`select[name="${CSS.escape(name)}"], input[name="${CSS.escape(name)}"]:not([type=radio]):not([type=checkbox])`);
    const v = ctl ? ctl.value : "";
    el.hidden = !String(vals || "").split(",").includes(v);
  }
}
/** Remembered pairings: an input with data-fill='{"whole foods":{"f.category":"Groceries"}}' fills the
 *  named fields when its value matches a key, but only fields you haven't filled yourself. */
function autofill(inp) {
  let map; try { map = JSON.parse(inp.dataset.fill); } catch { return; }
  const hit = map[String(inp.value).trim().toLowerCase()];
  if (!hit) return;
  const form = inp.form;
  for (const [name, v] of Object.entries(hit)) {
    const radios = form.querySelectorAll(`input[type=radio][name="${CSS.escape(name)}"]`);
    if (radios.length) { const r = [...radios].find((x) => x.value === v); if (r && !r.checked && !form.dataset[`touched_${name}`]) { r.checked = true; fire(r); } continue; }
    const el = form.elements[name];
    if (!el || el.value) continue;
    if (el.tagName === "SELECT" && ![...el.options].some((o) => o.value === v)) continue;
    el.value = v; el.classList.add("kx-filled"); fire(el);
  }
}
/** A section that opens for more detail (progressive disclosure). */
export const more = (title, body, { open = false, count = "" } = {}) =>
  `<details class="kx-more"${open ? " open" : ""}><summary><span>${esc(title)}</span>${count ? `<em>${esc(count)}</em>` : ""}${icon("chevd")}</summary><div class="kx-more-b">${body}</div></details>`;

/* ── behaviour, wired once ── */
function fire(el) { el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); }
function stepBy(box, dir) {
  const inp = box.querySelector("input[type=number]");
  if (!inp) return;
  const st = Number(inp.step) || 1, mn = inp.min === "" ? -Infinity : Number(inp.min), mx = inp.max === "" ? Infinity : Number(inp.max);
  const cur = inp.value === "" ? (dir > 0 ? mn - st : mn + st) : Number(inp.value);
  const dp = (String(st).split(".")[1] || "").length;
  const next = Math.max(mn, Math.min(mx, +(cur + dir * st).toFixed(dp)));
  if (String(next) === inp.value) return;
  inp.value = Number.isFinite(next) ? next : inp.value;
  box.classList.remove("bump"); void box.offsetWidth; box.classList.add("bump");
  fire(inp);
}
let hold = null;
function wire() {
  if (typeof document === "undefined" || document.__ixWired) return;
  document.__ixWired = true;
  document.addEventListener("pointerdown", (e) => {
    const b = e.target.closest("[data-ix-step]");
    if (!b) return;
    e.preventDefault();
    const box = b.closest("[data-ix=step]"), dir = Number(b.dataset.ixStep);
    stepBy(box, dir);
    clearTimeout(hold?.t); clearInterval(hold?.i);
    hold = { t: setTimeout(() => { hold.i = setInterval(() => stepBy(box, dir), 70); }, 420) };
  });
  const stop = () => { if (hold) { clearTimeout(hold.t); clearInterval(hold.i); hold = null; } };
  document.addEventListener("pointerup", stop); document.addEventListener("pointercancel", stop); document.addEventListener("pointerleave", stop);
  document.addEventListener("keydown", (e) => {
    const b = e.target.closest?.("[data-ix-step]");
    if (b && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); stepBy(b.closest("[data-ix=step]"), Number(b.dataset.ixStep)); }
  });
  document.addEventListener("click", (e) => {
    const set = e.target.closest("[data-ix-set]");
    if (set) {
      const form = set.closest("form") || document;
      const inp = form.querySelector(`[name="${CSS.escape(set.dataset.ixFor)}"]`);
      if (inp) { inp.value = set.dataset.ixSet; fire(inp); }
      for (const s of set.parentElement.querySelectorAll(".kx-pb")) s.classList.toggle("on", s === set);
      return;
    }
    const mark = e.target.closest("[data-ix-mark]");
    if (mark) { const box = mark.closest("[data-ix=slide]"); const n = box.querySelector("input[type=number]"); n.value = mark.dataset.ixMark; syncSlide(box, "num"); fire(n); return; }
    const mon = e.target.closest("[data-ix-mon]");
    if (mon) { const cal = mon.closest("[data-ix=cal]"); cal.dataset.month = mon.dataset.ixMon; paintCal(cal); return; }
    const day = e.target.closest("[data-ix-day]");
    if (day) { pickDay(day.closest("[data-ix=cal]"), day.dataset.ixDay); }
  });
  document.addEventListener("input", (e) => {
    const t = e.target;
    const slide = t.closest?.("[data-ix=slide]");
    if (slide) syncSlide(slide, t.matches("[data-ix-range]") ? "range" : "num");
    const cal = t.closest?.("[data-ix=cal]");
    if (cal && t.matches("[data-ix-cal]")) { if (t.value) cal.dataset.month = t.value.slice(0, 7); paintCal(cal); }
    const sp = t.closest?.("[data-ix=split]");
    if (sp) {
      if (t.matches("[data-ix-sp-r]")) { const p = t.closest(".kx-spr").querySelector("[data-ix-sp-p]"); p.value = t.value; }
      paintSplit(sp);
    }
    const form = t.closest?.("form");
    if (form) {
      // a total that a split editor depends on
      for (const s of form.querySelectorAll("[data-ix=split]")) if (s.dataset.totalFrom === t.name) paintSplit(s);
      paintWhen(form);
      paintPreviews(form);
    }
  });
  document.addEventListener("change", (e) => {
    const sp = e.target.closest?.("[data-ix=split]");
    if (sp) paintSplit(sp);
    const form = e.target.closest?.("form");
    if (e.target.dataset?.fill) autofill(e.target);
    if (form && e.target.type === "radio" && e.isTrusted) form.dataset[`touched_${e.target.name}`] = "1"; // a choice you made yourself isn't overwritten
    if (form) { paintWhen(form); paintPreviews(form); }
  });
}
function syncSlide(box, from) {
  const r = box.querySelector("[data-ix-range]"), n = box.querySelector("input[type=number]");
  if (from === "range") n.value = r.value; else if (n.value !== "") r.value = n.value;
  box.style.setProperty("--p", `${pctOf(r.value, Number(r.min), Number(r.max))}%`);
}
function pickDay(cal, k) {
  const a = cal.querySelector("[data-ix-cal=a]"), b = cal.querySelector("[data-ix-cal=b]");
  if (cal.hasAttribute("data-single") || !b) { a.value = k; fire(a); paintCal(cal); return; }
  // first tap sets the start; the second sets the end (or restarts if it's before the start)
  if (!a.value || (a.value && b.value) || k < a.value) { a.value = k; b.value = ""; }
  else b.value = k;
  fire(a); fire(b);
  paintCal(cal);
}
function paintCal(cal) {
  const a = cal.querySelector("[data-ix-cal=a]")?.value || "", b = cal.querySelector("[data-ix-cal=b]")?.value || "";
  cal.querySelector(".kx-cal-grid").innerHTML = calGrid(cal.dataset.month, a, cal.hasAttribute("data-single") ? a : b, cal.dataset.today);
  const n = cal.querySelector("[data-ix-cal-n]");
  if (n) n.textContent = nightsText(a, b);
}
/** Draw split editors and previews inside a freshly rendered root (a panel or page). */
export function paintIx(root) {
  if (!root?.querySelectorAll) return;
  for (const s of root.querySelectorAll("[data-ix=split]")) paintSplit(s);
  for (const f of root.querySelectorAll("form")) { if (f.querySelector("[data-when]")) paintWhen(f); if (f.querySelector("[data-ix-prev]")) paintPreviews(f); }
}
wire();

export { fromMinor };
