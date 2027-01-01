/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Your 168 hours (#/hours?w=) in Time.
   One bar for the whole week (recorded, scheduled, business meetings from
   Specular HQ, logged sleep, not recorded), planned vs recorded by category,
   when in the week you're usually booked (a heatmap of the last eight
   weeks), context switches per day, and days fuller than your working
   hours. "Not recorded" is never called free; scheduled is never done.
   Logic in time2.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, shortDate, dur, WD } from "./kit.js";
import { R, H, list } from "./registry.js";
import { hqOf } from "./records.js";
import { addDays, parseKey } from "./recur.js";
import { week168, plannedVsRecorded, weekHeatmap, contextSwitches, fullerDays } from "./time2.js";
import { sleepMinutes } from "../metrics.js";

const mondayOf = (k) => { const d = parseKey(k), off = (d.getDay() + 6) % 7; return addDays(k, -off); };
const h = (m) => (m >= 60 ? `${Math.round((m / 60) * 10) / 10} h` : `${m} min`);
const LAYER = [["recorded", "Recorded", "var(--a-time)"], ["scheduled", "Scheduled", "color-mix(in srgb, var(--a-time) 45%, var(--s3, #333))"], ["business", "Business (Specular HQ)", "var(--a-wealth)"], ["sleep", "Sleep you logged", "var(--a-mind)"], ["unrecorded", "Not recorded", "var(--s2)"]];

R.pages.hours = {
  title: "Your 168 hours",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, hq = hqOf(st);
    const ws = /^\d{4}-\d{2}-\d{2}$/.test(ctx.params?.w || "") ? mondayOf(ctx.params.w) : mondayOf(k);
    const events = list(st, "event"), entries = list(st, "timeentry"), bridged = list(st, "bridged");
    const sleepByDay = {};
    for (let i = 0; i < 7; i++) { const d = addDays(ws, i), m = sleepMinutes(st.days?.[d] || {}); if (m != null) sleepByDay[d] = m; }
    const w = week168({ events, entries, bridged, sleepByDay, weekStart: ws });
    const pvr = plannedVsRecorded(w).slice(0, 10), heat = weekHeatmap({ events, entries, weekStart: ws, weeks: 8 }), cs = contextSwitches({ events, entries, weekStart: ws });
    const full = fullerDays(w, hq.time.workStart, hq.time.workEnd);
    const maxHeat = Math.max(1, ...heat.flat()), maxP = Math.max(1, ...pvr.map((x) => Math.max(x.planned, x.recorded)));
    const nav = `<div class="hr-nav"><button type="button" class="btn xs ghost" data-act="hr-w" data-v="${addDays(ws, -7)}" aria-label="Previous week">${icon("chevl")}</button><b>${esc(shortDate(ws))} – ${esc(shortDate(addDays(ws, 6)))}</b><button type="button" class="btn xs ghost" data-act="hr-w" data-v="${addDays(ws, 7)}" aria-label="Next week">${icon("chevr")}</button>${ws !== mondayOf(k) ? `<button type="button" class="btn xs" data-act="hr-w" data-v="">This week</button>` : ""}</div>`;
    return `${header(ctx, { title: "Your 168 hours", sub: "Where a week's time went, from your time log, calendar and linked apps. Time with nothing recorded is just that." })}
      ${nav}
      <section class="card hr-week">
        <div class="hr-bar" role="img" aria-label="${esc(LAYER.map(([key, l]) => `${l}: ${h(w.layers[key])}`).join(", "))}">${LAYER.map(([key, , c]) => w.layers[key] ? `<i style="--w:${(w.layers[key] / w.total) * 100}%;--c:${c}" title="${esc(h(w.layers[key]))}"></i>` : "").join("")}</div>
        <ul class="hr-leg">${LAYER.map(([key, l, c]) => `<li><i style="--c:${c}"></i><span>${esc(l)}</span><b>${esc(h(w.layers[key]))}</b></li>`).join("")}${w.layers.entertainment ? `<li><i style="--c:var(--a-lifestyle)"></i><span>Entertainment (Entertainment OS, reported)</span><b>${esc(h(w.layers.entertainment))}</b></li>` : ""}</ul>
        <p class="hint small">Each minute counts once: recorded, then scheduled, then business meetings. Sleep comes from bed and wake times you logged (${w.sleepDays} of 7 nights). Scheduled time is what was planned, not proof it happened.</p>
      </section>
      <div class="tw-cols">
        ${section("Planned and recorded", pvr.length ? `<ul class="hr-pvr">${pvr.map((x) => `<li><span>${esc(x.cat)}</span><span class="hr-pb"><i class="p" style="--w:${(x.planned / maxP) * 100}%"></i><i class="r" style="--w:${(x.recorded / maxP) * 100}%"></i></span><em>${esc(h(x.planned))} planned · ${esc(h(x.recorded))} recorded</em></li>`).join("")}</ul><p class="hint small">Planned is calendar time by category; recorded is your time log. Neither is a score.</p>` : `<p class="hint small">Nothing scheduled or recorded this week.</p>`, { ico: "scale" })}
        ${section("When you're usually booked", `<div class="hr-heat" role="img" aria-label="Average minutes booked or recorded for each hour of the week over the last eight weeks"><span></span>${Array.from({ length: 24 }, (_, i) => `<em>${i % 6 === 0 ? i : ""}</em>`).join("")}${heat.map((row, d) => `<b>${esc(WD[(d + 1) % 7].slice(0, 2))}</b>${row.map((v, hr) => `<i style="--v:${(v / maxHeat).toFixed(2)}" title="${esc(`${WD[(d + 1) % 7]} ${hr}:00 · about ${v} min`)}"></i>`).join("")}`).join("")}</div><p class="hint small">Average of the last eight weeks: calendar events and your time log.</p>`, { ico: "grid" })}
      </div>
      <div class="tw-cols">
        ${section("Switching between kinds of work", `<ul class="hr-cs">${cs.map((d) => `<li><span>${esc(WD[parseKey(d.date).getDay()].slice(0, 3))}</span><b>${d.switches}</b><small>${d.blocks ? `${d.blocks} blocks` : "nothing timed"}</small></li>`).join("")}</ul><p class="hint small">How often the category changed between back-to-back blocks (less than 30 minutes apart).</p>`, { ico: "repeat" })}
        ${section("Days fuller than your working hours", full.length ? `<ul class="mdr-list">${full.map((d) => `<li><span><b>${esc(WD[parseKey(d.date).getDay()])} ${esc(shortDate(d.date))}</b><small>${esc(h(d.minutes))} scheduled · ${esc(h(d.over))} beyond ${esc(hq.time.workStart)}–${esc(hq.time.workEnd)}</small></span></li>`).join("")}</ul>` : `<p class="hint small">No day this week has more scheduled than your working window (${esc(hq.time.workStart)}–${esc(hq.time.workEnd)}).</p>`, { ico: "calendar" })}
      </div>`;
  },
};
R.acts["hr-w"] = (el) => { H.setRouteParams(el.dataset.v ? { w: el.dataset.v } : {}); return false; };
