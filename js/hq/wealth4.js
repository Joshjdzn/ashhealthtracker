/* Ash HQ: advanced wealth (Sprint 11 §11). Pure and Node-importable.

   - cardCycle: a credit card's statement balance next to its current
     balance, what's been paid since the statement closed, and what's still
     needed by the due date to pay the statement in full. Each number says
     where it came from, and missing ones are listed.
   - benefitsView: card benefits and credits with their period, what you've
     used, what's left and when it resets or expires, plus the annual fee
     against the benefit use you recorded (facts, not a verdict).
   - receivables: money owed to you in one list (loans you made, shared
     expenses, refunds and claims in Cases, income you expect), each marked
     contractual, agreed, claimed, disputed, expected or verified.
   - annualReport: a year in review from your records (income, spending,
     savings, net worth at both ends, investment contributions and reported
     change, subscriptions, debt, loans, large purchases, travel, personal
     and business apart). Not a tax filing; gaps are listed, never zero.

   Money is added in integer minor units (money.js); other currencies are
   counted separately rather than added at face value. */

import { toMinor, fromMinor } from "./money.js";
import { addDays, daysBetween } from "./recur.js";
import { balanceOn, LIABILITY } from "./wealth.js";
import { flowSplit, largePurchases, incomeSources } from "./wealth3.js";

const sumMinor = (xs, cur) => xs.reduce((a, x) => a + (toMinor(Math.abs(Number(x) || 0), cur) || 0), 0);

/* ── credit card cycle ── */
/**
 * → { statement: { close, balance, due, min } | null, current: { amount, asOf, source } | null, paidSince, newSince,
 *     feesSince, toPayStatement, gap, missing: [..] }
 * toPayStatement: the statement balance less payments since it closed (what's left to pay it in full by the due date).
 */
export function cardCycle(a, txns = [], today) {
  const cur = a.currency || "USD";
  const st = (a.statements || []).filter((s) => s.close <= today).slice().sort((x, y) => x.close.localeCompare(y.close)).at(-1) || null;
  const bal = balanceOn(a, today);
  const current = bal ? { amount: Math.abs(bal.amount), asOf: bal.date, source: bal.source || "manual" } : null;
  const mine = txns.filter((t) => t.accountId === a.id && !t.archived && !t.dupOf);
  const since = st ? mine.filter((t) => t.date > st.close && t.date <= today) : [];
  const paid = since.filter((t) => (t.kind === "payment" || t.kind === "transfer") && t.amount > 0);
  const spent = since.filter((t) => t.kind === "expense" && t.amount < 0);
  const credits = since.filter((t) => (t.kind === "refund" || t.kind === "reimbursement") && t.amount > 0);
  const fees = since.filter((t) => /interest|finance charge|fee/i.test(`${t.category || ""} ${t.merchant || ""}`) && t.amount < 0);
  const paidSince = fromMinor(sumMinor(paid.map((t) => t.amount), cur), cur);
  const newSince = fromMinor(sumMinor(spent.map((t) => t.amount), cur) - sumMinor(credits.map((t) => t.amount), cur), cur);
  const toPay = st ? Math.max(0, (toMinor(Math.abs(st.balance), cur) || 0) - sumMinor(paid.map((t) => t.amount), cur)) : null;
  const due = st?.due || null;
  const missing = [!st && "a statement", !current && "a current balance", st && !st.due && !a.dueDay && "the due date"].filter(Boolean);
  // how the two balances connect: statement − payments + new spending (incl. interest and fees) − credits ≈ current
  const expected = st ? (toMinor(Math.abs(st.balance), cur) || 0) - sumMinor(paid.map((t) => t.amount), cur) + (toMinor(newSince, cur) || 0) : null;
  const gap = current && expected != null && current.asOf > st.close ? fromMinor((toMinor(current.amount, cur) || 0) - expected, cur) : null;
  return { statement: st ? { close: st.close, balance: Math.abs(st.balance), due, min: st.min ?? null, paid: st.paid ?? null } : null, current, paidSince, newSince, feesSince: fromMinor(sumMinor(fees.map((t) => t.amount), cur), cur),
    toPayStatement: toPay == null ? null : fromMinor(toPay, cur), dueIn: due ? daysBetween(today, due) : null, gap, currency: cur, missing };
}

/* ── benefits and credits ── */
const PERIOD_MONTHS = { monthly: 1, quarterly: 3, semiannual: 6, annual: 12 };
/** The period a date falls in: calendar months for monthly/quarterly/semiannual; the card year (from a reset month) for annual. */
export function periodOf(period, today, resetMonth = 1) {
  const [y, m] = today.split("-").map(Number);
  const len = PERIOD_MONTHS[period];
  if (!len) return null;
  const base = period === "annual" ? resetMonth : 1;
  let startM = m - ((m - base + 12) % len), startY = y;
  if (startM < 1) { startM += 12; startY -= 1; }
  const start = `${startY}-${String(startM).padStart(2, "0")}-01`;
  const endD = new Date(Date.UTC(startY, startM - 1 + len, 0));
  return { start, end: endD.toISOString().slice(0, 10) };
}
/**
 * Every benefit on every card, with this period's use. → [{ a, b, period: {start,end}|null, used, left, ends, endsIn, status: available|used|expiring|expired|once }]
 * plus per card: { a, fee, usedYear, benefitsYear } (recorded use over the last 12 months against the annual fee).
 */
export function benefitsView(accounts = [], today) {
  const items = [], cards = [];
  for (const a of accounts) {
    if (a.archived || !(a.benefits || []).length) continue;
    const cur = a.currency || "USD";
    let usedYear = 0;
    for (const b of a.benefits) {
      const uses = (b.uses || []).filter((u) => u.date);
      usedYear += sumMinor(uses.filter((u) => u.date > addDays(today, -365) && u.date <= today).map((u) => u.amount), cur);
      if (b.period === "once" || !PERIOD_MONTHS[b.period]) {
        const used = sumMinor(uses.map((u) => u.amount), cur), value = toMinor(b.value || 0, cur) || 0;
        const expired = b.expires && b.expires < today;
        items.push({ a, b, period: null, used: fromMinor(used, cur), left: b.value != null ? fromMinor(Math.max(0, value - used), cur) : null, ends: b.expires || null, endsIn: b.expires ? daysBetween(today, b.expires) : null,
          status: expired ? "expired" : b.value != null && used >= value ? "used" : b.expires && daysBetween(today, b.expires) <= 30 ? "expiring" : "available", currency: cur });
        continue;
      }
      const p = periodOf(b.period, today, b.resetMonth || 1);
      const used = sumMinor(uses.filter((u) => u.date >= p.start && u.date <= p.end).map((u) => u.amount), cur), value = toMinor(b.value || 0, cur) || 0;
      const left = b.value != null ? Math.max(0, value - used) : null;
      const endsIn = daysBetween(today, p.end);
      items.push({ a, b, period: p, used: fromMinor(used, cur), left: left == null ? null : fromMinor(left, cur), ends: p.end, endsIn,
        status: b.expires && b.expires < today ? "expired" : left === 0 ? "used" : left && endsIn <= 14 ? "expiring" : "available", currency: cur });
    }
    cards.push({ a, fee: a.annualFee ?? null, usedYear: fromMinor(usedYear, cur), currency: cur, covers: a.annualFee != null ? usedYear >= (toMinor(a.annualFee, cur) || 0) : null });
  }
  const order = { expiring: 0, available: 1, used: 2, expired: 3 };
  return { items: items.sort((x, y) => order[x.status] - order[y.status] || String(x.ends || "9999").localeCompare(String(y.ends || "9999"))), cards };
}

/* ── money owed to you ── */
const BASIS = { contractual: "Loan agreement", agreed: "Shared expenses you recorded", claimed: "You claimed it", disputed: "Disputed", expected: "You expect it", verified: "Received" };
export { BASIS };
/**
 * One list of what's owed to you. Inputs come already worked out: loans as loanView results ({ l, v }), people balances
 * ({ [personId]: { owesMe } } with names), admin cases, expected income (hq.wealth.expected).
 * → [{ key, what, who, amount, currency, due, status: open|overdue|received, basis, href }] open and overdue first.
 */
export function receivables({ loans = [], owed = [], cases = [], expected = [], cur = "USD", today } = {}) {
  const out = [];
  for (const { l, v } of loans) {
    if (l.dir !== "lent" || l.status === "paid" || l.status === "written-off") continue;
    const left = v?.balance ?? null;
    if (left != null && left <= 0) continue;
    out.push({ key: `loan:${l.id}`, what: l.name, who: l.counterparty || "", amount: left, currency: l.currency || cur, due: (v?.late || []).length ? v.late[0].date || v.late[0].due || v?.next : v?.next || l.maturity || null, status: (v?.late || []).length ? "overdue" : "open", basis: "contractual", href: `#/loans?id=${encodeURIComponent(l.id)}` });
  }
  for (const o of owed) if (o.amount > 0) out.push({ key: `person:${o.id}`, what: "Shared expenses", who: o.name, amount: o.amount, currency: o.currency || cur, due: null, status: "open", basis: "agreed", href: `#/shared` });
  for (const c of cases) {
    if (c.archived || c.amount == null || !c.amountKind) continue;
    const done = ["resolved", "closed"].includes(c.status);
    if (c.amountKind === "refunded") { if (c.resolvedOn && c.resolvedOn >= addDays(today, -90)) out.push({ key: `case:${c.id}`, what: c.title, who: c.org || "", amount: c.amount, currency: c.currency || cur, due: null, status: "received", basis: "verified", on: c.resolvedOn, href: `#/cases?id=${encodeURIComponent(c.id)}` }); continue; }
    if (done) continue;
    const late = (c.expectedBy && c.expectedBy < today) || (c.deadline && c.deadline < today);
    out.push({ key: `case:${c.id}`, what: c.title, who: c.org || "", amount: c.amount, currency: c.currency || cur, due: c.expectedBy || c.deadline || null, status: late ? "overdue" : "open", basis: c.amountKind, href: `#/cases?id=${encodeURIComponent(c.id)}` });
  }
  for (const e of expected) {
    if (!e || e.received) continue;
    const amt = Number(e.amount);
    out.push({ key: `exp:${e.id || e.name}`, what: e.name || e.title || "Expected income", who: e.from || "", amount: Number.isFinite(amt) ? amt : null, currency: e.currency || cur, due: e.date || null, status: e.date && e.date < today ? "overdue" : "open", basis: "expected", href: "#/bills" });
  }
  const rank = { overdue: 0, open: 1, received: 2 };
  return out.sort((a, b) => rank[a.status] - rank[b.status] || String(a.due || "9999").localeCompare(String(b.due || "9999")));
}
/** Totals per currency and basis (never mixing currencies). */
export function receivableTotals(list = []) {
  const by = {};
  for (const r of list) {
    if (r.status === "received" || r.amount == null) continue;
    const t = (by[r.currency] ||= { total: 0, overdue: 0, byBasis: {} });
    const m = toMinor(r.amount, r.currency) || 0;
    t.total += m; if (r.status === "overdue") t.overdue += m;
    t.byBasis[r.basis] = (t.byBasis[r.basis] || 0) + m;
  }
  for (const [c, t] of Object.entries(by)) { t.total = fromMinor(t.total, c); t.overdue = fromMinor(t.overdue, c); for (const k of Object.keys(t.byBasis)) t.byBasis[k] = fromMinor(t.byBasis[k], c); }
  return by;
}

/* ── the year in review ── */
const INVEST = new Set(["investment", "retirement"]);
/**
 * A year from your records. year: "2026". until: the last day to count (today for the current year).
 * → { year, from, to, months, flow: { personal, business, distributions, transfers, other }, savings: { amount, rate }|null,
 *     netWorth: { start, end, change, startOf, endOf, missing }, invest: { contributions, startBal, endBal, reported }|null,
 *     subscriptions: { paid, count }, debt: { start, end }, loans: { paidIn, paidOut, interestIn, interestOut }, large, travel,
 *     income: [...], topSpend: [...], gaps: [..] }
 */
export function annualReport(year, { txns = [], accounts = [], bills = [], loans = [], cur = "USD", today, largeAt = 500 } = {}) {
  const from = `${year}-01-01`, to = `${year}-12-31` < today ? `${year}-12-31` : today;
  const curOf = (t) => accounts.find((a) => a.id === t.accountId)?.currency || cur;
  const inYear = txns.filter((t) => !t.archived && !t.dupOf && t.date >= from && t.date <= to);
  const months = new Set(inYear.map((t) => t.date.slice(0, 7))).size;
  const gaps = [];
  if (!inYear.length) gaps.push("No transactions recorded for this year.");
  else if (months < Number(to.slice(5, 7))) gaps.push(`Transactions cover ${months} of ${Number(to.slice(5, 7))} months; the rest have none recorded.`);
  const flow = flowSplit(inYear, from, to, cur, curOf);
  const pin = flow.personal.in + flow.distributions, pout = flow.personal.out;
  const savings = inYear.length && pin > 0 ? { amount: Math.round((pin - pout) * 100) / 100, rate: Math.round(((pin - pout) / pin) * 1000) / 10 } : null;
  // net worth at both ends, from balances on or before each day (in your currency only)
  const mine = accounts.filter((a) => !a.archived && !a.exclude && (a.currency || cur) === cur);
  const nwAt = (k) => { let sum = 0, n = 0; const miss = []; for (const a of mine) { const b = balanceOn(a, k); if (!b) { miss.push(a.name); continue; } sum += (toMinor(LIABILITY.has(a.type) ? -Math.abs(b.amount) : b.amount, cur) || 0); n += 1; } return { value: n ? fromMinor(sum, cur) : null, missing: miss }; };
  const s0 = nwAt(addDays(from, -1)), s1 = nwAt(to);
  const netWorth = { start: s0.value, end: s1.value, change: s0.value != null && s1.value != null ? Math.round((s1.value - s0.value) * 100) / 100 : null, missing: [...new Set([...s0.missing, ...s1.missing])] };
  if (netWorth.change == null) gaps.push("Net worth change needs balances from before the year started and from its end.");
  // investments: money moved in vs how the balances changed (the difference is the reported change, not a return)
  const inv = mine.filter((a) => INVEST.has(a.type));
  let invest = null;
  if (inv.length) {
    const ids = new Set(inv.map((a) => a.id));
    const contrib = sumMinor(inYear.filter((t) => t.toAccountId && ids.has(t.toAccountId) && (t.kind === "transfer" || t.kind === "payment")).map((t) => t.amount), cur);
    const b0 = inv.map((a) => balanceOn(a, addDays(from, -1))), b1 = inv.map((a) => balanceOn(a, to));
    const known = b0.every(Boolean) && b1.every(Boolean);
    const sb = known ? b0.reduce((x, b) => x + (toMinor(b.amount, cur) || 0), 0) : null, eb = known ? b1.reduce((x, b) => x + (toMinor(b.amount, cur) || 0), 0) : null;
    invest = { contributions: fromMinor(contrib, cur), startBal: sb == null ? null : fromMinor(sb, cur), endBal: eb == null ? null : fromMinor(eb, cur), reported: known ? fromMinor(eb - sb - contrib, cur) : null };
  }
  // subscriptions actually paid (transactions linked to a subscription bill)
  const subIds = new Set(bills.filter((b) => b.kind === "subscription" || b.type === "subscription" || b.category === "Subscriptions").map((b) => b.id));
  const subTx = inYear.filter((t) => t.kind === "expense" && ((t.billId && subIds.has(t.billId)) || t.category === "Subscriptions") && curOf(t) === cur);
  const subscriptions = { paid: fromMinor(sumMinor(subTx.map((t) => t.amount), cur), cur), count: new Set(subTx.map((t) => t.billId || t.merchant)).size };
  // debt: liabilities at both ends
  const liab = mine.filter((a) => LIABILITY.has(a.type));
  const dAt = (k) => { const bs = liab.map((a) => balanceOn(a, k)); return bs.every(Boolean) && liab.length ? fromMinor(bs.reduce((x, b) => x + (toMinor(Math.abs(b.amount), cur) || 0), 0), cur) : null; };
  const debt = { start: dAt(addDays(from, -1)), end: dAt(to), accounts: liab.length };
  // loans: payments in the year, both directions, with the interest part
  const ev = (dir) => loans.filter((l) => l.dir === dir && (l.currency || cur) === cur).flatMap((l) => (l.events || []).filter((e) => e.type === "payment" && e.date >= from && e.date <= to));
  const loansY = { paidIn: fromMinor(sumMinor(ev("lent").map((e) => e.amount), cur), cur), paidOut: fromMinor(sumMinor(ev("borrowed").map((e) => e.amount), cur), cur),
    interestIn: fromMinor(sumMinor(ev("lent").map((e) => e.interest || 0), cur), cur), interestOut: fromMinor(sumMinor(ev("borrowed").map((e) => e.interest || 0), cur), cur) };
  const large = largePurchases(inYear, from, to, largeAt, cur, curOf, bills).slice(0, 10);
  const travelTx = inYear.filter((t) => t.kind === "expense" && (t.tripId || t.category === "Travel") && curOf(t) === cur);
  const travel = { spent: fromMinor(sumMinor(travelTx.map((t) => t.amount), cur), cur), trips: new Set(travelTx.map((t) => t.tripId).filter(Boolean)).size };
  const cats = {};
  for (const t of inYear) if (t.kind === "expense" && t.scope !== "business" && !t.pairId && curOf(t) === cur) cats[t.category || "Uncategorised"] = (cats[t.category || "Uncategorised"] || 0) + (toMinor(Math.abs(t.amount), cur) || 0);
  const topSpend = Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([category, m]) => ({ category, amount: fromMinor(m, cur) }));
  if (flow.other) gaps.push(`${flow.other} transaction${flow.other === 1 ? "" : "s"} in other currencies aren't added in.`);
  return { year: String(year), from, to, partial: to < `${year}-12-31`, months, flow, savings, netWorth, invest, subscriptions, debt, loans: loansY, large, travel, income: incomeSources(inYear, from, to, cur, curOf).slice(0, 8), topSpend, gaps, currency: cur };
}
