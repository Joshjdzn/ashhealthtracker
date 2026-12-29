/* ──────────────────────────────────────────────────────────────────────────
   Investments: what you hold, how it's split, what it cost, and what it
   earned. Pure functions of holdings (facts as of a date) and activity
   (facts on a date), shared by the Portfolio page and the tests.

   Words keep their meaning:
     recorded    a value from a file or connection, as of its date
     calculated  arithmetic on recorded values (totals, shares, gains)
     estimated   realized gains, worked out with average cost from the
                 activity you imported: your broker's own figure (lots,
                 wash sales) is the one for taxes
   An unknown cost basis is unknown, never zero, and its gain isn't shown.
   Nothing here suggests buying or selling anything.
   ────────────────────────────────────────────────────────────────────────── */
import { daysBetween } from "./recur.js";

export const CLASSES = { stock: "Stocks", fund: "Funds", bond: "Bonds", cash: "Cash", crypto: "Crypto", other: "Other" };
export const STALE_HOLDINGS_DAYS = 7;
const r2 = (n) => Math.round(n * 100) / 100;

/**
 * Holdings → totals, allocation by class and by account, and freshness.
 * { total, byClass: [{ id, label, value, share }], byAccount: [{ accountId, value, asOf, ageDays, stale }],
 *   rows: [{ …holding, share, gain, gainPct }], cost: { known, value, gain, coverage } }
 */
export function portfolio(holdings, today, { staleDays = STALE_HOLDINGS_DAYS } = {}) {
  const live = holdings.filter((h) => Number.isFinite(h.value) && h.value !== 0);
  const total = r2(live.reduce((n, h) => n + h.value, 0));
  const share = (v) => (total > 0 ? v / total : null);
  const cls = new Map(), acc = new Map();
  for (const h of live) {
    const c = h.assetClass || "other";
    cls.set(c, (cls.get(c) || 0) + h.value);
    const a = acc.get(h.accountId) || { accountId: h.accountId, value: 0, asOf: h.asOf };
    a.value += h.value;
    if (h.asOf < a.asOf) a.asOf = h.asOf; // an account is only as fresh as its oldest line
    acc.set(h.accountId, a);
  }
  const withCost = live.filter((h) => Number.isFinite(h.cost));
  const costValue = withCost.reduce((n, h) => n + h.cost, 0);
  const costed = withCost.reduce((n, h) => n + h.value, 0);
  return {
    total,
    byClass: [...cls].map(([id, value]) => ({ id, label: CLASSES[id] || id, value: r2(value), share: share(value) })).sort((a, b) => b.value - a.value),
    byAccount: [...acc.values()].map((a) => { const age = daysBetween(a.asOf, today); return { ...a, value: r2(a.value), ageDays: age, stale: age > staleDays }; }).sort((a, b) => b.value - a.value),
    rows: live.map((h) => ({ ...h, share: share(h.value), gain: Number.isFinite(h.cost) ? r2(h.value - h.cost) : null, gainPct: Number.isFinite(h.cost) && h.cost > 0 ? (h.value - h.cost) / h.cost : null })).sort((a, b) => b.value - a.value),
    cost: { known: withCost.length, of: live.length, value: r2(costValue), gain: withCost.length ? r2(costed - costValue) : null, coverage: total > 0 ? costed / total : null },
  };
}

/** The same symbol across accounts, added up: [{ symbol, name, value, share, accounts }] biggest first. */
export function bySymbol(holdings) {
  const m = new Map();
  for (const h of holdings) {
    if (!Number.isFinite(h.value) || !h.value) continue;
    const k = String(h.symbol || h.name).toUpperCase();
    const x = m.get(k) || { symbol: h.symbol, name: h.name, value: 0, accounts: new Set(), assetClass: h.assetClass };
    x.value += h.value; x.accounts.add(h.accountId);
    m.set(k, x);
  }
  const total = [...m.values()].reduce((n, x) => n + x.value, 0);
  return [...m.values()].map((x) => ({ ...x, value: r2(x.value), share: total > 0 ? x.value / total : null, accounts: [...x.accounts] })).sort((a, b) => b.value - a.value);
}

/**
 * Realized gains, estimated with average cost, by replaying activity in date order per account and symbol.
 * A sale whose buys aren't all in the imported activity can't be costed: it's counted as unknown, not as zero.
 * → { realized, sales, unknown: [{ date, symbol, accountId }], bySymbol: { [sym]: gain } } for sales between a and b.
 */
export function realizedGains(trades, a = "0000-01-01", b = "9999-12-31") {
  const pos = new Map(); // account|symbol → { qty, cost }
  const out = { realized: 0, sales: 0, proceeds: 0, unknown: [], bySymbol: {} };
  const sorted = [...trades].filter((t) => t.symbol && Number.isFinite(t.qty)).sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0) || ((x.action === "sell") - (y.action === "sell")));
  for (const t of sorted) {
    const key = `${t.accountId || ""}|${String(t.symbol).toUpperCase()}`;
    const p = pos.get(key) || { qty: 0, cost: 0, gap: false };
    if (t.action === "buy" || t.action === "reinvest") {
      const paid = Math.abs(Number.isFinite(t.amount) && t.amount ? t.amount : (t.price || 0) * Math.abs(t.qty)) + (t.action === "buy" ? 0 : 0);
      p.qty += Math.abs(t.qty); p.cost += paid;
    } else if (t.action === "transfer_in") {
      p.qty += Math.abs(t.qty); p.gap = true; // arrived from elsewhere: its cost isn't in this activity
    } else if (t.action === "sell") {
      const q = Math.abs(t.qty);
      const proceeds = Math.abs(Number.isFinite(t.amount) && t.amount ? t.amount : (t.price || 0) * q);
      const inRange = t.date >= a && t.date <= b;
      if (p.qty + 1e-9 < q || p.gap || p.qty <= 0) {
        if (inRange) out.unknown.push({ date: t.date, symbol: t.symbol, accountId: t.accountId });
        p.qty = Math.max(0, p.qty - q); p.cost = p.qty > 0 ? p.cost * (p.qty / (p.qty + q)) : 0;
      } else {
        const avg = p.cost / p.qty;
        const gain = proceeds - avg * q;
        if (inRange) {
          out.realized += gain; out.sales += 1; out.proceeds += proceeds;
          out.bySymbol[t.symbol] = r2((out.bySymbol[t.symbol] || 0) + gain);
        }
        p.qty -= q; p.cost -= avg * q;
        if (p.qty < 1e-9) { p.qty = 0; p.cost = 0; p.gap = false; }
      }
    } else if (t.action === "transfer_out") {
      const q = Math.abs(t.qty);
      if (p.qty > 0) { const avg = p.cost / p.qty; p.qty = Math.max(0, p.qty - q); p.cost = Math.max(0, p.cost - avg * q); }
    }
    pos.set(key, p);
  }
  out.realized = r2(out.realized); out.proceeds = r2(out.proceeds);
  return out;
}

/** Dividends and interest received between a and b (cash in; reinvested dividends count when they were paid). */
export function investmentIncome(trades, a, b) {
  let dividends = 0, interest = 0, fees = 0;
  for (const t of trades) {
    if (t.date < a || t.date > b) continue;
    if (t.action === "dividend") dividends += Math.abs(t.amount || 0);
    else if (t.action === "interest") interest += Math.abs(t.amount || 0) || (t.price && t.qty ? Math.abs(t.price * t.qty) : 0);
    else if (t.action === "fee") fees += Math.abs(t.amount || 0);
    if (t.fees) fees += t.fees;
  }
  return { dividends: r2(dividends), interest: r2(interest), fees: r2(fees) };
}

/** Money you put in or took out between a and b (deposits and withdrawals; transfers of shares aren't cash). */
export function netContributions(trades, a, b) {
  let n = 0;
  for (const t of trades) if (t.date >= a && t.date <= b && (t.action === "deposit" || t.action === "withdrawal")) n += t.amount || 0;
  return r2(n);
}

/**
 * Plain observations, each saying what it's based on. Informational only: no buy, sell or rebalance advice.
 * → [{ kind, text }]
 */
export function portfolioNotes(pf, syms, { names = {} } = {}) {
  const notes = [];
  const top = syms[0];
  if (top && top.share >= 0.25 && syms.length > 1) notes.push({ kind: "concentration", text: `${top.symbol} is ${Math.round(top.share * 100)}% of the investments shown (calculated from recorded values).` });
  for (const a of pf.byAccount) if (a.stale) notes.push({ kind: "stale", text: `${names[a.accountId] || "An account"}'s holdings are from ${a.ageDays} days ago. Import a fresh positions file to update them.` });
  if (pf.cost.of && pf.cost.known < pf.cost.of) notes.push({ kind: "cost", text: `Cost basis is known for ${pf.cost.known} of ${pf.cost.of} holdings, so unrealized gain covers only those.` });
  return notes;
}
