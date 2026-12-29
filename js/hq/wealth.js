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
export function netWorth(accounts, k, base = "USD", fx = {}) {
  const out = { total: 0, assets: 0, liabilities: 0, liquid: 0, byType: {}, missing: [], excluded: [], converted: [], asOf: null };
  for (const a of accounts || []) {
    if (a.archived) continue;
    if (a.exclude) { out.excluded.push(a); continue; }
    const b = balanceOn(a, k);
    if (!b) { out.missing.push(a); continue; }
    let v = signed(a, b.amount);
    const cur = a.currency || base;
    if (cur !== base) {
      const r = fx[cur];
      if (!r?.rate) { out.missing.push(a); continue; }
      v *= r.rate;
      out.converted.push({ a, rate: r.rate, date: r.date });
    }
    out.total += v;
    if (v >= 0) out.assets += v; else out.liabilities += v;
    if (a.liquid || LIQUID_TYPES.has(a.type)) { if (v > 0) out.liquid += v; }
    out.byType[a.type] = (out.byType[a.type] || 0) + v;
    if (!out.asOf || b.date > out.asOf) out.asOf = b.date;
  }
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
    out.push({ k, v: nw.asOf ? nw.total : null });
  }
  return out;
}

/* ── transactions ──────────────────────────────────────────────────────── */

const COUNTED = new Set(["expense", "income", "refund"]);
/** A transaction's effect on spending and income (transfers and payments: none). */
export function flowOf(t) {
  if (!COUNTED.has(t.kind)) return { in: 0, out: 0 };
  const a = Number(t.amount) || 0;
  if (t.kind === "income") return { in: Math.abs(a), out: 0 };
  if (t.kind === "refund") return { in: 0, out: -Math.abs(a) }; // a refund reduces spending
  return { in: 0, out: Math.abs(a) };
}
/** Spending by category, honouring splits. */
function addCats(t, into) {
  if (t.kind !== "expense" && t.kind !== "refund") return;
  const sign = t.kind === "refund" ? -1 : 1;
  if (t.splits?.length) { for (const s of t.splits) into[s.category] = (into[s.category] || 0) + sign * Math.abs(s.amount); return; }
  const c = t.category || "Uncategorised";
  into[c] = (into[c] || 0) + sign * Math.abs(Number(t.amount) || 0);
}

/**
 * Cash flow between a and b: { income, spending, net, byCat, exceptional,
 * usual, n } — "exceptional" (one-offs you flagged: travel, big purchases)
 * is shown apart from usual spending.
 */
export function cashFlow(txns, a, b) {
  const out = { income: 0, spending: 0, net: 0, byCat: {}, exceptional: 0, usual: 0, n: 0, transfers: 0 };
  for (const t of txns || []) {
    if (t.archived || t.date < a || t.date > b) continue;
    out.n += 1;
    if (!COUNTED.has(t.kind)) { out.transfers += 1; continue; }
    const f = flowOf(t);
    out.income += f.in;
    out.spending += f.out;
    if (t.exceptional) out.exceptional += f.out; else out.usual += f.out;
    addCats(t, out.byCat);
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
export function budgetView(budgets, txns, k) {
  const b = budgetFor(budgets, k);
  const flow = cashFlow(txns, monthStart(k), monthEnd(k));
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

/** A savings goal's progress: from its linked account's balance, or contributions you recorded. */
export function goalProgress(g, accounts, today) {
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

export { daysBetween };
