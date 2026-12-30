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
 * for a finished day), guidance (text), actions (html), foot (html), nav (html, beside the status), art (html, right of the number), compact, met,
 * parts (optional: [{ value, color, label, text? }] — the bar split into what made up `value`, in order, each in its own
 * colour, with a legend; `text` replaces the amount in the legend), note (html after the legend) }
 */
export function checkpointPanel(o) {
  const pct = o.target ? Math.min(1, o.value / o.target) : 0;
  const st = o.st;
  const status = st ? st.status : o.met ? "done" : null;
  const pill = status ? `<span class="cp-pill ${status}">${STATUS_WORD[status]}</span>` : o.value ? `<span class="cp-pill">Not reached</span>` : "";
  // the fill: one bar, or one segment per part (in order, together never past the target)
  let fill = `<span class="cp-fill" style="width:${(pct * 100).toFixed(1)}%"></span>`, legend = "";
  if (o.parts?.length) {
    const shown = o.parts.filter((x) => x.value > 0);
    let left = 0;
    fill = shown.map((x, i) => {
      const w = Math.max(0, Math.min(1 - left, o.target ? x.value / o.target : 0));
      const html = `<span class="cp-fill cp-seg${i ? " after" : ""}${i < shown.length - 1 ? " before" : ""}" style="left:${(left * 100).toFixed(1)}%;width:${(w * 100).toFixed(1)}%;--k:${x.color}" ${tip(x.label, o.fmt(x.value))}></span>`;
      left += w;
      return html;
    }).join("");
    legend = `<div class="cp-legend">${o.parts.map((x) => `<span><i style="--k:${x.color}"></i>${esc(x.label)} <b>${esc(x.text || o.fmt(x.value))}</b></span>`).join("")}${o.note ? `<em>${o.note}</em>` : ""}</div>`;
  }
  const pos = (amount) => `${Math.min(100, (amount / o.target) * 100).toFixed(1)}%`;
  const ticks = (st?.reached || []).map((p) => `<i class="cp-tick${p.reached ? " on" : ""}" style="left:${pos(p.amount)}" ${tip(clock12(p.t), `${o.fmt(p.amount)} by then`, p.reached ? "Reached" : p.passed ? "Passed — no catching up needed" : "Coming up")}></i>`).join("");
  const now = st && st.status !== "done" && st.expected > 0 ? `<i class="cp-now" style="left:${pos(st.expected)}" ${tip("Where the schedule is now", o.fmt(Math.round(st.expected)))}></i>` : "";
  const chips = (st?.reached || []).map((p) => {
    const cls = p.reached ? "on" : st.upcoming && p.t === st.upcoming.t ? "next" : p.passed ? "past" : "";
    return `<li class="${cls}"><span>${esc(clock12(p.t))}</span><b>${esc(o.fmt(p.amount))}</b></li>`;
  }).join("");
  return `<section class="card cpanel${o.compact ? " compact" : ""}" ${o.id ? `id="${o.id}"` : ""} style="--c:${o.color}">
    <div class="cp-head"><h2>${esc(o.title)}${o.sub ? ` <span class="sub">${o.sub}</span>` : ""}</h2><div class="cp-hr">${pill}${o.nav || ""}</div></div>
    <div class="cp-num"><b>${esc(o.fmt(o.value))}</b><span>of ${esc(o.fmt(o.target))} · ${Math.round((o.target ? o.value / o.target : 0) * 100)}%</span>${o.art || ""}</div>
    <div class="cp-bar" role="img" aria-label="${esc(`${o.fmt(o.value)} of ${o.fmt(o.target)}`)}">${fill}${ticks}${now}</div>
    ${legend}
    ${chips ? `<ol class="cp-chips">${chips}</ol>` : ""}
    ${o.guidance ? `<p class="cp-guide">${esc(o.guidance)}</p>` : ""}
    ${o.actions || ""}
    ${o.foot || ""}
  </section>`;
}

/** A glass of water at a level (0–1): liquid with a slow wave on top. */
export const vessel = (p) => `<div class="vessel" style="--p:${Math.max(0, Math.min(1, p)).toFixed(3)}" role="img" aria-label="${Math.round(Math.min(1, p) * 100)}% of the day's water"><div class="liquid"><svg class="wave" viewBox="0 0 120 8" preserveAspectRatio="none" aria-hidden="true"><path d="M0 4 Q 7.5 0 15 4 T 30 4 T 45 4 T 60 4 T 75 4 T 90 4 T 105 4 T 120 4 V8 H0Z" fill="currentColor"/></svg></div></div>`;

/**
 * The reservoir: a glass column the day's water rises in. The water is a block translated
 * down by what's missing (--p), so the motion engine raises it from its last level and the
 * surface waves slide once (no idle loop). Other drinks sit on top as a band in their own
 * colour; checkpoints are ticks on the side, lit once reached. size: "" | "tall" | "small".
 */
export function reservoir({ current, target, drinks = 0, points = [], label = "", size = "", drinkColor = "#C98A58" }) {
  const p = target ? Math.min(1, current / target) : 0;
  const share = current > 0 ? Math.min(1, drinks / current) : 0;
  const marks = (points || []).filter((x) => x.amount < target).map((x) => `<i class="rv-mark${current >= x.amount ? " on" : ""}" style="bottom:${((x.amount / target) * 100).toFixed(1)}%"></i>`).join("");
  return `<div class="reservoir${size ? ` ${size}` : ""}${share ? " has-drink" : ""}" data-level style="--p:${p.toFixed(3)};--k:${drinkColor}" role="img" aria-label="${esc(label || `${Math.round(p * 100)}% of the day's water`)}">
    <div class="rv-glass">
      <div class="liquid">
        <svg class="rv-wave back" viewBox="0 0 240 16" preserveAspectRatio="none" aria-hidden="true"><path d="M0 8 Q 15 2 30 8 T 60 8 T 90 8 T 120 8 T 150 8 T 180 8 T 210 8 T 240 8 V16 H0Z"/></svg>
        <svg class="rv-wave front" viewBox="0 0 240 16" preserveAspectRatio="none" aria-hidden="true"><path d="M0 9 Q 20 4 40 9 T 80 9 T 120 9 T 160 9 T 200 9 T 240 9 V16 H0Z"/></svg>
        ${share ? `<i class="rv-drink" style="height:${(share * p * 100).toFixed(1)}%"></i>` : ""}
      </div>
      ${marks}
      <span class="rv-shine" aria-hidden="true"></span>
    </div>
  </div>`;
}
