/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Rooms (#/rooms) and Vehicles (#/vehicles) in Lifestyle.
   Rooms gather what's already recorded in each of your areas (things,
   maintenance, home tasks due, supplies to buy, warranties ending): nothing
   is entered twice. Vehicles are assets of category "vehicle" with their
   readings, fill-ups, service, and what's due by date or distance.
   Logic in homeplus.js (pure, tested).
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, plural, relDays, shortDate, money } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hqOf, newId } from "./records.js";
import { roomsView, vehicleDue, lastReading, distPerDay, fuelStats } from "./homeplus.js";
import { addDays } from "./recur.js";

R.pages.rooms = {
  title: "Rooms",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, hq = hqOf(st);
    const rooms = roomsView(hq.lifestyle.areas || [], { assets: list(st, "asset"), chores: list(st, "chore"), supplies: list(st, "supply"), today: k });
    const cur = hq.wealth.currency;
    return `${header(ctx, { title: "Rooms", sub: "Each room's things, upkeep and supplies, from what you've already recorded. Rooms are your areas in Settings.", actions: `<a class="btn" href="#/settings?s=lifestyle">${icon("sliders")}<span>Rooms</span></a><button type="button" class="btn primary" data-act="hq-new" data-kind="asset">${icon("plus")}<span>Add a thing</span></button>` })}
      ${rooms.length ? `<div class="hm-grid">${rooms.filter((r) => r.assets.length || r.chores.length || r.supplies.length || r.maintenance.length || r.warranties.length).map((r) => `<section class="hm-room${r.chores.length || r.maintenance.some((m) => m.late > 0) ? " busy" : ""}">
        <header><h2>${esc(r.name)}</h2><span>${[r.assets.length ? plural(r.assets.length, "thing") : "", r.chores.length ? `${r.chores.length} to do` : "", r.supplies.length ? `${r.supplies.length} to buy` : ""].filter(Boolean).join(" · ") || "all quiet"}</span></header>
        ${r.chores.length ? `<ul class="hm-l">${r.chores.map((c) => `<li>${icon("list")}<a href="#/home">${esc(c.title)}</a></li>`).join("")}</ul>` : ""}
        ${r.maintenance.length ? `<ul class="hm-l">${r.maintenance.map((m) => `<li class="${m.late > 0 ? "late" : ""}">${icon("wrench")}<button type="button" class="linkish" data-act="hq-edit" data-kind="asset" data-id="${esc(m.a.id)}">${esc(m.a.name)}: ${esc(m.t.title)}</button><small>${esc(m.late > 0 ? `${m.late} days late` : relDays(m.next, k))}</small></li>`).join("")}</ul>` : ""}
        ${r.supplies.length ? `<ul class="hm-l">${r.supplies.map((b) => `<li>${icon("cart")}<a href="#/supplies">${esc(b.s.name)}</a><small>${esc(b.reason)}</small></li>`).join("")}</ul>` : ""}
        ${r.warranties.length ? `<ul class="hm-l">${r.warranties.map((a) => `<li>${icon("shield")}<span>${esc(a.name)}</span><small>warranty ends ${esc(relDays(a.warrantyUntil, k))}</small></li>`).join("")}</ul>` : ""}
        ${r.assets.length ? `<div class="hm-things">${r.assets.map((a) => `<button type="button" class="srcchip" data-act="hq-edit" data-kind="asset" data-id="${esc(a.id)}">${esc(a.name)}${a.price != null ? ` · ${esc(money(a.price, cur, { cents: false }))}` : ""}</button>`).join("")}</div>` : `<p class="hint small">No things recorded in this room.</p>`}
      </section>`).join("")}</div>${(() => { const quiet = rooms.filter((r) => !(r.assets.length || r.chores.length || r.supplies.length || r.maintenance.length || r.warranties.length)); return quiet.length ? `<p class="hint small hm-quiet">Nothing recorded yet in ${quiet.map((r) => esc(r.name)).join(", ")}. Give a thing, a home task or a supply a room to see it here.</p>` : ""; })()}`
        : section("", empty({ ico: "home", title: "Room by room", text: "Name your rooms in Settings (Lifestyle areas), then give things, home tasks and supplies a room.", action: `<a class="btn primary" href="#/settings?s=lifestyle">Set up rooms</a>` }))}
      <p class="hint small">Home tasks live in <a href="#/home">Home care</a>, supplies in <a href="#/supplies">Supplies</a>, documents in <a href="#/documents">Documents</a>: this page links them by room.</p>`;
  },
};

R.pages.vehicles = {
  title: "Vehicles",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, cur = hqOf(st).wealth.currency;
    const vs = list(st, "asset").filter((a) => a.category === "vehicle");
    const yStart = `${k.slice(0, 4)}-01-01`;
    return `${header(ctx, { title: "Vehicles", sub: "Readings, fill-ups, service and what's coming up, from what you log.", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="asset" data-preset='${esc(JSON.stringify({ category: "vehicle" }))}'>${icon("plus")}<span>Add a vehicle</span></button>` })}
      ${vs.length ? vs.map((v) => {
        const due = vehicleDue(v, k), { latest } = lastReading(v), rate = distPerDay(v), unit = v.distUnit || "mi", fs = fuelStats(v, yStart, k, cur);
        const svc = (v.service || []).slice().sort((a, b) => b.date.localeCompare(a.date));
        const svcYear = svc.filter((s) => s.date >= yStart).reduce((a, s) => a + (Number(s.cost) || 0), 0);
        return `<section class="card hm-v"><div class="cardhead"><h2 data-ico="car">${esc(v.name)}${v.plate ? ` <span class="sub">${esc(v.plate)}</span>` : ""}</h2><button type="button" class="btn sm" data-act="hq-edit" data-kind="asset" data-id="${esc(v.id)}">${icon("edit")}<span>Details</span></button></div>
          <div class="wdr-stats">${[["Odometer", latest ? `${Math.round(latest.reading).toLocaleString("en-US")} ${unit}` : "—", latest ? `read ${shortDate(latest.date)}` : "no reading yet"], ["Per month", rate ? `≈ ${Math.round(rate * 30.44).toLocaleString("en-US")} ${unit}` : "—", rate ? "estimate from your readings" : "needs two readings a month apart"], ["Fuel this year", fs.fills ? money(fs.spend, cur) : "—", fs.fills ? `${plural(fs.fills, "fill-up")}${fs.economy ? ` · ${fs.economy} ${fs.unit}` : ""}` : (v.fuel || []).length ? `none yet this year${fs.economy ? ` · ${fs.economy} ${fs.unit} overall` : ""}` : "no fill-ups logged"], ["Service this year", svcYear ? money(svcYear, cur) : "—", "recorded costs"]].map(([l, v2, sub]) => `<div><b>${esc(v2)}</b><span>${esc(l)}<br><small>${esc(sub)}</small></span></div>`).join("")}</div>
          <form class="hm-log" data-form="veh-log" data-id="${esc(v.id)}"><select name="type" aria-label="What to log"><option value="odo">Odometer reading</option><option value="fuel">Fill-up</option><option value="svc">Service</option></select><input name="date" type="date" value="${esc(k)}" aria-label="Date"><input name="reading" type="number" min="0" step="1" inputmode="numeric" placeholder="Reading (${esc(unit)})" aria-label="Odometer reading"><input name="cost" type="number" min="0" step="any" inputmode="decimal" placeholder="Cost" aria-label="Cost"><input name="what" maxlength="300" placeholder="Fill-up volume or what was done" aria-label="Volume or what was done"><button class="btn sm primary">Log</button></form>
          <form class="hm-log" data-form="veh-task" data-id="${esc(v.id)}"><input name="title" maxlength="200" required placeholder="Maintenance, e.g. Oil change" aria-label="Maintenance"><input name="everyDist" type="number" min="1" step="1" inputmode="numeric" placeholder="Every (${esc(unit)})" aria-label="Every how far"><input name="everyDays" type="number" min="1" step="1" inputmode="numeric" placeholder="or every (days)" aria-label="Or every how many days"><input name="lastOdo" type="number" min="0" step="1" inputmode="numeric" placeholder="Last done at (${esc(unit)})" aria-label="Last done at reading"><button class="btn sm">Add</button></form>
          <div class="tw-cols">
            ${section("Coming up", due.length ? `<ul class="mdr-list">${due.map((x) => `<li class="${x.late ? "late" : ""}"><span><b>${esc(x.what)}</b><small>${esc(x.basis === "distance" ? `at ${Math.round(x.at).toLocaleString("en-US")} ${x.unit}${x.left != null ? ` · ${x.left > 0 ? `${Math.round(x.left).toLocaleString("en-US")} ${x.unit} to go` : "reached"}` : ""}${x.date ? ` · at your pace, ${relDays(x.date, k)} (estimate)` : ""}` : x.late ? `was due ${relDays(x.date, k)}` : relDays(x.date, k))}</small></span></li>`).join("")}</ul>` : `<p class="hint small">Add registration and insurance dates under Details, and maintenance below.</p>`, { ico: "calendar" })}
            ${section("Service history", svc.length ? `<ul class="mdr-list">${svc.slice(0, 8).map((s) => `<li><span class="dl-d"><b>${esc(shortDate(s.date))}</b><small>${s.date.slice(0, 4)}</small></span><span><b>${esc(s.what)}</b><small>${esc([s.by, s.cost != null ? money(s.cost, cur) : "", s.odometer ? `${Math.round(s.odometer).toLocaleString("en-US")} ${unit}` : ""].filter(Boolean).join(" · "))}</small></span></li>`).join("")}</ul>` : `<p class="hint small">No service logged.</p>`, { ico: "wrench" })}
          </div></section>`;
      }).join("") : section("", empty({ ico: "car", title: "No vehicles yet", text: "Add a car, bike or scooter to keep readings, fill-ups, service and registration in one place.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="asset" data-preset='${esc(JSON.stringify({ category: "vehicle" }))}'>Add a vehicle</button>` }))}`;
  },
};
R.forms["veh-task"] = (f) => {
  const v = byId(H.state(), "asset", f.dataset.id); if (!v) return false;
  const e = f.elements, num = (x) => (x.value === "" ? undefined : Number(x.value));
  if (!num(e.everyDist) && !num(e.everyDays)) { H.toast("Say how often: a distance or a number of days"); return false; }
  const task = { id: newId("mt"), title: e.title.value.trim(), everyDist: num(e.everyDist), everyDays: num(e.everyDays), lastOdo: num(e.lastOdo), last: num(e.everyDays) ? H.ctx().today : undefined };
  if (saveRecord("asset", { ...v, tasks: [...(v.tasks || []), task] }, { silent: true })) { H.toast("Added"); f.reset(); }
  return false;
};
R.forms["veh-log"] = (f) => {
  const v = byId(H.state(), "asset", f.dataset.id); if (!v) return false;
  const e = f.elements, type = e.type.value, date = e.date.value || H.ctx().today;
  const reading = e.reading.value === "" ? undefined : Number(e.reading.value), cost = e.cost.value === "" ? undefined : Number(e.cost.value), what = e.what.value.trim();
  let next = null;
  if (type === "odo") { if (reading == null) { H.toast("Enter the reading"); return false; } next = { ...v, odometer: [...(v.odometer || []), { id: newId("od"), date, reading }] }; }
  if (type === "fuel") { const volume = Number(String(what).replace(",", ".")); next = { ...v, fuel: [...(v.fuel || []), { id: newId("fu"), date, cost, odometer: reading, volume: Number.isFinite(volume) && volume > 0 ? volume : undefined }] }; }
  if (type === "svc") { if (!what) { H.toast("Say what was done"); return false; } next = { ...v, service: [...(v.service || []), { id: newId("sv"), date, what, cost, odometer: reading }] }; }
  if (next && saveRecord("asset", next, { silent: true })) { H.toast("Logged"); f.reset(); f.elements.date.value = H.ctx().today; }
  return false;
};
