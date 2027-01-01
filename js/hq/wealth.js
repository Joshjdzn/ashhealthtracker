/* ──────────────────────────────────────────────────────────────────────────
   Wealth arithmetic. Only what's recorded counts: balances you entered or
   imported, transactions you recorded. Nothing here invents a number — a
   missing balance shows as missing, never as zero.

   Transfers between your own accounts and card or loan payments are never
   income or spending: the purchase on the card already counted once.
   ────────────────────────────────────────────────────────────────────────── */
import { addDays, nextAfter, isKey, daysBetween } from "./recur.js";

export const LIABILITY = new Set(["credit", "loan", "liability"]);
export const LIQUID_TYPES = new Set(["checking", "savings", "cash"]);

/** An account's balance on a date: its latest recorded balance on or before it (null if none). */
export function balanceOn(acc, k) {
  let best = null;
  for (const b of acc.balances || []) if (b.date <= k && (!best || b.date > best.date)) best = b;
  return best;
}
/** Liabilities are kept negative whichever way they were typed. */
export const signed = (acc, amount) => (LIABILITY.has(acc.type) ? -Math.abs(amount) : amount);

/**
 * Net worth on a date, from accounts in the base currency (others converted
 * only with a rate you've entered; without one they're listed as left out).
 */
export const STALE_DAYS = 45; // a balance older than this is shown, but flagged as possibly out of date
export function netWorth(accounts, k, base = "USD", fx = {}, { staleDays = STALE_DAYS } = {}) {
  const out = { total: 0, assets: 0, liabilities: 0, liquid: 0, byType: {}, missing: [], noRate: [], excluded: [], converted: [], stale: [], counted: 0, coverage: null, asOf: null, oldest: null };
  for (const a of accounts || []) {
    if (a.archived) continue;
    if (a.exclude) { out.excluded.push(a); continue; }
    const b = balanceOn(a, k);
    if (!b) { out.missing.push(a); continue; }
    let v = signed(a, b.amount);
    const cur = a.currency || base;
    if (cur !== base) {
      // never added at face value: converted with a rate you entered, or left out and listed
      const r = fx[cur];
      if (!r?.rate) { out.missing.push(a); out.noRate.push({ a, currency: cur, amount: v }); continue; }
      out.converted.push({ a, currency: cur, original: v, rate: r.rate, value: v * r.rate, date: r.date || null, source: r.source || "manual", rateStale: !r.date || daysBetween(r.date, k) > staleDays });
      v *= r.rate;
    }
    const age = daysBetween(b.date, k);
    if (age > staleDays) out.stale.push({ a, date: b.date, days: age });
    out.counted += 1;
    if (!out.oldest || b.date < out.oldest) out.oldest = b.date;
    out.total += v;
    if (v >= 0) out.assets += v; else out.liabilities += v;
    if (a.liquid || LIQUID_TYPES.has(a.type)) { if (v > 0) out.liquid += v; }
    out.byType[a.type] = (out.byType[a.type] || 0) + v;
    if (!out.asOf || b.date > out.asOf) out.asOf = b.date;
  }
  const known = out.counted + out.missing.length;
  out.coverage = known ? out.counted / known : null; // share of your accounts this total actually covers
  return out;
}
/** Net worth at the end of each month for the last n months (null where nothing was recorded yet). */
export function netWorthSeries(accounts, today, n = 12, base, fx) {
  const out = [];
  const [y, m] = today.split("-").map(Number);
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(y, m - 1 - i + 1, 0, 12);
    const k = i === 0 ? today : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const nw = netWorth(accounts, k, base, fx);
    out.push({ k, v: nw.asOf ? nw.total : null, assets: nw.asOf ? nw.assets : null, liabilities: nw.asOf ? nw.liabilities : null });
  }
  return out;
}

/* ── transactions ──────────────────────────────────────────────────────── */

const COUNTED = new Set(["expense", "income", "refund", "reimbursement"]);
const BACK = new Set(["refund", "reimbursement"]); // money back for spending: it reduces spending, it isn't income
/** A transaction's effect on spending and income (transfers and payments: none). */
export function flowOf(t) {
  if (!COUNTED.has(t.kind) || t.dupOf) return { in: 0, out: 0 }; // a copy you marked is kept but not counted twice
  const a = Number(t.amount) || 0;
  if (t.kind === "income") return { in: Math.abs(a), out: 0 };
  if (BACK.has(t.kind)) return { in: 0, out: -Math.abs(a) };
  return { in: 0, out: Math.abs(a) };
}
/**
 * Spending by category, honouring splits. The categories always add up to
 * the transaction: whatever the splits don't cover stays with its own
 * category, and splits that add up to more show as a "Split difference".
 */
export function catsOf(t) {
  const out = {};
  if (t.kind !== "expense" && !BACK.has(t.kind)) return out;
  const sign = BACK.has(t.kind) ? -1 : 1;
  const total = Math.abs(Number(t.amount) || 0);
  const own = t.category || "Uncategorised";
  if (!t.splits?.length) { out[own] = sign * total; return out; }
  let split = 0;
  for (const s of t.splits) { const v = Math.abs(Number(s.amount) || 0); split += v; out[s.category] = (out[s.category] || 0) + sign * v; }
  const rest = Math.round((total - split) * 100) / 100;
  if (rest > 0) out[own] = (out[own] || 0) + sign * rest;
  else if (rest < 0) out["Split difference"] = (out["Split difference"] || 0) + sign * rest;
  return out;
}
function addCats(t, into, rate = 1) {
  for (const [c, v] of Object.entries(catsOf(t))) into[c] = (into[c] || 0) + v * rate;
}
/** The currency a transaction is in: its account's (or the base currency). */
export const txnCurrency = (t, accounts, base = "USD") => (accounts || []).find((a) => a.id === t.accountId)?.currency || base;

/**
 * Cash flow between a and b: { income, spending, net, byCat, exceptional,
 * usual, n } — "exceptional" (one-offs you flagged: travel, big purchases)
 * is shown apart from usual spending.
 */
export function cashFlow(txns, a, b, { accounts = null, base = "USD", fx = {} } = {}) {
  const out = { income: 0, spending: 0, net: 0, byCat: {}, exceptional: 0, usual: 0, n: 0, transfers: 0, converted: 0, unconverted: [], foreign: {} };
  for (const t of txns || []) {
    if (t.archived || t.dupOf || t.date < a || t.date > b) continue;
    out.n += 1;
    if (!COUNTED.has(t.kind)) { out.transfers += 1; continue; }
    // other currencies are converted with a rate you entered, never added at face value
    let rate = 1;
    const cur = accounts ? txnCurrency(t, accounts, base) : base;
    if (cur !== base) {
      const f0 = flowOf(t);
      const fc = (out.foreign[cur] ||= { income: 0, spending: 0, n: 0 });
      fc.income += f0.in; fc.spending += f0.out; fc.n += 1;
      if (!fx?.[cur]?.rate) { out.unconverted.push({ t, currency: cur }); continue; }
      rate = fx[cur].rate;
      out.converted += 1;
    }
    const f = flowOf(t);
    out.income += f.in * rate;
    out.spending += f.out * rate;
    if (t.exceptional) out.exceptional += f.out * rate; else out.usual += f.out * rate;
    addCats(t, out.byCat, rate);
  }
  out.net = out.income - out.spending;
  return out;
}
export const monthStart = (k) => `${k.slice(0, 7)}-01`;
export const monthEnd = (k) => { const [y, m] = k.split("-").map(Number); const d = new Date(y, m, 0, 12); return `${y}-${String(m).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const prevMonth = (k) => { const [y, m] = k.split("-").map(Number); return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`; };

/** The budget in force for a month (budgets keep their history: a change applies from its month on). */
export function budgetFor(budgets, k) {
  let best = null;
  for (const b of budgets || []) if (b.from <= monthEnd(k) && (!best || b.from > best.from)) best = b;
  return best;
}
/** Budget against spending for the month containing k. */
export function budgetView(budgets, txns, k, money = {}) {
  const b = budgetFor(budgets, k);
  const flow = cashFlow(txns, monthStart(k), monthEnd(k), money);
  if (!b) return { budget: null, flow, rows: [] };
  const rows = Object.entries(b.amounts).map(([cat, amt]) => ({ cat, budget: amt, spent: Math.max(0, flow.byCat[cat] || 0) })).sort((x, y) => y.budget - x.budget);
  return { budget: b, flow, rows, total: rows.reduce((n, r) => n + r.budget, 0), spentInBudget: rows.reduce((n, r) => n + r.spent, 0) };
}

/** A fingerprint for spotting the same transaction twice (date, amount, merchant). */
export const txnHash = (t) => `${t.date}|${Math.round((Number(t.amount) || 0) * 100)}|${String(t.merchant || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24)}`;

/* ── bills and goals ───────────────────────────────────────────────────── */

/** Bills due within `days`, with the next date for repeating ones. */
export function billsSoon(bills, today, days = 21) {
  return (bills || []).filter((b) => !b.archived && b.status === "active" && isKey(b.due)).map((b) => {
    let due = b.due;
    if (b.recur && due < today) due = nextAfter(b.recur, b.due, addDays(today, -1)) || due;
    return { b, due, inDays: daysBetween(today, due) };
  }).filter((x) => x.inDays <= days).sort((a, b) => a.due.localeCompare(b.due));
}
/** Recurring commitments as a monthly figure. */
export function monthlyCommitments(bills) {
  let total = 0;
  for (const b of bills || []) {
    if (b.archived || b.status !== "active" || !b.amount) continue;
    const r = b.recur;
    const perMonth = !r ? 0 : r.freq === "monthly" ? 1 / (r.interval || 1) : r.freq === "yearly" ? 1 / (12 * (r.interval || 1)) : r.freq === "weekly" ? 52 / 12 / (r.interval || 1) : r.freq === "daily" ? 30.4 / (r.interval || 1) : 0;
    total += b.amount * perMonth;
  }
  return total;
}

/**
 * A savings goal's progress: from its linked account's balance, or
 * contributions you recorded. A debt goal runs the other way: its target is
 * the amount to pay off, and progress is how far the balance has come down
 * (`owed` falls, `paid` rises). Payments recorded as contributions count
 * when there's no linked account.
 */
export function goalProgress(g, accounts, today) {
  if (g.kind === "debt") return debtProgress(g, accounts, today);
  let current = null, basis = "";
  if (g.accountId) {
    const a = (accounts || []).find((x) => x.id === g.accountId);
    const b = a && balanceOn(a, today);
    if (b) { current = g.kind === "debt" ? Math.abs(b.amount) : b.amount; basis = `${a.name} balance on ${b.date}`; }
  } else if (g.contributions?.length) {
    current = g.contributions.reduce((n, c) => n + c.amount, 0);
    basis = "contributions you recorded";
  }
  const frac = current == null || !g.target ? null : g.kind === "debt" ? null : Math.min(1, current / g.target);
  let monthsLeft = null, needMonthly = null;
  if (g.deadline && current != null && g.deadline > today) {
    monthsLeft = Math.max(1, daysBetween(today, g.deadline) / 30.44);
    needMonthly = Math.max(0, (g.target - current) / monthsLeft);
  }
  return { current, frac, basis, monthsLeft, needMonthly, remaining: current == null ? null : Math.max(0, g.target - current) };
}
function debtProgress(g, accounts, today) {
  let owed = null, basis = "";
  if (g.accountId) {
    const a = (accounts || []).find((x) => x.id === g.accountId);
    const b = a && balanceOn(a, today);
    if (b) { owed = Math.abs(b.amount); basis = `${a.name} balance on ${b.date}`; }
  } else if (g.contributions?.length) {
    owed = Math.max(0, g.target - g.contributions.reduce((n, c) => n + Math.abs(c.amount), 0));
    basis = "payments you recorded";
  }
  const paid = owed == null ? null : Math.max(0, g.target - owed);
  const frac = owed == null || !g.target ? null : Math.max(0, Math.min(1, paid / g.target));
  let monthsLeft = null, needMonthly = null;
  if (g.deadline && owed != null && g.deadline > today) {
    monthsLeft = Math.max(1, daysBetween(today, g.deadline) / 30.44);
    needMonthly = owed / monthsLeft;
  }
  return { debt: true, owed, paid, current: paid, frac, basis, monthsLeft, needMonthly, remaining: owed };
}

/* ── scenarios ─────────────────────────────────────────────────────────── */

/**
 * A hypothetical projection: start, monthly contribution, annual return %
 * and inflation % you enter. Returns yearly points in today's money and
 * nominal. Not a forecast of what will happen.
 */
export function project({ start = 0, monthly = 0, rate = 0, inflation = 0, years = 20 }) {
  const out = [{ y: 0, nominal: start, real: start }];
  let v = start;
  const r = rate / 100 / 12;
  for (let y = 1; y <= Math.min(80, years); y++) {
    for (let m = 0; m < 12; m++) v = v * (1 + r) + monthly;
    out.push({ y, nominal: v, real: v / Math.pow(1 + inflation / 100, y) });
  }
  return out;
}
/** Years until savings cover expenses at a withdrawal rate you choose (null if never within 80 years). */
export function yearsToIndependence({ start, monthly, rate, inflation = 0, annualExpenses, withdrawal = 4 }) {
  if (!(annualExpenses > 0) || !(withdrawal > 0)) return null;
  const need = annualExpenses / (withdrawal / 100);
  const pts = project({ start, monthly, rate, inflation, years: 80 });
  const hit = pts.find((p) => p.real >= need);
  return hit ? { years: hit.y, need } : { years: null, need };
}

/**
 * A what-if plan, month by month (all numbers yours, all hypothetical):
 * { start, income, business, spending, returnPct, inflationPct, years,
 *   purchase, purchaseYear, debt, debtRatePct, debtPayment }.
 * Each month savings earn the return, debt accrues its rate and gets the
 * payment, and what's left of income after spending and the payment is
 * saved (or, if negative, drawn from savings). A major purchase comes out at
 * the start of its year. → { points: [{ y, savings, debt, net, real }], debtFreeYear, lowest }
 */
export function projectPlan(p) {
  const n = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const years = Math.max(1, Math.min(60, Math.round(n(p.years, 20))));
  const r = n(p.returnPct, 5) / 100 / 12, dr = n(p.debtRatePct) / 100 / 12, inf = n(p.inflationPct, 2.5) / 100;
  let savings = n(p.start), debt = Math.max(0, n(p.debt));
  const flowIn = n(p.income) + n(p.business), out = n(p.spending);
  const points = [{ y: 0, savings, debt, net: savings - debt, real: savings - debt }];
  let debtFreeYear = debt > 0 ? null : 0, lowest = savings;
  for (let y = 1; y <= years; y++) {
    for (let m = 0; m < 12; m++) {
      if (m === 0 && n(p.purchase) > 0 && n(p.purchaseYear) === y - 1) savings -= n(p.purchase);
      savings *= 1 + r;
      let pay = 0;
      if (debt > 0) { debt *= 1 + dr; pay = Math.min(debt, Math.max(0, n(p.debtPayment))); debt -= pay; if (debt < 0.5) debt = 0; }
      savings += flowIn - out - pay;
      lowest = Math.min(lowest, savings);
    }
    if (debtFreeYear == null && debt === 0) debtFreeYear = y;
    points.push({ y, savings, debt, net: savings - debt, real: (savings - debt) / Math.pow(1 + inf, y) });
  }
  return { points, debtFreeYear, lowest };
}

export { daysBetween };
