/* ──────────────────────────────────────────────────────────────────────────
   The files your banks and brokers export, recognised by their column names:
   Chase (checking/savings and card activity), Fidelity (positions and
   account history), Vanguard (its holdings + transactions download),
   Robinhood (account activity report) and Coinbase (transaction history).

   Pure functions, shared by the import screen and the tests. The column
   names come from these institutions' documented or commonly published
   exports, not from your files: if an institution changes its columns, the
   file simply isn't recognised and the general column picker is used
   instead. Nothing is guessed silently: every file shows a preview first.

   Account numbers are never kept: only their last four digits, to match a
   file to one of your accounts.
   ────────────────────────────────────────────────────────────────────────── */
import { parseDate } from "./csv.js";

const norm = (s) => String(s || "").toLowerCase().replace(/\(\$\)|\$|\(.*?\)/g, "").replace(/[^a-z0-9#/ ]+/g, " ").replace(/\s+/g, " ").trim();
const last4 = (s) => { const d = String(s || "").replace(/\D/g, ""); return d ? d.slice(-4) : ""; };
/** "$1,234.5678", "(280.00)", "-0.004", "+$1.20" → a number at full precision (quantities of crypto need it); null if none. */
const num = (v) => {
  let s = String(v ?? "").trim();
  if (!s || s === "--") return null;
  const neg = /^\(.*\)$/.test(s) || /^[-−]/.test(s.replace(/^[+$\s]+/, ""));
  s = s.replace(/[()$,\s+−-]/g, "");
  if (!/^\d*\.?\d+$/.test(s)) return null;
  const n = Number(s);
  return neg ? -n : n;
};
const clean = (s, n = 200) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

/**
 * Each profile: the columns that identify it (all must be present), what it holds, and how to read it.
 * kind: "cash" (bank/card transactions, read by the transaction importer with `map`),
 *       "positions" (what you hold, as of a date), "activity" (buys, sells, dividends, transfers).
 */
export const PROFILES = [
  { id: "chase-bank", inst: "Chase", what: "Checking or savings activity", kind: "cash", cols: ["details", "posting date", "description", "amount", "type", "balance"],
    map: (h) => ({ date: h("posting date"), amount: h("amount"), merchant: h("description"), category: null, order: "mdy", outIsPositive: false, decimalComma: false, header: true }) },
  { id: "chase-card", inst: "Chase", what: "Credit card activity", kind: "cash", cols: ["transaction date", "post date", "description", "category", "type", "amount"],
    map: (h) => ({ date: h("transaction date"), amount: h("amount"), merchant: h("description"), category: h("category"), order: "mdy", outIsPositive: false, decimalComma: false, header: true }) },
  { id: "fidelity-positions", inst: "Fidelity", what: "Positions", kind: "positions", cols: ["account number", "symbol", "description", "quantity", "last price", "current value"] },
  { id: "fidelity-history", inst: "Fidelity", what: "Account history", kind: "activity", cols: ["run date", "action", "symbol", "description", "quantity", "price", "amount"] },
  { id: "vanguard-holdings", inst: "Vanguard", what: "Holdings", kind: "positions", cols: ["account number", "investment name", "symbol", "shares", "share price", "total value"] },
  { id: "vanguard-activity", inst: "Vanguard", what: "Transactions", kind: "activity", cols: ["account number", "trade date", "transaction type", "investment name", "symbol", "shares", "net amount"] },
  { id: "robinhood-activity", inst: "Robinhood", what: "Account activity", kind: "activity", cols: ["activity date", "instrument", "description", "trans code", "quantity", "price", "amount"] },
  { id: "coinbase-history", inst: "Coinbase", what: "Transaction history", kind: "activity", cols: ["timestamp", "transaction type", "asset", "quantity transacted"] },
];

/** Find every section a file holds (a Vanguard download has two): [{ profile, start, end, header }] */
export function detectSections(rows) {
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const h = rows[i].map(norm);
    if (h.filter(Boolean).length < 3) continue;
    const p = PROFILES.find((pr) => pr.cols.every((c) => h.includes(c)));
    if (!p) continue;
    if (out.length) out[out.length - 1].end = i;
    out.push({ profile: p, start: i, end: rows.length, header: h });
  }
  return out;
}

/** "Recognised as …" for the import screen, or null when the general column picker should be used. */
export function recognise(rows) {
  const secs = detectSections(rows);
  if (!secs.length) return null;
  const inst = secs[0].profile.inst;
  return { inst, sections: secs, kinds: [...new Set(secs.map((s) => s.profile.kind))], label: `${inst}: ${secs.map((s) => s.profile.what.toLowerCase()).join(" and ")}` };
}

/** A bank or card file: the transaction importer's column mapping, with the rows from its header on. */
export function cashMapping(rows, sec) {
  const at = (name) => { const i = sec.header.indexOf(name); return i < 0 ? null : i; };
  return { rows: rows.slice(sec.start, sec.end), map: sec.profile.map(at) };
}

const MONEY_MARKET = /^(spaxx|fdrxx|fzfxx|spr?xx|vmfxx|vmrxx|vusxx|core\*{0,2}|.*\*\*)$/i;
/** A first guess at the asset class, from the symbol and name (you can change it per holding). */
export function guessClass(symbol, name, inst = "") {
  const s = String(symbol || ""), n = String(name || "").toLowerCase();
  if (inst === "Coinbase" || /\b(bitcoin|ethereum|solana|usdc|crypto)\b/.test(n)) return "crypto";
  if (MONEY_MARKET.test(s) || /money market|cash reserve|federal money|treasury money|sweep|cash/.test(n)) return "cash";
  if (/\bbond|treasury|fixed income|municipal|aggregate|tips\b/.test(n)) return "bond";
  if (/\b(etf|index|fund|trust|admiral|investor shares|target|portfolio)\b/.test(n)) return "fund";
  if (s) return "stock";
  return "other";
}

/** Rows of a positions section → [{ acct (last 4), symbol, name, qty, price, value, cost, assetClass }] */
export function readPositions(rows, sec) {
  const h = (name) => sec.header.indexOf(name);
  const body = rows.slice(sec.start + 1, sec.end);
  const fid = sec.profile.id === "fidelity-positions";
  const cols = fid
    ? { acct: h("account number"), sym: h("symbol"), name: h("description"), qty: h("quantity"), price: h("last price"), value: h("current value"), cost: h("cost basis total") }
    : { acct: h("account number"), sym: h("symbol"), name: h("investment name"), qty: h("shares"), price: h("share price"), value: h("total value"), cost: -1 };
  const out = [];
  for (const r of body) {
    const sym = clean(r[cols.sym], 24).replace(/\*+$/, "");
    const name = clean(r[cols.name]);
    const value = num(r[cols.value]);
    if (!sym && !name) continue;
    if (value == null) continue; // a footer or disclaimer line
    const qty = num(r[cols.qty]), price = num(r[cols.price]);
    const cost = cols.cost >= 0 ? num(r[cols.cost]) : null;
    out.push({ acct: last4(r[cols.acct]), symbol: sym || name.slice(0, 24), name: name || sym, qty: qty ?? null, price: price ?? null, value, cost: cost ?? null, assetClass: guessClass(sym, name, sec.profile.inst) });
  }
  return out;
}

/** What an activity line was, from each institution's own words. */
export function actionOf(text, inst, amount) {
  const t = String(text || "").toLowerCase();
  if (inst === "Robinhood") {
    const code = t.trim().toUpperCase();
    const map = { BUY: "buy", SELL: "sell", CDIV: "dividend", MDIV: "dividend", QDIV: "dividend", DRIP: "reinvest", INT: "interest", SLIP: "interest", GOLD: "fee", MINT: "fee", AFEE: "fee", DFEE: "fee", SPL: "split", SPR: "split", ACATI: "transfer_in", ACATO: "transfer_out" };
    if (map[code]) return map[code];
    if (code === "ACH" || code === "RTP") return amount >= 0 ? "deposit" : "withdrawal";
    return "other";
  }
  if (inst === "Coinbase") {
    if (/staking|rewards|learning reward|inflation reward|income/.test(t)) return "interest";
    if (/buy/.test(t)) return "buy";
    if (/sell/.test(t)) return "sell";
    if (/receive|deposit/.test(t)) return "transfer_in";
    if (/send|withdraw/.test(t)) return "transfer_out";
    if (/convert/.test(t)) return "convert";
    return "other";
  }
  if (/reinvest/.test(t)) return "reinvest";
  if (/you bought|^buy|\bbought\b|purchase/.test(t)) return "buy";
  if (/you sold|^sell|\bsold\b|redemption/.test(t)) return "sell";
  if (/dividend|capital gain|cap gain/.test(t)) return "dividend";
  if (/interest/.test(t)) return "interest";
  if (/\bfee|commission|charge/.test(t)) return "fee";
  if (/split/.test(t)) return "split";
  if (/funds received|contribution|deposit|eft received|electronic funds transfer received|transfer.*in|incoming/.test(t)) return amount < 0 ? "withdrawal" : "deposit";
  if (/withdraw|distribution|outgoing|transfer.*out|funds paid/.test(t)) return "withdrawal";
  if (/sweep|money market/.test(t)) return "sweep";
  return "other";
}

/**
 * Rows of an activity section → [{ date, acct, action, symbol, name, qty, price, amount, fees, text }]
 * amount: cash in (+) or out (−) of the account; qty: units bought (+) or sold (−).
 */
export function readActivity(rows, sec) {
  const h = (name) => sec.header.indexOf(name);
  const inst = sec.profile.inst, id = sec.profile.id;
  const body = rows.slice(sec.start + 1, sec.end);
  const out = [];
  for (const r of body) {
    let row;
    if (id === "fidelity-history") {
      const date = parseDate(r[h("run date")], "mdy");
      const amount = num(r[h("amount")]);
      if (!date || amount == null && num(r[h("quantity")]) == null) continue;
      const text = clean(r[h("action")], 300);
      row = { date, acct: last4(r[h("account number")] ?? r[h("account")]), text, symbol: clean(r[h("symbol")], 24), name: clean(r[h("description")]), qty: num(r[h("quantity")]), price: num(r[h("price")]), amount: amount ?? 0, fees: Math.abs(num(r[h("commission")]) || 0) + Math.abs(num(r[h("fees")]) || 0) };
    } else if (id === "vanguard-activity") {
      const date = parseDate(r[h("trade date")], /^\d{4}-/.test(r[h("trade date")] || "") ? "ymd" : "mdy");
      if (!date) continue;
      const text = clean(`${r[h("transaction type")] || ""} ${r[h("transaction description")] || ""}`, 300);
      row = { date, acct: last4(r[h("account number")]), text, symbol: clean(r[h("symbol")], 24), name: clean(r[h("investment name")]), qty: num(r[h("shares")]), price: num(r[h("share price")]), amount: num(r[h("net amount")]) ?? 0, fees: Math.abs(num(r[h("commissions and fees")]) || 0) };
    } else if (id === "robinhood-activity") {
      const date = parseDate(r[h("activity date")], "mdy");
      if (!date) continue;
      const amount = num(r[h("amount")]) ?? 0;
      row = { date, acct: "", text: clean(r[h("trans code")], 20), symbol: clean(r[h("instrument")], 24), name: clean(r[h("description")]).split(" CUSIP")[0], qty: num(r[h("quantity")]), price: num(r[h("price")]), amount, fees: 0 };
    } else if (id === "coinbase-history") {
      const ts = String(r[h("timestamp")] || "");
      const date = /^\d{4}-\d{2}-\d{2}/.test(ts) ? ts.slice(0, 10) : parseDate(ts.split(" ")[0], "ymd");
      if (!date) continue;
      const total = num(r[h("total")]) ?? num(r[h("subtotal")]);
      const priceCol = h("price at transaction") >= 0 ? h("price at transaction") : h("spot price at transaction");
      row = { date, acct: "", text: clean(r[h("transaction type")], 40), symbol: clean(r[h("asset")], 24), name: clean(r[h("asset")], 60), qty: num(r[h("quantity transacted")]), price: num(r[priceCol]), amount: total ?? 0, fees: Math.abs(num(r[h("fees and/or spread")]) || 0), note: clean(r[h("notes")], 200) };
    } else continue;
    row.action = actionOf(row.text, inst, row.amount);
    // one sign convention everywhere: units bought +, sold −; cash out of the account −
    if (row.qty != null) row.qty = row.action === "sell" || row.action === "transfer_out" ? -Math.abs(row.qty) : row.action === "buy" || row.action === "reinvest" || row.action === "transfer_in" ? Math.abs(row.qty) : row.qty;
    if (inst === "Coinbase") row.amount = row.action === "buy" ? -Math.abs(row.amount) : row.action === "sell" ? Math.abs(row.amount) : 0; // Coinbase totals are unsigned; receives and rewards move no cash
    out.push(row);
  }
  return out;
}

/** The whole file, read: positions, activity, and which accounts (by last 4) it covers. */
export function readInvestmentFile(rows) {
  const r = recognise(rows);
  if (!r) return null;
  const positions = [], activity = [];
  for (const sec of r.sections) {
    if (sec.profile.kind === "positions") positions.push(...readPositions(rows, sec));
    if (sec.profile.kind === "activity") activity.push(...readActivity(rows, sec));
  }
  const accts = [...new Set([...positions, ...activity].map((x) => x.acct))];
  const dates = activity.map((a) => a.date).sort();
  // Fidelity ends its positions file with "Date downloaded 12/28/2026 …": the date those values are from
  let downloaded = null;
  for (const row of rows.slice(-12)) { const m = row.join(" ").match(/date downloaded\s+(\d{1,2}\/\d{1,2}\/\d{4})/i); if (m) downloaded = parseDate(m[1], "mdy"); }
  return { ...r, positions, activity, accts, from: dates[0] || null, to: dates[dates.length - 1] || null, downloaded };
}

/** A stable key for an activity line, so importing the same file twice adds nothing. */
export const tradeHash = (t) => `${t.date}|${t.action}|${String(t.symbol || "").toUpperCase()}|${Math.round((t.qty || 0) * 1e6)}|${Math.round((t.amount || 0) * 100)}`;

/* ── a file Ash HQ doesn't recognise: its shape, safe to share ─────────────
   To add support for a new bank or broker export, a developer needs the
   file's layout, never its contents. fileShape() keeps the column names and
   the pattern of each value (digits become 9, letters x or X, punctuation
   and spacing stay), from a handful of rows. In heading lines above the
   columns, every digit and whatever follows a colon (a name, an account)
   is masked too. Nothing here
   leaves the page: it's text you can read and copy yourself. */
const maskValue = (v) => String(v ?? "").slice(0, 40).replace(/[0-9]/g, "9").replace(/[a-z]/g, "x").replace(/[A-Z]/g, "X").replace(/[^\x20-\x7e]/g, "x");
/** What kind of value a column holds, from its pattern. */
function kindOf(values) {
  const v = values.filter((x) => String(x ?? "").trim());
  if (!v.length) return "empty";
  if (v.every((x) => /^\d{4}-\d{2}-\d{2}/.test(x))) return "date (year-month-day)";
  if (v.every((x) => /^\d{1,2}\/\d{1,2}\/\d{2,4}/.test(x))) return "date (month/day/year or day/month/year)";
  if (v.every((x) => /^[-+($]*\$?\s*[\d,]+(\.\d+)?\)?$/.test(String(x).trim()))) return "number";
  if (v.every((x) => /^[A-Z.]{1,6}$/.test(String(x).trim()))) return "short code (a ticker?)";
  return "text";
}
/**
 * rows: the parsed file (arrays of cells). → { text, columns: [{ name, kind }], rows, headerAt }
 * text: heading lines with long numbers masked, the header row as it is, and up to `keep` rows masked.
 */
export function fileShape(rows, { keep = 3 } = {}) {
  const width = Math.max(...rows.slice(0, 50).map((r) => r.length));
  // the header is the first row that is as wide as the data and has no long numbers
  let headerAt = rows.findIndex((r) => r.length >= Math.max(2, width - 1) && r.filter((c) => String(c).trim()).length >= 2 && !r.some((c) => /\d{4,}/.test(c) || /^\s*-?[\d,.]+\s*$/.test(c)));
  if (headerAt < 0) headerAt = 0;
  const head = rows[headerAt] || [];
  const body = rows.slice(headerAt + 1).filter((r) => r.some((c) => String(c).trim()));
  const cell = (c) => (/[",\n]/.test(c) ? `"${String(c).replace(/"/g, '""')}"` : String(c));
  // heading lines: the label before a colon stays, what follows it (a name, an account) is masked, and every digit
  const preamble = rows.slice(0, headerAt).map((r) => r.map((c) => { const t = String(c).slice(0, 80); const i = t.indexOf(":"); return cell((i >= 0 ? t.slice(0, i + 1) + maskValue(t.slice(i + 1)) : t).replace(/[0-9]/g, "9")); }).join(","));
  const lines = [...preamble, head.map((c) => cell(String(c).slice(0, 60))).join(","), ...body.slice(0, keep).map((r) => r.map((c) => cell(maskValue(c))).join(","))];
  const columns = head.map((name, i) => ({ name: String(name || `Column ${i + 1}`).slice(0, 60), kind: kindOf(body.slice(0, 30).map((r) => r[i])) }));
  return {
    text: [`# Ash HQ file shape: ${body.length} data rows, ${head.length} columns. Values are masked: 9 = a digit, x/X = a letter.`, ...lines].join("\n"),
    columns, rows: body.length, headerAt,
  };
}
