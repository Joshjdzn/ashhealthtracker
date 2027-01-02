/* ──────────────────────────────────────────────────────────────────────────
   Travel (Sprint 07, milestones 3 and 4): the department's dashboard, the
   list of trips, and each trip's workspace with its tabs.

   Every number on these pages comes from records: reservations, shared
   expenses, peer payments, the trip's own lists. travel.js and money.js do
   the arithmetic; nothing here stores a total.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, header, section, empty, money, shortDate, plural, dateText, relDays, timeText, bar } from "./kit.js";
import { R, H, list, byId, saveRecord, patchRecord, isDemo } from "./registry.js";
import { hqOf } from "./records.js";
import { tripGroups, tripState, tripLength, countdown, packProgress, prepState, bookingProgress, deadlines, conflicts, tripCosts, migrateTrip, TRIP_STATUS, RES_TYPES, resWindow, itinerary, DEFAULT_KITS, fromKit } from "./travel.js";
import { resCard, openRes, personName, tripPeople } from "./resedit.js";
import { tiles, segmented, people as peoplePick, dateRange, more, avatar, chips } from "./ix.js";
import { daysBetween } from "./recur.js";
import { readinessCard, readinessOf, readySummary } from "./travelready.js";

/* ── shared context ── */
/** Everything a travel page reads, gathered once. */
export function tctx(ctx) {
  const st = ctx.state, hq = hqOf(st);
  const fx = hq.wealth.fx || {};
  const rates = Object.fromEntries(Object.entries(fx).map(([c, v]) => [c, { rate: v.rate, asOf: v.date, estimated: v.source === "estimate" }]));
  return {
    st, hq, today: ctx.today, cur: hq.wealth.currency || "USD", rates,
    trips: list(st, "trip"), allTrips: list(st, "trip", { archived: true }), reservations: list(st, "reservation"), expenses: list(st, "expense"),
    peers: list(st, "peer"), people: list(st, "person"), docs: list(st, "doc"), places: list(st, "place"), kits: list(st, "travelkit"), txns: list(st, "txn"),
  };
}
export const resOf = (t, trip) => t.reservations.filter((r) => r.tripId === trip.id);
export const costsOf = (t, trip) => tripCosts(trip, { reservations: t.reservations, expenses: t.expenses, peers: t.peers, rates: t.rates, cur: trip.currency || t.cur });
const ring = (frac, label, sub = "") => {
  const f = frac == null ? 0 : Math.max(0, Math.min(1, frac));
  return `<div class="tv-ring" role="img" aria-label="${esc(label)}: ${frac == null ? "nothing yet" : `${Math.round(f * 100)}%`}"><svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="16" class="trk"/><circle cx="20" cy="20" r="16" class="arc" pathLength="100" style="stroke-dasharray:${(f * 100).toFixed(1)} 100" data-fill/></svg><b>${frac == null ? "—" : `${Math.round(f * 100)}%`}</b><span>${esc(label)}</span>${sub ? `<em>${sub}</em>` : ""}</div>`;
};
export { ring };
const stateLabel = (s) => (s === "ended" ? "Ended" : TRIP_STATUS[s] || "Planned");
const dates = (t) => (t.start ? `${shortDate(t.start)}${t.end && t.end !== t.start ? ` – ${shortDate(t.end)}` : ""}${t.start.slice(0, 4) !== new Date().toISOString().slice(0, 4) ? ` ${t.start.slice(0, 4)}` : ""}` : "No dates yet");
const where = (t) => (t.destinations?.length ? t.destinations.map((d) => d.name).join(" · ") : t.destination || "");
/** An image Ash HQ may load: only its own (the page's policy blocks outside images, so nothing tracks you). Encoded for CSS. */
export const ownImage = (u) => {
  const s = String(u || "");
  const origin = typeof location !== "undefined" ? location.origin : "";
  if (!origin || !s.startsWith(`${origin}/`)) return "";
  return s.replace(/['"()\\\s<>]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`);
};
export const coverStyle = (t) => (ownImage(t.cover) ? `--cover:url('${esc(ownImage(t.cover))}')` : `--h1:${hueOf(t.id)};--h2:${(hueOf(t.id) + 48) % 360}`);
const hueOf = (s) => { let h = 0; for (const c of String(s || "")) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

/* ── a trip card (lists and the dashboard) ── */
function tripCard(t, trip, { big = false } = {}) {
  const s = tripState(trip, t.today);
  const n = countdown(trip, t.today);
  const len = tripLength(trip);
  const pk = packProgress(trip), pr = prepState(trip, { reservations: t.reservations, docs: t.docs, today: t.today });
  const m = costsOf(t, trip);
  const who = [{ id: "me", name: "Me" }, ...(trip.with || []).map((id) => t.people.find((p) => p.id === id)).filter(Boolean)];
  return `<a class="trc${big ? " big" : ""}" href="#/trip?id=${encodeURIComponent(trip.id)}" style="${coverStyle(trip)}">
    <span class="tc-cover${ownImage(trip.cover) ? " img" : ""}" aria-hidden="true"></span>
    <span class="tc-top"><span class="tc-st ${s}">${esc(stateLabel(s))}</span>${n != null ? `<span class="tc-cd"><b data-count="${n}">${n}</b> ${n === 1 ? "day" : "days"}</span>` : s === "active" ? `<span class="tc-cd now">Day ${daysBetween(trip.start, t.today) + 1} of ${len.days}</span>` : ""}</span>
    <span class="tc-b"><b class="tc-n">${esc(trip.name)}</b><span class="tc-w">${esc(where(trip))}</span>
      <span class="tc-m"><span>${icon("calendar")}${esc(dates(trip))}${len.days ? ` · ${len.days}d` : ""}</span>${m.total || m.missingRate.length ? `<span>${icon("coins")}${money(m.total, m.currency, { cents: false })}${m.hasEstimates ? " est." : ""}${m.missingRate.length ? ` + ${m.missingRate.length} not converted` : ""}</span>` : ""}</span>
      ${big ? `<span class="tc-bars">${pr.total ? `<span><small>Prep ${pr.done}/${pr.total}</small>${bar(pr.frac)}</span>` : ""}${pk.total ? `<span><small>Packed ${pk.done}/${pk.total}</small>${bar(pk.frac)}</span>` : ""}</span>` : ""}
      <span class="tc-who">${who.slice(0, 5).map((p) => avatar(p, "xs")).join("")}</span></span>
  </a>`;
}

/* ── the dashboard ── */
R.pages.travel = {
  title: "Travel",
  render: (ctx) => {
    const t = tctx(ctx);
    const g = tripGroups(t.trips, t.today);
    const focus = g.active[0] || g.upcoming[0] || null;
    const soon = [...g.active, ...g.upcoming].slice(0, 6);
    const dl = soon.flatMap((trip) => deadlines(trip, t.reservations, t.today, { docs: t.docs }).map((x) => ({ ...x, trip }))).filter((x) => daysBetween(t.today, x.date) <= 45).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 7);
    const unpaid = soon.map((trip) => ({ trip, m: costsOf(t, trip) })).filter((x) => x.m.outstanding || x.m.owedToMeTotal || x.m.iOweTotal);
    const recent = t.reservations.filter((r) => r.prov?.via === "mail" || r.source === "import").sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || "")).slice(0, 4);
    const yr = t.today.slice(0, 4);
    const spentYear = t.trips.filter((x) => (x.start || "").startsWith(yr)).map((trip) => costsOf(t, trip)).reduce((a, m) => a + (m.currency === t.cur ? m.total || 0 : 0), 0);
    const wish = t.places.filter((p) => p.status === "wishlist").slice(0, 6);
    if (!t.trips.length) {
      return `${header(ctx, { title: "Travel", actions: newTripBtn() })}
      ${section("", empty({ ico: "travel", title: "Plan your first trip", text: "Dates, who's going and where. Then add flights, stays and plans: each booking lands on the itinerary, in the trip's money and on your calendar by itself.", action: newTripBtn() }))}`;
    }
    return `${header(ctx, { title: "Travel", actions: newTripBtn() })}
    <div class="tv-dash">
      ${focus ? `<section class="tv-hero">${tripCard(t, focus, { big: true })}${heroSide(t, focus)}</section>` : ""}
      <div class="tv-grid">
        ${soon.length > (focus ? 1 : 0) || g.ideas.length ? section(soon.length > (focus ? 1 : 0) ? "Also coming up" : "Ideas", `<div class="tc-row">${[...soon.filter((x) => x !== focus), ...g.ideas.slice(0, 3)].slice(0, 6).map((trip) => tripCard(t, trip)).join("")}</div>`, { ico: "plane", action: `<a class="btn sm ghost" href="#/trips">All trips</a>` }) : ""}
        ${section("Deadlines", dl.length ? `<ul class="tv-dl">${dl.map((x) => `<li><span class="dl-d${x.overdue ? " late" : ""}"><b>${esc(shortDate(x.date))}</b><small>${esc(x.overdue ? `overdue · ${relDays(x.date, t.today)}` : relDays(x.date, t.today))}</small></span><span class="dl-t">${icon(x.kind === "cancel" ? "hourglass" : x.kind === "pay" ? "coins" : x.kind === "checkin" ? "plane" : "check")}<span><b>${esc(x.text)}</b><small>${esc(x.trip.name)}</small></span></span></li>`).join("")}</ul>` : `<p class="hint small">No cancellation, payment or preparation deadlines in the next six weeks.</p>`, { ico: "hourglass" })}
        ${section("Money", `<div class="tv-money">
          <div><span class="hs-l">Spent on trips in ${yr}</span><b class="hs-v">${money(spentYear, t.cur, { cents: false })}</b><span class="hs-s">from reservations and expenses in ${esc(t.cur)}</span></div>
          ${unpaid.length ? `<ul class="hq-list">${unpaid.map(({ trip, m }) => `<li><a class="hq-row" href="#/trip?id=${encodeURIComponent(trip.id)}&tab=expenses"><span class="rt"><b>${esc(trip.name)}</b><span>${[m.outstanding ? `${money(m.outstanding, m.currency)} still to pay` : "", m.owedToMeTotal ? `${money(m.owedToMeTotal, m.currency)} owed to you` : "", m.iOweTotal ? `you owe ${money(m.iOweTotal, m.currency)}` : ""].filter(Boolean).join(" · ")}</span></span></a></li>`).join("")}</ul>` : `<p class="hint small">Nothing outstanding on upcoming trips.</p>`}
        </div>`, { ico: "coins", action: `<a class="btn sm ghost" href="#/travel-money">Travel money</a>` })}
        ${recent.length ? section("Found in your email", `<ul class="hq-list">${recent.map((r) => `<li><button type="button" class="hq-row" data-act="res-edit" data-id="${esc(r.id)}"><span class="rt"><b>${icon(RES_TYPES[r.type]?.ico || "file")} ${esc(r.name)}</b><span>${esc(byId(t.st, "trip", r.tripId)?.name || "Not on a trip yet")}</span></span></button></li>`).join("")}</ul>`, { ico: "mail" }) : ""}
        ${section("Want to go", wish.length ? `<div class="tv-wish">${wish.map((p) => `<span class="kx-chip static">${icon("pin")}${esc(p.name)}</span>`).join("")}</div>` : `<p class="hint small">Save places you'd like to go on the Destinations page.</p>`, { ico: "pin", action: `<a class="btn sm ghost" href="#/destinations">Destinations</a>` })}
      </div>
    </div>`;
  },
};
function heroSide(t, trip) {
  const pr = prepState(trip, { reservations: t.reservations, docs: t.docs, today: t.today });
  const pk = packProgress(trip);
  const bk = bookingProgress(trip, t.reservations);
  const next = resOf(t, trip).filter((r) => r.status !== "cancelled").map((r) => ({ r, w: resWindow(r) })).filter((x) => x.w.start && x.w.start.slice(0, 10) >= t.today).sort((a, b) => a.w.start.localeCompare(b.w.start))[0];
  return `<div class="tv-side">
    <div class="tv-rings">${ring(bk.frac, "Booked", bk.total ? `${bk.confirmed}/${bk.total}` : "")}${ring(pr.frac, "Prepared", pr.total ? `${pr.done}/${pr.total}` : "")}${ring(pk.frac, "Packed", pk.total ? `${pk.done}/${pk.total}` : "")}</div>
    ${next ? `<a class="tv-next" href="#/trip?id=${encodeURIComponent(trip.id)}&tab=reservations" style="--rc:${RES_TYPES[next.r.type]?.color}">${icon(RES_TYPES[next.r.type]?.ico || "file")}<span><small>Next booking</small><b>${esc(next.r.name)}</b><em>${esc(dateText(next.w.start.slice(0, 10), t.today))} · ${esc(timeText(next.w.start.slice(11, 16)))}</em></span></a>` : ""}
    ${(() => { const r = readinessOf(t, trip); return `<a class="tv-ready${r.counts.warn ? " warn" : ""}" href="#/trip?id=${encodeURIComponent(trip.id)}">${icon(r.counts.warn ? "alert" : "check")}<span><small>Ready to go</small><b>${esc(readySummary(r))}</b></span></a>`; })()}
  </div>`;
}
const newTripBtn = () => `<button type="button" class="btn primary" data-act="trip-new">${icon("plus")}<span>Plan a trip</span></button>`;

/* ── My trips ── */
R.pages.trips = {
  title: "My trips",
  render: (ctx) => {
    const t = tctx(ctx);
    const p = ctx.params || {};
    const q = (p.q || "").toLowerCase();
    const showArch = p.arch === "1";
    let all = (showArch ? t.allTrips : t.trips).filter((x) => !q || `${x.name} ${where(x)} ${(x.tags || []).join(" ")}`.toLowerCase().includes(q));
    const f = p.f || "all";
    all = all.filter((x) => { const s = tripState(x, t.today); return f === "all" ? s !== "cancelled" : f === "upcoming" ? ["planned", "booked", "active"].includes(s) : f === "past" ? ["done", "ended"].includes(s) : f === "ideas" ? s === "idea" : f === "cancelled" ? s === "cancelled" : true; });
    const sort = p.s || "date";
    all.sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : sort === "cost" ? (costsOf(t, b).total || 0) - (costsOf(t, a).total || 0) : (a.start || "9999").localeCompare(b.start || "9999") * (f === "past" ? -1 : 1));
    return `${header(ctx, { title: "My trips", actions: newTripBtn() })}
    <div class="tv-tools">
      <label class="tv-search">${icon("search")}<input type="search" value="${esc(p.q || "")}" placeholder="Search trips" data-act-input="trips-q" aria-label="Search trips"></label>
      <div class="kx-seg sm" role="group" aria-label="Show">${[["all", "All"], ["upcoming", "Upcoming"], ["past", "Past"], ["ideas", "Ideas"], ["cancelled", "Cancelled"]].map(([v, l]) => `<button type="button" class="kx-sgb${f === v ? " on" : ""}" aria-pressed="${f === v}" data-act="trips-f" data-v="${v}">${l}</button>`).join("")}</div>
      <label class="tv-sort"><span>Sort</span><select data-act-change="trips-s" aria-label="Sort trips">${[["date", "Date"], ["name", "Name"], ["cost", "Cost"]].map(([v, l]) => `<option value="${v}"${sort === v ? " selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="kx-tog sm"><input type="checkbox" role="switch" data-act-change="trips-arch"${showArch ? " checked" : ""}><i></i><span><b>Archived</b></span></label>
    </div>
    ${all.length ? `<div class="tc-grid">${all.map((trip) => tripCard(t, trip)).join("")}</div>` : section("", empty({ ico: "plane", title: q ? "No trips match" : "Nothing here", text: q ? "Try another word, or clear the search." : "Plan a trip, or switch the filter.", action: newTripBtn() }))}`;
  },
};
const setP = (k, v) => { const p = { ...(H.ctx().params || {}) }; p[k] = v; H.setRouteParams(p); };
R.acts["trips-f"] = (el) => { setP("f", el.dataset.v === "all" ? "" : el.dataset.v); return false; };
R.acts["trips-q"] = (el) => { clearTimeout(R.acts["trips-q"].t); R.acts["trips-q"].t = setTimeout(() => setP("q", el.value.trim()), 250); return false; };
R.acts["trips-s"] = (el) => { setP("s", el.value === "date" ? "" : el.value); return false; };
R.acts["trips-arch"] = (el) => { setP("arch", el.checked ? "1" : ""); return false; };

/* ── the trip workspace ── */
export const TABS = [
  ["overview", "Overview", "hq"], ["reservations", "Bookings", "ticket"], ["itinerary", "Itinerary", "route"], ["expenses", "Money", "coins"],
  ["packing", "Packing", "bag"], ["prep", "Preparation", "check"], ["maps", "Places", "pin"], ["documents", "Documents", "file"],
  ["travelers", "Travellers", "people"], ["memories", "Memories", "camera"],
];
/** Tab renderers: tripplan.js and others add theirs. (t, trip, ctx) → html */
export const TAB = {};
R.pages.trip = {
  title: "Trip",
  render: (ctx) => {
    const t = tctx(ctx);
    const trip = byId(t.st, "trip", ctx.params?.id);
    if (!trip) return `${header(ctx, { title: "Trip" })}${section("", empty({ ico: "plane", title: "That trip isn't here", text: "It may have been deleted. Recently deleted keeps records for 30 days.", action: `<a class="btn" href="#/trips">My trips</a>` }))}`;
    const tab = TABS.some(([v]) => v === ctx.params?.tab) ? ctx.params.tab : "overview";
    const s = tripState(trip, t.today);
    const len = tripLength(trip);
    const n = countdown(trip, t.today);
    const who = tripPeople(t.st, trip);
    return `<div class="tw" style="${coverStyle(trip)}">
      <header class="tw-head">
        <span class="tw-cover${ownImage(trip.cover) ? " img" : ""}" aria-hidden="true"></span>
        <div class="tw-crumb"><a href="#/travel">Travel</a> <span>·</span> <a href="#/trips">My trips</a></div>
        <div class="tw-row">
          <div class="tw-t"><span class="tc-st ${s}">${esc(stateLabel(s))}</span><h1>${esc(trip.name)}</h1>
            <p>${esc([where(trip), dates(trip), len.days ? `${plural(len.days, "day")} · ${plural(len.nights, "night")}` : ""].filter(Boolean).join(" · "))}</p></div>
          <div class="tw-k">${n != null ? `<div class="tw-cd"><b data-count="${n}">${n}</b><span>${n === 1 ? "day to go" : "days to go"}</span></div>` : s === "active" ? `<div class="tw-cd now"><b>Day ${daysBetween(trip.start, t.today) + 1}</b><span>of ${len.days}</span></div>` : ""}
            <div class="tw-who">${who.map((p) => avatar(p, "sm")).join("")}</div>
            <div class="tw-act">${s === "ended" ? `<button type="button" class="btn sm primary" data-act="trip-complete" data-id="${esc(trip.id)}">${icon("check")}<span>Mark complete</span></button>` : ""}<button type="button" class="btn sm" data-act="trip-edit" data-id="${esc(trip.id)}">${icon("edit")}<span>Edit</span></button><button type="button" class="btn sm" data-act="trip-share" data-id="${esc(trip.id)}">${icon("share")}<span>Share</span></button></div>
          </div>
        </div>
        <nav class="tw-tabs" aria-label="Trip sections">${TABS.map(([v, l, ico]) => `<a href="#/trip?id=${encodeURIComponent(trip.id)}&tab=${v}" class="${v === tab ? "on" : ""}"${v === tab ? ' aria-current="page"' : ""}>${icon(ico)}<span>${l}</span></a>`).join("")}</nav>
      </header>
      <div class="tw-body" data-tab="${tab}">${(TAB[tab] || TAB.overview)(t, trip, ctx)}</div>
    </div>`;
  },
  // trips from before Sprint 07: their reservation list becomes reservation records, once (stable ids)
  mount: (view, ctx) => {
    const trip = byId(ctx.state, "trip", ctx.params?.id);
    if (!trip || isDemo(trip)) return;
    const m = migrateTrip(trip);
    if (!m.needed) return;
    const have = new Set(list(ctx.state, "reservation", { archived: true }).map((r) => r.id));
    for (const r of m.reservations) if (!have.has(r.id)) saveRecord("reservation", r, { silent: true, quiet: true, by: "import" });
    patchRecord("trip", trip.id, { migratedAt: new Date().toISOString() });
    H.toast(`Moved ${plural(m.reservations.length, "booking")} from this trip's old list into Bookings`);
  },
};

/* ── overview tab ── */
TAB.overview = (t, trip, ctx) => {
  const res = resOf(t, trip);
  const pr = prepState(trip, { reservations: t.reservations, docs: t.docs, today: t.today });
  const pk = packProgress(trip), bk = bookingProgress(trip, t.reservations);
  const m = costsOf(t, trip);
  const cur = m.currency;
  const dl = deadlines(trip, t.reservations, t.today, { docs: t.docs }).slice(0, 7);
  const cf = conflicts(trip, res);
  const it = itinerary(trip, res);
  const todayItems = it.days.find((d) => d.date === t.today)?.items || [];
  const nextRes = res.filter((r) => r.status !== "cancelled").map((r) => ({ r, w: resWindow(r) })).filter((x) => x.w.start && x.w.start.slice(0, 10) >= t.today).sort((a, b) => a.w.start.localeCompare(b.w.start)).slice(0, 3);
  const kpi = (l, v, s = "", cls = "") => `<div class="tw-kpi ${cls}"><span>${esc(l)}</span><b>${v}</b>${s ? `<em>${s}</em>` : ""}</div>`;
  return `<div class="tw-ov">
    <div class="tw-rings">${ring(bk.frac, "Booked", bk.total ? `${bk.confirmed} of ${bk.total}` : "no bookings")}${ring(pr.frac, "Prepared", pr.total ? `${pr.done} of ${pr.total}` : "no list")}${ring(pk.frac, "Packed", pk.total ? `${pk.done} of ${pk.total}` : "no list")}</div>
    <section class="card tw-money"><div class="cardhead"><h2 data-ico="coins">Money</h2><a class="btn sm ghost" href="#/trip?id=${encodeURIComponent(trip.id)}&tab=expenses">Details</a></div>
      <div class="tw-kpis">
        ${kpi("Total cost", money(m.total, cur), m.hasEstimates ? `includes ${money(m.totalEstimated, cur)} estimated` : "all actual", m.hasEstimates ? "is-est" : "")}
        ${kpi("Your share", money(m.mine, cur), trip.budgetPersonal ? `${money(m.remaining.personal, cur)} left of ${money(trip.budgetPersonal, cur, { cents: false })}` : "")}
        ${kpi("Paid upfront", money(m.upfront, cur), "by you")}
        ${kpi("Still to pay", money(m.outstanding, cur), m.outstanding ? "bookings not paid yet" : "")}
        ${kpi("Owed to you", money(m.owedToMeTotal, cur), Object.entries(m.owedToMe).map(([id, v]) => `${esc(personName(t.st, id))} ${money(v, cur)}`).join(" · "), m.owedToMeTotal ? "pos" : "")}
        ${kpi("You owe", money(m.iOweTotal, cur), Object.entries(m.iOwe).map(([id, v]) => `${esc(personName(t.st, id))} ${money(v, cur)}`).join(" · "), m.iOweTotal ? "neg" : "")}
      </div>
      ${trip.budget ? `<div class="tw-budget"><span>Combined budget ${money(trip.budget, cur, { cents: false })}</span>${bar(m.total / trip.budget, "Of the combined budget", m.total > trip.budget ? "over" : "")}<em>${m.remaining.combined >= 0 ? `${money(m.remaining.combined, cur)} left` : `${money(-m.remaining.combined, cur)} over`}</em></div>` : ""}
      ${m.missingRate.length ? `<p class="hint small">${icon("alert")} ${plural(m.missingRate.length, "cost")} in another currency ${m.missingRate.length === 1 ? "isn't" : "aren't"} counted: add an exchange rate in Wealth settings.</p>` : ""}
    </section>
    <div class="tw-cols">
      ${section(todayItems.length ? "Today" : "Next up", todayItems.length ? `<ul class="tw-today">${todayItems.map((x) => `<li><span>${x.time ? esc(timeText(x.time)) : ""}</span><b>${esc(x.title)}</b></li>`).join("")}</ul>` : nextRes.length ? nextRes.map((x) => resCard(x.r, { st: t.st, cur, actions: false })).join("") : `<p class="hint small">No bookings yet.</p><div class="tw-quick">${["flight", "lodging", "car", "dining"].map((ty) => `<button type="button" class="btn sm" data-act="res-new" data-trip="${esc(trip.id)}" data-type="${ty}">${icon(RES_TYPES[ty].ico)}<span>${RES_TYPES[ty].label}</span></button>`).join("")}</div>`, { ico: "plane" })}
      ${section("Deadlines", dl.length ? `<ul class="tv-dl">${dl.map((x) => `<li><span class="dl-d${x.overdue ? " late" : ""}"><b>${esc(shortDate(x.date))}</b><small>${esc(x.overdue ? `overdue · ${relDays(x.date, t.today)}` : relDays(x.date, t.today))}</small></span><span class="dl-t">${icon(x.kind === "cancel" ? "hourglass" : x.kind === "pay" ? "coins" : "check")}<b>${esc(x.text)}</b></span></li>`).join("")}</ul>` : `<p class="hint small">No deadlines ahead.</p>`, { ico: "hourglass" })}
    </div>
    ${["done", "cancelled", "idea"].includes(tripState(trip, t.today)) ? (cf.length ? section("Worth checking", `<ul class="tw-cf">${cf.map((c) => `<li class="${esc(c.kind)}">${icon("alert")}<span>${esc(c.text)}${c.date ? ` <em>${esc(shortDate(c.date))}</em>` : ""}</span></li>`).join("")}</ul>`, { ico: "alert" }) : "") : readinessCard(t, trip)}
    ${trip.notes ? section("Notes", `<p class="tw-notes">${esc(trip.notes).replace(/\n/g, "<br>")}</p>`, { ico: "file" }) : ""}
  </div>`;
};

/* ── bookings tab ── */
TAB.reservations = (t, trip, ctx) => {
  const all = resOf(t, trip);
  const f = ctx.params?.rt || "";
  const shown = all.filter((r) => !f || (f === "cancelled" ? r.status === "cancelled" : RES_TYPES[r.type]?.group === f && r.status !== "cancelled") || (!f && true)).filter((r) => f === "cancelled" || r.status !== "cancelled" || !f)
    .sort((a, b) => (resWindow(a).start || "9999").localeCompare(resWindow(b).start || "9999"));
  const groups = [["", "All"], ["transport", "Getting there"], ["stay", "Stays"], ["do", "Things to do"], ["eat", "Food"], ["cancelled", "Cancelled"]].filter(([v]) => !v || all.some((r) => (v === "cancelled" ? r.status === "cancelled" : RES_TYPES[r.type]?.group === v)));
  return `<div class="tw-res">
    <div class="tw-resbar">
      <div class="kx-seg sm" role="group" aria-label="Show">${groups.map(([v, l]) => `<button type="button" class="kx-sgb${f === v ? " on" : ""}" aria-pressed="${f === v}" data-act="trip-rt" data-v="${v}">${l}</button>`).join("")}</div>
      <div class="tw-add">${["flight", "lodging", "car", "train", "dining", "activity"].map((ty) => `<button type="button" class="btn sm" style="--rc:${RES_TYPES[ty].color}" data-act="res-new" data-trip="${esc(trip.id)}" data-type="${ty}" title="Add a ${RES_TYPES[ty].label.toLowerCase()}">${icon(RES_TYPES[ty].ico)}<span>${RES_TYPES[ty].label}</span></button>`).join("")}<button type="button" class="btn sm primary" data-act="res-new" data-trip="${esc(trip.id)}">${icon("plus")}<span>Other</span></button></div>
    </div>
    ${shown.length ? `<div class="rc-grid">${shown.map((r) => resCard(r, { st: t.st, cur: trip.currency || t.cur })).join("")}</div>`
      : empty({ ico: "ticket", title: all.length ? "Nothing in this group" : "No bookings yet", text: "Add flights, stays, cars and tables. Each one appears on the itinerary and in the trip's money on its own." })}
  </div>`;
};
R.acts["trip-rt"] = (el) => { const p = { ...(H.ctx().params || {}) }; p.rt = el.dataset.v; H.setRouteParams(p); return false; };
R.acts["trip-complete"] = (el) => { patchRecord("trip", el.dataset.id, { status: "done" }); H.toast("Marked complete. Add your memories when you're ready."); return false; };

/* ── the trip editor ── */
const PURPOSES = [["leisure", "Leisure", "sun"], ["family", "Family", "people"], ["business", "Business", "briefcase"], ["event", "Event", "ticket"], ["romantic", "Getaway", "health"], ["adventure", "Adventure", "map"], ["other", "Other", "dots"]];
R.acts["trip-new"] = () => { H.openPanel({ kind: "tripedit", draft: { _new: true, status: "planned", with: [], currency: hqOf(H.state()).wealth.currency }, wide: true }); return false; };
R.acts["trip-edit"] = (el) => { const tr = byId(H.state(), "trip", el.dataset.id); if (tr) H.openPanel({ kind: "tripedit", draft: structuredClone(tr), wide: true }); return false; };
R.panels.tripedit = (ctx, p) => {
  const d = p.draft || {};
  const st = ctx.state;
  const ppl = list(st, "person").sort((a, b) => a.name.localeCompare(b.name));
  const isNew = !!d._new;
  const kits = [...DEFAULT_KITS, ...list(st, "travelkit")].filter((k) => k.type === "prep");
  return `<form class="tre hq-form" data-form="tripedit" data-kind="trip" data-id="${esc(d.id || "")}">
    <header><div><div class="eyebrow">Travel</div><h2>${isNew ? "Plan a trip" : `Edit ${esc(d.name)}`}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <label class="tre-name"><span class="sr-only">Trip name</span><input name="f.name" value="${esc(d.name || "")}" placeholder="Name it: Lisbon in May" required maxlength="200" data-focus></label>
    <div class="tre-g">
      <div>${dateRange({ start: d.start || "", end: d.end || "", names: ["f.start", "f.end"], label: "When", today: ctx.today })}</div>
      <div>
        <div class="kxf"><span class="kxf-l">Where</span>
          <div class="kx-chips">${(d.destinations || []).map((x) => `<label class="kx-chip"><input type="checkbox" name="dest-keep" value="${esc(JSON.stringify(x))}" checked><span>${icon("pin")}${esc(x.name)}${x.country && x.country !== x.name ? `, ${esc(x.country)}` : ""}</span></label>`).join("")}</div>
          <span class="kx-sv wide"><input name="dest-new" placeholder="${d.destinations?.length ? "Add another: Porto, Portugal" : "City, country — add several with ;"}" aria-label="Add a destination"></span></div>
        ${peoplePick({ name: "f.with", value: d.with || [], list: ppl, withMe: false, label: "Who's coming (besides you)", empty: "Add people on the People page to choose them here." })}
        ${segmented({ name: "f.status", value: d.status || "planned", label: "Status", options: Object.entries(TRIP_STATUS).map(([v, l]) => [v, l]) })}
      </div>
    </div>
    ${tiles({ name: "f.purpose", value: d.purpose || "", label: "What kind of trip", compact: true, options: PURPOSES.map(([v, l, ico]) => ({ v, label: l, ico })) })}
    <div class="tre-g3">
      <label class="kxf"><span class="kxf-l">Combined budget</span><span class="kx-sv"><input type="number" name="f.budget" value="${esc(d.budget ?? "")}" min="0" step="any" inputmode="decimal"><em>${esc(d.currency || "USD")}</em></span></label>
      <label class="kxf"><span class="kxf-l">Your budget</span><span class="kx-sv"><input type="number" name="f.budgetPersonal" value="${esc(d.budgetPersonal ?? "")}" min="0" step="any" inputmode="decimal"><em>${esc(d.currency || "USD")}</em></span></label>
      <label class="kxf"><span class="kxf-l">Trip currency</span><span class="kx-sv"><input name="f.currency" value="${esc(d.currency || "USD")}" maxlength="3" autocapitalize="characters"></span></label>
    </div>
    ${isNew ? `<div class="kxf"><span class="kxf-l">Start a preparation list from</span><div class="kx-chips">${kits.map((k) => `<label class="kx-chip"><input type="radio" name="kit" value="${esc(k.id)}"><span>${esc(k.name)}</span></label>`).join("")}<label class="kx-chip"><input type="radio" name="kit" value="" checked><span>Nothing for now</span></label></div></div>
      <label class="kx-tog"><input type="checkbox" role="switch" name="kitpack" checked><i></i><span><b>Add packing basics</b><small>Passport, chargers, toiletries… edit them after.</small></span></label>` : ""}
    ${more("Time zones, cover photo, tags and notes", `<div class="tre-g3">
      <label class="kxf"><span class="kxf-l">Home time zone</span><span class="kx-sv wide"><input name="f.homeTz" value="${esc(d.homeTz || Intl.DateTimeFormat().resolvedOptions().timeZone || "")}" list="tz-list2"></span></label>
      <label class="kxf"><span class="kxf-l">Destination time zone</span><span class="kx-sv wide"><input name="f.destTz" value="${esc(d.destTz || "")}" list="tz-list2" placeholder="Europe/Lisbon"></span></label>
      <label class="kxf"><span class="kxf-l">Cover photo link (https)</span><span class="kx-sv wide"><input type="url" name="f.cover" value="${esc(d.cover || "")}"></span><em class="kxf-h">For privacy, only images stored in Ash HQ itself are shown; an outside link keeps the trip's own colours.</em></label></div>
      <datalist id="tz-list2">${["America/Los_Angeles", "America/Denver", "America/Chicago", "America/New_York", "Europe/London", "Europe/Lisbon", "Europe/Paris", "Europe/Rome", "Asia/Tokyo", "Australia/Sydney", "UTC"].map((z) => `<option value="${z}">`).join("")}</datalist>
      <label class="kxf wide"><span class="kxf-l">Tags</span><span class="kx-sv wide"><input name="f.tags" value="${esc((d.tags || []).join(", "))}" placeholder="beach, food, anniversary"></span></label>
      <label class="kxf wide"><span class="kxf-l">Notes</span><textarea name="f.notes" rows="3">${esc(d.notes || "")}</textarea></label>`)}
    <footer>${!isNew ? `<button type="button" class="btn danger ghost" data-act="hq-del" data-kind="trip" data-id="${esc(d.id)}">Delete</button><button type="button" class="btn ghost" data-act="hq-archive" data-kind="trip" data-id="${esc(d.id)}">${d.archived ? "Unarchive" : "Archive"}</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">${isNew ? "Create trip" : "Save"}</button></footer>
  </form>`;
};
/** "Lisbon, Portugal; Porto" → [{ name, city, country }] */
export function parseDest(text) {
  return String(text || "").split(/[;\n]/).map((s) => s.trim()).filter(Boolean).map((s) => {
    const [a, ...rest] = s.split(",").map((x) => x.trim()).filter(Boolean);
    const country = rest.at(-1) || undefined;
    return { name: a, city: rest.length ? a : undefined, country };
  });
}
R.forms.tripedit = async (f) => {
  const p = H.panel(); if (!p) return;
  const { _new, ...base } = p.draft || {};
  const { readRecordForm } = await import("./kit.js");
  const raw = readRecordForm(f, base);
  raw.destinations = [...[...f.querySelectorAll('input[name="dest-keep"]:checked')].map((x) => { try { return JSON.parse(x.value); } catch { return null; } }).filter(Boolean), ...parseDest(f.elements["dest-new"]?.value)];
  raw.destination = raw.destinations.map((x) => x.name).join(", ") || raw.destination;
  if (raw.currency) raw.currency = String(raw.currency).toUpperCase();
  if (raw.start && raw.end && raw.end < raw.start) { H.toast("The trip can't end before it starts"); return; }
  if (_new) {
    const kitId = f.querySelector('input[name="kit"]:checked')?.value;
    const kit = [...DEFAULT_KITS, ...list(H.state(), "travelkit")].find((k) => k.id === kitId);
    if (kit) Object.assign(raw, { prep: [...(raw.prep || []), ...fromKit(kit, raw).prep] });
    if (f.elements.kitpack?.checked) Object.assign(raw, { packing: [...(raw.packing || []), ...fromKit(DEFAULT_KITS.find((k) => k.id === "kit_pack"), raw).packing] });
    raw.migratedAt = new Date().toISOString(); // nothing old to move
  }
  const rec = saveRecord("trip", raw);
  if (!rec) return;
  H.closePanel();
  if (_new) { location.hash = `#/trip?id=${encodeURIComponent(rec.id)}`; H.toast("Trip created. Add bookings next: they fill the itinerary."); }
  else H.toast("Saved");
};

/* ── nav count and quick action ── */
R.counts.tripnav = (ctx) => { const g = tripGroups(list(ctx.state, "trip"), ctx.today); return g.active.length ? "now" : g.upcoming.length || ""; };
R.quick.push({ id: "trip", label: "Plan a trip", icon: "travel", dept: "travel", act: "trip-new" });
