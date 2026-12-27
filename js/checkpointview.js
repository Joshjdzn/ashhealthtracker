/* ──────────────────────────────────────────────────────────────────────────
   The checkpoint panel — one look for hydration and steps: how far you are
   toward the day's target, the checkpoints along the bar, where the
   schedule says you'd be by now, and one plain line of guidance.

   Checkpoints are only ever "reached" or "not yet": one you've passed
   without reaching is shown quietly, never as a miss, and being behind is
   amber, never red.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, tip } from "./charts.js";
import { clock12 } from "./checkpoints.js";

export const STATUS_WORD = { done: "Target reached", ahead: "Ahead", on: "On track", behind: "A little behind", early: "Day starting" };

/**
 * opts: { id, title, sub, color, value, target, fmt(amount) → text, st (standing, or null
 * for a finished day), guidance (text), actions (html), foot (html), nav (html, beside the status), compact, met }
 */
export function checkpointPanel(o) {
  const pct = o.target ? Math.min(1, o.value / o.target) : 0;
  const st = o.st;
  const status = st ? st.status : o.met ? "done" : null;
  const pill = status ? `<span class="cp-pill ${status}">${STATUS_WORD[status]}</span>` : o.value ? `<span class="cp-pill">Not reached</span>` : "";
  const pos = (amount) => `${Math.min(100, (amount / o.target) * 100).toFixed(1)}%`;
  const ticks = (st?.reached || []).map((p) => `<i class="cp-tick${p.reached ? " on" : ""}" style="left:${pos(p.amount)}" ${tip(clock12(p.t), `${o.fmt(p.amount)} by then`, p.reached ? "Reached" : p.passed ? "Passed — no catching up needed" : "Coming up")}></i>`).join("");
  const now = st && st.status !== "done" && st.expected > 0 ? `<i class="cp-now" style="left:${pos(st.expected)}" ${tip("Where the schedule is now", o.fmt(Math.round(st.expected)))}></i>` : "";
  const chips = (st?.reached || []).map((p) => {
    const cls = p.reached ? "on" : st.upcoming && p.t === st.upcoming.t ? "next" : p.passed ? "past" : "";
    return `<li class="${cls}"><span>${esc(clock12(p.t))}</span><b>${esc(o.fmt(p.amount))}</b></li>`;
  }).join("");
  return `<section class="card cpanel${o.compact ? " compact" : ""}" ${o.id ? `id="${o.id}"` : ""} style="--c:${o.color}">
    <div class="cp-head"><h2>${esc(o.title)}${o.sub ? ` <span class="sub">${o.sub}</span>` : ""}</h2><div class="cp-hr">${pill}${o.nav || ""}</div></div>
    <div class="cp-num"><b>${esc(o.fmt(o.value))}</b><span>of ${esc(o.fmt(o.target))} · ${Math.round((o.target ? o.value / o.target : 0) * 100)}%</span></div>
    <div class="cp-bar" role="img" aria-label="${esc(`${o.fmt(o.value)} of ${o.fmt(o.target)}`)}"><span class="cp-fill" style="width:${(pct * 100).toFixed(1)}%"></span>${ticks}${now}</div>
    ${chips ? `<ol class="cp-chips">${chips}</ol>` : ""}
    ${o.guidance ? `<p class="cp-guide">${esc(o.guidance)}</p>` : ""}
    ${o.actions || ""}
    ${o.foot || ""}
  </section>`;
}
