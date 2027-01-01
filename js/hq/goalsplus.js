/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Goals hierarchy and commitments (#/goaltree) in Goals.
   - The hierarchy: lifetime and vision at the top, each goal's subgoals under
     it, progress beside each (the same goalProgress the Goals page uses).
   - Commitments: the hours a week and money your active goals ask for, set
     against the hours you said you have. A sum to see, never a ranking.
   - Lessons from finished, paused and abandoned goals (abandoned isn't failed).
   Logic in goals2.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, money, bar } from "./kit.js";
import { R, H, list } from "./registry.js";
import { hqOf } from "./records.js";
import { saveHQ } from "./registry.js";
import { goalProgress } from "./goals.js";
import { sourcesFor } from "./bridge.js";
import { HORIZON, goalTree, commitments, goalLessons } from "./goals2.js";

R.pages.goaltree = {
  title: "Goal map",
  render: (ctx) => {
    const st = ctx.state, hq = hqOf(st), cur = hq.wealth.currency;
    const goals = list(st, "goal", { archived: true });
    const src = sourcesFor(ctx);
    const tree = goalTree(goals, { include: (g) => !g.archived && g.status !== "archived" && (ctx.params?.all === "1" || !["completed", "abandoned"].includes(g.status)) });
    const cm = commitments(goals.filter((g) => !g.archived), hq.time.goalHours || null, cur);
    const lessons = goalLessons(goals.filter((g) => !g.archived));
    const node = (n) => {
      const g = n.goal; let p = null; try { p = goalProgress(g, src); } catch { p = null; }
      return `<li class="gt-n d${Math.min(n.depth, 4)}"><button type="button" class="gt-b st-${esc(g.status)}" data-act="hq-edit" data-kind="goal" data-id="${esc(g.id)}">
        <span class="gt-h">${esc(HORIZON[g.horizon] || "")}</span><b>${esc(g.title)}</b>
        <span class="gt-m">${g.status !== "active" ? `<em>${esc(g.status)}</em>` : ""}${g.hoursPerWeek ? `<em>${g.hoursPerWeek} h/wk</em>` : ""}${p?.frac != null ? bar(p.frac, p.label || "Progress") : ""}</span></button>
        ${n.children.length ? `<ol class="gt-kids">${n.children.map(node).join("")}</ol>` : ""}</li>`;
    };
    return `${header(ctx, { title: "Goal map", sub: "How your goals fit together, and what they ask of your week.", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="goal" data-preset='${esc(JSON.stringify({ horizon: "vision" }))}'>${icon("plus")}<span>A vision or lifetime goal</span></button>` })}
      <div class="gt-cols"><div>
        ${tree.length ? section("Hierarchy", `<ol class="gt-tree">${tree.map(node).join("")}</ol><p class="hint small">Set a goal's “Part of” to put it under another. <button type="button" class="linkish" data-act="gt-all">${ctx.params?.all === "1" ? "Hide finished and abandoned" : "Show finished and abandoned too"}</button></p>`, { ico: "network" })
          : section("", empty({ ico: "goals", title: "No goals yet", text: "Start with something big (a lifetime or vision goal) and put smaller ones under it, or the other way round.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="goal">Add a goal</button>` }))}
      </div><div role="complementary" class="gt-side">
        ${section("What your goals ask of your week", `<div class="gt-cap"><b>${cm.hours} h</b><span>a week across ${plural(cm.rows.length, "active goal")}${cm.capacity ? ` · you have about ${cm.capacity} h` : ""}</span></div>
          ${cm.capacity ? bar(Math.min(1, cm.hours / cm.capacity), "Of the hours you have", cm.over ? "over" : "") : ""}
          ${cm.over ? `<p class="hint small">${cm.over} h more than you said you have. That's a sum, not a verdict: pausing, stretching a date or trimming one is your call.</p>` : ""}
          <ul class="mdr-list">${cm.rows.slice(0, 10).map((r) => `<li><span><b>${esc(r.goal.title)}</b><small>${r.hours != null ? `${r.hours} h a week` : "hours not set"}${r.budget != null ? ` · ${money(r.budget, cur)}` : ""}</small></span></li>`).join("")}</ul>
          ${cm.unset ? `<p class="hint small">${plural(cm.unset, "active goal")} without hours: set them in each goal to see the full picture.</p>` : ""}
          <form class="gt-capf" data-form="gt-cap"><label>Hours a week you have for goals <input name="h" type="number" min="0" max="168" step="0.5" inputmode="decimal" value="${esc(hq.time.goalHours || "")}" aria-label="Hours a week for goals"></label><button class="btn xs">Save</button></form>`, { ico: "clock" })}
        ${lessons.length ? section("Lessons", `<ul class="gt-les">${lessons.slice(0, 6).map((x) => `<li><b>${esc(x.goal.title)}</b><small>${esc(x.status)}</small><p>${esc(String(x.text).slice(0, 220))}</p></li>`).join("")}</ul><p class="hint small">From finished, paused and abandoned goals. Stopping something is a decision, not a failure.</p>`, { ico: "bulb" }) : ""}
      </div></div>`;
  },
};
R.acts["gt-all"] = () => { const p = { ...(H.ctx().params || {}) }; if (p.all === "1") delete p.all; else p.all = "1"; H.setRouteParams(p); return false; };
R.forms["gt-cap"] = (f) => { const v = Math.max(0, Math.min(168, Number(f.elements.h.value) || 0)); const hq = hqOf(H.state()); saveHQ({ ...hq, time: { ...hq.time, goalHours: v } }); H.toast("Saved"); return false; };
