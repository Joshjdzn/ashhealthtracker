/* ──────────────────────────────────────────────────────────────────────────
   What the calendar shows, gathered from every department: pure functions
   of state and dates (no DOM), so they're shared with tests. calendar.js
   draws them.
   ────────────────────────────────────────────────────────────────────────── */
import { list, byId } from "./registry.js";
import { hqOf } from "./records.js";
import { eventsBetween, blocksOn } from "./time.js";
import { renewalsSoon, datesSoon, routineState, occurrences, travelDays } from "./lifestyle.js";
import { addDays, daysBetween, toMin, nowKey, isKey } from "./recur.js";
import { timeText } from "./kit.js";

/* ── colours ───────────────────────────────────────────────────────────── */

const GROUP_COLOR = { work: "#72BBFF", growth: "#B09EFF", health: "#FF8A7A", personal: "#62D4AE" };
const KIND_COLOR = { task: "#FFA466", chore: "#62D4AE", renewal: "#62D4AE", bill: "#E7C56A", trip: "#62D4AE", date: "#F0A9CF", milestone: "#FFA466", block: "#8A91A1" };
/** An event's colour: its own, else its category's, else its category group's. */
export function eventColor(hq, ev) {
  if (ev.color) return ev.color;
  const c = (hq.time.categories || []).find((x) => x.name.toLowerCase() === String(ev.category || "").toLowerCase() || x.id === ev.category);
  return c?.color || GROUP_COLOR[c?.group] || "#72BBFF";
}

/* ── gathering ─────────────────────────────────────────────────────────── */

export const SOURCES = [
  ["tasks", "Tasks"], ["chores", "Home tasks"], ["renewals", "Renewals"], ["bills", "Bills"],
  ["trips", "Trips"], ["birthdays", "Dates"], ["milestones", "Milestones"], ["blocks", "Time blocks"],
];

/**
 * Everything dated between a and b (inclusive), as calendar items:
 * { key, kind, date, end, s, f, title, sub, color, rk, id, rec, drag, href }
 * s/f are minutes (null = all day). `end` is the last day a multi-day item covers.
 */
export function calendarItems(st, a, b, show = hqOf(st).calendar.show) {
  const hq = hqOf(st);
  const out = [];
  for (const o of eventsBetween(list(st, "event"), a, b)) {
    if (o.end < a || o.date > b) continue;
    const ev = o.ev;
    out.push({
      key: o.id, kind: "event", date: o.date, end: o.end, s: o.allDay ? null : o.start, f: o.allDay ? null : o.finish,
      title: ev.title, sub: ev.location || ev.category || "", color: eventColor(hq, ev), rk: "event", id: ev.id, rec: ev,
      // a Google event with guests, or a repeating one, is changed from its details (with a preview), not by dragging
      drag: !o.allDay && !ev.extId && !ev.sub && !(ev.gcal && (ev.recur || ev.of || (ev.attendees || []).some((x) => !x.self))), google: !!ev.gcal, tentative: ev.status === "tentative", recurs: !!ev.recur, imported: !!ev.extId, readOnly: !!ev.sub, feed: ev.feed || "",
    });
  }
  const tasks = list(st, "task").filter((t) => t.status === "open");
  for (const t of tasks) {
    if (t.scheduledFor && t.scheduledFor.slice(0, 10) >= a && t.scheduledFor.slice(0, 10) <= b) {
      const s = toMin(t.scheduledFor.slice(11, 16));
      out.push({ key: `tb-${t.id}`, kind: "task", date: t.scheduledFor.slice(0, 10), end: t.scheduledFor.slice(0, 10), s, f: s + (t.scheduledMin || t.estimateMin || 30), title: t.title, sub: "Task block", color: KIND_COLOR.task, rk: "task", id: t.id, rec: t });
    }
    if (show.tasks && t.type !== "idea" && t.due && t.due >= a && t.due <= b) {
      out.push({ key: `td-${t.id}`, kind: "task", date: t.due, end: t.due, s: null, f: null, title: t.title, sub: t.dueTime ? `Due ${timeText(t.dueTime)}` : "Due", color: KIND_COLOR.task, rk: "task", id: t.id, rec: t, due: true });
    }
  }
  if (show.chores) {
    const today = nowKey();
    for (const c of list(st, "chore")) {
      const rs = routineState(c, today);
      if (rs.dueOn && rs.dueOn >= a && rs.dueOn <= b && rs.state !== "paused") out.push({ key: `ch-${c.id}`, kind: "chore", date: rs.dueOn, end: rs.dueOn, s: null, f: null, title: c.title, sub: c.area || "Home", color: KIND_COLOR.chore, rk: "chore", id: c.id, rec: c, href: "#/home" });
    }
  }
  if (show.renewals) for (const x of renewalsSoon(list(st, "renewal"), a, daysBetween(a, b))) if (x.due >= a && x.due <= b) out.push({ key: `rn-${x.r.id}`, kind: "renewal", date: x.due, end: x.due, s: null, f: null, title: x.r.title, sub: "Renewal", color: KIND_COLOR.renewal, rk: "renewal", id: x.r.id, rec: x.r, href: "#/admin" });
  if (show.bills) for (const bl of list(st, "bill")) {
    if (bl.status !== "active" || !isKey(bl.due)) continue;
    const dates = bl.recur ? occurrences(bl.recur, bl.due, a, b) : bl.due >= a && bl.due <= b ? [bl.due] : [];
    for (const k of dates) out.push({ key: `bl-${bl.id}@${k}`, kind: "bill", date: k, end: k, s: null, f: null, title: bl.name, sub: bl.autopay ? "Autopay" : "Bill due", color: KIND_COLOR.bill, rk: "bill", id: bl.id, rec: bl, href: "#/budget" });
  }
  if (show.trips) for (const t of list(st, "trip")) {
    if (t.status === "cancelled" || t.status === "idea" || !t.start) continue;
    const end = t.end || t.start;
    if (end < a || t.start > b) continue;
    out.push({ key: `tr-${t.id}`, kind: "trip", date: t.start, end, s: null, f: null, title: t.name, sub: t.destination || "Trip", color: KIND_COLOR.trip, rk: "trip", id: t.id, rec: t, href: "#/travel" });
  }
  if (show.birthdays) for (const x of datesSoon(list(st, "person"), a, daysBetween(a, b))) if (x.date <= b) out.push({ key: `dt-${x.p.id}-${x.label}`, kind: "date", date: x.date, end: x.date, s: null, f: null, title: `${x.p.name}: ${x.label.toLowerCase()}`, sub: x.years ? `${x.years} years` : "", color: KIND_COLOR.date, rk: "person", id: x.p.id, rec: x.p, href: "#/people" });
  if (show.milestones) for (const g of list(st, "goal")) {
    if (g.status === "abandoned") continue;
    for (const m of g.milestones || []) if (m.due && m.due >= a && m.due <= b && !m.done) out.push({ key: `ms-${g.id}-${m.id || m.title}`, kind: "milestone", date: m.due, end: m.due, s: null, f: null, title: m.title, sub: g.title, color: KIND_COLOR.milestone, rk: "goal", id: g.id, rec: g, href: "#/goals" });
  }
  if (show.blocks) {
    const away = travelDays(list(st, "trip")); // travel days set the template aside, like a day marked off
    for (let k = a; k <= b; k = addDays(k, 1)) {
      if (away.has(k)) continue;
      const plan = byId(st, "plan", `d-${k}`) || byId(st, "plan", `demo_d-${k}`);
      for (const bk of blocksOn(hq.time, k, plan)) out.push({ key: `bk-${k}-${bk.start}`, kind: "block", date: k, end: k, s: bk.s, f: bk.f, title: bk.label, sub: bk.kind, color: KIND_COLOR.block, block: true });
    }
  }
  return out.sort((x, y) => x.date.localeCompare(y.date) || (x.s ?? -1) - (y.s ?? -1) || x.title.localeCompare(y.title));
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

