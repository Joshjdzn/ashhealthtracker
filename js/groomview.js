/* ──────────────────────────────────────────────────────────────────────────
   The Grooming page: today's routine as a checklist in collapsible sections
   (morning, shower, after the shower, evening, overnight care), scheduled
   grooming & maintenance on its own card, how consistent you've been (daily
   care is the headline; maintenance and overnight care have their own
   figures), treatment cycles, a calendar of past days, your products,
   appearance photos with notes, and the routine editor. Every number comes
   from grooming.js.

   ctx.state.grooming is your saved routine (null until you change
   anything: DEFAULT_ROUTINE stands in); products are ctx.state.library.products.
   ────────────────────────────────────────────────────────────────────────── */
import {
  SECTIONS, CATEGORIES, PRODUCT_STATUS, DEFAULT_ROUTINE, WEEKDAY_SHORT, WEEKDAY_LONG, GROUPS, DAILY_SECTIONS, PICK_HINTS, walkRoutine, summary, adherence,
  unlockProgress, schedText, currentSched, replacement, usageOf, stepsUsing, addDays, isOffNow, offUntil, itemExists, LOOK_FIELDS, UNLOCK_WINDOW,
  groupOf, pickable, lastUsed, entryState,
} from "./grooming.js";
import { timeText } from "./hq/kit.js";
import { esc, tip, ring } from "./charts.js";
import { weekStartOf, inWeekOrder } from "./week.js";
import { photosCard, ALBUMS, bodyOf } from "./bodyview.js";
import { weightAt } from "./bodycomp.js";
import { fmt1 } from "./metrics.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const parse = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d, 12); };
const short = (k) => { const d = parse(k); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
const dayName = (k) => { const d = parse(k); return `${WEEKDAY_SHORT[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`; };
const pctText = (p) => (p == null ? "—" : `${Math.round(p * 100)}%`);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const CHECK = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const CHEV = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const FLAME = `<svg viewBox="0 0 16 16" class="ico" aria-hidden="true"><path d="M8.2 1.5c.4 2.3-1.4 3.4-2.5 4.9C4.6 7.8 4 9 4 10.3 4 12.9 5.9 14.5 8 14.5s4-1.5 4-4.1c0-1.6-.8-2.8-1.6-3.6.1 1.2-.4 2.1-1.2 2.4.6-2.8-.2-5.8-1-7.7z" fill="currentColor"/></svg>`;
export const GROOM_COLOR = "#62D6C4";
/** How far back the checklist can go to fill in a day you missed. */
export const GROOM_BACK = 60;

export const routineOf = (ctx) => ctx.state.grooming || DEFAULT_ROUTINE;
const itemsById = (routine) => Object.fromEntries(routine.items.map((x) => [x.id, x]));
const productsOf = (ctx) => (ctx.state.library?.products || []);

/** The walk through your routine for this draw (worked out once per draw). */
export function groomWalk(ctx) {
  if (ctx._groom) return ctx._groom;
  const pick = ctx.ui.groomDay && ctx.ui.groomDay < ctx.today ? ctx.ui.groomDay : null;
  const first = Object.keys(ctx.days).filter((k) => ctx.days[k]?.groom).sort()[0];
  const firstKey = [first, pick].filter(Boolean).sort()[0];
  ctx._groom = walkRoutine(routineOf(ctx), ctx.days, ctx.today, { firstKey });
  return ctx._groom;
}
/** The day the checklist shows. */
export const groomDayOf = (ctx) => {
  const k = ctx.ui.groomDay;
  return k && k <= ctx.today && k >= addDays(ctx.today, -GROOM_BACK) ? k : ctx.today;
};

/* ── the checklist ─────────────────────────────────────────────────────── */

function badge(item, row, k, today, env = {}) {
  const s = currentSched(item);
  const out = [];
  if (item.avoidAfter && env.groom && entryState(env.groom[item.avoidAfter]).done && !row.done) {
    const trigger = env.by?.[item.avoidAfter];
    out.push(["late", trigger && /shav/i.test(trigger.name) ? "Shaved today — go gently or skip it" : `${trigger?.name || "Done"} today — go gently or skip it`]);
  }
  if (row.state === "optional") out.push(["opt", "Optional"]);
  if (row.info.n) out.push(["cyc", `Treatment ${row.info.n} of ${row.info.of}`]);
  if (s.type === "days") out.push(["", schedText(s)]);
  if (s.type === "every") {
    if (row.info.overdue > 0) out.push(["late", `Overdue ${plural(row.info.overdue, "day")}`]);
    else if (row.state === "required") out.push(["due", "Due today"]);
    else if (row.state === "available") out.push(["", row.info.dueOn === k ? "Due today" : `Due by ${WEEKDAY_SHORT[parse(row.info.dueOn).getDay()]}`]);
    if (row.info.last) out.push(["", `Last ${row.info.last === addDays(k, -1) ? "yesterday" : short(row.info.last)}`]);
  }
  if (s.type === "asNeeded" && row.info.everyHours && row.times.length && k === today) {
    const last = row.times.at(-1);
    const [h, m] = last.split(":").map(Number);
    const next = h * 60 + m + row.info.everyHours * 60;
    if (next < 24 * 60) out.push(["", `Next by ${clock12(next)}`]);
  }
  return out.map(([c, t]) => `<span class="gtag ${c}">${esc(t)}</span>`).join("");
}
const clock12 = (mins) => timeText(`${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`);
const hm12 = (t) => timeText(t);

/** Why an item isn't on today's list, in a few words. */
function notTodayWhy(item, row, walk, k) {
  if (row.state === "off") { const u = offUntil(item, k); return u ? `paused until ${short(u)}` : "switched off"; }
  if (row.state === "waiting") {
    if (item.startOn) return `starts ${short(item.startOn)}`;
    const u = unlockProgress(walk, item, k);
    return u ? `starts after ${u.window} days of consistent basic skincare — ${u.have} of ${u.need} so far` : "waiting";
  }
  if (item.unlock && !item.startOn && !walk.unlockedOn[item.id]) {
    const u = unlockProgress(walk, item, k);
    return `starts after ${u.window} days of consistent basic skincare — ${u.have} of ${u.need} so far`;
  }
  if (row.info.when) {
    const names = row.info.when.map((id) => walk.names?.[id]).filter(Boolean);
    return names.length === 1 ? `only after ${names[0]}` : "only after one of its steps";
  }
  const s = currentSched(item);
  if (s.type === "every") return row.info.next ? `next from ${WEEKDAY_SHORT[parse(row.info.next).getDay()]} ${short(row.info.next)}` : schedText(s);
  if (s.type === "cycle") return row.info.cycle ? "cycle finished" : "no cycle running";
  return schedText(s);
}

const CHECKLIST = SECTIONS.filter((x) => x.group !== "maint");
const skipText = (r) => (r.missed ? "Skipped — counts as missed" : "Didn't apply");

/** One step on a day's list: a tick, a styling picker, an overnight start and finish, or times for as-needed steps. */
function itemRow(ctx, env, r) {
  const { by, k, today } = env;
  const item = by[r.id];
  const s = currentSched(item);
  const times = s.type === "asNeeded" && s.everyHours;
  const id = esc(r.id);
  const cls = ["gi", r.done ? "done" : "", r.skipped ? "skipped" : "", r.state === "optional" || r.state === "available" ? "soft" : ""].filter(Boolean).join(" ");
  let tick, extra = "", action = "";
  if (item.pick) {
    const open = !!ctx.ui.groomPickOpen?.[r.id];
    tick = `<button type="button" class="gchk" data-act="groom-pickopen" data-v="${id}" aria-expanded="${open}" aria-label="${esc(item.name)}: choose what you used${r.done ? ", done" : ""}">${CHECK}</button>`;
    const chosen = r.used.map((pid) => env.products[pid]?.name || "a product you removed");
    const said = chosen.length ? `Used: ${chosen.join(", ")}` : r.done ? "Done — products not noted" : open ? "" : "Tap to choose what you used";
    if (said) extra += `<span class="gpk-said">${esc(said)}</span>`;
    if (open) {
      const choices = item.products.map((pid) => env.products[pid]).filter((p) => p && (pickable(p) || r.used.includes(p.id)));
      extra += choices.length
        ? `<div class="gchips" role="group" aria-label="${esc(item.name)}">${choices.map((p) => `<button type="button" class="gchip" data-act="groom-use" data-v="${id}" data-p="${esc(p.id)}" data-key="${k}" aria-pressed="${r.used.includes(p.id)}"><b>${esc(p.name)}</b>${PICK_HINTS[p.id] || p.purpose ? `<span>${esc(PICK_HINTS[p.id] || p.purpose)}</span>` : ""}</button>`).join("")}</div>`
        : `<span class="gpk-said">No products to pick from — add them to this step in Edit routine.</span>`;
      if (r.done && !r.used.length) action = `<button type="button" class="gmore" data-act="groom-clear" data-v="${id}" data-key="${k}">Clear</button>`;
    }
  } else if (item.span) {
    tick = r.done
      ? `<button type="button" class="gchk" data-act="groom-clear" data-v="${id}" data-key="${k}" aria-pressed="true" aria-label="${esc(item.name)}, done — tap to clear">${CHECK}</button>`
      : `<button type="button" class="gchk" data-act="groom-night" data-which="start" data-v="${id}" data-key="${k}" aria-pressed="false" aria-label="${esc(item.name)}: put in now">${CHECK}</button>`;
    const when = [r.start ? `In ${hm12(r.start)}` : "", r.end ? `out ${hm12(r.end)}` : ""].filter(Boolean).join(" · ");
    if (when) extra += `<span class="gpk-said">${esc(when)}</span>`;
    if (!r.done && !r.skipped) action = `<button type="button" class="gmore" data-act="groom-night" data-which="start" data-v="${id}" data-key="${k}">Put in</button>`;
    else if (r.start && !r.end) action = `<button type="button" class="gmore" data-act="groom-night" data-which="end" data-v="${id}" data-key="${k}">Took out</button>`;
  } else {
    tick = times
      ? `<button type="button" class="gchk add" data-act="groom-time" data-v="${id}" data-key="${k}" title="Log an application now" aria-label="Log ${esc(item.name)} now">+</button>`
      : `<button type="button" class="gchk" data-act="groom-tick" data-v="${id}" data-key="${k}" aria-pressed="${r.done}" aria-label="${esc(item.name)}${r.done ? ", done" : ""}">${CHECK}</button>`;
    if (times && r.times.length) extra += `<div class="gtimes">${r.times.map((t) => `<span class="gtime">${esc(hm12(t))}<button type="button" data-act="groom-time-del" data-v="${id}" data-key="${k}" data-t="${t}" aria-label="Remove ${esc(hm12(t))}">×</button></span>`).join("")}</div>`;
  }
  const skipLine = r.skipped ? `<span class="gskip">${skipText(r)}${r.reason ? ` — ${esc(r.reason)}` : ""}</span>` : "";
  if (r.skipped) action = `<button type="button" class="gmore" data-act="groom-unskip" data-v="${id}" data-key="${k}">Undo</button>`;
  else if (!action && r.state === "required" && !r.done) action = `<button type="button" class="gmore" data-act="groom-skip" data-v="${id}" data-key="${k}">Skip</button>`;
  return `<li class="${cls}">
    ${tick}
    <div class="gtext"><b>${esc(item.name)}</b>${item.detail ? `<span>${esc(item.detail)}</span>` : ""}${skipLine}
      <div class="gtags">${badge(item, r, k, today, env)}</div>${extra}</div>
    ${action}
  </li>`;
}

/** Rows worth listing for a day, and the rest ("Not today"). */
const splitRows = (rows) => {
  const shown = rows.filter((r) => ["required", "optional", "available"].includes(r.state) || r.done || r.skipped);
  return { shown, hidden: rows.filter((r) => !shown.includes(r)) };
};
function notTodayList(env, hidden, label = "Not today:") {
  if (!hidden.length) return "";
  const { by, k, walk } = env;
  return `<div class="gnot"><span>${esc(label)}</span> ${hidden.map((r) => {
    const item = by[r.id];
    const why = notTodayWhy(item, r, walk, k);
    return `<button type="button" class="gnotc${r.done ? " done" : ""}" data-act="groom-tick" data-v="${esc(r.id)}" data-key="${k}" ${tip(item.name, why, r.done ? "Done anyway — doesn't count toward the score" : "Tap if you did it anyway (doesn't count toward the score)")}>${esc(item.name)} <em>${esc(why)}</em></button>`;
  }).join("")}</div>`;
}

/** Overnight care from the night before that hasn't been finished: take it out this morning, still that night's. */
function lastNight(ctx, env) {
  const prevKey = addDays(env.k, -1);
  const prev = env.walk.days[prevKey];
  if (!prev?.logged) return ""; // logging only this would make that whole day count, so it waits for you to open that day
  const rows = prev.rows.filter((r) => env.by[r.id]?.span && r.state === "required" && !r.skipped && !r.end);
  if (!rows.length) return "";
  const label = prevKey === addDays(ctx.today, -1) ? "Last night" : `The night of ${dayName(prevKey)}`;
  return `<div class="glast"><b>${esc(label)}</b>${rows.map((r) => {
    const item = env.by[r.id];
    const id = esc(r.id);
    return `<div class="glast-row"><span>${esc(item.name)}${r.start ? ` <em>in since ${esc(hm12(r.start))}</em>` : " <em>not logged</em>"}</span>
      <button type="button" class="btn sm primary" data-act="groom-night" data-which="end" data-v="${id}" data-key="${prevKey}">${r.start ? "Took it out" : "Wore it — took it out now"}</button>
      ${r.start ? "" : `<button type="button" class="gmore" data-act="groom-skip" data-v="${id}" data-key="${prevKey}">Didn't wear it</button>`}</div>`;
  }).join("")}</div>`;
}

function envOf(ctx, k) {
  const walk = groomWalk(ctx);
  const routine = routineOf(ctx);
  const by = itemsById(routine);
  walk.names ||= Object.fromEntries(routine.items.map((x) => [x.id, x.name]));
  const products = Object.fromEntries(productsOf(ctx).map((p) => [p.id, p]));
  return { walk, routine, by, k, today: ctx.today, day: walk.days[k], groom: ctx.days[k]?.groom || {}, products };
}

export function routineCard(ctx) {
  const k = groomDayOf(ctx);
  const env = envOf(ctx, k);
  const { day, walk } = env;
  const today = ctx.today;
  const isToday = k === today;
  const pct = day && day.required ? day.done / day.required : 0;
  const nav = `<div class="pager">
      <button type="button" class="nav" data-act="groom-day" data-v="-1" aria-label="Previous day"${k <= addDays(today, -GROOM_BACK) ? " disabled" : ""}>‹</button>
      <button type="button" class="nav" data-act="groom-day" data-v="0"${isToday ? " disabled" : ""}>Today</button>
      <button type="button" class="nav" data-act="groom-day" data-v="1" aria-label="Next day"${isToday ? " disabled" : ""}>›</button>
    </div>`;
  if (!day) return `<section class="card groutine" id="routine"><div class="cardhead"><h2>Routine</h2>${nav}</div><div class="nodata">Nothing to show for this day.</div></section>`;
  const sections = CHECKLIST.map((sec) => {
    const rows = day.rows.filter((r) => r.section === sec.id);
    const { shown, hidden } = splitRows(rows);
    const before = sec.id === "night" ? lastNight(ctx, env) : "";
    if (!shown.length && !hidden.length && !before) return "";
    const st = day.sections[sec.id];
    const allDone = st.required > 0 && st.done === st.required;
    const open = ctx.ui.groomOpen?.[sec.id] ?? (!allDone || !!before);
    const list = shown.map((r) => itemRow(ctx, env, r)).join("");
    return `<div class="gsec${allDone ? " complete" : ""}${open ? " open" : ""}${sec.group === "night" ? " gnightsec" : ""}">
      <button type="button" class="gsec-h" data-act="groom-sec" data-v="${sec.id}" aria-expanded="${open}">
        <span class="gname">${esc(sec.label)}${sec.group === "night" ? ` <span class="gsec-note">its own score</span>` : ""}</span>
        <span class="gcount">${st.required ? `${st.done}/${st.required}` : rows.some((r) => r.state === "optional") ? "optional" : "—"}${allDone ? ` ${CHECK}` : ""}</span>
        <span class="gbar"><span style="width:${st.required ? ((st.done / st.required) * 100).toFixed(1) : 0}%"></span></span>
        <span class="gchev">${CHEV}</span>
      </button>
      ${open ? `${before}${list ? `<ul class="gitems">${list}</ul>` : ""}${notTodayList(env, hidden)}` : ""}
    </div>`;
  }).join("");
  const head = `${day.done} of ${day.required} done${day.skipped ? ` · ${day.skipped} skipped` : ""}`;
  return `<section class="card groutine" id="routine">
    <div class="cardhead">
      <h2>${isToday ? "Today's routine" : "Routine"} <span class="sub">${esc(dayName(k))}${isToday ? "" : " · filling in a past day"}</span></h2>
      ${nav}
    </div>
    <div class="gtop">
      <div class="gtop-n"><b>${day.required ? Math.round(pct * 100) : "—"}${day.required ? "<small>%</small>" : ""}</b><span>${esc(head)} · daily care</span></div>
      <div class="gtop-bar"><span style="width:${(pct * 100).toFixed(1)}%"></span></div>
    </div>
    ${sections}
    <p class="foot-note">The score is daily care: required steps scheduled for the day. Optional, paused, not-yet-due and not-applicable steps never lower it; a step you skip on purpose counts as missed. Overnight care starts at bedtime and finishes the next morning, scored on its own, so it never lowers the next day. The list starts fresh each day; every past day stays as you left it.</p>
  </section>`;
}

/* ── scheduled grooming & maintenance ──────────────────────────────────── */

export function maintenanceCard(ctx) {
  const k = groomDayOf(ctx);
  const env = envOf(ctx, k);
  const { day, walk, routine } = env;
  if (!day) return "";
  const rows = day.rows.filter((r) => r.group === "maint");
  if (!rows.length && !routine.items.some((x) => groupOf(x.section) === "maint" && itemExists(x, ctx.today))) return "";
  const { shown, hidden } = splitRows(rows);
  // Due first, then done, then what you can do any time (the blade check).
  const order = (r) => (r.state === "required" && !r.done && !r.skipped ? 0 : r.state === "optional" && !r.done ? 1 : r.done || r.skipped ? 2 : 3);
  const list = shown.sort((a, b) => order(a) - order(b)).map((r) => itemRow(ctx, env, r)).join("");
  const soon = hidden.filter((r) => r.state === "unscheduled" && r.info.dueOn).sort((a, b) => a.info.dueOn.localeCompare(b.info.dueOn));
  const rest = hidden.filter((r) => !soon.includes(r));
  const upcoming = soon.map((r) => {
    const item = env.by[r.id];
    const n = Math.round((parse(r.info.dueOn) - parse(k)) / 864e5);
    return `<li><span>${esc(item.name)}${currentSched(item).optional ? " <em>optional</em>" : ""}</span><b>${esc(dayName(r.info.dueOn))}</b><em>in ${plural(n, "day")}</em></li>`;
  }).join("");
  // Shaving lives in the shower routine; shown here for reference, not listed twice.
  const shave = day.rows.find((r) => r.group !== "maint" && /shav/i.test(env.by[r.id].name) && currentSched(env.by[r.id]).type === "every");
  const shaveItem = shave && env.by[shave.id];
  const shaveLine = shaveItem ? `<p class="gm-shave"><b>${esc(shaveItem.name)}</b> is in your ${esc(SECTIONS.find((x) => x.id === shave.section)?.short.toLowerCase() || "daily")} routine · ${esc(schedText(currentSched(shaveItem)))}${shave.done ? " · done today" : shave.info.last ? ` · last ${esc(short(shave.info.last))}` : ""}${!shave.done && shave.info.dueOn ? ` · due ${shave.info.dueOn <= k ? "today" : esc(dayName(shave.info.dueOn))}` : ""}</p>` : "";
  const s = summary(walk, ctx.today).groups.maint;
  return `<section class="card gmaint" id="maintenance">
    <h2>Scheduled grooming & maintenance <span class="sub">${s.required ? `${pctText(s.pct)} over 30 days · ` : ""}scored on its own</span></h2>
    ${list ? `<ul class="gitems gm-list">${list}</ul>` : `<p class="hint small">Nothing due ${k === ctx.today ? "today" : "this day"}.</p>`}
    ${upcoming ? `<div class="sec-l">Coming up</div><ul class="gm-soon">${upcoming}</ul>` : ""}
    ${notTodayList(env, rest, "When it applies:")}
    ${shaveLine}
    <p class="foot-note">Weekly grooming is set to Sundays and every frequency can be changed in Edit routine. A task counts once on the day it falls due and once when you do it, not every day it waits. Optional cosmetic grooming never counts.</p>
  </section>`;
}

/* ── consistency ───────────────────────────────────────────────────────── */

export function groomStatsCard(ctx) {
  const walk = groomWalk(ctx);
  const routine = routineOf(ctx);
  const by = itemsById(routine);
  const s = summary(walk, ctx.today);
  const t = s.today;
  const row = (label, a, sub) => `<div class="gs-row" ${tip(label, a.required ? `${a.done} of ${a.required} required steps done` : "Nothing logged yet", `${plural(a.logged, "day")} logged`)}>
      <span>${label}</span><span class="gs-bar"><span style="width:${a.pct == null ? 0 : (a.pct * 100).toFixed(1)}%"></span></span><b>${pctText(a.pct)}</b>${sub ? `<em>${sub}</em>` : ""}</div>`;
  const secRows = SECTIONS.filter((sec) => DAILY_SECTIONS.includes(sec.id)).map((sec) => {
    const a = s.week.sections[sec.id];
    return `<div class="gs-sec" ${tip(sec.label, a.required ? `${a.done} of ${a.required} this week` : "Nothing logged this week")}><span>${esc(sec.short)}</span><span class="gs-bar"><span style="width:${a.pct == null ? 0 : (a.pct * 100).toFixed(1)}%"></span></span><b>${pctText(a.pct)}</b></div>`;
  }).join("");
  const missed = Object.entries(s.last30.items).filter(([id, a]) => by[id] && a.required >= 3 && a.pct < 1)
    .sort((a, b) => a[1].pct - b[1].pct).slice(0, 3)
    .map(([id, a]) => `<li><span>${esc(by[id].name)}</span><b>${pctText(a.pct)}</b></li>`).join("");
  const retinol = routine.items.find((x) => x.unlock && !x.startOn && itemExists(x, ctx.today));
  const u = retinol ? unlockProgress(walk, retinol, ctx.today) : null;
  const unlock = u && !u.unlockedOn
    ? `<div class="gs-note"><b>${esc(retinol.name)}</b> starts after ${u.window} days of consistent basic skincare (cleanser, moisturizer, sunscreen): <b>${u.have} of ${u.need}</b> complete days in the last ${u.window}. <a class="linkbtn" href="#routine-edit" data-act="groom-edit" data-v="${esc(retinol.id)}">Start it yourself</a></div>`
    : "";
  const due = productsOf(ctx).filter((p) => !p.archived).map((p) => ({ p, r: replacement(p, ctx.today) })).filter((x) => x.r && x.r.state !== "ok")
    .map(({ p, r }) => `<li class="${r.state}"><span>${esc(p.replaceWhat ? `${p.brand || p.name} ${p.replaceWhat}` : p.name)}</span><b>${r.state === "due" ? "Replace now" : `in ${plural(r.left, "day")}`}</b></li>`).join("");
  return `<section class="card gstats">
    <h2>Consistency</h2>
    <div class="gs-top">
      ${ring({ pct: t?.pct ?? 0, size: 92, stroke: 9, color: GROOM_COLOR, label: `Today ${pctText(t?.pct)}` })}
      <div class="gs-today"><b>${pctText(t?.pct)}</b><span>today</span>
        <div class="gs-streak">${FLAME}<b>${s.streak.current}</b> day${s.streak.current === 1 ? "" : "s"} <em>· best ${s.streak.best}</em></div></div>
    </div>
    ${row("This week", s.week)}
    ${row("This month", s.month)}
    ${row("Last 30 days", s.last30)}
    <div class="sec-l">By area · last 30 days</div>
    ${GROUPS.map((g) => {
      const a = s.groups[g.id];
      return `<div class="gs-sec" ${tip(g.label, a.required ? `${a.done} of ${a.required} counted over 30 days` : "Nothing counted yet")}><span>${esc({ daily: "Daily care", maint: "Maintenance", night: "Overnight" }[g.id])}</span><span class="gs-bar"><span style="width:${a.pct == null ? 0 : (a.pct * 100).toFixed(1)}%"></span></span><b>${pctText(a.pct)}</b></div>`;
    }).join("")}
    <div class="sec-l">Daily care by routine · this week</div>
    ${secRows}
    ${missed ? `<div class="sec-l">Missed most · 30 days</div><ul class="gs-list">${missed}</ul>` : ""}
    ${due ? `<div class="sec-l">Replacements</div><ul class="gs-list">${due}</ul>` : ""}
    ${unlock}
    <p class="foot-note">The headline, streak and calendar are daily care. A streak counts days with every required step done; a day you didn't log pauses it (three in a row end it), and days you didn't open the checklist are left out of the percentages.</p>
  </section>`;
}

/* ── teeth whitening and other treatment cycles ────────────────────────── */

export function cycleCard(ctx) {
  const walk = groomWalk(ctx);
  const routine = routineOf(ctx);
  const items = routine.items.filter((x) => currentSched(x).type === "cycle" && itemExists(x, ctx.today));
  if (!items.length) return "";
  const blocks = items.map((item) => {
    const s = currentSched(item);
    const cycles = item.cycles || [];
    const cur = cycles.at(-1);
    const st = cur ? walk.cycles[item.id]?.[cur.start] || { done: 0, finishedOn: null } : null;
    const active = cur && !cur.stop && !st.finishedOn;
    const past = cycles.slice(0, active ? -1 : cycles.length).reverse().map((c) => {
      const x = walk.cycles[item.id]?.[c.start] || { done: 0, finishedOn: null };
      return `<li>${esc(short(c.start))} → ${x.finishedOn ? esc(short(x.finishedOn)) : c.stop ? `stopped ${esc(short(c.stop))}` : "—"} <b>${x.done} of ${s.treatments}</b></li>`;
    }).join("");
    let body;
    if (active) {
      const left = s.treatments - st.done;
      const doneToday = !!ctx.days[ctx.today]?.groom?.[item.id];
      const finish = addDays(ctx.today, left - (doneToday ? 0 : 1));
      body = `<div class="gc-prog"><b>${st.done}</b><small>/ ${s.treatments}</small><span>treatments done · started ${esc(short(cur.start))}</span></div>
        <div class="gc-bar"><span style="width:${((st.done / s.treatments) * 100).toFixed(1)}%"></span></div>
        <p class="hint small">${left} to go — finishing around ${esc(short(finish))} if you do one a day. It's on your evening checklist while the cycle runs; a missed day just moves the end back.</p>
        <div class="actions"><button type="button" class="btn sm" data-act="groom-cycle-stop" data-v="${esc(item.id)}">Stop this cycle</button></div>`;
    } else {
      body = `<p class="hint">${cur ? (st.finishedOn ? `Last cycle finished ${esc(short(st.finishedOn))} (${st.done} treatments).` : `Last cycle stopped after ${st.done} of ${s.treatments}.`) : "Not started. While no cycle runs, it stays off your daily checklist and out of the score."}</p>
        <div class="actions"><button type="button" class="btn primary sm" data-act="groom-cycle-start" data-v="${esc(item.id)}">${cur ? "Start another cycle today" : "Start a cycle today"}</button></div>`;
    }
    return `<div class="gcycle">
      <div class="gc-h"><b>${esc(item.name)}</b><span>${esc(item.detail || schedText(s))}</span></div>
      ${body}
      ${past ? `<details class="howto"><summary>Earlier cycles</summary><ul class="gs-list">${past}</ul></details>` : ""}
    </div>`;
  }).join("");
  return `<section class="card gcycles" id="whitening">
    <h2>Treatment cycles <span class="sub">finite courses, tracked on their own</span></h2>
    ${blocks}
    <p class="foot-note">Crest's Professional Effects kit is usually 20 daily 30-minute treatments, but kits vary — set the number to match your box's instructions in Edit routine.</p>
  </section>`;
}

/* ── calendar & history ────────────────────────────────────────────────── */

const shade = (p) => (0.06 + Math.pow(Math.max(0, p), 1.4) * 0.5).toFixed(3);

export function groomCalendar(ctx) {
  const walk = groomWalk(ctx);
  const today = ctx.today;
  const t = parse(today);
  const off = Math.min(0, ctx.ui.groomCal || 0);
  const first = new Date(t.getFullYear(), t.getMonth() + off, 1, 12);
  const y = first.getFullYear(), m = first.getMonth();
  const mk = (d) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const last = new Date(y, m + 1, 0).getDate();
  const start = weekStartOf(mk(1));
  const end = addDays(weekStartOf(mk(last)), 6);
  const cells = [];
  for (let k = start; k <= end; k = addDays(k, 1)) {
    const d = walk.days[k];
    const inMonth = parse(k).getMonth() === m;
    const future = k > today;
    const p = d && d.logged && d.required ? (k === today ? d.done / d.required : d.done / d.required) : null;
    const cls = ["gcal-c", inMonth ? "" : "outside", future ? "future" : "", k === today ? "today" : "", d?.complete ? "complete" : "", d && !d.logged && !future ? "nolog" : ""].filter(Boolean).join(" ");
    const label = future ? "" : !d || !d.logged ? "Not logged" : `${d.done} of ${d.required} · ${pctText(p)}${d.skipped ? ` · ${d.skipped} skipped` : ""}`;
    cells.push(`<button type="button" class="${cls}" style="--a:${p == null ? 0 : shade(p)}" data-act="groom-pick" data-key="${k}"${future || k < addDays(today, -GROOM_BACK) ? " disabled" : ""} ${future ? "" : tip(dayName(k), label)} aria-label="${esc(dayName(k))}${label ? `: ${esc(label)}` : ""}">
      <span>${parse(k).getDate()}</span>${d?.complete ? CHECK : p != null ? `<em>${Math.round(p * 100)}</em>` : ""}</button>`);
  }
  const monthAd = adherence(walk, mk(1), mk(last), today);
  const completeDays = Object.values(walk.days).filter((d) => d.key >= mk(1) && d.key <= mk(last) && d.complete).length;
  // The last 12 weeks, from your chosen first day.
  const weeks = Array.from({ length: 12 }, (_, i) => { const s = addDays(weekStartOf(today), -7 * (11 - i)); return { s, a: adherence(walk, s, addDays(s, 6), today) }; });
  const bars = weeks.map(({ s, a }) => `<div class="gw" ${tip(`Week of ${short(s)}`, a.required ? `${pctText(a.pct)} · ${a.done} of ${a.required}` : "Nothing logged", `${plural(a.logged, "day")} logged`)}><span style="height:${a.pct == null ? 0 : Math.max(4, a.pct * 100).toFixed(0)}%"${a.pct == null ? ' class="none"' : ""}></span><em>${parse(s).getDate()}</em></div>`).join("");
  return `<section class="card gcal" id="groom-history">
    <div class="cardhead"><h2>History <span class="sub">${MONTHS_LONG[m]} ${y} · ${pctText(monthAd.pct)} · ${plural(completeDays, "complete day")}</span></h2>
      <div class="pager">
        <button type="button" class="nav" data-act="groom-cal" data-v="-1" aria-label="Previous month">‹</button>
        <button type="button" class="nav" data-act="groom-cal" data-v="0"${off === 0 ? " disabled" : ""}>This month</button>
        <button type="button" class="nav" data-act="groom-cal" data-v="1" aria-label="Next month"${off >= 0 ? " disabled" : ""}>›</button>
      </div></div>
    <div class="gcal-grid">${inWeekOrder(WEEKDAY_SHORT).map((w) => `<div class="gcal-wd">${w}</div>`).join("")}${cells.join("")}</div>
    <div class="sec-l">Last 12 weeks</div>
    <div class="gweeks">${bars}</div>
    <p class="foot-note">Tap a day to open its checklist and fill it in or change it. Shading is the share of required steps done; a tick is a complete day.</p>
  </section>`;
}

/* ── products ──────────────────────────────────────────────────────────── */

const money = (n) => (n == null ? "" : `$${n.toFixed(2)}`);

const STATUS_ORDER = { active: 0, optional: 1, backup: 2, paused: 3 };
const statusOf = (p) => p.status || "active";
const statusLabel = (p) => PRODUCT_STATUS.find((x) => x.id === statusOf(p))?.label || "";

export function productsCard(ctx) {
  const routine = routineOf(ctx);
  const all = productsOf(ctx);
  const live = all.filter((p) => !p.archived);
  const groups = CATEGORIES.map((c) => {
    const list = live.filter((p) => p.category === c.id).sort((a, b) => STATUS_ORDER[statusOf(a)] - STATUS_ORDER[statusOf(b)] || a.name.localeCompare(b.name));
    if (!list.length && !["face", "dental", "hair", "body"].includes(c.id)) return "";
    const rows = list.map((p) => {
      const r = replacement(p, ctx.today);
      const usage = usageOf(p, routine, ctx.today);
      const steps = stepsUsing(p, routine, ctx.today).map((x) => x.name);
      const used = lastUsed(p, routine, ctx.days, ctx.today);
      const meta = [statusOf(p) === "active" || steps.length ? usage : "", used ? `used ${used === ctx.today ? "today" : used === addDays(ctx.today, -1) ? "yesterday" : short(used)}` : "", p.purchased ? `bought ${short(p.purchased)}` : "", money(p.price)].filter(Boolean).join(" · ");
      const what = p.replaceWhat ? `${p.replaceWhat[0].toUpperCase()}${p.replaceWhat.slice(1)}` : "Replace";
      const rep = !r && p.replaceEvery ? `<span class="prep">${esc(what)}: every ${p.replaceEvery} days — tap Replaced when you next change it</span>` : r ? `<span class="prep ${r.state}">${esc(what)}: ${r.state === "due" ? `due ${r.left === 0 ? "today" : `${-r.left}d ago`}` : `by ${short(r.due)}`}</span>` : "";
      const badges = [statusOf(p) !== "active" ? `<span class="pbadge ${statusOf(p)}">${esc(statusLabel(p))}</span>` : "", p.low ? `<span class="pbadge low">Running low</span>` : ""].join("");
      const showReplaced = p.replaceEvery || p.replaceWhat;
      return `<li class="prow">
        <button type="button" class="pmain" data-act="product-open" data-v="${esc(p.id)}" ${steps.length ? tip(p.name, `Used in: ${steps.join(", ")}`) : tip(p.name, "In your inventory, not on the checklist")}>
          <b>${esc(p.name)}${badges}</b>${p.brand ? `<span class="pbrand">${esc(p.brand)}</span>` : ""}
          ${p.purpose ? `<span class="ppurp">${esc(p.purpose)}</span>` : ""}
          <span class="pmeta">${esc(meta || "Tap to add the date, price, how often you replace it…")}</span>${rep}
        </button>
        ${showReplaced ? `<button type="button" class="btn sm" data-act="product-replaced" data-v="${esc(p.id)}" title="Mark the ${esc(p.replaceWhat || "product")} as replaced today">Replaced</button>` : ""}
      </li>`;
    }).join("");
    return `<div class="pgroup"><div class="pg-h"><b>${esc(c.label)}</b><span>${list.length}</span><button type="button" class="linkbtn" data-act="product-open" data-cat="${c.id}">+ Add</button></div>
      ${rows ? `<ul>${rows}</ul>` : `<div class="pempty">Nothing here yet.</div>`}</div>`;
  }).join("");
  const archived = all.filter((p) => p.archived);
  const spent = live.reduce((s, p) => s + (p.price || 0), 0);
  const low = live.filter((p) => p.low);
  return `<section class="card products" id="products">
    <div class="cardhead"><h2>Products <span class="sub">${plural(live.length, "product")}${low.length ? ` · ${low.length} running low` : ""}${spent ? ` · ${money(spent)} on record` : ""}</span></h2>
      <button type="button" class="btn primary" data-act="product-open">Add product</button></div>
    <div class="pgroups">${groups}</div>
    ${archived.length ? `<details class="howto"><summary>Used up or no longer using (${archived.length})</summary><ul class="parch">${archived.map((p) => `<li><button type="button" class="linkbtn" data-act="product-open" data-v="${esc(p.id)}">${esc(p.name)}</button>${p.brand ? ` · ${esc(p.brand)}` : ""}</li>`).join("")}</ul></details>` : ""}
    <p class="foot-note">How often each is used comes from your routine unless you type your own; "used" is the last day a checklist step with it was ticked. A product can sit in your inventory without being on the checklist — paused and backup ones never are. Toothbrush heads and water-flosser tips are set to every 3 months — the usual advice; change it to suit.</p>
  </section>`;
}

export function productForm(ctx, draft) {
  const p = draft.id ? productsOf(ctx).find((x) => x.id === draft.id) : null;
  const v = p || { category: draft.category || "face" };
  const routine = routineOf(ctx);
  const usage = p ? usageOf({ ...p, usage: "" }, routine, ctx.today) : "";
  const steps = p ? stepsUsing(p, routine, ctx.today) : [];
  const named = p ? steps.filter((x) => x.name.toLowerCase().includes(p.name.toLowerCase())) : [];
  const used = p ? lastUsed(p, routine, ctx.days, ctx.today) : null;
  return `<form data-form="product" data-id="${esc(p?.id || "")}">
    <header><div><div class="eyebrow">${p ? "Edit product" : "New product"}</div><h2>${esc(p?.name || "Add a product")}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="fields">
      <label class="field"><span>Name</span><span class="inp"><input name="name" value="${esc(v.name || "")}" maxlength="100" required data-focus></span></label>
      <label class="field"><span>Brand</span><span class="inp"><input name="brand" value="${esc(v.brand || "")}" maxlength="60"></span></label>
      <label class="field"><span>Category</span><span class="inp"><select name="category">${CATEGORIES.map((c) => `<option value="${c.id}"${c.id === v.category ? " selected" : ""}>${esc(c.label)}</option>`).join("")}</select></span></label>
      <label class="field"><span>Status</span><span class="inp"><select name="status">${PRODUCT_STATUS.map((x) => `<option value="${x.id}"${x.id === (v.status || "active") ? " selected" : ""}>${esc(x.label)}</option>`).join("")}</select></span></label>
      <label class="field"><span>Purpose</span><span class="inp"><input name="purpose" value="${esc(v.purpose || "")}" maxlength="120" placeholder="e.g. Daily moisturizer"></span></label>
      <label class="field"><span>How often you use it</span><span class="inp"><input name="usage" value="${esc(v.usage || "")}" maxlength="80" placeholder="${esc(usage || "e.g. Twice a day")}"></span></label>
    </div>
    <label class="field wide2"><span>How to use it</span><span class="inp"><input name="directions" value="${esc(v.directions || "")}" maxlength="400" placeholder="Optional — e.g. a pea-sized amount after moisturizer"></span></label>
    ${p ? `<p class="hint small">${steps.length ? `On your checklist in: ${esc(steps.map((x) => x.name).join(", "))}. Change which steps use it in Edit routine.` : "Not on your checklist — it stays in your inventory. Add it to a step in Edit routine to track it."}${used ? ` Last used ${esc(short(used))}.` : ""}</p>` : ""}
    <div class="fields">
      <label class="field"><span>Purchased</span><span class="inp"><input type="date" name="purchased" value="${esc(v.purchased || "")}" max="${ctx.today}"></span></label>
      <label class="field"><span>Price</span><span class="inp"><em class="pre">$</em><input type="number" name="price" min="0" step="0.01" inputmode="decimal" value="${v.price ?? ""}"></span></label>
    </div>
    <h3>Replacement <span class="sub">optional — a brush head, a filter tip, a blade, or the product itself</span></h3>
    <div class="fields">
      <label class="field"><span>What gets replaced</span><span class="inp"><input name="replaceWhat" value="${esc(v.replaceWhat || "")}" maxlength="40" placeholder="e.g. brush head"></span></label>
      <label class="field"><span>Every</span><span class="inp"><input type="number" name="replaceEvery" min="1" max="3650" step="1" value="${v.replaceEvery ?? ""}"><em>days</em></span></label>
      <label class="field"><span>Last replaced</span><span class="inp"><input type="date" name="replacedOn" value="${esc(v.replacedOn || "")}" max="${ctx.today}"></span></label>
      <label class="field"><span>Or replace by</span><span class="inp"><input type="date" name="replaceOn" value="${esc(v.replaceOn || "")}"></span></label>
    </div>
    <label class="field wide2"><span>Notes</span><span class="inp"><input name="notes" value="${esc(v.notes || "")}" maxlength="400"></span></label>
    <div class="toggles">
      <label class="chk"><input type="checkbox" name="low"${v.low ? " checked" : ""}><i style="--c:#EE9A55"></i>Running low</label>
      <label class="chk"><input type="checkbox" name="archived"${v.archived ? " checked" : ""}><i style="--c:#94949E"></i>Used up / no longer using</label>
      ${named.length ? `<label class="chk"><input type="checkbox" name="renameSteps" checked><i style="--c:${GROOM_COLOR}"></i>If you rename it, rename ${named.length === 1 ? "the step" : `the ${named.length} steps`} that use${named.length === 1 ? "s" : ""} its name too</label>` : ""}
    </div>
    <footer>
      ${p ? `<button type="button" class="btn danger ghost" data-act="product-del" data-v="${esc(p.id)}">Delete</button>` : ""}
      <button type="button" class="btn" data-close>Cancel</button>
      <button type="submit" class="btn primary">Save</button>
    </footer>
  </form>`;
}

/* ── appearance ────────────────────────────────────────────────────────── */

const LOOK_TIPS = `<details class="howto"><summary>Taking comparable photos</summary>
    <ul class="mtips">
      <li>Same spot, same light (daylight from a window in front of you is kindest), same time of day — mornings are most consistent.</li>
      <li>Front-facing and both profiles at eye level, arm's length or on a timer; a neutral face, hair as you usually wear it.</li>
      <li>Skin close-up: the same area (a cheek, the jawline) in the same light, no filter. Teeth: natural light, a relaxed smile.</li>
      <li>Every 2–4 weeks is plenty; your last photo of a category shows faintly over the new one so you can line them up.</li>
      <li>Photos are for you to compare — nothing is read off them, and there's no rating or scoring of any kind.</li>
    </ul>
  </details>`;

export function appearanceCard(ctx) {
  if (ctx.state.demo) return "";
  const look = (k) => ctx.days[k]?.look;
  const notesHtml = (k) => {
    const l = look(k);
    if (!l) return "";
    return `<dl class="lnotes">${LOOK_FIELDS.filter(([f]) => l[f]).map(([f, label]) => `<div><dt>${esc(label)}</dt><dd>${esc(l[f])}</dd></div>`).join("")}</dl>`;
  };
  const wAt = (k) => weightAt(ctx.days, k);
  const g = ctx.g;
  const latest = wAt(ctx.today);
  let bf = null;
  try { bf = bodyOf(ctx).bf; } catch { /* not enough to estimate yet */ }
  const body = `<div class="lbody">
      <div><span>Weight now</span><b>${latest != null ? `${fmt1(latest)} lb` : "—"}</b><em>goal ${fmt1(g.goalWeight)} lb</em></div>
      <div><span>Body fat</span><b>${bf ? `${bf.pct.toFixed(1)}%` : "—"}</b><em>${bf ? `likely ${bf.low.toFixed(0)}–${bf.high.toFixed(0)}%` : "add your estimate in Settings → Goals"} · target ${g.targetBodyFat || 10}%</em></div>
      <p class="hint small">The same numbers as your Weight page (from your weigh-ins, readings and Settings → Goals → About you), not stored twice — update them there as your estimates change. Each photo date shows your weight around then, so grooming and weight changes can be seen together or apart.</p>
    </div>`;
  const nk = ctx.ui.lookDay && ctx.ui.lookDay <= ctx.today ? ctx.ui.lookDay : ctx.today;
  const cur = look(nk) || {};
  const form = `<form class="lform" data-form="look">
      <div class="lform-h"><b>Check-in notes</b><label class="field"><span class="sr-only">Date</span><span class="inp"><input type="date" name="date" value="${nk}" max="${ctx.today}" data-look-day></span></label></div>
      <div class="lfields">${LOOK_FIELDS.map(([f, label]) => `<label class="field"><span>${esc(label)}</span><span class="inp"><textarea name="${f}" rows="2" maxlength="600" placeholder="Optional">${esc(cur[f] || "")}</textarea></span></label>`).join("")}</div>
      <div class="actions"><button type="submit" class="btn primary sm">Save notes</button><span class="saved" data-saved hidden>Saved</span></div>
    </form>`;
  const noted = Object.keys(ctx.days).filter((k) => look(k)).sort().reverse();
  const photoDates = new Set((ctx.state.photos || []).filter((p) => ALBUMS.look.poses.includes(p.pose)).map((p) => p.date));
  const onlyNotes = noted.filter((k) => !photoDates.has(k)).slice(0, 12);
  const history = onlyNotes.length ? `<details class="howto"><summary>Notes without photos (${onlyNotes.length})</summary>${onlyNotes.map((k) => `<div class="lhist"><b>${esc(dayName(k))}</b>${notesHtml(k)}</div>`).join("")}</details>` : "";
  return photosCard(ctx, "look", {
    id: "appearance",
    empty: "No appearance photos yet. Front-facing, both profiles, a skin close-up, teeth and hair every few weeks show what changes day to day can't.",
    tips: LOOK_TIPS,
    wAt,
    extra: notesHtml,
    compareExtra: (a, b) => (look(a) || look(b) ? `<div class="lcompare">${[a, b].map((k) => `<div><b>${esc(short(k))}</b>${notesHtml(k) || `<span class="muted">No notes</span>`}</div>`).join("")}</div>` : ""),
    after: `${body}${form}${history}`,
  });
}

/* ── the routine editor ────────────────────────────────────────────────── */

export function routineEditor(ctx) {
  const routine = routineOf(ctx);
  const today = ctx.today;
  const open = !!ctx.ui.groomEditOpen;
  const body = !open ? "" : SECTIONS.map((sec) => {
    const items = routine.items.filter((x) => x.section === sec.id && itemExists(x, today));
    const rows = items.map((x, i) => {
      const s = currentSched(x);
      const off = isOffNow(x, today);
      const u = offUntil(x, today);
      const flags = [s.optional ? "optional" : "", x.basic ? "basic skincare" : "", x.pick ? "pick products each day" : "", x.span ? "bedtime to morning" : "", x.when ? "only when it applies" : "",
        x.unlock && !x.startOn ? `after ${x.unlock} days of basic skincare` : "", x.startOn && x.startOn > today ? `starts ${short(x.startOn)}` : "", off ? (u ? `paused until ${short(u)}` : "off") : ""].filter(Boolean);
      return `<li class="erow${off ? " off" : ""}">
        <span class="emove"><button type="button" class="ib" data-act="groom-move" data-v="${esc(x.id)}" data-dir="-1" aria-label="Move up"${i === 0 ? " disabled" : ""}>↑</button><button type="button" class="ib" data-act="groom-move" data-v="${esc(x.id)}" data-dir="1" aria-label="Move down"${i === items.length - 1 ? " disabled" : ""}>↓</button></span>
        <button type="button" class="ename" data-act="groom-edit" data-v="${esc(x.id)}"><b>${esc(x.name)}</b><span>${esc(schedText(s))}${flags.length ? ` · ${esc(flags.join(" · "))}` : ""}</span></button>
        <button type="button" role="switch" class="switch${off ? "" : " on"}" aria-checked="${!off}" data-act="groom-onoff" data-v="${esc(x.id)}" aria-label="${esc(x.name)} on or off"><i></i></button>
      </li>`;
    }).join("");
    return `<div class="esec"><div class="esec-h"><b>${esc(sec.label)}</b><button type="button" class="linkbtn" data-act="groom-add" data-v="${sec.id}">+ Add step</button></div><ul>${rows || `<li class="pempty">No steps.</li>`}</ul></div>`;
  }).join("");
  return `<section class="card geditor" id="routine-edit">
    <div class="cardhead"><h2>Edit routine <span class="sub">steps, products, schedules and order</span></h2>
      <button type="button" class="btn" data-act="groom-editor" aria-expanded="${open}">${open ? "Done" : "Edit routine"}</button></div>
    ${open ? `<div class="esecs">${body}</div>
      <p class="foot-note">Changes apply from today: past days keep the schedule they had, and a removed step stays in your history. Switching a step off (or pausing it) keeps it out of the score until it's back on.</p>` : `<p class="hint small">Add, remove, reorder, rename, reschedule, pause or switch off any step. Shampoo, conditioner, the scalp scrubber, the washcloth and retinol follow your weekly schedule; shaving is every 1–3 days; weekly grooming defaults to Sundays.</p>`}
  </section>`;
}

const TYPE_LABEL = { daily: "Every day", days: "On certain days", every: "Every few days", cycle: "Treatment cycle", asNeeded: "As needed" };

export function itemForm(ctx, draft) {
  const routine = routineOf(ctx);
  const item = draft.id ? routine.items.find((x) => x.id === draft.id) : null;
  const s = item ? currentSched(item) : { type: "daily" };
  const v = item || { section: draft.section || "am", name: "", detail: "", products: [] };
  const today = ctx.today;
  const off = item ? isOffNow(item, today) : false;
  const until = item ? offUntil(item, today) : null;
  const status = !off ? "on" : until ? "paused" : "off";
  const prods = productsOf(ctx).filter((p) => !p.archived || v.products.includes(p.id)).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  const start = item?.startOn ? "date" : item?.unlock ? "unlock" : "now";
  const others = routine.items.filter((x) => x.id !== item?.id && itemExists(x, today) && !x.when);
  const when = item?.when || [];
  return `<form data-form="groomitem" data-id="${esc(item?.id || "")}" data-type="${s.type}" data-start="${start}">
    <header><div><div class="eyebrow">${item ? "Edit step" : "New step"}</div><h2>${esc(item?.name || "Add a step")}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="fields">
      <label class="field"><span>Name</span><span class="inp"><input name="name" value="${esc(v.name)}" maxlength="80" required data-focus></span></label>
      <label class="field"><span>Details</span><span class="inp"><input name="detail" value="${esc(v.detail || "")}" maxlength="160" placeholder="e.g. 2 minutes"></span></label>
      <label class="field"><span>Routine</span><span class="inp"><select name="section">${SECTIONS.map((x) => `<option value="${x.id}"${x.id === v.section ? " selected" : ""}>${esc(x.label)}</option>`).join("")}</select></span></label>
      <label class="field"><span>Schedule</span><span class="inp"><select name="type" data-groom-type>${Object.entries(TYPE_LABEL).map(([t, l]) => `<option value="${t}"${t === s.type ? " selected" : ""}>${l}</option>`).join("")}</select></span></label>
    </div>
    <div class="gsf gsf-days"><span class="flabel">On</span><div class="checks">${inWeekOrder([0, 1, 2, 3, 4, 5, 6]).map((d) => `<label class="chk"><input type="checkbox" name="day" value="${d}"${(s.days || []).includes(d) ? " checked" : ""}><i style="--c:${GROOM_COLOR}"></i>${WEEKDAY_SHORT[d]}</label>`).join("")}</div></div>
    <div class="fields gsf gsf-every">
      <label class="field"><span>Can do after</span><span class="inp"><input type="number" name="min" min="1" max="365" value="${s.min ?? 2}"><em>days</em></span></label>
      <label class="field"><span>Due after</span><span class="inp"><input type="number" name="max" min="1" max="365" value="${s.max ?? s.min ?? 3}"><em>days</em></span></label>
      <label class="field"><span>On</span><span class="inp"><select name="pref"><option value="">Whichever day it falls</option>${WEEKDAY_LONG.map((d, i) => `<option value="${i}"${s.day === i ? " selected" : ""}>The nearest ${d}</option>`).join("")}</select></span></label>
      <label class="field"><span>Last done before tracking</span><span class="inp"><input type="date" name="lastDone" value="${esc(item?.lastDone || "")}" max="${today}"></span></label>
    </div>
    <div class="fields gsf gsf-cycle"><label class="field"><span>Treatments in a cycle</span><span class="inp"><input type="number" name="treatments" min="1" max="365" value="${s.treatments ?? 20}"><em>days</em></span></label></div>
    <div class="fields gsf gsf-asNeeded"><label class="field"><span>Log times, reminding every</span><span class="inp"><input type="number" name="everyHours" min="0" max="24" value="${s.everyHours ?? ""}" placeholder="—"><em>hours</em></span></label></div>
    <div class="toggles">
      <label class="chk"><input type="checkbox" name="optional"${s.optional ? " checked" : ""}><i style="--c:#94949E"></i>Optional (never counts against you)</label>
      <label class="chk"><input type="checkbox" name="basic"${v.basic ? " checked" : ""}><i style="--c:${GROOM_COLOR}"></i>Part of basic skincare</label>
      <label class="chk"><input type="checkbox" name="pick"${v.pick ? " checked" : ""}><i style="--c:${GROOM_COLOR}"></i>Choose which products you used each day</label>
      <label class="chk"><input type="checkbox" name="span"${v.span ? " checked" : ""}><i style="--c:${GROOM_COLOR}"></i>Starts at bedtime, finishes the next morning</label>
    </div>
    <details class="howto"${when.length ? " open" : ""}><summary>Only on days you do… ${when.length ? `(${when.length})` : "<span class=\"sub\">optional</span>"}</summary>
      <p class="hint small">The step is due only on days one of these is ticked — aftershave on shaving days, cleaning a tool after you use it.</p>
      <div class="checks">${others.map((x) => `<label class="chk"><input type="checkbox" name="when" value="${esc(x.id)}"${when.includes(x.id) ? " checked" : ""}><i style="--c:#94949E"></i>${esc(x.name)}</label>`).join("")}</div>
    </details>
    <h3>Starts</h3>
    <div class="fields">
      <label class="field"><span>Begin</span><span class="inp"><select name="start" data-groom-start>
        <option value="now"${start === "now" ? " selected" : ""}>Right away</option>
        <option value="unlock"${start === "unlock" ? " selected" : ""}>After ${UNLOCK_WINDOW} days of consistent basic skincare</option>
        <option value="date"${start === "date" ? " selected" : ""}>On a date</option></select></span></label>
      <label class="field gstart-date"><span>Date</span><span class="inp"><input type="date" name="startOn" value="${esc(item?.startOn || today)}"></span></label>
    </div>
    ${prods.length ? `<h3>Products used <span class="sub">links the step to your inventory</span></h3><div class="checks">${prods.map((p) => `<label class="chk"><input type="checkbox" name="product" value="${esc(p.id)}"${v.products.includes(p.id) ? " checked" : ""}><i style="--c:#94949E"></i>${esc(p.brand && !p.name.includes(p.brand) ? `${p.brand} · ${p.name}` : p.name)}</label>`).join("")}</div>` : ""}
    ${item ? `<h3>Status</h3>
    <div class="fields">
      <label class="field"><span>This step is</span><span class="inp"><select name="status">
        <option value="on"${status === "on" ? " selected" : ""}>On</option>
        <option value="paused"${status === "paused" ? " selected" : ""}>Paused until…</option>
        <option value="off"${status === "off" ? " selected" : ""}>Switched off</option></select></span></label>
      <label class="field"><span>Paused until</span><span class="inp"><input type="date" name="until" value="${esc(until || addDays(today, 7))}" min="${today}"></span></label>
    </div>` : ""}
    <p class="formerr" data-groom-err hidden></p>
    <footer>
      ${item ? `<button type="button" class="btn danger ghost" data-act="groom-remove" data-v="${esc(item.id)}">Remove step</button>` : ""}
      <button type="button" class="btn" data-close>Cancel</button>
      <button type="submit" class="btn primary">Save</button>
    </footer>
  </form>`;
}

const SKIP_REASONS = ["Ran out", "Travelling", "Skin irritation", "Not needed today", "Unwell"];
export function skipForm(ctx, draft) {
  const item = itemsById(routineOf(ctx))[draft.id];
  return `<form data-form="groomskip" data-id="${esc(draft.id)}" data-key="${draft.key}">
    <header><div><div class="eyebrow">${esc(dayName(draft.key))}</div><h2>Skip ${esc(item?.name || "this step")}?</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <fieldset class="gskipkind"><legend class="sr-only">How it counts</legend>
      <label class="chk"><input type="radio" name="kind" value="missed" required><span><b>I skipped it</b> — counts as not done, so your consistency stays honest</span></label>
      <label class="chk"><input type="radio" name="kind" value="na" required><span><b>It didn't apply</b> — left out of the day's score (indoors all day, nothing to trim, irritated skin)</span></label>
    </fieldset>
    <div class="greasons">${SKIP_REASONS.map((r) => `<button type="button" class="greason" data-act="groom-reason" data-v="${esc(r)}">${esc(r)}</button>`).join("")}</div>
    <label class="field wide2"><span>Reason</span><span class="inp"><input name="reason" maxlength="120" placeholder="Optional"></span></label>
    ${item ? `<p class="hint small">Need a break from it for a while? <button type="button" class="linkbtn" data-act="groom-edit" data-v="${esc(item.id)}">Pause this step</button> — paused steps never count.</p>` : ""}
    <footer><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></footer>
  </form>`;
}

/* ── the page ──────────────────────────────────────────────────────────── */

export function groomingPage(ctx) {
  return `<div class="grid wide-right">${routineCard(ctx)}<div class="sidecol">${groomStatsCard(ctx)}${maintenanceCard(ctx)}</div></div>
    ${cycleCard(ctx)}
    ${groomCalendar(ctx)}
    ${productsCard(ctx)}
    ${appearanceCard(ctx)}
    ${routineEditor(ctx)}`;
}

/** Steps left today, for the rail. */
export function groomLeft(ctx) {
  const d = groomWalk(ctx).days[ctx.today];
  return d ? Math.max(0, d.required - d.done) : 0;
}
