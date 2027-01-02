/* ──────────────────────────────────────────────────────────────────────────
   Sharing a trip (Sprint 07, milestone 13). You pick exactly what goes; the
   preview is the thing that's shared, byte for byte.

   A share is a frozen copy of the parts you ticked — never a live view of
   Ash HQ. It can leave as a calendar file, plain text or a printout, which
   you send yourself, or as a private link that expires and can be revoked.
   A link shows only the copy; it can't reach your account, other trips,
   your money, email, health or documents. Identity documents are never in
   a share, and neither are files.

   Pure: the page builds and previews it, the server checks it again
   (cleanShare) and draws the same HTML for the link (shareHtml).
   ────────────────────────────────────────────────────────────────────────── */
import { itinerary, resWindow, RES_TYPES, tripLength } from "./travel.js";
import { cleanCard, cardBody } from "./emergency.js";

export const SHARE_PARTS = {
  itinerary: { label: "Day-by-day plan", on: true, hint: "Times and places of plans and bookings" },
  bookings: { label: "Bookings", on: true, hint: "Flights, stays, cars and tables: when and where" },
  confirmations: { label: "Confirmation numbers", on: false, hint: "Anyone with the share could use these to manage a booking" },
  stays: { label: "Where you're staying", on: true, hint: "Names, addresses and check-in times" },
  packing: { label: "Packing list", on: false, hint: "The shared items and the recipient's own" },
  money: { label: "Shared costs summary", on: false, hint: "Totals and who owes whom on this trip only" },
  highlights: { label: "Highlights", on: false, hint: "Your favourite moments, without your private reflections" },
};
const clip = (s, n = 200) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
const hm = (dt) => (dt && dt.length >= 16 ? dt.slice(11, 16) : "");

/**
 * Build the copy from a trip and the parts chosen. names: id → name (only for the people on the trip).
 * money: the trip's money summary (from tripCosts), included only if chosen.
 */
export function buildShare(trip, { reservations = [], names = {}, money = null, parts = {}, recipient = "", forWho = "" } = {}) {
  const on = (k) => parts[k] ?? SHARE_PARTS[k].on;
  const res = reservations.filter((r) => r.tripId === trip.id && r.status !== "cancelled" && !r.archived);
  const len = tripLength(trip);
  const out = { v: 1, title: clip(trip.name, 120), start: trip.start || null, end: trip.end || null, days: len.days, destinations: (trip.destinations || []).map((d) => clip([d.name, d.country].filter(Boolean).join(", "), 120)).slice(0, 20), people: ["me", ...(trip.with || [])].map((id) => clip(names[id] || (id === "me" ? "Me" : ""), 60)).filter(Boolean).slice(0, 20), tz: clip(trip.destTz || "", 60), recipient: clip(recipient, 60), parts: [] };
  if (on("itinerary") && trip.start) {
    out.parts.push("itinerary");
    out.plan = itinerary(trip, res).days.map((d) => ({ date: d.date, items: d.items.filter((x) => x.kind !== "stay" && !x.plan?.alt && x.plan?.status !== "skipped").map((x) => ({ time: x.time || "", end: x.end || "", title: clip(x.title, 140), place: clip(x.plan?.location || x.res?.venue || "", 120) })).slice(0, 40) })).slice(0, 60);
  }
  if (on("bookings")) {
    out.parts.push("bookings");
    out.bookings = res.filter((r) => r.type !== "lodging" && r.type !== "cruise").map((r) => {
      const w = resWindow(r);
      return { type: RES_TYPES[r.type]?.label || "Booking", name: clip(r.name, 140), start: clip(w.start || "", 16), end: clip(w.end || "", 16), legs: (r.segments || []).map((s) => ({ what: clip([s.carrier, s.number].filter(Boolean).join(" "), 30), from: clip(s.from || s.fromName, 60), to: clip(s.to || s.toName, 60), dep: clip(s.dep || "", 16), arr: clip(s.arr || "", 16) })).slice(0, 12), place: clip(r.venue || r.location || "", 160), ...(on("confirmations") && r.confirmation ? { ref: clip(r.confirmation, 60) } : {}) };
    }).slice(0, 80);
  }
  if (on("stays")) {
    out.parts.push("stays");
    out.stays = res.filter((r) => r.type === "lodging" || r.type === "cruise").map((r) => { const w = resWindow(r); return { name: clip(r.name, 140), address: clip(r.location || "", 200), checkIn: clip(w.start || "", 16), checkOut: clip(w.end || "", 16), ...(on("confirmations") && r.confirmation ? { ref: clip(r.confirmation, 60) } : {}) }; }).slice(0, 30);
  }
  if (on("packing")) {
    out.parts.push("packing");
    out.packing = (trip.packing || []).filter((x) => !x.who || x.who === forWho).map((x) => ({ text: clip(x.text, 120), qty: x.qty > 1 ? x.qty : undefined, group: clip(x.group || "", 40) })).slice(0, 200);
  }
  if (on("money") && money) {
    out.parts.push("money");
    out.money = { currency: clip(money.currency, 3), total: money.total ?? null, estimated: !!money.hasEstimates, balances: [...Object.entries(money.owedToMe || {}).map(([id, v]) => ({ who: clip(names[id] || "Someone", 60), owes: "Me", amount: v })), ...Object.entries(money.iOwe || {}).map(([id, v]) => ({ who: "Me", owes: clip(names[id] || "Someone", 60), amount: v }))] };
  }
  if (on("highlights")) {
    out.parts.push("highlights");
    out.highlights = (trip.highlights || []).map((h) => ({ title: clip(h.title, 140), kind: clip(h.kind, 20), rating: h.rating || undefined })).slice(0, 60);
  }
  return out;
}

/* ── checking a copy that arrives at the server ── */
const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isDT = (s) => s === "" || (typeof s === "string" && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(s));
const isT = (s) => s === "" || (typeof s === "string" && /^\d{2}:\d{2}$/.test(s));
const num = (v) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e10 ? Math.round(v * 100) / 100 : null);
const arr = (v, max, fn) => (Array.isArray(v) ? v.slice(0, max).map(fn).filter(Boolean) : undefined);
/** Only the known shape survives, every string capped; anything else is dropped. */
export function cleanShare(p) {
  if (p?.kind === "emergency") return cleanCard(p); // an emergency card (emergency.js) travels the same way as a trip share
  if (!p || typeof p !== "object" || p.v !== 1) return null;
  const out = { v: 1, title: clip(p.title, 120) || "Trip", start: isDate(p.start) ? p.start : null, end: isDate(p.end) ? p.end : null, days: Number.isInteger(p.days) && p.days > 0 && p.days < 400 ? p.days : null, destinations: arr(p.destinations, 20, (x) => clip(x, 120)) || [], people: arr(p.people, 20, (x) => clip(x, 60)) || [], tz: clip(p.tz, 60), recipient: clip(p.recipient, 60), parts: (arr(p.parts, 10, (x) => (SHARE_PARTS[x] ? x : null)) || []) };
  if (out.parts.includes("itinerary")) out.plan = arr(p.plan, 60, (d) => (isDate(d?.date) ? { date: d.date, items: arr(d.items, 40, (i) => ({ time: isT(i?.time) ? i.time : "", end: isT(i?.end) ? i.end : "", title: clip(i?.title, 140), place: clip(i?.place, 120) })) || [] } : null)) || [];
  if (out.parts.includes("bookings")) out.bookings = arr(p.bookings, 80, (b) => ({ type: clip(b?.type, 30), name: clip(b?.name, 140), start: isDT(b?.start) ? b.start : "", end: isDT(b?.end) ? b.end : "", place: clip(b?.place, 160), legs: arr(b?.legs, 12, (l) => ({ what: clip(l?.what, 30), from: clip(l?.from, 60), to: clip(l?.to, 60), dep: isDT(l?.dep) ? l.dep : "", arr: isDT(l?.arr) ? l.arr : "" })) || [], ...(out.parts.includes("confirmations") && b?.ref ? { ref: clip(b.ref, 60) } : {}) })) || [];
  if (out.parts.includes("stays")) out.stays = arr(p.stays, 30, (s) => ({ name: clip(s?.name, 140), address: clip(s?.address, 200), checkIn: isDT(s?.checkIn) ? s.checkIn : "", checkOut: isDT(s?.checkOut) ? s.checkOut : "", ...(out.parts.includes("confirmations") && s?.ref ? { ref: clip(s.ref, 60) } : {}) })) || [];
  if (out.parts.includes("packing")) out.packing = arr(p.packing, 200, (x) => ({ text: clip(x?.text, 120), qty: Number.isInteger(x?.qty) && x.qty > 1 && x.qty < 1000 ? x.qty : undefined, group: clip(x?.group, 40) })) || [];
  if (out.parts.includes("money") && p.money) out.money = { currency: /^[A-Z]{3}$/.test(p.money.currency) ? p.money.currency : "USD", total: num(p.money.total), estimated: p.money.estimated === true, balances: arr(p.money.balances, 30, (b) => ({ who: clip(b?.who, 60), owes: clip(b?.owes, 60), amount: num(b?.amount) })) || [] };
  if (out.parts.includes("highlights")) out.highlights = arr(p.highlights, 60, (h) => ({ title: clip(h?.title, 140), kind: clip(h?.kind, 20), rating: Number.isInteger(h?.rating) && h.rating >= 1 && h.rating <= 5 ? h.rating : undefined })) || [];
  return out;
}

/* ── how it reads ── */
const E = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dname = (k) => { if (!k) return ""; const [y, m, d] = k.slice(0, 10).split("-").map(Number); const dt = new Date(Date.UTC(y, m - 1, d)); return `${WD[dt.getUTCDay()]} ${MO[m - 1]} ${d}`; };
const t12 = (t) => { if (!t) return ""; const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`; };
const when = (dt) => (dt ? `${dname(dt)}${hm(dt) && hm(dt) !== "00:00" ? `, ${t12(hm(dt))}` : ""}` : "");
const fmtMoney = (v, c) => { try { return new Intl.NumberFormat("en-US", { style: "currency", currency: c }).format(v); } catch { return `${v} ${c}`; } };

/** The copy as an HTML fragment (the preview, and the body of the link's page). Everything is escaped. */
export function shareBody(p) {
  if (p?.kind === "emergency") return cardBody(p);
  const h = [];
  h.push(`<div class="sh-h"><h1>${E(p.title)}</h1><p>${E([p.destinations.join(" · "), p.start ? `${dname(p.start)}${p.end && p.end !== p.start ? ` – ${dname(p.end)}` : ""}` : "", p.people.length ? `with ${p.people.join(", ")}` : ""].filter(Boolean).join(" · "))}</p>${p.tz ? `<p class="sh-tz">Times are local (${E(p.tz)}).</p>` : ""}</div>`);
  if (p.stays?.length) h.push(`<section><h2>Where we're staying</h2><ul>${p.stays.map((s) => `<li><b>${E(s.name)}</b>${s.address ? `<span>${E(s.address)}</span>` : ""}<span>${E([s.checkIn ? `Check in ${when(s.checkIn)}` : "", s.checkOut ? `check out ${when(s.checkOut)}` : ""].filter(Boolean).join(" · "))}</span>${s.ref ? `<span>Ref ${E(s.ref)}</span>` : ""}</li>`).join("")}</ul></section>`);
  if (p.bookings?.length) h.push(`<section><h2>Bookings</h2><ul>${p.bookings.map((b) => `<li><b>${E(b.type)} · ${E(b.name)}</b>${b.legs?.length ? b.legs.map((l) => `<span>${E([l.what, `${l.from} → ${l.to}`, when(l.dep), l.arr ? `lands ${when(l.arr)}` : ""].filter(Boolean).join(" · "))}</span>`).join("") : `<span>${E([when(b.start), b.place].filter(Boolean).join(" · "))}</span>`}${b.ref ? `<span>Ref ${E(b.ref)}</span>` : ""}</li>`).join("")}</ul></section>`);
  if (p.plan?.length) h.push(`<section><h2>Day by day</h2>${p.plan.map((d, i) => `<div class="sh-day"><h3>Day ${i + 1} · ${E(dname(d.date))}</h3>${d.items.length ? `<ul>${d.items.map((x) => `<li>${x.time ? `<time>${E(t12(x.time))}${x.end ? `–${E(t12(x.end))}` : ""}</time>` : ""}<b>${E(x.title)}</b>${x.place ? `<span>${E(x.place)}</span>` : ""}</li>`).join("")}</ul>` : `<p>Free day</p>`}</div>`).join("")}</section>`);
  if (p.packing?.length) h.push(`<section><h2>Packing</h2><ul class="sh-cols">${p.packing.map((x) => `<li>${x.qty ? `${x.qty} × ` : ""}${E(x.text)}</li>`).join("")}</ul></section>`);
  if (p.money) h.push(`<section><h2>Shared costs</h2><p>Total so far: <b>${E(p.money.total != null ? fmtMoney(p.money.total, p.money.currency) : "—")}</b>${p.money.estimated ? " (includes estimates)" : ""}</p>${p.money.balances.length ? `<ul>${p.money.balances.map((b) => `<li>${E(b.who)} owes ${E(b.owes)} ${E(b.amount != null ? fmtMoney(b.amount, p.money.currency) : "")}</li>`).join("")}</ul>` : "<p>All square.</p>"}</section>`);
  if (p.highlights?.length) h.push(`<section><h2>Highlights</h2><ul>${p.highlights.map((x) => `<li><b>${E(x.title)}</b>${x.rating ? `<span>${"★".repeat(x.rating)}</span>` : ""}</li>`).join("")}</ul></section>`);
  return h.join("");
}
/** A standalone page (the link, or a printout): no scripts, nothing loaded from anywhere. */
export function shareHtml(p, { expires = null } = {}) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer"><title>${E(p.title)}</title>
<style>:root{color-scheme:light dark;--bg:#f5f6f8;--card:#fff;--t1:#14171e;--t2:#4a5160;--line:#e3e6eb;--acc:#6f9a1e}@media(prefers-color-scheme:dark){:root{--bg:#0d0f13;--card:#16191f;--t1:#eef0f4;--t2:#a5acba;--line:#262a33;--acc:#b5db6e}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--t1);font:15px/1.5 -apple-system,"Segoe UI",system-ui,sans-serif}main{max-width:720px;margin:0 auto;padding:28px 18px 48px}
.sh-h h1{margin:0 0 4px;font-size:30px;letter-spacing:-.02em}.sh-h p{margin:0;color:var(--t2)}.sh-tz{font-size:13px}section{margin-top:22px;padding:18px 20px;border-radius:16px;background:var(--card);border:1px solid var(--line)}
h2{margin:0 0 10px;font-size:17px}h3{margin:14px 0 6px;font-size:14px;color:var(--acc)}ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}li{display:flex;flex-direction:column}li span,li time{color:var(--t2);font-size:13.5px}
.sh-day li{flex-direction:row;flex-wrap:wrap;gap:4px 10px}.sh-day time{min-width:110px;font-variant-numeric:tabular-nums}.sh-cols{grid-template-columns:repeat(auto-fill,minmax(180px,1fr))}footer{margin-top:24px;color:var(--t2);font-size:12.5px}@media print{section{break-inside:avoid}}</style></head>
<body><main>${shareBody(p)}<footer>Shared from Ash HQ${expires ? ` · this link stops working ${E(dname(expires.slice(0, 10)))}` : ""}. ${p.kind === "emergency" ? "A copy of selected emergency details only. It contacts no one by itself." : "A copy of selected trip details only."}</footer></main></body></html>`;
}
/** Plain text, to paste into a message. */
export function shareText(p) {
  const L = [p.title, [p.destinations.join(", "), p.start ? `${dname(p.start)}${p.end ? ` – ${dname(p.end)}` : ""}` : ""].filter(Boolean).join(" · ")];
  if (p.tz) L.push(`Times are local (${p.tz}).`);
  if (p.stays?.length) { L.push("", "STAYING"); for (const s of p.stays) L.push(`${s.name}${s.address ? ` — ${s.address}` : ""}${s.checkIn ? ` (in ${when(s.checkIn)}${s.checkOut ? `, out ${when(s.checkOut)}` : ""})` : ""}${s.ref ? ` · ref ${s.ref}` : ""}`); }
  if (p.bookings?.length) { L.push("", "BOOKINGS"); for (const b of p.bookings) L.push(`${b.type}: ${b.name}${b.legs?.length ? ` — ${b.legs.map((l) => `${l.what} ${l.from}→${l.to} ${when(l.dep)}`).join("; ")}` : b.start ? ` — ${when(b.start)}` : ""}${b.ref ? ` · ref ${b.ref}` : ""}`); }
  if (p.plan?.length) { L.push("", "DAY BY DAY"); p.plan.forEach((d, i) => { L.push(`Day ${i + 1}, ${dname(d.date)}`); for (const x of d.items) L.push(`  ${x.time ? `${t12(x.time)} ` : ""}${x.title}${x.place ? ` (${x.place})` : ""}`); }); }
  if (p.packing?.length) { L.push("", "PACKING"); for (const x of p.packing) L.push(`- ${x.qty ? `${x.qty} × ` : ""}${x.text}`); }
  if (p.money) { L.push("", `SHARED COSTS: ${p.money.total != null ? fmtMoney(p.money.total, p.money.currency) : "—"}`); for (const b of p.money.balances) L.push(`${b.who} owes ${b.owes} ${fmtMoney(b.amount, p.money.currency)}`); }
  return L.join("\n");
}
/** A calendar file of the plan (floating local times in the trip's zone when it's known). */
export function shareIcs(p, { now = new Date() } = {}) {
  const esc = (s) => String(s || "").replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
  const stamp = now.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Ash HQ//Trip share//EN", "CALSCALE:GREGORIAN"];
  let n = 0;
  for (const d of p.plan || []) for (const x of d.items) {
    if (!x.time) continue;
    const ds = d.date.replace(/-/g, "");
    const tz = p.tz ? `;TZID=${p.tz}` : "";
    L.push("BEGIN:VEVENT", `UID:${ds}-${n++}-${esc(p.title).slice(0, 20).replace(/\W/g, "")}@ash-hq-share`, `DTSTAMP:${stamp}`, `DTSTART${tz}:${ds}T${x.time.replace(":", "")}00`);
    if (x.end && x.end > x.time) L.push(`DTEND${tz}:${ds}T${x.end.replace(":", "")}00`);
    L.push(`SUMMARY:${esc(x.title)}`);
    if (x.place) L.push(`LOCATION:${esc(x.place)}`);
    L.push("END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return L.join("\r\n");
}
