/* ──────────────────────────────────────────────────────────────────────────
   Sprint 11 §10 and §14: life administration cases and appointments (pure,
   tested in test/s11admin.test.js).

   A case (kind `admincase`) is anything bigger than a task that waits on
   someone else: a return, a refund, a claim, a dispute, an application, a
   renewal, a support ticket. It keeps the organization, reference, dates
   (submitted, deadline, expected response, follow-up), the amount and what
   kind of amount it is (claimed, expected, disputed, refunded: never mixed
   up), correspondence, documents and the outcome. Ash HQ works out what's
   overdue or waiting too long, suggests cases from purchases, warranties
   and email subjects (suggestions only), drafts a follow-up you can copy
   (it sends nothing), and finds the refund in your transactions to link.
   Nothing is ever submitted for you.

   An appointment (kind `appt`: haircut, service, business, vehicle,
   government, financial, consultation, reservation) carries preparation,
   documents, cost, travel time and the outcome. Medical and dental
   appointments stay in the medical group (kind `appointment`) and are only
   listed alongside, discreetly. An appointment linked to a calendar event
   is the event's companion, never a second copy of it.
   ────────────────────────────────────────────────────────────────────────── */
import { matchTxns, nameScore } from "./links.js";

const addDays = (k, n) => { const d = new Date(`${k}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

export const CASE_KIND = { return: "Return", refund: "Refund", support: "Support case", claim: "Insurance claim", dispute: "Billing dispute", application: "Application", government: "Government paperwork", renewal: "Renewal", warranty: "Warranty claim", response: "Waiting for a response", delivery: "Delivery", request: "Request", account: "Account issue", contract: "Contract", other: "Other" };
export const AMOUNT_KIND = { claimed: "Claimed", expected: "Expected", disputed: "Disputed", refunded: "Refunded (received)" };
export const APPT_KIND = { haircut: "Haircut", service: "Personal service", business: "Business", vehicle: "Vehicle service", government: "Government", financial: "Financial", consultation: "Consultation", reservation: "Reservation", other: "Other" };
const OPEN = new Set(["open", "waiting", "followup"]);

const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A readable date ("Jan 3", with the year when it isn't this year's). */
export const dayText = (k, today) => (k ? `${MO[Number(k.slice(5, 7)) - 1]} ${Number(k.slice(8, 10))}${today && k.slice(0, 4) !== today.slice(0, 4) ? `, ${k.slice(0, 4)}` : ""}` : "");
const daysAgo = (n) => (n === 1 ? "yesterday" : `${n} days ago`);

/** Where a case stands: { open, overdue, waitingLong, followDue, daysOpen, next } (next: the one thing to do, in words). */
export function caseState(c, today) {
  const open = OPEN.has(c.status || "open");
  const overdue = open && !!c.deadline && c.deadline < today;
  const waitingLong = open && !!c.expectedBy && c.expectedBy < today;
  const followDue = open && !!c.followUp && c.followUp <= today;
  const last = (c.correspondence || []).map((x) => x.date).filter(Boolean).sort().at(-1) || c.submitted || null;
  const next = !open ? null : overdue ? `The deadline passed ${daysAgo(daysBetween(c.deadline, today))}` : followDue ? "Follow up today" : waitingLong ? `They said they'd reply by ${dayText(c.expectedBy, today)}` : c.deadline ? `Deadline ${dayText(c.deadline, today)}` : c.followUp ? `Follow up ${dayText(c.followUp, today)}` : !c.submitted ? "Not submitted yet" : "Waiting";
  return { open, overdue, waitingLong, followDue, daysOpen: c.submitted ? daysBetween(c.submitted, today) : null, last, quietFor: last ? daysBetween(last, today) : null, next };
}

/** Open cases in the order they need you: overdue, follow-up due, waiting too long, then by deadline. */
export function caseQueue(cases, today) {
  const score = (c) => { const s = caseState(c, today); return s.overdue ? 0 : s.followDue ? 1 : s.waitingLong ? 2 : 3; };
  return cases.filter((c) => !c.archived && OPEN.has(c.status || "open")).sort((a, b) => score(a) - score(b) || String(a.deadline || a.followUp || "9999").localeCompare(String(b.deadline || b.followUp || "9999")));
}

const SUBJECT = [
  [/\b(refund|reimburse)/i, "refund"], [/\b(return (label|request|authori[sz]ation)|rma)\b/i, "return"], [/\b(claim)\b/i, "claim"],
  [/\b(dispute|chargeback)\b/i, "dispute"], [/\b(ticket|case)\s*(#|no\.?|number)?\s*[A-Z0-9-]{4,}/i, "support"], [/\b(application|applied)\b/i, "application"],
];
/**
 * Cases your records suggest (nothing is created until you say so), each with a reason and a prefill:
 *   purchases with a return window closing or a pending refund · warranties expiring · email subjects about refunds,
 *   returns, claims, disputes and tickets (subject and sender only; the message is untrusted text and nothing in it is
 *   followed). Skips what already has a case (same purchase, same thread).
 */
export function suggestCases({ today, purchases = [], docs = [], threads = [], cases = [] } = {}) {
  const out = [];
  const hasFor = (k, id) => cases.some((c) => !c.archived && (c.links || []).some((l) => l.k === k && l.id === id) || (k === "purchase" && c.purchaseId === id) || (k === "thread" && c.fromMail === id));
  for (const p of purchases.filter((x) => !x.archived)) {
    if (p.refund === "pending" && !hasFor("purchase", p.id)) out.push({ why: `A refund for ${p.item} is pending`, prefill: { title: `Refund: ${p.item}`, category: "refund", org: p.merchant || "", amount: p.refundAmount || p.amount || null, currency: p.currency || "", amountKind: "expected", purchaseId: p.id, ref: p.orderId || "" } });
    else if (p.returnBy && p.returnBy >= today && p.returnBy <= addDays(today, 7) && p.status === "delivered" && !hasFor("purchase", p.id)) out.push({ why: `The return window for ${p.item} closes ${dayText(p.returnBy, today)}`, prefill: { title: `Return: ${p.item}`, category: "return", org: p.merchant || "", deadline: p.returnBy, purchaseId: p.id, ref: p.orderId || "" } });
  }
  for (const d of docs.filter((x) => !x.archived && x.category === "warranty" && x.expires && x.expires >= today && x.expires <= addDays(today, 30))) if (!hasFor("doc", d.id)) out.push({ why: `${d.title} expires ${dayText(d.expires, today)}: claim before then if anything's wrong`, prefill: { title: `Warranty: ${d.title}`, category: "warranty", deadline: d.expires, docIds: [d.id] } });
  for (const t of threads) {
    const hit = SUBJECT.find(([re]) => re.test(t.subject || ""));
    if (!hit || hasFor("thread", t.id)) continue;
    const ref = (String(t.subject).match(/(?:#|\bno\.?|\bnumber)\s*([A-Z0-9-]{4,})/i) || [])[1] || "";
    out.push({ why: `An email: “${String(t.subject).slice(0, 80)}”`, prefill: { title: String(t.subject).slice(0, 160), category: hit[1], org: t.fromName || t.from || "", ref, fromMail: t.id, submitted: String(t.date || "").slice(0, 10) || null } });
  }
  return out.slice(0, 12);
}

/**
 * A follow-up you can copy into your own email (nothing is sent). Plain and factual, built from the case's own fields.
 */
export function followUpDraft(c, { name = "" } = {}) {
  const lines = [`Subject: Follow-up${c.ref ? ` on ${c.ref}` : ""}: ${c.title}`, "", "Hello,", ""];
  lines.push(`I'm following up on ${c.ref ? `case ${c.ref}` : "my request"}${c.submitted ? `, submitted on ${c.submitted}` : ""}, about ${c.title.replace(/^(refund|return|warranty|claim):\s*/i, "").toLowerCase()}.`);
  if (c.amount != null && c.amountKind) lines.push(`The ${AMOUNT_KIND[c.amountKind]?.toLowerCase().replace(" (received)", "") || "amount"} amount is ${c.amount}${c.currency ? ` ${c.currency}` : ""}.`);
  if (c.expectedBy) lines.push(`I was told to expect a reply by ${c.expectedBy}.`);
  lines.push("", "Could you let me know where this stands and what happens next?", "", "Thank you,", name || "");
  return lines.join("\n").trim();
}

/** Incoming transactions that could be this case's refund (exact amount, after submission); only a suggestion. */
export function refundMatches(c, txns = []) {
  if (!(c.amount > 0)) return [];
  const from = c.submitted || null;
  return matchTxns({}, txns.filter((t) => !from || t.date >= from), { amount: c.amount, currency: c.currency || "USD", date: c.expectedBy || c.followUp || from, name: c.org || "", window: 60, direction: "in" })
    .filter((m) => m.score >= 0.55).map((m) => ({ ...m, t: txns.find((t) => t.id === m.id) }));
}

/* ── appointments ── */

/** Upcoming and recent appointments from both kinds, one list: [{ k, id, title, date, time, kind, medical, prep: { done, total }, needsOutcome }] */
export function appointmentList({ appts = [], medical = [], today, days = 60 } = {}) {
  const out = [];
  for (const a of appts.filter((x) => !x.archived && x.status !== "cancelled" && x.date)) {
    const prep = a.prep || [];
    out.push({ k: "appt", id: a.id, title: a.title, date: a.date, time: a.time || null, kind: APPT_KIND[a.category] || "Appointment", medical: false, where: a.location || "", provider: a.provider || "", cost: a.cost ?? null, currency: a.currency || "", travelMin: a.travelMin || 0, prep: { done: prep.filter((x) => x.done).length, total: prep.length }, needsOutcome: a.date < today && a.status !== "done" && !a.outcome, rec: a });
  }
  for (const a of medical.filter((x) => !x.archived && x.status !== "cancelled" && x.date)) out.push({ k: "appointment", id: a.id, title: a.kind === "dental" ? "Dental appointment" : "Health appointment", date: a.date, time: a.time || null, kind: "Health", medical: true, where: "", provider: "", cost: null, currency: "", travelMin: 0, prep: { done: 0, total: 0 }, needsOutcome: false, rec: a });
  return out.filter((x) => x.date >= addDays(today, -14) && x.date <= addDays(today, days)).sort((a, b) => a.date.localeCompare(b.date) || String(a.time || "").localeCompare(String(b.time || "")));
}

/** When to leave: the start minus travel time, as "HH:MM" (null without a time). */
export function leaveBy(a) {
  if (!a.time) return null;
  const [h, m] = a.time.split(":").map(Number);
  const t = h * 60 + m - (a.travelMin || 0);
  return t >= 0 ? `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}` : null;
}

/** A prep list to start from, by kind (yours to change). */
export const APPT_PREP = {
  haircut: ["Photo of the style you want"], vehicle: ["Note warning lights and noises", "Service book and keys", "Mileage"], government: ["ID", "Completed forms", "Proof of address", "Payment method"],
  financial: ["Questions to ask", "Recent statements"], consultation: ["Questions to ask", "Relevant documents"], business: ["Agenda", "Notes from last time"], service: [], reservation: ["Confirmation"], other: [],
};

/** The calendar event an appointment could belong to (same day, similar title), so it's linked rather than copied. */
export function eventFor(a, events = []) {
  return events.filter((e) => e.start === a.date && !e.archived).map((e) => ({ e, s: nameScore(e.title, a.title) + (a.time && e.startTime === a.time ? 0.5 : 0) })).filter((x) => x.s >= 0.5).sort((x, y) => y.s - x.s)[0]?.e || null;
}
