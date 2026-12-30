/* ──────────────────────────────────────────────────────────────────────────
   The Life Map page (#/lifemap). You in the middle, the areas of your life
   around you, and — as you open them — your goals, subgoals, milestones and
   habits, with dashed lines for goals you've related and arrows for ones
   that wait on others. Everything on it is a real record; the details panel
   edits those records (milestones, subgoals, links) directly.

   Map: drag to move, scroll or pinch to zoom, click (or Enter) to open a
   node. Expanding grows the branch out of its parent; nothing else moves.
   Focus mode dims everything outside one branch. The list view is the same
   tree as nested lists (the default on a phone, and the accessible way in).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, empty, plural, shortDate } from "./kit.js";
import { R, H, list, byId, patchRecord, saveHQ } from "./registry.js";
import { hqOf, GOAL_AREAS } from "./records.js";
import { DEPARTMENTS } from "./depts.js";
import { buildMap, layoutMap, pathTo, searchMap, HORIZONS, LABEL_MAX } from "./lifemap.js";
import { explainProgress, habitStatus } from "./goals.js";
import { sourcesFor } from "./bridge.js";
import { frame, ring } from "./widgets.js";
import { celebrate, motionLevel } from "../motion.js";

/* the map's own state survives redraws (a record saved elsewhere redraws the page) */
const M = { expanded: new Set(), sel: "root", focus: null, horizon: "all", mode: null, view: null, shown: new Set(), positions: new Map() };
const phone = () => typeof matchMedia === "function" && matchMedia("(max-width: 760px)").matches;
const HORIZON_LABEL = { all: "All", week: "Week", month: "Month", quarter: "Quarter", year: "Year", "multi-year": "Multi-year", open: "Open" };
const deptIcon = (dept) => DEPARTMENTS.find((d) => d.id === dept)?.icon || "goals";
const trunc = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function mapFor(ctx) {
  const hq = hqOf(ctx.state);
  return buildMap({ goals: list(ctx.state, "goal"), habits: list(ctx.state, "habit"), hidden: hq.lifemap.hidden, horizon: M.horizon, src: sourcesFor(ctx), name: hq.profile.name || "You", today: ctx.today });
}
const descendants = (map, id) => { const out = new Set([id]); const walk = (x) => map.nodes.get(x)?.children.forEach((c) => { out.add(c); walk(c); }); walk(id); return out; };

/* ── the map (SVG) ─────────────────────────────────────────────────────── */

function nodeSvg(n, map) {
  const kids = map.nodes.get(n.id)?.children.length || 0;
  const open = M.expanded.has(n.id);
  const C = 2 * Math.PI * (n.r + 5);
  const focusSet = M.focus ? descendants(map, M.focus) : null;
  const dim = focusSet && !focusSet.has(n.id) && n.id !== "root";
  const cls = `lm-node k-${n.kind}${M.sel === n.id ? " sel" : ""}${dim ? " dim" : ""}${n.done || n.status === "completed" ? " done" : ""}${n.frac == null && n.kind === "area" && !kids ? " empty" : ""}`;
  const label = n.kind === "root" ? "" : `<text class="lm-t" y="${n.r + 17}">${esc(trunc(n.label, n.kind === "area" ? LABEL_MAX.area : LABEL_MAX.other))}</text>${n.kind !== "area" && n.sub ? `<text class="lm-s" y="${n.r + 31}">${esc(trunc(n.sub, LABEL_MAX.sub))}</text>` : ""}`;
  const inner = n.kind === "root"
    ? `<text class="lm-rt" y="-2">${esc(trunc(n.label, 12))}</text><text class="lm-rs" y="17">${n.frac == null ? "Your life" : `${Math.round(n.frac * 100)}% on measured goals`}</text>`
    : n.kind === "area" ? `<svg class="lm-ico" x="-11" y="-11" width="22" height="22" viewBox="0 0 20 20" aria-hidden="true">${icon(deptIcon(n.dept)).replace(/^<svg[^>]*>|<\/svg>$/g, "")}</svg>`
    : n.kind === "milestone" ? (n.done ? `<path class="lm-ck" d="M-5 0l3.5 3.5L5.5-4"/>` : "")
    : n.kind === "habit" ? `<circle class="lm-hd" r="3.2"/>` : "";
  const badge = kids && n.kind !== "root" && n.kind !== "milestone" ? `<g class="lm-b" transform="translate(${(n.r * 0.72).toFixed(1)} ${(-n.r * 0.72).toFixed(1)})"><circle r="9"/><text y="3.5">${open ? "−" : kids}</text></g>` : "";
  return `<g class="${cls}" data-n="${esc(n.id)}" transform="translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})" style="--nc:var(--a-${n.dept || "goals"})" tabindex="0" role="button" aria-label="${esc(`${n.label}${n.sub ? `, ${n.sub}` : ""}${kids ? `, ${open ? "open" : `${kids} inside`}` : ""}`)}"${kids ? ` aria-expanded="${open}"` : ""}>
    <circle class="lm-halo" r="${n.r + 11}"/><circle class="lm-disc" r="${n.r}"/>
    ${n.frac != null ? `<circle class="lm-prog" r="${n.r + 5}" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - n.frac)).toFixed(1)}" transform="rotate(-90)"/>` : ""}
    ${inner}${badge}${label}</g>`;
}
function edgePath(a, b) {
  // bend along the radii: out of the parent, into the child
  const k1 = a.depth === 0 ? 0 : 0.18, k2 = 0.12;
  const c1 = [a.x + (b.x - a.x) * 0.35 + a.x * k1 * 0.2, a.y + (b.y - a.y) * 0.35 + a.y * k1 * 0.2];
  const c2 = [b.x - (b.x - a.x) * 0.35 - b.x * k2 * 0.1, b.y - (b.y - a.y) * 0.35 - b.y * k2 * 0.1];
  return `M${a.x.toFixed(1)} ${a.y.toFixed(1)} C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}
function mapSvg(map) {
  const L = layoutMap(map, M.expanded);
  const at = new Map(L.nodes.map((n) => [n.id, n]));
  const focusSet = M.focus ? descendants(map, M.focus) : null;
  // the way from you to what's open is drawn brighter, and so are the open node's own branches
  const onPath = new Set([...pathTo(map, M.sel), M.sel]);
  const edges = L.edges.map((e) => { const a = at.get(e.from), b = at.get(e.to); return a && b ? `<path class="lm-e${focusSet && !focusSet.has(e.to) ? " dim" : ""}${onPath.has(e.to) ? " on" : e.from === M.sel && M.sel !== "root" ? " kid" : ""}" data-to="${esc(e.to)}" d="${edgePath(a, b)}" style="--nc:var(--a-${b.dept || "goals"})" pathLength="1"/>` : ""; }).join("");
  const links = L.links.map((l) => { const a = at.get(l.a), b = at.get(l.b); return `<path class="lm-l ${l.kind}" d="M${a.x.toFixed(1)} ${a.y.toFixed(1)} Q 0 0 ${b.x.toFixed(1)} ${b.y.toFixed(1)}"${l.kind === "depends" ? ` marker-end="url(#lm-arrow)"` : ""}/>`; }).join("");
  const nodes = [...L.nodes].sort((a, b) => a.depth - b.depth).map((n) => nodeSvg(n, map)).join("");
  M.layout = L;
  return `<svg class="lm-svg" aria-label="Life Map" role="group"><defs><marker id="lm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z"/></marker></defs>
    <g class="lm-world"><g class="lm-edges">${edges}</g><g class="lm-links">${links}</g><g class="lm-nodes">${nodes}</g></g></svg>`;
}

/* ── the list view: the same tree, nested ──────────────────────────────── */

function listTree(map, id = "root", lvl = 1) {
  const n = map.nodes.get(id);
  const kids = n.children;
  const pct = n.frac != null ? `<em class="lm-pct">${Math.round(n.frac * 100)}%</em>` : "";
  const row = `<button type="button" class="lm-li k-${n.kind}${M.sel === id ? " sel" : ""}" data-act="lm-select" data-n="${esc(id)}" style="--nc:var(--a-${n.dept || "goals"})"><i class="lm-dot"></i><span><b>${esc(n.label)}</b>${n.sub ? `<small>${esc(n.sub)}</small>` : ""}</span>${pct}</button>`;
  if (!kids.length) return `<li role="treeitem" aria-level="${lvl}">${row}</li>`;
  const open = id === "root" || M.expanded.has(id);
  return `<li role="treeitem" aria-level="${lvl}" aria-expanded="${open}">
    <div class="lm-lr"><button type="button" class="lm-tg" data-act="lm-toggle" data-n="${esc(id)}" aria-label="${open ? "Close" : "Open"} ${esc(n.label)}">${icon("chevron")}</button>${row}</div>
    ${open ? `<ul role="group">${kids.map((c) => listTree(map, c, lvl + 1)).join("")}</ul>` : ""}</li>`;
}

/* ── the details panel ─────────────────────────────────────────────────── */

function details(ctx, map) {
  const n = map.nodes.get(M.sel) || map.root;
  const hq = hqOf(ctx.state);
  const src = sourcesFor(ctx);
  // focus on this node's branch; a leaf (nothing under it) focuses on the branch it belongs to
  const fid = n.children.length || !n.parent || n.parent === "root" ? n.id : n.parent;
  const focusBtn = n.kind !== "root" ? `<button type="button" class="btn sm ghost" data-act="lm-focus" data-n="${esc(fid)}">${M.focus === fid ? "Leave focus" : fid === n.id ? "Focus on this" : "Focus on its branch"}</button>` : "";
  const kidsOf = (kind) => n.children.map((c) => map.nodes.get(c)).filter((c) => c.kind === kind);
  if (n.kind === "root") {
    const areas = n.children.map((c) => map.nodes.get(c));
    const goals = [...map.nodes.values()].filter((x) => x.kind === "goal");
    const hidden = hq.lifemap.hidden;
    const year = ctx.today.slice(0, 4) >= "2027" ? ctx.today.slice(0, 4) : "2027";
    return `<div class="lm-d"><p class="lm-eye">Your life at a glance</p><h3>${esc(n.label)}</h3>
      <p class="lm-x">${plural(goals.length, "goal")} across ${plural(areas.filter((a) => a.children.length).length, "area")}${n.frac != null ? `; measured goals average ${Math.round(n.frac * 100)}%` : ""}. Open an area to see what's in it.</p>
      <ul class="lm-areas">${areas.map((a) => `<li><button type="button" class="linkish" data-act="lm-select" data-n="${esc(a.id)}" style="--nc:var(--a-${a.dept})"><i class="lm-dot"></i>${esc(a.label)}<em>${a.children.length ? plural(a.children.length, "item") : "empty"}</em></button></li>`).join("")}</ul>
      <div class="lm-acts"><a class="btn sm" href="#/plan?y=${year}">${icon("target")}<span>Plan ${year}</span></a><button type="button" class="btn sm ghost" data-act="lm-expand-all">Open every area</button></div>
      ${hidden.length ? `<p class="hint small">Hidden areas: ${hidden.map((a) => `<button type="button" class="linkbtn" data-act="lm-unhide" data-a="${esc(a)}">${esc(GOAL_AREAS.find((x) => x.id === a)?.name || a)}</button>`).join(", ")} (show again)</p>` : ""}</div>`;
  }
  if (n.kind === "area") {
    const objective = Object.entries(hq.plans || {}).sort().reverse().map(([y, p]) => p.objectives?.[n.area] ? `${y}: ${p.objectives[n.area]}` : "").find(Boolean);
    const goals = kidsOf("goal"), habits = kidsOf("habit");
    return `<div class="lm-d" style="--nc:var(--a-${n.dept})"><p class="lm-eye">Area</p><h3>${esc(n.label)}</h3>
      ${n.frac != null ? `<div class="lm-pr">${ring(n.frac, { size: 56, stroke: 6, color: `var(--a-${n.dept})`, mid: `<b>${Math.round(n.frac * 100)}</b>` })}<p class="lm-x">The average of this area's measured goals. Qualitative goals and empty ones aren't counted as zero.</p></div>` : `<p class="lm-x">${goals.length ? "None of these goals has a measured progress yet." : "Nothing here yet."}</p>`}
      ${objective ? `<p class="lm-obj">${icon("target")}<span>${esc(objective)}</span></p>` : ""}
      ${goals.length ? `<h4>Goals</h4><ul class="lm-kids">${goals.map((g) => `<li><button type="button" class="linkish" data-act="lm-select" data-n="${esc(g.id)}">${esc(g.label)}<em>${esc(g.sub || "")}</em></button></li>`).join("")}</ul>` : ""}
      ${habits.length ? `<h4>Habits</h4><ul class="lm-kids">${habits.map((h) => `<li><button type="button" class="linkish" data-act="lm-select" data-n="${esc(h.id)}">${esc(h.label)}</button></li>`).join("")}</ul>` : ""}
      <div class="lm-acts"><button type="button" class="btn sm primary" data-act="hq-new" data-kind="goal" data-preset='${esc(JSON.stringify({ area: n.area, status: "active", start: ctx.today, measure: "milestones", horizon: M.horizon !== "all" ? M.horizon : "quarter" }))}'>${icon("plus")}<span>Add a goal here</span></button>${focusBtn}<a class="btn sm ghost" href="#/${esc(n.page || "goals")}">Open ${esc(n.label)}</a><button type="button" class="btn sm ghost" data-act="lm-hide" data-a="${esc(n.area)}">Hide area</button></div></div>`;
  }
  if (n.kind === "goal") {
    const g = byId(ctx.state, "goal", n.rec.id) || n.rec;
    const ms = g.milestones || [];
    const subs = kidsOf("goal"), habits = kidsOf("habit");
    const related = (g.related || []).map((id) => byId(ctx.state, "goal", id)).filter(Boolean);
    const linkable = list(ctx.state, "goal").filter((x) => x.id !== g.id && !(g.related || []).includes(x.id) && x.status !== "archived");
    return `<div class="lm-d" style="--nc:var(--a-${n.dept})"><p class="lm-eye">${esc(GOAL_AREAS.find((a) => a.id === g.area)?.name || "Goal")} · ${esc(HORIZON_LABEL[g.horizon] || g.horizon)}${g.target ? ` · by ${esc(shortDate(g.target))}` : ""}</p><h3>${esc(g.title)}</h3>
      <div class="lm-pr">${ring(n.frac, { size: 56, stroke: 6, color: `var(--a-${n.dept})`, mid: n.frac == null ? "" : `<b>${Math.round(n.frac * 100)}</b>` })}<p class="lm-x">${esc(explainProgress(g, src))}</p></div>
      ${ms.length ? `<h4>Milestones</h4><ul class="lm-ms">${ms.map((m) => `<li><button type="button" class="ck${m.done ? " on" : ""}" data-act="lm-ms" data-g="${esc(g.id)}" data-m="${esc(m.id)}" aria-pressed="${!!m.done}" aria-label="${esc(`${m.done ? "Undo" : "Done"}: ${m.title}`)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg></button><span>${esc(m.title)}${m.due ? `<em>${esc(shortDate(m.due))}</em>` : ""}</span></li>`).join("")}</ul>` : ""}
      <form class="lm-add" data-form="lm-ms-add" data-g="${esc(g.id)}"><input name="t" maxlength="200" placeholder="Add a milestone" aria-label="Add a milestone" autocomplete="off"><button type="submit" class="btn sm">Add</button></form>
      ${subs.length ? `<h4>Subgoals</h4><ul class="lm-kids">${subs.map((s) => `<li><button type="button" class="linkish" data-act="lm-select" data-n="${esc(s.id)}">${esc(s.label)}<em>${esc(s.sub || "")}</em></button></li>`).join("")}</ul>` : ""}
      ${habits.length ? `<h4>Supporting habits</h4><ul class="lm-kids">${habits.map((h) => { const s = habitStatus(h.rec, ctx.today, src); return `<li><span>${esc(h.label)}<em>${s.weekTarget ? `${s.weekMet}/${s.weekTarget} this week` : s.metToday ? "done today" : ""}</em></span></li>`; }).join("")}</ul>` : ""}
      <h4>Related goals</h4>
      ${related.length ? `<div class="lm-rel">${related.map((r) => `<span class="lm-chip"><button type="button" class="linkish" data-act="lm-select" data-n="goal:${esc(r.id)}">${esc(r.title)}</button><button type="button" class="lm-x-btn" data-act="lm-unlink" data-g="${esc(g.id)}" data-o="${esc(r.id)}" aria-label="Unlink ${esc(r.title)}">${icon("x")}</button></span>`).join("")}</div>` : `<p class="hint small">None yet. Linking goals draws a line between them on the map.</p>`}
      ${linkable.length ? `<form class="lm-add" data-form="lm-link" data-g="${esc(g.id)}"><select name="o" aria-label="Relate another goal"><option value="">Relate another goal…</option>${linkable.map((x) => `<option value="${esc(x.id)}">${esc(x.title)}</option>`).join("")}</select><button type="submit" class="btn sm">Link</button></form>` : ""}
      ${g.motivation ? `<p class="lm-why">“${esc(g.motivation)}”</p>` : ""}
      <div class="lm-acts"><button type="button" class="btn sm" data-act="hq-edit" data-kind="goal" data-id="${esc(g.id)}">${icon("edit")}<span>Edit</span></button><button type="button" class="btn sm ghost" data-act="hq-new" data-kind="goal" data-preset='${esc(JSON.stringify({ parent: g.id, area: g.area, status: "active", start: ctx.today, measure: "milestones", horizon: g.horizon === "year" ? "quarter" : g.horizon === "quarter" ? "month" : "week" }))}'>${icon("plus")}<span>Add a subgoal</span></button>${focusBtn}</div></div>`;
  }
  if (n.kind === "milestone") {
    return `<div class="lm-d" style="--nc:var(--a-${n.dept})"><p class="lm-eye">Milestone</p><h3>${esc(n.label)}</h3><p class="lm-x">${n.done ? `Done${n.rec.doneOn ? ` on ${esc(shortDate(n.rec.doneOn))}` : ""}.` : n.rec.due ? `Due ${esc(shortDate(n.rec.due))}.` : "No date."}</p>
      <div class="lm-acts"><button type="button" class="btn sm primary" data-act="lm-ms" data-g="${esc(n.goalId)}" data-m="${esc(n.rec.id)}">${n.done ? "Mark not done" : "Mark done"}</button><button type="button" class="btn sm ghost" data-act="lm-select" data-n="goal:${esc(n.goalId)}">Its goal</button></div></div>`;
  }
  const h = n.rec;
  const s = habitStatus(h, ctx.today, src);
  return `<div class="lm-d" style="--nc:var(--a-${n.dept})"><p class="lm-eye">Habit</p><h3>${esc(n.label)}</h3><p class="lm-x">${h.link ? `Counted from ${esc(h.link)}; nothing to tick.` : s.metToday ? "Done today." : s.scheduledToday ? "Due today." : "Not due today."}${s.weekTarget ? ` ${s.weekMet} of ${s.weekTarget} this week.` : s.run > 1 ? ` ${s.run} in a row.` : ""}</p>
    <div class="lm-acts">${!h.link && h.kind === "check" && s.scheduledToday ? `<button type="button" class="btn sm primary" data-act="habit-tick" data-id="${esc(h.id)}">${s.metToday ? "Undo today" : "Done today"}</button>` : ""}<a class="btn sm ghost" href="#/habits">Habits</a></div></div>`;
}

/* ── the page ──────────────────────────────────────────────────────────── */

R.pages.lifemap = {
  title: "Life Map",
  render: (ctx) => {
    if (M.mode == null) M.mode = phone() ? "list" : "map";
    const map = mapFor(ctx);
    if (!map.nodes.has(M.sel)) M.sel = "root";
    if (M.focus && !map.nodes.has(M.focus)) M.focus = null;
    const goals = [...map.nodes.values()].filter((n) => n.kind === "goal").length;
    const bar = `<div class="lm-bar">
      <div class="lm-search"><span class="lm-sicon">${icon("search")}</span><input type="search" data-lm-search placeholder="Find a goal, habit or area" aria-label="Search the map" autocomplete="off"><ul class="lm-results" data-lm-results hidden></ul></div>
      <span class="seg" role="group" aria-label="Time horizon">${["all", "week", "month", "quarter", "year"].map((h) => `<button type="button" data-act="lm-horizon" data-v="${h}" aria-pressed="${M.horizon === h}">${HORIZON_LABEL[h]}</button>`).join("")}</span>
      ${M.mode === "map" ? `<span class="lm-zoom"><button type="button" class="nav" data-lm-zoom="-1" aria-label="Zoom out">−</button><button type="button" class="nav" data-lm-zoom="0" aria-label="Fit everything">${icon("grid")}</button><button type="button" class="nav" data-lm-zoom="1" aria-label="Zoom in">+</button></span>` : ""}
      <span class="seg" role="group" aria-label="View"><button type="button" data-act="lm-mode" data-v="map" aria-pressed="${M.mode === "map"}">Map</button><button type="button" data-act="lm-mode" data-v="list" aria-pressed="${M.mode === "list"}">List</button></span>
    </div>`;
    const stage = M.mode === "map"
      ? `<div class="lm-stage" data-lm-stage>${mapSvg(map)}${M.focus ? `<button type="button" class="btn sm lm-unfocus" data-act="lm-focus" data-n="${esc(M.focus)}">Leave focus</button>` : ""}<p class="lm-hint">Drag to move · scroll or pinch to zoom · click a circle to open it</p></div>`
      : `<div class="lm-listwrap card"><ul class="lm-tree" role="tree" aria-label="Life Map">${listTree(map)}</ul></div>`;
    return `${header(ctx, { title: "Life Map", sub: goals ? `${plural(goals, "goal")}${M.horizon !== "all" ? ` with a ${HORIZON_LABEL[M.horizon].toLowerCase()} horizon` : ""}, by area. Built from your goals, milestones and habits.` : "Your areas of life. Add goals to grow the map." })}
      ${bar}<div class="lm-wrap ${M.mode}">${stage}<section class="card lm-side" role="complementary" aria-label="Details" aria-live="polite">${details(ctx, map)}</section></div>`;
  },
  mount: (view) => mountMap(view),
};

/* ── pan, zoom, pinch, select, search ──────────────────────────────────── */

function applyView(world) {
  if (!world || !M.view) return;
  world.setAttribute("transform", `translate(${M.view.x.toFixed(1)} ${M.view.y.toFixed(1)}) scale(${M.view.k.toFixed(3)})`);
  world.style.setProperty("--lmk", M.view.k.toFixed(3)); // labels grow as you zoom out, so they stay readable
  // level of detail: zoomed out, the second lines and milestone names step back (they return on zoom, hover, focus or selection)
  world.ownerSVGElement?.classList.toggle("far", M.view.k < 0.72);
}
function fitView(stage, ids = null) {
  const r = stage.getBoundingClientRect();
  const ns = (M.layout?.nodes || []).filter((n) => !ids || ids.has(n.id));
  if (!ns.length || !r.width) return { x: r.width / 2, y: r.height / 2, k: 1 };
  const xs = ns.flatMap((n) => [n.x - n.r - 96, n.x + n.r + 96]), ys = ns.flatMap((n) => [n.y - n.r - 20, n.y + n.r + 96]); // room below for the label and the hint line
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.max(0.25, Math.min(1.25, r.width / (x1 - x0), r.height / (y1 - y0)));
  return { k, x: r.width / 2 - ((x0 + x1) / 2) * k, y: r.height / 2 - ((y0 + y1) / 2) * k };
}
/** The view that shows these nodes with the least change: pan if they fit at this zoom, else zoom out to fit. Null when they're already in view. */
function revealView(stage, ids) {
  const r = stage.getBoundingClientRect(), v = M.view;
  const ns = (M.layout?.nodes || []).filter((n) => ids.has(n.id));
  if (!ns.length || !r.width || !v) return null;
  const pad = 28;
  const bx0 = Math.min(...ns.map((n) => n.x - n.r - 96)), bx1 = Math.max(...ns.map((n) => n.x + n.r + 96));
  const by0 = Math.min(...ns.map((n) => n.y - n.r - 20)), by1 = Math.max(...ns.map((n) => n.y + n.r + 70));
  const k = Math.max(0.25, Math.min(v.k, (r.width - 2 * pad) / (bx1 - bx0), (r.height - 2 * pad) / (by1 - by0)));
  if (k < v.k - 1e-6) return { k, x: r.width / 2 - ((bx0 + bx1) / 2) * k, y: r.height / 2 - ((by0 + by1) / 2) * k };
  const sx0 = bx0 * k + v.x, sx1 = bx1 * k + v.x, sy0 = by0 * k + v.y, sy1 = by1 * k + v.y;
  const dx = sx0 < pad ? pad - sx0 : sx1 > r.width - pad ? r.width - pad - sx1 : 0;
  const dy = sy0 < pad ? pad - sy0 : sy1 > r.height - pad ? r.height - pad - sy1 : 0;
  return dx || dy ? { k, x: v.x + dx, y: v.y + dy } : null;
}
let viewAnim = 0;
function animateTo(world, target) {
  cancelAnimationFrame(viewAnim);
  const from = M.view || target;
  M.animTarget = target; // a redraw mid-way picks the animation up again (mountMap)
  if (motionLevel() === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches) { M.view = target; M.animTarget = null; applyView(world); return; }
  const t0 = performance.now(), ms = motionLevel() === "subtle" ? 260 : 480;
  const step = (now) => {
    const t = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - t, 3);
    M.view = { x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, k: from.k + (target.k - from.k) * e };
    applyView(world);
    if (t < 1) viewAnim = requestAnimationFrame(step); else M.animTarget = null;
  };
  viewAnim = requestAnimationFrame(step);
}

function mountMap(view) {
  const stage = view.querySelector("[data-lm-stage]");
  mountSearch(view);
  if (!stage) return;
  const svg = stage.querySelector("svg"), world = stage.querySelector(".lm-world");
  if (!M.view) M.view = fitView(stage);
  applyView(world);
  if (M.animTarget) animateTo(world, M.animTarget);
  // nodes that weren't there last time grow out of their parent; their branch draws itself
  const now = new Set((M.layout?.nodes || []).map((n) => n.id));
  if (M.shown.size && motionLevel() !== "off") {
    const at = new Map(M.layout.nodes.map((n) => [n.id, n]));
    for (const n of M.layout.nodes) {
      if (M.shown.has(n.id)) continue;
      const el = stage.querySelector(`.lm-node[data-n="${CSS.escape(n.id)}"]`), p = at.get(n.parent);
      if (!el || !p) continue;
      el.animate([{ transform: `translate(${p.x}px, ${p.y}px) scale(.3)`, opacity: 0 }, { transform: `translate(${n.x}px, ${n.y}px) scale(1)`, opacity: 1 }], { duration: motionLevel() === "subtle" ? 240 : 520, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
      stage.querySelector(`.lm-e[data-to="${CSS.escape(n.id)}"]`)?.animate([{ strokeDasharray: "1 1", strokeDashoffset: 1 }, { strokeDasharray: "1 1", strokeDashoffset: 0 }], { duration: motionLevel() === "subtle" ? 240 : 560, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
    }
  }
  M.shown = now;
  if (M.pendingFocus) { const ids = M.pendingFocus === "all" ? null : descendants(mapFor(H.ctx()), M.pendingFocus); animateTo(world, fitView(stage, ids)); M.pendingFocus = null; }
  else if (M.reveal) {
    // a branch just opened (or something was picked from a list): if any of it is off screen, glide just enough to show it
    const n = mapFor(H.ctx()).nodes.get(M.reveal);
    const target = n && revealView(stage, new Set([n.id, ...(M.expanded.has(n.id) ? n.children : [])]));
    if (target) animateTo(world, target);
  }
  M.reveal = null;
  // zoom buttons
  view.querySelectorAll("[data-lm-zoom]").forEach((b) => b.addEventListener("click", () => {
    const d = Number(b.dataset.lmZoom), r = stage.getBoundingClientRect();
    if (!d) { animateTo(world, fitView(stage)); return; }
    const k = Math.max(0.25, Math.min(2.5, M.view.k * (d > 0 ? 1.3 : 1 / 1.3)));
    const cx = r.width / 2, cy = r.height / 2;
    animateTo(world, { k, x: cx - (cx - M.view.x) * (k / M.view.k), y: cy - (cy - M.view.y) * (k / M.view.k) });
  }));
  // wheel zooms around the pointer
  svg.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = stage.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const k = Math.max(0.25, Math.min(2.5, M.view.k * Math.exp(-e.deltaY * 0.0015)));
    M.view = { k, x: px - (px - M.view.x) * (k / M.view.k), y: py - (py - M.view.y) * (k / M.view.k) };
    applyView(world);
  }, { passive: false });
  // drag to pan, two fingers to pinch; a press that doesn't move is a click on the node under it
  const pts = new Map();
  let start = null, moved = false;
  svg.addEventListener("pointerdown", (e) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    svg.setPointerCapture(e.pointerId);
    moved = false;
    start = { view: { ...M.view }, pts: new Map([...pts].map(([k, v]) => [k, { ...v }])) };
    stage.classList.add("grabbing");
  });
  svg.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId) || !start) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const r = stage.getBoundingClientRect();
    if (pts.size === 1 && start.pts.size === 1) {
      const p0 = [...start.pts.values()][0], p = [...pts.values()][0];
      if (Math.hypot(p.x - p0.x, p.y - p0.y) > 4) moved = true;
      M.view = { ...start.view, x: start.view.x + (p.x - p0.x), y: start.view.y + (p.y - p0.y) };
    } else if (pts.size === 2 && start.pts.size === 2) {
      moved = true;
      const [a0, b0] = [...start.pts.values()], [a, b] = [...pts.values()];
      const k = Math.max(0.25, Math.min(2.5, start.view.k * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, Math.hypot(a0.x - b0.x, a0.y - b0.y))));
      const cx0 = (a0.x + b0.x) / 2 - r.left, cy0 = (a0.y + b0.y) / 2 - r.top, cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top;
      M.view = { k, x: cx - (cx0 - start.view.x) * (k / start.view.k), y: cy - (cy0 - start.view.y) * (k / start.view.k) };
    } else { start = { view: { ...M.view }, pts: new Map([...pts].map(([k, v]) => [k, { ...v }])) }; }
    applyView(world);
  });
  const end = (e) => {
    const was = pts.size;
    pts.delete(e.pointerId);
    stage.classList.remove("grabbing");
    if (was === 1 && !moved && e.type === "pointerup") {
      const node = document.elementFromPoint(e.clientX, e.clientY)?.closest?.(".lm-node");
      if (node) openNode(node.dataset.n, node);
    }
    start = pts.size ? { view: { ...M.view }, pts: new Map([...pts].map(([k, v]) => [k, { ...v }])) } : null;
  };
  svg.addEventListener("pointerup", end);
  svg.addEventListener("pointercancel", end);
  // keyboard: Enter or Space opens the focused node
  svg.addEventListener("keydown", (e) => {
    const node = e.target.closest?.(".lm-node");
    if (node && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openNode(node.dataset.n, node, true); }
  });
}

/** Select a node; an area or goal with things inside opens (or closes) too. */
function openNode(id, el, keyboard = false) {
  const map = mapFor(H.ctx());
  const n = map.nodes.get(id);
  if (!n) return;
  if (n.children.length && n.kind !== "root" && (M.sel === id || n.kind === "area" || !M.expanded.has(id))) {
    if (M.expanded.has(id) && M.sel === id) M.expanded.delete(id); else M.expanded.add(id);
  }
  M.sel = id;
  M.reveal = id;
  H.render();
  if (keyboard) requestAnimationFrame(() => document.querySelector(`.lm-node[data-n="${CSS.escape(id)}"]`)?.focus());
}

function mountSearch(view) {
  const input = view.querySelector("[data-lm-search]"), out = view.querySelector("[data-lm-results]");
  if (!input) return;
  const show = () => {
    const hits = searchMap(mapFor(H.ctx()), input.value);
    out.hidden = !input.value.trim();
    out.innerHTML = hits.length ? hits.map((n) => `<li><button type="button" data-lm-go="${esc(n.id)}" style="--nc:var(--a-${n.dept || "goals"})"><i class="lm-dot"></i><b>${esc(n.label)}</b><em>${esc(n.kind)}</em></button></li>`).join("") : `<li class="none">Nothing on the map matches.</li>`;
  };
  input.addEventListener("input", show);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); out.querySelector("[data-lm-go]")?.click(); } if (e.key === "Escape") { input.value = ""; out.hidden = true; } });
  out.addEventListener("click", (e) => {
    const b = e.target.closest("[data-lm-go]");
    if (!b) return;
    const map = mapFor(H.ctx());
    for (const p of pathTo(map, b.dataset.lmGo)) if (p !== "root") M.expanded.add(p);
    M.sel = b.dataset.lmGo;
    M.pendingFocus = map.nodes.get(b.dataset.lmGo)?.parent || "all";
    H.render();
  });
}

/* ── actions ───────────────────────────────────────────────────────────── */

R.acts["lm-select"] = (el) => { const map = mapFor(H.ctx()); for (const p of pathTo(map, el.dataset.n)) if (p !== "root") M.expanded.add(p); M.sel = el.dataset.n; M.reveal = el.dataset.n; };
R.acts["lm-toggle"] = (el) => { const id = el.dataset.n; if (M.expanded.has(id)) M.expanded.delete(id); else { M.expanded.add(id); M.reveal = id; } };
R.acts["lm-horizon"] = (el) => { M.horizon = HORIZONS.includes(el.dataset.v) ? el.dataset.v : "all"; M.pendingFocus = "all"; };
R.acts["lm-mode"] = (el) => { M.mode = el.dataset.v === "list" ? "list" : "map"; M.view = null; };
R.acts["lm-focus"] = (el) => {
  const id = el.dataset.n;
  if (M.focus === id) { M.focus = null; M.pendingFocus = "all"; return; }
  M.focus = id;
  for (const d of descendants(mapFor(H.ctx()), id)) M.expanded.add(d);
  M.pendingFocus = id;
};
R.acts["lm-expand-all"] = () => { const map = mapFor(H.ctx()); for (const id of map.root.children) M.expanded.add(id); M.pendingFocus = "all"; };
R.acts["lm-hide"] = (el) => { const hq = hqOf(H.state()); saveHQ({ ...hq, lifemap: { hidden: [...new Set([...hq.lifemap.hidden, el.dataset.a])] } }); M.sel = "root"; return false; };
R.acts["lm-unhide"] = (el) => { const hq = hqOf(H.state()); saveHQ({ ...hq, lifemap: { hidden: hq.lifemap.hidden.filter((a) => a !== el.dataset.a) } }); return false; };
R.acts["lm-ms"] = (el) => {
  const g = byId(H.state(), "goal", el.dataset.g);
  if (!g) return false;
  const k = H.ctx().today;
  const ms = (g.milestones || []).map((m) => (m.id === el.dataset.m ? { ...m, done: !m.done, doneOn: m.done ? undefined : k } : m));
  const nowDone = ms.find((m) => m.id === el.dataset.m)?.done;
  if (nowDone) {
    celebrate(el); // a milestone reached is a genuine moment
    if (ms.length && ms.every((m) => m.done)) H.toast(`Every milestone of “${g.title}” is done. Mark the goal complete when you're ready.`);
  }
  patchRecord("goal", g.id, { milestones: ms });
  return false;
};
R.forms["lm-ms-add"] = (f) => {
  const g = byId(H.state(), "goal", f.dataset.g);
  const t = f.elements.t.value.trim();
  if (!g || !t) return;
  patchRecord("goal", g.id, { milestones: [...(g.milestones || []), { title: t }] });
  f.reset();
};
R.forms["lm-link"] = (f) => {
  const g = byId(H.state(), "goal", f.dataset.g), o = f.elements.o.value;
  if (!g || !o || o === g.id) return;
  patchRecord("goal", g.id, { related: [...new Set([...(g.related || []), o])] });
  H.toast("Linked: the map draws a line between them");
};
R.acts["lm-unlink"] = (el) => {
  const g = byId(H.state(), "goal", el.dataset.g), o = byId(H.state(), "goal", el.dataset.o);
  if (!g) return false;
  patchRecord("goal", g.id, { related: (g.related || []).filter((x) => x !== el.dataset.o) });
  if (o && (o.related || []).includes(g.id)) patchRecord("goal", o.id, { related: o.related.filter((x) => x !== g.id) }); // a link goes both ways
  return false;
};

/* ── the command-center widget: the map in miniature ───────────────────── */

R.widgets.lifemap = {
  label: "Life Map", dept: "goals", ico: "map", sizes: [1, 2],
  render: (ctx, w) => {
    const map = mapFor(ctx);
    const areas = map.root.children.map((id) => map.nodes.get(id));
    const n = areas.length, R1 = 54;
    const dots = areas.map((a, i) => {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n, x = 70 + Math.cos(ang) * R1, y = 70 + Math.sin(ang) * R1;
      const r = 5 + Math.min(6, a.children.length * 1.5);
      return `<line x1="70" y1="70" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" style="stroke:color-mix(in srgb, var(--a-${a.dept}) 40%, transparent)"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" style="fill:${a.children.length ? `var(--a-${a.dept})` : "var(--s3)"}"><title>${esc(`${a.label}: ${a.children.length ? plural(a.children.length, "item") : "empty"}`)}</title></circle>`;
    }).join("");
    const goals = [...map.nodes.values()].filter((x) => x.kind === "goal").length;
    const body = `<a class="lmw" href="#/lifemap"><svg viewBox="0 0 140 140" width="${w >= 2 ? 132 : 116}" height="${w >= 2 ? 132 : 116}" aria-hidden="true">${dots}<circle cx="70" cy="70" r="15" style="fill:var(--a-overview)"/></svg>
      <span><b>${plural(goals, "goal")}</b><em>across ${plural(areas.filter((a) => a.children.length).length, "area")} of ${areas.length}</em><span class="lmw-go">Explore the map ${icon("chevron")}</span></span></a>`;
    return frame("lifemap", w, { label: "Life Map", ico: "map", href: "#/lifemap", body });
  },
};
