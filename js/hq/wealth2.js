/* ──────────────────────────────────────────────────────────────────────────
   Wealth 2.0 arithmetic (Sprint 07, milestones 15–28): subscriptions, the
   financial calendar, credit cards, loans, what people owe, net worth with
   assets and liabilities, tax years and observations. Pure functions on
   records, tested in test/s7wealth.test.js. Money goes through money.js.

   Honest by construction:
     - expected money (income, a reimbursement) is never shown as received;
     - a card payment and a transfer are never spending;
     - a loan is a liability once: when an account already tracks it, the
       loan record doesn't add it again;
     - points are worth cash only at a value you set, labelled;
     - an observation always says what it's based on.
   ────────────────────────────────────────────────────────────────────────── */
import { toMinor, fromMinor, equivalents, nextDate, stepDate, daysBetween, priceChanges, convert, loanLedger, schedule, ledger, shares, sharesIn, investReturn, goalOverlap, countsAsFlow, sum } from "./money.js";
import { merchantKey, detectRecurring } from "./wealthintel.js";
import { addDays } from "./recur.js";
import { balanceOn } from "./wealth.js";

/* ── subscriptions ── */
/** A bill's recurrence as money.js's frequency: { unit, every } (null when it doesn't repeat). */
export function freqOf(b) {
  const r = b?.recur;
  if (!r) return null;
  const n = r.interval || 1;
  if (r.freq === "monthly" || r.freq === "months") return { unit: "month", every: n };
  if (r.freq === "yearly") return { unit: "year", every: n };
  if (r.freq === "weekly" || r.freq === "weekdays") return { unit: "week", every: n };
  if (r.freq === "daily") return { unit: "day", every: n };
  if (r.freq === "every") return { unit: "day", every: n };
  return null;
}
const FREQ_TEXT = { day: ["day", "days"], week: ["week", "weeks"], month: ["month", "months"], quarter: ["quarter", "quarters"], year: ["year", "years"] };
export const freqText = (f) => (!f ? "One-off" : f.every === 1 ? `Every ${FREQ_TEXT[f.unit][0]}` : `Every ${f.every} ${FREQ_TEXT[f.unit][1]}`);
/** Price history for a subscription: what you recorded, plus what its matched charges show (labelled by source). */
export function priceHistory(b, txns = []) {
  const recorded = (b.prices || []).map((p) => ({ date: p.date, amount: p.amount, source: "recorded" }));
  const key = b.merchantKey;
  const charged = key ? txns.filter((t) => !t.archived && t.amount < 0 && merchantKey(t.merchant) === key).map((t) => ({ date: t.date, amount: -t.amount, source: "charged", id: t.id })) : [];
  const all = [...recorded, ...charged].sort((a, c) => a.date.localeCompare(c.date));
  return { all, changes: priceChanges(all.map((x) => ({ date: x.date, amount: x.amount })), b.currency || "USD") };
}
/**
 * Every subscription with what it costs per month and year, when it next charges, and anything to know
 * (trial ending, price up). Bills of kind "subscription" are subscriptions; installments are kept apart.
 */
export function subsView(bills = [], { txns = [], today, cur = "USD", rates = {} } = {}) {
  const subs = bills.filter((b) => !b.archived && b.kind === "subscription");
  const rows = subs.map((b) => {
    const f = freqOf(b);
    const c = b.currency || cur;
    const eq = b.amount != null && f ? equivalents(b.amount, c, f) : { monthly: null, yearly: null, exact: false };
    const conv = (v) => (v == null ? null : convert(v, c, cur, { ...rates, __base: cur }));
    const live = ["active", "trial"].includes(b.status || "active");
    const next = live && b.due && f ? nextDate(b.due, f, today) : live ? b.due || null : null;
    const ph = priceHistory(b, txns);
    const up = ph.changes.filter((x) => x.change > 0).at(-1) || null;
    const trialIn = b.status === "trial" && b.trialEnds ? daysBetween(today, b.trialEnds) : null;
    const monthly = conv(eq.monthly), yearly = conv(eq.yearly);
    return { b, freq: f, live, next, nextIn: next ? daysBetween(today, next) : null, monthly: monthly?.amount ?? null, yearly: yearly?.amount ?? null, estimated: !eq.exact || monthly?.basis === "estimated", missingRate: !!monthly?.missing, priceUp: up, history: ph, trialIn, scope: b.scope || "personal", category: b.category || "Other" };
  });
  const liveRows = rows.filter((r) => r.live);
  const sumM = (rs, k) => fromMinor(rs.reduce((a, r) => a + (toMinor(r[k], cur) || 0), 0), cur);
  const byCat = {};
  for (const r of liveRows) byCat[r.category] = fromMinor((toMinor(byCat[r.category] || 0, cur) || 0) + (toMinor(r.monthly, cur) || 0), cur);
  return {
    rows, live: liveRows, monthly: sumM(liveRows, "monthly"), yearly: sumM(liveRows, "yearly"),
    personal: sumM(liveRows.filter((r) => r.scope !== "business"), "monthly"), business: sumM(liveRows.filter((r) => r.scope === "business"), "monthly"),
    byCategory: byCat, upcoming: liveRows.filter((r) => r.next && r.nextIn != null && r.nextIn <= 30).sort((a, b) => a.next.localeCompare(b.next)),
    trials: rows.filter((r) => r.trialIn != null && r.trialIn >= -3).sort((a, b) => a.trialIn - b.trialIn), increases: rows.filter((r) => r.priceUp),
    missingRate: liveRows.filter((r) => r.missingRate).length,
  };
}
/** What cancelling some subscriptions would save (a hypothetical, labelled so by the page). */
export function whatIf(view, cancelIds = [], cur = "USD") {
  const set = new Set(cancelIds);
  const gone = view.live.filter((r) => set.has(r.b.id));
  const m = gone.reduce((a, r) => a + (toMinor(r.monthly, cur) || 0), 0), y = gone.reduce((a, r) => a + (toMinor(r.yearly, cur) || 0), 0);
  return { monthly: fromMinor(m, cur), yearly: fromMinor(y, cur), count: gone.length, after: fromMinor((toMinor(view.monthly, cur) || 0) - m, cur) };
}
/** Several live subscriptions in one category (e.g. three video services): worth a look, never a verdict. */
export function overlaps(view) {
  const by = {};
  for (const r of view.live) (by[r.category] ||= []).push(r);
  return Object.entries(by).filter(([c, rs]) => rs.length >= 2 && c !== "Other").map(([category, rs]) => ({ category, rows: rs, monthly: rs.reduce((a, r) => a + (r.monthly || 0), 0) }));
}
const INSTALL = /\b(installment|instalment|afterpay|klarna|affirm|sezzle|pay in 4|payment \d+ of \d+)\b/i;
/**
 * Recurring charges that could be subscriptions, sorted out from installment plans, card payments, transfers
 * and ordinary repeated shopping. → [{ key, name, kind: "subscription" | "installment" | "repeat", amount, freq, why, ...detected }]
 * Ones you already track (a bill with that merchant) are left out.
 */
export function subCandidates(txns = [], bills = [], today) {
  const known = new Set(bills.map((b) => b.merchantKey).filter(Boolean));
  const dismissed = new Set();
  return detectRecurring(txns.filter(countsAsFlow), today).filter((d) => !known.has(d.key) && !dismissed.has(d.key)).map((d) => {
    const sample = txns.find((t) => d.ids.includes(t.id));
    const text = `${sample?.merchant || ""} ${sample?.note || ""}`;
    if (INSTALL.test(text)) return { ...d, kind: "installment", why: "Says it's a payment plan: it ends, so it isn't a subscription" };
    // a subscription charges the same amount each time (a price rise shows once, on the latest charge)
    const amts = txns.filter((t) => d.ids.includes(t.id)).sort((a, b) => a.date.localeCompare(b.date)).map((t) => -t.amount);
    const prior = amts.slice(0, -1);
    const priorSteady = prior.length > 0 && prior.every((a) => Math.abs(a - prior[0]) <= Math.max(0.05, prior[0] * 0.01));
    const lastOk = Math.abs(amts.at(-1) - prior[0]) <= Math.max(0.05, prior[0] * 0.01) || !!d.increased;
    if (!(priorSteady && lastOk)) return { ...d, kind: "repeat", why: "Repeats, but the amount varies: more like regular shopping" };
    return { ...d, kind: "subscription", why: `${d.count} charges ${d.freq}${d.increased ? `, last one up from ${d.increased.from}` : ", same amount"}` };
  });
}

/* ── the financial calendar ── */
/**
 * Money dates between two days, all together: bills, subscription renewals, card due dates, loan payments, expected
 * reimbursements, trip payment deadlines and income you expect. Expected money is marked expected, never received.
 * → [{ date, kind, title, amount, currency, dir: "out" | "in", expected, ref: { k, id } }]
 */
export function finCalendar({ bills = [], accounts = [], loans = [], expected = [], tripDeadlines = [], owedToMe = [] } = {}, from, to) {
  const out = [];
  const each = (anchor, f, fn) => { if (!anchor) return; if (!f) { if (anchor >= from && anchor <= to) fn(anchor); return; } let d = nextDate(anchor, f, from); for (let i = 0; d && d <= to && i < 400; i++) { fn(d); d = stepDate(d, f.unit, f.every); } };
  for (const b of bills) {
    if (b.archived || !["active", "trial"].includes(b.status || "active")) continue;
    each(b.due, freqOf(b), (d) => out.push({ date: d, kind: b.kind === "subscription" ? "subscription" : "bill", title: b.name, amount: b.amount ?? null, currency: b.currency, dir: "out", expected: false, autopay: !!b.autopay, ref: { k: "bill", id: b.id } }));
    if (b.status === "trial" && b.trialEnds && b.trialEnds >= from && b.trialEnds <= to) out.push({ date: b.trialEnds, kind: "trial", title: `${b.name}: free trial ends`, amount: b.amount ?? null, currency: b.currency, dir: "out", expected: false, ref: { k: "bill", id: b.id } });
  }
  for (const a of accounts) {
    if (a.archived || a.type !== "credit" || !a.dueDay) continue;
    each(dayInMonth(from, a.dueDay), { unit: "month", every: 1 }, (d) => out.push({ date: d, kind: "card", title: `${a.name} payment due`, amount: a.minPay ?? null, currency: a.currency, dir: "out", expected: false, minimum: true, autopay: !!a.autopay, ref: { k: "account", id: a.id } }));
    if (a.annualFee && a.feeMonth) { const y = from.slice(0, 4); for (const yy of [y, String(Number(y) + 1)]) { const d = `${yy}-${String(a.feeMonth).padStart(2, "0")}-01`; if (d >= from && d <= to) out.push({ date: d, kind: "fee", title: `${a.name} annual fee (month)`, amount: a.annualFee, currency: a.currency, dir: "out", expected: false, ref: { k: "account", id: a.id } }); } }
  }
  for (const l of loans) {
    if (l.archived || l.status !== "active" || !l.payment || !l.firstDue) continue;
    const per = l.perYear || 12;
    const f = per === 12 ? { unit: "month", every: 1 } : per === 52 ? { unit: "week", every: 1 } : per === 26 ? { unit: "week", every: 2 } : per === 4 ? { unit: "quarter", every: 1 } : per === 1 ? { unit: "year", every: 1 } : { unit: "month", every: 1 };
    let n = 0;
    each(l.firstDue, f, (d) => { if (!l.maturity || d <= l.maturity) { out.push({ date: d, kind: "loan", title: `${l.name}: ${l.dir === "lent" ? "repayment due to you" : "payment"}`, amount: l.payment, currency: l.currency, dir: l.dir === "lent" ? "in" : "out", expected: l.dir === "lent", ref: { k: "loan", id: l.id } }); n++; } });
  }
  for (const x of expected) if (x.date >= from && x.date <= to) out.push({ ...x, expected: true, dir: x.dir || "in" });
  for (const x of tripDeadlines) if (x.date >= from && x.date <= to) out.push({ date: x.date, kind: "travel", title: x.text, amount: x.amount ?? null, currency: x.currency, dir: "out", expected: false, ref: x.ref });
  for (const x of owedToMe) out.push({ date: x.date || to, kind: "reimburse", title: `${x.name} owes you`, amount: x.amount, currency: x.currency, dir: "in", expected: true, undated: !x.date, ref: x.ref });
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
}
function dayInMonth(from, day) {
  const [y, m] = from.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

/* ── credit cards ── */
/**
 * A card from what's recorded: balance, limit, utilization, the latest statement, the next due date, interest and
 * fees charged, payments made. Missing pieces are listed, not assumed. Payments to the card aren't purchases.
 */
export function cardView(a, txns = [], today, { balanceOf } = {}) {
  const cur = a.currency || "USD";
  const bal = balanceOf ? balanceOf(a, today) : null;
  const owed = bal ? Math.abs(bal.amount) : null;
  const util = owed != null && a.limit ? owed / a.limit : null;
  const st = (a.statements || []).slice().sort((x, y) => x.close.localeCompare(y.close));
  const last = st.at(-1) || null;
  const mine = txns.filter((t) => t.accountId === a.id && !t.archived);
  const yearAgo = addDays(today, -365);
  const payments = mine.filter((t) => (t.kind === "payment" || t.kind === "transfer") && t.amount > 0 && t.date >= yearAgo);
  const purchases = mine.filter((t) => countsAsFlow(t) && t.amount < 0 && t.date >= addDays(today, -30));
  const interest = mine.filter((t) => /interest|finance charge/i.test(`${t.category} ${t.merchant}`) && t.amount < 0 && t.date >= yearAgo);
  const due = a.dueDay ? nextDue(today, a.dueDay) : last?.due || null;
  const missing = [!bal && "current balance", !a.limit && "credit limit", !a.dueDay && !last?.due && "payment due date", !a.apr && "APR", !st.length && "statements"].filter(Boolean);
  return {
    owed, asOf: bal?.date || null, limit: a.limit ?? null, available: owed != null && a.limit ? fromMinor(toMinor(a.limit, cur) - toMinor(owed, cur), cur) : null, util,
    statement: last, due, dueIn: due ? daysBetween(today, due) : null, minPay: last?.min ?? a.minPay ?? null,
    paid12: sum(payments.map((t) => t.amount), cur), spent30: sum(purchases.map((t) => -t.amount), cur), interest12: sum([...interest.map((t) => -t.amount), ...st.filter((s) => s.close >= yearAgo).map((s) => s.interest || 0)], cur),
    fee: a.annualFee ?? null, missing,
  };
}
function nextDue(today, day) {
  const d0 = dayInMonth(today, day);
  if (d0 >= today) return d0;
  const [y, m] = today.split("-").map(Number);
  const n = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  return dayInMonth(n, day);
}
/** Overall card utilization: owed over limits, only across cards with both known. */
export function utilization(cards) {
  const known = cards.filter((c) => c.owed != null && c.limit);
  if (!known.length) return null;
  const o = known.reduce((a, c) => a + c.owed, 0), l = known.reduce((a, c) => a + c.limit, 0);
  return { owed: o, limit: l, frac: o / l, cards: known.length, of: cards.length };
}

/* ── loans ── */
/** The loan's own interest method, for the ledger (an amortizing loan accrues monthly). */
const methodOf = (l) => (l.method === "amortizing" ? "monthly" : l.method || "zero");
/**
 * A loan as it stands: the ledger from its recorded events (payments split into fees, interest and principal), what's
 * left, the scheduled payments still to come at its payment amount, payoff date, progress, and payments that look late.
 */
export function loanView(l, today) {
  const cur = l.currency || "USD";
  const lg = loanLedger({ principal: l.principal, start: l.start, ratePct: l.method === "zero" ? 0 : l.ratePct || 0, method: methodOf(l), dayCount: l.dayCount, rates: l.rates, cur, premium: l.premium, allocation: l.allocation }, (l.events || []).map((e) => ({ ...e })), today);
  const perYear = l.perYear || 12;
  const nx = nextPayDate(l, today);
  const remaining = lg.balance > 0 && (l.payment || l.n) && !(l.custom || []).length ? schedule({ principal: lg.balance, ratePct: l.method === "zero" ? 0 : l.ratePct || 0, perYear, n: l.payment ? undefined : Math.max(1, (l.n || 12) - paymentsMade(l)), method: l.method === "zero" ? "zero" : "amortizing", start: nx ? stepBack(nx, perYear) : today, paymentAmount: l.payment || null, cur }) : null;
  const paidFrac = l.principal ? Math.min(1, Math.max(0, lg.principalPaid / l.principal)) : null;
  const late = latePayments(l, today);
  // a custom plan (Sprint 10) replaces the level-payment projection: its next unpaid instalment and its last date
  const plan = (l.custom || []).length ? customPlan(l, today) : null;
  if (plan) {
    const open = plan.rows.filter((r) => r.status !== "paid");
    return { ...lg, plan, remaining: null, payoff: open.length ? plan.rows.at(-1).date : null, never: false, paidFrac, late, next: open.find((r) => r.date >= today)?.date || null, dir: l.dir, totalInterest: lg.interestPaid, currency: cur };
  }
  return { ...lg, remaining, payoff: remaining?.payoffDate || null, never: !!remaining?.never, paidFrac, late, next: nextPayDate(l, today), dir: l.dir, totalInterest: lg.interestPaid, currency: cur };
}
/** One payment period before a date (the schedule counts its first row one period after its start). */
const stepBack = (k, perYear) => (perYear === 12 ? stepDate(k, "month", -1) : perYear === 4 ? stepDate(k, "quarter", -1) : perYear === 1 ? stepDate(k, "year", -1) : stepDate(k, "week", perYear === 26 ? -2 : -1));
const paymentsMade = (l) => (l.events || []).filter((e) => e.type === "payment").length;
function nextPayDate(l, today) {
  if (!l.firstDue) return null;
  const per = l.perYear || 12;
  const f = per === 12 ? { unit: "month", every: 1 } : per === 52 ? { unit: "week", every: 1 } : per === 26 ? { unit: "week", every: 2 } : per === 4 ? { unit: "quarter", every: 1 } : { unit: "year", every: 1 };
  return nextDate(l.firstDue, f, today);
}
/**
 * A custom plan: each agreed instalment against what's been paid (payments fill the earliest first).
 * A past instalment counts as late only after the grace period, only while the loan is active.
 * → { rows: [{ date, amount, status: paid|partly|late|due|upcoming, short }], due, paid, left, late: [{ date, short }] }
 */
export function customPlan(l, today) {
  const cur = l.currency || "USD";
  const plan = (l.custom || []).filter((r) => r?.date && Number(r.amount) > 0).slice().sort((a, b) => a.date.localeCompare(b.date));
  if (!plan.length) return null;
  const paid = (l.events || []).filter((e) => e.type === "payment" && e.date <= today).reduce((a, e) => a + (toMinor(e.amount, cur) || 0), 0);
  const grace = l.graceDays || 0, active = (l.status || "active") === "active";
  let cum = 0, late = null;
  const rows = plan.map((r) => {
    const amt = toMinor(r.amount, cur), before = cum; cum += amt;
    const covered = Math.max(0, Math.min(amt, paid - before));
    let status;
    if (covered >= amt) status = "paid";
    else if (r.date > today) status = covered > 0 ? "partly" : "upcoming";
    else if (active && addDays(r.date, grace) < today) status = "late";
    else status = covered > 0 ? "partly" : "due";
    const short = fromMinor(amt - covered, cur);
    if (status === "late") late = { date: r.date, short: fromMinor(cum - Math.min(paid, cum), cur) };
    return { date: r.date, amount: fromMinor(amt, cur), note: r.note || "", status, short };
  });
  return { rows, due: fromMinor(cum, cur), paid: fromMinor(Math.min(paid, cum), cur), left: fromMinor(Math.max(0, cum - paid), cur), late: late ? [late] : [] };
}
/** Scheduled dates (from the first due date, or the custom plan) that passed with less paid than scheduled by then. A grace period counts. */
export function latePayments(l, today) {
  if ((l.custom || []).length) return l.status === "active" ? customPlan(l, today)?.late || [] : [];
  if (!l.firstDue || !l.payment || l.status !== "active") return [];
  const per = l.perYear || 12;
  const f = per === 12 ? { unit: "month", every: 1 } : per === 52 ? { unit: "week", every: 1 } : per === 26 ? { unit: "week", every: 2 } : per === 4 ? { unit: "quarter", every: 1 } : { unit: "year", every: 1 };
  const cur = l.currency || "USD";
  const grace = l.graceDays || 0;
  const paid = (l.events || []).filter((e) => e.type === "payment").sort((a, b) => a.date.localeCompare(b.date));
  const out = [];
  let d = l.firstDue, due = 0;
  for (let i = 0; i < 600 && addDays(d, grace) < today; i++) {
    due += toMinor(l.payment, cur);
    const by = addDays(d, grace);
    const got = paid.filter((e) => e.date <= by).reduce((a, e) => a + (toMinor(e.amount, cur) || 0), 0);
    if (got < due) out.push({ date: d, short: fromMinor(due - got, cur) });
    d = stepDate(l.firstDue, f.unit, f.every * (i + 1));
  }
  // only the latest shortfall matters for "overdue now"; earlier ones were caught up if the latest isn't short
  return out.length ? [out.at(-1)] : [];
}

/* ── what people owe ── */
/**
 * Per person: shared expenses (who paid, their share), peer payments (settlements, gifts, loans), and loans — what
 * they owe you and what you owe them, from one set of records. Gifts change nothing owed. Loans are kept apart from
 * shared-expense balances so the two never blur. → { [personId]: { owesMe, iOwe, net, sharedPaidByMe, sharedPaidByThem, settledIn, settledOut, loans: [...], items } }
 */
export function peopleBalances({ expenses = [], peers = [], loans = [], reservations = [], cur = "USD", rates = {}, today } = {}) {
  const conv = (amt, c) => (amt == null ? null : convert(amt, c || cur, cur, { ...rates, __base: cur }));
  const exps = [];
  const missing = [];
  for (const e of expenses.filter((x) => !x.archived && x.paid !== "planned" && x.actual != null)) {
    const sp = e.split || { mode: "payer", among: [e.paidBy || "me"] };
    // the split is in the expense's own currency (fixed amounts are), then converted
    const sh = sharesIn(e.actual, e.currency || cur, cur, { ...sp, payer: e.paidBy || "me" }, rates);
    if (sh.missing) { missing.push(e.id); continue; }
    if (!sh.ok) { missing.push(e.id); continue; } // a split that doesn't add up is listed, not guessed
    exps.push({ id: e.id, paidBy: e.paidBy || "me", shares: sh.shares, title: e.title, date: e.date, tripId: e.tripId });
  }
  for (const r of reservations.filter((x) => !x.archived && x.status !== "cancelled" && x.payment === "paid" && x.actual != null && x.split && x.split.mode !== "payer")) {
    const sh = sharesIn(r.actual, r.currency || cur, cur, { ...r.split, payer: r.paidBy || "me" }, rates);
    if (!sh.ok) { missing.push(r.id); continue; }
    exps.push({ id: r.id, paidBy: r.paidBy || "me", shares: sh.shares, title: r.name, tripId: r.tripId });
  }
  const settle = [];
  for (const p of peers.filter((x) => !x.archived && x.status !== "cancelled" && x.status !== "failed" && x.person && ["reimbursement", "shared"].includes(x.purpose))) {
    const c = conv(p.amount, p.currency);
    if (c.missing) { missing.push(p.id); continue; }
    settle.push(p.dir === "received" ? { from: p.person, to: "me", amount: c.amount } : { from: "me", to: p.person, amount: c.amount });
  }
  const L = ledger(exps, settle, cur);
  const ids = new Set([...L.people.filter((x) => x !== "me"), ...peers.map((p) => p.person).filter(Boolean), ...loans.map((l) => l.person).filter(Boolean)]);
  const out = {};
  for (const id of ids) {
    const pair = L.pair(id, "me"); // >0: they owe me
    const ex = exps.filter((e) => e.paidBy === id || e.shares[id] != null);
    const pp = peers.filter((p) => p.person === id && !p.archived);
    const ln = loans.filter((l) => l.person === id && !l.archived).map((l) => ({ l, v: loanView(l, today) }));
    out[id] = {
      owesMe: pair > 0 ? pair : 0, iOwe: pair < 0 ? -pair : 0, net: pair,
      sharedPaidByMe: sum(ex.filter((e) => e.paidBy === "me").map((e) => e.shares[id] || 0), cur),
      sharedPaidByThem: sum(ex.filter((e) => e.paidBy === id).map((e) => e.shares.me || 0), cur),
      settledIn: sum(pp.filter((p) => p.dir === "received" && ["reimbursement", "shared"].includes(p.purpose) && p.status === "completed").map((p) => conv(p.amount, p.currency).amount), cur),
      settledOut: sum(pp.filter((p) => p.dir === "sent" && ["reimbursement", "shared"].includes(p.purpose) && p.status === "completed").map((p) => conv(p.amount, p.currency).amount), cur),
      gifts: pp.filter((p) => p.purpose === "gift"), loans: ln,
      loanOwesMe: sum(ln.filter((x) => x.l.dir === "lent").map((x) => x.v.balance), cur), loanIOwe: sum(ln.filter((x) => x.l.dir === "borrowed").map((x) => x.v.balance), cur),
      expenses: ex, payments: pp,
    };
  }
  return { people: out, missing };
}

/* ── net worth with assets and liabilities ── */
/**
 * Net worth from accounts (cash, investments, cards, loans you track as accounts, property and other assets at your
 * ownership share) and from loan records not already represented by an account. Receivables (money lent) can be
 * included or not. → { assets, liabilities, total, liquid, illiquid, byType, rows, stale, estimated, missing }
 */
export function netWorth2({ accounts = [], loans = [], balanceOf, today, cur = "USD", rates = {}, staleDays = 45, includeLent = true, scope = "personal" } = {}) {
  const rows = [];
  const missing = [], stale = [];
  const linked = new Set(loans.map((l) => l.accountId).filter(Boolean));
  for (const a of accounts.filter((x) => !x.archived && !x.exclude && (scope === "all" || (x.scope || "personal") === scope))) {
    const b = balanceOf(a, today);
    if (!b) { missing.push({ k: "account", id: a.id, name: a.name, why: "no balance recorded" }); continue; }
    const c = convert(b.amount, a.currency || cur, cur, { ...rates, __base: cur });
    if (c.missing) { missing.push({ k: "account", id: a.id, name: a.name, why: c.why }); continue; }
    const own = a.ownership != null ? a.ownership / 100 : 1;
    const liab = ["credit", "loan", "liability"].includes(a.type);
    // a liability counts against you whichever sign it was recorded with; an asset keeps its sign, at your share
    const m0 = Math.round(toMinor(c.amount, cur) * own);
    const value = fromMinor(liab ? -Math.abs(m0) : m0, cur);
    const old = daysBetween(b.date, today) > staleDays;
    if (old) stale.push(a.id);
    rows.push({ k: "account", id: a.id, name: a.name, type: a.type, value, asOf: b.date, stale: old, estimated: a.type === "asset", valueSource: a.valueSource || null, liquid: ["checking", "savings", "cash"].includes(a.type) || !!a.liquid, source: b.source || "manual", ownership: a.ownership ?? null, linkedLoan: linked.has(a.id) });
  }
  for (const l of loans.filter((x) => !x.archived && x.status !== "paid" && x.status !== "written-off")) {
    if (l.accountId && accounts.some((a) => a.id === l.accountId)) continue; // already counted through its account
    if (l.dir === "lent" && !includeLent) continue;
    const v = loanView(l, today);
    const c = convert(v.balance, l.currency || cur, cur, { ...rates, __base: cur });
    if (c.missing) { missing.push({ k: "loan", id: l.id, name: l.name, why: c.why }); continue; }
    rows.push({ k: "loan", id: l.id, name: l.name, type: l.dir === "lent" ? "receivable" : "loan", value: l.dir === "lent" ? c.amount : -c.amount, asOf: today, calculated: true, liquid: false });
  }
  const m = (f) => fromMinor(rows.filter(f).reduce((a, r) => a + toMinor(r.value, cur), 0), cur);
  const byType = {};
  for (const r of rows) byType[r.type] = fromMinor((toMinor(byType[r.type] || 0, cur) || 0) + toMinor(r.value, cur), cur);
  return { rows, assets: m((r) => r.value > 0), liabilities: fromMinor(-rows.filter((r) => r.value < 0).reduce((a, r) => a + toMinor(r.value, cur), 0), cur), total: m(() => true), liquid: m((r) => r.value > 0 && r.liquid), illiquid: m((r) => r.value > 0 && !r.liquid), byType, stale, missing, estimated: rows.filter((r) => r.estimated).map((r) => r.id) };
}

/* ── tax years ── */
/**
 * A tax year's records, organised (never judged): documents by category, transactions you tagged (tags starting
 * "tax"), income received, and totals per tag. Whether anything is deductible is not Ash HQ's call.
 */
export function taxYear(year, { docs = [], txns = [], cur = "USD" } = {}) {
  const y = String(year);
  const ds = docs.filter((d) => String(d.taxYear || "") === y || (!d.taxYear && d.category === "tax" && (d.createdAt || "").startsWith(y)));
  const tx = txns.filter((t) => (t.date || "").startsWith(y) && !t.archived);
  const tagged = tx.filter((t) => (t.tags || []).some((g) => g.startsWith("tax")));
  const byTag = {};
  for (const t of tagged) for (const g of t.tags.filter((x) => x.startsWith("tax"))) byTag[g] = fromMinor((toMinor(byTag[g] || 0, cur) || 0) + toMinor(t.amount, cur), cur);
  const income = tx.filter((t) => t.kind === "income" && countsAsFlow(t));
  const byDocCat = {};
  for (const d of ds) (byDocCat[d.category] ||= []).push(d);
  return { year: y, docs: ds, byDocCat, tagged, byTag, income: sum(income.map((t) => t.amount), cur), incomeCount: income.length, business: tagged.filter((t) => t.scope === "business").length };
}
/** A CSV summary of a tax year (for you or your accountant): dates, merchants, amounts, tags. No account numbers. */
export function taxCsv(ty) {
  const q = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  const lines = [["Date", "Merchant", "Amount", "Category", "Tags", "Personal or business", "Note"].map(q).join(",")];
  for (const t of ty.tagged) lines.push([t.date, t.merchant, t.amount, t.category, (t.tags || []).join(" "), t.scope || "", t.note].map(q).join(","));
  lines.push("", [q("Documents")].join(","));
  for (const d of ty.docs) lines.push([q(d.title), q(d.category), q(d.issuer || ""), q(d.fileName ? "file kept in Ash HQ" : "details only")].join(","));
  return lines.join("\n");
}

/* ── rewards ── */
/** Points and miles: the latest balance, and a cash value only at a value per point you set (labelled). */
export function rewardView(r) {
  const bs = (r.balances || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  const last = bs.at(-1) || null;
  return { balance: last?.amount ?? null, asOf: last?.date || null, value: last && r.valuePer != null ? Math.round(last.amount * r.valuePer) / 100 : null, basis: r.valuePer != null ? `at ${r.valuePer}¢ a point, your figure${r.valueSource ? ` (${r.valueSource})` : ""}` : "not valued: points aren't cash", change: bs.length > 1 ? last.amount - bs.at(-2).amount : null };
}

/* ── observations ── */
/**
 * Things worth knowing, each with its basis (the records it comes from) and a link. No advice, no scores.
 * inputs: { subs (subsView), cards ([cardView with account]), loans ([{ l, v }]), people (peopleBalances), flows: { this, last }, freshness, trips }
 */
export function observations({ subs, cards = [], loans = [], people = {}, names = {}, flows = null, stale = [], unmatched = 0, uncategorized = 0, cur = "USD", today, fmt = {} } = {}) {
  const out = [];
  const M = fmt.money || ((n) => n), D = fmt.date || ((k) => k); // the page passes formatters; raw values otherwise
  const add = (o) => out.push(o);
  for (const r of subs?.increases || []) if (r.priceUp && daysBetween(r.priceUp.date, today) <= 90) add({ id: `subup:${r.b.id}`, kind: "subscription", weight: 3, title: `${r.b.name} went up to ${M(r.priceUp.to)}`, basis: `From ${M(r.priceUp.from)} on ${D(r.priceUp.date)} (${r.history.all.find((h) => h.date === r.priceUp.date)?.source === "charged" ? "a matched charge" : "price history you recorded"})`, href: "#/subscriptions" });
  for (const r of subs?.trials || []) if (r.trialIn != null && r.trialIn >= 0 && r.trialIn <= 7) add({ id: `trial:${r.b.id}`, kind: "subscription", weight: 4, title: `${r.b.name} trial ends ${r.trialIn === 0 ? "today" : `in ${r.trialIn} days`}`, basis: `Trial end date you recorded (${D(r.b.trialEnds)})`, href: "#/subscriptions" });
  for (const c of cards) {
    if (c.v.util != null && c.v.util >= 0.5) add({ id: `util:${c.a.id}`, kind: "card", weight: 2, title: `${c.a.name} is at ${Math.round(c.v.util * 100)}% of its limit`, basis: `Balance ${M(c.v.owed)} on ${D(c.v.asOf)} against a limit of ${M(c.v.limit)}`, href: "#/bills" });
    if (c.v.dueIn != null && c.v.dueIn >= 0 && c.v.dueIn <= 5 && !c.a.autopay) add({ id: `due:${c.a.id}`, kind: "card", weight: 4, title: `${c.a.name} payment due ${c.v.dueIn === 0 ? "today" : `in ${c.v.dueIn} days`}`, basis: `Due day ${c.a.dueDay} you recorded; no autopay set`, href: "#/bills" });
  }
  for (const { l, v } of loans) if (v.late.length) add({ id: `late:${l.id}`, kind: "loan", weight: 4, title: `${l.name}: ${l.dir === "lent" ? "a repayment to you looks late" : "a payment looks late"}`, basis: `${M(l.payment)} a payment from ${D(l.firstDue)}; ${M(v.late[0].short)} short as of ${D(v.late[0].date)}`, href: `#/loans?id=${encodeURIComponent(l.id)}` });
  for (const [id, p] of Object.entries(people)) if (p.owesMe >= 1) add({ id: `owed:${id}`, kind: "shared", weight: 1, title: `${names[id] || "Someone"} owes you ${M(p.owesMe)}`, basis: `Shared expenses and repayments recorded with them`, href: `#/shared?p=${encodeURIComponent(id)}` });
  if (flows?.this && flows?.last && flows.last.n && flows.this.n) {
    const a = flows.this.spending, b = flows.last.spending;
    if (b > 0 && a > b * 1.25 && a - b > 100) add({ id: "spend-up", kind: "spending", weight: 2, title: `Spending this month is ${Math.round((a / b - 1) * 100)}% above last month so far`, basis: `${M(a)} so far against ${M(b)} for all of last month, transfers and card payments left out`, href: "#/cashflow" });
  }
  if (stale.length) add({ id: "stale", kind: "sync", weight: 1, title: `${stale.length} account${stale.length === 1 ? "" : "s"} without a recent balance`, basis: "Balances older than 45 days, or none recorded", href: "#/accounts" });
  if (uncategorized) add({ id: "uncat", kind: "records", weight: 1, title: `${uncategorized} transaction${uncategorized === 1 ? "" : "s"} without a category`, basis: "Transactions in the last 90 days", href: "#/transactions?f=uncat" });
  if (unmatched) add({ id: "unmatched", kind: "records", weight: 1, title: `${unmatched} peer payment${unmatched === 1 ? "" : "s"} not matched to a bank transaction`, basis: "Completed Venmo, Zelle and other payments with no linked transaction", href: "#/shared" });
  return out.sort((a, b) => b.weight - a.weight);
}

export { investReturn, goalOverlap };

/* ── Investments: what you put in vs what the investments did ───────── */
const FLOW_IN = new Set(["deposit", "transfer_in"]), FLOW_OUT = new Set(["withdrawal", "transfer_out"]);
/** Per investment account over a year: change, net contributions, growth (change − contributions), Modified Dietz. */
export function contribVsGrowth(accounts, trades, today) {
  const from = addDays(today, -365);
  return accounts.filter((a) => ["investment", "retirement"].includes(a.type) && !a.archived).map((a) => {
    // the balance a year ago, or the first one recorded since (the period then starts there and says so)
    const s = balanceOn(a, from) || (a.balances || []).filter((b) => b.date > from && b.date < today).sort((x, y) => (x.date < y.date ? -1 : 1))[0] || null, e = balanceOn(a, today);
    const flows = trades.filter((t) => t.accountId === a.id && t.date > (s?.date || from) && t.date <= (e?.date || today) && (FLOW_IN.has(t.action) || FLOW_OUT.has(t.action)) && t.amount != null).map((t) => ({ date: t.date, amount: FLOW_OUT.has(t.action) ? -Math.abs(t.amount) : Math.abs(t.amount) }));
    const r = investReturn({ start: s?.amount ?? null, end: e?.amount ?? null, startDate: s?.date, endDate: e?.date, flows }, a.currency || "USD");
    return { a, r, from: s?.date || null, to: e?.date || null, flowsN: flows.length };
  });
}

/* ── reconciliation (milestone 26): what needs a look, each with why; nothing is changed here ── */
import { matchTxns, nameScore } from "./links.js";
const LIAB = new Set(["credit", "loan", "liability"]);
/**
 * Buckets of things to check: { groups: [{ id, title, why, items: [{ id, k, text, sub, href, suggest? }] }], total }.
 * inputs: { accounts, txns, purchases, peers, docs, people (peopleBalances().people), names, today, balanceOf, cur, dupIds (Set) }
 */
export function reconcile({ accounts = [], txns = [], purchases = [], peers = [], docs = [], bills = [], people = {}, names = {}, today, balanceOf = () => null, cur = "USD", dupIds = new Set(), largeAt = 250, fmt = {} } = {}) {
  const live = txns.filter((t) => !t.archived && !t.dupOf);
  const M = fmt.money || ((n) => String(n)), D = fmt.date || ((k) => k); // the page formats; raw values otherwise
  const since = (n) => addDays(today, -n);
  const g = [];
  const add = (id, title, why, items) => { if (items.length) g.push({ id, title, why, items }); };
  add("uncat", "Transactions without a category", "Spending and income in the last 90 days with no category. Transfers and card payments don't need one.",
    live.filter((t) => t.date >= since(90) && !t.category && !t.splits?.length && t.kind !== "transfer" && t.kind !== "payment").slice(0, 50)
      .map((t) => ({ id: t.id, k: "txn", text: t.merchant || t.note || "Transaction", sub: `${D(t.date)} · ${M(t.amount)}`, href: "#/transactions?c=Uncategorised" })));
  add("dups", "Possible duplicates", "The same amount, date and description on one account: often an overlapping import. Mark the copy so it isn't counted twice.",
    live.filter((t) => dupIds.has(t.id)).slice(0, 40).map((t) => ({ id: t.id, k: "txn", text: t.merchant || "Transaction", sub: `${D(t.date)} · ${M(t.amount)}`, href: "#/transactions?dup=1" })));
  const hist = [];
  for (const a of accounts.filter((x) => !x.archived && !x.exclude)) {
    const b = balanceOf(a, today);
    const mine = live.filter((t) => t.accountId === a.id).sort((x, y) => x.date.localeCompare(y.date));
    if (!b) hist.push({ id: a.id, k: "account", text: a.name, sub: "No balance recorded yet", href: "#/accounts" });
    else if (daysBetween(b.date, today) > 45) hist.push({ id: a.id, k: "account", text: a.name, sub: `Last balance ${D(b.date)} (${daysBetween(b.date, today)} days ago)`, href: "#/accounts" });
    if (mine.length && mine.at(-1).date < since(45) && ["checking", "credit"].includes(a.type)) hist.push({ id: `${a.id}-t`, k: "account", text: a.name, sub: `No transactions since ${D(mine.at(-1).date)}: an import may be missing`, href: "#/transactions" });
  }
  add("history", "Gaps in account history", "Balances older than 45 days, or everyday accounts with no recent transactions.", hist);
  // a recorded balance change that the transactions between don't explain
  const bad = [];
  for (const a of accounts.filter((x) => !x.archived && (x.balances || []).length >= 2)) {
    const bs = (a.balances || []).slice().sort((x, y) => x.date.localeCompare(y.date));
    const [b1, b2] = bs.slice(-2);
    const between = live.filter((t) => t.accountId === a.id && t.date > b1.date && t.date <= b2.date);
    if (!between.length) continue; // nothing recorded between: nothing to compare (missing isn't zero)
    const norm = (v) => toMinor(LIAB.has(a.type) ? -Math.abs(v) : v, a.currency || cur); // liabilities are kept negative (wealth.js signed)
    const delta = norm(b2.amount) - norm(b1.amount);
    const flow = between.reduce((s, t) => s + (toMinor(t.amount, a.currency || cur) || 0), 0);
    if (Math.abs(delta - flow) > 1) bad.push({ id: a.id, k: "account", text: a.name, sub: `Balance moved ${M(fromMinor(delta, cur))} from ${D(b1.date)} to ${D(b2.date)}; the ${between.length} transactions between add to ${M(fromMinor(flow, cur))} (off by ${M(fromMinor(delta - flow, cur))})`, href: "#/accounts" });
  }
  add("balances", "Balances that don't match their transactions", "Either a transaction is missing, or a balance was entered for a different day.", bad);
  const obl = [];
  for (const [id, p] of Object.entries(people)) {
    const net = (p.owesMe + p.loanOwesMe) - (p.iOwe + p.loanIOwe);
    if (Math.abs(net) >= 1) obl.push({ id, k: "person", text: names[id] || "Someone", sub: net > 0 ? `Owes you ${M(net)}` : `You owe ${M(-net)}`, href: `#/shared?p=${encodeURIComponent(id)}` });
  }
  for (const x of peers.filter((x) => x.status === "pending")) obl.push({ id: x.id, k: "peer", text: x.purpose || "A payment", sub: `Still pending since ${x.date ? D(x.date) : "an unknown date"}`, href: "#/shared" });
  add("owed", "Unsettled between people", "Shared costs, repayments and loans that haven't evened out.", obl);
  add("refunds", "Refunds and disputes in progress", "Pending refunds are kept apart from completed ones until the money arrives.",
    purchases.filter((p) => p.refund === "pending" || p.disputed).map((p) => ({ id: p.id, k: "purchase", text: p.item, sub: [p.refund === "pending" ? `Refund pending${p.refundAmount != null ? ` (${M(p.refundAmount)})` : ""}` : "", p.disputed ? "Disputed with the bank" : ""].filter(Boolean).join(" · "), href: "#/purchases" })));
  const taken = new Set(purchases.map((p) => p.txnId).filter(Boolean));
  const unmatched = [];
  for (const p of purchases.filter((x) => !x.txnId && x.amount && x.date && x.date >= since(120) && !["wishlist", "cancelled"].includes(x.status))) {
    const m = matchTxns(p, live, { amount: p.amount, currency: p.currency || cur, date: p.date, name: p.merchant || p.item, window: 10, taken });
    unmatched.push({ id: p.id, k: "purchase", text: p.item, sub: `${D(p.date)} · ${M(p.amount)}${m[0] ? ` · possible match: ${m[0].why.join(", ")}` : " · no matching bank transaction found"}`, href: "#/purchases", suggest: m[0] && m[0].score >= 0.55 ? { txnId: m[0].id, why: m[0].why, score: m[0].score } : null });
  }
  add("unmatched", "Purchases not linked to a bank transaction", "Suggestions need your review; nothing is linked automatically here.", unmatched.slice(0, 30));
  const receipted = new Set([...purchases.map((p) => p.txnId), ...docs.flatMap((d) => [...(d.links || []).filter((l) => l.k === "txn").map((l) => l.id), d.txnId])].filter(Boolean));
  add("receipts", "Missing receipts", `Business expenses, and anything over ${M(largeAt)} that isn't a tracked bill, in the last 180 days with no receipt or purchase linked. Keeping receipts is your call; this only lists them.`,
    live.filter((t) => t.date >= since(180) && t.amount < 0 && (t.scope === "business" || -t.amount >= largeAt) && t.kind !== "transfer" && t.kind !== "payment" && !receipted.has(t.id)
      && !t.billId && !t.loanId && !t.recurring && !bills.some((b) => b.name && nameScore(b.name, t.merchant) >= 0.5)).slice(0, 40)
      .map((t) => ({ id: t.id, k: "txn", text: t.merchant || "Transaction", sub: `${D(t.date)} · ${M(t.amount)}${t.scope === "business" ? " · business" : ""}`, href: "#/docs" })));
  return { groups: g, total: g.reduce((n, x) => n + x.items.length, 0) };
}

/* ── Sprint 08: savings milestones you can see ── */
/**
 * Milestones along a goal: yours (with an amount), or quarter marks when you set none. Each says whether it's
 * reached; `next` is the first one that isn't, with what's left. `pace` is your average contribution a month over
 * the last 90 days (only from contributions you recorded; null when there are none) and `eta` when that pace would
 * reach the target (calculated; never a guess when there's no pace).
 * → { marks: [{ at, frac, title, reached, own }], next, pace, eta }
 */
export function milestoneTrack(g, current, today) {
  const target = Number(g?.target) || 0;
  if (!(target > 0)) return { marks: [], next: null, pace: null, eta: null };
  const own = (g.milestones || []).filter((m) => Number(m.amount) > 0 && Number(m.amount) <= target).sort((a, b) => a.amount - b.amount);
  const raw = own.length ? own.map((m) => ({ at: Number(m.amount), title: m.title, own: true, done: !!m.done })) : [0.25, 0.5, 0.75].map((f) => ({ at: target * f, title: `${f * 100}%`, own: false }));
  const cur = current == null ? null : Number(current);
  const marks = raw.map((m) => ({ at: m.at, frac: m.at / target, title: m.title, own: m.own, reached: m.done || (cur != null && cur >= m.at) }));
  marks.push({ at: target, frac: 1, title: "Target", own: false, reached: cur != null && cur >= target });
  const n = marks.find((m) => !m.reached) || null;
  const next = n ? { ...n, left: cur == null ? null : Math.max(0, n.at - cur) } : null;
  const since = today ? addDays(today, -90) : "";
  const recent = (g.contributions || []).filter((c) => c.date && (!today || c.date <= today) && (!since || c.date >= since));
  const pace = recent.length ? recent.reduce((s, c) => s + (Number(c.amount) || 0), 0) / 3 : null;
  let eta = null;
  if (cur != null && pace > 0 && cur < target) eta = addDays(today, Math.ceil(((target - cur) / pace) * 30.44));
  return { marks, next, pace: pace > 0 ? pace : null, eta };
}
