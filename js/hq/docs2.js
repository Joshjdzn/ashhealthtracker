/* ──────────────────────────────────────────────────────────────────────────
   Sprint 10: documents (pure, tested in test/s10docs.test.js).
   - suggestCategory: a local guess from the title and issuer words, shown as
     a suggestion you accept or ignore. No AI, no OCR: nothing leaves.
   - renewalChain: a document and the ones it replaced (via renewedFrom).
   - searchDocs / collections / expiring: finding and remembering.
   ────────────────────────────────────────────────────────────────────────── */
import { daysBetween } from "./recur.js";

const RULES = [
  ["identity", /\b(passport|driver'?s? licen[cs]e|licen[cs]e|id card|national id|residence permit|visa)\b/i],
  ["insurance", /\b(insurance|policy|insurer|coverage|cover note)\b/i],
  ["tax", /\b(tax|w-?2|1099|irs|hmrc|return|vat)\b/i],
  ["medical", /\b(prescription|vaccin|medical|doctor|clinic|hospital|lab|dental)\b/i],
  ["vehicle", /\b(registration|title|v5c?|car|vehicle|motor|mot)\b/i],
  ["warranty", /\b(warranty|guarantee)\b/i],
  ["receipt", /\b(receipt|invoice|order)\b/i],
  ["contract", /\b(contract|lease|tenancy|employment|nda|terms)\b/i],
  ["loan", /\b(loan|mortgage|promissory|credit agreement)\b/i],
  ["statement", /\b(statement|bank|brokerage)\b/i],
  ["certificate", /\b(certificate|diploma|degree|birth|marriage)\b/i],
  ["travel", /\b(boarding|itinerary|e-?ticket|booking|reservation)\b/i],
  ["home", /\b(deed|hoa|utility|home|house|property)\b/i],
  ["correspondence", /\b(letter|notice|correspondence)\b/i],
];
/** A category guess from the words in the title and issuer, or null. Never applied without you. */
export function suggestCategory(title = "", issuer = "") {
  const text = `${title} ${issuer}`;
  for (const [cat, re] of RULES) if (re.test(text)) return cat;
  return null;
}
/** A document and the older versions it replaced, newest first. Loops are stopped. */
export function renewalChain(docs = [], id) {
  const byId = new Map(docs.map((d) => [d.id, d]));
  const newer = new Map(docs.filter((d) => d.renewedFrom).map((d) => [d.renewedFrom, d]));
  let top = byId.get(id); const seen = new Set();
  while (top && newer.has(top.id) && !seen.has(top.id)) { seen.add(top.id); top = newer.get(top.id); }
  const out = []; const seen2 = new Set();
  for (let d = top; d && !seen2.has(d.id); d = d.renewedFrom ? byId.get(d.renewedFrom) : null) { seen2.add(d.id); out.push(d); }
  return out;
}
/** Words across title, issuer, holder, collection, tags and notes (never file contents). */
export function searchDocs(docs = [], q = "") {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return docs;
  return docs.filter((d) => { const t = `${d.title} ${d.issuer || ""} ${d.holder || ""} ${d.collection || ""} ${(d.tags || []).join(" ")} ${d.notes || ""}`.toLowerCase(); return words.every((w) => t.includes(w)); });
}
/** Your folders with counts: [{ name, n }]. */
export function collections(docs = []) {
  const by = new Map();
  for (const d of docs) if (!d.archived && d.collection) by.set(d.collection, (by.get(d.collection) || 0) + 1);
  return [...by.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => a.name.localeCompare(b.name));
}
/** Documents expiring within their own reminder window (or `days`), and ones already expired that weren't renewed. */
export function expiring(docs = [], today, days = 90) {
  const renewed = new Set(docs.filter((d) => d.renewedFrom && !d.archived).map((d) => d.renewedFrom));
  return docs.filter((d) => !d.archived && d.expires && !renewed.has(d.id)).map((d) => ({ d, days: daysBetween(today, d.expires) }))
    .filter((x) => x.days <= Math.max(days, x.d.remindDays || 0)).sort((a, b) => a.days - b.days);
}
