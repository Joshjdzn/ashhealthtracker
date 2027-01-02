/* ──────────────────────────────────────────────────────────────────────────
   The money engine (Sprint 07). Every calculation that adds, splits,
   converts or accrues money in Travel and Wealth goes through here, so the
   answers agree everywhere.

   Amounts are stored as decimal numbers already rounded to their currency's
   precision (12.34 dollars, 1500 yen). Every calculation turns them into
   whole minor units first (1234 cents) and works in integers, so adding a
   thousand transactions never drifts by a cent. Results go back to the
   currency's precision only at the end.

   Honest by construction:
     - a conversion without a known rate returns null ("missing"), never a guess;
     - an estimate is replaced by the actual amount once there is one, never
       added to it;
     - a split must add up exactly to the total; the leftover cent of an
       uneven split goes to a named person by a stated rule;
     - reimbursements settle what's owed; they don't change what something
       cost or count as income;
     - transfers between your own accounts and card payments aren't spending.
   Pure functions, no storage, tested in test/s7money.test.js.
   ────────────────────────────────────────────────────────────────────────── */

/* ── currencies and minor units ── */
const EXP = { JPY: 0, KRW: 0, VND: 0, CLP: 0, ISK: 0, HUF: 2, BHD: 3, KWD: 3, OMR: 3, JOD: 3, TND: 3 };
export const exponent = (cur = "USD") => EXP[String(cur).toUpperCase()] ?? 2;
/** 12.34 USD → 1234. Rounds half away from zero at the currency's precision. */
export function toMinor(amount, cur = "USD") {
  if (amount == null || amount === "") return null; // missing isn't zero
  const n = Number(amount);
  if (!Number.isFinite(n)) return null;
  const f = 10 ** exponent(cur);
  return Math.sign(n) * Math.round(Math.abs(n) * f + 1e-9);
}
export const fromMinor = (minor, cur = "USD") => (minor == null ? null : minor / 10 ** exponent(cur));
/** Add amounts of one currency exactly. Nulls are skipped (missing isn't zero: count them separately if it matters). */
export function sum(amounts, cur = "USD") {
  let m = 0;
  for (const a of amounts) { const x = toMinor(a, cur); if (x != null) m += x; }
  return fromMinor(m, cur);
}
export const round = (amount, cur = "USD") => fromMinor(toMinor(amount, cur), cur);

/** A display string: "$1,234.50", "¥1,500". Missing → "—". */
export function fmt(amount, cur = "USD", { cents = true, sign = false } = {}) {
  if (amount == null || !Number.isFinite(Number(amount))) return "—";
  const e = exponent(cur);
  const opts = { style: "currency", currency: String(cur).toUpperCase(), minimumFractionDigits: cents ? e : 0, maximumFractionDigits: cents ? e : 0 };
  let s;
  try { s = new Intl.NumberFormat("en-US", opts).format(Math.abs(amount)); } catch { s = `${Math.abs(amount).toFixed(cents ? e : 0)} ${cur}`; }
  return `${amount < 0 ? "−" : sign && amount > 0 ? "+" : ""}${s}`;
}

/* ── conversion ── */
/**
 * Rates are kept per currency against your reporting currency: { EUR: { rate: 1.0842, asOf: "2026-12-01", source: "ECB", estimated: false } }
 * (1 EUR = 1.0842 USD). → { amount, rate, basis: "same" | "documented" | "estimated" | "actual", asOf, missing }.
 * `actual`: what the bank actually charged in your currency (a transaction's posted amount) wins over any rate.
 */
export function convert(amount, from, to, rates = {}, { actual = null, base = rates?.__base || to } = {}) {
  from = String(from || to).toUpperCase(); to = String(to).toUpperCase(); base = String(base).toUpperCase();
  if (amount == null) return { amount: null, missing: true, basis: "missing" };
  if (actual != null && Number.isFinite(Number(actual))) return { amount: round(actual, to), rate: amount ? Math.abs(actual / amount) : null, basis: "actual", missing: false };
  if (from === to) return { amount: round(amount, to), rate: 1, basis: "same", missing: false };
  const f = from === base ? { rate: 1 } : rateOf(rates, from), t = to === base ? { rate: 1 } : rateOf(rates, to);
  if (!f || !t) return { amount: null, rate: null, basis: "missing", missing: true, why: `No exchange rate recorded for ${!f ? from : to}` };
  const rate = f.rate / t.rate;
  return { amount: round(amount * rate, to), rate, basis: f.estimated || t.estimated ? "estimated" : "documented", asOf: [f.asOf, t.asOf].filter(Boolean).sort()[0] || null, missing: false };
}
const rateOf = (rates, cur) => { const r = rates?.[cur]; return r && Number(r.rate) > 0 ? { rate: Number(r.rate), asOf: r.asOf || null, estimated: !!r.estimated } : null; };
/** Total of mixed-currency items in one currency: → { total, missing: [items without a rate], estimated: bool }. Missing ones aren't counted as zero. */
export function totalIn(items, to, rates = {}, get = (x) => ({ amount: x.amount, currency: x.currency, actual: x.actual })) {
  let m = 0, est = false;
  const missing = [];
  for (const it of items) {
    const g = get(it);
    if (g.amount == null) continue;
    const c = convert(g.amount, g.currency || to, to, { ...rates, __base: to }, { actual: g.actual });
    if (c.missing) { missing.push(it); continue; }
    if (c.basis === "estimated") est = true;
    m += toMinor(c.amount, to);
  }
  return { total: fromMinor(m, to), missing, estimated: est };
}

/* ── splitting ── */
/**
 * Split a total (minor units) by weights so the parts add up exactly. Largest remainder: everyone gets the floor,
 * then the leftover units go to the largest fractional parts; ties go in the order given (so "who gets the extra
 * cent" is predictable and stated).
 */
export function allocate(totalMinor, weights) {
  const W = weights.reduce((a, w) => a + Math.max(0, w), 0);
  if (!weights.length) return [];
  if (W <= 0) return weights.map((_, i) => (i === 0 ? totalMinor : 0));
  const sign = totalMinor < 0 ? -1 : 1, T = Math.abs(totalMinor);
  const raw = weights.map((w) => (T * Math.max(0, w)) / W);
  const base = raw.map(Math.floor);
  let left = T - base.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; k < order.length && left > 0; k++, left--) base[order[k][1]] += 1;
  return base.map((x) => x * sign);
}
/**
 * The shares of an expense, in its currency. split: { mode: "equal" | "percent" | "fixed" | "payer", among: [ids], percents: {id: n}, amounts: {id: amount} }.
 * → { ok, shares: { id: amount }, diff (what's unassigned, fixed mode), why }
 */
export function shares(total, currency, split = {}) {
  const T = toMinor(total, currency);
  const among = [...new Set(split.among || [])];
  if (T == null) return { ok: false, shares: {}, why: "No amount" };
  if (split.mode === "payer" || !among.length) return { ok: true, shares: split.payer ? { [split.payer]: fromMinor(T, currency) } : {} };
  if (split.mode === "fixed") {
    const parts = among.map((id) => toMinor(split.amounts?.[id] ?? 0, currency) || 0);
    const got = parts.reduce((a, b) => a + b, 0);
    const out = Object.fromEntries(among.map((id, i) => [id, fromMinor(parts[i], currency)]));
    return got === T ? { ok: true, shares: out } : { ok: false, shares: out, diff: fromMinor(T - got, currency), why: got < T ? `${fmt(fromMinor(T - got, currency), currency)} isn't assigned yet` : `${fmt(fromMinor(got - T, currency), currency)} more than the total` };
  }
  if (split.mode === "percent") {
    const p = among.map((id) => Number(split.percents?.[id]) || 0);
    const tot = p.reduce((a, b) => a + b, 0);
    if (Math.abs(tot - 100) > 1e-6) return { ok: false, shares: {}, why: `The percentages add up to ${+tot.toFixed(2)}%, not 100%` };
    const parts = allocate(T, p);
    return { ok: true, shares: Object.fromEntries(among.map((id, i) => [id, fromMinor(parts[i], currency)])) };
  }
  const parts = allocate(T, among.map(() => 1)); // equal
  return { ok: true, shares: Object.fromEntries(among.map((id, i) => [id, fromMinor(parts[i], currency)])) };
}

/**
 * Shares of a cost worked out in its own currency, then converted: fixed amounts and percentages are in the cost's
 * currency, and the converted parts add up exactly to the converted total (largest remainder).
 * → { ok, shares: { id: amount in `to` }, amount (converted total), missing, why }
 */
export function sharesIn(total, currency, to, split = {}, rates = {}, { actual = null } = {}) {
  const from = String(currency || to).toUpperCase(), dest = String(to).toUpperCase();
  const orig = shares(total, from, split);
  if (!orig.ok) return { ok: false, shares: {}, why: orig.why };
  const conv = convert(total, from, dest, { ...rates, __base: rates?.__base || dest }, { actual });
  if (conv.missing) return { ok: false, missing: true, shares: {}, why: "No exchange rate" };
  if (from === dest && actual == null) return { ok: true, shares: orig.shares, amount: conv.amount };
  const ids = Object.keys(orig.shares);
  const w = ids.map((id) => Math.abs(toMinor(orig.shares[id], from) || 0));
  const T = toMinor(conv.amount, dest), sign = T < 0 ? -1 : 1;
  const parts = w.some((x) => x > 0) ? allocate(Math.abs(T), w) : ids.map(() => 0);
  return { ok: true, shares: Object.fromEntries(ids.map((id, i) => [id, fromMinor(sign * parts[i], dest)])), amount: conv.amount };
}

/* ── who owes whom ── */
/**
 * Balances between people from shared expenses and settlements, all in one currency (convert first).
 * expense: { total, currency, paidBy, shares: {id: amount}, refundOf? }   settlement: { from, to, amount }
 * → { pair(a, b): what a owes b (negative: b owes a), owedTo(me): {id: amount they owe me}, owes(me): {id: amount I owe} }
 * Reimbursements are settlements: they reduce what's owed and never change a cost.
 */
export function ledger(expenses, settlements = [], cur = "USD") {
  const d = new Map(); // "a→b" minor: a owes b
  const add = (a, b, m) => { if (!a || !b || a === b || !m) return; const k = `${a}→${b}`; d.set(k, (d.get(k) || 0) + m); };
  for (const e of expenses) {
    if (!e?.paidBy || !e.shares) continue;
    for (const [who, amt] of Object.entries(e.shares)) add(who, e.paidBy, toMinor(amt, cur) || 0);
  }
  for (const s of settlements) add(s.to, s.from, toMinor(s.amount, cur) || 0); // from paid to: to now owes from that much back (it cancels)
  const pairM = (a, b) => (d.get(`${a}→${b}`) || 0) - (d.get(`${b}→${a}`) || 0);
  const people = new Set();
  for (const k of d.keys()) for (const p of k.split("→")) people.add(p);
  return {
    pair: (a, b) => fromMinor(pairM(a, b), cur),
    owedTo(me) { const o = {}; for (const p of people) if (p !== me) { const m = pairM(p, me); if (m > 0) o[p] = fromMinor(m, cur); } return o; },
    owes(me) { const o = {}; for (const p of people) if (p !== me) { const m = pairM(me, p); if (m > 0) o[p] = fromMinor(m, cur); } return o; },
    people: [...people],
  };
}

/* ── what something cost ── */
/**
 * One expense line's cost for the totals: the actual amount when there is one, else the estimate (labelled).
 * → { amount, estimated, missing }
 */
export function costOf(x) {
  if (x?.actual != null && Number.isFinite(Number(x.actual))) return { amount: Number(x.actual), estimated: false, missing: false };
  if (x?.estimate != null && Number.isFinite(Number(x.estimate))) return { amount: Number(x.estimate), estimated: true, missing: false };
  return { amount: null, estimated: false, missing: true };
}
/**
 * A trip's (or any group's) money summary in one currency.
 * items: expenses { actual, estimate, currency, paidBy, paid, split, shares?, status, refundOf, reservationId }
 * reservations with their own estimate are counted only when no expense covers them (no double counting).
 * → totals for everyone and for `me`, outstanding payments and reimbursements, and what's missing a rate.
 */
export function tripMoney({ expenses = [], reservations = [], settlements = [], me = "me", cur = "USD", rates = {}, budget = {} }) {
  const covered = new Set(expenses.map((e) => e.reservationId).filter(Boolean));
  const lines = [
    ...expenses.filter((e) => e.status !== "cancelled"),
    ...reservations.filter((r) => !covered.has(r.id) && r.status !== "cancelled" && (r.estimate != null || r.actual != null)).map((r) => ({ id: `res:${r.id}`, fromReservation: r.id, actual: r.actual, estimate: r.estimate, currency: r.currency, paidBy: r.paidBy || me, paid: r.payment === "paid", split: r.split || { mode: "payer", payer: r.paidBy || me }, category: r.category || r.type, travelers: r.travelers })),
  ];
  let allM = 0, allEstM = 0, mineM = 0, upfrontM = 0, outstandingM = 0;
  let anyEst = false;
  const missing = [];
  const byCat = {};
  const forLedger = [];
  for (const x of lines) {
    const c = costOf(x);
    if (c.missing) continue;
    const conv = convert(c.amount, x.currency || cur, cur, { ...rates, __base: cur }, { actual: x.actualBase });
    if (conv.missing) { missing.push(x); continue; }
    const m = toMinor(conv.amount, cur);
    allM += m;
    if (c.estimated) { anyEst = true; allEstM += m; }
    // split in the cost's own currency (fixed amounts are in it), then converted so the parts add up to the converted cost
    const sh = x.shares || sharesIn(c.amount, x.currency || cur, cur, { ...(x.split || {}), payer: x.split?.payer || x.paidBy }, rates, { actual: x.actualBase }).shares;
    mineM += toMinor(sh?.[me] ?? (x.split?.mode === "payer" && (x.split.payer || x.paidBy) === me ? conv.amount : 0), cur) || 0;
    if (x.paidBy === me && x.paid !== false && !c.estimated) upfrontM += m;
    if (x.paid === false && x.paidBy === me) outstandingM += m;
    byCat[x.category || "other"] = (byCat[x.category || "other"] || 0) + m;
    if (!c.estimated && x.paid !== false) forLedger.push({ paidBy: x.paidBy || me, shares: sh });
  }
  const L = ledger(forLedger, settlements, cur);
  const owedToMe = L.owedTo(me), iOwe = L.owes(me);
  const sumObj = (o) => Object.values(o).reduce((a, v) => a + (toMinor(v, cur) || 0), 0);
  return {
    currency: cur,
    total: fromMinor(allM, cur), totalEstimated: fromMinor(allEstM, cur), hasEstimates: anyEst,
    mine: fromMinor(mineM, cur), upfront: fromMinor(upfrontM, cur), outstanding: fromMinor(outstandingM, cur),
    owedToMe, iOwe, owedToMeTotal: fromMinor(sumObj(owedToMe), cur), iOweTotal: fromMinor(sumObj(iOwe), cur),
    byCategory: Object.fromEntries(Object.entries(byCat).map(([k, v]) => [k, fromMinor(v, cur)])),
    remaining: { combined: budget.combined != null ? fromMinor(toMinor(budget.combined, cur) - allM, cur) : null, personal: budget.personal != null ? fromMinor(toMinor(budget.personal, cur) - mineM, cur) : null },
    missingRate: missing.map((x) => x.id || x.fromReservation),
  };
}

/* ── cash flow classification ── */
/** Does this transaction count as spending or income? Transfers between your own accounts and card payments don't. */
export function countsAsFlow(t) {
  if (!t) return false;
  if (t.kind === "transfer" || t.kind === "payment") return false;
  if (t.pairId) return false; // the other side of a matched transfer or card payment
  if (t.dupOf) return false; // a copy you marked as a duplicate: kept, not counted twice
  return true;
}

/* ── subscriptions and recurring amounts ── */
const PER_YEAR = { day: 365.25, week: 52.1775, month: 12, quarter: 4, year: 1 };
/** What a recurring amount comes to per month and per year. freq: { unit, every }. Estimates for day/week units (calendar months differ). */
export function equivalents(amount, cur = "USD", freq = { unit: "month", every: 1 }) {
  const per = (PER_YEAR[freq?.unit] ?? 12) / Math.max(1, Number(freq?.every) || 1);
  const yearM = Math.round((toMinor(amount, cur) || 0) * per);
  return { monthly: fromMinor(Math.round(yearM / 12), cur), yearly: fromMinor(yearM, cur), exact: freq?.unit === "month" || freq?.unit === "year" || freq?.unit === "quarter" };
}
/** The next date on or after `today` for something that recurs from `anchor`. */
export function nextDate(anchor, freq = { unit: "month", every: 1 }, today) {
  if (!anchor) return null;
  const every = Math.max(1, Number(freq?.every) || 1);
  // counted from the anchor each time, so the 31st stays the 31st (or the month's last day), not drifting to the 28th
  let d = anchor;
  for (let k = 1; k < 5000 && d < today; k++) d = stepDate(anchor, freq.unit || "month", every * k);
  return d;
}
export function stepDate(k, unit, n = 1) {
  const [y, m, d] = k.split("-").map(Number);
  if (unit === "day") return iso(new Date(Date.UTC(y, m - 1, d + n)));
  if (unit === "week") return iso(new Date(Date.UTC(y, m - 1, d + 7 * n)));
  const months = unit === "year" ? 12 * n : unit === "quarter" ? 3 * n : n;
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d, last))));
}
const iso = (dt) => dt.toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.UTC(...b.split("-").map((x, i) => (i === 1 ? x - 1 : +x))) - Date.UTC(...a.split("-").map((x, i) => (i === 1 ? x - 1 : +x)))) / 86_400_000);
/** Price changes in a list of { date, amount }: → [{ date, from, to, change, pct }] (increases and decreases). */
export function priceChanges(history = [], cur = "USD") {
  const h = history.filter((x) => x?.date && x.amount != null).slice().sort((a, b) => a.date.localeCompare(b.date));
  const out = [];
  for (let i = 1; i < h.length; i++) {
    const a = toMinor(h[i - 1].amount, cur), b = toMinor(h[i].amount, cur);
    if (a !== b) out.push({ date: h[i].date, from: fromMinor(a, cur), to: fromMinor(b, cur), change: fromMinor(b - a, cur), pct: a ? +(((b - a) / a) * 100).toFixed(1) : null });
  }
  return out;
}

/* ── loans ── */
/** The level payment for an amortizing loan: principal, annual rate (%), payments per year, number of payments. */
export function payment(principal, ratePct, perYear, n) {
  if (!(n > 0)) return null;
  const i = ratePct / 100 / perYear;
  if (!i) return principal / n;
  return (principal * i) / (1 - (1 + i) ** -n);
}
/**
 * A projected schedule (calculator or "what's left"): amortizing with a level payment, or interest-only, or
 * interest-free. extra: added to every payment; lump: { period: amount }. Interest is rounded to the cent each period.
 * → { rows: [{ n, date, payment, interest, principal, balance }], totalInterest, totalPaid, payoffDate, periods }
 */
export function schedule({ principal, ratePct = 0, perYear = 12, n, method = "amortizing", start, extra = 0, lump = {}, cur = "USD", paymentAmount = null }) {
  const P = toMinor(principal, cur);
  if (P == null || P <= 0) return { rows: [], totalInterest: 0, totalPaid: 0, payoffDate: null, periods: 0 };
  const i = ratePct / 100 / perYear;
  const level = paymentAmount != null ? toMinor(paymentAmount, cur) : method === "interest-only" ? null : Math.round(payment(P, ratePct, perYear, n));
  const stepUnit = perYear === 12 ? "month" : perYear === 52 ? "week" : perYear === 26 ? "week" : perYear === 4 ? "quarter" : perYear === 1 ? "year" : "month";
  const stepN = perYear === 26 ? 2 : 1;
  let bal = P, totI = 0, totPaid = 0, date = start || null;
  const rows = [];
  const cap = n ? n * 4 + 12 : 1200; // with only a payment amount, run until it's paid (or 100 years of months)
  for (let k = 1; k <= cap && bal > 0; k++) {
    if (date) date = stepDate(date, stepUnit, stepN);
    const interest = method === "zero" ? 0 : Math.round(bal * i);
    let pay = method === "interest-only" ? interest + (k >= n ? bal : 0) : level;
    if (level != null && pay <= interest && method !== "interest-only") return { rows, totalInterest: fromMinor(totI, cur), totalPaid: fromMinor(totPaid, cur), payoffDate: null, periods: k - 1, never: true, why: "The payment doesn't cover the interest, so the balance never falls." };
    pay += toMinor(extra, cur) || 0;
    pay += toMinor(lump[k] || 0, cur) || 0;
    if (method === "amortizing" && paymentAmount == null && k === n) pay = bal + interest; // the last payment clears the rounding
    if (pay > bal + interest) pay = bal + interest;
    const princ = pay - interest;
    bal -= princ;
    totI += interest; totPaid += pay;
    rows.push({ n: k, date, payment: fromMinor(pay, cur), interest: fromMinor(interest, cur), principal: fromMinor(princ, cur), balance: fromMinor(bal, cur) });
  }
  return { rows, totalInterest: fromMinor(totI, cur), totalPaid: fromMinor(totPaid, cur), payoffDate: rows.at(-1)?.date || null, periods: rows.length };
}
/**
 * What actually happened on a loan: payments as recorded, interest accrued between them by the loan's own method,
 * rate changes from their dates, fees, write-offs. Each payment goes to fees, then interest, then principal unless
 * the payment says otherwise (a recorded split wins).
 * loan: { principal, start, ratePct, method: "simple-daily" | "monthly" | "zero", dayCount: 365 | 360, rates: [{date, ratePct}], cur,
 *         premium (a fixed amount owed from the start), allocation: "standard" (fees, interest, principal) | "principal-first" }
 * events: [{ date, type: "payment" | "fee" | "writeoff" | "advance" | "correction", amount, interest?, principal?, note }]
 * → { rows, balance, accrued, interestPaid, principalPaid, feesPaid, writtenOff, asOf }
 */
export function loanLedger(loan, events = [], asOf) {
  const cur = loan.cur || loan.currency || "USD";
  let principal = toMinor(loan.principal, cur) || 0;
  let accrued = 0, feesDue = 0, iPaid = 0, pPaid = 0, fPaid = 0, wo = 0;
  let last = loan.start;
  const rateOn = (k) => { let r = Number(loan.ratePct) || 0; for (const c of (loan.rates || []).slice().sort((a, b) => a.date.localeCompare(b.date))) if (c.date <= k) r = Number(c.ratePct); return r; };
  const dc = loan.dayCount === 360 ? 360 : 365;
  const accrue = (to) => {
    if (!last || !to || to <= last || loan.method === "zero") { if (to > last) last = to; return; }
    if (loan.method === "monthly") {
      // a month's interest on what's owed, for each whole month passed (rounded each month)
      let d = last;
      while (stepDate(d, "month") <= to) { accrued += Math.round((principal * rateOn(d)) / 100 / 12); d = stepDate(d, "month"); }
      last = d;
      return;
    }
    const days = daysBetween(last, to);
    accrued += Math.round((principal * rateOn(last) * days) / 100 / dc);
    last = to;
  };
  const rows = [];
  // a fixed premium (Sprint 10) is owed from the start, like interest charged up front
  const prem = toMinor(loan.premium || 0, cur) || 0;
  if (prem > 0) { accrued += prem; rows.push({ date: loan.start || null, type: "premium", amount: fromMinor(prem, cur), toFees: 0, toInterest: 0, toPrincipal: 0, principal: fromMinor(principal, cur), accrued: fromMinor(accrued, cur), note: "Fixed premium in the agreement" }); }
  for (const e of events.filter((x) => x?.date && x.date >= (loan.start || "")).slice().sort((a, b) => a.date.localeCompare(b.date))) {
    accrue(e.date);
    const amt = toMinor(e.amount, cur) || 0;
    let toFee = 0, toI = 0, toP = 0;
    if (e.type === "fee") feesDue += amt;
    else if (e.type === "advance") principal += amt;
    else if (e.type === "writeoff") { const w = Math.min(amt, principal + accrued); toP = Math.min(w, principal); principal -= toP; accrued -= Math.min(accrued, w - toP); wo += w; }
    else if (e.type === "correction") principal += amt; // signed, with its explanation in note
    else if (e.type === "payment") {
      if (e.interest != null || e.principal != null) { toI = toMinor(e.interest || 0, cur); toP = toMinor(e.principal || 0, cur); toFee = Math.max(0, amt - toI - toP); }
      else if (loan.allocation === "principal-first") { toP = Math.min(principal, amt); let left = amt - toP; toI = Math.min(accrued, left); left -= toI; toFee = Math.min(feesDue, left); }
      else { toFee = Math.min(feesDue, amt); let left = amt - toFee; toI = Math.min(accrued, left); left -= toI; toP = Math.min(principal, left); }
      feesDue = Math.max(0, feesDue - toFee); accrued = Math.max(0, accrued - toI); principal -= toP;
      fPaid += toFee; iPaid += toI; pPaid += toP;
    }
    rows.push({ date: e.date, type: e.type, amount: fromMinor(amt, cur), toFees: fromMinor(toFee, cur), toInterest: fromMinor(toI, cur), toPrincipal: fromMinor(toP, cur), principal: fromMinor(principal, cur), accrued: fromMinor(accrued, cur), note: e.note || "" });
  }
  if (asOf) accrue(asOf);
  return { rows, balance: fromMinor(principal + accrued + feesDue, cur), principal: fromMinor(principal, cur), accrued: fromMinor(accrued, cur), feesDue: fromMinor(feesDue, cur), interestPaid: fromMinor(iPaid, cur), principalPaid: fromMinor(pPaid, cur), feesPaid: fromMinor(fPaid, cur), writtenOff: fromMinor(wo, cur), asOf: asOf || last, currency: cur };
}

/* ── savings goals ── */
/** Goals that count the same account's money: { accountId: { goals: [ids], allocated, balance, over } }. */
export function goalOverlap(goals, accounts, balanceOf, cur = "USD") {
  const by = {};
  for (const g of goals) {
    if (!g.accountId || g.status === "done") continue;
    (by[g.accountId] ||= { goals: [], allocatedM: 0 });
    by[g.accountId].goals.push(g.id);
    by[g.accountId].allocatedM += toMinor(g.allocated ?? g.target ?? 0, cur) || 0;
  }
  const out = {};
  for (const [id, x] of Object.entries(by)) {
    if (x.goals.length < 2) continue;
    const bal = balanceOf(accounts.find((a) => a.id === id));
    out[id] = { goals: x.goals, allocated: fromMinor(x.allocatedM, cur), balance: bal, over: bal != null && x.allocatedM > (toMinor(bal, cur) || 0) };
  }
  return out;
}
/** When a goal would be reached at a monthly amount (a projection, labelled so). */
export function goalEta(current, target, monthly, today) {
  if (current >= target) return { done: true, date: today, months: 0 };
  if (!(monthly > 0)) return { done: false, date: null, months: null, why: "No monthly amount set" };
  const months = Math.ceil((target - current) / monthly);
  return { done: false, date: stepDate(today, "month", months), months, projection: true };
}

/* ── payments against an amount (deposits, partial payments, refunds) ── */
/**
 * Where an amount stands given what's been paid and refunded: payments [{ date, amount }] (refunds negative, or kind "refund").
 * → { total, paid, refunded, due, status: "unpaid" | "deposit" | "partial" | "paid" | "overpaid" | "refunded", nextDue }
 * A first payment below the total counts as a deposit; later ones make it partial.
 */
export function paymentState(total, payments = [], cur = "USD", { dueDate = null } = {}) {
  const T = toMinor(total, cur);
  let paid = 0, refunded = 0, n = 0;
  for (const p of payments) {
    const m = toMinor(p?.amount, cur);
    if (m == null) continue;
    if (p.kind === "refund" || m < 0) refunded += Math.abs(m);
    else { paid += m; n++; }
  }
  const net = paid - refunded;
  if (T == null) return { total: null, paid: fromMinor(paid, cur), refunded: fromMinor(refunded, cur), due: null, status: paid ? "partial" : "unpaid", nextDue: null, why: "No total recorded" };
  const due = T - net;
  const status = refunded && net <= 0 && paid ? "refunded" : net <= 0 ? "unpaid" : due < 0 ? "overpaid" : due === 0 ? "paid" : n === 1 ? "deposit" : "partial";
  return { total: fromMinor(T, cur), paid: fromMinor(paid, cur), refunded: fromMinor(refunded, cur), due: status === "refunded" ? 0 : fromMinor(Math.max(0, due), cur), over: due < 0 ? fromMinor(-due, cur) : 0, status, nextDue: due > 0 ? dueDate : null };
}

/* ── investments: contributions aren't returns ── */
/**
 * How an account's value changed over a period, separating money you put in or took out from what the
 * investments did: change = end − start; flows = contributions − withdrawals; gain = change − flows.
 * The simple return uses the Modified Dietz method (flows weighted by how long they were invested) and is only
 * given when both values are known. → { change, flows, gain, returnPct, method, missing }
 */
export function investReturn({ start, end, startDate, endDate, flows = [] }, cur = "USD") {
  if (start == null || end == null) return { change: null, flows: null, gain: null, returnPct: null, missing: true, why: start == null ? "No starting value" : "No ending value" };
  const S = toMinor(start, cur), E = toMinor(end, cur);
  let F = 0, W = 0;
  const span = startDate && endDate ? Math.max(1, daysBetween(startDate, endDate)) : null;
  for (const f of flows) {
    const m = toMinor(f.amount, cur) || 0; // contributions positive, withdrawals negative
    F += m;
    if (span && f.date) W += m * Math.min(1, Math.max(0, daysBetween(f.date, endDate) / span));
    else W += m / 2;
  }
  const gain = E - S - F;
  const base = S + W;
  return { change: fromMinor(E - S, cur), flows: fromMinor(F, cur), gain: fromMinor(gain, cur), returnPct: base > 0 ? +((gain / base) * 100).toFixed(2) : null, method: "Modified Dietz", missing: false };
}
