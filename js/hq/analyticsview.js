/* ──────────────────────────────────────────────────────────────────────────
   Sprint 11 §6 (and §20's saved reports): Analytics (#/analytics, Overview).
   Pick metrics from any department, a period (week, month, quarter, year,
   a custom range or a named period of your life) and what to compare it
   with. Each metric shows its value, the comparison (or why it can't be
   compared fairly), a chart (trend, bars, calendar heatmap or spread), and
   the records behind any day or bucket you tap. Two metrics can be put side
   by side, descriptively. Reports can be saved. No overall score.
   Logic in analytics.js (pure, tested). Health values are read here, on the
   device, and never sent anywhere.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, money, shortDate, plural, dur } from "./kit.js";
import { R, H, list, saveHQ } from "./registry.js";
import { hqOf } from "./records.js";
import { sourcesFor } from "./bridge.js";
import { METRICS, DEPT_ORDER, periodsFor, summarize, buckets, compare, sideBySide, heatmap, distribution, cleanReport, reportCSV, reportSummary, shareableMetrics, METRIC_GROUP } from "./analytics.js";

const DEPT_NAME = { time: "Time", health: "Health", mind: "Mind", people: "People", wealth: "Wealth", travel: "Travel", lifestyle: "Lifestyle", goals: "Goals" };
const KINDS = [["week", "Week"], ["month", "Month"], ["quarter", "Quarter"], ["year", "Year"], ["custom", "Custom"], ["life", "Life period"]];
const VIZ = [["trend", "Trend"], ["bars", "Bars"], ["heatmap", "Calendar"], ["distribution", "Spread"]];
const DEFAULT = { metrics: ["time.recorded", "cal.scheduled", "social.moments"], kind: "month", vs: "prev", viz: "trend", grain: "auto" };

function fmt(v, unit, cur) {
  if (v == null) return "—";
  if (unit === "min") return dur(Math.round(v));
  if (unit === "h") return `${v} h`;
  if (unit === "money") return money(v, cur);
  if (unit === "days") return `${v} day${v === 1 ? "" : "s"}`;
  return String(v);
}
const state = (ctx) => { const p = ctx.params || {}; const saved = p.r ? (hqOf(ctx.state).analytics.saved || []).find((x) => x.id === p.r) : null; const base = saved ? cleanReport(saved) : null;
  return { metrics: p.m ? p.m.split(",").filter((id) => METRICS[id]).slice(0, 6) : base?.metrics || DEFAULT.metrics, kind: p.k || base?.kind || DEFAULT.kind, vs: p.vs || base?.vs || DEFAULT.vs, viz: p.v || base?.viz || DEFAULT.viz, grain: p.g || base?.grain || "auto", a: p.a || base?.a || null, b: p.b || base?.b || null, lp: p.lp || null, sel: p.sel || null, x: p.x || null, y: p.y || null, saved }; };

function chart(sum, a, b, viz, grain, unit, cur, id) {
  if (viz === "heatmap") {
    const hm = heatmap(sum, a, b);
    const lvl = (v) => (v == null ? "na" : v <= 0 ? "l0" : v <= hm.levels[0] ? "l1" : v <= hm.levels[1] ? "l2" : v <= hm.levels[2] ? "l3" : "l4");
    return `<div class="anx-hm" role="grid" aria-label="${esc(sum.m.label)} by day">${["M", "T", "W", "T", "F", "S", "S"].map((d) => `<span class="anx-hd">${d}</span>`).join("")}${hm.weeks.map((w) => w.map((c) => c ? `<button type="button" class="anx-hc ${lvl(c.v)}" data-act="anx-sel" data-id="${id}" data-k="${c.k}" title="${esc(`${shortDate(c.k)}: ${c.v == null ? "no data" : fmt(c.v, unit, cur)}`)}"></button>` : `<span class="anx-hc out"></span>`).join("")).join("")}</div>
      <p class="anx-leg"><span class="anx-hc na"></span>no data <span class="anx-hc l0"></span>none <span class="anx-hc l2"></span>some <span class="anx-hc l4"></span>most</p>`;
  }
  if (viz === "distribution") {
    const d = distribution(sum), max = Math.max(1, ...d.bins.map((x) => x.n));
    return d.n ? `<div class="anx-dist" role="img" aria-label="How ${esc(sum.m.label.toLowerCase())} spread over ${d.n} days">${d.bins.map((x) => `<span style="--h:${((x.n / max) * 100).toFixed(1)}%" title="${esc(`${fmt(x.from, unit, cur)}–${fmt(x.to, unit, cur)}: ${x.n} day${x.n === 1 ? "" : "s"}`)}"><i></i><small>${esc(fmt(x.from, unit, cur))}</small></span>`).join("")}</div><p class="hint small">${d.n} days with data, grouped by value.</p>` : `<p class="hint small">No data in this period.</p>`;
  }
  const bk = buckets(sum, a, b, grain);
  const vals = bk.list.map((x) => x.value).filter((v) => v != null), max = Math.max(1e-9, ...vals);
  const label = (k) => (bk.grain === "month" ? shortDate(k).split(" ")[0] : bk.grain === "week" ? shortDate(k) : String(Number(k.slice(8))));
  if (viz === "bars" || bk.list.length < 3) {
    return `<div class="anx-bars" role="img" aria-label="${esc(sum.m.label)} by ${bk.grain}">${bk.list.map((x) => `<button type="button" class="anx-b${x.value == null ? " na" : ""}" style="--h:${x.value == null ? 0 : ((x.value / max) * 100).toFixed(1)}%" data-act="anx-sel" data-id="${id}" data-k="${x.key}" data-grain="${bk.grain}" title="${esc(`${label(x.key)}: ${x.value == null ? "no data" : fmt(x.value, unit, cur)}${x.known < x.days ? ` (${x.known} of ${x.days} days with data)` : ""}`)}"><i></i><small>${esc(label(x.key))}</small></button>`).join("")}</div>`;
  }
  const W = 600, Hh = 150, n = bk.list.length, step = W / Math.max(1, n - 1);
  const pts = bk.list.map((x, i) => ({ x: Math.round(i * step * 10) / 10, y: x.value == null ? null : Math.round((Hh - 12 - (x.value / max) * (Hh - 24)) * 10) / 10, b: x }));
  const segs = []; let curSeg = [];
  for (const p of pts) { if (p.y == null) { if (curSeg.length) segs.push(curSeg); curSeg = []; } else curSeg.push(p); }
  if (curSeg.length) segs.push(curSeg);
  return `<svg class="anx-line" viewBox="-6 0 ${W + 12} ${Hh + 18}" role="img" aria-label="${esc(sum.m.label)} over time; gaps are days with no data">
    <line x1="0" x2="${W}" y1="${Hh - 12}" y2="${Hh - 12}" class="anx-ax"/>
    ${segs.map((sg) => `<path d="${sg.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ")}" class="anx-path"/>`).join("")}
    ${pts.filter((p) => p.y != null).map((p) => `<a href="#" data-act="anx-sel" data-id="${id}" data-k="${p.b.key}" data-grain="${bk.grain}"><circle cx="${p.x}" cy="${p.y}" r="3.5" class="anx-dot"><title>${esc(`${label(p.b.key)}: ${fmt(p.b.value, unit, cur)}`)}</title></circle></a>`).join("")}
    ${pts.filter((_, i) => i === 0 || i === n - 1 || i % Math.ceil(n / 6) === 0).map((p) => `<text x="${p.x}" y="${Hh + 12}" class="anx-tx">${esc(label(p.b.key))}</text>`).join("")}
  </svg>`;
}

R.pages.analytics = {
  title: "Analytics",
  render: (ctx) => {
    const st = ctx.state, hq = hqOf(st), k = ctx.today, cur = hq.wealth.currency;
    const s = state(ctx);
    const periods = (hq.analytics.periods || []);
    const lp = s.kind === "life" ? periods.find((x) => x.id === s.lp) || periods[0] || null : null;
    const P = periodsFor(s.kind === "life" && !lp ? "custom" : s.kind, k, { a: lp?.a || s.a, b: lp?.b || s.b, vs: s.vs === "none" ? null : s.vs, name: lp?.name });
    if (s.vs === "none") P.prev = null;
    const accounts = list(st, "account");
    const input = { lib: st.library || {}, cats: hq.time.categories, today: k, now: Date.now(), src: sourcesFor(ctx), cur, curOf: (t) => accounts.find((a) => a.id === t.accountId)?.currency || cur };
    const byDept = {};
    for (const [id, m] of Object.entries(METRICS)) (byDept[m.dept] ||= []).push([id, m]);
    const cards = s.metrics.map((id) => {
      const c = compare(id, input, P), m = METRICS[id];
      const sel = s.sel && s.sel.startsWith(`${id}|`) ? s.sel.slice(id.length + 1) : null;
      let recs = [], selLabel = "";
      if (sel) { const [key, grain] = sel.split("~"); const days = grain === "week" ? Array.from({ length: 7 }, (_, i) => { const d = new Date(`${key}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); }) : grain === "month" ? Object.keys(c.cur.byDay).filter((d) => d.startsWith(key.slice(0, 7))) : [key];
        recs = days.flatMap((d) => c.cur.recs(d).map((r) => ({ ...r, d }))); selLabel = grain === "week" ? `week of ${shortDate(key)}` : grain === "month" ? shortDate(key).split(" ")[0] : shortDate(key); }
      return `<section class="card anx-c" data-flip><div class="anx-ch"><div><b>${esc(m.label)}</b><small>${esc(DEPT_NAME[m.dept])} · ${esc(m.agg === "avg" ? "average a day" : "total")}</small></div><button type="button" class="x sm" data-act="anx-rm" data-id="${id}" aria-label="Remove ${esc(m.label)}">×</button></div>
        <div class="anx-v"><b>${esc(fmt(c.cur.value, m.unit, cur))}</b>${c.cur.coverage < 1 ? `<small>${c.cur.known} of ${c.cur.days} days with data</small>` : ""}</div>
        ${c.prev ? c.comparable ? `<p class="anx-cmp ${c.delta > 0 ? "up" : c.delta < 0 ? "dn" : ""}">${c.delta === 0 ? "Same as" : `${c.delta > 0 ? "▲" : "▼"} ${esc(fmt(Math.abs(c.delta), m.unit, cur))}${c.pct != null ? ` (${Math.abs(c.pct)}%)` : ""} ${c.delta > 0 ? "more than" : "less than"}`} ${esc(P.prev.label.toLowerCase())}${c.basis === "per recorded day" ? ", per recorded day" : ""}</p>` : `<p class="anx-cmp na">${esc(c.why)}</p>` : ""}
        ${chart(c.cur, P.cur.a, P.cur.b, s.viz, s.grain, m.unit, cur, id)}
        ${sel ? `<div class="anx-drill"><div class="anx-dh"><b>${esc(selLabel)}</b><button type="button" class="linkish small" data-act="anx-sel" data-id="${id}" data-k="">Close</button></div>${recs.length ? `<ul>${recs.slice(0, 30).map((r) => `<li><span>${esc(r.title)}</span><small>${esc(shortDate(r.d))}${r.value != null ? ` · ${esc(fmt(r.value, m.unit === "h" ? "h" : m.unit === "money" ? "money" : m.unit === "count" ? "count" : "min", cur))}` : ""}</small></li>`).join("")}</ul>` : `<p class="hint small">${m.dept === "health" ? "Health values come from your daily log; open Health for the day." : "No records behind this."}</p>`}</div>` : ""}
        <p class="hint small">${esc(m.zero)}</p>
      </section>`;
    });
    const sbs = s.x && s.y && METRICS[s.x] && METRICS[s.y] ? sideBySide(s.x, s.y, input, P.cur.a, P.cur.b) : null;
    const opt = (sel) => Object.entries(METRICS).map(([id, m]) => `<option value="${id}"${sel === id ? " selected" : ""}>${esc(m.label)}</option>`).join("");
    const saved = hq.analytics.saved || [];
    return `${header(ctx, { title: "Analytics", sub: "Your records over time, any department, any period. Days with nothing recorded are shown as no data, not as idle. There's no overall score.", actions: `<div class="anx-acts"><button type="button" class="btn ghost" data-act="anx-csv" aria-label="Download these figures as a CSV file">${icon("download")}<span>CSV</span></button><button type="button" class="btn ghost" data-act="anx-print">${icon("printer")}<span>Print or PDF</span></button><button type="button" class="btn ghost" data-act="anx-share">${icon("share")}<span>Share a copy</span></button><button type="button" class="btn" data-act="anx-save">${icon("bookmark")}<span>${s.saved ? "Update report" : "Save as report"}</span></button></div>` })}
    <div class="anx-bar">
      <div class="kx-seg sm" role="group" aria-label="Period">${KINDS.map(([v, l]) => `<button type="button" class="kx-sgb${s.kind === v ? " on" : ""}" aria-pressed="${s.kind === v}" data-act="anx-set" data-key="k" data-v="${v}">${l}</button>`).join("")}</div>
      ${s.kind === "custom" ? `<form class="anx-rng" data-form="anx-range"><input type="date" name="a" value="${esc(P.cur.a)}" max="${esc(k)}" aria-label="From"><span>to</span><input type="date" name="b" value="${esc(P.cur.b)}" max="${esc(k)}" aria-label="To"><button class="btn sm">Apply</button></form>` : ""}
      ${s.kind === "life" ? `<div class="anx-rng">${periods.length ? `<select aria-label="Life period" data-act-change="anx-lp">${periods.map((x) => `<option value="${esc(x.id)}"${lp?.id === x.id ? " selected" : ""}>${esc(x.name)} (${esc(shortDate(x.a))} – ${esc(shortDate(x.b))})</option>`).join("")}</select>` : `<span class="hint small">No periods yet.</span>`}<button type="button" class="btn sm ghost" data-act="anx-lp-new">${icon("plus")}<span>Name a period</span></button></div>` : ""}
      <label class="anx-vs"><span>Compare with</span><select data-act-change="anx-vs"><option value="prev"${s.vs === "prev" ? " selected" : ""}>The period before</option><option value="year"${s.vs === "year" ? " selected" : ""}>A year earlier</option><option value="none"${s.vs === "none" ? " selected" : ""}>Nothing</option></select></label>
      <div class="kx-seg sm" role="group" aria-label="Chart">${VIZ.map(([v, l]) => `<button type="button" class="kx-sgb${s.viz === v ? " on" : ""}" aria-pressed="${s.viz === v}" data-act="anx-set" data-key="v" data-v="${v}">${l}</button>`).join("")}</div>
    </div>
    <p class="anx-print-h">${esc(s.saved?.name || "Analytics")} · Ash HQ · printed ${esc(shortDate(k))} ${esc(k.slice(0, 4))}. Worked out from your records; days with nothing recorded are no data.</p>
    <p class="anx-per">${esc(P.cur.label)}: ${esc(shortDate(P.cur.a))} – ${esc(shortDate(P.cur.b))}${P.prev ? ` · compared with ${esc(shortDate(P.prev.a))} – ${esc(shortDate(P.prev.b))}` : ""}</p>
    <div class="anx-grid"><div class="anx-main">${cards.join("") || section("", empty({ ico: "chart", title: "Pick something to look at", text: "Add a metric from the list." }))}</div>
    <div class="anx-side" role="complementary" aria-label="Metrics and reports">
      <section class="card"><div class="cardhead"><h2 data-ico="chart">Metrics</h2><span class="hint small">up to 6</span></div>
        ${DEPT_ORDER.filter((d) => byDept[d]).map((d) => `<div class="anx-md"><small>${esc(DEPT_NAME[d])}</small><div>${byDept[d].map(([id, m]) => `<button type="button" class="anx-mc${s.metrics.includes(id) ? " on" : ""}" aria-pressed="${s.metrics.includes(id)}" data-act="anx-tog" data-id="${id}">${esc(m.label)}</button>`).join("")}</div></div>`).join("")}
      </section>
      <section class="card"><div class="cardhead"><h2 data-ico="layers">Side by side</h2></div>
        <form class="anx-sbs" data-form="anx-sbs"><select name="x" aria-label="First metric">${opt(s.x || s.metrics[0])}</select><select name="y" aria-label="Second metric">${opt(s.y || s.metrics[1] || "money.spent")}</select><button class="btn sm">Compare</button></form>
        ${sbs ? sbs.enough ? `<p class="anx-sbr">On the ${sbs.high.days} days with more ${esc(sbs.x.label.toLowerCase())} (above ${esc(fmt(sbs.median, sbs.x.unit, cur))}), ${esc(sbs.y.label.toLowerCase())} averaged <b>${esc(fmt(sbs.high.y, sbs.y.unit, cur))}</b>; on the other ${sbs.low.days} days, <b>${esc(fmt(sbs.low.y, sbs.y.unit, cur))}</b>.</p><p class="hint small">${icon("info")} ${esc(sbs.note)} Based on ${sbs.n} days with both.</p>` : `<p class="hint small">${esc(sbs.why)} ${esc(sbs.note)}</p>` : `<p class="hint small">Look at two metrics on the same days. It describes; it never claims one causes the other.</p>`}
      </section>
      <section class="card"><div class="cardhead"><h2 data-ico="bookmark">Saved reports</h2></div>
        ${saved.length ? `<ul class="anx-saved">${saved.map((r) => `<li class="${s.saved?.id === r.id ? "on" : ""}"><a href="#/analytics?r=${encodeURIComponent(r.id)}"><b>${esc(r.name)}</b><small>${esc(`${r.metrics.length} metric${r.metrics.length === 1 ? "" : "s"} · ${(KINDS.find(([v]) => v === r.kind) || [, r.kind])[1]}`)}</small></a><select class="anx-every" data-act-change="anx-every" data-id="${esc(r.id)}" aria-label="Repeat ${esc(r.name)}"><option value=""${!r.every ? " selected" : ""}>Once</option><option value="weekly"${r.every === "weekly" ? " selected" : ""}>Weekly</option><option value="monthly"${r.every === "monthly" ? " selected" : ""}>Monthly</option></select><button type="button" class="x sm" data-act="anx-del" data-id="${esc(r.id)}" aria-label="Delete ${esc(r.name)}">×</button></li>`).join("")}</ul><p class="hint small">Weekly or monthly: a notification when the week (on Mondays) or month (on the 1st) it covers is over, opening it for exactly that period.</p>` : `<p class="hint small">Save a set of metrics and a period to come back to.</p>`}
      </section>
    </div></div>`;
  },
};

const cur = () => state(H.ctx());
const setP = (patch) => { H.setRouteParams({ ...(H.ctx().params || {}), ...patch }); return false; }; // setRouteParams replaces; keep the rest of the view
R.acts["anx-set"] = (el) => setP({ [el.dataset.key]: el.dataset.v, sel: null });
R.acts["anx-vs"] = (el) => setP({ vs: el.value, sel: null });
R.acts["anx-lp"] = (el) => setP({ lp: el.value, sel: null });
R.acts["anx-tog"] = (el) => { const s = cur(); const id = el.dataset.id; const m = s.metrics.includes(id) ? s.metrics.filter((x) => x !== id) : [...s.metrics, id].slice(-6); return setP({ m: m.join(",") || null, sel: null }); };
R.acts["anx-rm"] = (el) => { const s = cur(); return setP({ m: s.metrics.filter((x) => x !== el.dataset.id).join(",") || null, sel: null }); };
R.acts["anx-sel"] = (el) => { const k = el.dataset.k; return setP({ sel: k ? `${el.dataset.id}|${k}${el.dataset.grain && el.dataset.grain !== "day" ? `~${el.dataset.grain}` : ""}` : null }); };
R.forms["anx-range"] = (f) => { const a = f.elements.a.value, b = f.elements.b.value; if (!a || !b || a > b) { H.toast("Pick a start on or before the end"); return; } setP({ a, b, k: "custom", sel: null }); };
R.forms["anx-sbs"] = (f) => { setP({ x: f.elements.x.value, y: f.elements.y.value }); };
R.acts["anx-save"] = () => { const s = cur(); if (s.saved) { saveReport(s.saved.name); return false; } H.openPanel({ kind: "anx-save", name: s.metrics.map((id) => METRICS[id].label).slice(0, 2).join(" and ") }); return false; };
R.panels["anx-save"] = (ctx, p) => `<form class="rse" data-form="anx-save"><header class="rse-h"><div><div class="eyebrow">Analytics</div><h2>Save as a report</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
  <p class="hint small">Keeps these metrics, the period and the chart, to open again from Saved reports.</p>
  <label class="kxf"><span class="kxf-l">Name</span><span class="kx-sv wide"><input name="name" required maxlength="80" value="${esc(p.name || "")}" data-focus></span></label>
  <footer class="rse-f"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save report</button></footer></form>`;
R.forms["anx-save"] = (f) => { const name = f.elements.name.value.trim(); if (!name) return; H.closePanel(); saveReport(name); };
function saveReport(name) {
  const s = cur(), hq = hqOf(H.state());
  const r = cleanReport({ id: s.saved?.id, name, metrics: s.metrics, kind: s.kind, vs: s.vs, a: s.a, b: s.b, viz: s.viz, grain: s.grain, every: s.saved?.every || "" });
  if (!r) { H.toast("Add a metric first"); return; }
  saveHQ({ ...hq, analytics: { ...hq.analytics, saved: [...(hq.analytics.saved || []).filter((x) => x.id !== r.id), r] } });
  H.toast(s.saved ? "Report updated" : "Report saved"); H.setRouteParams({ r: r.id, m: null, k: null, vs: null, v: null, g: null });
}
R.acts["anx-del"] = (el) => { const hq = hqOf(H.state()); const before = hq.analytics.saved; saveHQ({ ...hq, analytics: { ...hq.analytics, saved: before.filter((x) => x.id !== el.dataset.id) } }); H.toast("Report deleted", { label: "Undo", run: () => saveHQ({ ...hqOf(H.state()), analytics: { ...hqOf(H.state()).analytics, saved: before } }) }); return false; };
/* Sprint 11 §20: export, print, share and repeat */
function reportScope() {
  const ctx = H.ctx(), st = ctx.state, hq = hqOf(st), k = ctx.today, cur = hq.wealth.currency, s = state(ctx);
  const periods = hq.analytics.periods || [];
  const lp = s.kind === "life" ? periods.find((x) => x.id === s.lp) || periods[0] || null : null;
  const P = periodsFor(s.kind === "life" && !lp ? "custom" : s.kind, k, { a: lp?.a || s.a, b: lp?.b || s.b, vs: s.vs === "none" ? null : s.vs, name: lp?.name });
  if (s.vs === "none") P.prev = null;
  const accounts = list(st, "account");
  const input = { lib: st.library || {}, cats: hq.time.categories, today: k, now: Date.now(), src: sourcesFor(ctx), cur, curOf: (t) => accounts.find((a) => a.id === t.accountId)?.currency || cur };
  return { s, P, input, cur, name: s.saved?.name || "Analytics" };
}
R.acts["anx-csv"] = () => {
  const { s, P, input, name } = reportScope();
  if (!s.metrics.length) { H.toast("Add a metric first"); return false; }
  const blob = new Blob([reportCSV(s.metrics, input, P.cur.a, P.cur.b)], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `ash-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "report"}-${P.cur.a}-to-${P.cur.b}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  H.toast("CSV downloaded: one row a day; empty cells are days with no data");
  return false;
};
R.acts["anx-print"] = () => { window.print(); return false; };
R.acts["anx-share"] = () => { H.openPanel({ kind: "anx-share", priv: false }); return false; };
function shareText(includePrivate) {
  const { s, P, input, cur, name } = reportScope();
  const ids = shareableMetrics(s.metrics, includePrivate);
  const rows = reportSummary(ids, input, P);
  const lines = [`${name}: ${P.cur.label} (${shortDate(P.cur.a)} – ${shortDate(P.cur.b)})`];
  for (const r of rows) lines.push(`• ${r.label}: ${fmt(r.value, r.unit, cur)}${r.agg === "avg" ? " a day on average" : ""}${r.known < r.days ? ` (${r.known} of ${r.days} days recorded)` : ""}${r.comparable ? `, ${r.delta > 0 ? "up" : r.delta < 0 ? "down" : "same as"} ${r.delta ? fmt(Math.abs(r.delta), r.unit, cur) : ""}${r.pct != null && r.delta ? ` (${Math.abs(r.pct)}%)` : ""} against ${P.prev.label.toLowerCase()}` : ""}`);
  const left = s.metrics.length - ids.length;
  lines.push("From Ash HQ, worked out from recorded data. Days with nothing recorded are no data, not zero.");
  return { text: lines.join("\n"), left, total: s.metrics.length };
}
R.panels["anx-share"] = (ctx, p) => {
  const x = shareText(p.priv);
  return `<div class="rse"><header class="rse-h"><div><div class="eyebrow">Analytics</div><h2>Share a copy</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <p class="hint small">A plain-text summary you can paste anywhere. Nothing is sent until you copy or share it yourself.</p>
    <label class="hq-check"><input type="checkbox" data-act-change="anx-share-priv"${p.priv ? " checked" : ""}> <span><b>Include private figures</b><em>Money, time with people and travel are left out unless you tick this.${x.left ? ` ${x.left} of ${x.total} left out now.` : ""}</em></span></label>
    <pre class="anx-share">${esc(x.text)}</pre>
    <footer class="rse-f"><button type="button" class="btn" data-close>Close</button>${typeof navigator !== "undefined" && navigator.share ? `<button type="button" class="btn" data-act="anx-share-go">${icon("share")}<span>Share…</span></button>` : ""}<button type="button" class="btn primary" data-act="anx-share-copy">${icon("copy")}<span>Copy</span></button></footer></div>`;
};
R.acts["anx-share-priv"] = (el) => { H.openPanel({ kind: "anx-share", priv: el.checked }); return false; };
const sharedNow = () => shareText(!!document.querySelector('#paneldlg [data-act-change="anx-share-priv"]')?.checked).text;
R.acts["anx-share-copy"] = () => { navigator.clipboard?.writeText(sharedNow()).then(() => H.toast("Copied"), () => H.toast("Couldn't copy; select the text instead")); return false; };
R.acts["anx-share-go"] = () => { navigator.share?.({ title: "Ash HQ report", text: sharedNow() }).catch(() => {}); return false; };
R.acts["anx-every"] = (el) => {
  const hq = hqOf(H.state());
  saveHQ({ ...hq, analytics: { ...hq.analytics, saved: (hq.analytics.saved || []).map((r) => (r.id === el.dataset.id ? { ...r, every: el.value } : r)) } });
  H.toast(el.value ? `It will arrive ${el.value === "weekly" ? "each Monday" : "on the 1st"}` : "It won't repeat");
  return false;
};
R.acts["anx-lp-new"] = () => { H.openPanel({ kind: "anx-lp" }); return false; };
R.panels["anx-lp"] = (ctx) => `<form class="rse" data-form="anx-lp"><header class="rse-h"><div><div class="eyebrow">Life period</div><h2>Name a period</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
  <p class="hint small">A stretch of your life to look back on: a job, a move, a training block, a year abroad.</p>
  <label class="kxf"><span class="kxf-l">Name</span><span class="kx-sv wide"><input name="name" required maxlength="80" placeholder="e.g. First year in the new flat" data-focus></span></label>
  <div class="rse-g"><label class="kxf"><span class="kxf-l">From</span><span class="kx-sv"><input type="date" name="a" required></span></label><label class="kxf"><span class="kxf-l">To</span><span class="kx-sv"><input type="date" name="b" required value="${esc(ctx.today)}"></span></label></div>
  <footer class="rse-f"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></footer></form>`;
R.forms["anx-lp"] = (f) => {
  const name = f.elements.name.value.trim(), a = f.elements.a.value, b = f.elements.b.value;
  if (!name || !a || !b || a > b) { H.toast("Add a name and a start on or before the end"); return; }
  const hq = hqOf(H.state()), id = `lp${Date.now().toString(36)}`;
  saveHQ({ ...hq, analytics: { ...hq.analytics, periods: [...(hq.analytics.periods || []), { id, name, a, b }] } });
  H.closePanel(); H.setRouteParams({ k: "life", lp: id, sel: null });
};

R.quick.push({ id: "analytics", label: "Analytics", icon: "chart", dept: "overview", act: "nav-analytics", words: "analytics trends compare stats chart report" });
R.acts["nav-analytics"] = () => { location.hash = "#/analytics"; return false; };
