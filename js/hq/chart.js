/* The shared chart for Ash HQ pages: one or more line series over a row of
   periods (days, weeks or months).

   What every chart built here does:
   - Missing is missing. A period with no value breaks the line and is drawn
     as a hatched band labelled "No data", never as zero.
   - Scrub. Each period is a column with a tooltip listing every series' value
     there; hovering (or dragging a finger across, see js/scrub.js) moves a
     guide line along. A column can link somewhere (drill-down).
   - Compare. Series can be dashed (a previous period, a plan) and each has a
     legend entry; the legend says when a line is calculated or estimated.
   - Read without seeing it. The SVG has a one-sentence label, and a hidden
     table lists every value for screen readers.
   - It scales to any width: the SVG stretches, so dots are drawn as
     zero-length round-capped strokes (they stay round) and lines keep their
     weight (non-scaling strokes). */

import { esc, tip } from "../charts.js";

const W = 600;

/**
 * @param {object} o
 * @param {string[]} o.keys            the periods, oldest first
 * @param {(k:string)=>string} o.short axis label for a period
 * @param {(k:string)=>string} o.long  tooltip title for a period
 * @param {{name:string, values:(number|null)[], color?:string, dashed?:boolean, note?:string}[]} o.series
 * @param {(v:number)=>string} o.fmt   value formatter (tooltips, the hidden table)
 * @param {(v:number)=>string} [o.fmtAxis] shorter formatter for the axis
 * @param {string} o.label             one-sentence summary for assistive tech
 * @param {(k:string)=>string} [o.href] drill-down link for a period
 * @param {number} [o.h]               height in px
 * @param {boolean} [o.zero]           include zero in the value range
 */
export function seriesChart(o) {
  const { keys, series, fmt = String, short = (k) => k, long = (k) => k, h = 150, href, zero = false } = o;
  const all = series.flatMap((s) => s.values).filter((v) => v != null && Number.isFinite(v));
  if (!keys.length || !all.length) return `<p class="hint small">${esc(o.empty || "Nothing recorded in this period yet.")}</p>`;
  const pad = { t: 10, b: 8 };
  let lo = Math.min(...all), hi = Math.max(...all);
  if (zero) { lo = Math.min(0, lo); hi = Math.max(0, hi); }
  if (lo === hi) { lo -= Math.abs(lo) * 0.1 || 1; hi += Math.abs(hi) * 0.1 || 1; }
  const n = keys.length;
  const colW = W / n;
  const x = (i) => colW * (i + 0.5);
  const y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (h - pad.t - pad.b);

  // periods where no series has a value: drawn as hatched bands, never as zero
  const empty = keys.map((_, i) => series.every((s) => s.values[i] == null));
  const gaps = [];
  empty.forEach((e, i) => {
    if (!e) return;
    const g = gaps.at(-1);
    if (g && g.to === i - 1) g.to = i; else gaps.push({ from: i, to: i });
  });

  const lines = series.map((s, si) => {
    let d = "", open = false;
    s.values.forEach((v, i) => {
      if (v == null) { open = false; return; }
      d += `${open ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)} `;
      open = true;
    });
    // a value with no neighbours still shows, as a dot
    const dots = s.values.map((v, i) => (v != null && s.values[i - 1] == null && s.values[i + 1] == null
      ? `<path d="M${x(i).toFixed(1)} ${y(v).toFixed(1)}h0" class="qc-dot"/>` : "")).join("");
    const lastI = s.values.findLastIndex((v) => v != null);
    const end = lastI >= 0 && !s.dashed ? `<path d="M${x(lastI).toFixed(1)} ${y(s.values[lastI]).toFixed(1)}h0" class="qc-end"/>` : "";
    return `<g class="qc-s${s.dashed ? " dash" : ""}" style="--sc:${s.color || "var(--acc)"}" data-s="${si}"><path d="${d}" class="qc-line"${s.dashed ? "" : ' pathLength="1"'}/>${dots}${end}</g>`;
  }).join("");

  const zeroLine = lo < 0 && hi > 0 ? `<line x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" class="qc-zero"/>` : "";
  const gapRects = gaps.map((g) => `<rect x="${(g.from * colW).toFixed(1)}" y="0" width="${((g.to - g.from + 1) * colW).toFixed(1)}" height="${h}" class="qc-gap"/>`).join("");

  const cols = keys.map((k, i) => {
    const lines = empty[i]
      ? ["No data recorded"]
      : series.map((s) => `${s.name}: ${s.values[i] == null ? "no data" : fmt(s.values[i])}`);
    const body = `<rect x="${(i * colW).toFixed(1)}" y="0" width="${colW.toFixed(1)}" height="${h}" class="qc-hitr"/><line x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="0" y2="${h}" class="qc-guide"/>`;
    const attrs = `class="hit qc-col" ${tip(long(k), ...lines)}`;
    return href && !empty[i]
      ? `<a href="${esc(href(k))}" ${attrs} aria-label="${esc(`${long(k)}: ${lines.join(", ")}`)}">${body}</a>`
      : `<g ${attrs}>${body}</g>`;
  }).join("");

  // three axis labels: first, middle, last
  const ticks = [...new Set([0, Math.floor((n - 1) / 2), n - 1])];
  const xl = `<div class="qc-x" aria-hidden="true">${ticks.map((i) => `<span style="left:${((x(i) / W) * 100).toFixed(2)}%">${esc(short(keys[i]))}</span>`).join("")}</div>`;
  const fa = o.fmtAxis || fmt;
  const yl = `<div class="qc-y" aria-hidden="true"><span>${esc(fa(hi))}</span><span>${esc(fa(lo))}</span></div>`;
  const legend = series.length > 1 || gaps.length || series.some((s) => s.note)
    ? `<ul class="qc-leg">${series.map((s) => `<li class="${s.dashed ? "dash" : ""}" style="--sc:${s.color || "var(--acc)"}">${esc(s.name)}${s.note ? ` <em>${esc(s.note)}</em>` : ""}</li>`).join("")}${gaps.length ? `<li class="gap">No data</li>` : ""}</ul>`
    : "";
  const table = `<div class="sr-only"><table><caption>${esc(o.label)}</caption><thead><tr><th>Period</th>${series.map((s) => `<th>${esc(s.name)}</th>`).join("")}</tr></thead><tbody>${keys.map((k, i) => `<tr><th>${esc(long(k))}</th>${series.map((s) => `<td>${s.values[i] == null ? "no data" : esc(fmt(s.values[i]))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;

  return `<figure class="qc" style="--qc-h:${h}px">
    <div class="qc-plot"><svg viewBox="0 0 ${W} ${h}" preserveAspectRatio="none" role="img" aria-label="${esc(o.label)}" class="scrub">
      ${gapRects}${zeroLine}${lines}${cols}
    </svg>${yl}</div>${xl}${legend}${table}
  </figure>`;
}

/** Range tabs (3M / 6M / 12M …) for a chart whose range lives in the address. */
export function rangeTabs(act, options, current) {
  return `<div class="tabs sm qc-range" role="radiogroup" aria-label="Range">${options.map(([v, l]) =>
    `<button type="button" role="radio" class="tab${String(v) === String(current) ? " on" : ""}" aria-checked="${String(v) === String(current)}" data-act="${act}" data-v="${esc(v)}">${esc(l)}</button>`).join("")}</div>`;
}
