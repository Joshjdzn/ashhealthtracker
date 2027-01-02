/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: long-term health records (pure, tested in test/s10medical.test.js).

   Facts as recorded, never interpreted:
   - a lab value is kept exactly as written with its unit and range as printed;
     a number is read from it only to draw a line, and "flag" is only what the
     lab printed. Ash never says high, low, normal or abnormal on its own.
   - reminders (a screening every N months, a refill date, a vaccination's next
     dose) come from dates you entered; nothing is recommended.
   - the timeline merges appointments, results, vaccinations, history entries
     and medication starts/stops into one list, newest first.
   ────────────────────────────────────────────────────────────────────────── */
import { addDays, daysBetween } from "./recur.js";

export const MED_KIND = {
  appointment: ["Appointment", "calendar"], labresult: ["Lab result", "flask"], vaccination: ["Vaccination", "droplet"],
  medhistory: ["History", "steth"], medication: ["Medication", "pill"], screening: ["Preventive", "shield"], provider: ["Care team", "user"],
};
export const HISTORY_KIND = { condition: "Condition", allergy: "Allergy", surgery: "Surgery or procedure", injury: "Injury", symptom: "Symptom", family: "Family history", milestone: "Milestone", other: "Other" };

const monthsLater = (k, n) => { const [y, m, d] = k.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`; };

/** One timeline of everything recorded, newest first: [{ date, kind, id, title, sub, rec }]. Undated entries go last. */
export function healthTimeline({ appointments = [], labresults = [], vaccinations = [], medhistorys = [], medications = [], providers = [] } = {}, { kinds = null } = {}) {
  const prov = new Map(providers.map((p) => [p.id, p.name]));
  const out = [];
  const push = (kind, r, date, title, sub) => { if (!kinds || kinds.includes(kind)) out.push({ date: date || null, kind, id: r.id, title, sub: sub.filter(Boolean).join(" · "), rec: r }); };
  for (const a of appointments) if (!a.archived) push("appointment", a, a.date, a.reason || `${a.type ? a.type[0].toUpperCase() + a.type.slice(1) : "Appointment"}`, [prov.get(a.providerId), a.status === "cancelled" ? "cancelled" : a.status === "planned" ? "planned" : ""]);
  for (const l of labresults) if (!l.archived) push("labresult", l, l.date, l.test, [`${l.value}${l.unit ? ` ${l.unit}` : ""}`, l.range ? `range ${l.range}` : "", l.flag ? `lab flag: ${l.flag}` : ""]);
  for (const v of vaccinations) if (!v.archived) push("vaccination", v, v.date, v.name, [v.dose, prov.get(v.providerId)]);
  for (const h of medhistorys) if (!h.archived) push("medhistory", h, h.date, h.title, [HISTORY_KIND[h.kind] || "", h.status, h.bodyPart]);
  for (const m of medications) if (!m.archived) {
    if (m.start) push("medication", m, m.start, `Started ${m.name}`, [m.dose, m.kind === "supplement" ? "supplement" : ""]);
    if (m.end) push("medication", { ...m, id: `${m.id}:end` }, m.end, `Stopped ${m.name}`, [m.dose]);
  }
  return out.sort((a, b) => (b.date || "").localeCompare(a.date || "") || a.title.localeCompare(b.title));
}

/** Reads a number from a value as written ("5.4", "5,4", "<0.5" → null): only for drawing, never for judging. */
export function numberOf(value) {
  const s = String(value ?? "").trim();
  if (!/^[-+]?\d+([.,]\d+)?$/.test(s)) return null;
  return Number(s.replace(",", "."));
}
/**
 * One test over time, oldest first, as written. Points are drawn only when the unit matches the latest result's (a
 * unit change is listed, never converted). → { test, unit, points: [{ date, value, n, range, flag, id }], unitChanges: [...] }
 */
export function labHistory(labresults = [], test) {
  const key = String(test || "").toLowerCase().trim();
  const rows = labresults.filter((l) => !l.archived && String(l.test || "").toLowerCase().trim() === key).sort((a, b) => a.date.localeCompare(b.date));
  if (!rows.length) return null;
  const unit = rows.at(-1).unit || "";
  return {
    test: rows.at(-1).test, unit,
    points: rows.map((l) => ({ id: l.id, date: l.date, value: l.value, n: (l.unit || "") === unit ? numberOf(l.value) : null, unit: l.unit || "", range: l.range || "", flag: l.flag || "" })),
    unitChanges: [...new Set(rows.map((l) => l.unit || ""))].filter((u) => u !== unit),
  };
}
/** The tests you've recorded, with how many results and the latest date: [{ test, n, last }] most recent first. */
export function labTests(labresults = []) {
  const by = new Map();
  for (const l of labresults) { if (l.archived) continue; const k = String(l.test || "").toLowerCase().trim(); const e = by.get(k) || { test: l.test, n: 0, last: "" }; e.n += 1; if (l.date > e.last) { e.last = l.date; e.test = l.test; } by.set(k, e); }
  return [...by.values()].sort((a, b) => b.last.localeCompare(a.last));
}

/** Preventive reminders from your own interval and last date: [{ rec, due, state: "overdue"|"soon"|"later"|"unknown", days }]. */
export function screeningsDue(screenings = [], today, soonDays = 45) {
  return screenings.filter((s) => !s.archived && !s.paused).map((s) => {
    if (!s.everyMonths || !s.last) return { rec: s, due: null, state: "unknown", days: null };
    const due = monthsLater(s.last, s.everyMonths), days = daysBetween(today, due);
    return { rec: s, due, days, state: days < 0 ? "overdue" : days <= soonDays ? "soon" : "later" };
  }).sort((a, b) => ({ overdue: 0, soon: 1, later: 2, unknown: 3 }[a.state] - { overdue: 0, soon: 1, later: 2, unknown: 3 }[b.state]) || String(a.due || "").localeCompare(String(b.due || "")));
}
/** Medications and supplements you take now (active, started, not ended), with today's times as you entered them. */
export function currentMeds(medications = [], today) {
  return medications.filter((m) => !m.archived && (m.status || "active") === "active" && (!m.start || m.start <= today) && (!m.end || m.end >= today))
    .sort((a, b) => (a.kind === "supplement") - (b.kind === "supplement") || a.name.localeCompare(b.name));
}
/** Refill dates you entered, within `days`: [{ rec, date, days }]. */
export function refillsSoon(medications = [], today, days = 14) {
  return currentMeds(medications, today).filter((m) => m.refillOn).map((m) => ({ rec: m, date: m.refillOn, days: daysBetween(today, m.refillOn) })).filter((x) => x.days <= days).sort((a, b) => a.date.localeCompare(b.date));
}
/** What's coming up from your records: planned appointments, vaccination next doses you entered, follow-ups. */
export function healthUpcoming({ appointments = [], vaccinations = [], providers = [] } = {}, today, days = 60) {
  const prov = new Map(providers.map((p) => [p.id, p.name]));
  const until = addDays(today, days), out = [];
  for (const a of appointments) if (!a.archived && a.status !== "cancelled" && a.status !== "done" && a.date >= today && a.date <= until) out.push({ date: a.date, time: a.time || null, kind: "appointment", title: a.reason || "Appointment", sub: prov.get(a.providerId) || "", id: a.id });
  for (const a of appointments) if (!a.archived && a.followUp && a.followUp >= today && a.followUp <= until) out.push({ date: a.followUp, kind: "followup", title: `Follow-up: ${a.reason || "appointment"}`, sub: prov.get(a.providerId) || "", id: a.id });
  for (const v of vaccinations) if (!v.archived && v.nextDue && v.nextDue <= until) out.push({ date: v.nextDue, kind: "vaccination", title: `${v.name}: next dose`, sub: v.nextDue < today ? "date you entered has passed" : "date you entered", id: v.id, overdue: v.nextDue < today });
  return out.sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
}
