/* ──────────────────────────────────────────────────────────────────────────
   Hydration on the page: a card on Today with quick-adds, and the Hydration
   page — the day against its checkpoints, every drink (tap to change or
   delete), electrolytes, training/rest, week and month, and settings.
   ────────────────────────────────────────────────────────────────────────── */
import {
  hydrationOf, hydrationDay, hydrationStats, volText, QUICK_ML, QUICK_OZ, ML_PER_OZ, MAX_ML_PER_HOUR, VOL_UNITS, checkpointAmounts,
} from "./hydration.js";
import { nowMinutes, clock12, toMin } from "./checkpoints.js";
import { checkpointPanel, vessel } from "./checkpointview.js";
import { esc, tip } from "./charts.js";
import { weekStartOf } from "./week.js";
import { getDayStart, addDays } from "./metrics.js";

export const WATER_COLOR = "#5CC8F0";
export const HYD_BACK = 60;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const parse = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d, 12); };
const short = (k) => { const d = parse(k); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
/** 14.29 → "14.3", 100 → "100" — a checkpoint's share as it's shown and typed. */
const pctText = (p) => String(Math.round(p * 10) / 10);
const dayName = (k) => { const d = parse(k); return `${WD[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`; };
const WHY = { override: "set by you", workout: "workout logged", plan: "from your plan", default: "no plan for today" };
const TYPE = { training: "Training", rest: "Rest", recovery: "Recovery" };

/** The hydration day being shown (today unless you stepped back). */
export const hydDayOf = (ctx) => { const k = ctx.ui.hydDay; return k && k < ctx.today && k >= addDays(ctx.today, -HYD_BACK) ? k : ctx.today; };

/** Today's (or a past day's) hydration, with where you stand if it's today. */
export function hydNow(ctx, k = ctx.today) {
  const isToday = k === ctx.today;
  return hydrationDay(ctx.days[k], ctx.g, k, { isToday, min: isToday ? nowMinutes(new Date(), getDayStart()) : 0 });
}

/** One plain line: where you stand, and — if behind — a gentle pace, never a rush. */
function guidance(d, h, g) {
  const f = (ml) => volText(ml, h.unit);
  if (!d.status) return d.met ? "Target reached that day." : d.logged ? `${f(d.target - d.current)} short of the target that day — that's fine; tomorrow is its own day.` : "Nothing logged that day.";
  switch (d.status) {
    case "done": return "Target reached — drink to thirst from here; there's nothing extra to earn.";
    case "ahead": return "Ahead of the schedule — no need to drink more than you want.";
    case "on": return d.upcoming ? `On track. Next checkpoint: ${f(d.upcoming.amount)} by ${clock12(d.upcoming.t)}.` : "On track.";
    case "early": return `The schedule starts at ${clock12(toMin(g.wakeTarget || "07:00"))}; the first checkpoint is ${f(d.points[0]?.amount || 0)} by ${clock12(d.points[0]?.t || 630)}.`;
    case "behind": {
      const c = d.catchUp;
      if (!c) return "A little behind — steady sips through the evening are plenty.";
      return c.capped
        ? `A little behind — no need to catch up all at once. A glass now and steady sips; it's fine to reach the ${clock12(c.by)} checkpoint a bit short.`
        : `A little behind — about ${f(Math.round(c.suggest / 50) * 50)} before ${clock12(c.by)} gets you back on schedule. Steady sips, not all at once.`;
    }
    default: return "";
  }
}

function quickAdds(ctx, k, h) {
  const list = h.unit === "oz" ? QUICK_OZ.map((oz) => [Math.round(oz * ML_PER_OZ), `${oz} oz`]) : QUICK_ML.map((ml) => [ml, ml >= 1000 ? `${ml / 1000} L` : `${ml} ml`]);
  const bottles = h.bottles.map((b) => [b.ml, `${b.name} · ${volText(b.ml, h.unit)}`]);
  return `<div class="hq">${list.map(([ml, l]) => `<button type="button" class="hqb" data-act="water-add" data-ml="${ml}" data-key="${k}">+ ${esc(l)}</button>`).join("")}${bottles.map(([ml, l]) => `<button type="button" class="hqb bottle" data-act="water-add" data-ml="${ml}" data-key="${k}">+ ${esc(l)}</button>`).join("")}</div>`;
}

/**
 * An amount you can type in any unit: pick ml, L, fl oz or cups, or just write
 * "16 oz" / "1.5 L" in the box. The conversion shows underneath as you type
 * (js/app.js keeps it live); it's stored in ml.
 */
export const UNIT_KEYS = ["ml", "l", "oz", "cup"];
export function amountBox({ name = "amount", label = "Amount", value = "", unit = "ml", required = true, focus = false, hideLabel = false } = {}) {
  return `<div class="hamount" data-vol>
    <label class="field"><span${hideLabel ? ' class="sr-only"' : ""}>${esc(label)}</span><span class="inp"><input type="text" name="${name}" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="${esc(value)}"
      placeholder="${unit === "oz" ? "16" : unit === "l" ? "0.5" : unit === "cup" ? "2" : "330"}"${required ? " required" : ""}${focus ? " data-focus" : ""}></span></label>
    <div class="tabs hunits" role="radiogroup" aria-label="Unit">${UNIT_KEYS.map((u) =>
      `<label class="tab"><input type="radio" name="${name}Unit" value="${u}"${u === unit ? " checked" : ""}>${VOL_UNITS[u].label}</label>`).join("")}</div>
    <span class="hconv" aria-live="polite"></span>
  </div>`;
}
/** The unit the amount box starts in: the last one you typed in, else your display unit. */
export const typingUnit = (ctx, h) => (UNIT_KEYS.includes(ctx.ui?.hydUnit) ? ctx.ui.hydUnit : h.unit === "oz" ? "oz" : "ml");
/** A drink amount in the display unit, for a box that starts in it. */
const inUnit = (ml, unit) => (ml === "" || ml == null ? "" : unit === "ml" ? Math.round(ml) : Math.round((ml / VOL_UNITS[unit].ml) * 100) / 100);

/** The card on Today. */
export function hydrationCard(ctx) {
  const h = hydrationOf(ctx.g);
  const d = hydNow(ctx);
  return checkpointPanel({
    id: "hydration-today", title: "Hydration", color: WATER_COLOR, compact: true,
    sub: `${TYPE[d.type]} day · ${WHY[d.why]}`,
    value: d.current, target: d.target, fmt: (ml) => volText(ml, h.unit), st: d, met: d.met, art: vessel(d.current / d.target),
    guidance: guidance(d, h, ctx.g),
    actions: `${quickAdds(ctx, ctx.today, h)}<form class="hcustom compact" data-form="watercustom" data-key="${ctx.today}">
      ${amountBox({ label: "Other amount", unit: typingUnit(ctx, h), hideLabel: true })}<button type="submit" class="btn">Add</button></form>`,
    foot: `<div class="cp-foot">${d.lytes ? `<span>${d.lytes} electrolyte serving${d.lytes === 1 ? "" : "s"}</span>` : ""}<a class="linkbtn" href="#/hydration">Details, custom amounts &amp; electrolytes</a></div>`,
  });
}

/* ── the Hydration page ────────────────────────────────────────────────── */

export function hydrationTodayCard(ctx) {
  const h = hydrationOf(ctx.g);
  const k = hydDayOf(ctx);
  const isToday = k === ctx.today;
  const d = hydNow(ctx, k);
  const nav = `<div class="pager">
      <button type="button" class="nav" data-act="hyd-day" data-v="-1" aria-label="Previous day"${k <= addDays(ctx.today, -HYD_BACK) ? " disabled" : ""}>‹</button>
      <button type="button" class="nav" data-act="hyd-day" data-v="0"${isToday ? " disabled" : ""}>Today</button>
      <button type="button" class="nav" data-act="hyd-day" data-v="1" aria-label="Next day"${isToday ? " disabled" : ""}>›</button>
    </div>`;
  const override = ctx.days[k]?.dayType || "";
  const seg = [["", `Auto (${d.why === "override" ? "plan" : d.type})`], ["training", "Training"], ["rest", "Rest"], ["recovery", "Recovery"]]
    .map(([v, l]) => `<button type="button" class="tab${v === override ? " on" : ""}" data-act="daytype-set" data-v="${v}" data-key="${k}" aria-pressed="${v === override}">${esc(l)}</button>`).join("");
  const custom = `<form class="hcustom" data-form="watercustom" data-key="${k}">
      ${amountBox({ unit: typingUnit(ctx, h) })}
      <label class="field htime"><span>Time</span><span class="inp"><input type="time" name="t" value="${isToday ? "" : "12:00"}" placeholder="now"></span></label>
      <button type="submit" class="btn">Add</button>
      <button type="button" class="btn" data-act="lytes-open" data-key="${k}">+ Electrolytes</button>
    </form>`;
  return `<div class="hpage-top">
    ${checkpointPanel({
      id: "hydration-day", title: isToday ? "Today" : dayName(k), color: WATER_COLOR,
      sub: `${TYPE[d.type]} day · ${WHY[d.why]}`,
      value: d.current, target: d.target, fmt: (ml) => volText(ml, h.unit), st: isToday ? d : null, met: d.met, art: vessel(d.current / d.target),
      guidance: guidance(d, h, ctx.g), nav,
      actions: `${isToday ? quickAdds(ctx, k, h) : ""}${custom}<div class="hday"><span>Day type</span><div class="tabs">${seg}</div></div>`,
    })}
  </div>`;
}

export function hydrationLogCard(ctx) {
  const h = hydrationOf(ctx.g);
  const k = hydDayOf(ctx);
  const d = hydNow(ctx, k);
  const rows = [
    ...d.water.map((e) => ({ ...e, kind: "water" })),
    ...d.lytesList.map((e) => ({ ...e, kind: "lytes" })),
  ].sort((a, b) => a.t.localeCompare(b.t));
  const list = rows.map((e) => e.kind === "water"
    ? `<li><button type="button" class="hrow" data-act="water-edit" data-v="${esc(e.id)}" data-key="${k}"><span class="ht">${esc(clock12(toMin(e.t)))}</span><b>${esc(volText(e.ml, h.unit))}</b><em>water</em></button></li>`
    : `<li><button type="button" class="hrow lytes" data-act="lytes-open" data-v="${esc(e.id)}" data-key="${k}"><span class="ht">${esc(clock12(toMin(e.t)))}</span><b>${e.n} serving${e.n === 1 ? "" : "s"}</b><em>${esc([e.name || "electrolytes", e.mg ? `${e.mg} mg sodium` : "", e.ml ? volText(e.ml, h.unit) : ""].filter(Boolean).join(" · "))}</em></button></li>`).join("");
  return `<section class="card hlog">
    <h2>Drinks <span class="sub">${esc(dayName(k))} · tap one to change or delete it</span></h2>
    ${list ? `<ul class="hlist">${list}</ul>` : `<div class="nodata">Nothing logged ${k === ctx.today ? "yet today" : "that day"}.</div>`}
    ${h.lytesTarget ? `<p class="hint small">Electrolytes: ${d.lytes} of ${h.lytesTarget} serving${h.lytesTarget === 1 ? "" : "s"}.</p>` : ""}
  </section>`;
}

export function hydrationStatsCard(ctx) {
  const h = hydrationOf(ctx.g);
  const range = ctx.ui.hydRange === "month" ? "month" : "week";
  const today = ctx.today;
  const a = range === "week" ? weekStartOf(today) : `${today.slice(0, 8)}01`;
  const end = range === "week" ? addDays(a, 6) : (() => { const d = parse(a); return `${today.slice(0, 8)}${String(new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()).padStart(2, "0")}`; })();
  const s = hydrationStats(ctx.days, ctx.g, a, end, today);
  const s30 = hydrationStats(ctx.days, ctx.g, addDays(today, -29), today, today);
  const keys = [];
  for (let k = a; k <= end; k = addDays(k, 1)) keys.push(k);
  const byKey = Object.fromEntries(s.rows.map((r) => [r.key, r]));
  const bars = keys.map((k) => {
    const r = byKey[k];
    const p = r?.logged ? Math.min(1, r.current / r.target) : 0;
    const label = !r ? "" : r.logged ? `${volText(r.current, h.unit)} of ${volText(r.target, h.unit)}${r.met ? " · target reached" : ""}` : "Nothing logged";
    return `<div class="hb${r?.met ? " met" : ""}${k > today ? " future" : ""}" ${r ? tip(dayName(k), label, r.type === "training" ? "Training day" : "Rest day") : ""}><span style="height:${(p * 100).toFixed(0)}%"></span><em>${range === "week" ? WD[parse(k).getDay()][0] : parse(k).getDate()}</em></div>`;
  }).join("");
  const cell = (label, v, note) => `<div><span>${label}</span><b>${v}</b>${note ? `<em>${note}</em>` : ""}</div>`;
  return `<section class="card hstats">
    <div class="cardhead"><h2>Hydration <span class="sub">${range === "week" ? `week of ${short(a)}` : `${MONTHS[parse(a).getMonth()]} ${a.slice(0, 4)}`}</span></h2>
      <div class="tabs">${[["week", "Week"], ["month", "Month"]].map(([v, l]) => `<button type="button" class="tab${v === range ? " on" : ""}" data-act="hyd-range" data-v="${v}">${l}</button>`).join("")}</div></div>
    <div class="hstat-cells">
      ${cell("Average a day", s.avg == null ? "—" : volText(Math.round(s.avg), h.unit), `${s.logged} day${s.logged === 1 ? "" : "s"} logged`)}
      ${cell("Target reached", s.logged ? `${s.met} of ${s.logged}` : "—", s.rate == null ? "" : `${Math.round(s.rate * 100)}% of logged days`)}
      ${cell("Last 30 days", s30.avg == null ? "—" : volText(Math.round(s30.avg), h.unit), s30.rate == null ? "" : `target ${Math.round(s30.rate * 100)}% of days`)}
      ${cell("Electrolytes", s.lytesAvg == null ? "—" : `${Math.round(s.lytesAvg * 10) / 10}`, "servings a day")}
    </div>
    <div class="hbars${range === "month" ? " month" : ""}">${bars}</div>
    <p class="foot-note">A full bar is the day's target; more than that looks the same — there's nothing extra to earn. Days with nothing logged are left out of the averages, and today counts once it's reached its target.</p>
  </section>`;
}

export function hydrationSettingsCard(ctx) {
  const h = hydrationOf(ctx.g);
  const open = !!ctx.ui.hydSettingsOpen;
  const head = `<div class="cardhead"><h2>Settings <span class="sub">targets, checkpoints, bottles, reminders</span></h2><button type="button" class="btn" data-act="hyd-settings">${open ? "Close" : "Change"}</button></div>`;
  if (!open) {
    return `<section class="card hsettings" id="hyd-settings">${head}
      <p class="hint small">Training days ${esc(volText(h.targets.training, h.unit))}, rest days ${esc(volText(h.targets.rest, h.unit))}, in ${h.unit === "oz" ? "fluid ounces" : "millilitres"}. Checkpoints are shares of the day's target, so they follow it when you change it. Checkpoint reminders are ${h.reminders ? "on" : "off"}. Training or rest comes from your plan (Settings → Training) or a workout you log, unless you set the day yourself.</p></section>`;
  }
  const u = h.unit;
  const show = (ml) => (u === "oz" ? Math.round((ml / ML_PER_OZ) * 10) / 10 : ml);
  const unitLabel = u === "oz" ? "fl oz" : "ml";
  const pts = (type) => {
    const list = [...h.checkpoints[type], { at: "", pct: "" }, { at: "", pct: "" }];
    const amounts = checkpointAmounts(h.checkpoints[type], h.targets[type]);
    return `<div class="hcp" data-kind="${type}"><b>${type === "training" ? "Training day" : "Rest day"}</b>${list.map((p, i) => `<div class="hcp-row">
        <label class="field"><span class="sr-only">Time</span><span class="inp"><input type="time" name="${type}-at-${i}" value="${esc(p.at)}"></span></label>
        <label class="field"><span class="sr-only">Share of the day's target by then</span><span class="inp"><input type="number" name="${type}-pct-${i}" min="1" max="100" step="any" inputmode="decimal" value="${p.pct === "" ? "" : pctText(p.pct)}" placeholder="—"><em>%</em></span></label>
        <em class="hcp-ml" data-cp-ml="${type}-${i}">${p.pct === "" ? "" : esc(volText(amounts[i].amount, u))}</em>
      </div>`).join("")}</div>`;
  };
  const bottles = [...h.bottles, { id: "", name: "", ml: "" }];
  return `<section class="card hsettings" id="hyd-settings">${head}
    <form data-form="hydration">
      <input type="hidden" name="shownUnit" value="${u}">
      <h3>Units</h3>
      <div class="tabs" role="radiogroup">${[["ml", "Millilitres"], ["oz", "Fluid ounces"]].map(([v, l]) => `<label class="tab${v === u ? " on" : ""}"><input type="radio" name="unit" value="${v}"${v === u ? " checked" : ""} class="sr-only">${l}</label>`).join("")}</div>
      <h3>Daily targets</h3>
      <div class="fields">
        <label class="field"><span>Training days</span><span class="inp"><input type="number" name="training" min="1" step="any" value="${show(h.targets.training)}" required><em>${unitLabel}</em></span></label>
        <label class="field"><span>Rest days</span><span class="inp"><input type="number" name="rest" min="1" step="any" value="${show(h.targets.rest)}" required><em>${unitLabel}</em></span></label>
        <label class="field"><span>Electrolytes a day</span><span class="inp"><input type="number" name="lytesTarget" min="0" max="20" step="1" value="${h.lytesTarget}"><em>servings (0 = just track)</em></span></label>
      </div>
      <h3>Checkpoints <span class="sub">share of the day's target by each time — they scale with the target, so lowering it lowers every checkpoint. Clear a row to remove it.</span></h3>
      <div class="hcps">${pts("training")}${pts("rest")}</div>
      <h3>Bottles <span class="sub">each gets a quick-add button. Clear a name to remove one.</span></h3>
      <div class="hbottles">${bottles.map((b, i) => `<div class="hcp-row">
        <label class="field"><span class="sr-only">Name</span><span class="inp"><input name="bottle-name-${i}" value="${esc(b.name)}" maxlength="40" placeholder="e.g. Gym bottle"><input type="hidden" name="bottle-id-${i}" value="${esc(b.id)}"></span></label>
        <label class="field"><span class="sr-only">Holds</span><span class="inp"><input type="number" name="bottle-ml-${i}" min="0" step="any" value="${b.ml === "" ? "" : show(b.ml)}" placeholder="holds"><em>${unitLabel}</em></span></label>
      </div>`).join("")}</div>
      <h3>Reminders</h3>
      <label class="chk"><input type="checkbox" name="reminders"${h.reminders ? " checked" : ""}><i style="--c:${WATER_COLOR}"></i>Nudge me at a checkpoint I haven't reached (within 45 minutes of it, never later)</label>
      <p class="hint small">Reminders arrive like your other notifications and respect quiet hours (Notifications page). They never ask you to make up a gap quickly — suggestions are capped at ${volText(MAX_ML_PER_HOUR, u)} an hour.</p>
      <div class="actions"><button type="submit" class="btn primary">Save</button><span class="saved" data-saved hidden>Saved</span></div>
    </form>
  </section>`;
}

/** Read the settings form back into goals.hydration (in ml). */
export function readHydrationForm(f, prev) {
  // The numbers are read in the unit they were shown in; the unit choice only changes how they're shown next.
  const unit = f.querySelector("input[name=unit]:checked")?.value === "oz" ? "oz" : "ml";
  const u = f.elements.shownUnit?.value === "oz" ? "oz" : "ml";
  const ml = (v) => (v === "" || v == null ? null : Math.round(u === "oz" ? Number(v) * ML_PER_OZ : Number(v)));
  const pts = (type) => {
    const out = [];
    for (let i = 0; f.elements[`${type}-at-${i}`]; i++) {
      const at = f.elements[`${type}-at-${i}`].value, pct = Number(f.elements[`${type}-pct-${i}`].value);
      if (at && pct > 0 && pct <= 100) out.push({ at, pct: Math.round(pct * 100) / 100 });
    }
    return out;
  };
  const bottles = [];
  for (let i = 0; f.elements[`bottle-name-${i}`]; i++) {
    const name = f.elements[`bottle-name-${i}`].value.trim(), m = ml(f.elements[`bottle-ml-${i}`].value);
    if (name && m) bottles.push({ id: f.elements[`bottle-id-${i}`].value || `b${Date.now().toString(36)}${i}`, name, ml: m });
  }
  return {
    ...prev, unit,
    targets: { training: ml(f.elements.training.value), rest: ml(f.elements.rest.value) },
    checkpoints: { training: pts("training"), rest: pts("rest") },
    bottles, lytesTarget: Number(f.elements.lytesTarget.value) || 0, reminders: f.elements.reminders.checked,
  };
}

/* ── forms in the panel ────────────────────────────────────────────────── */

export function waterForm(ctx, draft) {
  const h = hydrationOf(ctx.g);
  const e = ctx.days[draft.key]?.water?.[draft.id];
  if (!e) return "";
  const unit = h.unit === "oz" ? "oz" : "ml";
  return `<form data-form="wateredit" data-key="${draft.key}" data-id="${esc(draft.id)}">
    <header><div><div class="eyebrow">${esc(dayName(draft.key))}</div><h2>Change this drink</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    ${amountBox({ unit, value: inUnit(e.ml, unit), focus: true })}
    <div class="fields">
      <label class="field"><span>Time</span><span class="inp"><input type="time" name="t" value="${esc(e.t)}" required></span></label>
    </div>
    <footer><button type="button" class="btn danger ghost" data-act="water-del" data-v="${esc(draft.id)}" data-key="${draft.key}">Delete</button><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></footer>
  </form>`;
}

export function lytesForm(ctx, draft) {
  const h = hydrationOf(ctx.g);
  const e = draft.id ? ctx.days[draft.key]?.lytes?.[draft.id] : null;
  const last = (() => { for (let i = 0; i < 30; i++) { const l = Object.values(ctx.days[addDays(ctx.today, -i)]?.lytes || {}).at(-1); if (l) return l; } return null; })();
  const v = e || { n: 1, name: last?.name || "", mg: last?.mg || "", ml: last?.ml || "" };
  const unit = h.unit === "oz" ? "oz" : "ml";
  return `<form data-form="lytes" data-key="${draft.key}" data-id="${esc(draft.id || "")}">
    <header><div><div class="eyebrow">${esc(dayName(draft.key))}</div><h2>${e ? "Change electrolytes" : "Log electrolytes"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="fields">
      <label class="field"><span>What</span><span class="inp"><input name="name" value="${esc(v.name || "")}" maxlength="40" placeholder="e.g. LMNT, Liquid I.V."></span></label>
      <label class="field"><span>Servings</span><span class="inp"><input type="number" name="n" min="0.25" max="20" step="0.25" value="${v.n}" required data-focus></span></label>
      <label class="field"><span>Sodium (optional)</span><span class="inp"><input type="number" name="mg" min="0" max="10000" step="any" value="${v.mg || ""}"><em>mg</em></span></label>
      <label class="field"><span>Time</span><span class="inp"><input type="time" name="t" value="${esc(e?.t || "")}"></span></label>
    </div>
    ${amountBox({ name: "ml", label: "Mixed in (optional)", unit, value: inUnit(v.ml, unit), required: false })}
    <p class="hint small">Tracked on their own. Anything they're mixed into also counts toward the day's fluid.</p>
    <footer>${e ? `<button type="button" class="btn danger ghost" data-act="lytes-del" data-v="${esc(draft.id)}" data-key="${draft.key}">Delete</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></footer>
  </form>`;
}

export function hydrationPage(ctx) {
  return `<div class="grid wide-right">${hydrationTodayCard(ctx)}<div class="sidecol">${hydrationLogCard(ctx)}</div></div>
    ${hydrationStatsCard(ctx)}
    ${hydrationSettingsCard(ctx)}`;
}

/** Percent of today's target, for the rail. */
export function hydPct(ctx) {
  const d = hydNow(ctx);
  return d.logged ? Math.round(Math.min(1, d.current / d.target) * 100) : null;
}

/** Keep the ml beside each checkpoint % current while the settings form is being typed in. */
export function syncCheckpointHints(f) {
  const u = f.elements.shownUnit?.value === "oz" ? "oz" : "ml";
  const toMlShown = (v) => (u === "oz" ? Number(v) * ML_PER_OZ : Number(v));
  for (const type of ["training", "rest"]) {
    const target = Math.round(toMlShown(f.elements[type]?.value));
    for (let i = 0; f.elements[`${type}-at-${i}`]; i++) {
      const out = f.querySelector(`[data-cp-ml="${type}-${i}"]`);
      const pct = Number(f.elements[`${type}-pct-${i}`].value);
      if (!out) continue;
      out.textContent = target > 0 && pct > 0 && pct <= 100 ? volText(checkpointAmounts([{ at: "", pct }], target)[0].amount, u) : "";
    }
  }
}
