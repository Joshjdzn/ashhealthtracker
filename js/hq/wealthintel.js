/* ──────────────────────────────────────────────────────────────────────────
   Wealth intelligence: what an import can work out for you, and what your
   transactions say over time. Pure functions, tested in Node.

   Everything here suggests; you decide:
   - categories come from your own rules first, then from how you sorted the
     same merchant before. A category you set yourself (catBy "you") is
     never changed by a rule, a suggestion or an import;
   - transfers between your accounts and card payments are matched as pairs,
     so neither side counts as spending or income;
   - money back from a merchant you paid recently is suggested as a refund;
   - recurring charges are detected (merchant, rhythm, amount) and stay
     "detected" until you confirm them; nothing is ever cancelled or paid.
   ────────────────────────────────────────────────────────────────────────── */
import { addDays, daysBetween, addMonths } from "./recur.js";
import { flowOf, monthStart, monthEnd, balanceOn, LIABILITY } from "./wealth.js";

/* ── merchants ─────────────────────────────────────────────────────────── */

const NOISE = /\b(pos|debit|credit|card|purchase|recurring|payment|pmt|ach|visa|mastercard|mc|contactless|online|www|com|inc|llc|ltd|co|the|transaction|txn|ref|id|auth)\b/g;
const PREFIX = /^(sq|tst|sp|py|paypal|pp|amzn mktp|amazon mktplace|google|apple\.com\/bill|apl)\s*\*\s*/i;

/** A stable key for a merchant: "SQ *BLUE BOTTLE #123 OAKLAND CA" and "Blue Bottle 4421" → "blue bottle". */
export function merchantKey(raw) {
  let s = String(raw || "").toLowerCase();
  s = s.replace(PREFIX, "").replace(/[#*]\S*/g, " "); // store numbers and reference codes
  // what follows the first code or number is usually a branch, a phone number or a city
  const words = s.trim().split(/\s+/);
  const cut = words.findIndex((w, i) => i > 0 && /\d/.test(w));
  if (cut > 0) s = words.slice(0, cut).join(" ");
  s = s.replace(/\b\d{2}[/-]\d{2}([/-]\d{2,4})?\b/g, " ").replace(/\b[a-z]*\d[\w-]*\b/g, " ");
  s = s.replace(/\s+[a-z]{2}$/i, " ").replace(/[^a-z& ]+/g, " ").replace(NOISE, " ").replace(/\s+/g, " ").trim();
  // the first two words name the merchant; what follows is usually a city, a branch or a code
  return s.split(" ").slice(0, 2).join(" ") || String(raw || "").trim().toLowerCase().slice(0, 30);
}
/** Same merchant: the same key, or the same distinctive first word ("zara" and "zara return"). */
export function sameMerchant(a, b) {
  const x = merchantKey(a), y = merchantKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const fx = x.split(" ")[0], fy = y.split(" ")[0];
  return fx === fy && fx.length >= 4;
}
/** A readable name for a merchant key ("blue bottle" → "Blue Bottle"). */
export const merchantName = (raw) => merchantKey(raw).replace(/\b\w/g, (c) => c.toUpperCase());

/* ── your rules, then your history ─────────────────────────────────────── */

/** Does a rule match this transaction? { match: "contains" | "starts" | "exact", text } against the merchant (and its key). */
export function ruleMatches(rule, t) {
  const m = String(t.merchant || "").toLowerCase(), k = merchantKey(t.merchant), x = String(rule.text || "").toLowerCase().trim();
  if (!x) return false;
  if (rule.match === "exact") return m === x || k === x;
  if (rule.match === "starts") return m.startsWith(x) || k.startsWith(x);
  return m.includes(x) || k.includes(x);
}

/** The most common category you gave this merchant before (yours or your rules'), or null. */
export function categoryFromHistory(t, history) {
  const k = merchantKey(t.merchant);
  if (!k) return null;
  const count = {};
  for (const h of history || []) if (h.category && (h.catBy === "you" || h.catBy === "rule") && merchantKey(h.merchant) === k && h.kind === t.kind) count[h.category] = (count[h.category] || 0) + 1;
  const best = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : null;
}

/**
 * Sort one transaction: your rules first (they can also rename the merchant,
 * set the kind or flag it as one-off), then your history. A category you set
 * yourself is never touched. Returns a new object with catBy saying why.
 */
export function categorize(t, rules = [], history = []) {
  if (t.catBy === "you") return t;
  const out = { ...t };
  const rule = (rules || []).find((r) => r.on !== false && ruleMatches(r, t));
  if (rule) {
    if (rule.category) { out.category = rule.category; out.catBy = "rule"; }
    if (rule.kind) out.kind = rule.kind;
    if (rule.rename) out.merchant = rule.rename;
    if (rule.exceptional) out.exceptional = true;
    if (rule.category || rule.kind) return out;
  }
  // the bank's own category (from the file) is kept unless your history says otherwise, and labelled either way
  if (!out.category || !out.catBy || out.catBy === "bank" || out.catBy === "history") {
    const h = categoryFromHistory(out, history);
    if (h) { out.category = h; out.catBy = "history"; }
    else if (out.category && !out.catBy) out.catBy = "bank";
  }
  return out;
}

/* ── transfers, card payments, refunds ─────────────────────────────────── */

/**
 * Pairs of transactions that look like money moving between your own
 * accounts: the same amount out of one and into another within 3 days.
 * When the receiving account is a card or loan, it's a payment.
 * → [{ out, into, kind: "transfer" | "payment" }]
 */
export function matchTransfers(txns, accounts = []) {
  const byId = Object.fromEntries((accounts || []).map((a) => [a.id, a]));
  const pool = (txns || []).filter((t) => !t.archived && t.accountId && !t.pairId);
  const used = new Set();
  const out = [];
  const outs = pool.filter((t) => t.amount < 0).sort((a, b) => a.date.localeCompare(b.date));
  for (const o of outs) {
    const amt = Math.round(-o.amount * 100);
    const into = pool.find((i) => !used.has(i) && i !== o && i.amount > 0 && i.accountId !== o.accountId && Math.round(i.amount * 100) === amt && Math.abs(daysBetween(o.date, i.date)) <= 3);
    if (!into) continue;
    used.add(into); used.add(o);
    out.push({ out: o, into, kind: LIABILITY.has(byId[into.accountId]?.type) ? "payment" : "transfer" });
  }
  return out;
}

const INCOMEY = /\b(salary|payroll|wage|interest|dividend|deposit from|direct dep|refund from irs|tax refund|invoice|transfer from)\b/i;
/**
 * Money coming back from a merchant you paid in the last 90 days, for no more
 * than you paid: a likely refund (rather than income).
 */
export function likelyRefund(t, history) {
  if (!(t.amount > 0) || INCOMEY.test(t.merchant || "")) return null;
  if (!merchantKey(t.merchant)) return null;
  return (history || []).find((h) => h !== t && h.amount < 0 && h.kind === "expense" && sameMerchant(h.merchant, t.merchant) && h.date <= t.date && daysBetween(h.date, t.date) <= 90 && -h.amount >= t.amount - 0.005) || null;
}

/* ── reconciliation ────────────────────────────────────────────────────── */

/**
 * Between each pair of recorded balances on an account: did the transactions
 * in between add up to the change? [{ from, to, change, txns, n, gap }] —
 * a gap means a transaction is missing, doubled, or a balance is off.
 * Liabilities: spending raises what you owe, so the signs flip.
 */
export function reconcile(account, txns) {
  const bs = [...(account.balances || [])].sort((a, b) => a.date.localeCompare(b.date));
  const mine = (txns || []).filter((t) => !t.archived && t.accountId === account.id);
  if (bs.length < 2 || !mine.length) return [];
  const owed = LIABILITY.has(account.type);
  const out = [];
  for (let i = 1; i < bs.length; i++) {
    const a = bs[i - 1], b = bs[i];
    const inWin = mine.filter((t) => t.date > a.date && t.date <= b.date);
    if (!inWin.length) continue;
    const sum = Math.round(inWin.reduce((n, t) => n + t.amount, 0) * 100) / 100;
    // an asset's balance moves with its transactions; a card's or loan's owed amount moves against them
    const change = Math.round((owed ? -(Math.abs(b.amount) - Math.abs(a.amount)) : b.amount - a.amount) * 100) / 100;
    out.push({ from: a.date, to: b.date, change, txns: sum, n: inWin.length, gap: Math.round((change - sum) * 100) / 100 });
  }
  return out;
}

/* ── recurring charges and subscriptions ───────────────────────────────── */

const RHYTHMS = [["weekly", 7, 2], ["fortnightly", 14, 3], ["monthly", 30.4, 5], ["quarterly", 91, 10], ["yearly", 365, 20]];
const median = (l) => { const s = [...l].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };

/**
 * Charges that repeat: the same merchant, a steady rhythm (weekly to yearly)
 * and a similar amount, at least 3 times (2 for yearly). Detected, not
 * confirmed. → [{ key, name, freq, days, amount (usual), last, prev, lastDate,
 *   next, annual, count, increased, unusual, active, ids }]
 */
export function detectRecurring(txns, today) {
  const groups = new Map();
  for (const t of txns || []) {
    if (t.archived || t.kind !== "expense" || !(t.amount < 0)) continue;
    const k = merchantKey(t.merchant);
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const out = [];
  for (const [k, ts] of groups) {
    ts.sort((a, b) => a.date.localeCompare(b.date));
    const dates = [...new Set(ts.map((t) => t.date))];
    if (dates.length < 2) continue;
    const gaps = dates.slice(1).map((d, i) => daysBetween(dates[i], d));
    const g = median(gaps);
    const rhythm = RHYTHMS.find(([, d, tol]) => Math.abs(g - d) <= tol);
    if (!rhythm) continue;
    const [freq, days] = rhythm;
    if (dates.length < (freq === "yearly" ? 2 : 3)) continue;
    // a steady rhythm: most gaps close to it
    const steady = gaps.filter((x) => Math.abs(x - days) <= rhythm[2] * 1.5).length / gaps.length;
    if (steady < 0.7) continue;
    const amounts = ts.map((t) => -t.amount);
    const usual = median(amounts.slice(0, -1).length ? amounts.slice(0, -1) : amounts);
    const similar = amounts.filter((a) => Math.abs(a - usual) <= Math.max(1, usual * 0.25)).length / amounts.length;
    if (similar < 0.7) continue;
    const last = amounts.at(-1), prev = amounts.at(-2);
    const lastDate = ts.at(-1).date;
    const next = freq === "monthly" ? addMonths(lastDate, 1) : freq === "quarterly" ? addMonths(lastDate, 3) : freq === "yearly" ? addMonths(lastDate, 12) : addDays(lastDate, days);
    out.push({
      key: k, name: merchantName(ts.at(-1).merchant), freq, days, amount: Math.round(usual * 100) / 100, last, prev, lastDate, next,
      annual: Math.round(usual * (365 / days) * 100) / 100, count: dates.length,
      increased: prev != null && last > prev * 1.02 && last - prev >= 0.5 ? { from: prev, to: last, on: lastDate } : null,
      unusual: Math.abs(last - usual) > Math.max(2, usual * 0.25),
      active: daysBetween(lastDate, today) <= days * 1.6, ids: ts.map((t) => t.id),
    });
  }
  return out.sort((a, b) => b.annual - a.annual);
}

/* ── month by month ────────────────────────────────────────────────────── */

/**
 * The last n months (to today's month): { m, income, spending, net, n }, with
 * n = 0 marking a month with no transactions at all (unknown, not zero).
 */
export function monthlyFlow(txns, today, n = 12, money = {}) {
  const out = [];
  let m = monthStart(today);
  for (let i = 0; i < n - 1; i++) m = addMonths(m, -1, 1);
  for (let i = 0; i < n; i++) {
    const a = m, b = monthEnd(m);
    const row = { m: a.slice(0, 7), income: 0, spending: 0, net: 0, n: 0, partial: b > today };
    for (const t of txns || []) {
      if (t.archived || t.date < a || t.date > b) continue;
      row.n += 1;
      const cur = money.accounts ? (money.accounts.find((x) => x.id === t.accountId)?.currency || money.base) : money.base;
      let rate = 1;
      if (cur && money.base && cur !== money.base) { rate = money.fx?.[cur]?.rate; if (!rate) continue; }
      const f = flowOf(t);
      row.income += f.in * rate; row.spending += f.out * rate;
    }
    row.net = row.income - row.spending;
    out.push(row);
    m = addMonths(m, 1, 1);
  }
  return out;
}

/** Accounts whose balance wasn't updated within `days`, and the share of net worth they hold. */
export function freshness(accounts, today, days = 45) {
  const live = (accounts || []).filter((a) => !a.archived && !a.exclude);
  const rows = live.map((a) => { const b = balanceOn(a, today); return { a, date: b?.date || null, age: b ? daysBetween(b.date, today) : null }; });
  return { stale: rows.filter((r) => r.age != null && r.age > days), missing: rows.filter((r) => r.age == null), fresh: rows.filter((r) => r.age != null && r.age <= days), total: rows.length };
}

/**
 * What's missing, per account: no balance, an old balance, no transactions, transactions that stop, a month
 * with none in the middle of a run, an investment account with no holdings. Missing is never zero: these are
 * gaps to fill, not amounts. → [{ a, issues: [{ kind, text }] }] (accounts with nothing missing are left out)
 */
export function coverage(accounts, txns, holdings, today) {
  const live = (accounts || []).filter((a) => !a.archived);
  const byAcct = new Map();
  for (const t of txns || []) { if (!t.accountId) continue; const x = byAcct.get(t.accountId) || []; x.push(t.date); byAcct.set(t.accountId, x); }
  const held = new Set((holdings || []).map((h) => h.accountId));
  const spendy = new Set(["checking", "credit", "savings"]);
  const out = [];
  for (const a of live) {
    const issues = [];
    const b = balanceOn(a, today);
    if (!b) issues.push({ kind: "balance", text: "No balance recorded yet" });
    else if (daysBetween(b.date, today) > 45) issues.push({ kind: "balance", text: `Latest balance is from ${b.date}` });
    const dates = (byAcct.get(a.id) || []).sort();
    if (spendy.has(a.type)) {
      if (!dates.length) issues.push({ kind: "txns", text: "No transactions imported" });
      else {
        const last = dates.at(-1);
        if (daysBetween(last, today) > 35) issues.push({ kind: "txns", text: `Transactions stop on ${last}` });
        // a calendar month with none, between the first and last month that have some
        const months = new Set(dates.map((d) => d.slice(0, 7)));
        const gaps = [];
        for (let m = `${dates[0].slice(0, 7)}-01`; m.slice(0, 7) < last.slice(0, 7); m = addMonths(m, 1, 1)) if (!months.has(m.slice(0, 7))) gaps.push(m.slice(0, 7));
        if (gaps.length) issues.push({ kind: "gap", text: `No transactions in ${gaps.slice(0, 3).join(", ")}${gaps.length > 3 ? ` and ${gaps.length - 3} more months` : ""}` });
      }
    }
    if (["investment", "retirement"].includes(a.type) && !held.has(a.id)) issues.push({ kind: "holdings", text: "No holdings imported (a broker's positions file adds them)" });
    if (issues.length) out.push({ a, issues });
  }
  return out;
}
