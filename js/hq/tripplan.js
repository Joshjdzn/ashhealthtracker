/* ──────────────────────────────────────────────────────────────────────────
   A trip's planning tabs (Sprint 07, milestones 6–11 and 14): the itinerary,
   money and splits, packing, preparation, places, documents, travellers and
   memories. Each one edits real records — the trip's own lists, shared
   expenses, peer payments, reservations — never a copy.
   ────────────────────────────────────────────────────────────────────────── */
import { PLACE_CATS, OCCASIONS } from "./places.js";
import { esc, icon, money, shortDate, plural, dateText, relDays, timeText, bar, dur, WD } from "./kit.js";
import { R, H, list, byId, saveRecord, patchRecord, isDemo } from "./registry.js";
import { hqOf, newId } from "./records.js";
import { itinerary, conflicts, packProgress, prepState, tripLength, packSuggestions, fromKit, DEFAULT_KITS, PACK_GROUPS, EXPENSE_CATS, catOfRes, RES_TYPES, resWindow, zoneGap, utcToZoned, zonedToUtc, legTimes } from "./travel.js";
import { tctx, resOf, costsOf, TAB, ring } from "./travelview.js";
import { resCard, personName, tripPeople } from "./resedit.js";
import { tiles, segmented, people as peoplePick, stepper, more, splitEditor, avatar, chips, rating, durationPick, timePick, priority, toggle } from "./ix.js";
import { addDays, daysBetween, parseKey } from "./recur.js";
import { toMinor, fromMinor, convert, fmt } from "./money.js";
import { matchTxns, buildIndex } from "./links.js";

const trip = (id) => byId(H.state(), "trip", id);
const tripOfEl = (el) => trip(el.closest("[data-trip]")?.dataset.trip || el.dataset.trip);
const patchList = (t, key, fn) => patchRecord("trip", t.id, { [key]: fn(t[key] || []) });
const KIND_ICON = { activity: "ticket", meal: "fork", transport: "route", rest: "moon", free: "sun", idea: "bulb", other: "dots" };

/* ══ itinerary ══════════════════════════════════════════════════════════ */
TAB.itinerary = (t, tr, ctx) => {
  const res = resOf(t, tr);
  const it = itinerary(tr, res);
  const cf = conflicts(tr, res, it);
  const flagged = new Set(cf.flatMap((c) => c.keys));
  const gap = tr.homeTz && tr.destTz ? zoneGap(tr.homeTz, tr.destTz, Date.parse(`${tr.start || t.today}T12:00:00Z`)) : null;
  const homeOf = (date, time, tz = tr.destTz) => {
    if (gap == null || !time || !tz || tz === tr.homeTz) return "";
    const ms = zonedToUtc(`${date}T${time}`, tz);
    const h = utcToZoned(ms, tr.homeTz);
    return h ? `${timeText(h.slice(11, 16))}${h.slice(0, 10) !== date ? (h.slice(0, 10) < date ? " (day before)" : " (next day)") : ""} home` : "";
  };
  if (!tr.start) return `<section class="card">${noDates(tr)}</section>`;
  const item = (x, d) => {
    const color = x.res ? RES_TYPES[x.res.type]?.color : null;
    const ico = x.res ? RES_TYPES[x.res.type]?.ico : KIND_ICON[x.plan?.kind] || "dots";
    const p = x.plan;
    const cls = [x.kind, p?.alt ? "alt" : "", p?.status === "skipped" ? "skip" : "", p?.status === "tentative" ? "tent" : "", flagged.has(x.key) ? "flag" : ""].filter(Boolean).join(" ");
    return `<li class="it-i ${cls}" style="${color ? `--ic:${color}` : ""}"${p ? ` draggable="true" data-plan="${esc(p.id)}"` : ""}>
      <span class="it-t">${x.time ? `<b>${esc(timeText(x.time))}</b>${x.end ? `<small>${esc(timeText(x.end))}${x.endDay ? " +1" : ""}</small>` : ""}` : x.kind === "stay" ? "" : `<small>Any time</small>`}</span>
      <span class="it-dot">${icon(ico)}</span>
      <span class="it-b">${p ? `<button type="button" class="it-n linkish" data-act="plan-edit" data-trip="${esc(tr.id)}" data-id="${esc(p.id)}">${esc(x.title)}</button>` : x.res ? `<button type="button" class="it-n linkish" data-act="res-edit" data-id="${esc(x.res.id)}">${esc(x.title)}</button>` : `<span class="it-n">${esc(x.title)}</span>`}
        <small>${[p?.alt ? "Alternative" : "", p?.status === "tentative" ? "Tentative" : "", p?.status === "skipped" ? "Skipped" : "", p?.location || x.res?.location || x.res?.venue || "", p?.cost ? `~${money(p.cost, p.currency || tr.currency || t.cur)}` : "", x.time ? homeOf(d.date, x.time, x.seg?.depTz || (x.sub === "checkout" || x.sub === "return" ? x.res?.endTz : x.res?.startTz) || x.plan?.tz || tr.destTz) : "", x.seg && legTimes(x.seg).minutes != null ? dur(legTimes(x.seg).minutes) : ""].filter(Boolean).map(esc).join(" · ")}</small></span>
      ${p ? `<span class="it-x"><select data-act-change="plan-move" data-trip="${esc(tr.id)}" data-id="${esc(p.id)}" aria-label="Move ${esc(p.title)} to another day"><option value="">Move…</option>${it.days.map((dd) => `<option value="${dd.date}"${dd.date === p.date ? " disabled" : ""}>Day ${dd.n} · ${shortDate(dd.date)}</option>`).join("")}<option value="none">Back to ideas</option></select></span>` : ""}
    </li>`;
  };
  return `<div class="it" data-trip="${esc(tr.id)}">
    <div class="it-top"><p class="hint small">${plural(it.days.length, "day")}${gap != null ? ` · ${esc(tr.destTz.split("/").pop().replace(/_/g, " "))} is ${gap === 0 ? "on home time" : `${Math.abs(gap / 60)}h ${gap > 0 ? "ahead of" : "behind"} home`}` : " · add both time zones in the trip's details to see home times"}. Drag a plan to another day, or use its Move menu.</p>
      <button type="button" class="btn sm" data-act="it-cal" data-trip="${esc(tr.id)}">${icon("calendar")}<span>Add to calendar…</span></button></div>
    ${cf.length ? `<ul class="tw-cf">${cf.map((c) => `<li>${icon("alert")}<span>${esc(c.text)}${c.date ? ` <em>${esc(shortDate(c.date))}</em>` : ""}</span></li>`).join("")}</ul>` : ""}
    <div class="it-days">${it.days.map((d) => `<section class="it-day${d.date === t.today ? " today" : ""}" data-day="${d.date}">
      <header><b>Day ${d.n}</b><span>${esc(WD[parseKey(d.date).getDay()])} ${esc(shortDate(d.date))}</span>${d.date === t.today ? `<em>Today</em>` : ""}</header>
      <ul class="it-list">${d.items.map((x) => item(x, d)).join("") || `<li class="it-empty">Free day</li>`}</ul>
      <form class="it-add" data-form="plan-add" data-trip="${esc(tr.id)}" data-date="${d.date}"><input name="time" type="time" aria-label="Time"><input name="title" placeholder="Add a plan" maxlength="300" aria-label="Plan for day ${d.n}"><button class="btn xs" aria-label="Add">${icon("plus")}</button></form>
    </section>`).join("")}</div>
    <section class="card it-ideas" data-day="">
      <div class="cardhead"><h2 data-ico="bulb">Ideas, not on a day yet</h2></div>
      <ul class="it-list">${it.ideas.map((p) => `<li class="it-i plan idea" draggable="true" data-plan="${esc(p.id)}"><span class="it-dot">${icon(KIND_ICON[p.kind] || "bulb")}</span><span class="it-b"><button type="button" class="it-n linkish" data-act="plan-edit" data-trip="${esc(tr.id)}" data-id="${esc(p.id)}">${esc(p.title)}</button>${p.location ? `<small>${esc(p.location)}</small>` : ""}</span><span class="it-x"><select data-act-change="plan-move" data-trip="${esc(tr.id)}" data-id="${esc(p.id)}" aria-label="Put ${esc(p.title)} on a day"><option value="">Put on a day…</option>${it.days.map((dd) => `<option value="${dd.date}">Day ${dd.n} · ${shortDate(dd.date)}</option>`).join("")}</select></span></li>`).join("") || `<li class="it-empty">Drop plans here to keep them for later.</li>`}</ul>
      <form class="it-add" data-form="plan-add" data-trip="${esc(tr.id)}" data-date=""><input name="title" placeholder="Something you might do" maxlength="300" aria-label="New idea"><button class="btn xs" aria-label="Add">${icon("plus")}</button></form>
    </section>
    ${it.outside.length ? `<p class="hint small">${plural(it.outside.length, "booking")} outside the trip's dates: ${it.outside.map((x) => esc(`${x.title} (${shortDate(x.date)})`)).join(", ")}.</p>` : ""}
  </div>`;
};
const noDates = (tr) => `<div class="hq-empty">${icon("calendar", "ei")}<div><b>Add the trip's dates</b><p>The itinerary makes a day for each date. Bookings land on their days by themselves.</p><div class="ea"><button type="button" class="btn primary" data-act="trip-edit" data-id="${esc(tr.id)}">Set dates</button></div></div></div>`;
R.forms["plan-add"] = (f) => {
  const t = trip(f.dataset.trip), title = f.elements.title.value.trim();
  if (!t || !title) return;
  patchList(t, "itinerary", (l) => [...l, { id: newId("it"), date: f.dataset.date || undefined, time: f.elements.time?.value || undefined, title, kind: f.dataset.date ? "activity" : "idea", status: "planned" }]);
};
function movePlan(t, id, date) {
  patchList(t, "itinerary", (l) => l.map((p) => (p.id === id ? { ...p, date: date || undefined, kind: !date ? "idea" : p.kind === "idea" ? "activity" : p.kind } : p)));
  H.toast(date ? `Moved to ${shortDate(date)}` : "Back with the ideas");
}
R.acts["plan-move"] = (el) => { const t = trip(el.dataset.trip); if (t && el.value) movePlan(t, el.dataset.id, el.value === "none" ? "" : el.value); return false; };
// drag a plan between days (pointer or touch); the Move menu is the keyboard and screen-reader way
if (typeof document !== "undefined") {
  let dragId = null;
  document.addEventListener("dragstart", (e) => { const li = e.target.closest?.("[data-plan]"); if (!li) return; dragId = li.dataset.plan; e.dataTransfer.effectAllowed = "move"; li.classList.add("dragging"); });
  document.addEventListener("dragend", (e) => { e.target.closest?.("[data-plan]")?.classList.remove("dragging"); document.querySelectorAll(".it-day.over, .it-ideas.over").forEach((x) => x.classList.remove("over")); });
  document.addEventListener("dragover", (e) => { const d = e.target.closest?.(".it-day, .it-ideas"); if (d && dragId) { e.preventDefault(); d.classList.add("over"); } });
  document.addEventListener("dragleave", (e) => { const d = e.target.closest?.(".it-day, .it-ideas"); if (d && !d.contains(e.relatedTarget)) d.classList.remove("over"); });
  document.addEventListener("drop", (e) => {
    const d = e.target.closest?.(".it-day, .it-ideas");
    if (!d || !dragId) return;
    e.preventDefault();
    const t = trip(d.closest("[data-trip]")?.dataset.trip);
    if (t) movePlan(t, dragId, d.dataset.day || "");
    dragId = null;
  });
}
/* the plan editor */
R.acts["plan-edit"] = (el) => { const t = trip(el.dataset.trip); const p = (t?.itinerary || []).find((x) => x.id === el.dataset.id); if (p) H.openPanel({ kind: "planedit", trip: t.id, draft: { ...p } }); return false; };
R.panels.planedit = (ctx, p) => {
  const t = trip(p.trip), d = p.draft || {};
  const dur0 = d.time && d.end ? (Number(d.end.slice(0, 2)) * 60 + Number(d.end.slice(3)) - Number(d.time.slice(0, 2)) * 60 - Number(d.time.slice(3))) : d.dur || 60;
  const days = t?.start ? itinerary(t, []).days : [];
  return `<form class="rse" data-form="planedit" data-trip="${esc(p.trip)}" data-id="${esc(d.id)}">
    <header class="rse-h"><div><div class="eyebrow">${esc(t?.name || "")}</div><h2>${esc(d.title || "Plan")}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <label class="kxf"><span class="kxf-l">What</span><span class="kx-sv wide"><input name="title" value="${esc(d.title || "")}" required maxlength="300" data-focus></span></label>
    ${tiles({ name: "kind", value: d.kind || "activity", compact: true, label: "Kind", options: Object.entries({ activity: "Activity", meal: "Meal", transport: "Getting around", rest: "Rest", free: "Free time", idea: "Idea" }).map(([v, l]) => ({ v, label: l, ico: KIND_ICON[v] })) })}
    <div class="kxf"><span class="kxf-l">Day</span><div class="kx-chips">${days.map((dd) => `<label class="kx-chip"><input type="radio" name="date" value="${dd.date}"${dd.date === d.date ? " checked" : ""}><span>Day ${dd.n} · ${shortDate(dd.date)}</span></label>`).join("")}<label class="kx-chip"><input type="radio" name="date" value=""${!d.date ? " checked" : ""}><span>Not on a day</span></label></div></div>
    ${timePick({ name: "time", value: d.time || "", label: "Starts", presets: [["08:00", "8 AM"], ["10:00", "10 AM"], ["12:30", "12:30"], ["15:00", "3 PM"], ["19:00", "7 PM"], ["20:30", "8:30 PM"]] })}
    ${durationPick({ name: "dur", value: dur0 > 0 ? dur0 : 60, label: "How long", presets: [30, 60, 90, 120, 180, 240, 480] })}
    ${segmented({ name: "status", value: d.status || "planned", label: "Status", options: [["planned", "Planned"], ["tentative", "Tentative"], ["confirmed", "Confirmed"], ["done", "Done"], ["skipped", "Skipped"]] })}
    ${more("Place, cost and notes", `<div class="rse-g"><label class="kxf"><span class="kxf-l">Where</span><span class="kx-sv wide"><input name="location" value="${esc(d.location || "")}"></span></label>
      <label class="kxf"><span class="kxf-l">Estimated cost</span><span class="kx-sv"><input type="number" step="any" min="0" name="cost" value="${esc(d.cost ?? "")}" inputmode="decimal"><em>${esc(d.currency || t?.currency || "USD")}</em></span></label></div>
      ${toggle({ name: "alt", checked: !!d.alt, label: "An alternative", hint: "Kept as a backup: it never counts as a clash." })}
      ${priority({ name: "priority", value: d.priority || "normal" })}
      <label class="kxf wide"><span class="kxf-l">Notes</span><textarea name="notes" rows="2">${esc(d.notes || "")}</textarea></label>`)}
    <footer class="rse-f"><button type="button" class="btn danger ghost" data-act="plan-del" data-trip="${esc(p.trip)}" data-id="${esc(d.id)}">Delete</button><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></footer>
  </form>`;
};
R.forms.planedit = (f) => {
  const t = trip(f.dataset.trip); if (!t) return;
  const v = (n) => f.elements[n]?.value;
  const on = (n) => f.querySelector(`input[name="${n}"]:checked`)?.value;
  const time = v("time") || undefined, m = Number(v("dur")) || undefined;
  const end = time && m ? (() => { const x = Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + m; return x < 1440 ? `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}` : undefined; })() : undefined;
  patchList(t, "itinerary", (l) => l.map((p) => (p.id === f.dataset.id ? { ...p, title: v("title").trim() || p.title, kind: on("kind") || p.kind, date: on("date") || undefined, time, end, dur: m, status: on("status") || p.status, location: v("location") || undefined, cost: v("cost") === "" ? undefined : Number(v("cost")), alt: f.elements.alt?.checked || undefined, priority: on("priority") || undefined, notes: v("notes") || undefined } : p)));
  H.closePanel(); H.toast("Saved");
};
R.acts["plan-del"] = (el) => {
  const t = trip(el.dataset.trip); if (!t) return false;
  const old = t.itinerary;
  patchList(t, "itinerary", (l) => l.filter((p) => p.id !== el.dataset.id));
  H.closePanel(); H.toast("Removed", { label: "Undo", run: () => patchRecord("trip", t.id, { itinerary: old }) });
  return false;
};
/* adding itinerary entries to the calendar: a preview first, nothing twice */
R.acts["it-cal"] = (el) => {
  const t = trip(el.dataset.trip); if (!t) return false;
  const st = H.state();
  const it = itinerary(t, list(st, "reservation").filter((r) => r.tripId === t.id));
  const have = new Set(list(st, "event").flatMap((e) => (e.links || []).filter((l) => l.k === "trip" && l.id === t.id).map((l) => l.rel)));
  const rows = it.days.flatMap((d) => d.items.filter((x) => x.kind !== "stay" && x.time).map((x) => ({ key: x.key, date: d.date, time: x.time, end: x.end && !x.endDay ? x.end : null, title: x.title, done: have.has(`it:${x.key}`) })));
  H.openPanel({ kind: "itcal", trip: t.id, rows });
  return false;
};
R.panels.itcal = (ctx, p) => {
  const t = trip(p.trip);
  return `<form class="rse" data-form="itcal" data-trip="${esc(p.trip)}">
    <header class="rse-h"><div><div class="eyebrow">${esc(t?.name || "")}</div><h2>Add to your calendar</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <p class="hint">These become events on Ash HQ's calendar, in the destination's local time${t?.destTz ? ` (${esc(t.destTz)})` : ""}. Nothing is sent to Google or any other calendar from here, and anything already added isn't added again.</p>
    ${p.rows.length ? `<div class="itc-list">${p.rows.map((r) => `<label class="dlp-row"><input type="checkbox" name="k" value="${esc(r.key)}"${r.done ? " disabled" : " checked"}><span><b>${esc(r.title)}</b><small>${esc(dateText(r.date, ctx.today, { long: true }))} · ${esc(timeText(r.time))}${r.end ? `–${esc(timeText(r.end))}` : ""}${r.done ? " · already on your calendar" : ""}</small></span></label>`).join("")}</div>` : `<p class="hint">Nothing on the itinerary has a time yet.</p>`}
    <footer class="rse-f"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary"${p.rows.some((r) => !r.done) ? "" : " disabled"}>Add selected</button></footer>
  </form>`;
};
R.forms.itcal = (f) => {
  const p = H.panel(), t = trip(f.dataset.trip); if (!p || !t) return;
  const keys = new Set([...f.querySelectorAll('input[name="k"]:checked')].map((x) => x.value));
  let n = 0;
  for (const r of p.rows) if (keys.has(r.key) && !r.done) { saveRecord("event", { title: r.title, start: r.date, startTime: r.time, endTime: r.end || undefined, tz: t.destTz || undefined, category: "Travel", links: [{ k: "trip", id: t.id, rel: `it:${r.key}` }] }, { silent: true, quiet: true }); n++; }
  H.closePanel(); H.render(); H.toast(`${plural(n, "event")} added to your calendar`);
};

/* ══ money ══════════════════════════════════════════════════════════════ */
/** Every cost line for a trip: its shared expenses and its reservations, with converted amounts. */
function costLines(t, tr) {
  const cur = tr.currency || t.cur;
  const rates = { ...t.rates, __base: t.cur };
  const exps = t.expenses.filter((e) => e.tripId === tr.id);
  const covered = new Set(exps.map((e) => e.reservationId).filter(Boolean));
  const line = (x, kind) => {
    const amt = x.actual ?? x.estimate;
    const c = amt == null ? { amount: null, missing: true } : convert(amt, x.currency || cur, cur, rates, { actual: x.actualBase });
    return { kind, rec: x, id: x.id, title: x.title || x.name, cat: kind === "res" ? catOfRes(x.type) : x.category || "Miscellaneous", date: kind === "res" ? (resWindow(x).start || "").slice(0, 10) : x.date, est: x.actual == null, amount: c.amount, orig: amt, cur: x.currency || cur, missing: c.missing, cancelled: x.status === "cancelled", paidBy: x.paidBy || "me", matched: (x.txnIds || []).length > 0 };
  };
  return [...exps.map((e) => line(e, "exp")), ...resOf(t, tr).filter((r) => !covered.has(r.id) && (r.estimate != null || r.actual != null)).map((r) => line(r, "res"))];
}
TAB.expenses = (t, tr, ctx) => {
  const m = costsOf(t, tr), cur = m.currency;
  const lines = costLines(t, tr).filter((l) => !l.cancelled);
  const f = ctx.params?.cat || "";
  const shown = lines.filter((l) => !f || l.cat === f).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const len = tripLength(tr);
  const cats = Object.entries(m.byCategory).sort((a, b) => b[1] - a[1]);
  const maxCat = Math.max(1, ...cats.map(([, v]) => v));
  const estVsAct = (() => { let e = 0, a = 0; for (const l of lines) if (!l.missing) { if (l.est) e += toMinor(l.amount, cur); else a += toMinor(l.amount, cur); } return { e: fromMinor(e, cur), a: fromMinor(a, cur) }; })();
  const byDay = {};
  for (const l of lines) if (!l.missing && !l.est && l.date) byDay[l.date] = (byDay[l.date] || 0) + l.amount;
  const days = Object.keys(byDay).sort();
  const maxDay = Math.max(1, ...Object.values(byDay));
  const owed = Object.entries(m.owedToMe), owe = Object.entries(m.iOwe);
  const settlements = t.peers.filter((p) => p.tripId === tr.id).sort((a, b) => b.date.localeCompare(a.date));
  const unmatched = lines.filter((l) => !l.est && !l.matched && l.paidBy === "me" && l.amount != null);
  const taken = new Set(t.reservations.flatMap((r) => r.txnIds || []).concat(t.expenses.flatMap((e) => e.txnIds || [])));
  const sugg = unmatched.map((l) => ({ l, best: matchTxns(null, t.txns, { amount: l.amount, currency: cur, date: l.date || tr.start, name: l.title, window: 45, tolerancePct: l.cur !== cur ? 4 : 0, taken })[0] })).filter((x) => x.best).slice(0, 5);
  const kpi = (l, v, s = "", cls = "") => `<div class="tw-kpi ${cls}"><span>${esc(l)}</span><b>${v}</b>${s ? `<em>${s}</em>` : ""}</div>`;
  const acc = tr.budget && !m.hasEstimates && !m.missingRate.length && m.total != null ? Math.round((m.total / tr.budget) * 100) : null;
  return `<div class="tm" data-trip="${esc(tr.id)}">
    <section class="card"><div class="cardhead"><h2 data-ico="coins">Where the money stands</h2><span class="tm-acts"><button type="button" class="btn sm primary" data-act="exp-new" data-trip="${esc(tr.id)}">${icon("plus")}<span>Add expense</span></button><button type="button" class="btn sm" data-act="peer-new" data-trip="${esc(tr.id)}">${icon("handshake")}<span>Record a repayment</span></button></span></div>
      <div class="tw-kpis k4">
        ${kpi("Combined cost", money(m.total, cur), m.hasEstimates ? `${money(m.totalEstimated, cur)} of it estimated` : "all recorded", m.hasEstimates ? "is-est" : "")}
        ${kpi("Your share", money(m.mine, cur), tr.budgetPersonal ? `budget ${money(tr.budgetPersonal, cur, { cents: false })}` : "")}
        ${kpi("Paid upfront by you", money(m.upfront, cur))}
        ${kpi("Average a day", m.perDay != null ? money(m.perDay, cur) : "—", len.days ? `over ${plural(len.days, "day")}` : "")}
        ${kpi("Still to pay", money(m.outstanding, cur), "bookings not paid yet")}
        ${kpi("Owed to you", money(m.owedToMeTotal, cur), "", m.owedToMeTotal ? "pos" : "")}
        ${kpi("You owe", money(m.iOweTotal, cur), "", m.iOweTotal ? "neg" : "")}
        ${kpi("Budget accuracy", acc != null ? `${acc}%` : "—", acc != null ? "of the combined budget, all costs recorded" : "shown once every cost is actual")}
      </div>
      ${tr.budget ? `<div class="tw-budget"><span>Combined ${money(tr.budget, cur, { cents: false })}</span>${bar(m.total / tr.budget, "Combined budget used", m.total > tr.budget ? "over" : "")}<em>${m.remaining.combined >= 0 ? `${money(m.remaining.combined, cur)} left` : `${money(-m.remaining.combined, cur)} over`}</em></div>` : ""}
      ${tr.budgetPersonal ? `<div class="tw-budget"><span>Yours ${money(tr.budgetPersonal, cur, { cents: false })}</span>${bar(m.mine / tr.budgetPersonal, "Personal budget used", m.mine > tr.budgetPersonal ? "over" : "")}<em>${m.remaining.personal >= 0 ? `${money(m.remaining.personal, cur)} left` : `${money(-m.remaining.personal, cur)} over`}</em></div>` : ""}
      ${m.missingRate.length ? `<p class="hint small">${icon("alert")} ${plural(m.missingRate.length, "cost")} in another currency ${m.missingRate.length === 1 ? "isn't" : "aren't"} in these totals until there's an exchange rate (Wealth → settings). Nothing is guessed.</p>` : ""}
    </section>
    <div class="tw-cols">
      ${section2("By category", cats.length ? `<ul class="tm-cats">${cats.map(([k, v]) => `<li><button type="button" class="tm-cat${f === k ? " on" : ""}" data-act="exp-cat" data-v="${esc(f === k ? "" : k)}" title="${esc(`${k}: ${fmt(v, cur)}`)}"><span>${esc(k)}</span><i style="--w:${(v / maxCat) * 100}%" data-fill></i><b>${money(v, cur, { cents: false })}</b></button></li>`).join("")}</ul>` : `<p class="hint small">No costs yet.</p>`, "pie")}
      ${section2("Estimated and actual", `<div class="tm-ea">
        <div class="tm-stack" role="img" aria-label="${esc(`Actual ${fmt(estVsAct.a, cur)}, estimated ${fmt(estVsAct.e, cur)}`)}"><i class="a" style="--w:${(estVsAct.a / Math.max(1, estVsAct.a + estVsAct.e)) * 100}%"></i><i class="e" style="--w:${(estVsAct.e / Math.max(1, estVsAct.a + estVsAct.e)) * 100}%"></i></div>
        <div class="tm-leg"><span><i class="a"></i>Recorded ${money(estVsAct.a, cur)}</span><span><i class="e"></i>Estimated ${money(estVsAct.e, cur)}</span></div>
        <div class="tm-stack" role="img" aria-label="${esc(`Your share ${fmt(m.mine, cur)} of ${fmt(m.total, cur)}`)}"><i class="me" style="--w:${(m.mine / Math.max(1, m.total)) * 100}%"></i><i class="oth" style="--w:${((m.total - m.mine) / Math.max(1, m.total)) * 100}%"></i></div>
        <div class="tm-leg"><span><i class="me"></i>Your share ${money(m.mine, cur)}</span><span><i class="oth"></i>Others ${money(m.total - m.mine, cur)}</span></div>
        ${days.length ? `<div class="tm-days" role="img" aria-label="Recorded spending by day">${days.map((dd) => `<span title="${esc(`${shortDate(dd)}: ${fmt(byDay[dd], cur)}`)}"><i style="--h:${(byDay[dd] / maxDay) * 100}%" data-fill></i><small>${esc(shortDate(dd))}</small></span>`).join("")}</div>` : ""}
      </div>`, "trend")}
    </div>
    <div class="tw-cols">
      ${section2("Who owes whom", `${owed.length || owe.length ? `<ul class="tm-bal">${owed.map(([id, v]) => `<li>${avatar({ id, name: personName(t.st, id) }, "sm")}<span><b>${esc(personName(t.st, id))}</b><small>owes you</small></span><em class="pos">${money(v, cur)}</em><button type="button" class="btn xs" data-act="peer-new" data-trip="${esc(tr.id)}" data-person="${esc(id)}" data-amount="${v}" data-dir="received">Record repayment</button></li>`).join("")}${owe.map(([id, v]) => `<li>${avatar({ id, name: personName(t.st, id) }, "sm")}<span><b>${esc(personName(t.st, id))}</b><small>you owe</small></span><em class="neg">${money(v, cur)}</em><button type="button" class="btn xs" data-act="peer-new" data-trip="${esc(tr.id)}" data-person="${esc(id)}" data-amount="${v}" data-dir="sent">Record payment</button></li>`).join("")}</ul>` : `<p class="hint small">All square.</p>`}
        ${settlements.length ? `<h3 class="sub-h">Repayments</h3><ul class="hq-list">${settlements.map((p) => `<li><button type="button" class="hq-row" data-act="hq-edit" data-kind="peer" data-id="${esc(p.id)}"><span class="rt"><b>${esc(p.dir === "received" ? `${personName(t.st, p.person)} paid you` : `You paid ${personName(t.st, p.person)}`)} ${money(p.amount, p.currency || cur)}</b><span>${esc([shortDate(p.date), p.platform, p.status !== "completed" ? p.status : "", p.txnId ? "matched to a bank transaction" : ""].filter(Boolean).join(" · "))}</span></span></button></li>`).join("")}</ul>` : ""}`, "handshake")}
      ${section2("Match bank transactions", sugg.length ? `<ul class="tm-match">${sugg.map(({ l, best }) => { const tx = t.txns.find((x) => x.id === best.id); return `<li><span><b>${esc(l.title)}</b><small>${money(l.amount, cur)} · ${esc(best.why.join(", "))}</small></span>${icon("swap")}<span><b>${esc(tx?.merchant || "Transaction")}</b><small>${esc(shortDate(tx?.date))} · ${money(tx?.amount, cur)}</small></span><button type="button" class="btn xs" data-act="exp-match" data-kind="${l.kind === "res" ? "reservation" : "expense"}" data-id="${esc(l.id)}" data-txn="${esc(best.id)}" data-trip="${esc(tr.id)}">Link</button></li>`; }).join("")}</ul>` : `<p class="hint small">${unmatched.length ? "No likely bank transactions for unlinked costs yet. Import or sync transactions in Wealth." : "Every recorded cost you paid is linked to a transaction, or there's nothing to link."}</p>`, "swap")}
    </div>
    ${section2(`Costs${f ? ` · ${f}` : ""}`, shown.length ? `<form class="tm-bulk" data-form="exp-bulk" data-trip="${esc(tr.id)}">
      <ul class="tm-lines">${shown.map((l) => `<li class="${l.est ? "is-est" : ""}${l.missing ? " miss" : ""}">${l.kind === "exp" ? `<input type="checkbox" name="sel" value="${esc(l.id)}" aria-label="Select ${esc(l.title)}">` : `<span class="tm-res" title="From a booking">${icon(RES_TYPES[l.rec.type]?.ico || "ticket")}</span>`}
        <button type="button" class="tm-l linkish" data-act="${l.kind === "res" ? "res-edit" : "exp-edit"}" data-id="${esc(l.id)}"><b>${esc(l.title)}</b><small>${esc([l.cat, l.date ? shortDate(l.date) : "", l.paidBy === "me" ? "you paid" : `${personName(t.st, l.paidBy)} paid`, l.matched ? "matched" : ""].filter(Boolean).join(" · "))}</small></button>
        <span class="tm-a">${l.missing ? `<b>${money(l.orig, l.cur)}</b><small>no rate</small>` : `<b>${l.est ? "~" : ""}${money(l.amount, cur)}</b>${l.cur !== cur ? `<small>${money(l.orig, l.cur)}</small>` : l.est ? "<small>estimate</small>" : ""}`}</span>
        ${l.kind === "exp" ? `<button type="button" class="btn xs ghost" data-act="exp-dup" data-id="${esc(l.id)}" title="Duplicate" aria-label="Duplicate ${esc(l.title)}">${icon("copy")}</button>` : ""}</li>`).join("")}</ul>
      <div class="tm-bulkbar"><span class="hint small">Select expenses to change their category together:</span><select name="cat" aria-label="Category">${EXPENSE_CATS.map((c) => `<option>${esc(c)}</option>`).join("")}</select><button class="btn sm">Apply to selected</button></div>
    </form>` : `<p class="hint small">${f ? "Nothing in this category." : "No costs yet. Bookings with a price appear here on their own."}</p>`, "receipt")}
  </div>`;
};
const section2 = (title, body, ico) => `<section class="card hq-sec"><div class="cardhead"><h2 data-ico="${ico}">${esc(title)}</h2></div>${body}</section>`;
R.acts["exp-cat"] = (el) => { const p = { ...(H.ctx().params || {}) }; p.cat = el.dataset.v; H.setRouteParams(p); return false; };
R.forms["exp-bulk"] = (f) => {
  const ids = [...f.querySelectorAll('input[name="sel"]:checked')].map((x) => x.value);
  if (!ids.length) { H.toast("Tick the expenses to change first"); return; }
  const cat = f.elements.cat.value;
  for (const id of ids) { const e = byId(H.state(), "expense", id); if (e) saveRecord("expense", { ...e, category: cat }, { silent: true, quiet: true }); }
  H.render(); H.toast(`${plural(ids.length, "expense")} moved to ${cat}`);
};
R.acts["exp-match"] = (el) => {
  const kind = el.dataset.kind, rec = byId(H.state(), kind, el.dataset.id), tx = byId(H.state(), "txn", el.dataset.txn);
  if (!rec || !tx) return false;
  saveRecord(kind, { ...rec, txnIds: [...new Set([...(rec.txnIds || []), tx.id])] }, { silent: true, by: "match" });
  if (!tx.tripId) saveRecord("txn", { ...tx, tripId: el.dataset.trip }, { silent: true, quiet: true, by: "match" });
  H.toast("Linked: the transaction and the cost are now one record each, pointing at each other");
  return false;
};
/* the expense editor */
R.acts["exp-new"] = (el) => { const t = trip(el.dataset.trip); openExp({ tripId: t?.id, currency: t?.currency, date: H.ctx().today }); return false; };
R.acts["exp-edit"] = (el) => { const e = byId(H.state(), "expense", el.dataset.id); if (e) openExp(e); return false; };
R.acts["exp-dup"] = (el) => { const e = byId(H.state(), "expense", el.dataset.id); if (e) { const { id, createdAt, updatedAt, hist, txnIds, ...rest } = e; openExp({ ...rest, title: `${e.title} (copy)` }); } return false; };
export function openExp(d = {}) {
  const st = H.state(), t = byId(st, "trip", d.tripId);
  const ppl = t ? tripPeople(st, t) : [{ id: "me", name: "Me" }, ...list(st, "person")];
  H.openPanel({ kind: "expedit", draft: { _new: !d.id, paidBy: "me", paid: "paid", currency: t?.currency || hqOf(st).wealth.currency, split: { mode: ppl.length > 1 ? "equal" : "payer", among: ppl.map((p) => p.id) }, category: "Food and drinks", ...structuredClone(d) }, wide: true });
}
R.panels.expedit = (ctx, p) => {
  const d = p.draft, st = ctx.state, t = byId(st, "trip", d.tripId);
  const ppl = t ? tripPeople(st, t) : [{ id: "me", name: "Me" }, ...list(st, "person").map((x) => ({ id: x.id, name: x.name }))];
  const cats = t ? EXPENSE_CATS : hqOf(st).wealth.spend;
  const catIco = { Flights: "plane", Accommodation: "bed", "Public transport": "train", "Rental car": "car", "Rides and transfers": "car", Fuel: "bolt", Parking: "pin", "Food and drinks": "fork", Activities: "ticket", Shopping: "bag", Tickets: "ticket", Insurance: "shield", "Travel fees": "receipt", Miscellaneous: "dots" };
  const res = t ? list(st, "reservation").filter((r) => r.tripId === t.id) : [];
  return `<form class="rse" data-form="expedit" data-kind="expense" data-id="${esc(d.id || "")}">
    <header class="rse-h"><div><div class="eyebrow">${esc(t?.name || "Shared expense")}</div><h2>${d._new ? "New expense" : esc(d.title)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="exp-amt"><label><span class="sr-only">Amount (the estimate while it's planned)</span><input type="number" name="amt" value="${esc(((d.paid || "paid") === "planned" ? d.estimate ?? d.actual : d.actual) ?? "")}" step="any" min="0" inputmode="decimal" placeholder="0.00" data-focus></label><input name="f.currency" value="${esc(d.currency || "USD")}" maxlength="3" aria-label="Currency" autocapitalize="characters"></div>
    <label class="kxf"><span class="kxf-l">What for</span><span class="kx-sv wide"><input name="f.title" value="${esc(d.title || "")}" required maxlength="200" placeholder="Dinner at the market"></span></label>
    ${tiles({ name: "f.category", value: d.category, compact: true, label: "Category", options: cats.map((c) => ({ v: c, label: c, ico: catIco[c] || "tag" })) })}
    <div class="rse-g exp-dp"><label class="kxf"><span class="kxf-l">Date</span><span class="kx-sv"><input type="date" name="f.date" value="${esc(d.date || "")}"></span></label>
      ${segmented({ name: "f.paid", value: d.paid || "paid", label: "Payment", options: [["paid", "Paid"], ["due", "Still to pay"], ["planned", "Planned (estimate)"]] })}</div>
    ${splitEditor({ name: "f.split", split: d.split, people: ppl, currency: d.currency || "USD", totalFrom: "amt", payerName: "f.paidBy", paidBy: d.paidBy || "me", label: "Who paid and who it's for" })}
    ${more("Estimate, links and notes", `<div class="rse-g"><label class="kxf"><span class="kxf-l">Estimate (before you know the real cost)</span><span class="kx-sv"><input type="number" step="any" min="0" name="f.estimate" value="${esc(d.estimate ?? "")}" inputmode="decimal"></span></label>
      <label class="kxf"><span class="kxf-l">Charged to your card in ${esc(hqOf(st).wealth.currency)}</span><span class="kx-sv"><input type="number" step="any" min="0" name="f.actualBase" value="${esc(d.actualBase ?? "")}" inputmode="decimal"></span></label>
      ${res.length ? `<label class="kxf"><span class="kxf-l">For a booking</span><span class="kx-sv wide"><select name="f.reservationId"><option value="">None</option>${res.map((r) => `<option value="${esc(r.id)}"${r.id === d.reservationId ? " selected" : ""}>${esc(r.name)}</option>`).join("")}</select></span></label>` : ""}
      ${t?.itinerary?.length ? `<label class="kxf"><span class="kxf-l">For a plan</span><span class="kx-sv wide"><select name="f.activityId"><option value="">None</option>${t.itinerary.map((x) => `<option value="${esc(x.id)}"${x.id === d.activityId ? " selected" : ""}>${esc(x.title)}</option>`).join("")}</select></span></label>` : ""}</div>
      <label class="kxf wide"><span class="kxf-l">Notes</span><textarea name="f.notes" rows="2">${esc(d.notes || "")}</textarea></label>
      <p class="hint small">If a booking already has this cost, link it here instead of entering it twice: the trip counts it once.</p>`)}
    <footer class="rse-f">${!d._new ? `<button type="button" class="btn danger ghost" data-act="hq-del" data-kind="expense" data-id="${esc(d.id)}">Delete</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button class="btn primary">${d._new ? "Add expense" : "Save"}</button></footer>
  </form>`;
};
R.forms.expedit = async (f) => {
  const p = H.panel(); if (!p) return;
  const { readRecordForm } = await import("./kit.js");
  const { _new, ...base } = p.draft;
  const raw = readRecordForm(f, base);
  if (raw.currency) raw.currency = String(raw.currency).toUpperCase();
  // The big amount is the real cost, or the estimate while the expense is only planned (then nothing's been spent yet).
  const typed = String(f.elements.amt?.value ?? "").trim();
  const amt = typed === "" ? undefined : Number(typed);
  if (amt != null && !(amt >= 0)) { H.toast("The amount needs to be a number"); return; }
  if (raw.paid === "planned") { if (amt != null) raw.estimate = amt; raw.actual = undefined; }
  else raw.actual = amt;
  if (raw.actual == null && raw.estimate == null) { H.toast("Add the amount (or an estimate)"); return; }
  if (raw.split?.mode === "payer") raw.split = { mode: "payer", among: [raw.paidBy || "me"] };
  const { shares } = await import("./money.js");
  const chk = shares(raw.actual ?? raw.estimate, raw.currency, { ...raw.split, payer: raw.paidBy });
  if (!chk.ok) { H.toast(chk.why || "The split doesn't add up"); return; }
  const rec = saveRecord("expense", raw);
  if (rec) { H.closePanel(); H.toast(_new ? "Expense added" : "Saved"); }
};
/* recording a repayment (a peer payment): the same record Wealth's Shared expenses reads */
R.acts["peer-new"] = (el) => {
  const st = H.state(), t = trip(el.dataset.trip);
  H.openPanel({ kind: "peeredit", draft: { _new: true, tripId: t?.id, person: el.dataset.person || (t?.with || [])[0], dir: el.dataset.dir || "received", amount: el.dataset.amount ? Number(el.dataset.amount) : undefined, currency: t?.currency || hqOf(st).wealth.currency, platform: "venmo", purpose: "reimbursement", status: "completed", date: H.ctx().today } });
  return false;
};
R.panels.peeredit = (ctx, p) => {
  const d = p.draft, st = ctx.state;
  const ppl = list(st, "person").sort((a, b) => a.name.localeCompare(b.name));
  const PLAT = [["venmo", "Venmo"], ["zelle", "Zelle"], ["cashapp", "Cash App"], ["paypal", "PayPal"], ["applecash", "Apple Cash"], ["bank", "Bank transfer"], ["cash", "Cash"], ["other", "Other"]];
  const txns = list(st, "txn").filter((x) => !x.archived);
  const cand = d.amount ? matchTxns(null, txns, { amount: d.amount, date: d.date, direction: d.dir === "received" ? "in" : "out", window: 10, name: d.platform })[0] : null;
  return `<form class="rse" data-form="peeredit" data-kind="peer" data-id="${esc(d.id || "")}">
    <header class="rse-h"><div><div class="eyebrow">${esc(byId(st, "trip", d.tripId)?.name || "Shared expenses")}</div><h2>${d._new ? "Record a payment" : "Payment"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    ${segmented({ name: "f.dir", value: d.dir, label: "Direction", options: [["received", "They paid me"], ["sent", "I paid them"]] })}
    <div class="kxf"><span class="kxf-l">Who</span><div class="kx-people">${ppl.map((x) => `<label class="kx-pp"><input type="radio" name="f.person" value="${esc(x.id)}"${x.id === d.person ? " checked" : ""}>${avatar(x, "")}<b>${esc(x.name)}</b></label>`).join("") || `<p class="kxf-h">Add people on the People page first.</p>`}</div></div>
    <div class="exp-amt"><label><span class="sr-only">Amount</span><input type="number" name="f.amount" value="${esc(d.amount ?? "")}" step="any" min="0" inputmode="decimal" placeholder="0.00" required></label><input name="f.currency" value="${esc(d.currency || "USD")}" maxlength="3" aria-label="Currency"></div>
    ${chips({ name: "f.platform", value: d.platform, multi: false, label: "How", options: PLAT })}
    ${segmented({ name: "f.purpose", value: d.purpose, label: "What it was", options: [["reimbursement", "Repaying a shared cost"], ["shared", "Their share"], ["gift", "Gift"], ["loan", "Loan"], ["repayment", "Loan repayment"], ["purchase", "A purchase"], ["unclassified", "Not sure"]] })}
    <div class="rse-g"><label class="kxf"><span class="kxf-l">Date</span><span class="kx-sv"><input type="date" name="f.date" value="${esc(d.date || "")}"></span></label><label class="kxf"><span class="kxf-l">Reference (optional)</span><span class="kx-sv wide"><input name="f.ref" value="${esc(d.ref || "")}" maxlength="80"></span></label></div>
    ${cand ? `<label class="dlp-row tm-cand"><input type="checkbox" name="linktx" value="${esc(cand.id)}"${cand.auto ? " checked" : ""}><span><b>Link to ${esc(txns.find((x) => x.id === cand.id)?.merchant || "a bank transaction")} on ${esc(shortDate(txns.find((x) => x.id === cand.id)?.date))}</b><small>${esc(cand.why.join(", "))}. Linked, it's counted once: not as income and a payment.</small></span></label>` : ""}
    <label class="kxf wide"><span class="kxf-l">Note</span><span class="kx-sv wide"><input name="f.note" value="${esc(d.note || "")}" maxlength="500"></span></label>
    <footer class="rse-f">${!d._new ? `<button type="button" class="btn danger ghost" data-act="hq-del" data-kind="peer" data-id="${esc(d.id)}">Delete</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></footer>
  </form>`;
};
R.forms.peeredit = async (f) => {
  const p = H.panel(); if (!p) return;
  const { readRecordForm } = await import("./kit.js");
  const { _new, ...base } = p.draft;
  const raw = readRecordForm(f, base);
  if (raw.currency) raw.currency = String(raw.currency).toUpperCase();
  const lt = f.querySelector('input[name="linktx"]:checked')?.value;
  if (lt) raw.txnId = lt;
  const rec = saveRecord("peer", raw);
  if (!rec) return;
  if (lt) { const tx = byId(H.state(), "txn", lt); if (tx && tx.kind !== "transfer") saveRecord("txn", { ...tx, kind: raw.purpose === "reimbursement" || raw.purpose === "shared" ? "reimbursement" : tx.kind, tripId: tx.tripId || raw.tripId }, { silent: true, quiet: true, by: "match" }); }
  H.closePanel(); H.toast(_new ? "Recorded. Balances updated." : "Saved");
};

/* ══ packing ════════════════════════════════════════════════════════════ */
TAB.packing = (t, tr, ctx) => {
  const pk = packProgress(tr);
  const items = tr.packing || [];
  const groups = [...new Set([...PACK_GROUPS.filter((g) => items.some((x) => (x.group || "Miscellaneous") === g)), ...items.map((x) => x.group || "Miscellaneous")])];
  const who = tripPeople(t.st, tr);
  const sugg = packSuggestions(tr, { reservations: t.reservations, home: hqOf(t.st).profile?.country || "" });
  const kits = [...DEFAULT_KITS, ...t.kits].filter((k) => k.type === "packing");
  const others = t.allTrips.filter((x) => x.id !== tr.id && (x.packing || []).length);
  const row = (x, i, arr) => `<li class="pk-i${x.done ? " on" : ""}" data-item="${esc(x.id)}">
    <button type="button" class="pk-ck" data-act="pk-tick" data-trip="${esc(tr.id)}" data-id="${esc(x.id)}" aria-pressed="${!!x.done}" aria-label="${x.done ? "Unpack" : "Pack"} ${esc(x.text)}">${x.done ? icon("check") : ""}</button>
    <span class="pk-t">${esc(x.text)}${x.who ? `<small>${esc(personName(t.st, x.who))}</small>` : ""}${x.bag ? `<small>${icon("bag")}${esc(x.bag)}</small>` : ""}</span>
    <span class="pk-q"><button type="button" data-act="pk-qty" data-trip="${esc(tr.id)}" data-id="${esc(x.id)}" data-d="-1" aria-label="Fewer">${icon("minus")}</button><b>${x.qty || 1}</b><button type="button" data-act="pk-qty" data-trip="${esc(tr.id)}" data-id="${esc(x.id)}" data-d="1" aria-label="More">${icon("plus")}</button></span>
    <span class="pk-mv"><button type="button" data-act="pk-move" data-trip="${esc(tr.id)}" data-id="${esc(x.id)}" data-d="-1" aria-label="Move up"${i === 0 ? " disabled" : ""}>${icon("chevron")}</button><button type="button" data-act="pk-move" data-trip="${esc(tr.id)}" data-id="${esc(x.id)}" data-d="1" aria-label="Move down"${i === arr.length - 1 ? " disabled" : ""}>${icon("chevron")}</button><button type="button" data-act="pk-del" data-trip="${esc(tr.id)}" data-id="${esc(x.id)}" aria-label="Remove ${esc(x.text)}">${icon("x")}</button></span>
  </li>`;
  return `<div class="pk" data-trip="${esc(tr.id)}">
    <section class="card pk-head">
      ${ring(pk.frac, "Packed", pk.total ? `${pk.done} of ${pk.total}` : "nothing yet")}
      <div class="pk-by">${Object.entries(pk.byWho).length > 1 ? Object.entries(pk.byWho).map(([id, v]) => `<div><span>${id === "Everyone" ? "Shared" : esc(personName(t.st, id))}</span>${bar(v.frac)}<em>${v.done}/${v.total}</em></div>`).join("") : ""}
        ${Object.entries(pk.byGroup).map(([g, v]) => `<div><span>${esc(g)}</span>${bar(v.frac)}<em>${v.done}/${v.total}</em></div>`).join("")}</div>
      <div class="pk-tools">
        <button type="button" class="btn sm" data-act="pk-paste" data-trip="${esc(tr.id)}">${icon("copy")}<span>Paste a list</span></button>
        ${kits.length ? `<select data-act-change="pk-kit" data-trip="${esc(tr.id)}" aria-label="Add from a template"><option value="">Add from a template…</option>${kits.map((k) => `<option value="kit:${esc(k.id)}">${esc(k.name)}</option>`).join("")}${others.map((o) => `<option value="trip:${esc(o.id)}">Copy from ${esc(o.name)}</option>`).join("")}</select>` : ""}
        ${pk.done ? `<button type="button" class="btn sm ghost" data-act="pk-reset" data-trip="${esc(tr.id)}">Untick everything</button>` : ""}
      </div>
    </section>
    ${groups.map((g) => { const gi = items.filter((x) => (x.group || "Miscellaneous") === g); const d = gi.filter((x) => x.done).length; return `<details class="card pk-g" open><summary><b>${esc(g)}</b><em>${d}/${gi.length}</em>${icon("chevd")}</summary>
      <ul class="pk-list">${gi.map((x, i, a) => row(x, i, a)).join("")}</ul>
      <form class="pk-add" data-form="pk-add" data-trip="${esc(tr.id)}" data-group="${esc(g)}"><input name="text" placeholder="Add to ${esc(g.toLowerCase())}" maxlength="200" aria-label="Add to ${esc(g)}">${who.length > 1 ? `<select name="who" aria-label="For"><option value="">Shared</option>${who.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select>` : ""}<button class="btn xs" aria-label="Add">${icon("plus")}</button></form>
    </details>`; }).join("")}
    <form class="card pk-new" data-form="pk-add" data-trip="${esc(tr.id)}"><input name="text" placeholder="Add an item" maxlength="200" aria-label="New item"><select name="group" aria-label="Category">${PACK_GROUPS.map((g) => `<option>${esc(g)}</option>`).join("")}</select><button class="btn sm primary">${icon("plus")}<span>Add</span></button></form>
    ${sugg.length ? `<section class="card"><div class="cardhead"><h2 data-ico="spark">Suggestions</h2></div><p class="hint small">From what the trip already says. Nothing is added unless you choose it.</p><ul class="pk-sugg">${sugg.map((s) => `<li><span><b>${esc(s.text)}</b><small>${esc(s.why)}</small></span><button type="button" class="btn xs" data-act="pk-sugg" data-trip="${esc(tr.id)}" data-text="${esc(s.text)}" data-group="${esc(s.group)}">${icon("plus")}<span>Add</span></button></li>`).join("")}</ul></section>` : ""}
  </div>`;
};
const pkMap = (el, fn) => { const t = trip(el.dataset.trip); if (t) patchList(t, "packing", (l) => l.map((x) => (x.id === el.dataset.id ? fn(x) : x))); return false; };
R.acts["pk-tick"] = (el) => pkMap(el, (x) => ({ ...x, done: !x.done }));
R.acts["pk-qty"] = (el) => pkMap(el, (x) => ({ ...x, qty: Math.max(1, Math.min(999, (x.qty || 1) + Number(el.dataset.d))) }));
R.acts["pk-del"] = (el) => { const t = trip(el.dataset.trip); if (!t) return false; const old = t.packing; patchList(t, "packing", (l) => l.filter((x) => x.id !== el.dataset.id)); H.toast("Removed", { label: "Undo", run: () => patchRecord("trip", t.id, { packing: old }) }); return false; };
R.acts["pk-move"] = (el) => {
  const t = trip(el.dataset.trip); if (!t) return false;
  const l = (t.packing || []).slice(), i = l.findIndex((x) => x.id === el.dataset.id);
  const g = l[i]?.group || "Miscellaneous", dir = Number(el.dataset.d);
  let j = i + dir;
  while (j >= 0 && j < l.length && (l[j].group || "Miscellaneous") !== g) j += dir;
  if (i < 0 || j < 0 || j >= l.length) return false;
  [l[i], l[j]] = [l[j], l[i]];
  patchRecord("trip", t.id, { packing: l });
  return false;
};
R.acts["pk-reset"] = (el) => { const t = trip(el.dataset.trip); if (!t) return false; const old = t.packing; patchList(t, "packing", (l) => l.map((x) => ({ ...x, done: false }))); H.toast("Unticked", { label: "Undo", run: () => patchRecord("trip", t.id, { packing: old }) }); return false; };
R.acts["pk-sugg"] = (el) => { const t = trip(el.dataset.trip); if (t) patchList(t, "packing", (l) => [...l, { id: newId("pk"), text: el.dataset.text, group: el.dataset.group }]); return false; };
R.forms["pk-add"] = (f) => {
  const t = trip(f.dataset.trip), text = f.elements.text.value.trim();
  if (!t || !text) return;
  const m = /^(\d{1,3})\s*[x×]\s+(.+)$/i.exec(text);
  patchList(t, "packing", (l) => [...l, { id: newId("pk"), text: m ? m[2] : text, qty: m ? Number(m[1]) : undefined, group: f.dataset.group || f.elements.group?.value || "Miscellaneous", who: f.elements.who?.value || undefined }]);
};
R.acts["pk-kit"] = (el) => {
  const t = trip(el.dataset.trip); if (!t || !el.value) return false;
  const [k, id] = el.value.split(":");
  const st = H.state();
  const kit = k === "kit" ? [...DEFAULT_KITS, ...list(st, "travelkit")].find((x) => x.id === id) : { type: "packing", items: (byId(st, "trip", id)?.packing || []).map((x) => ({ text: x.text, group: x.group, qty: x.qty })) };
  const add = kit ? fromKit(kit, t).packing || [] : [];
  patchList(t, "packing", (l) => [...l, ...add.map((x) => ({ ...x, id: newId("pk") }))]);
  H.toast(add.length ? `${plural(add.length, "item")} added` : "Everything's already on the list");
  return false;
};
R.acts["pk-paste"] = (el) => { H.openPanel({ kind: "pkpaste", trip: el.dataset.trip }); return false; };
R.panels.pkpaste = (ctx, p) => `<form class="rse" data-form="pkpaste" data-trip="${esc(p.trip)}">
  <header class="rse-h"><div><div class="eyebrow">Packing</div><h2>Paste a list</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
  <p class="hint">One item per line. Start a line with a number and x for a quantity (“3x t-shirts”), or put a category in a line ending with a colon (“Electronics:”).</p>
  <label class="kxf wide"><textarea name="text" rows="10" placeholder="Clothing:&#10;3x t-shirts&#10;Swimsuit&#10;Electronics:&#10;Camera" data-focus></textarea></label>
  <footer class="rse-f"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Add items</button></footer></form>`;
R.forms.pkpaste = (f) => {
  const t = trip(f.dataset.trip); if (!t) return;
  let group = "Miscellaneous";
  const add = [];
  for (const raw of f.elements.text.value.split("\n")) {
    const line = raw.trim().replace(/^[-•*]\s*/, "");
    if (!line) continue;
    if (/:$/.test(line)) { const g = line.slice(0, -1).trim(); group = PACK_GROUPS.find((x) => x.toLowerCase().startsWith(g.toLowerCase())) || g; continue; }
    const m = /^(\d{1,3})\s*[x×]\s+(.+)$/i.exec(line);
    add.push({ id: newId("pk"), text: (m ? m[2] : line).slice(0, 200), qty: m ? Number(m[1]) : undefined, group });
  }
  patchList(t, "packing", (l) => [...l, ...add]);
  H.closePanel(); H.toast(`${plural(add.length, "item")} added`);
};

/* ══ preparation ════════════════════════════════════════════════════════ */
TAB.prep = (t, tr, ctx) => {
  const ps = prepState(tr, { reservations: t.reservations, docs: t.docs, today: t.today });
  const groups = [...new Set(ps.items.map((x) => x.cat || "Other"))];
  const kits = [...DEFAULT_KITS, ...t.kits].filter((k) => k.type === "prep");
  const mode = hqOf(t.st).travel?.mode;
  return `<div class="pp" data-trip="${esc(tr.id)}">
    <section class="card pk-head">
      ${ring(ps.frac, "Prepared", ps.total ? `${ps.done} of ${ps.total}` : "no list yet")}
      <div class="pk-by">${groups.map((g) => { const gi = ps.items.filter((x) => (x.cat || "Other") === g); return `<div><span>${esc(g)}</span>${bar(gi.filter((x) => x.met).length / gi.length)}<em>${gi.filter((x) => x.met).length}/${gi.length}</em></div>`; }).join("")}</div>
      <div class="pk-tools">${kits.length ? `<select data-act-change="pp-kit" data-trip="${esc(tr.id)}" aria-label="Add from a template"><option value="">Add from a template…</option>${kits.map((k) => `<option value="${esc(k.id)}">${esc(k.name)}</option>`).join("")}</select>` : ""}
        <button type="button" class="btn sm${mode?.tripId === tr.id ? " primary" : ""}" data-act="travel-mode" data-trip="${esc(tr.id)}">${icon("plane")}<span>${mode?.tripId === tr.id ? "Travel Mode is on" : "Travel Mode…"}</span></button></div>
    </section>
    ${ps.overdue.length ? `<p class="tw-cf"><span>${icon("alert")} ${plural(ps.overdue.length, "item")} past ${ps.overdue.length === 1 ? "its" : "their"} date.</span></p>` : ""}
    ${groups.map((g) => `<section class="card pp-g"><div class="cardhead"><h2>${esc(g)}</h2></div><ul class="pp-list">${ps.items.filter((x) => (x.cat || "Other") === g).sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999")).map((x) => `<li class="pp-i${x.met ? " on" : ""}${x.overdue ? " late" : ""}">
      <button type="button" class="pk-ck" data-act="pp-tick" data-trip="${esc(tr.id)}" data-id="${esc(x.id)}" aria-pressed="${!!x.done}" aria-label="${x.done ? "Mark not done" : `Mark ${esc(x.title)} done`}"${x.autoMet ? ' title="Done by a linked record"' : ""}>${x.met ? icon("check") : ""}</button>
      <span class="pp-t"><b>${esc(x.title)}</b><small>${[x.due ? (x.met ? shortDate(x.due) : `${x.overdue ? "Was due" : "Due"} ${relDays(x.due, t.today)}`) : "", x.priority && x.priority !== "normal" ? `${x.priority} priority` : "", x.who ? personName(t.st, x.who) : "", x.auto?.why || "", x.note || ""].filter(Boolean).map(esc).join(" · ")}</small></span>
      ${x.autoMet ? `<span class="hq-chip ok">${icon("check")}Automatic</span>` : x.priority === "high" ? `<span class="hq-chip warn">High</span>` : ""}
      <button type="button" class="btn xs ghost" data-act="pp-edit" data-trip="${esc(tr.id)}" data-id="${esc(x.id)}" aria-label="Edit ${esc(x.title)}">${icon("edit")}</button></li>`).join("")}</ul></section>`).join("") || `<section class="card">${`<div class="hq-empty">${icon("check", "ei")}<div><b>No preparation list yet</b><p>Start from a template above: booking flights, passports, work coverage, boarding passes. Items tick themselves when a booking or document satisfies them.</p></div></div>`}</section>`}
    <form class="card pk-new" data-form="pp-add" data-trip="${esc(tr.id)}"><input name="title" placeholder="Something to do before you go" maxlength="200" aria-label="New preparation item"><input type="date" name="due" aria-label="Due"><select name="priority" aria-label="Priority"><option value="normal">Normal</option><option value="high">High</option><option value="low">Low</option></select><button class="btn sm primary">${icon("plus")}<span>Add</span></button></form>
  </div>`;
};
R.acts["pp-tick"] = (el) => { const t = trip(el.dataset.trip); if (t) patchList(t, "prep", (l) => l.map((x) => (x.id === el.dataset.id ? { ...x, done: !x.done, doneOn: !x.done ? H.ctx().today : undefined } : x))); return false; };
R.forms["pp-add"] = (f) => { const t = trip(f.dataset.trip), title = f.elements.title.value.trim(); if (!t || !title) return; patchList(t, "prep", (l) => [...l, { id: newId("pr"), title, due: f.elements.due.value || undefined, priority: f.elements.priority.value, cat: "Other" }]); };
R.acts["pp-kit"] = (el) => { const t = trip(el.dataset.trip); const kit = [...DEFAULT_KITS, ...list(H.state(), "travelkit")].find((k) => k.id === el.value); if (!t || !kit) return false; const add = fromKit(kit, t).prep || []; patchList(t, "prep", (l) => [...l, ...add.map((x) => ({ ...x, id: newId("pr") }))]); H.toast(add.length ? `${plural(add.length, "item")} added` : "Already on the list"); return false; };
R.acts["pp-edit"] = (el) => { const t = trip(el.dataset.trip); const x = (t?.prep || []).find((p) => p.id === el.dataset.id); if (x) H.openPanel({ kind: "ppedit", trip: t.id, draft: { ...x } }); return false; };
R.panels.ppedit = (ctx, p) => {
  const t = trip(p.trip), d = p.draft;
  const res = list(ctx.state, "reservation").filter((r) => r.tripId === p.trip);
  return `<form class="rse" data-form="ppedit" data-trip="${esc(p.trip)}" data-id="${esc(d.id)}">
    <header class="rse-h"><div><div class="eyebrow">${esc(t?.name || "")} · Preparation</div><h2>${esc(d.title)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <label class="kxf"><span class="kxf-l">What</span><span class="kx-sv wide"><input name="title" value="${esc(d.title)}" required maxlength="200"></span></label>
    <div class="rse-g"><label class="kxf"><span class="kxf-l">Due</span><span class="kx-sv"><input type="date" name="due" value="${esc(d.due || "")}"></span></label><label class="kxf"><span class="kxf-l">Category</span><span class="kx-sv wide"><input name="cat" value="${esc(d.cat || "")}" list="pp-cats"></span></label></div>
    <datalist id="pp-cats">${["Bookings", "Documents", "Money", "Work", "Packing", "Home", "Health", "Other"].map((c) => `<option value="${c}">`).join("")}</datalist>
    ${priority({ name: "priority", value: d.priority || "normal" })}
    ${peoplePick({ name: "who", value: d.who ? [d.who] : [], list: (t?.with || []).map((id) => byId(ctx.state, "person", id)).filter(Boolean), label: "Whose job" })}
    ${res.length ? `<label class="kxf"><span class="kxf-l">Linked booking</span><span class="kx-sv wide"><select name="link"><option value="">None</option>${res.map((r) => `<option value="reservation:${esc(r.id)}"${d.link === `reservation:${r.id}` ? " selected" : ""}>${esc(r.name)}</option>`).join("")}</select></span></label>` : ""}
    <label class="kxf wide"><span class="kxf-l">Note</span><span class="kx-sv wide"><input name="note" value="${esc(d.note || "")}" maxlength="300"></span></label>
    ${d.auto ? `<p class="hint small">This item ticks itself when a record satisfies it (${esc(d.auto)}). You can still tick it by hand.</p>` : ""}
    <footer class="rse-f"><button type="button" class="btn danger ghost" data-act="pp-del" data-trip="${esc(p.trip)}" data-id="${esc(d.id)}">Delete</button><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></footer></form>`;
};
R.forms.ppedit = (f) => {
  const t = trip(f.dataset.trip); if (!t) return;
  const v = (n) => f.elements[n]?.value;
  patchList(t, "prep", (l) => l.map((x) => (x.id === f.dataset.id ? { ...x, title: v("title").trim() || x.title, due: v("due") || undefined, cat: v("cat") || undefined, priority: f.querySelector('input[name="priority"]:checked')?.value || x.priority, who: [...f.querySelectorAll('input[name="who"]:checked')].map((i) => i.value).find((w) => w !== "me") || undefined, link: v("link") || undefined, note: v("note") || undefined } : x)));
  H.closePanel(); H.toast("Saved");
};
R.acts["pp-del"] = (el) => { const t = trip(el.dataset.trip); if (!t) return false; const old = t.prep; patchList(t, "prep", (l) => l.filter((x) => x.id !== el.dataset.id)); H.closePanel(); H.toast("Removed", { label: "Undo", run: () => patchRecord("trip", t.id, { prep: old }) }); return false; };

/* ══ places ═════════════════════════════════════════════════════════════ */
const PLACE_CAT = PLACE_CATS; // Sprint 11: one list of place categories for Travel and the places library ([label, icon, group])
export const placeCats = PLACE_CAT;
const mapLink = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
TAB.maps = (t, tr, ctx) => {
  const places = t.places.filter((p) => (p.tripIds || []).includes(tr.id));
  const res = resOf(t, tr).filter((r) => r.status !== "cancelled");
  const day = ctx.params?.day || "";
  const it = itinerary(tr, res);
  const pts = [
    ...res.flatMap((r) => (r.segments?.length ? r.segments.flatMap((s) => [s.from && { name: `${s.from}${s.fromName ? ` · ${s.fromName}` : ""}`, cat: "airport", date: (s.dep || "").slice(0, 10), from: r }, s.to && { name: `${s.to}${s.toName ? ` · ${s.toName}` : ""}`, cat: "airport", date: (s.arr || "").slice(0, 10), from: r }]).filter(Boolean)
      : (r.location || r.venue) ? [{ name: r.venue || r.name, address: r.location, cat: r.type === "lodging" ? "stay" : r.type === "dining" ? "food" : r.type === "car" ? "car" : "activity", date: (resWindow(r).start || "").slice(0, 10), from: r }] : [])),
    ...(tr.itinerary || []).filter((p) => p.location).map((p) => ({ name: p.location, cat: p.kind === "meal" ? "food" : "activity", date: p.date || "", plan: p })),
    ...places.map((p) => ({ name: p.name, address: [p.address, p.city, p.country].filter(Boolean).join(", "), cat: p.category, date: "", place: p })),
  ].filter((x) => !day || x.date === day);
  return `<div class="tpx" data-trip="${esc(tr.id)}">
    <section class="card tpx-note"><div class="tpx-map" aria-hidden="true">${icon("map")}</div><div><b>Places on this trip</b><p class="hint small">A live map, routes, distances and travel times need a mapping service, which isn't set up. Nothing here is estimated: each place opens in your maps app when you ask.</p></div><button type="button" class="btn sm primary" data-act="place-new" data-trip="${esc(tr.id)}">${icon("plus")}<span>Save a place</span></button></section>
    ${tr.destinations?.length ? `<div class="kx-chips">${tr.destinations.map((d) => `<a class="kx-chip static" href="${mapLink([d.name, d.country].filter(Boolean).join(", "))}" target="_blank" rel="noopener noreferrer">${icon("pin")}${esc(d.name)}${d.country && d.country !== d.name ? `, ${esc(d.country)}` : ""}</a>`).join("")}</div>` : ""}
    ${it.days.length ? `<div class="kx-seg sm" role="group" aria-label="Day">${[["", "All days"], ...it.days.map((d) => [d.date, `Day ${d.n}`])].map(([v, l]) => `<button type="button" class="kx-sgb${day === v ? " on" : ""}" aria-pressed="${day === v}" data-act="tpx-day" data-v="${v}">${l}</button>`).join("")}</div>` : ""}
    ${pts.length ? `<ul class="tpx-list">${pts.map((x) => { const [lab, ico] = PLACE_CAT[x.cat] || PLACE_CAT.other; return `<li><span class="tpx-i">${icon(ico)}</span><span class="tpx-b"><b>${esc(x.name)}</b><small>${esc([lab, x.address, x.date ? shortDate(x.date) : "", x.from ? `from ${x.from.name}` : "", x.place?.lat != null ? `${x.place.lat.toFixed(4)}, ${x.place.lng?.toFixed(4)}` : ""].filter(Boolean).join(" · "))}</small></span>
      <a class="btn xs ghost" href="${mapLink(x.place?.lat != null ? `${x.place.lat},${x.place.lng}` : x.address || x.name)}" target="_blank" rel="noopener noreferrer">${icon("link")}<span>Open in maps</span></a>${x.place ? `<button type="button" class="btn xs ghost" data-act="hq-edit" data-kind="place" data-id="${esc(x.place.id)}" aria-label="Edit">${icon("edit")}</button>` : ""}</li>`; }).join("")}</ul>` : `<p class="hint small">No places${day ? " on this day" : ""} yet. Bookings with an address and plans with a location appear here.</p>`}
    <p class="hint small">${icon("lock")} Opening a place in maps sends that place's name or address to the maps service you open; nothing else goes with it.</p>
  </div>`;
};
R.acts["tpx-day"] = (el) => { const p = { ...(H.ctx().params || {}) }; p.day = el.dataset.v; H.setRouteParams(p); return false; };
R.acts["place-new"] = (el) => { H.openPanel({ kind: "placeedit", draft: { _new: true, tripIds: el.dataset.trip ? [el.dataset.trip] : [], status: el.dataset.status || "saved", category: "sight" } }); return false; };
R.panels.placeedit = (ctx, p) => {
  const d = p.draft;
  return `<form class="rse" data-form="placeedit" data-kind="place" data-id="${esc(d.id || "")}">
    <header class="rse-h"><div><div class="eyebrow">Destinations</div><h2>${d._new ? "Save a place" : esc(d.name)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <label class="kxf"><span class="kxf-l">Name</span><span class="kx-sv wide"><input name="f.name" value="${esc(d.name || "")}" required maxlength="160" data-focus></span></label>
    ${tiles({ name: "f.category", value: d.category, compact: true, label: "Kind", options: Object.entries(PLACE_CAT).map(([v, [l, ico]]) => ({ v, label: l, ico })) })}
    ${segmented({ name: "f.status", value: d.status || "saved", label: "Status", options: [["saved", "Saved"], ["wishlist", "Want to go"], ["visited", "Been there"], ["favorite", "Favourite"]] })}
    <div class="rse-g"><label class="kxf"><span class="kxf-l">Address</span><span class="kx-sv wide"><input name="f.address" value="${esc(d.address || "")}"></span></label><label class="kxf"><span class="kxf-l">City</span><span class="kx-sv wide"><input name="f.city" value="${esc(d.city || "")}"></span></label><label class="kxf"><span class="kxf-l">Country</span><span class="kx-sv wide"><input name="f.country" value="${esc(d.country || "")}"></span></label></div>
    ${more("Coordinates, link, rating and notes", `<p class="hint small">Only if you have them (from a map you trust): they're never filled in for you.</p><div class="rse-g"><label class="kxf"><span class="kxf-l">Latitude</span><span class="kx-sv"><input type="number" step="any" name="f.lat" value="${esc(d.lat ?? "")}" min="-90" max="90"></span></label><label class="kxf"><span class="kxf-l">Longitude</span><span class="kx-sv"><input type="number" step="any" name="f.lng" value="${esc(d.lng ?? "")}" min="-180" max="180"></span></label><label class="kxf"><span class="kxf-l">Link (https)</span><span class="kx-sv wide"><input type="url" name="f.url" value="${esc(d.url || "")}"></span></label></div>${rating({ name: "f.rating", value: d.rating || 0, label: "Your rating" })}<label class="kxf wide"><span class="kxf-l">Notes</span><textarea name="f.notes" rows="2">${esc(d.notes || "")}</textarea></label>`)}
    ${more("Price, occasions, favourites and people", `${segmented({ name: "f.price", value: String(d.price || ""), label: "Price", options: [["", "Not set"], ["1", "$"], ["2", "$$"], ["3", "$$$"], ["4", "$$$$"]] })}
      ${chips({ name: "f.occasions", value: d.occasions || [], label: "Good for", options: [...new Set([...OCCASIONS, ...(d.occasions || [])])].map((o) => [o, o]) })}
      <label class="kxf wide"><span class="kxf-l">Worth ordering or doing again <small>(one per line)</small></span><textarea name="f.favItems" rows="3">${esc((d.favItems || []).join("\n"))}</textarea></label>
      ${peoplePick({ name: "f.personIds", value: d.personIds || [], list: list(ctx.state, "person").slice(0, 30).map((x) => ({ id: x.id, name: x.name })), label: "People it's linked to", withMe: false })}
      <label class="kxf wide"><span class="kxf-l">Your review</span><textarea name="f.review" rows="3" maxlength="4000">${esc(d.review || "")}</textarea></label>`)}
    <footer class="rse-f">${!d._new ? `<button type="button" class="btn danger ghost" data-act="hq-del" data-kind="place" data-id="${esc(d.id)}">Delete</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></footer></form>`;
};
R.forms.placeedit = async (f) => {
  const p = H.panel(); if (!p) return;
  const { readRecordForm } = await import("./kit.js");
  const { _new, ...base } = p.draft;
  const raw = readRecordForm(f, base);
  if ((raw.lat == null) !== (raw.lng == null)) { H.toast("Add both latitude and longitude, or neither"); return; }
  if (saveRecord("place", raw)) { H.closePanel(); H.toast(_new ? "Place saved" : "Saved"); }
};
R.drafts.place = (d) => d;

/* ══ documents ══════════════════════════════════════════════════════════ */
TAB.documents = (t, tr, ctx) => {
  const res = resOf(t, tr);
  const resIds = new Set(res.map((r) => r.id));
  const docs = t.docs.filter((d) => d.tripId === tr.id || (d.reservationId && resIds.has(d.reservationId)) || res.some((r) => (r.docIds || []).includes(d.id)));
  const confs = res.filter((r) => r.confirmation && r.status !== "cancelled");
  return `<div class="tdc">
    <section class="card"><div class="cardhead"><h2 data-ico="ticket">Confirmations</h2></div>${confs.length ? `<ul class="tdc-conf">${confs.map((r) => `<li style="--rc:${RES_TYPES[r.type]?.color}">${icon(RES_TYPES[r.type]?.ico || "ticket")}<span><b>${esc(r.name)}</b><small>${esc(r.provider || RES_TYPES[r.type]?.label || "")}</small></span><code>${esc(r.confirmation)}</code></li>`).join("")}</ul>` : `<p class="hint small">Confirmation numbers from your bookings show here.</p>`}</section>
    <section class="card"><div class="cardhead"><h2 data-ico="file">Documents</h2><button type="button" class="btn sm primary" data-act="tdoc-new" data-trip="${esc(tr.id)}">${icon("upload")}<span>Add a document</span></button></div>
      ${docs.length ? `<ul class="hq-list">${docs.map((d) => `<li><button type="button" class="hq-row" data-act="doc-edit" data-id="${esc(d.id)}"><span class="rt"><b>${icon("file")} ${esc(d.title)}</b><span>${esc([d.category, d.fileName ? "file attached, encrypted" : "no file", d.expires ? `expires ${shortDate(d.expires)}` : ""].filter(Boolean).join(" · "))}</span></span></button></li>`).join("")}</ul>` : `<p class="hint small">Boarding passes, tickets, insurance and booking PDFs. Files are encrypted on the server like your other documents. Identity documents stay out of anything you share.</p>`}
    </section>
  </div>`;
};
R.acts["tdoc-new"] = (el) => { H.openPanel({ kind: "docedit", doc: { id: null, title: "", category: "travel", tripId: el.dataset.trip } }); return false; };

/* ══ travellers ═════════════════════════════════════════════════════════ */
TAB.travelers = (t, tr, ctx) => {
  const who = tripPeople(t.st, tr);
  const res = resOf(t, tr).filter((r) => r.status !== "cancelled");
  const m = costsOf(t, tr), cur = m.currency;
  const pk = packProgress(tr);
  const lines = costLines(t, tr).filter((l) => !l.cancelled && !l.missing);
  const shareOf = (id) => { let s = 0; for (const l of lines) { const sp = l.rec.split; if (!sp || sp.mode === "payer") { if ((l.paidBy || "me") === id) s += toMinor(l.amount, cur); continue; } if (!(sp.among || []).includes(id)) continue; } return s; };
  return `<div class="ttv"><div class="ttv-grid">${who.map((p) => {
    const mine = res.filter((r) => (r.travelers || []).includes(p.id));
    const flights = mine.filter((r) => r.type === "flight");
    const owes = p.id === "me" ? null : m.owedToMe[p.id] ? `owes you ${money(m.owedToMe[p.id], cur)}` : m.iOwe[p.id] ? `you owe ${money(m.iOwe[p.id], cur)}` : "all square";
    const pp = pk.byWho[p.id];
    return `<section class="card ttv-c">${avatar(p, "")}<div><h3>${esc(p.name)}</h3><p class="hint small">${esc([plural(mine.length, "booking"), owes, pp ? `${pp.done}/${pp.total} packed` : ""].filter(Boolean).join(" · "))}</p></div>
      ${flights.length ? `<ul class="ttv-f">${flights.map((r) => `<li>${icon("plane")}${esc((r.segments || []).map((s) => `${s.from || "?"}→${s.to || "?"}`).join(", ") || r.name)}${(r.segments || []).some((s) => s.seat) ? ` <em>seats ${esc(r.segments.map((s) => s.seat).filter(Boolean).join(", "))}</em>` : ""}</li>`).join("")}</ul>` : p.id !== "me" && res.some((r) => r.type === "flight") ? `<p class="hint small">${icon("alert")} Not on any flight booking yet.</p>` : ""}
      ${p.id !== "me" ? `<a class="linkish small" href="#/people">People record</a>` : ""}</section>`;
  }).join("")}</div>
    <p class="hint small">Different flights for different people? Add each booking with its own travellers: the itinerary and costs follow each record. <button type="button" class="linkish" data-act="trip-edit" data-id="${esc(tr.id)}">Change who's coming</button></p></div>`;
};

/* ══ memories ═══════════════════════════════════════════════════════════ */
const HL = { moment: ["Moment", "spark"], food: ["Food", "fork"], place: ["Place", "pin"], stay: ["Stay", "bed"], transport: ["Getting around", "route"], lesson: ["Lesson", "bulb"], tip: ["Tip for next time", "check"] };
TAB.memories = (t, tr, ctx) => {
  const ended = tr.end && tr.end < t.today;
  const m = costsOf(t, tr), cur = m.currency;
  const photos = t.docs.filter((d) => d.tripId === tr.id && /^image\//.test(d.mime || ""));
  const budgetCmp = tr.budget ? { budget: tr.budget, actual: m.total, diff: fromMinor(toMinor(m.total, cur) - toMinor(tr.budget, cur), cur) } : null;
  return `<div class="tmm" data-trip="${esc(tr.id)}">
    ${!ended && tr.status !== "done" ? `<p class="hint">Memories are for after (or during) the trip. Add highlights any time.</p>` : ""}
    <section class="card"><div class="cardhead"><h2 data-ico="spark">Highlights</h2><button type="button" class="btn sm primary" data-act="hl-new" data-trip="${esc(tr.id)}">${icon("plus")}<span>Add a highlight</span></button></div>
      ${(tr.highlights || []).length ? `<div class="tmm-hl">${tr.highlights.map((h) => `<button type="button" class="tmm-h" data-act="hl-edit" data-trip="${esc(tr.id)}" data-id="${esc(h.id)}">${icon(HL[h.kind]?.[1] || "spark")}<span><small>${esc(HL[h.kind]?.[0] || "Moment")}</small><b>${esc(h.title)}</b>${h.rating ? `<em aria-label="${h.rating} of 5">${"★".repeat(h.rating)}${"☆".repeat(5 - h.rating)}</em>` : ""}${h.note ? `<i>${esc(h.note)}</i>` : ""}</span></button>`).join("")}</div>` : `<p class="hint small">Favourite meals, places, moments, the stay, how getting around went.</p>`}
    </section>
    <form class="card tmm-r" data-form="trip-reflect" data-trip="${esc(tr.id)}">
      <div class="cardhead"><h2 data-ico="journal">Looking back</h2></div>
      <label class="kxf wide"><span class="kxf-l">How it went</span><textarea name="memories" rows="4" placeholder="What you'll want to remember">${esc(tr.memories || "")}</textarea></label>
      <div class="rse-g"><label class="kxf"><span class="kxf-l">Lessons</span><textarea name="lessons" rows="3">${esc(tr.lessons || "")}</textarea></label><label class="kxf"><span class="kxf-l">Notes for next time</span><textarea name="selfTips" rows="3">${esc(tr.selfTips || "")}</textarea></label></div>
      ${segmented({ name: "wouldReturn", value: tr.wouldReturn || "", label: "Would you go back?", options: [["yes", "Yes"], ["maybe", "Maybe"], ["no", "No"], ["", "Not sure yet"]] })}
      <div class="rse-f"><button class="btn primary">Save</button></div>
      <p class="hint small">${icon("lock")} Kept with your trips: out of off-site copies unless you allow travel there. Never scored.</p>
    </form>
    ${photos.length ? `<section class="card"><div class="cardhead"><h2 data-ico="camera">Photos</h2></div><p class="hint small">${plural(photos.length, "photo")} in Documents for this trip (encrypted).</p></section>` : ""}
    <section class="card"><div class="cardhead"><h2 data-ico="coins">Final money summary</h2></div>
      <div class="tw-kpis">${[["Total", money(m.total, cur), m.hasEstimates ? "includes estimates" : "all recorded"], ["Your share", money(m.mine, cur), ""], ["Per day", m.perDay != null ? money(m.perDay, cur) : "—", ""], ...(budgetCmp ? [["Against the budget", `${budgetCmp.diff > 0 ? "+" : ""}${money(budgetCmp.diff, cur)}`, `budget ${money(budgetCmp.budget, cur, { cents: false })}`]] : []), ["Still owed to you", money(m.owedToMeTotal, cur), ""], ["You still owe", money(m.iOweTotal, cur), ""]].map(([l, v, s]) => `<div class="tw-kpi"><span>${esc(l)}</span><b>${v}</b>${s ? `<em>${esc(s)}</em>` : ""}</div>`).join("")}</div>
      ${Object.keys(m.byCategory).length ? `<ul class="tm-cats">${Object.entries(m.byCategory).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<li><span class="tm-cat static"><span>${esc(k)}</span><i style="--w:${(v / Math.max(1, ...Object.values(m.byCategory))) * 100}%"></i><b>${money(v, cur, { cents: false })}</b></span></li>`).join("")}</ul>` : ""}
    </section>
  </div>`;
};
R.forms["trip-reflect"] = (f) => {
  const t = trip(f.dataset.trip); if (!t) return;
  patchRecord("trip", t.id, { memories: f.elements.memories.value || undefined, lessons: f.elements.lessons.value || undefined, selfTips: f.elements.selfTips.value || undefined, wouldReturn: f.querySelector('input[name="wouldReturn"]:checked')?.value || "" });
  H.toast("Saved");
};
R.acts["hl-new"] = (el) => { H.openPanel({ kind: "hledit", trip: el.dataset.trip, draft: { _new: true, kind: "moment" } }); return false; };
R.acts["hl-edit"] = (el) => { const t = trip(el.dataset.trip); const h = (t?.highlights || []).find((x) => x.id === el.dataset.id); if (h) H.openPanel({ kind: "hledit", trip: t.id, draft: { ...h } }); return false; };
R.panels.hledit = (ctx, p) => {
  const d = p.draft;
  return `<form class="rse" data-form="hledit" data-trip="${esc(p.trip)}" data-id="${esc(d.id || "")}">
    <header class="rse-h"><div><div class="eyebrow">Memories</div><h2>${d._new ? "A highlight" : esc(d.title)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    ${tiles({ name: "kind", value: d.kind, compact: true, label: "Kind", options: Object.entries(HL).map(([v, [l, ico]]) => ({ v, label: l, ico })) })}
    <label class="kxf"><span class="kxf-l">What</span><span class="kx-sv wide"><input name="title" value="${esc(d.title || "")}" required maxlength="200" data-focus></span></label>
    ${rating({ name: "rating", value: d.rating || 0, label: "How good" })}
    <label class="kxf wide"><span class="kxf-l">Note</span><textarea name="note" rows="3">${esc(d.note || "")}</textarea></label>
    <footer class="rse-f">${!d._new ? `<button type="button" class="btn danger ghost" data-act="hl-del" data-trip="${esc(p.trip)}" data-id="${esc(d.id)}">Delete</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></footer></form>`;
};
R.forms.hledit = (f) => {
  const t = trip(f.dataset.trip); if (!t) return;
  const h = { title: f.elements.title.value.trim(), kind: f.querySelector('input[name="kind"]:checked')?.value || "moment", rating: Number(f.querySelector('input[name="rating"]:checked')?.value) || undefined, note: f.elements.note.value.trim() || undefined };
  if (!h.title) return;
  patchList(t, "highlights", (l) => (f.dataset.id ? l.map((x) => (x.id === f.dataset.id ? { ...x, ...h } : x)) : [...l, { id: newId("hl"), ...h }]));
  H.closePanel(); H.toast("Saved");
};
R.acts["hl-del"] = (el) => { const t = trip(el.dataset.trip); if (t) { patchList(t, "highlights", (l) => l.filter((x) => x.id !== el.dataset.id)); H.closePanel(); } return false; };

/* ══ Travel Mode ════════════════════════════════════════════════════════
   Changes only how Ash HQ presents things while you're away; nothing in
   your schedules, goals or settings is overwritten, and turning it off
   puts everything back as it was (there's nothing to restore). */
R.acts["travel-mode"] = (el) => { H.openPanel({ kind: "tmode", trip: el.dataset.trip }); return false; };
R.panels.tmode = (ctx, p) => {
  const hq = hqOf(ctx.state), m = hq.travel?.mode || {}, t = trip(p.trip), on = m.tripId === p.trip;
  const o = on ? m : { overview: true, habits: true, quiet: true, work: true };
  return `<form class="rse" data-form="tmode" data-trip="${esc(p.trip)}">
    <header class="rse-h"><div><div class="eyebrow">${esc(t?.name || "")}</div><h2>Travel Mode</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <p class="hint">For the trip's dates, Ash HQ leans towards the trip. It changes how things are shown, never your schedules, goals or settings, and turning it off leaves everything exactly as it was.</p>
    ${toggle({ name: "overview", checked: o.overview, label: "Trip first on the overview", hint: "Today's itinerary, next booking and tickets at the top." })}
    ${toggle({ name: "habits", checked: o.habits, label: "Flexible habits", hint: "Habits due on travel days count as optional: missing one isn't a miss." })}
    ${toggle({ name: "quiet", checked: o.quiet, label: "Fewer routine reminders", hint: "Home tasks and routine nudges wait until you're back; travel ones stay." })}
    ${toggle({ name: "work", checked: o.work, label: "Show work coverage", hint: "Your preparation's work items stay visible on the overview." })}
    <footer class="rse-f">${on ? `<button type="button" class="btn danger ghost" data-act="tmode-off">Turn off</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button class="btn primary">${on ? "Save" : "Turn on for this trip"}</button></footer></form>`;
};
R.forms.tmode = async (f) => {
  const { saveHQ } = await import("./registry.js");
  const hq = hqOf(H.state());
  saveHQ({ ...hq, travel: { ...(hq.travel || {}), mode: { tripId: f.dataset.trip, since: H.ctx().today, overview: f.elements.overview.checked, habits: f.elements.habits.checked, quiet: f.elements.quiet.checked, work: f.elements.work.checked } } });
  H.closePanel(); H.toast("Travel Mode is on for this trip's dates");
};
R.acts["tmode-off"] = async () => {
  const { saveHQ } = await import("./registry.js");
  const hq = hqOf(H.state());
  saveHQ({ ...hq, travel: { ...(hq.travel || {}), mode: null } });
  H.closePanel(); H.toast("Travel Mode is off. Nothing else changed.");
  return false;
};
/** Is Travel Mode in effect today (and for which trip)? Only during the trip's dates. */
export function travelModeNow(st, today) {
  const m = hqOf(st).travel?.mode;
  if (!m?.tripId) return null;
  const t = byId(st, "trip", m.tripId);
  if (!t?.start || t.status === "cancelled") return null;
  if (today < addDays(t.start, -1) || today > (t.end || t.start)) return null;
  return { ...m, trip: t };
}
