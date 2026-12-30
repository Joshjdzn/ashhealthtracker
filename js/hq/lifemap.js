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
  const shown = new Set(out.map((n) => n.id));
  return { nodes: out, edges, links: map.links.filter((l) => shown.has(l.a) && shown.has(l.b)) };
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
