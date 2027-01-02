/* Ash HQ: dashboards (#/dashboards, Sprint 11 §19). Named boards of widgets
   beside the Overview, which needs no setup and is unchanged. Start from a
   template (Daily, Financial, Travel, Projects, Weekly review, Health, Growth,
   Business awareness) or a blank board; add widgets from the library with a
   live preview, move them by dragging the handle or with the arrow buttons,
   set widths, rename, duplicate or delete. A phone keeps its own layout once
   you change it there. Widgets are the Overview's own: a tap acts on the
   real records, nothing is copied.
   Adds three widgets anyone can use: a custom metric (any Analytics metric,
   this week against last, with the last 14 days), the activity timeline
   (today and the next two days) and projects (active ones with their next
   milestone). */
import { esc, icon, header, empty, money, dur, shortDate, plural, timeText } from "./kit.js";
import { R, H, list, saveHQ } from "./registry.js";
import { hqOf } from "./records.js";
import { allWidgets } from "./overview.js";
import { frame } from "./widgets.js";
import { sourcesFor } from "./bridge.js";
import { METRICS, periodsFor, compare, summarize } from "./analytics.js";
import { activityItems, SOURCES } from "./activity.js";
import { addDays } from "./recur.js";
import { DASH_TEMPLATES, MAX_DASHBOARDS, newDashboard, layoutFor, keyOf, moveIn, removeFrom, resizeIn, addTo, reorder } from "./dashboards.js";
import { pack, play, drag, snapshot, confirmTaps } from "./ccgrid.js";

const PHONE = "(max-width: 760px)";
const isPhone = () => typeof matchMedia === "function" && matchMedia(PHONE).matches;
const setP = (patch) => { const next = { ...(H.ctx().params || {}), ...patch }; for (const k of Object.keys(next)) if (next[k] === "" || next[k] == null) delete next[k]; H.setRouteParams(next); };
const deptAccent = (d) => d || "overview";

/* ── three new widgets ─────────────────────────────────────────────────── */

function metricInput(ctx) {
  const st = ctx.state, hq = hqOf(st), cur = hq.wealth.currency, accounts = list(st, "account");
  return { lib: st.library || {}, cats: hq.time.categories, today: ctx.today, now: Date.now(), src: sourcesFor(ctx), cur, curOf: (t) => accounts.find((a) => a.id === t.accountId)?.currency || cur };
}
const fmtVal = (v, unit, cur) => (v == null ? "—" : unit === "min" ? dur(Math.round(v)) : unit === "h" ? `${v} h` : unit === "money" ? money(v, cur, { cents: false }) : unit === "days" ? plural(Math.round(v), "day") : String(Math.round(v * 10) / 10));
function metricWidget(ctx, w, p) {
  const m = METRICS[p];
  if (!m) return frame("metric", w, { label: "Metric", ico: "chart", body: `<p class="w-empty">${icon("chart")}<span>Choose a metric for this widget on its dashboard (Edit → the widget's menu).</span></p>` });
  const inp = metricInput(ctx), cur = inp.cur;
  const c = compare(p, inp, periodsFor("week", ctx.today));
  const a = addDays(ctx.today, -13), s = summarize(p, inp, a, ctx.today);
  const vals = Object.entries(s.byDay).filter(([k]) => k >= a && k <= ctx.today).map(([, v]) => v).filter((v) => v != null);
  const max = Math.max(1, ...vals);
  const days = []; for (let k = a; k <= ctx.today; k = addDays(k, 1)) days.push([k, s.byDay[k]]);
  const bars = `<div class="dbm-bars" role="img" aria-label="${esc(`${m.label}, last 14 days: ${days.map(([k, v]) => `${shortDate(k)} ${v == null ? "no data" : fmtVal(v, m.unit, cur)}`).join("; ")}`)}">${days.map(([k, v]) => `<i class="${v == null ? "nd" : ""}${k === ctx.today ? " today" : ""}" style="height:${v == null ? 6 : Math.max(6, Math.round((v / max) * 100))}%" title="${esc(`${shortDate(k)}: ${v == null ? "no data" : fmtVal(v, m.unit, cur)}`)}"></i>`).join("")}</div>`;
  const delta = c?.comparable ? `${c.delta > 0 ? "+" : c.delta < 0 ? "−" : "±"}${fmtVal(Math.abs(c.delta), m.unit, cur)}${c.pct != null ? ` (${c.pct > 0 ? "+" : ""}${c.pct}%)` : ""} vs last week (${c.basis})` : (c?.why || "").replace(/\.$/, "");
  const body = `<div class="dbm"><div class="dbm-v"><b data-count>${esc(fmtVal(c?.cur?.value, m.unit, cur))}</b><span>${m.agg === "avg" ? "average " : ""}this week so far${c?.cur ? ` · ${c.cur.known} of ${c.cur.days} days recorded` : ""}</span></div>${bars}<p class="w-src">${delta ? `${esc(delta)}. ` : ""}${esc(m.zero)}</p></div>`;
  return frame(`metric-${p.replace(/\W/g, "")}`, w, { label: m.label, ico: "chart", href: `#/analytics?m=${encodeURIComponent(p)}`, body });
}
function timelineWidget(ctx, w) {
  const hq = hqOf(ctx.state), st = ctx.state, k = ctx.today;
  const d = { events: list(st, "event"), txns: list(st, "txn"), trips: list(st, "trip"), reservations: list(st, "reservation"), experiences: list(st, "experience"), interactions: list(st, "interaction"), people: list(st, "person"), projects: list(st, "project"), goals: list(st, "goal"), studies: list(st, "study"), topics: list(st, "topic"), docs: list(st, "doc"), appointments: list(st, "appointment"), labresults: [], vaccinations: [], decisions: list(st, "decision"), bridged: list(st, "bridged") };
  const items = activityItems(d, { from: k, to: addDays(k, 2), today: k, cur: hq.wealth.currency, privateOk: hq.privacy.searchSensitive !== false }).slice(0, w >= 2 ? 7 : 4);
  const body = items.length ? `<ul class="dbt">${items.map((x) => `<li style="--acc: var(--a-${SOURCES[x.src].dept}, var(--t3))"><span class="atl-mini" aria-hidden="true"></span><a href="${esc(x.href)}"><b>${esc(x.title)}</b><small>${x.date === k ? "Today" : shortDate(x.date)}${x.time ? ` · ${esc(timeText(x.time))}` : ""} · ${esc(SOURCES[x.src].label)}</small></a></li>`).join("")}</ul>`
    : `<p class="w-empty">${icon("timeline")}<span>Nothing recorded or planned for today and the next two days.</span></p>`;
  return frame("timeline", w, { label: "Timeline", ico: "timeline", href: "#/timeline", body });
}
function projectsWidget(ctx, w) {
  const k = ctx.today;
  const act = list(ctx.state, "project").filter((p) => p.status === "active").map((p) => ({ p, next: (p.milestones || []).filter((m) => !m.done).sort((a, b) => String(a.due || "9999").localeCompare(String(b.due || "9999")))[0], done: (p.milestones || []).filter((m) => m.done).length, total: (p.milestones || []).length }));
  const body = act.length ? `<ul class="dbp">${act.slice(0, w >= 2 ? 5 : 3).map(({ p, next, done, total }) => `<li><a href="#/projects"><b>${esc(p.title)}</b><small>${next ? `Next: ${esc(next.title)}${next.due ? ` · ${next.due < k ? "overdue since " : ""}${esc(shortDate(next.due))}` : ""}` : total ? "All milestones done" : "No milestones yet"}</small></a>${total ? `<span class="dbp-n">${done}/${total}</span>` : ""}</li>`).join("")}</ul>`
    : `<p class="w-empty">${icon("layers")}<span>No active projects. Projects you mark active appear here with their next milestone.</span></p>`;
  return frame("projects", w, { label: "Projects", ico: "layers", href: "#/projects", body });
}
R.widgets.metric = { label: "Metric", dept: "overview", ico: "chart", sizes: [1, 2, 3, 4], render: metricWidget, param: "metric", dashOnly: true };
R.widgets.timeline = { label: "Timeline", dept: "overview", ico: "timeline", sizes: [1, 2, 3, 4], render: timelineWidget };
R.widgets.projects = { label: "Projects", dept: "goals", ico: "layers", sizes: [1, 2], render: projectsWidget };

/* ── the page ──────────────────────────────────────────────────────────── */

const E = { editing: false, lib: "" };
const dashesOf = (st) => hqOf(st).dashboards || [];
function saveDashes(next) { const hq = hqOf(H.state()); saveHQ({ ...hq, dashboards: next }); }
function current(ctx) { const list = dashesOf(ctx.state); return list.find((d) => d.id === ctx.params?.id) || list[0] || null; }
function known() { const all = allWidgets(); return Object.fromEntries(Object.entries(all).map(([id, d]) => [id, { sizes: d.sizes, dept: d.dept }])); }
/** Save an edit to the layout of the device it was made on (a phone gets its own copy on its first change). */
function editLayout(dashId, fn) {
  const list = dashesOf(H.state()), phone = isPhone();
  saveDashes(list.map((d) => {
    if (d.id !== dashId) return d;
    const base = (phone ? d.layouts.mobile || d.layouts.desktop : d.layouts.desktop) || [];
    return { ...d, layouts: { ...d.layouts, [phone ? "mobile" : "desktop"]: fn(base) } };
  }));
}

function cell(ctx, x, i, n, editing, dash) {
  const all = allWidgets(), def = all[x.id];
  let html;
  try { html = def.render(ctx, x.w, x.p); } catch (e) { html = frame(x.id, x.w, { label: def.label, ico: def.ico, body: `<p class="w-empty">${icon("alert")}<span>This widget couldn't be drawn: ${esc(e.message)}</span></p>` }); }
  const k = keyOf(x), label = def.param === "metric" ? `Metric: ${METRICS[x.p]?.label || "choose one"}` : def.label, phone = isPhone();
  const opts = phone ? (def.sizes.includes(1) ? [[1, "½", "Half width"], [4, "Full", "Full width"]] : []) : def.sizes.length > 1 ? def.sizes.map((s) => [s, ["", "S", "M", "L", "XL"][s], `${["", "Quarter", "Half", "Three quarters", "Full"][s]} width`]) : [];
  const tools = editing ? `<div class="cc-tools">
      <span class="cc-grip" aria-hidden="true" title="Drag to move">${icon("grip")}</span>
      <span class="cc-name">${esc(label)}</span>
      ${def.param === "metric" ? `<select class="dbx-sel" data-act-change="dbx-param" data-d="${esc(dash.id)}" data-k="${esc(k)}" aria-label="Metric for this widget">${Object.entries(METRICS).map(([id, m]) => `<option value="${id}"${id === x.p ? " selected" : ""}>${esc(m.label)}</option>`).join("")}</select>` : ""}
      ${opts.length ? `<span class="seg sm" role="group" aria-label="Width">${opts.map(([s, l, a]) => `<button type="button" data-act="dbx-size" data-d="${esc(dash.id)}" data-k="${esc(k)}" data-v="${s}" aria-pressed="${s === x.w}" aria-label="${a}">${l}</button>`).join("")}</span>` : ""}
      <button type="button" class="nav" data-act="dbx-move" data-d="${esc(dash.id)}" data-k="${esc(k)}" data-v="-1"${i === 0 ? " disabled" : ""} aria-label="Move ${esc(label)} earlier">←</button>
      <button type="button" class="nav" data-act="dbx-move" data-d="${esc(dash.id)}" data-k="${esc(k)}" data-v="1"${i === n - 1 ? " disabled" : ""} aria-label="Move ${esc(label)} later">→</button>
      <button type="button" class="nav cc-rm" data-act="dbx-remove" data-d="${esc(dash.id)}" data-k="${esc(k)}" aria-label="Remove ${esc(label)}">${icon("x")}</button>
    </div>` : "";
  return `<div class="cc-cell w-${x.w}${editing ? " editing" : ""}" data-w="${esc(k)}" style="--acc:var(--a-${deptAccent(def.dept)})">${tools}${html}</div>`;
}

/** The widget library: every widget not on this board (metrics always addable), by department, with a preview. */
function library(ctx, dash, layout) {
  const hq = hqOf(ctx.state), all = allWidgets(), on = new Set(layout.map((x) => x.id));
  const avail = Object.entries(all).filter(([id, d]) => (d.param || !on.has(id)) && hq.departments[d.dept || "overview"] !== false && !["departments"].includes(id));
  const pv = E.lib && all[E.lib] ? E.lib : "";
  let preview = "";
  if (pv) { try { preview = all[pv].render(ctx, 2, all[pv].param === "metric" ? "time.recorded" : undefined); } catch { preview = ""; } }
  return `<section class="card dbx-lib" aria-label="Add widgets">
    <div class="cardhead"><h2 data-ico="plus">Add widgets</h2><span class="hint small">${isPhone() ? "Changes here make a phone layout for this dashboard; your desktop layout stays as it is." : "Drag a widget by its handle, or use the arrows. A phone keeps its own layout once you change it there."}</span></div>
    <div class="dbx-chips">${avail.map(([id, d]) => `<span class="dbx-item${pv === id ? " on" : ""}" style="--acc:var(--a-${deptAccent(d.dept)})"><button type="button" class="cap-chip" data-act="dbx-preview" data-w="${id}" aria-pressed="${pv === id}">${icon(d.ico || "grid")}<span>${esc(d.label)}</span></button><button type="button" class="iconbtn dbx-add" data-act="dbx-add" data-d="${esc(dash.id)}" data-w="${id}" aria-label="Add ${esc(d.label)}">${icon("plus")}</button></span>`).join("")}</div>
    ${pv ? `<div class="dbx-pv"><p class="hs-l">Preview: ${esc(all[pv].label)}</p><div class="dbx-pvc">${preview}</div><button type="button" class="btn sm primary" data-act="dbx-add" data-d="${esc(dash.id)}" data-w="${pv}">${icon("plus")}<span>Add to ${esc(dash.name)}</span></button></div>` : ""}
  </section>`;
}

function gallery(ctx, first) {
  return `<section class="card dbx-gal"><div class="cardhead"><h2 data-ico="layout">${first ? "Make a dashboard" : "New dashboard"}</h2>${first ? "" : `<button type="button" class="linkbtn" data-act="dbx-new-cancel">Cancel</button>`}</div>
    ${first ? `<p class="hint">Your Overview stays as it is and needs no setup. Dashboards are extra boards for a purpose: pick a starting point, then add, remove, move and resize widgets.</p>` : ""}
    <div class="dbx-tpls">${Object.entries(DASH_TEMPLATES).map(([k, t]) => `<button type="button" class="dbx-tpl" data-act="dbx-create" data-t="${k}"><b>${esc(t.name)}</b><span>${esc(t.blurb)}</span><small>${t.widgets.map(([id, , p]) => esc(id === "metric" ? METRICS[p]?.label || "Metric" : allWidgets()[id]?.label || "")).filter(Boolean).slice(0, 6).join(" · ")}</small></button>`).join("")}
      <button type="button" class="dbx-tpl blank" data-act="dbx-create" data-t=""><b>Blank</b><span>Start empty and add widgets from the library.</span></button></div>
  </section>`;
}

R.pages.dashboards = {
  title: "Dashboards",
  render: (ctx) => {
    const list = dashesOf(ctx.state), d = current(ctx), hq = hqOf(ctx.state);
    const head = header(ctx, { title: "Dashboards", sub: "Boards of widgets for a purpose, beside your Overview.", actions: d ? `<button type="button" class="btn${E.editing ? " primary" : ""}" data-act="dbx-edit" aria-pressed="${E.editing}">${icon(E.editing ? "check" : "edit")}<span>${E.editing ? "Done" : "Edit"}</span></button>` : "" });
    if (!d || ctx.params?.new === "1") return `${head}${list.length ? tabs(list, d) : ""}${gallery(ctx, !list.length)}`;
    const layout = layoutFor(d, { phone: isPhone(), known: known(), departments: hq.departments });
    return `${head}${tabs(list, d)}
      ${E.editing ? `<div class="dbx-bar"><form data-form="dbx-name" data-d="${esc(d.id)}" class="dbx-name"><label class="sr-only" for="dbx-n">Dashboard name</label><span class="kx-sv"><input id="dbx-n" name="name" value="${esc(d.name)}" maxlength="40"></span><button class="btn sm">Rename</button></form>
        <button type="button" class="btn sm ghost" data-act="dbx-dup" data-d="${esc(d.id)}"${list.length >= MAX_DASHBOARDS ? " disabled" : ""}>${icon("copy")}<span>Duplicate</span></button>
        ${isPhone() && d.layouts.mobile ? `<button type="button" class="btn sm ghost" data-act="dbx-phone-reset" data-d="${esc(d.id)}">Use the desktop layout on phones</button>` : ""}
        <button type="button" class="btn sm ghost danger" data-act="dbx-del" data-d="${esc(d.id)}">${icon("trash")}<span>Delete</span></button></div>` : ""}
      ${layout.length ? `<div class="cc-grid dbx-grid${E.editing ? " editing" : ""}">${layout.map((x, i) => cell(ctx, x, i, layout.length, E.editing, d)).join("")}</div>`
        : `<section class="card">${empty({ ico: "layout", title: "This dashboard is empty", text: "Add widgets from the library below.", action: E.editing ? "" : `<button type="button" class="btn primary" data-act="dbx-edit">${icon("plus")}<span>Add widgets</span></button>` })}</section>`}
      ${E.editing ? library(ctx, d, layout) : ""}`;
  },
  mount: (view) => {
    const grid = view.querySelector(".dbx-grid");
    if (!grid) return;
    pack(grid); play(grid);
    if (!E.editing) { confirmTaps(grid); return; }
    const d = current(H.ctx());
    drag(grid, (keys, dropped) => { snapshot(grid, dropped); editLayout(d.id, (l) => reorder(l, keys)); });
  },
};
function tabs(list, d) {
  return `<nav class="dbx-tabs" aria-label="Dashboards">${list.map((x) => `<button type="button" class="dbx-tab${d && x.id === d.id && H.ctx().params?.new !== "1" ? " on" : ""}" data-act="dbx-open" data-d="${esc(x.id)}" aria-current="${d && x.id === d.id ? "page" : "false"}">${esc(x.name)}</button>`).join("")}${list.length < MAX_DASHBOARDS ? `<button type="button" class="dbx-tab add" data-act="dbx-new" aria-label="New dashboard">${icon("plus")}<span>New</span></button>` : ""}</nav>`;
}

const newId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
R.acts["dbx-open"] = (el) => { E.editing = false; E.lib = ""; setP({ id: el.dataset.d, new: "" }); return false; };
R.acts["dbx-new"] = () => { E.editing = false; setP({ new: "1" }); return false; };
R.acts["dbx-new-cancel"] = () => { setP({ new: "" }); return false; };
R.acts["dbx-create"] = (el) => {
  const list = dashesOf(H.state());
  if (list.length >= MAX_DASHBOARDS) { H.toast(`Up to ${MAX_DASHBOARDS} dashboards`); return false; }
  const d = newDashboard(el.dataset.t, newId());
  saveDashes([...list, d]);
  E.editing = !el.dataset.t; E.lib = "";
  setP({ id: d.id, new: "" });
  H.toast(`Made "${d.name}"`);
  return false;
};
R.acts["dbx-edit"] = () => { E.editing = !E.editing; E.lib = ""; return true; };
R.acts["dbx-move"] = (el) => { editLayout(el.dataset.d, (l) => moveIn(l, el.dataset.k, Number(el.dataset.v))); return false; };
R.acts["dbx-size"] = (el) => { editLayout(el.dataset.d, (l) => resizeIn(l, el.dataset.k, Number(el.dataset.v))); return false; };
R.acts["dbx-remove"] = (el) => {
  const before = dashesOf(H.state());
  editLayout(el.dataset.d, (l) => removeFrom(l, el.dataset.k));
  H.toast("Widget removed", { label: "Undo", run: () => saveDashes(before) });
  return false;
};
R.acts["dbx-preview"] = (el) => { E.lib = E.lib === el.dataset.w ? "" : el.dataset.w; return true; };
R.acts["dbx-add"] = (el) => {
  const def = allWidgets()[el.dataset.w];
  if (!def) return false;
  const w = isPhone() ? (def.sizes.includes(1) ? 1 : 4) : def.sizes.includes(2) ? 2 : def.sizes[0];
  const used = new Set((current(H.ctx())?.layouts.desktop || []).filter((x) => x.id === "metric").map((x) => x.p));
  const p = def.param === "metric" ? Object.keys(METRICS).find((m) => !used.has(m)) : undefined;
  editLayout(el.dataset.d, (l) => addTo(l, el.dataset.w, w, p));
  E.lib = "";
  H.toast(`Added ${def.label}`);
  return false;
};
R.acts["dbx-param"] = (el) => { if (METRICS[el.value]) editLayout(el.dataset.d, (l) => l.map((x) => (keyOf(x) === el.dataset.k ? { ...x, p: el.value } : x)).filter((x, i, a) => a.findIndex((y) => keyOf(y) === keyOf(x)) === i)); return false; };
R.acts["dbx-dup"] = (el) => {
  const list = dashesOf(H.state()), d = list.find((x) => x.id === el.dataset.d);
  if (!d || list.length >= MAX_DASHBOARDS) return false;
  const copy = { ...structuredClone(d), id: newId(), name: `${d.name} (copy)`.slice(0, 40) };
  saveDashes([...list, copy]); setP({ id: copy.id }); H.toast("Duplicated");
  return false;
};
R.acts["dbx-phone-reset"] = (el) => { saveDashes(dashesOf(H.state()).map((d) => (d.id === el.dataset.d ? { ...d, layouts: { ...d.layouts, mobile: null } } : d))); return false; };
R.acts["dbx-del"] = (el) => {
  const before = dashesOf(H.state()), d = before.find((x) => x.id === el.dataset.d);
  if (!d || !confirm(`Delete the dashboard "${d.name}"? Its widgets' records aren't touched.`)) return false;
  saveDashes(before.filter((x) => x.id !== d.id));
  E.editing = false;
  setP({ id: "" });
  H.toast("Dashboard deleted", { label: "Undo", run: () => saveDashes(before) });
  return false;
};
R.forms["dbx-name"] = (f) => { const name = f.elements.name.value.trim().slice(0, 40); if (!name) return false; saveDashes(dashesOf(H.state()).map((d) => (d.id === f.dataset.d ? { ...d, name } : d))); H.toast("Renamed"); };

R.quick.push({ id: "dashboards", label: "Open dashboards", icon: "layout", dept: "overview", act: "go-dashboards", words: "dashboard board widgets" });
R.acts["go-dashboards"] = () => { location.hash = "#/dashboards"; return false; };
