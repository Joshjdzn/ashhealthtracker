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
export function recordForm({ kind, rec, title, layout, eyebrow = "", footExtra = "", note = "" }) {
  const def = KINDS[kind];
  const isNew = !rec?.id || rec._new;
  const v = rec || {};
  const rows = layout.map((L) => fieldHtml(def.fields[L.f] || { type: L.type || "text" }, L, v[L.f], kind)).join("");
  return `<form data-form="record" data-kind="${kind}" data-id="${esc(v.id || "")}" class="hq-form">
    <header><div><div class="eyebrow">${esc(eyebrow || def.label)}</div><h2>${esc(title || (isNew ? `New ${def.label.toLowerCase()}` : v.title || v.name || def.label))}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    ${note ? `<p class="hint">${note}</p>` : ""}
    <div class="hq-fields">${rows}</div>
    <footer>${!isNew ? `<button type="button" class="btn danger ghost" data-act="hq-del" data-kind="${kind}" data-id="${esc(v.id)}">Delete</button>` : ""}${footExtra}
      <button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">${isNew ? "Add" : "Save"}</button></footer>
  </form>`;
}

const fname = (L) => `f.${L.f}`;
function fieldHtml(f, L, value, kind) {
  const label = L.label ?? L.f;
  const wide = L.wide || f.type === "textarea" || f.type === "list" || f.type === "recur" || f.type === "strings" ? " wide" : "";
  const ph = L.ph ? ` placeholder="${esc(L.ph)}"` : "";
  const req = f.required ? " required" : "";
  const hint = L.hint ? `<em class="fh">${L.hint}</em>` : "";
  const wrap = (inner) => `<label class="field${wide}"><span>${esc(label)}</span>${inner}${hint}</label>`;
  const val = value ?? L.def ?? "";
  switch (L.type || f.type) {
    case "textarea": return wrap(`<span class="inp ta"><textarea name="${fname(L)}" rows="${L.rows || 4}"${ph}>${esc(val)}</textarea></span>`);
    case "int": case "num": case "money":
      return wrap(`<span class="inp"><input type="number" name="${fname(L)}" value="${esc(val)}" step="${L.step || (f.type === "int" ? 1 : "any")}"${f.min != null && f.min > -1e11 ? ` min="${f.min}"` : ""}${f.max != null && f.max < 1e11 ? ` max="${f.max}"` : ""} inputmode="decimal"${ph}${req}>${L.unit ? `<em>${esc(L.unit)}</em>` : ""}</span>`);
    case "date": return wrap(`<span class="inp"><input type="date" name="${fname(L)}" value="${esc(val)}"${req}></span>`);
    case "time": return wrap(`<span class="inp"><input type="time" name="${fname(L)}" value="${esc(val)}"${req}></span>`);
    case "datetime": return wrap(`<span class="inp"><input type="datetime-local" name="${fname(L)}" value="${esc(val)}"${req}></span>`);
    case "bool": return `<label class="chk hq-chk${wide}"><input type="checkbox" name="${fname(L)}"${value === true || (value == null && L.def === true) ? " checked" : ""}><i></i>${esc(label)}${hint}</label>`;
    case "choice": {
      const opts = L.opts || f.options.map((o) => [o, o || "—"]);
      return wrap(`<span class="inp"><select name="${fname(L)}">${opts.map(([o, l]) => `<option value="${esc(o)}"${String(o) === String(val || f.default || "") ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></span>`);
    }
    case "suggest": // free text with suggestions (a category from your list)
      return wrap(`<span class="inp"><input name="${fname(L)}" value="${esc(val)}" list="dl-${kind}-${L.f}" autocomplete="off"${ph}${req}></span><datalist id="dl-${kind}-${L.f}">${(L.opts || []).map((o) => `<option value="${esc(o)}">`).join("")}</datalist>`);
    case "tags": return wrap(`<span class="inp"><input name="${fname(L)}" value="${esc(Array.isArray(val) ? val.join(", ") : val)}"${ph || ' placeholder="comma, separated"'}></span>`);
    case "strings": return wrap(`<span class="inp ta"><textarea name="${fname(L)}" rows="${L.rows || 3}"${ph || ' placeholder="One per line"'}>${esc(Array.isArray(val) ? val.join("\n") : val)}</textarea></span>`);
    case "lines": { // a simple list of { [key]: text, done } as one-per-line text; "x " marks done
      const key = L.key || "title";
      const text = Array.isArray(value) ? value.map((r) => `${r.done ? "x " : ""}${r[key]}`).join("\n") : "";
      return wrap(`<span class="inp ta"><textarea name="${fname(L)}" rows="${L.rows || 4}" data-lines="${key}"${ph || ' placeholder="One per line — start a line with x to mark it done"'}>${esc(text)}</textarea></span>`);
    }
    case "recur": return recurField(L, value);
    case "multi": { // several of a list (e.g. other goals), stored as their ids
      const on = new Set((Array.isArray(value) ? value : []).map(String));
      if (!(L.opts || []).length) return L.empty ? `<div class="field wide"><span>${esc(label)}</span><p class="hint small">${esc(L.empty)}</p></div>` : "";
      return `<div class="field wide"><span>${esc(label)}</span><div class="multi">${L.opts.map(([o, l]) => `<label class="chk sm"><input type="checkbox" name="${fname(L)}" value="${esc(o)}" data-multi${on.has(String(o)) ? " checked" : ""}><i></i>${esc(l)}</label>`).join("")}</div>${hint}</div>`;
    }
    case "weekdays": { // chosen days of the week, stored as strings "0"–"6"
      const on = new Set((Array.isArray(value) ? value : []).map(String));
      return `<div class="field wide"><span>${esc(label)}</span><div class="r-days" style="display:flex">${WD.map((d, i) => `<label class="dchip"><input type="checkbox" name="${fname(L)}" value="${i}" data-multi${on.has(String(i)) ? " checked" : ""}><span>${d}</span></label>`).join("")}</div>${hint}</div>`;
    }
    default: return wrap(`<span class="inp"><input name="${fname(L)}" value="${esc(val)}"${L.max ? ` maxlength="${L.max}"` : ""}${ph}${req}${L.focus ? " data-focus" : ""}></span>`);
  }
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
