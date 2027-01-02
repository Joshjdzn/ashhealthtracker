/* ──────────────────────────────────────────────────────────────────────────
   What the calendar shows, gathered from every department: pure functions
   of state and dates (no DOM), so they're shared with tests. calendar.js
   draws them.
   ────────────────────────────────────────────────────────────────────────── */
import { bridgedCalItem } from "./ecosystem.js";
import { list, byId } from "./registry.js";
import { hqOf } from "./records.js";
import { eventsBetween, blocksOn } from "./time.js";
import { renewalsSoon, datesSoon, routineState, occurrences, travelDays } from "./lifestyle.js";
import { addDays, daysBetween, toMin, nowKey, isKey } from "./recur.js";
import { timeText, money } from "./kit.js";
import { eventStyle, KIND_STYLE, isSpecular } from "./calstyle.js";
import { zonedToUtc, RES_TYPES, resWindow } from "./travel.js";
import { finCalendar } from "./wealth2.js";

/* ── colours ───────────────────────────────────────────────────────────── */

const KIND_COLOR = Object.fromEntries(Object.entries(KIND_STYLE).map(([k, v]) => [k, v.color]));
/** An event's colour: its category's (yours, else the built-in default, else its group's); an event with no category keeps its own. */
export function eventColor(hq, ev, opts = {}) {
  return eventStyle(hq, ev, { colorBy: hq?.calendar?.colorBy, ...opts }).color;
}

/* ── gathering ─────────────────────────────────────────────────────────── */

export const SOURCES = [
  ["tasks", "Tasks"], ["chores", "Home tasks"], ["renewals", "Renewals"], ["bills", "Bills"],
  ["trips", "Trips"], ["reservations", "Bookings"], ["money", "Money dates"], ["birthdays", "Dates"], ["milestones", "Milestones"], ["blocks", "Time blocks"],
  ["linked", "Other apps"], // Sprint 10: read-only copies from Specular HQ and Entertainment OS (Ecosystem Bridge)
];

/**
 * Everything dated between a and b (inclusive), as calendar items:
 * { key, kind, date, end, s, f, title, sub, color, rk, id, rec, drag, href }
 * s/f are minutes (null = all day). `end` is the last day a multi-day item covers.
 */
export function calendarItems(st, a, b, show = hqOf(st).calendar.show, { calColor = null } = {}) {
  const hq = hqOf(st);
  const out = [];
  const colorBy = hq.calendar?.colorBy || "category";
  for (const o of eventsBetween(list(st, "event"), a, b)) {
    if (o.end < a || o.date > b) continue;
    const ev = o.ev;
    out.push({
      key: o.id, kind: "event", date: o.date, end: o.end, s: o.allDay ? null : o.start, f: o.allDay ? null : o.finish,
      title: ev.title, sub: ev.location || ev.category || "", ...(({ color, ico, cat }) => ({ color, ico, cat }))(eventStyle(hq, ev, { colorBy, calColor })), rk: "event", id: ev.id, rec: ev,
      // a Google event with guests, or a repeating one, is changed from its details (with a preview), not by dragging
      drag: !o.allDay && !ev.extId && !ev.sub && !(ev.gcal && (ev.recur || ev.of || (ev.attendees || []).some((x) => !x.self))), google: !!ev.gcal, specular: isSpecular(hq, ev), tentative: ev.status === "tentative", recurs: !!ev.recur, imported: !!ev.extId, readOnly: !!ev.sub, feed: ev.feed || "",
    });
  }
  const tasks = list(st, "task").filter((t) => t.status === "open");
  for (const t of tasks) {
    if (t.scheduledFor && t.scheduledFor.slice(0, 10) >= a && t.scheduledFor.slice(0, 10) <= b) {
      const s = toMin(t.scheduledFor.slice(11, 16));
      out.push({ key: `tb-${t.id}`, kind: "task", date: t.scheduledFor.slice(0, 10), end: t.scheduledFor.slice(0, 10), s, f: s + (t.scheduledMin || t.estimateMin || 30), title: t.title, sub: "Task block", color: KIND_COLOR.task, ico: KIND_STYLE.task.ico, rk: "task", id: t.id, rec: t });
    }
    if (show.tasks && t.type !== "idea" && t.due && t.due >= a && t.due <= b) {
      out.push({ key: `td-${t.id}`, kind: "task", date: t.due, end: t.due, s: null, f: null, title: t.title, sub: t.dueTime ? `Due ${timeText(t.dueTime)}` : "Due", color: KIND_COLOR.task, ico: KIND_STYLE.task.ico, rk: "task", id: t.id, rec: t, due: true });
    }
  }
  if (show.chores) {
    const today = nowKey();
    for (const c of list(st, "chore")) {
      const rs = routineState(c, today);
      if (rs.dueOn && rs.dueOn >= a && rs.dueOn <= b && rs.state !== "paused") out.push({ key: `ch-${c.id}`, kind: "chore", date: rs.dueOn, end: rs.dueOn, s: null, f: null, title: c.title, sub: c.area || "Home", color: KIND_COLOR.chore, ico: KIND_STYLE.chore.ico, rk: "chore", id: c.id, rec: c, href: "#/home" });
    }
  }
  if (show.renewals) for (const x of renewalsSoon(list(st, "renewal"), a, daysBetween(a, b))) if (x.due >= a && x.due <= b) out.push({ key: `rn-${x.r.id}`, kind: "renewal", date: x.due, end: x.due, s: null, f: null, title: x.r.title, sub: "Renewal", color: KIND_COLOR.renewal, ico: KIND_STYLE.renewal.ico, rk: "renewal", id: x.r.id, rec: x.r, href: "#/admin" });
  if (show.bills) for (const bl of list(st, "bill")) {
    if (bl.status !== "active" || !isKey(bl.due)) continue;
    const dates = bl.recur ? occurrences(bl.recur, bl.due, a, b) : bl.due >= a && bl.due <= b ? [bl.due] : [];
    for (const k of dates) out.push({ key: `bl-${bl.id}@${k}`, kind: "bill", date: k, end: k, s: null, f: null, title: bl.name, sub: bl.autopay ? "Autopay" : "Bill due", color: KIND_COLOR.bill, ico: KIND_STYLE.bill.ico, rk: "bill", id: bl.id, rec: bl, href: bl.kind === "subscription" ? "#/subscriptions" : "#/bills" });
  }
  if (show.trips) for (const t of list(st, "trip")) {
    if (t.status === "cancelled" || t.status === "idea" || !t.start) continue;
    const end = t.end || t.start;
    if (end < a || t.start > b) continue;
    out.push({ key: `tr-${t.id}`, kind: "trip", date: t.start, end, s: null, f: null, title: t.name, sub: t.destination || "Trip", color: KIND_COLOR.trip, ico: KIND_STYLE.trip.ico, rk: "trip", id: t.id, rec: t, href: `#/trip?id=${encodeURIComponent(t.id)}` });
  }
  if (show.reservations) for (const r of list(st, "reservation")) {
    if (r.status === "cancelled" || r.archived) continue;
    for (const x of resItems(r)) if (x.date <= b && x.end >= a) out.push({ ...x, kind: "reservation", rk: "reservation", id: r.id, rec: r, href: r.tripId ? `#/trip?id=${encodeURIComponent(r.tripId)}&tab=reservations` : "#/travel" });
  }
  if (show.money) {
    const fin = finCalendar({ bills: list(st, "bill").filter((x) => x.status === "trial"), accounts: list(st, "account"), loans: list(st, "loan"), expected: (hq.wealth?.expected || []).map((x) => ({ ...x, kind: "income", title: x.name || x.title || "Expected income" })) }, a, b);
    for (const m of fin) {
      if (m.undated || m.kind === "bill" || m.kind === "subscription") continue; // bills have their own layer
      const amt = m.amount != null ? money(m.amount, m.currency || hq.wealth?.currency || "USD") : "";
      const sub = [m.expected ? (m.dir === "in" ? "Expected in" : "Expected") : m.minimum ? "Minimum" : "", amt, m.autopay ? "autopay" : ""].filter(Boolean).join(" · ");
      const href = m.ref?.k === "loan" ? `#/loans?id=${encodeURIComponent(m.ref.id)}` : m.ref?.k === "account" ? "#/bills" : m.ref?.k === "bill" ? "#/subscriptions" : "#/bills";
      out.push({ key: `mn-${m.kind}-${m.ref?.id || m.title}@${m.date}`, kind: "money", date: m.date, end: m.date, s: null, f: null, title: m.title, sub, color: m.dir === "in" ? "#62D4AE" : KIND_COLOR.money, ico: m.kind === "trial" ? "hourglass" : m.kind === "loan" ? "handshake" : m.kind === "card" || m.kind === "fee" ? "card" : "coins", money: m, href });
    }
  }
  if (show.birthdays) for (const x of datesSoon(list(st, "person"), a, daysBetween(a, b))) if (x.date <= b) out.push({ key: `dt-${x.p.id}-${x.label}`, kind: "date", date: x.date, end: x.date, s: null, f: null, title: `${x.p.name}: ${x.label.toLowerCase()}`, sub: x.years ? `${x.years} years` : "", color: KIND_COLOR.date, ico: KIND_STYLE.date.ico, rk: "person", id: x.p.id, rec: x.p, href: "#/people" });
  if (show.milestones) for (const g of list(st, "goal")) {
    if (g.status === "abandoned") continue;
    for (const m of g.milestones || []) if (m.due && m.due >= a && m.due <= b && !m.done) out.push({ key: `ms-${g.id}-${m.id || m.title}`, kind: "milestone", date: m.due, end: m.due, s: null, f: null, title: m.title, sub: g.title, color: KIND_COLOR.milestone, ico: KIND_STYLE.milestone.ico, rk: "goal", id: g.id, rec: g, href: "#/goals" });
  }
  // Sprint 11: an appointment shows by itself only when it isn't linked to a calendar event (then the event is the one entry)
  for (const ap of list(st, "appt")) {
    if (ap.eventId || ap.status === "cancelled" || !ap.date || ap.date < a || ap.date > b) continue;
    const s = ap.time ? toMin(ap.time) : null;
    out.push({ key: `ap-${ap.id}`, kind: "renewal", date: ap.date, end: ap.date, s, f: s == null ? null : (ap.endTime ? toMin(ap.endTime) : s + 60), title: ap.title, sub: ap.provider || ap.location || "Appointment", color: KIND_COLOR.renewal, ico: "calendar", rk: "appt", id: ap.id, rec: ap, href: "#/appointments" });
  }
  if (show.linked !== false) for (const r of list(st, "bridged")) {
    const x = bridgedCalItem(r);
    if (x && x.date <= b && x.end >= a) out.push(x);
  }
  if (show.blocks) {
    const away = travelDays(list(st, "trip")); // travel days set the template aside, like a day marked off
    for (let k = a; k <= b; k = addDays(k, 1)) {
      if (away.has(k)) continue;
      const plan = byId(st, "plan", `d-${k}`) || byId(st, "plan", `demo_d-${k}`);
      for (const bk of blocksOn(hq.time, k, plan)) out.push({ key: `bk-${k}-${bk.start}`, kind: "block", date: k, end: k, s: bk.s, f: bk.f, title: bk.label, sub: bk.kind, color: KIND_COLOR.block, ico: KIND_STYLE.block.ico, block: true });
    }
  }
  return out.sort((x, y) => x.date.localeCompare(y.date) || (x.s ?? -1) - (y.s ?? -1) || x.title.localeCompare(y.title));
}

/* ── bookings: a reservation's times in your own clock ─────────────────── */

const pad2 = (n) => String(n).padStart(2, "0");
/** "YYYY-MM-DDTHH:MM" in a zone → { date, min } on this device's clock (as you'd see it here); no zone: as written. */
function localOf(stamp, tz) {
  if (!stamp || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(stamp)) return null;
  const t = tz ? zonedToUtc(stamp.slice(0, 16), tz) : null;
  if (t == null) return { date: stamp.slice(0, 10), min: toMin(stamp.slice(11, 16)) };
  const d = new Date(t);
  return { date: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`, min: d.getHours() * 60 + d.getMinutes() };
}
/** One reservation as calendar items: each flight or train leg; a stay across its nights; pick-up and drop-off; the rest as a block. */
export function resItems(r) {
  const T = RES_TYPES[r.type] || { label: "Booking", ico: "ticket", color: "#A3CC4F" };
  const base = { color: T.color, ico: T.ico };
  const w = resWindow(r);
  const out = [];
  if (w.segs.length) {
    for (const [i, g] of w.segs.entries()) {
      const d = localOf(g.dep, g.depTz), e = localOf(g.arr, g.arrTz);
      if (!d) continue;
      const f = e && e.date === d.date && e.min > d.min ? e.min : Math.min(1440, d.min + 60);
      out.push({ ...base, key: `rs-${r.id}-${i}`, date: d.date, end: d.date, s: d.min, f, title: `${[g.carrier, g.number].filter(Boolean).join(" ") || T.label}: ${g.from || "?"} → ${g.to || "?"}`, sub: e && e.date !== d.date ? `Arrives ${e.date.slice(5)} ${timeText(`${pad2(Math.floor(e.min / 60))}:${pad2(e.min % 60)}`)}` : r.name || T.label });
    }
    return out;
  }
  const d = localOf(w.start, w.startTz), e = localOf(w.end, w.endTz);
  if (!d && isKey(String(r.start || "").slice(0, 10))) return [{ ...base, key: `rs-${r.id}`, date: r.start.slice(0, 10), end: (r.end || r.start).slice(0, 10), s: null, f: null, title: r.name || T.label, sub: T.label }];
  if (!d) return out;
  if (r.type === "lodging" || r.type === "cruise") {
    out.push({ ...base, key: `rs-${r.id}`, date: d.date, end: e ? addDays(e.date, e.date > d.date ? -1 : 0) : d.date, s: null, f: null, title: r.name || T.label, sub: `${T.label}${r.checkIn ? ` · check-in ${timeText(r.checkIn)}` : ""}` });
    return out;
  }
  if (r.type === "car") {
    out.push({ ...base, key: `rs-${r.id}-up`, date: d.date, end: d.date, s: d.min, f: Math.min(1440, d.min + 30), title: `Pick up: ${r.name || T.label}`, sub: r.provider || T.label });
    if (e) out.push({ ...base, key: `rs-${r.id}-off`, date: e.date, end: e.date, s: e.min, f: Math.min(1440, e.min + 30), title: `Drop off: ${r.name || T.label}`, sub: r.provider || T.label });
    return out;
  }
  const f = e && e.date === d.date && e.min > d.min ? e.min : Math.min(1440, d.min + 90);
  out.push({ ...base, key: `rs-${r.id}`, date: d.date, end: d.date, s: d.min, f, title: r.name || T.label, sub: [T.label, r.provider].filter(Boolean).join(" · "), estimatedEnd: !(e && e.date === d.date) });
  return out;
}

/** Side-by-side lanes for overlapping timed items in one day. */
export function lanes(items) {
  const sorted = [...items].sort((x, y) => x.s - y.s || y.f - x.f);
  const out = [];
  let group = [], groupEnd = -1;
  const flush = () => { const n = Math.max(1, ...group.map((g) => g.lane + 1)); for (const g of group) g.lanes = n; out.push(...group); group = []; };
  for (const it of sorted) {
    if (it.s >= groupEnd && group.length) flush();
    const used = new Set(group.filter((g) => g.f > it.s).map((g) => g.lane));
    let lane = 0;
    while (used.has(lane)) lane += 1;
    group.push({ ...it, lane });
    groupEnd = Math.max(groupEnd, it.f);
  }
  if (group.length) flush();
  return out;
}

