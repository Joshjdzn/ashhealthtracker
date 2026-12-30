/* ──────────────────────────────────────────────────────────────────────────
   One place where Ash HQ reads what the Health side already knows — reading
   minutes, a complete grooming routine, water, sleep, weight — so habits,
   goals, the briefing and the weekly review reuse it instead of asking you
   to enter anything twice. Worked out once per draw (ctx._src).
   ────────────────────────────────────────────────────────────────────────── */
import { readingDay } from "../reading.js";
import { intakeOf } from "../hydration.js";
import { sleepMinutes, goalProgress as weightProgress } from "../metrics.js";
import { groomWalk } from "../groomview.js";
import { list } from "./registry.js";
import { hqOf } from "./records.js";
import { timeTotals, localKey } from "./time.js";
import { goalProgress as savingsProgress, netWorth, LIABILITY } from "./wealth.js";
import { addDays, weekdayOf } from "./recur.js";

export function sourcesFor(ctx) {
  if (ctx._src) return ctx._src;
  const st = ctx.state;
  const days = ctx.days || {};
  const lib = st.library || {};
  const hq = hqOf(st);
  let walk = null;
  const groom = () => (walk ||= groomWalk(ctx));
  const entries = list(st, "timeentry");
  const focusByDay = {};
  for (const e of entries) if (e.focus && e.end) { const k = localKey(e.start); focusByDay[k] = (focusByDay[k] || 0) + (Date.parse(e.end) - Date.parse(e.start)) / 60000; }
  const src = {
    days, library: lib,
    readingMinutes: (k) => { const r = readingDay(days[k], ctx.g, k); return r.min || null; },
    groomComplete: (k) => { const d = groom().days?.[k]; return d && d.logged && d.required ? (d.done >= d.required ? 1 : 0) : null; },
    focusMinutes: (k) => focusByDay[k] || null,
    waterMl: (k) => intakeOf(days[k], ctx.g),
    sleepHours: (k) => { const m = sleepMinutes(days[k]); return m == null ? null : Math.round((m / 60) * 10) / 10; },
    linked: (link, g) => {
      switch (link) {
        case "weight": return weightProgress(days, ctx.g, ctx.today).current ?? null;
        case "reading-total": {
          let n = 0;
          for (const [k, d] of Object.entries(days)) if ((!g?.start || k >= g.start) && k <= ctx.today) n += readingDay(d, ctx.g, k).min || 0;
          return n || null;
        }
        case "books-done": return (lib.books || []).filter((b) => b.status === "done" && (!g?.start || !b.finished || b.finished >= g.start)).length;
        case "savings": { const fg = savingsGoalFor(lib); return fg ? savingsProgress(fg, list(st, "account"), ctx.today).current : null; }
        case "networth": { const nw = netWorth(list(st, "account"), ctx.today, hq.wealth.currency, hq.wealth.fx); return nw.asOf ? Math.round(nw.total) : null; }
        case "debt": return owedOn(st, hq, ctx.today);
        case "focus-week": {
          const ws = addDays(ctx.today, -((weekdayOf(ctx.today) + 6) % 7));
          return Math.round((timeTotals(entries, hq.time.categories, ws, ctx.today).focus / 60) * 10) / 10;
        }
        default: return null;
      }
    },
    linkedTarget: (link) => (link === "savings" ? savingsGoalFor(lib)?.target ?? null : link === "debt" ? 0 : null),
    // where a counting-down number stood when the goal began (its start date, else when it was made)
    linkedStart: (link, g) => (link === "debt" ? owedOn(st, hq, g?.start || g?.createdAt?.slice(0, 10) || ctx.today) : null),
  };
  ctx._src = src;
  return src;
}

/** What you owed on a date: every card, loan and liability with a recorded balance, as a positive number (null if none). */
function owedOn(st, hq, k) {
  const debts = list(st, "account").filter((a) => LIABILITY.has(a.type));
  const nw = netWorth(debts, k, hq.wealth.currency, hq.wealth.fx);
  return nw.counted ? Math.round(Math.abs(nw.liabilities)) : null;
}

/** The savings goal a "savings" link means: your emergency reserve, else your first active one. */
const savingsGoalFor = (lib) => {
  const live = (lib.fgoals || []).filter((g) => !g.archived && g.status !== "done");
  return live.find((g) => g.kind === "emergency") || live[0] || null;
};
