/* ──────────────────────────────────────────────────────────────────────────
   Bank and card CSV files → transactions. Pure functions (shared by the
   import screen and the tests).

   You choose the columns; Ash HQ suggests a mapping from the header names,
   shows a preview, marks likely duplicates and likely transfers or card
   payments (so they never count as spending), and imports only what you
   confirm. Every imported row carries the import's id, so an import can be
   undone as a whole.
   ────────────────────────────────────────────────────────────────────────── */
import { txnHash } from "./wealth.js";

/** CSV text → rows of cells. Handles quotes, escaped quotes, CRLF, and ; or tab separators. */
export function parseCSV(text) {
  const src = String(text || "").replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] || "";
  const sep = [",", ";", "\t"].map((s) => [s, firstLine.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row.map((x) => x.trim()));
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== "")) rows.push(row.map((x) => x.trim()));
  return rows;
}

const has = (h, ...words) => words.some((w) => h.includes(w));
/** A first guess at which column is which, from the header names. */
export function guessMapping(header) {
  const h = header.map((x) => x.toLowerCase());
  const find = (...words) => { const i = h.findIndex((x) => has(x, ...words)); return i < 0 ? null : i; };
  const debit = find("debit", "withdrawal", "money out", "paid out");
  const credit = find("credit", "deposit", "money in", "paid in");
  const amount = find("amount", "value", "sum");
  return {
    date: find("date", "posted", "transaction date", "booking"),
    amount,
    debit: amount == null ? debit : null,
    credit: amount == null ? credit : null,
    merchant: find("description", "merchant", "payee", "name", "details", "memo", "narrative"),
    category: find("category"),
  };
}

/** "1,234.56", "(12.00)", "-€5,00", "12.00 CR" → a number (null if it isn't one). */
export function parseAmount(raw, decimalComma = false) {
  let s = String(raw ?? "").trim();
  if (!s) return null;
  // negative: a minus anywhere ("-5", "€-5", "5-"), brackets, or DR; CR is a credit
  const neg = (/\(.*\)/.test(s) || s.includes("-") || /\bDR\b/i.test(s)) && !/\bCR\b/i.test(s);
  s = s.replace(/[()]/g, "").replace(/\b(CR|DR)\b/gi, "").replace(/[^\d.,-]/g, "").replace(/-/g, "");
  if (decimalComma) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  if (!Number.isFinite(n) || s === "") return null;
  return Math.round((neg ? -n : n) * 100) / 100;
}

/** A date cell → "YYYY-MM-DD" in the chosen order ("ymd", "mdy" or "dmy"); null if it can't be read. */
export function parseDate(raw, order = "ymd") {
  const s = String(raw ?? "").trim();
  let y, m, d;
  let p = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (p) [, y, m, d] = p;
  else {
    p = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s);
    if (!p) return null;
    const [, a, b, c] = p;
    y = c.length === 2 ? `20${c}` : c;
    [m, d] = order === "dmy" ? [b, a] : [a, b];
  }
  const mm = Number(m), dd = Number(d);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const k = `${y}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  const t = new Date(`${k}T12:00:00`);
  return t.getDate() === dd ? k : null;
}

/** Which date order fits every value in a column (prefers the first that works). */
export function guessDateOrder(values) {
  const vs = values.filter(Boolean);
  if (vs.length && vs.every((v) => /^\d{4}[-/.]/.test(String(v).trim()))) return "ymd";
  // day-first only when month-first can't read them (a "13" in the first place); ambiguous files read month-first
  if (vs.every((v) => parseDate(v, "mdy"))) return "mdy";
  if (vs.every((v) => parseDate(v, "dmy"))) return "dmy";
  return "mdy";
}

const TRANSFER = /\b(transfer|xfer|to savings|from savings|internal)\b/i;
const PAYMENT = /(payment.{0,12}thank|card payment|credit card (payment|pmt)|autopay payment|loan payment|pmt to|payment received)/i;
/** A suggestion only: transfers and card payments are kept out of spending. */
export function guessKind(merchant, amount) {
  if (PAYMENT.test(merchant || "")) return "payment";
  if (TRANSFER.test(merchant || "")) return "transfer";
  return amount >= 0 ? "income" : "expense";
}

/**
 * Rows → transactions using a mapping:
 * { date, amount | debit+credit, merchant, category, order, outIsPositive, decimalComma, header }
 * → { txns: [...], errors: [{ row, why }] }
 */
export function toTxns(rows, map, { accountId, importId } = {}) {
  const body = map.header ? rows.slice(1) : rows;
  const txns = [], errors = [];
  body.forEach((r, i) => {
    const line = i + (map.header ? 2 : 1);
    const date = parseDate(r[map.date], map.order);
    if (!date) { errors.push({ row: line, why: `couldn't read the date “${r[map.date] ?? ""}”` }); return; }
    let amount;
    if (map.amount != null) {
      amount = parseAmount(r[map.amount], map.decimalComma);
      if (amount != null && map.outIsPositive) amount = -amount;
    } else {
      const out = parseAmount(r[map.debit], map.decimalComma), inn = parseAmount(r[map.credit], map.decimalComma);
      amount = out ? -Math.abs(out) : inn ? Math.abs(inn) : out === 0 || inn === 0 ? 0 : null;
    }
    if (amount == null) { errors.push({ row: line, why: "no amount" }); return; }
    if (amount === 0) { errors.push({ row: line, why: "zero amount" }); return; }
    const merchant = (r[map.merchant] || "").slice(0, 200);
    const t = { date, amount, merchant, kind: guessKind(merchant, amount), accountId, importId, source: "import" };
    if (map.category != null && r[map.category]) t.category = r[map.category].slice(0, 60);
    t.hash = txnHash(t);
    txns.push(t);
  });
  return { txns, errors };
}

/**
 * Marks rows that look like ones you already have (same account, date,
 * amount and merchant), or that repeat within the file.
 */
export function markDuplicates(txns, existing) {
  const have = new Map();
  for (const e of existing || []) { const h = e.hash || txnHash(e); const key = `${e.accountId || ""}|${h}`; have.set(key, (have.get(key) || 0) + 1); }
  const seen = new Map();
  return txns.map((t) => {
    const key = `${t.accountId || ""}|${t.hash}`;
    const n = (seen.get(key) || 0) + 1;
    seen.set(key, n);
    // the nth identical row in this file is a duplicate only if you already have n of them
    return { ...t, duplicate: (have.get(key) || 0) >= n };
  });
}
