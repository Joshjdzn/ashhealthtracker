/* Ash HQ · Sprint 09: trip readiness on the trip's overview and the Travel dashboard, and the offline itinerary.

   The offline copy lives only in this browser (localStorage), only when you ask for it, one trip at a time. It holds
   times, titles and places (and addresses and phone numbers if you choose), never confirmation codes, costs,
   documents, people or notes. It's refreshed as the trip changes, removed two days after the trip ends, when the
   trip is deleted, cancelled or made private, when you sign out, or when you remove it. The service worker shows
   it when a page can't load for want of a connection; nothing else is stored for offline use. */
import { esc, icon, timeText, clock24, money, relDays, dateText } from "./kit.js";
import { tctx } from "./travelview.js"; // a cycle, used only at draw time (function declarations are ready)
import { tripState, resWindow, itinerary } from "./travel.js";
import { daysBetween } from "./recur.js";
import { hqOf } from "./records.js";
import { R, H, list, byId, isDemo } from "./registry.js";
import { readiness, offlineItinerary, offlineExpired } from "./readiness.js";
import { segmented } from "./ix.js";

const KEY = "ash.offline.v1";
export function getCopy() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } }
export function removeCopy() { try { localStorage.removeItem(KEY); } catch {} }
const canOffline = () => typeof navigator !== "undefined" && "serviceWorker" in navigator && (() => { try { return !!localStorage; } catch { return false; } })();
function buildCopy(st, trip, detail) {
  const c = offlineItinerary(trip, list(st, "reservation"), { detail });
  return { ...c, clock: clock24() ? "24" : "12" };
}
const sameCopy = (a, b) => JSON.stringify({ ...a, savedAt: 0 }) === JSON.stringify({ ...b, savedAt: 0 });
/** Save (or replace) the offline copy. → the copy, or null when it can't be kept */
export function saveCopy(st, trip, detail = "basic") {
  if (!trip || isDemo(trip) || trip.private || !canOffline()) return null;
  const c = buildCopy(st, trip, detail);
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { return null; }
  registerSW();
  return c;
}
let swAsked = false;
function registerSW() {
  if (swAsked || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  swAsked = true;
  navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => { swAsked = false; });
}

/* keep the copy current, and drop it when it should go (runs after every draw; one trip, cheap) */
R.onDraw = R.onDraw || [];
R.onDraw.push((ctx) => {
  wrapTravelMode();
  registerSW(); // the offline page (and push) need it; it caches no data
  const c = getCopy();
  if (!c?.tripId || !ctx?.state) return;
  const trip = byId(ctx.state, "trip", c.tripId);
  if (!trip && !(ctx.state.items?.trip || []).length) return; // records not loaded yet: decide next time
  if (offlineExpired(c, trip, ctx.today)) { removeCopy(); return; }
  const next = buildCopy(ctx.state, trip, c.detail);
  if (!sameCopy(next, c)) try { localStorage.setItem(KEY, JSON.stringify(next)); } catch {}
});
// signing out removes it (Sign out and clear this browser, and a remote wipe, clear all site storage anyway)
if (typeof document !== "undefined") document.addEventListener("submit", (e) => { if (/\/logout/.test(e.target?.getAttribute?.("action") || "")) removeCopy(); }, true);

/* ── the readiness card ── */
const ST = { warn: ["alert", "To check"], todo: ["target", "To do"], unknown: ["help", "Not recorded"], ready: ["check", "Ready"], info: ["clock", ""] };
const ORDER = { warn: 0, todo: 1, unknown: 2, ready: 3, info: 4 };
export function readinessOf(t, trip) {
  return readiness(trip, { reservations: t.reservations, docs: t.docs, expenses: t.expenses, peers: t.peers, tasks: list(t.st, "task"), events: list(t.st, "event"), bills: list(t.st, "bill"), rates: t.rates, cur: t.cur, today: t.today, money: (v, c) => money(v, c), bridged: list(t.st, "bridged") });
}
export function readySummary(r) {
  const n = r.counts;
  return `${n.ready} of ${r.applicable} ready${n.warn ? ` · ${n.warn} to check` : ""}${n.todo ? ` · ${n.todo} to do` : ""}`;
}
export function readinessCard(t, trip) {
  const r = readinessOf(t, trip);
  const rows = [...r.checks].sort((a, b) => ORDER[a.state] - ORDER[b.state]);
  const href = (c) => `#/trip?id=${encodeURIComponent(trip.id)}&tab=${c.tab}`;
  return `<section class="card trd" aria-labelledby="trd-h">
    <div class="cardhead"><h2 id="trd-h" data-ico="check">Ready to go</h2><span class="trd-sum">${esc(readySummary(r))}</span></div>
    <ul class="trd-list">${rows.map((c) => `<li class="trd-i is-${c.state}"><a href="${href(c)}"><span class="trd-st" aria-hidden="true">${icon(ST[c.state][0])}</span><span class="trd-t"><b>${esc(c.label)}${ST[c.state][1] ? `<span class="sr-only">: ${ST[c.state][1]}</span>` : ""}</b><span>${esc(c.detail)}</span></span></a></li>`).join("")}</ul>
    <p class="hint small">Worked out from your bookings, documents, lists, calendar and costs each time you look. Nothing is scored or stored, and “Not recorded” means Ash has nothing to go on, not that something is wrong.</p>
    ${offlineBlock(t, trip)}
  </section>`;
}

function offlineBlock(t, trip) {
  const c = getCopy();
  const mine = c?.tripId === trip.id;
  if (!canOffline()) return `<div class="toff"><p class="hint small">${icon("download")} This browser can't keep an offline copy.</p></div>`;
  if (isDemo(trip)) return `<div class="toff"><p class="hint small">${icon("download")} Sample trips can't be kept offline.</p></div>`;
  if (trip.private) return `<div class="toff"><p class="hint small">${icon("lock")} Private trips aren't kept offline.</p></div>`;
  if (mine) {
    const at = new Date(c.savedAt);
    return `<div class="toff on"><span class="toff-i" aria-hidden="true">${icon("download")}</span><div class="toff-t"><b>Kept offline on this device</b><span>${c.detail === "addresses" ? "Times, places, addresses and phone numbers" : "Times and places"} · updated ${esc(at.toLocaleDateString(undefined, { month: "short", day: "numeric" }))} ${esc(timeText(`${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`))} · removed ${esc(c.keepUntil)}</span></div>
      <div class="toff-a"><button type="button" class="btn sm ghost" data-act="toff-open">${icon("file")}<span>Preview</span></button><button type="button" class="btn sm ghost danger" data-act="toff-remove">Remove</button></div></div>`;
  }
  return `<form class="toff" data-form="toff-save" data-trip="${esc(trip.id)}"><span class="toff-i" aria-hidden="true">${icon("download")}</span>
    <div class="toff-t"><b>Keep the itinerary offline on this device</b><span>For when there's no signal abroad. Never confirmation codes, costs, documents, people or notes; removed two days after the trip or when you sign out.${c?.tripId ? ` Replaces the copy of ${esc(c.name)}.` : ""}</span>
      ${segmented({ name: "detail", value: "basic", size: "sm", label: "What to keep", options: [["basic", "Times and places"], ["addresses", "Also addresses and phone numbers"]] })}</div>
    <div class="toff-a"><button class="btn sm primary">${icon("download")}<span>Keep offline</span></button></div></form>`;
}
R.forms["toff-save"] = (f) => {
  const trip = byId(H.state(), "trip", f.dataset.trip);
  const detail = f.querySelector('input[name="detail"]:checked')?.value === "addresses" ? "addresses" : "basic";
  const c = saveCopy(H.state(), trip, detail);
  H.toast(c ? "Kept offline on this device" : "This browser couldn't keep it");
  H.render();
};
R.acts["toff-remove"] = () => { removeCopy(); H.toast("Removed from this device"); H.render(); return false; };
R.acts["toff-open"] = () => { H.openPanel({ kind: "toffview" }); return false; };
/** What the offline page will show, exactly (so you can check what's kept). */
R.panels.toffview = () => {
  const c = getCopy();
  if (!c) return `<div class="rse"><header class="rse-h"><h2>Offline copy</h2><button type="button" class="x" data-close aria-label="Close">×</button></header><p class="hint">Nothing is kept on this device.</p></div>`;
  const days = c.days.filter((d) => d.items.length);
  return `<div class="rse"><header class="rse-h"><div><div class="eyebrow">What this device keeps offline</div><h2>${esc(c.name)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <p class="hint small">This is everything in the offline copy. It shows when a page can't load for want of a connection.</p>
    ${days.map((d) => `<h3 class="toff-d">${esc(d.date)}</h3><ul class="toff-l">${d.items.map((x) => `<li><span>${esc(timeText(x.time))}${x.end ? `–${esc(timeText(x.end))}${x.endDay ? ` (${esc(x.endDay)})` : ""}` : ""}</span><b>${esc(x.title)}</b>${x.place ? `<em>${esc(x.place)}</em>` : ""}${x.address ? `<em>${esc(x.address)}</em>` : ""}${x.phone ? `<em>${esc(x.phone)}</em>` : ""}</li>`).join("")}</ul>`).join("") || `<p class="hint">Nothing on the itinerary yet.</p>`}
    <footer class="rse-f"><button type="button" class="btn" data-close>Close</button></footer></div>`;
};

/* Travel Mode: keeping the itinerary offline is offered there too (it's per device, so it's not saved in settings).
   tripplan.js registers the panel after this module loads, so the wrap happens on the first draw. */
let tmodeWrapped = false;
function wrapTravelMode() {
  if (tmodeWrapped || !R.panels.tmode || !R.forms.tmode) return;
  tmodeWrapped = true;
  const basePanel = R.panels.tmode, baseForm = R.forms.tmode;
  R.panels.tmode = (ctx, p) => {
    const html = basePanel(ctx, p);
    const c = getCopy(), trip = byId(ctx.state, "trip", p.trip);
    if (!canOffline() || !trip || isDemo(trip) || trip.private) return html;
    const row = `<label class="kx-tog"><input type="checkbox" role="switch" name="offline"${c?.tripId === p.trip ? " checked" : ""}><i></i><span><b>Keep the itinerary offline on this device</b><small>Times and places only, for when there's no signal. This device only; removed two days after the trip.</small></span></label>`;
    return html.replace(`<footer class="rse-f">`, `${row}<footer class="rse-f">`);
  };
  R.forms.tmode = async (f) => {
    const box = f.elements.offline;
    if (box) {
      const trip = byId(H.state(), "trip", f.dataset.trip);
      if (box.checked && getCopy()?.tripId !== trip?.id) saveCopy(H.state(), trip, "basic");
      if (!box.checked && getCopy()?.tripId === trip?.id) removeCopy();
    }
    return baseForm(f);
  };
}

/* ── the Overview's trip card: only while a trip is close (14 days) or under way; it replaces the Travel widget then ── */
R.ovContext.push({
  id: "trip", covers: ["travel"],
  render: (ctx) => {
    if (hqOf(ctx.state).departments.travel === false) return "";
    const t = tctx(ctx);
    const trip = t.trips.filter((x) => x.start && !x.private && ["planned", "booked", "active"].includes(tripState(x, t.today)) && daysBetween(t.today, x.start) <= 14 && (x.end || x.start) >= t.today)
      .sort((a, b) => a.start.localeCompare(b.start))[0];
    if (!trip) return "";
    const r = readinessOf(t, trip);
    const away = trip.start <= t.today;
    const res = t.reservations.filter((x) => x.tripId === trip.id && x.status !== "cancelled");
    const next = res.map((x) => ({ x, w: resWindow(x) })).filter((y) => y.w.start && y.w.start.slice(0, 10) >= t.today).sort((a, b) => a.w.start.localeCompare(b.w.start))[0];
    const todayItems = away ? (itinerary(trip, res).days.find((d) => d.date === t.today)?.items || []).filter((i) => i.kind !== "stay").slice(0, 4) : [];
    const href = `#/trip?id=${encodeURIComponent(trip.id)}`;
    return `<section class="card ovc-trip" style="--acc:var(--a-travel)" aria-label="Trip">
      <a class="ovc-main" href="${href}"><span class="ovc-i" aria-hidden="true">${icon("plane")}</span>
        <span class="ovc-t"><small>${away ? `Day ${daysBetween(trip.start, t.today) + 1} of ${daysBetween(trip.start, trip.end || trip.start) + 1}` : esc(relDays(trip.start, t.today))}</small><b>${esc(trip.name)}</b></span></a>
      ${todayItems.length ? `<ul class="ovc-today">${todayItems.map((i) => `<li><span>${esc(timeText(i.time))}</span>${esc(i.title)}</li>`).join("")}</ul>`
        : next ? `<a class="ovc-next" href="${href}&tab=reservations"><small>Next booking</small><b>${esc(next.x.name)}</b><em>${esc(dateText(next.w.start.slice(0, 10), t.today))}${next.w.start.length > 10 ? ` · ${esc(timeText(next.w.start.slice(11, 16)))}` : ""}</em></a>` : ""}
      <a class="ovc-ready${r.counts.warn ? " warn" : ""}" href="${href}">${icon(r.counts.warn ? "alert" : "check")}<span><small>Ready to go</small><b>${esc(readySummary(r))}</b></span></a>
    </section>`;
  },
});
