/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: Wealth additions (pure, tested in test/s10wealth.test.js).

   Loans: a custom repayment plan (dates and amounts you agreed), the late
   fee an agreement mentions (a note, never charged), and non-cash
   obligations. Subscriptions: the last day to cancel before a renewal or a
   trial ends, and your share of a shared plan. Analysis: money split into
   personal, business, transfers and owner distributions; emergency-fund
   months; income sources; large purchases; a month-by-month trend.

   Rules: all money maths in minor units (money.js); a transfer or a
   repayment is never spending or income; an estimate says it's one;
   too little data is "unavailable", never zero.
   ────────────────────────────────────────────────────────────────────────── */
import { toMinor, fromMinor, nextDate } from "./money.js";
import { addDays, daysBetween } from "./recur.js";
import { freqOf } from "./wealth2.js";
import { LIQUID_TYPES, monthStart, prevMonth, monthEnd } from "./wealth.js";

/* ── loans ── */
export { customPlan } from "./wealth2.js"; // lives with latePayments so every page agrees on "behind"
/** The late fee an agreement mentions, when a payment is past its grace period. Never charged automatically: a note you can act on. */
export function lateFeeNote(l, late = []) {
  if (!(Number(l.lateFee) > 0) || !late.length || (l.status || "active") !== "active") return null;
  return { amount: Number(l.lateFee), after: addDays(late[0].date, l.graceDays || 0), currency: l.currency || "USD" };
}
/** Non-cash obligations (help with a move, the car back by Friday): open first, then done; overdue marked. */
export function obligations(l, today) {
  return (l.noncash || []).map((o) => ({ ...o, late: !o.done && o.due && o.due < today })).sort((a, b) => (Number(!!a.done) - Number(!!b.done)) || String(a.due || "9999").localeCompare(String(b.due || "9999")));
}

/* ── subscriptions ── */
/**
 * The last day to cancel: before a trial ends or the next renewal, minus the notice the terms ask for.
 * Only active and trial plans; never suggests cancelling, only when the decision is due.
 * → [{ bill, date, basis: "trial"|"renewal", daysLeft }] soonest first, within `days`
 */
export function cancelDeadlines(bills = [], today, days = 45) {
  const out = [];
  for (const b of bills) {
    if (b.archived || !["active", "trial"].includes(b.status || "active") || (b.kind !== "subscription" && b.status !== "trial")) continue;
    let end = null, basis = null;
    if (b.status === "trial" && b.trialEnds) { end = b.trialEnds; basis = "trial"; }
    else if (b.renewsOn && b.renewsOn >= today) { end = b.renewsOn; basis = "renewal"; }
    else { const f = freqOf(b); if (f && b.due && f.unit === "year") { end = nextDate(b.due, f, today); basis = "renewal"; } }
    if (!end) continue;
    const date = addDays(end, -(b.noticeDays || 0) - 1); // the day before it renews or the trial converts
    const left = daysBetween(today, date);
    if (left >= 0 && left <= days) out.push({ bill: b, date, end, basis, daysLeft: left });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
/** Your part of a shared plan (the share you set). Without a share it's the whole amount. */
export function myShare(b) {
  const cur = b.currency || "USD", amt = toMinor(b.amount, cur);
  if (amt == null) return null;
  if (!(b.sharePct >= 0 && b.sharePct < 100)) return fromMinor(amt, cur);
  return fromMinor(Math.round((amt * b.sharePct) / 100), cur);
}

/* ── analysis ── */
const DIST = /\b(distribution|owner('?s)? (draw|pay|distribution)|draw)\b/i;
/**
 * Money in a period, kept apart: personal, business, transfers (and card payments, and matched pairs), and owner
 * distributions (from your business to you: income to you, not business spending). Amounts in each transaction's
 * own sign; only transactions in `cur` are totalled, the rest are counted in `other`.
 * → { personal: {in, out}, business: {in, out}, transfers: n, distributions: amount, other: n }
 */
export function flowSplit(txns = [], a, b, cur = "USD", curOf = () => cur) {
  const out = { personal: { in: 0, out: 0 }, business: { in: 0, out: 0 }, transfers: 0, transferCount: 0, distributions: 0, other: 0 };
  for (const t of txns) {
    if (t.date < a || t.date > b || t.dupOf) continue;
    if (curOf(t) !== cur) { out.other += 1; continue; }
    const m = toMinor(Math.abs(Number(t.amount) || 0), cur) || 0;
    if (t.kind === "transfer" || t.kind === "payment" || t.pairId) { out.transfers += m; out.transferCount += 1; continue; }
    if (DIST.test(`${t.category || ""} ${t.note || ""}`) && t.kind === "income") { out.distributions += m; continue; }
    const bucket = t.scope === "business" ? out.business : out.personal;
    if (t.kind === "income") bucket.in += m;
    else if (t.kind === "refund" || t.kind === "reimbursement") bucket.out -= m;
    else if (t.kind === "expense") bucket.out += m;
  }
  const f = (x) => fromMinor(x, cur);
  return { personal: { in: f(out.personal.in), out: f(out.personal.out) }, business: { in: f(out.business.in), out: f(out.business.out) }, transfers: f(out.transfers), transferCount: out.transferCount, distributions: f(out.distributions), other: out.other };
}
/** Whole months of personal spending before `today`'s month, newest first: [{ month, out, days }] (days = days with any transaction). */
function monthsOfSpending(txns, today, n, cur, curOf) {
  const res = [];
  let m = prevMonth(monthStart(today));
  for (let i = 0; i < n; i++) {
    const a = m, b = monthEnd(m);
    const inMonth = txns.filter((t) => t.date >= a && t.date <= b && !t.dupOf);
    const s = flowSplit(inMonth, a, b, cur, curOf);
    res.push({ month: m.slice(0, 7), out: s.personal.out, txns: inMonth.length });
    m = prevMonth(m);
  }
  return res;
}
/**
 * Emergency fund: cash you can reach (checking, savings, cash, in your currency, latest balances) over average
 * monthly personal spending in the last three whole months that have transactions. An estimate, labelled; with no
 * whole month of transactions it's unavailable, never zero.
 * → { status: "ok"|"unavailable", liquid, monthly, months, basis, excluded: [names], stale: [names] }
 */
export function emergencyFund({ accounts = [], txns = [], today, cur = "USD", curOf = () => cur, staleDays = 45 } = {}) {
  const liquidAccts = accounts.filter((a) => !a.archived && LIQUID_TYPES.has(a.type));
  const excluded = liquidAccts.filter((a) => (a.currency || cur) !== cur).map((a) => a.name);
  let liquid = 0; const stale = [];
  for (const a of liquidAccts.filter((x) => (x.currency || cur) === cur)) {
    const last = (a.balances || []).filter((x) => x.date <= today).sort((x, y) => x.date.localeCompare(y.date)).at(-1);
    if (!last) continue;
    if (daysBetween(last.date, today) > staleDays) stale.push(a.name);
    liquid += toMinor(last.amount, cur) || 0;
  }
  const months = monthsOfSpending(txns, today, 6, cur, curOf).filter((x) => x.txns > 0).slice(0, 3);
  if (!liquidAccts.length) return { status: "unavailable", why: "No checking, savings or cash accounts yet.", excluded, stale };
  if (!months.length) return { status: "unavailable", why: "Needs at least one whole month of transactions.", liquid: fromMinor(liquid, cur), excluded, stale };
  const monthly = Math.round(months.reduce((x, m) => x + (toMinor(m.out, cur) || 0), 0) / months.length);
  if (monthly <= 0) return { status: "unavailable", why: "No personal spending recorded in those months.", liquid: fromMinor(liquid, cur), excluded, stale };
  return { status: "ok", liquid: fromMinor(liquid, cur), monthly: fromMinor(monthly, cur), months: Math.round((liquid / monthly) * 10) / 10, basis: months.map((m) => m.month), estimate: true, excluded, stale };
}
/** Where income came from in a period (personal and business kept apart): [{ name, scope, amount, count }] largest first. */
export function incomeSources(txns = [], a, b, cur = "USD", curOf = () => cur) {
  const by = new Map();
  for (const t of txns) {
    if (t.kind !== "income" || t.dupOf || t.pairId || t.date < a || t.date > b || curOf(t) !== cur) continue;
    const name = t.merchant || t.category || "Unnamed";
    const key = `${t.scope === "business" ? "b" : "p"}|${name.toLowerCase()}`;
    const e = by.get(key) || { name, scope: t.scope === "business" ? "business" : DIST.test(`${t.category || ""} ${t.note || ""}`) ? "distribution" : "personal", minor: 0, count: 0 };
    e.minor += toMinor(Math.abs(Number(t.amount) || 0), cur) || 0; e.count += 1; by.set(key, e);
  }
  return [...by.values()].sort((x, y) => y.minor - x.minor).map(({ minor, ...e }) => ({ ...e, amount: fromMinor(minor, cur) }));
}
/** Single purchases at or above a threshold in a period (spending only; not transfers, copies or regular bills). */
export function largePurchases(txns = [], a, b, threshold, cur = "USD", curOf = () => cur, bills = []) {
  const min = toMinor(threshold, cur);
  // regular bills (rent, a yearly plan) aren't purchases: anything linked to a bill, marked recurring, or paid to a bill's name is left out
  const billNames = new Set(bills.flatMap((x) => [x.name, x.merchantKey]).filter(Boolean).map((x) => String(x).toLowerCase()));
  const regular = (t) => t.billId || t.recurring || billNames.has(String(t.merchant || "").toLowerCase());
  return txns.filter((t) => t.kind === "expense" && !t.dupOf && !t.pairId && !regular(t) && t.date >= a && t.date <= b && curOf(t) === cur && (toMinor(Math.abs(Number(t.amount) || 0), cur) || 0) >= min)
    .sort((x, y) => Math.abs(y.amount) - Math.abs(x.amount));
}
/**
 * Personal spending by month for the last `n` whole months, oldest first, with the top categories. A month with no
 * transactions is `null` (no data), not zero.
 */
export function spendTrend(txns = [], today, n = 6, cur = "USD", curOf = () => cur) {
  const res = [];
  let m = prevMonth(monthStart(today));
  for (let i = 0; i < n; i++) {
    const a = m, b = monthEnd(m);
    const inMonth = txns.filter((t) => t.date >= a && t.date <= b && !t.dupOf && curOf(t) === cur);
    const cats = {};
    for (const t of inMonth) if (t.kind === "expense" && t.scope !== "business" && !t.pairId) cats[t.category || "Uncategorised"] = (cats[t.category || "Uncategorised"] || 0) + (toMinor(Math.abs(t.amount), cur) || 0);
    const total = Object.values(cats).reduce((x, y) => x + y, 0);
    res.push({ month: m.slice(0, 7), total: inMonth.length ? fromMinor(total, cur) : null, top: Object.entries(cats).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([c, v]) => ({ category: c, amount: fromMinor(v, cur) })) });
    m = prevMonth(m);
  }
  return res.reverse();
}
