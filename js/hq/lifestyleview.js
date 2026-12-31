/* ──────────────────────────────────────────────────────────────────────────
   Lifestyle → Dashboard, Home, Supplies, Admin, Travel, People.

   Home care works like the grooming routine: things fall due on a schedule
   (or a set number of days after you last did them), you tick them off, and
   paused, optional and not-yet-due ones never count as missed.
   Admin holds reminders, never documents: no ID numbers, scans or passwords.
   People and experiences are notes for you, never scored.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, chip, bar, dur, money, plural, relDays, shortDate, dateText, timeText, WD, WD_LONG, MO, MO_LONG } from "./kit.js";
import { R, H, list, byId, saveRecord, patchRecord, isDemo } from "./registry.js";
import { hqOf } from "./records.js";
import { choresToday, choreSummary, maintenanceDue, warrantiesEnding, shoppingList, renewalsSoon, renewDone, tripsView, datesSoon, routineStats } from "./lifestyle.js";
import { addDays, parseKey, daysBetween, ruleText, isKey } from "./recur.js";

const STATE_LABEL = { overdue: "Overdue", due: "Due today", upcoming: "Coming up", asNeeded: "As needed", done: "Done", paused: "Paused" };

/* ── home tasks ────────────────────────────────────────────────────────── */

function choreRow(x, today) {
  const { c, s } = x;
  const doneToday = (c.done || []).includes(today);
  const when = s.state === "overdue" ? `<span class="late">${s.lateDays ? `${plural(s.lateDays, "day")} late` : "Overdue"}</span>`
    : s.state === "due" ? "Today" : s.state === "upcoming" && s.dueOn ? relDays(s.dueOn, today) : s.state === "asNeeded" ? "Whenever it's needed" : STATE_LABEL[s.state];
  const meta = [when, c.area, c.who, c.minutes ? `~${dur(c.minutes)}` : "", c.recur ? ruleText(c.recur, c.due || c.startOn) : "", c.optional ? "optional" : "", s.last ? `last ${relDays(s.last, today)}` : ""].filter(Boolean);
  return `<li class="trow${doneToday ? " done" : ""}">
    <button type="button" class="rcheck${doneToday ? " on" : ""}" data-act="chore-done" data-id="${esc(c.id)}" aria-pressed="${doneToday}" aria-label="${doneToday ? "Undo" : `Mark ${esc(c.title)} done`}">${doneToday ? icon("check") : ""}</button>
    <button type="button" class="tbody" data-act="hq-edit" data-kind="chore" data-id="${esc(c.id)}"><b>${esc(c.title)}</b><span class="tmeta">${meta.map((m, i) => (i === 0 ? m : esc(m))).join("<i>·</i>")}</span></button>
    ${(s.state === "overdue" || s.state === "due") && c.recur && !doneToday ? `<button type="button" class="btn sm ghost" data-act="chore-skip" data-id="${esc(c.id)}" title="Skip this time: it won't count as missed">Skip</button>` : ""}
  </li>`;
}

R.pages.home = {
  title: "Home",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, hq = hqOf(st);
    const all = choresToday(list(st, "chore"), k);
    const sum = choreSummary(list(st, "chore"), k);
    const byArea = ctx.params?.by === "area";
    const groups = byArea
      ? [...new Set(all.map((x) => x.c.area || "General"))].sort().map((a) => [a, all.filter((x) => (x.c.area || "General") === a)])
      : [["Overdue", all.filter((x) => x.s.state === "overdue")], ["Today", all.filter((x) => x.s.state === "due" || (x.s.state === "done" && (x.c.done || []).includes(k)))], ["This week", all.filter((x) => x.s.state === "upcoming" && x.s.dueOn && x.s.dueOn <= addDays(k, 7))], ["Later", all.filter((x) => x.s.state === "upcoming" && (!x.s.dueOn || x.s.dueOn > addDays(k, 7)))], ["As needed", all.filter((x) => x.s.state === "asNeeded")], ["Paused", all.filter((x) => x.s.state === "paused")]];
    const assets = list(st, "asset");
    const maint = maintenanceDue(assets, k);
    const warr = warrantiesEnding(assets, k, 90);
    return `${header(ctx, { title: "Home", actions: `<button type="button" class="btn" data-act="hq-new" data-kind="asset">${icon("plus")}<span>Appliance</span></button><button type="button" class="btn primary" data-act="hq-new" data-kind="chore">${icon("plus")}<span>Home task</span></button>` })}
    <section class="card hm-sum">
      <div class="hq-stats">
        <div class="hq-stat"><span class="hs-l">Due now</span><b class="hs-v">${sum.due.length}</b><span class="hs-s">${sum.overdue.length ? `${sum.overdue.length} overdue` : "nothing overdue"}</span></div>
        <div class="hq-stat"><span class="hs-l">Done today</span><b class="hs-v">${sum.doneToday}</b><span class="hs-s">${sum.due.reduce((n, x) => n + (x.c.minutes || 0), 0) ? `~${dur(sum.due.reduce((n, x) => n + (x.c.minutes || 0), 0))} left, by your estimates` : ""}</span></div>
        <div class="hq-stat"><span class="hs-l">Last 30 days</span><b class="hs-v">${sum.dueN ? `${sum.met}<small>/${sum.dueN}</small>` : "—"}</b><span class="hs-s">${sum.dueN ? "scheduled times done" : "fixed-schedule tasks only"}</span></div>
      </div>
    </section>
    <div class="hq-cols">
      <div class="col">
        <section class="card tcard">
          <div class="cardhead"><h2 data-ico="home">Home care</h2><div class="tabs hq-seg">${[["", "By when"], ["area", "By area"]].map(([v, l]) => `<button type="button" class="tab${(ctx.params?.by || "") === v ? " on" : ""}" data-act="home-by" data-v="${v}">${l}</button>`).join("")}</div></div>
          ${all.length ? groups.filter(([, xs]) => xs.length).map(([g, xs]) => `<section class="tgroup"><h3>${esc(g)}<span>${xs.length}</span></h3><ul class="tlist">${xs.map((x) => choreRow(x, k)).join("")}</ul></section>`).join("")
            : empty({ ico: "home", title: "No home tasks yet", text: "Add the routines that keep your place running: daily resets, weekly cleans, seasonal jobs. Choose “a set number of days after it's done” for things like changing sheets.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="chore">${icon("plus")}<span>Add one</span></button>` })}
          <p class="hint small">Skipped, paused, optional and not-yet-due tasks never count as missed.</p>
        </section>
      </div>
      <div class="col">
        <section class="card">
          <div class="cardhead"><h2 data-ico="box">Appliances & maintenance</h2></div>
          ${assets.length ? `<ul class="assets">${assets.map((a) => {
            const ts = maint.filter((m) => m.a.id === a.id);
            return `<li class="asset">
              <button type="button" class="as-h linkish" data-act="hq-edit" data-kind="asset" data-id="${esc(a.id)}"><b>${esc(a.name)}</b><span>${[a.brand, a.area, a.warrantyUntil ? (a.warrantyUntil >= k ? `warranty to ${shortDate(a.warrantyUntil)}` : "warranty ended") : ""].filter(Boolean).map(esc).join(" · ")}</span></button>
              ${ts.length ? `<ul class="mt">${ts.map((m) => `<li><span class="mt-t"><b>${esc(m.t.title)}</b><em class="${m.late > 0 ? "late" : ""}">${m.late > 0 ? `${plural(m.late, "day")} past its interval` : m.late === 0 ? "due today" : `due ${relDays(m.next, k)}`} · every ${plural(m.t.everyDays, "day")}</em></span><button type="button" class="btn sm" data-act="maint-done" data-a="${esc(a.id)}" data-t="${esc(m.t.id)}">Done</button></li>`).join("")}</ul>` : ""}
              <form class="mt-add" data-form="maint-add" data-a="${esc(a.id)}"><input name="title" placeholder="Add maintenance (e.g. Clean filter)" maxlength="200" aria-label="Maintenance task"><span class="inp"><input name="every" type="number" min="1" max="3650" placeholder="days" aria-label="Every how many days"></span><button type="submit" class="btn sm">Add</button></form>
              ${(a.service || []).length ? `<details class="svc"><summary>Service history · ${(a.service || []).length}</summary><ul>${[...a.service].sort((x, y) => y.date.localeCompare(x.date)).slice(0, 12).map((v) => `<li><span>${shortDate(v.date)}</span>${esc(v.what)}${v.cost ? ` · ${money(v.cost, hqOf(st).wealth.currency)}` : ""}${v.by ? ` · ${esc(v.by)}` : ""}</li>`).join("")}</ul></details>` : ""}
            </li>`;
          }).join("")}</ul>` : empty({ ico: "box", title: "No appliances yet", text: "Track appliances and equipment: warranties, maintenance intervals and service history." })}
          ${warr.length ? `<p class="hint small">${warr.map((a) => `${esc(a.name)} warranty ends ${relDays(a.warrantyUntil, k)}`).join(" · ")}</p>` : ""}
        </section>
      </div>
    </div>`;
  },
};
R.counts.homenav = (ctx) => choreSummary(list(ctx.state, "chore"), ctx.today).due.length || "";
R.acts["home-by"] = (el) => { H.setRouteParams(el.dataset.v ? { by: el.dataset.v } : {}); return false; };
R.acts["chore-done"] = (el) => {
  const c = byId(H.state(), "chore", el.dataset.id);
  if (!c) return false;
  const k = H.ctx().today;
  const done = new Set(c.done || []);
  done.has(k) ? done.delete(k) : done.add(k);
  saveRecord("chore", { ...c, done: [...done].sort() }, { silent: true });
  return false;
};
R.acts["chore-skip"] = (el) => {
  const c = byId(H.state(), "chore", el.dataset.id);
  if (!c) return false;
  const s = choresToday([c], H.ctx().today)[0].s;
  if (!s.dueOn) return false;
  saveRecord("chore", { ...c, skipped: [...new Set([...(c.skipped || []), s.dueOn])].sort() }, { silent: true });
  H.toast("Skipped this time");
  return false;
};
R.acts["maint-done"] = (el) => {
  const a = byId(H.state(), "asset", el.dataset.a);
  if (!a) return false;
  const k = H.ctx().today;
  const t = (a.tasks || []).find((x) => x.id === el.dataset.t);
  if (!t) return false;
  saveRecord("asset", { ...a, tasks: a.tasks.map((x) => (x.id === t.id ? { ...x, last: k } : x)), service: [...(a.service || []), { date: k, what: t.title }] }, { silent: true });
  H.toast(`${t.title}: done, next in ${plural(t.everyDays, "day")}`);
  return false;
};
R.forms["maint-add"] = (f) => {
  const a = byId(H.state(), "asset", f.dataset.a);
  const title = f.elements.title.value.trim();
  const every = Math.round(Number(f.elements.every.value));
  if (!a || !title) return;
  if (!(every >= 1)) { H.toast("How often, in days?"); f.elements.every.focus(); return; }
  saveRecord("asset", { ...a, tasks: [...(a.tasks || []), { title, everyDays: every, last: H.ctx().today }] }, { silent: true });
};

/* ── supplies & checklists ─────────────────────────────────────────────── */

const STOCK = [["ok", "Stocked"], ["low", "Low"], ["out", "Out"]];
R.pages.supplies = {
  title: "Supplies",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today;
    const sup = list(st, "supply");
    const shop = shoppingList(sup, k);
    const cats = [...new Set(sup.map((s) => s.category || "Other"))].sort();
    const lists = list(st, "checklist");
    return `${header(ctx, { title: "Supplies", actions: `<button type="button" class="btn" data-act="hq-new" data-kind="checklist">${icon("plus")}<span>Checklist</span></button><button type="button" class="btn primary" data-act="hq-new" data-kind="supply">${icon("plus")}<span>Item</span></button>` })}
    <div class="hq-cols">
      <div class="col">
        <section class="card">
          <div class="cardhead"><h2 data-ico="box">Shopping list <span class="sub">${shop.length ? plural(shop.length, "item") : ""}</span></h2></div>
          ${shop.length ? `<ul class="tlist">${shop.map(({ s, reason }) => `<li class="trow"><button type="button" class="rcheck" data-act="supply-bought" data-id="${esc(s.id)}" aria-label="Bought ${esc(s.name)}"></button><button type="button" class="tbody" data-act="hq-edit" data-kind="supply" data-id="${esc(s.id)}"><b>${esc(s.name)}</b><span class="tmeta">${esc(reason)}${s.preferred ? `<i>·</i>${esc(s.preferred)}` : ""}${s.category ? `<i>·</i>${esc(s.category)}` : ""}</span></button></li>`).join("")}</ul><p class="hint small">Tick an item when you've bought it: it's marked stocked, and “usually lasts” starts again.</p>`
            : empty({ ico: "check", title: "Nothing to buy", text: "Items you mark low or out, add to the list, or that usually run out about now, show up here." })}
        </section>
        <section class="card">
          <div class="cardhead"><h2 data-ico="grid">Everything</h2></div>
          ${sup.length ? cats.map((c) => `<section class="tgroup"><h3>${esc(c)}</h3><ul class="sup">${sup.filter((s) => (s.category || "Other") === c).sort((a, b) => a.name.localeCompare(b.name)).map((s) => `<li><button type="button" class="linkish sup-n" data-act="hq-edit" data-kind="supply" data-id="${esc(s.id)}"><b>${esc(s.name)}</b>${s.purchased ? `<span>bought ${relDays(s.purchased, k)}${s.everyDays ? ` · lasts ~${s.everyDays} days` : ""}</span>` : ""}</button>
              <div class="tabs hq-seg sm">${STOCK.map(([v, l]) => `<button type="button" class="tab${(s.status || "ok") === v ? " on" : ""}" data-act="supply-status" data-id="${esc(s.id)}" data-v="${v}">${l}</button>`).join("")}</div>
              <button type="button" class="pri-x${s.onList ? " on" : ""}" data-act="supply-list" data-id="${esc(s.id)}" title="${s.onList ? "On the list" : "Add to the list"}" aria-pressed="${!!s.onList}">${icon(s.onList ? "check" : "plus")}</button></li>`).join("")}</ul></section>`).join("")
            : empty({ ico: "box", title: "No supplies tracked", text: "Household things you buy again and again." })}
        </section>
      </div>
      <div class="col">
        ${section("Checklists", lists.length ? lists.map((l) => {
          const n = (l.items || []).length, d = (l.items || []).filter((x) => x.done).length;
          return `<div class="cl"><div class="cl-h"><button type="button" class="linkish" data-act="hq-edit" data-kind="checklist" data-id="${esc(l.id)}"><b>${esc(l.title)}</b></button><span>${d}/${n}${l.template ? " · template" : ""}</span>${d ? `<button type="button" class="linkbtn" data-act="cl-reset" data-id="${esc(l.id)}">Reset</button>` : ""}</div>
            <ul class="cl-items">${(l.items || []).map((x) => `<li><button type="button" class="cl-i${x.done ? " on" : ""}" data-act="cl-tick" data-id="${esc(l.id)}" data-i="${esc(x.id)}" aria-pressed="${!!x.done}"><span class="box">${x.done ? icon("check") : ""}</span>${esc(x.text)}</button></li>`).join("")}</ul></div>`;
        }).join("") : empty({ ico: "check", title: "No checklists", text: "Reusable lists: a weekly reset, a packing template, a move-in list. Templates can be copied into a trip's packing list." }), { ico: "check" })}
      </div>
    </div>`;
  },
};
R.acts["supply-bought"] = (el) => {
  const s = byId(H.state(), "supply", el.dataset.id);
  if (s) { saveRecord("supply", { ...s, purchased: H.ctx().today, status: "ok", onList: false }, { silent: true }); H.toast(`${s.name}: bought`); }
  return false;
};
R.acts["supply-status"] = (el) => { patchRecord("supply", el.dataset.id, { status: el.dataset.v }); return false; };
R.acts["supply-list"] = (el) => { const s = byId(H.state(), "supply", el.dataset.id); if (s) patchRecord("supply", s.id, { onList: !s.onList }); return false; };
R.acts["cl-tick"] = (el) => {
  const l = byId(H.state(), "checklist", el.dataset.id);
  if (l) patchRecord("checklist", l.id, { items: l.items.map((x) => (x.id === el.dataset.i ? { ...x, done: !x.done } : x)) });
  return false;
};
R.acts["cl-reset"] = (el) => { const l = byId(H.state(), "checklist", el.dataset.id); if (l) patchRecord("checklist", l.id, { items: l.items.map((x) => ({ ...x, done: false })) }); return false; };

/* ── admin: renewals and obligations ───────────────────────────────────── */

const RTYPE = { document: "file", membership: "people", subscription: "repeat", insurance: "lock", warranty: "box", appointment: "calendar", registration: "file", other: "file" };
R.pages.admin = {
  title: "Admin",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today, cur = hqOf(st).wealth.currency;
    const all = list(st, "renewal");
    const active = all.filter((r) => r.status === "active").sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
    const soon = renewalsSoon(all, k, 60).map((x) => x.r.id);
    const closed = all.filter((r) => r.status !== "active");
    const yearly = active.reduce((n, r) => n + (r.cost ? (r.recur?.freq === "monthly" ? r.cost * 12 / (r.recur.interval || 1) : r.recur?.freq === "yearly" ? r.cost / (r.recur.interval || 1) : 0) : 0), 0);
    const row = (r) => {
      const days = r.due ? daysBetween(k, r.due) : null;
      const inWindow = r.due && addDays(r.due, -(r.remindDays ?? 14)) <= k;
      return `<li class="rn${days != null && days < 0 ? " past" : inWindow ? " soon" : ""}">
        <span class="rn-i">${icon(RTYPE[r.type] || "file")}</span>
        <button type="button" class="tbody" data-act="hq-edit" data-kind="renewal" data-id="${esc(r.id)}"><b>${esc(r.title)}</b><span class="tmeta">${[r.type, r.provider, r.reference, r.recur ? ruleText(r.recur, r.due) : "", r.cost ? money(r.cost, cur) : ""].filter(Boolean).map(esc).join("<i>·</i>")}</span></button>
        <span class="rn-d">${r.due ? `<b>${days < 0 ? `${plural(-days, "day")} ago` : days === 0 ? "Today" : days < 60 ? `in ${plural(days, "day")}` : shortDate(r.due)}</b><em>${dateText(r.due, k)}</em>` : "<em>no date</em>"}</span>
        ${r.status === "active" && inWindow ? `<button type="button" class="btn sm" data-act="renew-done" data-id="${esc(r.id)}">${r.recur ? "Renewed" : "Done"}</button>` : ""}
      </li>`;
    };
    return `${header(ctx, { title: "Admin", sub: "Renewals, expiry dates and obligations. Reminders only: keep documents, ID numbers and passwords somewhere built for them.", actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="renewal">${icon("plus")}<span>Add</span></button>` })}
    ${active.length ? `<section class="card">
      ${soon.length ? `<h3 class="sec-h first">Coming up</h3><ul class="rnlist">${active.filter((r) => soon.includes(r.id)).map(row).join("")}</ul>` : ""}
      ${active.some((r) => !soon.includes(r.id)) ? `<h3 class="sec-h">Later</h3><ul class="rnlist">${active.filter((r) => !soon.includes(r.id)).map(row).join("")}</ul>` : ""}
      ${yearly ? `<p class="hint small">Recurring costs listed here come to about ${money(yearly, cur, { cents: false })} a year (calculated from the amounts you entered).</p>` : ""}
    </section>` : `<section class="card">${empty({ ico: "file", title: "Nothing tracked yet", text: "Passport and licence expiry, insurance renewals, memberships, registrations, recurring appointments. You'll get a nudge before each is due.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="renewal">${icon("plus")}<span>Add the first</span></button>` })}</section>`}
    ${closed.length ? section("Done or cancelled", `<ul class="rnlist">${closed.map(row).join("")}</ul>`, { ico: "archive" }) : ""}`;
  },
};
R.acts["renew-done"] = (el) => {
  const r = byId(H.state(), "renewal", el.dataset.id);
  if (!r) return false;
  const next = renewDone(r, H.ctx().today);
  saveRecord("renewal", next, { silent: true });
  H.toast(next.status === "done" ? "Marked done" : `Next due ${shortDate(next.due)}`);
  return false;
};

/* ── travel ────────────────────────────────────────────────────────────── */

const RES = { flight: "plane", lodging: "home", car: "trend", train: "trend", event: "calendar", dining: "fork", other: "file" };
function tripDetail(ctx, t) {
  const k = ctx.today, cur = hqOf(ctx.state).wealth.currency;
  const days = t.start ? daysBetween(k, t.start) : null;
  const len = t.start ? daysBetween(t.start, t.end || t.start) + 1 : null;
  const pack = t.packing || [];
  const packed = pack.filter((p) => p.done).length;
  const byDay = new Map();
  for (const it of [...(t.itinerary || [])].sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.time || "").localeCompare(b.time || ""))) {
    const d = it.date || "";
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(it);
  }
  const templates = list(ctx.state, "checklist").filter((c) => c.template);
  return `<section class="card trip">
    <div class="trip-h">
      <div><div class="eyebrow">${t.start && t.start <= k && (t.end || t.start) >= k ? "Travelling now" : days != null && days > 0 ? `In ${plural(days, "day")}` : esc(t.status)}</div><div class="trip-n" role="heading" aria-level="2">${esc(t.name)}</div><p class="hint">${[t.destination, t.start ? `${shortDate(t.start)}${t.end && t.end !== t.start ? ` – ${shortDate(t.end)}` : ""}` : "", len ? plural(len, "day") : "", t.budget ? `budget ${money(t.budget, t.currency || cur, { cents: false })}` : "", withText(ctx.state, t)].filter(Boolean).map(esc).join(" · ")}</p></div>
      <button type="button" class="btn" data-act="hq-edit" data-kind="trip" data-id="${esc(t.id)}">${icon("edit")}<span>Edit</span></button>
    </div>
    <div class="trip-g">
      <div>
        <h3 class="sub-h">Itinerary</h3>
        ${byDay.size ? [...byDay].map(([d, its]) => `<div class="iti-d"><b>${d ? `${WD[parseKey(d).getDay()]} ${shortDate(d)}` : "Any day"}</b><ul>${its.map((it) => `<li><span>${it.time ? timeText(it.time) : ""}</span>${esc(it.title)}${it.notes ? `<em>${esc(it.notes)}</em>` : ""}</li>`).join("")}</ul></div>`).join("") : `<p class="hint small">Nothing planned day by day yet.</p>`}
        <form class="mt-add" data-form="iti-add" data-id="${esc(t.id)}"><span class="inp"><input type="date" name="date" value="${esc(t.start || "")}" aria-label="Day"></span><span class="inp"><input type="time" name="time" aria-label="Time"></span><input name="title" placeholder="Add to the itinerary" maxlength="300" aria-label="Itinerary item"><button type="submit" class="btn sm">Add</button></form>
        <h3 class="sub-h">Reservations</h3>
        ${(t.reservations || []).length ? `<ul class="res">${t.reservations.map((r) => `<li>${icon(RES[r.kind] || "file")}<span><b>${esc(r.title)}</b><em>${[r.when, r.ref ? `ref ${r.ref}` : ""].filter(Boolean).map(esc).join(" · ")}</em></span></li>`).join("")}</ul>` : `<p class="hint small">No reservations noted.</p>`}
        <form class="mt-add" data-form="res-add" data-id="${esc(t.id)}"><span class="inp"><select name="kind" aria-label="Kind">${Object.keys(RES).map((x) => `<option value="${x}">${x}</option>`).join("")}</select></span><input name="title" placeholder="Flight, stay, car…" maxlength="300" aria-label="Reservation"><input name="when" placeholder="When" maxlength="40" aria-label="When" class="sm"><button type="submit" class="btn sm">Add</button></form>
      </div>
      <div>
        <h3 class="sub-h">Packing <span>${pack.length ? `${packed}/${pack.length}` : ""}</span></h3>
        ${pack.length ? `${bar(packed / pack.length, "Packed")}<ul class="cl-items">${pack.map((p) => `<li><button type="button" class="cl-i${p.done ? " on" : ""}" data-act="pack-tick" data-id="${esc(t.id)}" data-i="${esc(p.id)}" aria-pressed="${!!p.done}"><span class="box">${p.done ? icon("check") : ""}</span>${esc(p.text)}</button></li>`).join("")}</ul>` : `<p class="hint small">Add items in the trip's form, or start from a template.</p>`}
        ${templates.length ? `<div class="starters">${templates.map((c) => `<button type="button" class="btn sm" data-act="pack-template" data-id="${esc(t.id)}" data-c="${esc(c.id)}">Add “${esc(c.title)}”</button>`).join("")}</div>` : ""}
        ${t.notes ? `<h3 class="sub-h">Notes</h3><p class="trip-notes">${esc(t.notes).replace(/\n/g, "<br>")}</p>` : ""}
        ${tripTasks(ctx, t)}
        ${tripSpend(ctx, t)}
        ${(t.end || t.start) && (t.end || t.start) < k ? `<h3 class="sub-h">Looking back</h3>${t.review ? `<p class="trip-notes">${esc(t.review).replace(/\n/g, "<br>")}</p>` : `<p class="hint small">The trip's over. What would you remember for next time? Add it in the trip's form (“Looking back”).</p>`}` : ""}
      </div>
    </div>
  </section>`;
}
/** Things to do before leaving: tasks linked to the trip, due by its start. */
function tripTasks(ctx, t) {
  const ts = list(ctx.state, "task").filter((x) => x.tripId === t.id && x.status !== "cancelled");
  if (!ts.length && (!t.start || t.start < ctx.today)) return "";
  return `<h3 class="sub-h">Before you go</h3>
    ${ts.length ? `<ul class="cl-items">${ts.map((x) => `<li><button type="button" class="cl-i${x.status === "done" ? " on" : ""}" data-act="${x.status === "done" ? "hq-edit" : "task-done"}" data-kind="task" data-id="${esc(x.id)}"><span class="box">${x.status === "done" ? icon("check") : ""}</span>${esc(x.title)}${x.due ? ` <em>${shortDate(x.due)}</em>` : ""}</button></li>`).join("")}</ul>` : ""}
    <form class="mt-add" data-form="trip-task" data-id="${esc(t.id)}"><input name="title" placeholder="Something to do before leaving" maxlength="300" aria-label="Task before the trip"><button type="submit" class="btn sm">Add</button></form>`;
}
R.forms["trip-task"] = (f) => {
  const t = byId(H.state(), "trip", f.dataset.id);
  const title = f.elements.title.value.trim();
  if (!t || !title) return;
  saveRecord("task", { title, status: "open", tripId: t.id, due: t.start && t.start > H.ctx().today ? addDays(t.start, -1) : undefined }, { silent: true });
  H.toast("Added, due the day before you leave");
};
/** Spending on the trip: transactions you linked to it, against its budget (other currencies need a rate). */
function tripSpend(ctx, t) {
  const st = ctx.state, hq = hqOf(st), cur = t.currency || hq.wealth.currency;
  const tx = list(st, "txn").filter((x) => x.tripId === t.id);
  if (!tx.length && !t.budget) return "";
  const spent = tx.reduce((n, x) => n + (x.amount < 0 ? -x.amount : x.kind === "refund" || x.kind === "reimbursement" ? -x.amount : 0), 0);
  return `<h3 class="sub-h">Spending</h3>
    ${tx.length ? `${t.budget ? bar(Math.min(1, spent / t.budget), "Of the budget") : ""}<p class="hint small">${money(spent, cur, { cents: false })} recorded${t.budget ? ` of a ${money(t.budget, cur, { cents: false })} budget` : ""} across ${tx.length} transaction${tx.length === 1 ? "" : "s"} linked to this trip.</p>`
      : `<p class="hint small">Link transactions to this trip (in a transaction's form) to see spending against the budget.</p>`}`;
}

R.pages.travel = {
  title: "Travel",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today;
    const v = tripsView(list(st, "trip"), k);
    const sel = (ctx.params?.id && byId(st, "trip", ctx.params.id)) || v.next;
    const others = [...v.upcoming, ...v.ideas, ...v.past].filter((t, i, a) => t.id !== sel?.id && a.indexOf(t) === i);
    return `${header(ctx, { title: "Travel", sub: `${icon("lock")} Trips are left out of the off-site backup link unless you allow it.`, actions: `<button type="button" class="btn primary" data-act="hq-new" data-kind="trip" data-preset='${esc(JSON.stringify({ status: "planned", packing: list(st, "checklist").find((c) => c.template && /pack/i.test(c.title))?.items?.map((x) => ({ text: x.text })) || undefined }))}'>${icon("plus")}<span>Plan a trip</span></button>` })}
    ${sel ? tripDetail(ctx, sel) : `<section class="card">${empty({ ico: "plane", title: "No trips yet", text: "Plan a trip: dates, itinerary, reservations and a packing list. Trips show on your calendar, and travel days set your time-block template aside.", action: `<button type="button" class="btn primary" data-act="hq-new" data-kind="trip">${icon("plus")}<span>Plan one</span></button>` })}</section>`}
    ${others.length ? section("All trips", `<ul class="hq-list">${others.map((t) => `<li><button type="button" class="hq-row" data-act="trip-open" data-id="${esc(t.id)}"><span class="rt"><b>${esc(t.name)}</b><span>${[t.destination, t.start ? `${shortDate(t.start)}${t.start.slice(0, 4) !== k.slice(0, 4) ? ` ${t.start.slice(0, 4)}` : ""}` : "no dates", withText(ctx.state, t), t.status].filter(Boolean).map(esc).join(" · ")}</span></span>${t.memories ? chip("memories", "calm") : ""}</button></li>`).join("")}</ul>`, { ico: "plane" }) : ""}`;
  },
};
R.acts["trip-open"] = (el) => { H.setRouteParams({ id: el.dataset.id }); return false; };
const tripOf = (id) => byId(H.state(), "trip", id);
R.acts["pack-tick"] = (el) => { const t = tripOf(el.dataset.id); if (t) patchRecord("trip", t.id, { packing: t.packing.map((p) => (p.id === el.dataset.i ? { ...p, done: !p.done } : p)) }); return false; };
R.acts["pack-template"] = (el) => {
  const t = tripOf(el.dataset.id), c = byId(H.state(), "checklist", el.dataset.c);
  if (!t || !c) return false;
  const have = new Set((t.packing || []).map((p) => p.text.toLowerCase()));
  const add = (c.items || []).filter((x) => !have.has(x.text.toLowerCase())).map((x) => ({ text: x.text, done: false }));
  patchRecord("trip", t.id, { packing: [...(t.packing || []), ...add] });
  H.toast(add.length ? `${plural(add.length, "item")} added` : "Everything's already on the list");
  return false;
};
R.forms["iti-add"] = (f) => {
  const t = tripOf(f.dataset.id), title = f.elements.title.value.trim();
  if (!t || !title) return;
  patchRecord("trip", t.id, { itinerary: [...(t.itinerary || []), { date: f.elements.date.value || undefined, time: f.elements.time.value || undefined, title }] });
};
R.forms["res-add"] = (f) => {
  const t = tripOf(f.dataset.id), title = f.elements.title.value.trim();
  if (!t || !title) return;
  patchRecord("trip", t.id, { reservations: [...(t.reservations || []), { kind: f.elements.kind.value, title, when: f.elements.when.value.trim() || undefined }] });
};

/** "with Sam and Alex": the people on a trip, from your People list (anyone since removed is left out). */
function withText(st, t) {
  if (!t.with?.length) return "";
  const byId = new Map(list(st, "person").map((p) => [p.id, p.name]));
  const names = t.with.map((id) => byId.get(id)).filter(Boolean);
  if (!names.length) return "";
  return `with ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`}`;
}

/* ── people & experiences ──────────────────────────────────────────────── */

const XKIND = { idea: "Idea", date: "Date idea", place: "Place", activity: "Activity", bucket: "Bucket list", memory: "Memory" };
R.pages.people = {
  title: "People",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today;
    const people = list(st, "person").sort((a, b) => a.name.localeCompare(b.name));
    const dates = datesSoon(people, k, 60);
    const xs = list(st, "experience");
    const planned = xs.filter((x) => x.status === "planned").sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
    const someday = xs.filter((x) => x.status === "someday");
    const done = xs.filter((x) => x.status === "done").sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    const xrow = (x) => `<li><button type="button" class="hq-row" data-act="hq-edit" data-kind="experience" data-id="${esc(x.id)}"><span class="rt"><b>${esc(x.title)}</b><span>${[XKIND[x.kind], x.date ? (x.date >= k ? relDays(x.date, k) : shortDate(x.date)) : "", x.with ? `with ${x.with}` : "", x.place].filter(Boolean).map(esc).join(" · ")}</span></span></button></li>`;
    return `${header(ctx, { title: "People", sub: `${icon("lock")} Notes for you about the people you care about and things to do together. Never scored. Left out of the off-site backup link unless you allow it.`, actions: `<button type="button" class="btn" data-act="hq-new" data-kind="experience" data-preset='${esc(JSON.stringify({ status: "someday", kind: "idea" }))}'>${icon("plus")}<span>Experience</span></button><button type="button" class="btn primary" data-act="hq-new" data-kind="person">${icon("plus")}<span>Person</span></button>` })}
    <div class="hq-cols">
      <div class="col">
        ${section("Coming up", dates.length ? `<ul class="hq-list">${dates.map((x) => `<li><button type="button" class="hq-row" data-act="hq-edit" data-kind="person" data-id="${esc(x.p.id)}"><span class="rt"><b>${esc(x.p.name)}: ${esc(x.label.toLowerCase())}</b><span>${x.inDays === 0 ? "Today" : relDays(x.date, k)}${x.years ? ` · ${x.years} years` : ""}${x.p.gifts?.length ? ` · gift ideas: ${esc(x.p.gifts.slice(0, 2).join(", "))}` : ""}</span></span></button></li>`).join("")}</ul>` : `<p class="hint">Birthdays and anniversaries in the next 60 days show here.</p>`, { ico: "calendar" })}
        ${section("People", people.length ? `<ul class="hq-list">${people.map((p) => `<li><button type="button" class="hq-row" data-act="hq-edit" data-kind="person" data-id="${esc(p.id)}"><span class="rt"><b>${esc(p.name)}</b><span>${[p.relation, p.birthday ? `birthday ${p.birthday.length === 5 ? `${MO[Number(p.birthday.slice(0, 2)) - 1]} ${Number(p.birthday.slice(3))}` : shortDate(p.birthday)}` : "", p.gifts?.length ? plural(p.gifts.length, "gift idea") : ""].filter(Boolean).map(esc).join(" · ")}</span></span></button></li>`).join("")}</ul>` : empty({ ico: "people", title: "Nobody added yet", text: "Birthdays, anniversaries, gift ideas and notes, so the important things don't slip." }), { ico: "people" })}
      </div>
      <div class="col">
        ${section("Planned", planned.length ? `<ul class="hq-list">${planned.map(xrow).join("")}</ul>` : `<p class="hint">Nothing planned.</p>`, { ico: "calendar" })}
        ${section("Someday", someday.length ? `<ul class="hq-list">${someday.map(xrow).join("")}</ul>` : `<p class="hint">Ideas for dates, places, activities and the bucket list.</p>`, { ico: "spark" })}
        ${done.length ? section("Memories", `<ul class="hq-list">${done.map(xrow).join("")}</ul>`, { ico: "history" }) : ""}
      </div>
    </div>`;
  },
};

/* ── Lifestyle dashboard ───────────────────────────────────────────────── */

R.pages.lifestyle = {
  title: "Lifestyle",
  render: (ctx) => {
    const st = ctx.state, k = ctx.today;
    const sum = choreSummary(list(st, "chore"), k);
    const shop = shoppingList(list(st, "supply"), k);
    const ren = renewalsSoon(list(st, "renewal"), k, 30);
    const v = tripsView(list(st, "trip"), k);
    const dates = datesSoon(list(st, "person"), k, 30);
    const maint = maintenanceDue(list(st, "asset"), k).filter((m) => m.late >= -3);
    return `${header(ctx, { title: "Lifestyle" })}
    <section class="mind-strip">
      <a class="mcell" href="#/home" data-d="lifestyle"><span class="mc-h">${icon("home")}Home</span><b class="mc-v">${list(st, "chore").length ? sum.due.length : "—"}</b><span class="mc-s">${list(st, "chore").length ? `due now${sum.doneToday ? ` · ${sum.doneToday} done today` : ""}` : "no home tasks set up"}</span></a>
      <a class="mcell" href="#/supplies" data-d="lifestyle"><span class="mc-h">${icon("box")}Shopping</span><b class="mc-v">${shop.length}</b><span class="mc-s">${shop.length ? "to buy" : "nothing to buy"}</span></a>
      <a class="mcell" href="#/admin" data-d="lifestyle"><span class="mc-h">${icon("file")}Admin</span><b class="mc-v">${ren.length}</b><span class="mc-s">${ren.length ? "due in 30 days" : "nothing due soon"}</span></a>
      <a class="mcell" href="#/travel" data-d="lifestyle"><span class="mc-h">${icon("plane")}Travel</span><b class="mc-v">${v.next ? (v.current ? "Now" : `${daysBetween(k, v.next.start)}d`) : "—"}</b><span class="mc-s">${v.next ? esc(v.next.name) : "no trips planned"}</span></a>
    </section>
    <div class="hq-cols">
      <div class="col">
        ${section("Home today", sum.due.length ? `<ul class="tlist">${sum.due.slice(0, 8).map((x) => choreRow(x, k)).join("")}</ul>` : `<div class="att-clear">${icon("check")}<div><b>${list(st, "chore").length ? "Nothing due." : "No home tasks yet."}</b><span>${list(st, "chore").length ? "The rest are coming up later." : "Add routines on the Home page."}</span></div></div>`, { ico: "home", action: `<a class="linkbtn" href="#/home">Home</a>` })}
        ${maint.length ? section("Maintenance", `<ul class="hq-list">${maint.slice(0, 5).map((m) => `<li class="hq-row"><span class="rt"><b>${esc(m.t.title)} · ${esc(m.a.name)}</b><span class="${m.late > 0 ? "late" : ""}">${m.late > 0 ? `${plural(m.late, "day")} past its interval` : m.late === 0 ? "due today" : `due ${relDays(m.next, k)}`}</span></span><button type="button" class="btn sm" data-act="maint-done" data-a="${esc(m.a.id)}" data-t="${esc(m.t.id)}">Done</button></li>`).join("")}</ul>`, { ico: "box" }) : ""}
      </div>
      <div class="col">
        ${ren.length ? section("Renewals soon", `<ul class="hq-list">${ren.slice(0, 5).map((x) => `<li><a class="hq-row" href="#/admin"><span class="rt"><b>${esc(x.r.title)}</b><span>${x.inDays < 0 ? `was due ${relDays(x.due, k)}` : `due ${relDays(x.due, k)}`}</span></span></a></li>`).join("")}</ul>`, { ico: "file" }) : ""}
        ${dates.length ? section("Dates coming up", `<ul class="hq-list">${dates.slice(0, 5).map((x) => `<li><a class="hq-row" href="#/people"><span class="rt"><b>${esc(x.p.name)}: ${esc(x.label.toLowerCase())}</b><span>${x.inDays === 0 ? "Today" : relDays(x.date, k)}</span></span></a></li>`).join("")}</ul>`, { ico: "people" }) : ""}
        ${shop.length ? section("Shopping list", `<ul class="hq-list">${shop.slice(0, 6).map(({ s, reason }) => `<li class="hq-row"><button type="button" class="rcheck" data-act="supply-bought" data-id="${esc(s.id)}" aria-label="Bought ${esc(s.name)}"></button><span class="rt"><b>${esc(s.name)}</b><span>${esc(reason)}</span></span></li>`).join("")}</ul>`, { ico: "box", action: `<a class="linkbtn" href="#/supplies">Supplies</a>` }) : ""}
      </div>
    </div>`;
  },
};

export { isDemo, isKey, routineStats, WD_LONG, MO_LONG };
