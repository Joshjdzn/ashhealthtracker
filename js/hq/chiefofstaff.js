/* ──────────────────────────────────────────────────────────────────────────
   Sprint 11 §5: the chief of staff (pure, tested in test/s11chief.test.js;
   the server reads it to deliver briefings).
   On top of the Sprint 05 briefings (briefing.js) it adds what's worth
   your attention across departments (from the orchestrator), the free time
   you actually have today, people to follow up with, and preparation
   before appointments and trips. It says less, not more: a section with
   nothing relevant is left out rather than filled.

   Delivery (hq.briefing): morning and evening at times you choose, weekly
   on a day you choose, which departments, and how much detail. A
   delivered briefing is a notification through the same notifier (quiet
   hours, digests, life modes, daily limit). Its text is discreet: counts,
   never names or amounts, because it shows on a lock screen. The full
   briefing opens in Ash HQ.
   ────────────────────────────────────────────────────────────────────────── */
import { coordinate, freeIn } from "./orchestrator.js";

const plural = (n, w, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;
const addDays = (k, n) => { const d = new Date(`${k}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export const BRIEF_DEFAULTS = { morningAt: "07:30", eveningAt: "19:00", weeklyDay: 0, weeklyAt: "17:00", deliver: { morning: false, evening: false, weekly: false }, detail: "short" };

/**
 * Chief-of-staff sections for the briefing page, in the briefing.js shape
 * ({ id, title, status, items: [{ text, href, tag, basis }], note }), only the ones with something to say.
 * kind: "morning" | "evening" | "week". d: orchestrator data (orchestrate view's orchData) plus { nowMin }.
 */
export function chiefSections(kind, d) {
  const out = [];
  const sig = coordinate(d);
  const horizon = kind === "week" ? 7 : kind === "evening" ? 1 : 3;
  const soon = sig.filter((s) => s.level !== "info" || kind === "week").slice(0, kind === "week" ? 8 : 4);
  if (soon.length) out.push({ id: "attention", title: "Worth your attention", status: "ok", items: soon.map((s) => ({ text: s.title, href: s.href, tag: s.basis === "confirmed" ? "" : s.basis, basis: s.why })), note: "Where your departments meet: clashes, preparation and capacity." });
  // the free time you actually have (today in the morning, tomorrow in the evening)
  const day = kind === "evening" ? addDays(d.today, 1) : d.today;
  if (kind !== "week") {
    const away = (d.trips || []).some((t) => t.status !== "cancelled" && t.start && t.start <= day && (t.end || t.start) >= day);
    const w = freeIn(d.events || [], day, "work", d.hqTime, { away, minLen: 30 }).filter((x) => kind === "evening" || day !== d.today || d.nowMin == null || x.f > d.nowMin);
    const p = freeIn(d.events || [], day, "personal", d.hqTime, { away, minLen: 30 }).filter((x) => kind === "evening" || day !== d.today || d.nowMin == null || x.f > d.nowMin);
    const sum = (xs) => xs.reduce((a, x) => a + x.f - x.s, 0);
    const longest = [...w, ...p].sort((a, b) => (b.f - b.s) - (a.f - a.s))[0];
    if (away) out.push({ id: "free", title: kind === "evening" ? "Tomorrow" : "Today", status: "ok", items: [{ text: "You're away: the calendar counts today as travel.", basis: "from your trip" }] });
    else if (w.length || p.length) out.push({ id: "free", title: kind === "evening" ? "Free time tomorrow" : "Free time today", status: "ok", items: [{ text: `${Math.round(sum(w) / 6) / 10} h of work time and ${Math.round(sum(p) / 6) / 10} h of personal time free on the calendar`, basis: "calendar and your working hours" }, ...(longest ? [{ text: `Longest free stretch ${hhmm(longest.s)}–${hhmm(longest.f)}`, basis: "good for focused work" }] : [])] });
  }
  // people: promises and plans due, catch-ups overdue (never a ranking)
  const people = (d.people || []).filter((p) => !p.archived);
  const due = [];
  for (const p of people) for (const x of [...(p.promises || []), ...(p.plans || [])]) { const k = x.due || x.date; if (k && !x.done && k >= d.today && k <= addDays(d.today, horizon)) due.push({ p, x, k }); }
  if (due.length) out.push({ id: "people", title: "People", status: "ok", items: due.sort((a, b) => a.k.localeCompare(b.k)).slice(0, 5).map(({ p, x, k }) => ({ text: `${p.preferred || p.name.split(" ")[0]}: ${x.text}`, href: `#/person?id=${encodeURIComponent(p.id)}`, tag: k === d.today ? "today" : k, basis: x.due ? "a promise you noted" : "a plan you noted" })) });
  return out;
}

/**
 * The short, discreet text of a delivered briefing (a notification): counts only, never names or amounts.
 * → { title, body } or null when there's nothing worth sending.
 */
export function briefNotice(kind, { today, events = [], tasks = [], bills = [], trips = [], weekday = 1 } = {}) {
  const day = kind === "evening" ? addDays(today, 1) : today;
  const evs = events.filter((e) => !e.archived && e.status !== "cancelled" && e.start === day && !e.allDay).length;
  const due = tasks.filter((t) => !t.archived && t.status === "open" && t.type !== "idea" && t.due && t.due <= day).length;
  const billsSoon = bills.filter((b) => !b.archived && b.status === "active" && !b.autopay && b.due && b.due >= today && b.due <= addDays(today, 3)).length;
  const trip = trips.find((t) => !t.archived && t.status !== "cancelled" && t.start && t.start > today && t.start <= addDays(today, 7));
  if (kind === "week") {
    const weekEvs = events.filter((e) => !e.archived && e.status !== "cancelled" && e.start >= today && e.start <= addDays(today, 6) && !e.allDay).length;
    return { title: "Your week ahead", body: [weekEvs ? plural(weekEvs, "event") : "", due ? `${plural(due, "task")} due` : "", trip ? "a trip coming up" : ""].filter(Boolean).join(" · ") || "A quiet week on the calendar" };
  }
  const bits = [evs ? plural(evs, "event") : "", due ? `${plural(due, "task")} due` : "", billsSoon ? `${plural(billsSoon, "bill")} due soon` : "", trip ? "a trip within a week" : ""].filter(Boolean);
  if (!bits.length && kind === "evening") return null; // nothing for tomorrow: no evening ping
  return { title: kind === "evening" ? "Tomorrow at a glance" : "Your morning briefing", body: bits.join(" · ") || "Nothing scheduled: an open day" };
}
