/* ──────────────────────────────────────────────────────────────────────────
   Reading orders and reservations out of email: what was bought, its order
   number and status; flights and stays with their dates and codes.

   Everything here is evidence-based. A status is only ever what an email
   said, with the phrase and the email's date kept as proof ("Shipped, per
   the email of Dec 20"). Nothing is looked up, guessed or tracked: Ash HQ
   doesn't know where a parcel is unless an email told you. Email content is
   data, never instructions; these are plain, bounded patterns.
   ────────────────────────────────────────────────────────────────────────── */

const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const pad = (n) => String(n).padStart(2, "0");

/** "Mar 14" (+ an optional year) → the next such date on or after the email's date. */
export function dateNear(text, refIso) {
  const m = String(text || "").match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/i);
  if (!m) return null;
  const mo = MONTHS[m[1].toLowerCase()], d = Number(m[2]);
  if (mo == null || d < 1 || d > 31) return null;
  const ref = new Date(refIso || Date.now());
  let y = m[3] ? Number(m[3]) : ref.getUTCFullYear();
  if (!m[3] && new Date(Date.UTC(y, mo, d)) < new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate()))) y += 1;
  return `${y}-${pad(mo + 1)}-${pad(d)}`;
}
/** "10:35 AM" → "10:35" */
export function time24(s) {
  const m = String(s || "").match(/(\d{1,2}):(\d{2})\s*([ap])\.?m\.?/i);
  if (!m) return null;
  let h = Number(m[1]) % 12;
  if (/p/i.test(m[3])) h += 12;
  return `${pad(h)}:${m[2]}`;
}
const money = (s) => {
  const m = String(s || "").match(/([$€£])\s?(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+(?:\.\d{2})?)/);
  return m ? { amount: Number(m[2].replace(/,/g, "")), currency: m[1] === "€" ? "EUR" : m[1] === "£" ? "GBP" : "USD" } : null;
};

const STATUS = [
  ["delivered", /\b(?:was delivered|were delivered|has been delivered|have been delivered|delivered today|your package was delivered|(?:package|parcel|order|shipment|item) (?:has )?arrived)\b|\bdelivered:/i],
  ["returned", /\b(?:return (?:has been )?received|we(?:'ve| have) received your return|your return (?:is|has been) (?:complete|processed)|refund (?:has been |was )?(?:issued|processed))\b/i],
  ["cancelled", /\b(?:order (?:has been |was |is )?cancell?ed|we(?:'ve| have) cancell?ed|cancell?ed your order|cancellation of your order)\b/i],
  ["shipped", /\b(?:has shipped|have shipped|has been shipped|have been shipped|was shipped|has been dispatched|is on (?:its|the) way|are on (?:their|the) way|out for delivery|shipped (?:with|via|by)|arriving (?:today|tomorrow))\b|\b(?:shipped|dispatched):/i],
  ["ordered", /\b(?:thanks for your (?:order|purchase)|thank you for your (?:order|purchase)|thank you for shopping|order (?:has been |is |was )?(?:placed|confirmed|received)|order confirmation|we(?:'ve| have) received your order|we got your order|purchase confirmation|your receipt from)\b|\bordered:/i],
].map(([name, re]) => [name, re, new RegExp(re.source, "gi")]);
/* "Once your order has shipped…", "when it's delivered": a promise about later, not the order's status */
const LATER = /\b(?:once|when|after|if|until|before|as soon as)\b[^.!?\n]{0,32}$/i;
function statusIn(s) {
  for (const [name, , g] of STATUS) {
    g.lastIndex = 0;
    for (let m, n = 0; (m = g.exec(s)) && n < 25; n++) if (!LATER.test(s.slice(Math.max(0, m.index - 48), m.index))) return [name, m[0]];
  }
  return null;
}
/* the words that make a status phrase about a purchase rather than, say, a friend "on the way" */
const SHOPPING = /\b(?:order|orders|package|parcel|shipment|shipping|tracking|purchase|receipt|delivery|item|items)\b/i;
const CARRIERS = [["UPS", /\bups\b/i, /\b1Z[0-9A-Z]{16}\b/], ["FedEx", /\bfedex\b/i, /\b\d{12}(?:\d{3})?\b/], ["USPS", /\busps\b/i, /\b9[0-9]{21}\b/], ["DHL", /\bdhl\b/i, /\b\d{10}\b/]];

/**
 * An email (subject + text, sender, date) → what it says about an order, or null if it isn't one.
 * { merchant, orderId, item, amount, currency, status, evidence, statusAt, carrier, tracking, returnDays }
 */
export function orderFrom({ subject = "", text = "", from = {}, date } = {}) {
  const body = String(text).slice(0, 20000), all = `${body}\n${subject}`;
  // the subject says what the email is about ("Your order has shipped"); the body is read only when it doesn't, and a
  // promise about later ("once your order has shipped") never counts
  const stSub = statusIn(subject), st = stSub || statusIn(body);
  // an order number has a digit in it (so "order number below" isn't one)
  const id = all.match(/\border\s*(?:number|num\.?|no\.?|#|id\b)\s*[:#]?\s*((?=[A-Z0-9-]{0,24}\d)[A-Z0-9][A-Z0-9-]{4,24})/i) || all.match(/\border\s+([0-9][0-9-]{5,24})\b/i);
  if (!st && !id) return null;
  if (!st && !/\b(order|receipt|purchase)\b/i.test(subject)) return null;
  // with no order number, a status has to sit in a shopping email: a subject that says so, or shopping words around it
  if (st && !id && !(stSub ? SHOPPING.test(all) : SHOPPING.test(subject))) return null;
  const phrase = st ? st[1] : null;
  const pay = money(all.match(/total[^$€£\n]{0,20}[$€£][\d,.]+/i)?.[0] || all);
  const item = all.match(/(?:order!|order\.|#[\w-]+\.)\s*([A-Z][^.$\n]{2,80}?)\s+[$€£]\d/)?.[1];
  let carrier = null, tracking = null;
  const tn = all.match(/tracking (?:number|no\.?|#)\s*[:#]?\s*([A-Z0-9]{8,34})/i);
  for (const [name, re, num] of CARRIERS) if (re.test(all)) { carrier = name; tracking = all.match(num)?.[0] || null; break; }
  if (!tracking && tn) tracking = tn[1];
  if (!carrier) carrier = all.match(/shipped with ([A-Z][\w-]{2,20})/i)?.[1] || null;
  const ret = all.match(/returns? (?:accepted |allowed )?within (\d{1,3}) days/i);
  return {
    merchant: clip(from.name || (from.email || "").split("@")[1] || "", 120), orderId: id ? id[1] : null, item: item ? clip(item, 200) : null,
    amount: pay?.amount ?? null, currency: pay?.currency || null,
    status: st ? st[0] : null, evidence: phrase ? `“${clip(phrase, 60)}”` : null, statusAt: date ? String(date).slice(0, 10) : null,
    carrier, tracking, returnDays: ret ? Number(ret[1]) : null,
  };
}
/** A carrier's own tracking page for a number an email gave (a link to look, not a status). */
export function trackingLink(carrier, n) {
  if (!n || !/^[A-Z0-9]{8,34}$/i.test(n)) return null;
  const u = { UPS: `https://www.ups.com/track?tracknum=${n}`, FedEx: `https://www.fedex.com/fedextrack/?trknbr=${n}`, USPS: `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`, DHL: `https://www.dhl.com/en/express/tracking.html?AWB=${n}` }[carrier];
  return u || null;
}

/**
 * An email → the reservations it confirms: [{ kind, title, date, time, endDate, endTime, ref, place, amount, currency }].
 * Only flights and stays with a date are returned.
 */
export function reservationsFrom({ subject = "", text = "", from = {}, date } = {}) {
  const all = `${subject}\n${text}`.slice(0, 20000);
  const out = [];
  const ref = all.match(/confirmation (?:code|number|#)\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{4,14})/i)?.[1] || null;
  const fl = all.match(/flight\s+([A-Z0-9]{2}\s?\d{1,4})\s+from\s+([A-Z]{3})\s+to\s+([A-Z]{3})/i);
  if (fl) {
    const dep = all.match(/depart(?:s|ure)?:?\s+(?:on\s+)?([^,\n]*?\d{1,2})\s+at\s+(\d{1,2}:\d{2}\s*[ap]\.?m\.?)/i);
    const arr = all.match(/arriv(?:es|al)?:?\s+(?:on\s+)?([^,\n]*?\d{1,2})\s+at\s+(\d{1,2}:\d{2}\s*[ap]\.?m\.?)/i);
    const d = dep ? dateNear(dep[1], date) : null;
    if (d) out.push({ kind: "flight", title: `${fl[1].toUpperCase()} ${fl[2].toUpperCase()} → ${fl[3].toUpperCase()}`, date: d, time: dep ? time24(dep[2]) : null, endDate: arr ? dateNear(arr[1], date) : null, endTime: arr ? time24(arr[2]) : null, ref, place: fl[3].toUpperCase(), from: fl[2].toUpperCase(), carrier: clip(from.name, 80) });
  }
  const ci = all.match(/check-?in:?\s+(?:on\s+)?([a-z]{3,9}\.?\s+\d{1,2}(?:,?\s+\d{4})?)(?:[^\n.]*?(\d{1,2}:\d{2}\s*[ap]\.?m\.?))?/i);
  const co = all.match(/check-?out:?\s+(?:on\s+)?([a-z]{3,9}\.?\s+\d{1,2}(?:,?\s+\d{4})?)(?:[^\n.]*?(\d{1,2}:\d{2}\s*[ap]\.?m\.?))?/i);
  if (ci && dateNear(ci[1], date)) {
    const pay = money(all.match(/total:?\s*[$€£]\s?[\d,.]+/i)?.[0]);
    out.push({ kind: "lodging", title: clip(from.name || "Stay", 120), date: dateNear(ci[1], date), time: ci[2] ? time24(ci[2]) : null, endDate: co ? dateNear(co[1], date) : null, endTime: co?.[2] ? time24(co[2]) : null, ref, place: clip(from.name, 120), amount: pay?.amount ?? null, currency: pay?.currency || null });
  }
  return out;
}
