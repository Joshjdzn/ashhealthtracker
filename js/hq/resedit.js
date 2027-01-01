/* ──────────────────────────────────────────────────────────────────────────
   Reservations (Sprint 07, milestone 5): one card per booking, drawn for
   what it is — a boarding pass for a flight, a property card for a stay, a
   ticket for a table or a show — and an editor that starts with the type
   and asks only for what that type needs, with a live preview.

   Saving writes one reservation record. The itinerary, the trip's money,
   preparation and the calendar read it from there.
   ────────────────────────────────────────────────────────────────────────── */
import { esc, icon, money, shortDate, timeText, dur, plural } from "./kit.js";
import { R, H, list, byId, saveRecord } from "./registry.js";
import { hqOf } from "./records.js";
import { RES_TYPES, SEGMENTED, legTimes, resWindow, connections, tripLength, validTz } from "./travel.js";
import { tiles, segmented, people as peoplePick, stepper, dateRange, more, preview, previews, splitEditor, avatar } from "./ix.js";
import { daysBetween } from "./recur.js";
import { duplicates } from "./links.js";

/* ── time zone suggestions (typed freely; checked, never assumed) ── */
export const ZONES = ["America/Los_Angeles", "America/Denver", "America/Phoenix", "America/Chicago", "America/New_York", "America/Anchorage", "Pacific/Honolulu", "America/Toronto", "America/Vancouver", "America/Mexico_City", "America/Cancun", "America/Sao_Paulo", "America/Bogota", "America/Lima", "America/Buenos_Aires",
  "Europe/London", "Europe/Dublin", "Europe/Lisbon", "Europe/Madrid", "Europe/Paris", "Europe/Amsterdam", "Europe/Brussels", "Europe/Berlin", "Europe/Zurich", "Europe/Rome", "Europe/Vienna", "Europe/Prague", "Europe/Copenhagen", "Europe/Stockholm", "Europe/Oslo", "Europe/Athens", "Europe/Istanbul",
  "Africa/Cairo", "Africa/Johannesburg", "Africa/Nairobi", "Africa/Casablanca", "Asia/Dubai", "Asia/Kolkata", "Asia/Bangkok", "Asia/Singapore", "Asia/Hong_Kong", "Asia/Shanghai", "Asia/Seoul", "Asia/Tokyo", "Asia/Manila", "Asia/Jakarta", "Australia/Sydney", "Australia/Melbourne", "Australia/Perth", "Pacific/Auckland", "UTC"];
export const zoneList = () => `<datalist id="tz-list">${ZONES.map((z) => `<option value="${z}">`).join("")}</datalist>`;
const zoneShort = (tz) => (tz ? tz.split("/").pop().replace(/_/g, " ") : "");

/* ── shared pieces ── */
export const resIcon = (r) => RES_TYPES[r?.type]?.ico || "file";
export const resColor = (r) => RES_TYPES[r?.type]?.color || "#A9B2C3";
const T = (dt) => (dt ? timeText(dt.slice(11, 16)) : "");
const D = (dt) => (dt ? shortDate(dt.slice(0, 10)) : "");
const STATUS = { confirmed: "Confirmed", tentative: "Tentative", waitlist: "Waitlisted", changed: "Changed", cancelled: "Cancelled" };
const PAY = { unpaid: "Not paid", deposit: "Deposit paid", partial: "Part paid", paid: "Paid", refunded: "Refunded", free: "Free" };
export const payText = (r) => PAY[r.payment] || "";
export function personName(st, id) {
  if (id === "me") return "Me";
  return byId(st, "person", id)?.name || "Someone";
}
const tripPeople = (st, trip) => [{ id: "me", name: "Me" }, ...(trip?.with || []).map((id) => byId(st, "person", id)).filter(Boolean)];
/** The amount to show on a card: actual if known, else the estimate (labelled). */
export function costLine(r, cur) {
  if (r.actual != null) return `<span class="rc-cost">${money(r.actual, r.currency || cur)}</span>`;
  if (r.estimate != null) return `<span class="rc-cost est" title="Estimated">~${money(r.estimate, r.currency || cur)}</span>`;
  return "";
}

/** One leg of a journey as a boarding-pass row. */
function legRow(s, r) {
  const t = legTimes(s);
  return `<div class="bp-leg">
    <div class="bp-end"><b class="bp-code">${esc(s.from || "···")}</b><span>${esc(s.fromName || zoneShort(s.depTz))}</span><em>${T(s.dep)}<small>${D(s.dep)}</small></em></div>
    <div class="bp-mid"><span class="bp-line"><i></i>${icon(resIcon(r))}<i></i></span><small>${t.minutes != null ? dur(t.minutes) : s.dep && s.arr ? "time zone missing" : ""}${[s.carrier, s.number].filter(Boolean).length ? ` · ${esc([s.carrier, s.number].filter(Boolean).join(" "))}` : ""}</small></div>
    <div class="bp-end r"><b class="bp-code">${esc(s.to || "···")}</b><span>${esc(s.toName || zoneShort(s.arrTz))}</span><em>${T(s.arr)}${t.dayShift > 0 ? `<sup title="Lands the next day, local time">+${t.dayShift}</sup>` : ""}<small>${D(s.arr)}</small></em></div>
  </div>`;
}
/**
 * The card for a reservation. Compact by default; the details open underneath.
 * opts: { st, cur, open, actions } — actions adds edit / duplicate / cancel.
 */
export function resCard(r, { st, cur = "USD", open = false, actions = true } = {}) {
  const ty = RES_TYPES[r.type] || RES_TYPES.other;
  const w = resWindow(r);
  const travellers = (r.travelers || []).map((id) => ({ id, name: personName(st, id) }));
  const cx = connections(r).filter((c) => c.short || c.minutes == null);
  const head = `<div class="rc-top"><span class="rc-ty">${icon(ty.ico)}${esc(ty.label)}</span>
    <span class="rc-st ${esc(r.status || "confirmed")}">${esc(STATUS[r.status] || "Confirmed")}</span>${r.payment ? `<span class="rc-pay ${esc(r.payment)}">${esc(PAY[r.payment])}</span>` : ""}
    ${costLine(r, cur)}</div>`;
  let body = "";
  if (w.segs.length) {
    body = `<div class="bp">${w.segs.map((s) => legRow(s, r)).join("")}</div>
      ${cx.length ? `<p class="rc-warn">${icon("alert")}${cx.map((c) => esc(`${c.why}${c.at ? ` at ${c.at}` : ""}`)).join(" · ")}</p>` : ""}`;
  } else if (r.type === "lodging" || r.type === "cruise") {
    const nights = w.start && w.end ? daysBetween(w.start.slice(0, 10), w.end.slice(0, 10)) : null;
    const total = r.actual ?? r.estimate;
    body = `<div class="rc-stay">${r.image ? `<span class="rc-img" style="background-image:url('${esc(r.image)}')" role="img" aria-label="${esc(r.name)}"></span>` : `<span class="rc-img ph">${icon("bed")}</span>`}
      <div><div class="rc-dates"><span><small>Check in</small><b>${D(w.start) || "—"}</b><em>${T(w.start) || (r.checkIn ? timeText(r.checkIn) : "")}</em></span><i>${nights != null ? plural(nights, "night") : ""}</i><span><small>Check out</small><b>${D(w.end) || "—"}</b><em>${T(w.end) || (r.checkOut ? timeText(r.checkOut) : "")}</em></span></div>
      ${nights && total != null ? `<p class="hint small">${money(total / nights, r.currency || cur)} a night on average${r.actual == null ? " (estimated)" : ""}</p>` : ""}</div></div>`;
  } else if (r.type === "car") {
    // rental days: 24-hour periods from pick-up, with an hour's grace (a stated rule; your rental agreement decides)
    const days = w.start && w.end ? Math.max(1, Math.ceil(((Date.parse(`${w.end}:00Z`) - Date.parse(`${w.start}:00Z`)) / 3600000 - 1) / 24)) : null;
    const total = r.actual ?? r.estimate;
    body = `<div class="rc-dates"><span><small>Pick up</small><b>${D(w.start) || "—"}</b><em>${T(w.start)}</em></span><i>${days ? plural(days, "day") : ""}</i><span><small>Return</small><b>${D(w.end) || "—"}</b><em>${T(w.end)}</em></span></div>
      ${days && total != null ? `<p class="hint small">${money(total / days, r.currency || cur)} a day on average${r.actual == null ? " (estimated)" : ""}${r.vehicleClass ? ` · ${esc(r.vehicleClass)}` : ""}</p>` : r.vehicleClass ? `<p class="hint small">${esc(r.vehicleClass)}</p>` : ""}`;
  } else {
    body = `<div class="rc-when">${w.start ? `<b>${D(w.start)}</b><span>${T(w.start)}${w.end && w.end.slice(0, 10) === w.start.slice(0, 10) ? ` – ${T(w.end)}` : ""}</span>` : `<span class="hint small">No date yet</span>`}${r.venue || r.location ? `<em>${icon("pin")}${esc(r.venue || r.location)}</em>` : ""}</div>`;
  }
  const facts = [
    ["Confirmation", r.confirmation], ["Provider", r.provider], ["Seat", (r.segments || []).map((s) => s.seat).filter(Boolean).join(", ")], ["Cabin", (r.segments || []).map((s) => s.cabin).filter(Boolean)[0] || r.fareClass],
    ["Bags", [r.carryOn && `carry-on ${r.carryOn}`, r.personalItem && `personal ${r.personalItem}`, r.checked && `checked ${r.checked}`].filter(Boolean).join(" · ")],
    ["Address", r.location], ["Phone", r.phone], ["Guests", r.guests], ["Rooms", r.rooms], ["Beds", r.beds], ["Amenities", (r.amenities || []).join(", ")],
    ["Rating", r.rating != null ? `${r.rating}${r.reviews ? ` · ${r.reviews.toLocaleString("en-US")} reviews` : ""}` : ""],
    ["Vehicle", [r.vehicleClass, r.vehicle].filter(Boolean).join(" · ")], ["Drivers", (r.drivers || []).map((d) => personName(st, d)).join(", ")], ["Mileage", r.mileage], ["Fuel", r.fuel],
    ["Deposit", r.deposit != null ? money(r.deposit, r.currency || cur) : ""], ["Fees", r.fees != null ? money(r.fees, r.currency || cur) : ""],
    ["Tickets", r.tickets], ["Admission", r.admission], ["Check-in instructions", r.instructions],
    ["Free cancellation until", r.cancelBy ? shortDate(r.cancelBy) : ""], ["Cancellation", r.cancelPolicy], ["Changes", r.changePolicy], ["Insurance", r.insurance], ["Loyalty", r.loyalty], ["Notes", r.notes],
  ].filter(([, v]) => v != null && v !== "");
  return `<article class="rcard" style="--rc:${ty.color}" data-res="${esc(r.id)}">
    ${head}
    <h3 class="rc-n">${esc(r.name)}${r.provider && !w.segs.length ? ` <span>${esc(r.provider)}</span>` : ""}</h3>
    ${body}
    ${travellers.length ? `<div class="rc-who">${travellers.map((p) => avatar(p, "xs")).join("")}<span>${esc(travellers.map((p) => p.name).join(", "))}</span></div>` : ""}
    ${facts.length || actions ? `<details class="rc-more"${open ? " open" : ""}><summary>Details${icon("chevd")}</summary>
      ${facts.length ? `<dl class="rc-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(String(v)).replace(/\n/g, "<br>")}</dd></div>`).join("")}</dl>` : ""}
      ${r.url ? `<p><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer nofollow" class="linkish">Open the booking ${icon("link")}</a></p>` : ""}
      ${actions ? `<div class="rc-acts"><button type="button" class="btn sm" data-act="res-edit" data-id="${esc(r.id)}">${icon("edit")}<span>Edit</span></button><button type="button" class="btn sm ghost" data-act="res-dup" data-id="${esc(r.id)}">${icon("copy")}<span>Duplicate</span></button>${r.status !== "cancelled" ? `<button type="button" class="btn sm ghost" data-act="res-cancel" data-id="${esc(r.id)}">Mark cancelled</button>` : ""}<button type="button" class="btn sm ghost danger" data-act="hq-del" data-kind="reservation" data-id="${esc(r.id)}">${icon("trash")}<span>Delete</span></button></div>` : ""}
    </details>` : ""}
  </article>`;
}

/* ── the editor ── */
const TYPE_TILES = Object.entries(RES_TYPES).map(([v, t]) => ({ v, label: t.label, ico: t.ico, color: t.color }));
/** Open the editor: a new reservation for a trip (type picked first) or an existing one. */
export function openRes({ id, tripId, type, preset = {} } = {}) {
  const st = H.state();
  const rec = id ? byId(st, "reservation", id) : null;
  const trip = byId(st, "trip", rec?.tripId || tripId);
  const draft = rec ? structuredClone(rec) : { _new: true, tripId: trip?.id, type: type || null, status: "confirmed", payment: "unpaid", travelers: ["me", ...(trip?.with || [])], currency: trip?.currency || hqOf(st).wealth.currency, paidBy: "me", ...preset };
  if (draft.type && SEGMENTED.has(draft.type) && !draft.segments?.length) draft.segments = [newLeg(draft, trip, "out")];
  H.openPanel({ kind: "resedit", draft, wide: true });
}
function newLeg(d, trip, dir = "out") {
  const prev = d.segments?.at(-1);
  return { id: `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, dir,
    from: dir === "return" ? (d.segments?.[0]?.to || "") : prev?.to || "", to: dir === "return" ? (d.segments?.[0]?.from || "") : "",
    depTz: dir === "return" ? (trip?.destTz || prev?.arrTz || "") : prev?.arrTz || trip?.homeTz || "", arrTz: dir === "return" ? (trip?.homeTz || prev?.depTz || "") : trip?.destTz || "",
    carrier: prev?.carrier || "", travelers: d.travelers?.slice() };
}
R.acts["res-new"] = (el) => { openRes({ tripId: el.dataset.trip, type: el.dataset.type }); return false; };
R.acts["res-edit"] = (el) => { openRes({ id: el.dataset.id }); return false; };
R.acts["res-dup"] = (el) => {
  const r = byId(H.state(), "reservation", el.dataset.id);
  if (!r) return false;
  const { id, createdAt, updatedAt, hist, txnIds, payments, actual, confirmation, ...rest } = r;
  openRes({ tripId: r.tripId, type: r.type, preset: { ...structuredClone(rest), name: `${r.name} (copy)`, segments: (r.segments || []).map((s) => ({ ...s, id: undefined })) } });
  return false;
};
R.acts["res-cancel"] = (el) => {
  const r = byId(H.state(), "reservation", el.dataset.id);
  if (!r) return false;
  saveRecord("reservation", { ...r, status: "cancelled" }, { silent: true });
  H.toast("Marked cancelled. It stays on record; its cost no longer counts.", { label: "Undo", run: () => saveRecord("reservation", r, { silent: true }) });
  return false;
};

/** Read the editor into the draft (so switching type or adding a leg keeps what's typed). */
function readRes(form, draft) {
  const d = { ...draft };
  const v = (n) => form.elements[n]?.value;
  for (const el of form.elements) {
    if (!el.name?.startsWith("r.")) continue;
    const k = el.name.slice(2);
    if (el.type === "radio") { if (el.checked) d[k] = el.value; continue; }
    if (el.type === "checkbox") { if (el.dataset.multi != null) continue; d[k] = el.checked; continue; }
    if (el.dataset.json != null) { try { d[k] = el.value ? JSON.parse(el.value) : undefined; } catch { /* keep */ } continue; }
    d[k] = el.value === "" ? undefined : el.value;
  }
  d.travelers = [...form.querySelectorAll('input[name="r.travelers"]:checked')].map((x) => x.value);
  if (form.querySelector('input[name="r.drivers"]')) d.drivers = [...form.querySelectorAll('input[name="r.drivers"]:checked')].map((x) => x.value);
  // dates for stays come from the range picker plus the times
  if (form.elements["rd.a"]) {
    const a = v("rd.a"), b = v("rd.b"), ti = v("rd.ti") || d.checkIn || "15:00", to = v("rd.to") || d.checkOut || "11:00";
    d.start = a ? `${a}T${ti}` : undefined; d.end = b ? `${b}T${to}` : undefined;
    if (v("rd.ti")) d.checkIn = v("rd.ti");
    if (v("rd.to")) d.checkOut = v("rd.to");
  }
  if (form.querySelector("[data-seg]")) {
    d.segments = [...form.querySelectorAll("[data-seg]")].map((row) => {
      const s = { id: row.dataset.seg };
      for (const el of row.querySelectorAll("[data-sf]")) s[el.dataset.sf] = el.value === "" ? undefined : el.value.trim();
      if (s.from) s.from = s.from.toUpperCase(); if (s.to) s.to = s.to.toUpperCase();
      s.travelers = d.travelers;
      return s;
    });
  }
  return d;
}
R.acts["res-type"] = (el) => {
  const p = H.panel(); if (!p) return false;
  const form = el.closest("form");
  const d = form ? readRes(form, p.draft) : p.draft;
  d.type = el.dataset.type;
  if (SEGMENTED.has(d.type) && !d.segments?.length) d.segments = [newLeg(d, byId(H.state(), "trip", d.tripId), "out")];
  p.draft = d; H.refreshPanel();
  return false;
};
R.acts["res-leg"] = (el) => {
  const p = H.panel(); if (!p) return false;
  const d = readRes(el.closest("form"), p.draft);
  const trip = byId(H.state(), "trip", d.tripId);
  if (el.dataset.how === "remove") d.segments = d.segments.filter((s) => s.id !== el.dataset.id);
  else d.segments = [...(d.segments || []), newLeg(d, trip, el.dataset.how === "return" ? "return" : "connect")];
  p.draft = d; H.refreshPanel();
  return false;
};

function legEditor(s, i, d) {
  const isFlight = d.type === "flight";
  const f = (sf, ph, extra = "") => `<input data-sf="${sf}" value="${esc(s[sf] || "")}" placeholder="${esc(ph)}" aria-label="${esc(ph)}"${extra}>`;
  return `<div class="leg-ed" data-seg="${esc(s.id || `n${i}`)}">
    <div class="leg-h"><select data-sf="dir" aria-label="Leg">${[["out", "Outbound"], ["connect", "Connection"], ["return", "Return"], ["leg", "Leg"]].map(([v, l]) => `<option value="${v}"${(s.dir || "out") === v ? " selected" : ""}>${l}</option>`).join("")}</select>
      <span class="leg-cn">${f("carrier", isFlight ? "Airline" : "Operator")}${f("number", isFlight ? "Flight no." : "Service no.", ' class="sm"')}</span>
      ${i > 0 ? `<button type="button" class="btn xs ghost" data-act="res-leg" data-how="remove" data-id="${esc(s.id)}" aria-label="Remove this leg">${icon("x")}</button>` : ""}</div>
    <div class="leg-g">
      <div class="leg-end"><span class="leg-l">From</span>${f("from", isFlight ? "SFO" : "Code", ' class="code" maxlength="8" autocapitalize="characters"')}${f("fromName", isFlight ? "Airport" : "Station or port")}
        <input type="datetime-local" data-sf="dep" value="${esc(s.dep || "")}" aria-label="Leaves (local time)"><input data-sf="depTz" list="tz-list" value="${esc(s.depTz || "")}" placeholder="Time zone" aria-label="Departure time zone"${s.depTz && !validTz(s.depTz) ? ' aria-invalid="true"' : ""}>${isFlight ? f("depTerm", "Terminal", ' class="sm"') : ""}</div>
      <div class="leg-arrow" aria-hidden="true">${icon(RES_TYPES[d.type]?.ico || "plane")}</div>
      <div class="leg-end"><span class="leg-l">To</span>${f("to", isFlight ? "LIS" : "Code", ' class="code" maxlength="8" autocapitalize="characters"')}${f("toName", isFlight ? "Airport" : "Station or port")}
        <input type="datetime-local" data-sf="arr" value="${esc(s.arr || "")}" aria-label="Arrives (local time)"><input data-sf="arrTz" list="tz-list" value="${esc(s.arrTz || "")}" placeholder="Time zone" aria-label="Arrival time zone"${s.arrTz && !validTz(s.arrTz) ? ' aria-invalid="true"' : ""}>${isFlight ? f("arrTerm", "Terminal", ' class="sm"') : ""}</div>
    </div>
    <div class="leg-x">${f("seat", "Seat", ' class="sm"')}${f(isFlight ? "cabin" : "coach", isFlight ? "Cabin" : "Carriage / cabin", ' class="sm"')}${isFlight ? f("gate", "Gate", ' class="sm"') : ""}</div>
  </div>`;
}
const inp = (name, value, ph, extra = "") => `<label class="kxf"><span class="kxf-l">${esc(ph)}</span><span class="kx-sv wide"><input name="${name}" value="${esc(value ?? "")}"${extra}></span></label>`;
const num = (name, value, ph, unit = "") => `<label class="kxf"><span class="kxf-l">${esc(ph)}</span><span class="kx-sv"><input type="number" step="any" inputmode="decimal" name="${name}" value="${esc(value ?? "")}">${unit ? `<em>${esc(unit)}</em>` : ""}</span></label>`;
const dt = (name, value, ph) => `<label class="kxf"><span class="kxf-l">${esc(ph)}</span><span class="kx-sv wide"><input type="datetime-local" name="${name}" value="${esc(value ?? "")}"></span></label>`;
const ta = (name, value, ph, rows = 2) => `<label class="kxf wide"><span class="kxf-l">${esc(ph)}</span><textarea name="${name}" rows="${rows}">${esc(value ?? "")}</textarea></label>`;

R.panels.resedit = (ctx, p) => {
  const d = p.draft || {};
  const st = ctx.state;
  const trip = byId(st, "trip", d.tripId);
  const cur = d.currency || trip?.currency || hqOf(st).wealth.currency;
  const ppl = tripPeople(st, trip);
  const isNew = !!d._new;
  if (!d.type) {
    return `<div class="rse"><header class="rse-h"><div><div class="eyebrow">${esc(trip?.name || "Travel")}</div><h2>What did you book?</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
      <div class="kx-tiles rse-types" role="group" aria-label="Reservation type">${TYPE_TILES.map((o) => `<button type="button" class="kx-tile btn-tile" style="--tc:${o.color}" data-act="res-type" data-type="${o.v}"><span class="kx-tb">${icon(o.ico)}<b>${esc(o.label)}</b></span></button>`).join("")}</div>
      <p class="hint small">Or forward the confirmation email to your Inbox: Ash finds bookings there and asks you to confirm them.</p></div>`;
  }
  const ty = RES_TYPES[d.type] || RES_TYPES.other;
  const seg = SEGMENTED.has(d.type);
  const w = resWindow(d);
  let typeFields = "";
  if (seg) {
    typeFields = `<div class="rse-legs">${(d.segments || []).map((s, i) => legEditor(s, i, d)).join("")}</div>
      <div class="leg-add"><button type="button" class="btn sm" data-act="res-leg" data-how="connect">${icon("plus")}<span>Add a connection</span></button>${!(d.segments || []).some((s) => s.dir === "return") ? `<button type="button" class="btn sm" data-act="res-leg" data-how="return">${icon("swap")}<span>Add the return</span></button>` : ""}</div>
      ${d.type === "flight" ? more("Fare and bags", `<div class="rse-g">${inp("r.fareClass", d.fareClass, "Fare class")}${inp("r.carryOn", d.carryOn, "Carry-on")}${inp("r.personalItem", d.personalItem, "Personal item")}${inp("r.checked", d.checked, "Checked bags")}${dt("r.checkinOpens", d.checkinOpens, "Check-in opens")}${inp("r.loyalty", d.loyalty, "Loyalty programme")}</div>`) : ""}`;
  } else if (d.type === "lodging" || d.type === "cruise") {
    typeFields = `${dateRange({ start: w.start?.slice(0, 10) || trip?.start || "", end: w.end?.slice(0, 10) || trip?.end || "", names: ["rd.a", "rd.b"], label: "Stay", today: ctx.today })}
      <div class="rse-g">${`<label class="kxf"><span class="kxf-l">Check-in time</span><span class="kx-sv"><input type="time" name="rd.ti" value="${esc(d.checkIn || w.start?.slice(11, 16) || "15:00")}"></span></label>`}${`<label class="kxf"><span class="kxf-l">Checkout time</span><span class="kx-sv"><input type="time" name="rd.to" value="${esc(d.checkOut || w.end?.slice(11, 16) || "11:00")}"></span></label>`}
      ${stepper({ name: "r.guests", value: d.guests ?? (d.travelers?.length || 2), min: 1, max: 50, label: "Guests" })}</div>
      ${segmented({ name: "r.subtype", value: d.subtype || "hotel", label: "Kind of place", options: [["hotel", "Hotel"], ["rental", "Rental home"], ["airbnb", "Airbnb"], ["resort", "Resort"], ["hostel", "Hostel"], ["other", "Other"]] })}
      ${inp("r.location", d.location, "Address")}
      ${more("Rooms, contact and check-in", `<div class="rse-g">${inp("r.rooms", d.rooms, "Rooms")}${inp("r.beds", d.beds, "Beds")}${inp("r.phone", d.phone, "Phone", ' type="tel"')}${num("r.rating", d.rating, "Rating (out of 10)")}${num("r.reviews", d.reviews, "Reviews")}${num("r.deposit", d.deposit, "Security deposit", cur)}${inp("r.image", d.image, "Photo link (https)", ' type="url"')}</div>${ta("r.instructions", d.instructions, "Check-in instructions", 3)}<input type="hidden" name="r.amenities" value="${esc(JSON.stringify(d.amenities || []))}" data-json>`)}`;
  } else if (d.type === "car") {
    typeFields = `<div class="rse-g">${dt("r.start", d.start, "Pick up (local time)")}${dt("r.end", d.end, "Return (local time)")}${inp("r.location", d.location, "Pick-up place")}${inp("r.vehicleClass", d.vehicleClass, "Car class")}</div>
      ${peoplePick({ name: "r.drivers", value: d.drivers || ["me"], list: ppl.filter((x) => x.id !== "me"), label: "Drivers" })}
      ${more("Mileage, fuel, insurance and fees", `<div class="rse-g">${inp("r.vehicle", d.vehicle, "Model")}${inp("r.mileage", d.mileage, "Mileage")}${inp("r.fuel", d.fuel, "Fuel policy")}${inp("r.insurance", d.insurance, "Insurance")}${num("r.deposit", d.deposit, "Deposit", cur)}${num("r.driverFee", d.driverFee, "Extra driver fee", cur)}${num("r.fees", d.fees, "Other fees", cur)}</div>`)}`;
  } else {
    typeFields = `<div class="rse-g">${dt("r.start", d.start, "Starts (local time)")}${dt("r.end", d.end, "Ends (optional)")}${inp("r.venue", d.venue, d.type === "dining" ? "Restaurant" : "Venue")}${inp("r.location", d.location, "Address")}</div>
      ${more("Tickets and admission", `<div class="rse-g">${inp("r.category", d.category, "Category")}${inp("r.tickets", d.tickets, "Tickets")}</div>${ta("r.admission", d.admission, "Admission instructions")}`)}`;
  }
  const dupes = !isNew ? [] : duplicates("reservation", d, list(st, "reservation"));
  return `<form class="rse" data-form="resedit" style="--rc:${ty.color}">
    <header class="rse-h"><div><div class="eyebrow">${esc(trip?.name || "Travel")} · ${icon(ty.ico)} ${esc(ty.label)}</div><h2>${isNew ? `New ${esc(ty.label.toLowerCase())}` : esc(d.name || ty.label)}</h2></div>
      <span class="rse-hb">${isNew ? `<button type="button" class="btn xs ghost" data-act="res-type" data-type="">Change type</button>` : ""}<button type="button" class="x" data-close aria-label="Close">×</button></span></header>
    ${zoneList()}
    <div class="rse-body">
      <div class="rse-main">
        ${inp("r.name", d.name, seg ? "Name (e.g. Lisbon flights)" : d.type === "lodging" ? "Property name" : "Name", ' required maxlength="200" data-focus')}
        ${typeFields}
        ${peoplePick({ name: "r.travelers", value: d.travelers || [], list: ppl.filter((x) => x.id !== "me"), label: "Who's on it" })}
        <div class="rse-g">${inp("r.provider", d.provider, seg ? "Booked with" : "Booking site or provider")}${inp("r.confirmation", d.confirmation, "Confirmation number", ' maxlength="60" autocapitalize="characters"')}</div>
        ${segmented({ name: "r.status", value: d.status || "confirmed", label: "Status", options: [["confirmed", "Confirmed"], ["tentative", "Tentative"], ["waitlist", "Waitlist"], ["changed", "Changed"], ["cancelled", "Cancelled"]] })}
        <fieldset class="rse-cost"><legend>Cost</legend>
          <div class="rse-g">${num("r.estimate", d.estimate, "Estimated", "")}${num("r.actual", d.actual, "Actual", "")}<label class="kxf"><span class="kxf-l">Currency</span><span class="kx-sv"><input name="r.currency" value="${esc(cur)}" maxlength="3" autocapitalize="characters" list="cur-list"></span></label></div>
          <datalist id="cur-list">${["USD", "EUR", "GBP", "CAD", "MXN", "JPY", "AUD", "CHF", "SEK", "NOK", "DKK", "THB", "SGD", "AED"].map((c) => `<option value="${c}">`).join("")}</datalist>
          ${segmented({ name: "r.payment", value: d.payment || "unpaid", label: "Payment", options: [["unpaid", "Not paid"], ["deposit", "Deposit"], ["partial", "Part paid"], ["paid", "Paid"], ["refunded", "Refunded"], ["free", "Free"]] })}
          ${more("Who paid and how it splits", splitEditor({ name: "r.split", split: d.split || { mode: ppl.length > 1 ? "equal" : "payer", among: ppl.map((x) => x.id) }, people: ppl, currency: cur, totalFrom: d.actual != null ? "r.actual" : "r.estimate", payerName: "r.paidBy", paidBy: d.paidBy || "me" }), { open: false })}
        </fieldset>
        ${more("Booking link, cancellation and notes", `<div class="rse-g">${inp("r.url", d.url, "Booking link (https)", ' type="url"')}<label class="kxf"><span class="kxf-l">Booked on</span><span class="kx-sv"><input type="date" name="r.bookedOn" value="${esc(d.bookedOn || "")}"></span></label><label class="kxf"><span class="kxf-l">Free cancellation until</span><span class="kx-sv"><input type="date" name="r.cancelBy" value="${esc(d.cancelBy || "")}"></span></label></div>${ta("r.cancelPolicy", d.cancelPolicy, "Cancellation policy")}${ta("r.changePolicy", d.changePolicy, "Change policy")}${ta("r.notes", d.notes, "Notes", 3)}`)}
        ${dupes.length ? `<p class="rse-dup">${icon("alert")} This looks like ${esc(byId(st, "reservation", dupes[0].id)?.name || "another booking")} (${esc(dupes[0].why.join(", ").toLowerCase())}). Saving adds a second one.</p>` : ""}
      </div>
      <div class="rse-side" role="complementary" aria-label="Preview">${preview("res", resPreview(d, st, cur))}</div>
    </div>
    <footer class="rse-f">${!isNew ? `<button type="button" class="btn danger ghost" data-act="hq-del" data-kind="reservation" data-id="${esc(d.id)}">Delete</button>` : ""}<button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">${isNew ? "Add reservation" : "Save"}</button></footer>
  </form>`;
};
function resPreview(d, st, cur) {
  if (!d?.type) return "";
  return `<span class="kx-prev-l">Preview</span>${resCard({ ...d, name: d.name || RES_TYPES[d.type]?.label || "Reservation" }, { st, cur, open: false, actions: false })}`;
}
previews.res = (form) => {
  const p = H.panel();
  const d = readRes(form, p?.draft || {});
  return resPreview(d, H.state(), d.currency || "USD");
};
R.forms.resedit = (form) => {
  const p = H.panel();
  if (!p) return;
  const { _new, ...d } = readRes(form, p.draft);
  if (!d.name) { H.toast("Give it a name"); return; }
  if (d.currency) d.currency = d.currency.toUpperCase();
  // a flight's start and end come from its legs
  const w = resWindow(d);
  if (w.segs.length) { d.start = w.start; d.startTz = w.startTz; d.end = w.end; d.endTz = w.endTz; }
  if (d.split && d.split.mode === "payer") d.split = { mode: "payer", among: [d.paidBy || "me"] };
  const rec = saveRecord("reservation", d);
  if (rec) { H.closePanel(); H.toast(_new ? `${RES_TYPES[d.type]?.label || "Reservation"} added: it's on the itinerary` : "Saved"); }
};

export { tripPeople, STATUS as RES_STATUS, PAY as RES_PAY, tripLength };
