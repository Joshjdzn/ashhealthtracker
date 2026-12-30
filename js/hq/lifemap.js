/* ──────────────────────────────────────────────────────────────────────────
   The Life Map: your life as a connected map, built only from what's real —
   the areas of a life (records.js GOAL_AREAS), your goals in them, subgoals
   (a goal's `parent`), milestones, habits (a habit's `goalId`, else its area)
   and the links between goals (`related`, `dependsOn`). Nothing is invented:
   an area with nothing in it is shown quietly, with a way to add a goal.

   Pure and Node-importable: buildMap() makes the tree, layoutMap() places
   the visible part of it on rings around you (deterministic, so a redraw
   lands every node where it was and only new nodes travel), searchMap()
   finds nodes and the path that leads to each.
   ────────────────────────────────────────────────────────────────────────── */
import { GOAL_AREAS } from "./records.js";
import { goalProgress } from "./goals.js";

/** Areas shown even when empty (the rest appear once they hold something). */
export const CORE_AREAS = ["health", "fitness", "mind", "learning", "relationships", "family", "wealth", "business", "travel", "lifestyle", "appearance", "recreation"];
export const HORIZONS = ["week", "month", "quarter", "year", "multi-year", "open"];

const avg = (xs) => { const v = xs.filter((x) => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };

/**
 * { nodes: Map id → node, root, links } where a node is
 * { id, kind: root|area|goal|milestone|habit, label, parent, children: [ids], area, dept, frac, rec, sub }.
 * horizon: "all" or one of HORIZONS (goals of that horizon, kept under their area if their parent isn't shown).
 */
export function buildMap({ goals = [], habits = [], hidden = [], horizon = "all", src = {}, name = "", today = "" } = {}) {
  const nodes = new Map();
  const add = (n) => { nodes.set(n.id, { children: [], ...n }); if (n.parent) nodes.get(n.parent)?.children.push(n.id); return nodes.get(n.id); };
  const root = add({ id: "root", kind: "root", label: name || "You", parent: null, dept: "overview", frac: null });
  const live = goals.filter((g) => g.status !== "archived" && (horizon === "all" || g.horizon === horizon));
  const ids = new Set(live.map((g) => g.id));
  const liveHabits = habits.filter((h) => !h.archived && !h.paused);
  const areaOf = (id) => GOAL_AREAS.find((a) => a.id === id) || GOAL_AREAS.find((a) => a.id === "personal");
  const used = new Set([...live.map((g) => areaOf(g.area).id), ...liveHabits.map((h) => (h.goalId && ids.has(h.goalId) ? null : areaOf(h.area).id)).filter(Boolean)]);
  for (const a of GOAL_AREAS) {
    if (hidden.includes(a.id) || (!CORE_AREAS.includes(a.id) && !used.has(a.id))) continue;
    add({ id: `area:${a.id}`, kind: "area", label: a.name, parent: "root", area: a.id, dept: a.dept, page: a.page, frac: null });
  }
  // goals: parents before children, so a subgoal can hang off its goal
  const depth = (g, seen = new Set()) => (g.parent && ids.has(g.parent) && !seen.has(g.id) ? 1 + depth(live.find((x) => x.id === g.parent), seen.add(g.id)) : 0);
  for (const g of [...live].sort((a, b) => depth(a) - depth(b) || String(a.title).localeCompare(String(b.title)))) {
    const a = areaOf(g.area);
    const areaId = `area:${a.id}`;
    if (!nodes.has(areaId)) continue; // a hidden area hides its goals
    const parentId = g.parent && ids.has(g.parent) && nodes.has(`goal:${g.parent}`) ? `goal:${g.parent}` : areaId;
    const p = goalProgress(g, src);
    add({ id: `goal:${g.id}`, kind: "goal", label: g.title, parent: parentId, area: a.id, dept: a.dept, frac: p.frac, sub: p.label, rec: g, status: g.status, horizon: g.horizon });
    (g.milestones || []).forEach((m, i) => add({ id: `ms:${g.id}:${m.id || i}`, kind: "milestone", label: m.title, parent: `goal:${g.id}`, area: a.id, dept: a.dept, frac: m.done ? 1 : 0, sub: m.done ? "Done" : m.due ? `Due ${m.due}` : "", rec: m, goalId: g.id, done: !!m.done }));
  }
  for (const h of liveHabits) {
    const under = h.goalId && nodes.has(`goal:${h.goalId}`) ? `goal:${h.goalId}` : `area:${areaOf(h.area).id}`;
    if (!nodes.has(under)) continue;
    add({ id: `habit:${h.id}`, kind: "habit", label: h.title, parent: under, area: nodes.get(under).area, dept: nodes.get(under).dept, frac: null, rec: h });
  }
  // an area's (and the root's) progress is the plain average of its measured goals — never invented for unmeasured ones
  for (const n of nodes.values()) if (n.kind === "area") n.frac = avg(n.children.map((c) => nodes.get(c)).filter((c) => c.kind === "goal").map((c) => c.frac));
  root.frac = avg([...nodes.values()].filter((n) => n.kind === "area").map((n) => n.frac));
  // links between goals that are both on the map, once per pair
  const links = [], seen = new Set();
  for (const g of live) {
    for (const [list, kind] of [[g.related || [], "related"], [g.dependsOn || [], "depends"]]) {
      for (const o of list) {
        if (!nodes.has(`goal:${g.id}`) || !nodes.has(`goal:${o}`)) continue;
        const key = kind === "related" ? [g.id, o].sort().join("|") : `${g.id}>${o}`;
        if (seen.has(key)) continue;
        seen.add(key);
        links.push({ a: `goal:${g.id}`, b: `goal:${o}`, kind });
      }
    }
  }
  return { nodes, root, links, today };
}

const RADIUS = { root: 58, area: 40, goal: 26, milestone: 13, habit: 13 };

/**
 * Places the visible nodes: you in the middle, areas on the first ring, and each expanded
 * node's children fanned out around it on the next ring. Angles are inherited from the
 * parent, so expanding one branch never moves the others.
 * → { nodes: [{ ...node, x, y, r, depth, angle }], edges: [{ from, to }], links: [visible links] }
 */
export function layoutMap(map, expanded = new Set()) {
  const out = [], edges = [];
  const areas = map.root.children;
  const R1 = Math.max(250, areas.length * 30);
  map.root.x = 0; map.root.y = 0;
  out.push({ ...map.root, x: 0, y: 0, r: RADIUS.root, depth: 0, angle: 0 });
  const slice = (2 * Math.PI) / Math.max(1, areas.length);
  // Children sit one ring (210px) beyond their parent. A crowded branch goes further out, so neighbours
  // keep ~96px of arc between them inside the parent's share of the circle; and every other sibling
  // steps out by STAGGER, so neighbours side by side (top or bottom of the map) don't share a label line.
  const STAGGER = 80;
  const place = (id, angle, depth, span, rad) => {
    const n = map.nodes.get(id);
    const x = Math.cos(angle) * rad, y = Math.sin(angle) * rad;
    out.push({ ...n, x, y, r: RADIUS[n.kind] || 14, depth, angle });
    edges.push({ from: n.parent, to: id });
    if (!expanded.has(id) || !n.children.length) return;
    const kids = n.children;
    const base = Math.max(rad + 210, (96 * kids.length) / Math.max(span, 0.05));
    const step = Math.min(span / kids.length, Math.max(96 / base, 0.08));
    const start = angle - (step * (kids.length - 1)) / 2;
    kids.forEach((k, i) => place(k, start + i * step, depth + 1, step * 0.95, base + (kids.length > 1 && i % 2 ? STAGGER : 0)));
  };
  areas.forEach((id, i) => place(id, -Math.PI / 2 + i * slice, 1, slice * 0.92, R1));
  separate(out);
  const shown = new Set(out.map((n) => n.id));
  return { nodes: out, edges, links: map.links.filter((l) => shown.has(l.a) && shown.has(l.b)) };
}

/* ── labels that don't collide ─────────────────────────────────────────── */

/** How long a label may get on the map (lifemapview.js cuts them to these). */
export const LABEL_MAX = { area: 22, other: 26, sub: 30 };
/**
 * The box a node and its label take on the map: the circle, then the name (and the line under it)
 * centred below. Text widths are estimates (about 7px a character at the map's 12.5px).
 */
export const LABEL_GROW = 1.3; // labels grow up to this much as you zoom out (css/os.css, .lm-t)
export function labelBox(n) {
  if (n.kind === "root") return { x0: n.x - n.r, x1: n.x + n.r, y0: n.y - n.r, y1: n.y + n.r };
  const name = Math.min(String(n.label || "").length, n.kind === "area" ? LABEL_MAX.area : LABEL_MAX.other) * (n.kind === "area" ? 7.4 : 6.9) * LABEL_GROW;
  const sub = n.kind !== "area" && n.sub ? Math.min(String(n.sub).length, LABEL_MAX.sub) * 5.9 * LABEL_GROW : 0;
  const half = Math.max(n.r, name / 2, sub / 2) + 4;
  return { x0: n.x - half, x1: n.x + half, y0: n.y - n.r - 2, y1: n.y + n.r + (sub ? 40 : 25) };
}
const overlap = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0;

/**
 * After placing, nudge apart anything whose label would sit on another's: the deeper (or later) of
 * the two moves outward along its radius, taking its own branch with it, a little at a time. The
 * areas never move, so the map keeps its shape and opening one branch doesn't shift another.
 */
export function separate(nodes, { step = 14, rounds = 60 } = {}) {
  const kids = new Map();
  for (const n of nodes) if (n.parent) (kids.get(n.parent) || kids.set(n.parent, []).get(n.parent)).push(n);
  const branch = (n) => { const out = [n]; for (let i = 0; i < out.length; i++) out.push(...(kids.get(out[i].id) || [])); return out; };
  const order = new Map(nodes.map((n, i) => [n.id, i]));
  const movable = nodes.filter((n) => n.depth >= 2);
  for (let r = 0; r < rounds; r++) {
    let moved = false;
    const boxes = new Map(nodes.map((n) => [n.id, labelBox(n)]));
    for (const a of movable) {
      for (const b of nodes) {
        if (a === b || b.id === a.parent || a.id === b.parent) continue;
        // a moves when it's the deeper one, or the later of two at the same depth
        if (b.depth > a.depth || (b.depth === a.depth && order.get(b.id) > order.get(a.id))) continue;
        if (!overlap(boxes.get(a.id), boxes.get(b.id))) continue;
        const d = Math.hypot(a.x, a.y) || 1, ux = a.x / d, uy = a.y / d;
        for (const m of branch(a)) { m.x += ux * step; m.y += uy * step; boxes.set(m.id, labelBox(m)); }
        moved = true;
      }
    }
    if (!moved) break;
  }
  return nodes;
}

/** The ids on the way from the root to a node (to expand them so it shows). */
export function pathTo(map, id) {
  const path = [];
  let n = map.nodes.get(id);
  while (n && n.parent) { path.unshift(n.parent); n = map.nodes.get(n.parent); }
  return path;
}

/** Nodes whose name contains the words typed (every word, any order), best first. */
export function searchMap(map, q) {
  const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const rank = { goal: 0, area: 1, milestone: 2, habit: 3, root: 4 };
  return [...map.nodes.values()].filter((n) => n.kind !== "root" && words.every((w) => n.label.toLowerCase().includes(w)))
    .sort((a, b) => rank[a.kind] - rank[b.kind] || a.label.localeCompare(b.label)).slice(0, 12);
}
