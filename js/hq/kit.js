/* ──────────────────────────────────────────────────────────────────────────
   The Ash HQ UI kit: the pieces every department page is built from, so the
   departments look and behave like one application.

     header(ctx, opts)     page header: department, title, actions, subsections
     section(…)            a titled panel
     empty(…)              an empty state that says what to do next
     stat(…), chip(…), bar(…), seg(…)
     recordForm(…)         a form for any record kind, from its layout (forms.js)
     readRecordForm(…)     …and back into a record
   plus formatting: money, dur, dateText, timeText.

   Everything returns HTML strings, like the rest of the site.
   ────────────────────────────────────────────────────────────────────────── */
import { esc } from "../charts.js";
import { icon } from "./icons.js";
import { DEPARTMENTS, deptOf, pageInfo } from "./depts.js";
import { KINDS, RECUR_FREQS } from "./records.js";
import { addDays, daysBetween, parseKey, weekdayOf, ruleText } from "./recur.js";
import { stepper, segmented, tiles, chips, toggle, more, preview } from "./ix.js";

export { esc, icon };

/* ── formatting ────────────────────────────────────────────────────────── */

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MO_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WD_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export { MO, MO_LONG, WD, WD_LONG };

export function money(v, cur = "USD", { sign = false, cents = null, compact = false } = {}) {
  if (v == null || !Number.isFinite(Number(v))) return "—";
  const n = Number(v);
  const short = compact && Math.abs(n) >= 10000; // $162K, for chart axes
  const showCents = !short && (cents ?? Math.abs(n) < 1000);
  let s;
  try {
    s = new Intl.NumberFormat("en-US", { style: "currency", currency: cur, ...(short ? { notation: "compact", maximumFractionDigits: 1 } : { minimumFractionDigits: showCents ? 2 : 0, maximumFractionDigits: showCents ? 2 : 0 }) }).format(Math.abs(n));
  } catch { s = `${Math.abs(n).toFixed(showCents ? 2 : 0)} ${cur}`; }
  return `${n < 0 ? "−" : sign && n > 0 ? "+" : ""}${s}`;
}
export const int = (v) => (v == null ? "—" : Math.round(v).toLocaleString("en-US"));
/** 95 → "1h 35m", 40 → "40m", 0 → "0m". */
export function dur(min) {
  if (min == null || !Number.isFinite(min)) return "—";
  const m = Math.round(min);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h${m % 60 ? ` ${String(m % 60).padStart(2, "0")}m` : ""}`;
}
export const hours = (min) => (min == null ? "—" : `${(Math.round(min / 6) / 10).toLocaleString("en-US")}h`);
/* The clock (Personalize): where the setting comes from is set once by the page code; tests get 12-hour. */
let clockOf = () => "12";
export const setClockSource = (fn) => { clockOf = fn; };
export const clock24 = () => { try { return clockOf() === "24"; } catch { return false; } };
/** "14:30" → "2:30 PM", or "14:30" on a 24-hour clock */
export function timeText(hhmm) {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  if (clock24()) return `${String(h).padStart(2, "0")}:${String(m || 0).padStart(2, "0")}`;
  return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}
/** "Today", "Tomorrow", "Yesterday", "Thu", "Mon, Jan 5", "Jan 5, 2025". */
export function dateText(k, today, { long = false } = {}) {
  if (!k) return "";
  const n = daysBetween(today, k);
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n === -1) return "Yesterday";
  const d = parseKey(k);
  if (n > 1 && n < 7 && !long) return WD_LONG[d.getDay()];
  const sameYear = k.slice(0, 4) === today.slice(0, 4);
  return `${WD[d.getDay()]}, ${MO[d.getMonth()]} ${d.getDate()}${sameYear ? "" : `, ${d.getFullYear()}`}`;
}
export const shortDate = (k) => { if (!k) return ""; const d = parseKey(k); return `${MO[d.getMonth()]} ${d.getDate()}`; };
export function relDays(k, today) {
  const n = daysBetween(today, k);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}
export const plural = (n, w, p) => `${n.toLocaleString("en-US")} ${n === 1 ? w : p || `${w}s`}`;
export const pct = (f) => (f == null ? "—" : `${Math.round(f * 100)}%`);

/* ── page chrome ───────────────────────────────────────────────────────── */

/**
 * The page header every HQ page uses. opts: { title, sub, actions (html),
 * eyebrow (defaults to the department), tabs: false to hide the subsection strip }.
 */
/** Notices every page shows under its header: recovery offers, storage warnings, sample data (set by app.js). */
let pageNotices = () => "";
export function setPageNotices(fn) { pageNotices = fn; }
/** A contextual suggestion for the page, if one applies (set by app.js from setupview.js). */
let pageHints = () => "";
export function setPageHints(fn) { pageHints = fn; }

export function header(ctx, o = {}) {
  const page = ctx.page;
  const dept = deptOf(page);
  const info = pageInfo(page);
  const title = o.title ?? info?.label ?? "";
  return `<header class="page hq-head">
    <div class="hh-txt">
      <div class="eyebrow">${dept ? `<a href="#/${dept.home}">${esc(dept.name)}</a>${o.eyebrow ? ` <span>·</span> ${esc(o.eyebrow)}` : ""}` : esc(o.eyebrow || "Ash HQ")}${ctx.state?.demo ? ` <em class="hh-sample" title="Made-up records to show how this works. They're never saved and go away when you add your own.">Sample data</em>` : ""}</div>
      <h1>${esc(title)}</h1>
      ${o.sub ? `<p class="hh-sub">${o.sub}</p>` : ""}
    </div>
    ${o.actions ? `<div class="hh-act">${o.actions}</div>` : ""}
  </header>${o.tabs === false ? "" : subnav(ctx)}${o.notices === false ? "" : pageNotices(ctx) + pageHints(ctx)}`;
}

/** The department's pages as a strip (all sizes; on desktop the rail also lists them). */
export function subnav(ctx) {
  const dept = deptOf(ctx.page);
  if (!dept || dept.pages.length < 2) return "";
  return `<nav class="subnav" aria-label="${esc(dept.name)} pages">${dept.pages.filter((p) => !p.hidden || p.id === ctx.page).map((p) =>
    `<a href="#/${p.id}" class="${p.id === ctx.page ? "on" : ""}"${p.id === ctx.page ? ' aria-current="page"' : ""}>${esc(p.label)}</a>`).join("")}</nav>`;
}

export function section(title, body, { id = "", cls = "", action = "", sub = "", ico = "" } = {}) {
  return `<section class="card hq-sec ${cls}"${id ? ` id="${id}"` : ""}>
    ${title ? `<div class="cardhead"><h2${ico ? ` data-ico="${ico}"` : ""}>${esc(title)}${sub ? ` <span class="sub">${sub}</span>` : ""}</h2>${action}</div>` : ""}
    ${body}
  </section>`;
}

/** Something still arriving: a shimmer in the shape of what's coming (rows, or lines of text). */
export function skeleton({ rows = 0, lines = 3, label = "Loading" } = {}) {
  const body = rows ? Array.from({ length: rows }, () => '<i class="row"></i>').join("") : `<i class="h"></i>${Array.from({ length: lines }, (_, i) => `<i class="${i % 3 === 1 ? "s" : i % 3 === 2 ? "xs" : ""}"></i>`).join("")}`;
  return `<div class="skel" role="status" aria-label="${esc(label)}">${body}</div>`;
}
export function empty({ ico = "spark", title, text = "", action = "" }) {
  return `<div class="hq-empty">${icon(ico, "ei")}<div><b>${esc(title)}</b>${text ? `<p>${text}</p>` : ""}${action ? `<div class="ea">${action}</div>` : ""}</div></div>`;
}

/** A department page that hasn't been built yet: says so plainly, stores nothing, estimates nothing. */
export function soonPage(pg, d) {
  const title = pg.label === "Dashboard" ? d.name : pg.label;
  return {
    title,
    render: (ctx) => `${header(ctx, { title })}${section("", empty({ ico: pg.icon || d.icon, title: "Not built yet", text: `${esc(d.name)} · ${esc(pg.label)} is on this sprint's plan and arrives in a later update. Until then this page shows nothing and records nothing.`, action: `<a class="btn" href="#/overview">Back to the overview</a>` }))}`,
  };
}

export const stat = (label, value, sub = "", cls = "") => `<div class="hq-stat ${cls}"><span class="hs-l">${esc(label)}</span><b class="hs-v">${value}</b>${sub ? `<span class="hs-s">${sub}</span>` : ""}</div>`;
export const chip = (text, cls = "") => `<span class="hq-chip ${cls}">${esc(text)}</span>`;
/** A progress bar; frac null = nothing to show yet. */
export const bar = (frac, label = "", cls = "") => `<span class="hq-bar ${cls}" role="img" aria-label="${esc(label || (frac == null ? "No data" : `${Math.round(frac * 100)}%`))}"><i style="width:${frac == null ? 0 : Math.max(0, Math.min(1, frac)) * 100}%"></i></span>`;
/** A segmented control of data-act buttons. */
export const seg = (act, options, current, extra = "") => `<div class="tabs hq-seg" role="tablist">${options.map(([v, l]) =>
  `<button type="button" role="tab" class="tab${String(v) === String(current) ? " on" : ""}" aria-selected="${String(v) === String(current)}" data-act="${act}" data-v="${esc(v)}"${extra}>${esc(l)}</button>`).join("")}</div>`;
export const btn = (label, act, { cls = "", data = {}, ico = "", title = "" } = {}) =>
  `<button type="button" class="btn ${cls}" data-act="${act}"${Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("")}${title ? ` title="${esc(title)}" aria-label="${esc(title)}"` : ""}>${ico ? icon(ico) : ""}${label ? `<span>${esc(label)}</span>` : ""}</button>`;
/** "+ New task" style button that opens a record form. */
export const newBtn = (kind, label, preset = {}, cls = "primary") => btn(label, "hq-new", { cls, ico: "plus", data: { kind, preset: JSON.stringify(preset) } });

/* ── record forms ──────────────────────────────────────────────────────── */

/**
 * A form for one record. layout: [{ f: "title", label, ph, hint, wide, opts:[[v,l]], rows }, …]
 * (forms.js). Fields not in the layout keep their values (they're merged on save).
 */
/* ── the record form (Sprint 08): simple first, the rest one tap away ──
   Each kind's layout (forms.js) lists its fields; an entry marked adv goes under "More details",
   so a new record asks only for what matters. Controls are chosen from the field:
     choice   → segmented (a few short options), tiles (L.tiles or L.icons) or a select (many)
     date     → quick chips (L.quick: "future" | "past") beside the exact date box
     time     → presets beside the exact time box (12/24-hour per Personalize)
     minutes  → duration chips beside the exact number (unit "min")
     count    → a stepper (L.stepper, or an int with a small max)
     bool     → a switch;  multi → chips;  suggest → your existing values as tap-to-fill chips;
     tags     → known tags as chips that add or remove themselves
   Every control is a real form control, so readRecordForm and the keyboard work as before.
   L.remember: a new record starts with the value you chose last time (this device only; never
   an amount). A kind with a preview (previews["rec-<kind>"]) shows it beside the fields. */
export const REMEMBER_KEY = (kind, f) => `ash-last:${kind}:${f}`;
function remembered(kind, f) { try { return localStorage.getItem(REMEMBER_KEY(kind, f)) || ""; } catch { return ""; } }
/** After a save: keep the fields marked remember (called by the record form's save). */
export function rememberFields(kind, layout, rec) {
  for (const L of layout) if (L.remember && rec[L.f] != null && rec[L.f] !== "") { try { localStorage.setItem(REMEMBER_KEY(kind, L.f), String(rec[L.f])); } catch { /* private mode */ } }
}
export function recordForm({ kind, rec, title, layout, eyebrow = "", footExtra = "", note = "", today = "", hasPreview = false }) {
  const def = KINDS[kind];
  const isNew = !rec?.id || rec._new;
  const v = rec || {};
  const o = { today, isNew, kind };
  const val = (L) => (v[L.f] == null || v[L.f] === "") && isNew && L.remember ? remembered(kind, L.f) || v[L.f] : v[L.f];
  const shown = layout.filter((L) => !L.hide);
  const basic = shown.filter((L) => !L.adv), adv = shown.filter((L) => L.adv);
  const one = (L) => { const h = fieldHtml(def.fields[L.f] || { type: L.type || "text" }, L, val(L), kind, o); return L.when && h.startsWith("<div ") ? `<div data-when="${esc(L.when)}" ${h.slice(5)}` : h; };
  const html = (list) => list.map(one).join("");
  const filled = adv.filter((L) => { const x = v[L.f]; return x != null && x !== "" && x !== false && !(Array.isArray(x) && !x.length); }).length;
  return `<form data-form="record" data-kind="${kind}" data-id="${esc(v.id || "")}" class="hq-form hf2${hasPreview ? " has-prev" : ""}">
    <header class="rse-h"><div><div class="eyebrow">${esc(eyebrow || def.label)}</div><h2>${esc(title || (isNew ? `New ${def.label.toLowerCase()}` : v.title || v.name || def.label))}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    ${note ? `<p class="hint">${note}</p>` : ""}
    <div class="hf-cols">
      <div class="hf-main">
        <div class="hf-grid">${html(basic)}</div>
        ${adv.length ? more(isNew ? "More details (optional)" : "More details", `<div class="hf-grid">${html(adv)}</div>`, { count: filled ? `${filled} filled` : "" }) : ""}
      </div>
      ${hasPreview ? `<div class="hf-side" role="complementary"><span class="kx-prev-l">Preview</span>${preview(`rec-${kind}`)}</div>` : ""}
    </div>
    <footer class="rse-f">${!isNew ? `<button type="button" class="btn danger ghost" data-act="hq-del" data-kind="${kind}" data-id="${esc(v.id)}">Delete</button>` : ""}${footExtra}
      <button type="button" class="btn" data-close>Cancel</button>${isNew ? `<button type="button" class="btn" data-act="rec-next" title="Add this one and open a fresh form with the same starting details">Add and start another</button>` : ""}<button type="submit" class="btn primary">${isNew ? "Add" : "Save"}</button></footer>
  </form>`;
}

const fname = (L) => `f.${L.f}`;
const chipBtn = (name, v, label, cur) => `<button type="button" class="kx-pb${String(v) === String(cur ?? "") && cur !== "" ? " on" : ""}" data-ix-set="${esc(v)}" data-ix-for="${esc(name)}">${esc(label)}</button>`;
/** Quick dates relative to today: upcoming (due dates, starts) or recent (when something happened). */
function dateChips(name, cur, today, mode) {
  if (!today || !mode) return "";
  const wd = weekdayOf(today), next = (d) => addDays(today, ((d - wd + 7) % 7) || 7);
  const list = mode === "past" ? [[today, "Today"], [addDays(today, -1), "Yesterday"], [addDays(today, -7), "A week ago"]]
    : [[today, "Today"], [addDays(today, 1), "Tomorrow"], [next(6), "Saturday"], [next(1), "Next Monday"], [addDays(today, 14), "In 2 weeks"]];
  return `<span class="kx-pre">${list.map(([k, l]) => chipBtn(name, k, l, cur)).join("")}${cur ? chipBtn(name, "", "Clear", null) : ""}</span>`;
}
const mins = (m) => (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`);
function fieldHtml(f, L, value, kind, o = {}) {
  const label = L.label ?? L.f;
  let type = L.type || f.type;
  // a reference to another record is chosen from a list, never typed as an id (Sprint 08 fix)
  if ((type === "ref" || type === "text") && L.opts && !L.type) type = "choice"; // a fixed list is chosen, not typed
  if (type === "refs" && L.opts) type = "multi";
  const name = fname(L);
  const copts = type === "choice" ? L.opts || f.options || [] : [];
  const clen = copts.reduce((n, o) => n + String(Array.isArray(o) ? o[1] : o || "—").length, 0);
  const segd = type === "choice" && !L.tiles && !L.icons && !L.select && (L.seg || (copts.length <= 5 && clen <= 56));
  const many = segd && (copts.length >= 4 || clen > 26); // a segmented control that wouldn't fit half a row takes the whole row
  const wide = L.wide || ["textarea", "list", "recur", "strings", "lines", "multi", "weekdays", "tags"].includes(type) || L.tiles || L.icons
    || (type === "date" && L.quick) || ((type === "int" || type === "num") && (L.unit === "min" || L.minutes)) || many ? " wide" : "";
  const ph = L.ph ? ` placeholder="${esc(L.ph)}"` : "";
  const req = f.required ? " required" : "";
  const hint = L.hint ? `<em class="kxf-h">${L.hint}</em>` : "";
  const wrap = (inner, cls = "") => `<div class="kxf${wide}${cls}"><label class="kxf-l" for="hf-${kind}-${L.f}">${esc(label)}</label>${inner}${hint}</div>`;
  const id = ` id="hf-${kind}-${L.f}"`;
  const val = value ?? L.def ?? "";
  switch (type) {
    case "textarea": return wrap(`<textarea name="${name}"${id} rows="${L.rows || 3}"${ph}>${esc(val)}</textarea>`);
    case "int": case "num": case "money": {
      const mn = f.min != null && f.min > -1e11 ? f.min : null, mx = f.max != null && f.max < 1e11 ? f.max : null;
      const stepAttr = L.step || (type === "int" ? 1 : "any");
      if (L.unit === "min" || L.minutes) { // minutes: duration chips and the exact number
        const pre = L.presets || [15, 30, 45, 60, 90, 120];
        return wrap(`<div class="kx-time"><span class="kx-pre">${pre.map((m) => chipBtn(name, m, mins(m), val)).join("")}</span><span class="kx-sv sm"><input type="number" name="${name}"${id} value="${esc(val)}" min="0" max="${mx ?? 10080}" step="${L.step || 5}" inputmode="numeric"${ph}><em>min</em></span></div>`);
      }
      if (L.stepper || (type === "int" && mx != null && mx <= 200)) {
        return stepper({ name, value: val, min: L.stepper?.min ?? mn ?? 0, max: L.stepper?.max ?? mx ?? 9999, step: L.stepper?.step ?? (type === "int" ? 1 : L.step || 1), unit: L.unit || "", label, hint: L.hint || "" }).replace('<div class="kxf ', `<div class="kxf${wide} `);
      }
      const presets = L.presets ? `<span class="kx-pre">${L.presets.map(([v, l]) => chipBtn(name, v, l, val)).join("")}</span>` : "";
      return wrap(`<span class="kx-sv${type === "money" ? " money" : ""}">${L.pre ? `<em>${esc(L.pre)}</em>` : ""}<input type="number" name="${name}"${id} value="${esc(val)}" step="${stepAttr}"${mn != null ? ` min="${mn}"` : ""}${mx != null ? ` max="${mx}"` : ""} inputmode="decimal"${ph}${req}>${L.unit ? `<em>${esc(L.unit)}</em>` : ""}</span>${presets}`);
    }
    case "date": return wrap(`<div class="kx-time"><span class="kx-sv"><input type="date" name="${name}"${id} value="${esc(val)}"${req}></span>${dateChips(name, val, o.today, L.quick)}</div>`);
    case "time": {
      const pre = (L.presets || ["09:00", "12:00", "15:00", "18:00"]).map((t) => [t, timeText(t)]);
      return wrap(`<div class="kx-time"><span class="kx-sv"><input type="time" name="${name}"${id} value="${esc(val)}"${req}></span><span class="kx-pre">${pre.map(([t, l]) => chipBtn(name, t, l, val)).join("")}</span></div>`);
    }
    case "datetime": return wrap(`<span class="kx-sv"><input type="datetime-local" name="${name}"${id} value="${esc(val)}"${req}></span>`);
    case "bool": return `<div class="kxf${wide} kxf-tog">${toggle({ name, checked: value === true || (value == null && L.def === true), label, hint: L.hint || "" })}</div>`;
    case "choice": {
      const opts = L.opts || f.options.map((x) => [x, x || "—"]);
      const cur = String(val || f.default || "");
      if (L.tiles || L.icons) {
        const t = L.tiles || opts.map(([v, l]) => ({ v, label: l, ico: L.icons[v] || "", color: L.colors?.[v], sub: L.subs?.[v] }));
        return `<div class="kxf wide">${tiles({ name, value: cur, options: t, label, compact: true })}${hint}</div>`;
      }
      if (segd) return `<div class="kxf${wide}">${segmented({ name, value: cur, options: opts.map(([x, l]) => [x, l === "—" ? "None" : l]), label })}${hint}</div>`;
      return wrap(`<span class="kx-sv wide"><select name="${name}"${id}>${opts.map(([x, l]) => `<option value="${esc(x)}"${String(x) === cur ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></span>`);
    }
    case "suggest": { // free text, with what you've used before as chips
      const list = [...new Set((L.opts || []).filter(Boolean))];
      return wrap(`<span class="kx-sv wide"><input name="${name}"${id} value="${esc(val)}" list="dl-${kind}-${L.f}" autocomplete="off"${ph}${req}${L.focus ? " data-focus" : ""}${L.fill ? ` data-fill="${esc(JSON.stringify(L.fill))}"` : ""}></span><datalist id="dl-${kind}-${L.f}">${list.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>${list.length ? `<span class="kx-pre">${list.slice(0, L.chips ?? 6).map((x) => chipBtn(name, x, x, val)).join("")}</span>` : ""}`);
    }
    case "tags": {
      const cur = Array.isArray(val) ? val.join(", ") : val;
      const known = [...new Set((L.opts || []).filter(Boolean))].slice(0, 10);
      const on = new Set(String(cur).split(",").map((x) => x.trim().toLowerCase()).filter(Boolean));
      return wrap(`<span class="kx-sv wide"><input name="${name}"${id} value="${esc(cur)}"${ph || ' placeholder="comma, separated"'}></span>${known.length ? `<span class="kx-pre">${known.map((t) => `<button type="button" class="kx-pb${on.has(t.toLowerCase()) ? " on" : ""}" data-hf-tag="${esc(t)}" data-ix-for="${esc(name)}">${esc(t)}</button>`).join("")}</span>` : ""}`);
    }
    case "strings": return wrap(`<textarea name="${name}"${id} rows="${L.rows || 3}"${ph || ' placeholder="One per line"'}>${esc(Array.isArray(val) ? val.join("\n") : val)}</textarea>`);
    case "lines": { // a simple list of { [key]: text, done } as one-per-line text; "x " marks done
      const key = L.key || "title";
      const text = Array.isArray(value) ? value.map((r) => `${r.done ? "x " : ""}${r[key]}`).join("\n") : "";
      return wrap(`<textarea name="${name}"${id} rows="${L.rows || 4}" data-lines="${key}"${ph || ' placeholder="One per line — start a line with x to mark it done"'}>${esc(text)}</textarea>`);
    }
    case "recur": return recurField(L, value);
    case "multi": { // several of a list (e.g. other goals), stored as their ids
      if (!(L.opts || []).length) return L.empty ? `<div class="kxf wide"><span class="kxf-l">${esc(label)}</span><p class="hint small">${esc(L.empty)}</p></div>` : "";
      return `<div class="kxf wide">${chips({ name, value: Array.isArray(value) ? value : [], options: L.opts, label })}${hint}</div>`;
    }
    case "weekdays": { // chosen days of the week, stored as strings "0"–"6"
      const on = new Set((Array.isArray(value) ? value : []).map(String));
      return `<div class="kxf wide"><span class="kxf-l">${esc(label)}</span><div class="r-days" style="display:flex">${WD.map((d, i) => `<label class="dchip"><input type="checkbox" name="${name}" value="${i}" data-multi${on.has(String(i)) ? " checked" : ""}><span>${d}</span></label>`).join("")}</div>${hint}</div>`;
    }
    case "url": return wrap(`<span class="kx-sv wide"><input type="url" inputmode="url" name="${name}"${id} value="${esc(val)}"${ph || ' placeholder="https://"'}></span>`);
    default: {
      const presets = L.presets ? `<span class="kx-pre">${L.presets.map((x) => (Array.isArray(x) ? chipBtn(name, x[0], x[1], val) : chipBtn(name, x, x, val))).join("")}</span>` : "";
      return wrap(`<span class="kx-sv wide${L.big ? " big" : ""}"><input name="${name}"${id} value="${esc(val)}"${L.max ? ` maxlength="${L.max}"` : ""}${ph}${req}${L.focus ? " data-focus" : ""}></span>${presets}`);
    }
  }
}

/* tags: a known tag toggles itself in the comma list */
if (typeof document !== "undefined" && !document.__hfTags) {
  document.__hfTags = true;
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-hf-tag]");
    if (!b) return;
    const inp = b.closest("form")?.querySelector(`[name="${CSS.escape(b.dataset.ixFor)}"]`);
    if (!inp) return;
    const t = b.dataset.hfTag, list = inp.value.split(",").map((x) => x.trim()).filter(Boolean);
    const i = list.findIndex((x) => x.toLowerCase() === t.toLowerCase());
    if (i >= 0) list.splice(i, 1); else list.push(t);
    inp.value = list.join(", ");
    b.classList.toggle("on", i < 0);
    inp.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const RECUR_OPTS = [
  ["", "Doesn't repeat"], ["daily", "Every day"], ["weekdays", "On chosen weekdays"], ["weekly", "Weekly"],
  ["monthly", "Monthly"], ["yearly", "Yearly"], ["every", "Every few days"], ["months", "In chosen months (seasonal)"],
];
function recurField(L, r) {
  const f = r?.freq || "";
  const opts = L.after ? [...RECUR_OPTS, ["after", "A set number of days after it's done"]] : RECUR_OPTS;
  const cur = r?.freq === "every" && r.after ? "after" : f;
  return `<div class="field wide hq-recur" data-recur="${cur}">
    <span>${esc(L.label || "Repeats")}</span>
    <div class="rr">
      <span class="inp"><select name="r.freq" data-recur-pick>${opts.map(([v, l]) => `<option value="${v}"${v === cur ? " selected" : ""}>${l}</option>`).join("")}</select></span>
      <span class="inp r-iv"><em class="pre">every</em><input type="number" name="r.interval" min="1" max="366" step="1" value="${r?.interval || 1}"><em class="r-unit"></em></span>
    </div>
    <div class="r-days">${WD.map((d, i) => `<label class="dchip"><input type="checkbox" name="r.days" value="${i}"${r?.days?.includes(i) ? " checked" : ""}><span>${d}</span></label>`).join("")}</div>
    <div class="r-months">${MO.map((m, i) => `<label class="dchip"><input type="checkbox" name="r.months" value="${i + 1}"${r?.months?.includes(i + 1) ? " checked" : ""}><span>${m}</span></label>`).join("")}</div>
    <div class="r-end"><span class="inp"><em class="pre">until</em><input type="date" name="r.until" value="${esc(r?.until || "")}"></span></div>
    ${r?.skip?.length ? `<input type="hidden" name="r.skip" value="${esc(r.skip.join(","))}">` : ""}
  </div>`;
}

/** Read a record form back: fields named f.<key> (and r.* for a repeat rule), merged onto prev. */
export function readRecordForm(form, prev = {}) {
  const kind = form.dataset.kind;
  const def = KINDS[kind];
  const out = { ...prev };
  const els = [...form.elements].filter((e) => e.name?.startsWith("f."));
  const seen = new Set();
  for (const el of els) {
    const key = el.name.slice(2);
    if (seen.has(key)) continue;
    seen.add(key);
    const f = def.fields[key] || {};
    if (el.dataset.multi != null) { out[key] = [...form.querySelectorAll(`input[name="${el.name}"]:checked`)].map((x) => x.value); continue; }
    if (el.type === "radio") { const on = form.querySelector(`input[name="${CSS.escape(el.name)}"]:checked`); out[key] = on ? (on.value === "" ? undefined : on.value) : prev[key]; continue; }
    if (el.dataset.json != null) { try { out[key] = el.value ? JSON.parse(el.value) : undefined; } catch { /* keep what it was */ } continue; }
    if (el.type === "checkbox") { out[key] = el.checked; continue; }
    const raw = el.value;
    if (el.dataset.lines) {
      const k = el.dataset.lines;
      const old = Array.isArray(prev[key]) ? prev[key] : [];
      out[key] = raw.split("\n").map((s) => s.trim()).filter(Boolean).map((line, i) => {
        const done = /^x\s+/i.test(line);
        const text = line.replace(/^x\s+/i, "");
        const match = old.find((o) => o[k] === text) || old[i];
        return { ...(match && match[k] === text ? match : {}), [k]: text, done, id: match && match[k] === text ? match.id : undefined };
      });
      continue;
    }
    if (f.type === "strings") { out[key] = raw.split("\n").map((s) => s.trim()).filter(Boolean); continue; }
    if (f.type === "tags") { out[key] = raw; continue; }
    out[key] = raw === "" ? undefined : raw;
  }
  // the repeat rule
  const pick = form.elements["r.freq"];
  if (pick) {
    let freq = pick.value;
    if (!freq) out.recur = undefined;
    else {
      const after = freq === "after";
      if (after) freq = "every";
      const days = [...form.querySelectorAll('input[name="r.days"]:checked')].map((x) => Number(x.value));
      const months = [...form.querySelectorAll('input[name="r.months"]:checked')].map((x) => Number(x.value));
      const rule = { freq, interval: Number(form.elements["r.interval"]?.value) || 1 };
      if (days.length) rule.days = days;
      if (months.length) rule.months = months;
      if (after) rule.after = true;
      const until = form.elements["r.until"]?.value;
      if (until) rule.until = until;
      const skip = form.elements["r.skip"]?.value;
      if (skip) rule.skip = skip.split(",");
      if (freq === "weekdays" && !rule.days) rule.days = [1, 2, 3, 4, 5];
      out.recur = RECUR_FREQS.includes(freq) ? rule : undefined;
    }
  }
  return out;
}

export { ruleText, addDays, weekdayOf, daysBetween, parseKey, DEPARTMENTS };
