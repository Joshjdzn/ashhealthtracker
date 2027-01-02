/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Food (#/food?t=), Experiments (#/experiments) and
   Opportunities (#/radar). Logic in foodlab.js.
   Food is about places, people and cooking, not calories (Nutrition in
   Health is separate and unchanged). Experiments observe; they never claim
   a cause and refuse unsafe plans. The radar only holds what you saved from
   real sources and suggestions from your own records: no scraping, no buying.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, relDays, shortDate, money, WD } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hqOf, newId } from "./records.js";
import { hue } from "./ix.js";
import { addDays, parseKey } from "./recur.js";
import { restaurantsByPlace, diningSpend, shoppingFromMenu, cookingStats, unsafeExperiment, experimentCompare, radarSaved, radarFromRecords } from "./foodlab.js";
import { linkedValue } from "./goals.js";
import { sourcesFor } from "./bridge.js";

const tabs = (cur, opts) => `<div class="kx-seg sm mdr-tabs" role="group">${opts.map(([v, l, ico]) => `<button type="button" class="kx-sgb${cur === v ? " on" : ""}" aria-pressed="${cur === v}" data-act="fl-t" data-v="${v}">${icon(ico)}<span>${l}</span></button>`).join("")}</div>`;
R.acts["fl-t"] = (el) => { H.setRouteParams(el.dataset.v ? { t: el.dataset.v } : {}); return false; };
const mondayOf = (k) => addDays(k, -((parseKey(k).getDay() + 6) % 7));
const stars = (n) => (n ? `<span class="fl-st" aria-label="${n} of 5">${"★".repeat(n)}<i>${"★".repeat(5 - n)}</i></span>` : "");

/* ══ food ══════════════════════════════════════════════════════════════ */
R.pages.food = {
  title: "Food",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, t = ctx.params?.t || "";
    const rs = list(st, "restaurant"), cooks = list(st, "cook");
    const people = (ids) => (ids || []).map((id) => byId(st, "person", id)?.name).filter(Boolean).join(", ");
    let body;
    if (t === "cooking") {
      const stats = cookingStats(cooks);
      body = `<div class="tw-cols">${section("Cooked lately", cooks.length ? `<ul class="mdr-list">${cooks.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14).map((c) => `<li><button type="button" class="mdr-row" data-act="hq-edit" data-kind="cook" data-id="${esc(c.id)}"><span class="dl-d"><b>${esc(shortDate(c.date))}</b></span><span><b>${esc(c.dish)}${c.again ? ` ${icon("repeat")}` : ""}</b><small>${esc([people(c.people), c.note].filter(Boolean).join(" · "))}</small></span></button></li>`).join("")}</ul>` : `<p class="hint small">Log what you cook: it builds your own recipe memory.</p>`, { ico: "utensils", action: `<button type="button" class="btn sm primary" data-act="hq-new" data-kind="cook" data-preset='${esc(JSON.stringify({ date: k }))}'>${icon("plus")}<span>Log</span></button>` })}
        ${section("Your regulars", stats.length ? `<ul class="fl-reg">${stats.slice(0, 10).map((x) => `<li><b>${esc(x.dish)}</b><span>${plural(x.n, "time")}${x.again ? " · would make again" : ""}</span></li>`).join("")}</ul>` : `<p class="hint small">The dishes you make most show up here.</p>`, { ico: "star" })}</div>
        <p class="hint small">Recipes with ingredients and portions live in <a href="#/nutrition">Nutrition</a> (Health); a cooking log entry can point to one.</p>`;
    } else if (t === "week") {
      const week = /^\d{4}-\d{2}-\d{2}$/.test(ctx.params?.w || "") ? mondayOf(ctx.params.w) : mondayOf(k);
      const menu = list(st, "menu").find((m) => m.week === week) || { week, days: [] };
      const need = shoppingFromMenu(menu, list(st, "supply"));
      body = `<div class="hr-nav"><button type="button" class="btn xs ghost" data-act="fl-w" data-v="${addDays(week, -7)}" aria-label="Previous week">${icon("chevl")}</button><b>Week of ${esc(shortDate(week))}</b><button type="button" class="btn xs ghost" data-act="fl-w" data-v="${addDays(week, 7)}" aria-label="Next week">${icon("chevr")}</button></div>
        <div class="fl-week">${Array.from({ length: 7 }, (_, i) => { const day = addDays(week, i), dish = (menu.days || []).find((d) => d.date === day && d.slot === "dinner"); return `<form class="fl-day${day === k ? " today" : ""}" data-form="fl-menu" data-w="${esc(week)}" data-d="${esc(day)}"><b>${esc(WD[parseKey(day).getDay()])} <small>${esc(shortDate(day))}</small></b><input name="dish" maxlength="160" value="${esc(dish?.dish || "")}" placeholder="Dinner" aria-label="Dinner on ${esc(shortDate(day))}"><input name="ing" maxlength="600" value="${esc((dish?.ingredients || []).join(", "))}" placeholder="Ingredients, commas" aria-label="Ingredients"><button class="btn xs">Save</button></form>`; }).join("")}</div>
        ${section("Shopping for this menu", need.length ? `<ul class="fl-shop">${need.map((x) => `<li><b>${esc(x.name)}</b><small>for ${esc([...new Set(x.for)].join(", "))}</small></li>`).join("")}</ul><button type="button" class="btn sm primary" data-act="fl-shop" data-w="${esc(week)}">${icon("cart")}<span>Add ${plural(need.length, "item")} to the shopping list</span></button>` : `<p class="hint small">Add ingredients to the week's dinners; what the pantry already has (Supplies, stocked) is left off.</p>`, { ico: "cart" })}`;
    } else {
      const by = restaurantsByPlace(rs), m = diningSpend(rs, `${k.slice(0, 7)}-01`, k);
      body = `${rs.length ? by.map((c) => section(c.city, c.areas.map((a) => `${a.area ? `<h3 class="cfl-sh">${esc(a.area)}</h3>` : ""}<div class="fl-places">${a.places.map((r) => `<button type="button" class="fl-pl${r.status === "want" ? " want" : ""}" data-act="hq-edit" data-kind="restaurant" data-id="${esc(r.id)}" style="--h:${hue(r.cuisine || r.name)}"><span class="fl-cu">${esc(r.cuisine || "")}${r.favorite ? ` ${icon("heart")}` : ""}</span><b>${esc(r.name)}</b>${stars(r.rating)}<small>${esc(r.status === "want" ? "want to try" : [(r.visits || []).length ? plural(r.visits.length, "visit") : "", r.price ? "$".repeat(r.price) : "", (r.dishes || []).slice(0, 2).join(", ")].filter(Boolean).join(" · "))}</small></button>`).join("")}</div>`).join(""), { ico: "pin" })).join("")
        : section("", empty({ ico: "utensils", title: "Places you love, and want to try", text: "Restaurants by city and neighbourhood, the dishes worth ordering, who you went with. Nothing here counts calories.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="restaurant">Add a place</button>` }))}
        ${rs.length ? `<p class="hint small">Eating out this month, from visits with a cost: ${Object.entries(m.byCurrency).map(([c, v]) => money(v, c)).join(" + ") || "none logged"}${m.uncounted ? ` (${plural(m.uncounted, "visit")} without a cost not counted)` : ""}.</p>` : ""}`;
    }
    return `${header(ctx, { title: "Food", sub: "Places, dishes, cooking and the week's menu. Not about calories.", actions: `<button type="button" class="btn" data-act="hq-new" data-kind="cook" data-preset='${esc(JSON.stringify({ date: k }))}'>${icon("utensils")}<span>I cooked</span></button><button type="button" class="btn primary" data-act="hq-new" data-kind="restaurant">${icon("plus")}<span>A place</span></button>` })}${tabs(t, [["", "Places", "pin"], ["cooking", "Cooking", "utensils"], ["week", "This week's menu", "calendar"]])}${body}`;
  },
};
R.acts["fl-w"] = (el) => { H.setRouteParams({ t: "week", w: el.dataset.v }); return false; };
R.forms["fl-menu"] = (f) => {
  const st = H.state(), week = f.dataset.w, day = f.dataset.d;
  const menu = list(st, "menu").find((m) => m.week === week) || { week, days: [] };
  const dish = f.elements.dish.value.trim(), ingredients = f.elements.ing.value.split(",").map((x) => x.trim()).filter(Boolean);
  const days = (menu.days || []).filter((d) => !(d.date === day && d.slot === "dinner"));
  if (dish) days.push({ id: newId("md"), date: day, slot: "dinner", dish, ingredients });
  if (saveRecord("menu", { ...menu, days }, { silent: true })) H.toast(dish ? "Saved" : "Cleared");
  return false;
};
R.acts["fl-shop"] = (el) => {
  const st = H.state(), menu = list(st, "menu").find((m) => m.week === el.dataset.w); if (!menu) return false;
  const supplies = list(st, "supply"), need = shoppingFromMenu(menu, supplies);
  let n = 0;
  for (const x of need) { const ex = supplies.find((s) => s.name.toLowerCase().trim() === x.name.toLowerCase()); if (saveRecord("supply", ex ? { ...ex, onList: true } : { name: x.name, category: "Groceries", onList: true, status: "out" }, { silent: true, quiet: true })) n += 1; }
  H.toast(`Added ${plural(n, "item")} to Supplies' shopping list`);
  return false;
};

/* ══ experiments ═══════════════════════════════════════════════════════ */
const LINKS = { "": "My own check-ins", steps: "Steps (Health)", sleep: "Sleep hours (Health)", water: "Water (Health)", reading: "Reading minutes (Mind)", focus: "Focus minutes (Time)", meditation: "Meditation minutes (Mind)" };
R.pages.experiments = {
  title: "Experiments",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, exs = list(st, "experiment");
    const src = sourcesFor(ctx);
    return `${header(ctx, { title: "Experiments", sub: "Try something for a while and see what your records show. Observations, never proof of cause.", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="experiment" data-preset='${esc(JSON.stringify({ start: k, status: "planned", baselineDays: 14 }))}'>${icon("flask")}<span>New experiment</span></button>` })}
      ${exs.length ? `<div class="ex-grid">${exs.slice().sort((a, b) => ({ running: 0, planned: 1, done: 2, stopped: 3 }[a.status || "planned"] - { running: 0, planned: 1, done: 2, stopped: 3 }[b.status || "planned"])).map((ex) => {
        const c = experimentCompare(ex, k, ex.link ? (d) => linkedValue(ex.link, d, src) : null);
        const max = Math.max(1e-9, Math.abs(c?.baseline.avg || 0), Math.abs(c?.during.avg || 0));
        return `<section class="card ex-c"><div class="cardhead"><h2 data-ico="flask">${esc(ex.title)}</h2><button type="button" class="btn xs" data-act="hq-edit" data-kind="experiment" data-id="${esc(ex.id)}">${icon("edit")}</button></div>
          ${ex.hypothesis ? `<p class="ex-h">${esc(ex.hypothesis)}</p>` : ""}
          <p class="hint small">${esc([ex.status || "planned", ex.start ? `from ${shortDate(ex.start)}` : "", ex.end ? `to ${shortDate(ex.end)}` : "", ex.link ? LINKS[ex.link] : ex.metric ? `${ex.metric}${ex.unit ? ` (${ex.unit})` : ""}` : "check-ins"].filter(Boolean).join(" · "))}</p>
          ${c ? `<div class="ex-cmp"><div><span>Before (${c.baseline.n} days recorded)</span><i style="--w:${c.baseline.avg != null ? (Math.abs(c.baseline.avg) / max) * 100 : 0}%"></i><b>${c.baseline.avg ?? "—"}</b></div><div class="on"><span>During (${c.during.n} of ${c.days} days)</span><i style="--w:${c.during.avg != null ? (Math.abs(c.during.avg) / max) * 100 : 0}%"></i><b>${c.during.avg ?? "—"}</b></div></div><p class="hint small">${c.change != null ? `Average ${c.change > 0 ? "up" : c.change < 0 ? "down" : "unchanged"} ${Math.abs(c.change)}. ` : ""}${esc(c.note)}</p>` : ""}
          ${!ex.link ? `<form class="dm-add" data-form="ex-ck" data-id="${esc(ex.id)}"><input type="date" name="date" value="${esc(k)}" aria-label="Date"><input name="value" type="number" step="any" inputmode="decimal" placeholder="Value" required aria-label="Value"><input name="note" maxlength="300" placeholder="Note (optional)" aria-label="Note"><button class="btn sm">Check in</button></form>` : ""}
          ${ex.result || ex.lessons ? `<p class="ex-r">${esc(ex.result || "")}${ex.lessons ? ` <em>${esc(ex.lessons)}</em>` : ""}</p>` : ""}
        </section>`; }).join("")}</div>`
        : section("", empty({ ico: "flask", title: "Small, safe experiments", text: "“Walk after dinner for two weeks”, “No phone in bed”: set a baseline, check in, and compare what was recorded. Ash won't help with anything unsafe.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="experiment" data-preset='${esc(JSON.stringify({ start: k, status: "planned", baselineDays: 14 }))}'>Start one</button>` }))}
      <p class="hint small">${icon("shield")} Nothing that restricts food, sleep or water to extremes, or changes medication, can be set up here. For health changes, talk to a professional.</p>`;
  },
};
R.forms["ex-ck"] = (f) => { const ex = byId(H.state(), "experiment", f.dataset.id); if (!ex) return false; const e = f.elements; const rest = (ex.checkins || []).filter((c) => c.date !== e.date.value); if (saveRecord("experiment", { ...ex, status: ex.status === "planned" && e.date.value >= (ex.start || "") ? "running" : ex.status, checkins: [...rest, { id: newId("xc"), date: e.date.value, value: Number(e.value.value), note: e.note.value.trim() || undefined }] }, { silent: true })) { H.toast("Checked in"); f.reset(); } return false; };
// an unsafe plan is refused before it's saved (the generic form's submit, for experiments only)
const baseRecord = R.forms.record;
if (typeof baseRecord === "function") R.forms.record = (f, ...rest) => {
  if (f.dataset.kind === "experiment") { const txt = [...f.querySelectorAll("input, textarea")].map((x) => x.value).join(" "); if (unsafeExperiment(txt)) { H.toast("Ash won't help run that: it could be unsafe. For changes to eating, sleep or medication, talk to a professional."); return false; } }
  return baseRecord(f, ...rest);
};

/* ══ opportunities ═════════════════════════════════════════════════════ */
const OT = { travel: "plane", event: "ticket", learning: "graduation", experience: "sparkles", purchase: "bag", release: "film", project: "layers", finance: "coins", social: "users", other: "dots" };
R.pages.radar = {
  title: "Opportunities",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, cur = hqOf(st).wealth.currency;
    const ops = list(st, "opportunity"), saved = radarSaved(ops, k);
    const have = new Set(ops.map((o) => o.origin).filter(Boolean));
    const sug = radarFromRecords({ bridged: list(st, "bridged"), experiences: list(st, "experience"), trips: list(st, "trip"), topics: list(st, "topic"), restaurants: list(st, "restaurant") }, k).filter((s) => !have.has(s.key) && !(hqOf(st).actions?.dismiss || {})[`radar:${s.key}`]);
    return `${header(ctx, { title: "Opportunities", sub: "Courses, events, releases and ideas worth a look: what you saved from real sources, and reminders from your own records.", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="opportunity" data-preset='${esc(JSON.stringify({ status: "saved", checkedOn: k }))}'>${icon("plus")}<span>Save one</span></button>` })}
      <div class="tw-cols">
        ${section("Saved", saved.length ? `<ul class="mdr-list">${saved.map((x) => `<li class="${x.expired ? "off" : x.followNow ? "late" : ""}"><button type="button" class="mdr-row" data-act="hq-edit" data-kind="opportunity" data-id="${esc(x.o.id)}"><span class="mdr-i">${icon(OT[x.o.type] || "dots")}</span><span><b>${esc(x.o.title)}</b><small>${esc([x.followNow ? "follow up now" : "", x.expired ? "deadline passed" : x.daysLeft != null ? `deadline ${relDays(x.o.deadline, k)}` : "", x.o.estCost != null ? `about ${money(x.o.estCost, x.o.currency || cur, { cents: false })} (estimate)` : "", x.stale ? (x.o.checkedOn ? `checked ${shortDate(x.o.checkedOn)}: may be out of date` : "not checked: may be out of date") : "", x.o.site].filter(Boolean).join(" · "))}</small></span></button>${x.o.url ? `<a class="btn xs ghost" href="${esc(x.o.url)}" target="_blank" rel="noopener noreferrer nofollow" aria-label="Open the source">${icon("external")}</a>` : ""}</li>`).join("")}</ul>` : `<p class="hint small">Paste a link to something you found (a course, a concert, a flight deal) with its deadline.</p>`, { ico: "bookmark" })}
        ${section("From your own records", sug.length ? `<ul class="mdr-list">${sug.slice(0, 12).map((s) => `<li><span class="mdr-i">${icon(OT[s.type] || "dots")}</span><span><b>${esc(s.title)}</b><small>${esc(s.why)}${s.when ? ` · ${esc(relDays(s.when, k))}` : ""}</small></span><button type="button" class="btn xs" data-act="op-save" data-key="${esc(s.key)}" data-title="${esc(s.title)}" data-type="${esc(s.type)}" data-why="${esc(s.why)}" data-when="${esc(s.when || "")}">Save</button><button type="button" class="btn xs ghost" data-act="op-no" data-key="${esc(s.key)}" aria-label="Not interested">×</button></li>`).join("")}</ul>` : `<p class="hint small">Nothing from your records right now.</p>`, { ico: "spark" })}
      </div>
      ${R.radarFeeds?.(ctx) || ""}
      <p class="hint small">${icon("lock")} Ash doesn't scrape websites or buy anything. Prices and dates are what you saved, with the date you last checked them. Feeds are read only from addresses you added.</p>`;
  },
};
R.acts["op-save"] = (el) => { const d = el.dataset; if (saveRecord("opportunity", { title: d.title, type: d.type, why: d.why, when: d.when || undefined, status: "saved", origin: d.key }, { silent: true })) H.toast("Saved"); return false; };
R.acts["op-no"] = async (el) => { const { saveHQ } = await import("./registry.js"); const hq = hqOf(H.state()); saveHQ({ ...hq, actions: { ...hq.actions, dismiss: { ...(hq.actions?.dismiss || {}), [`radar:${el.dataset.key}`]: H.ctx().today } } }); return false; };
