/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: goal hierarchy and commitments (pure, tested in test/s10goals.test.js).
   - goalTree: lifetime and vision goals at the top, each goal's subgoals under
     it (via `parent`), cycles and missing parents handled, nothing dropped.
   - commitments: the hours a week and money your active goals ask for, set
     against the weekly hours you said you have. It shows the sum; it never
     decides which goal matters more.
   Abandoned goals keep their lessons and never count as failed.
   ────────────────────────────────────────────────────────────────────────── */
import { toMinor, fromMinor } from "./money.js";

export const HORIZON = { lifetime: "Lifetime", vision: "Vision", "5-year": "Five years", "multi-year": "A few years", year: "This year", quarter: "This quarter", month: "This month", week: "This week", open: "Open-ended" };
export const HORIZON_ORDER = ["lifetime", "vision", "5-year", "multi-year", "year", "quarter", "month", "week", "open"];
const LIVE = new Set(["planned", "active", "paused"]);

/** A forest: [{ goal, children: [...] }], roots ordered by horizon then title. A parent that's missing or makes a loop is ignored. */
export function goalTree(goals = [], { include = (g) => g.status !== "archived" } = {}) {
  const list = goals.filter(include), byId = new Map(list.map((g) => [g.id, g]));
  const parentOf = (g) => {
    if (!g.parent || !byId.has(g.parent) || g.parent === g.id) return null;
    const seen = new Set([g.id]); let p = byId.get(g.parent);
    while (p) { if (seen.has(p.id)) return null; seen.add(p.id); p = p.parent ? byId.get(p.parent) : null; }
    return g.parent;
  };
  const kids = new Map();
  for (const g of list) { const p = parentOf(g); if (!kids.has(p)) kids.set(p, []); kids.get(p).push(g); }
  const ord = (a, b) => HORIZON_ORDER.indexOf(a.horizon || "quarter") - HORIZON_ORDER.indexOf(b.horizon || "quarter") || a.title.localeCompare(b.title);
  const build = (g, depth) => ({ goal: g, depth, children: (kids.get(g.id) || []).sort(ord).map((c) => build(c, depth + 1)) });
  return (kids.get(null) || []).sort(ord).map((g) => build(g, 0));
}
/** Flattened, for lists: [{ goal, depth }]. */
export const flatTree = (tree) => tree.flatMap((n) => [{ goal: n.goal, depth: n.depth }, ...flatTree(n.children)]);

/**
 * What active goals ask for: hours a week (where you set them) against the hours you have; budgets per currency.
 * → { rows: [{ goal, hours, budget }], hours, capacity, over, unset: n, budgets: { CUR: amount } }
 */
export function commitments(goals = [], capacity = null, cur = "USD") {
  const active = goals.filter((g) => g.status === "active");
  const rows = active.map((g) => ({ goal: g, hours: g.hoursPerWeek ?? null, budget: g.budget ?? null })).sort((a, b) => (b.hours || 0) - (a.hours || 0));
  const hours = Math.round(rows.reduce((a, r) => a + (r.hours || 0), 0) * 10) / 10;
  const budgets = {};
  for (const r of rows) if (r.budget != null) budgets[cur] = (budgets[cur] || 0) + (toMinor(r.budget, cur) || 0);
  return { rows, hours, capacity: capacity ?? null, over: capacity != null && hours > capacity ? Math.round((hours - capacity) * 10) / 10 : 0, unset: rows.filter((r) => r.hours == null).length, budgets: Object.fromEntries(Object.entries(budgets).map(([c, m]) => [c, fromMinor(m, c)])) };
}
/** What finished, paused or stopped goals taught you: [{ goal, text, status }] newest first. */
export function goalLessons(goals = []) {
  return goals.filter((g) => g.status !== "archived" && !LIVE.has(g.status) && String(g.lessons || g.reflection || "").trim())
    .map((g) => ({ goal: g, text: g.lessons || g.reflection, status: g.status }))
    .sort((a, b) => String(b.goal.completedOn || b.goal.updatedAt || "").localeCompare(String(a.goal.completedOn || a.goal.updatedAt || "")));
}
