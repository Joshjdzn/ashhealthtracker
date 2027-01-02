/* ──────────────────────────────────────────────────────────────────────────
   Sprint 12: structured information from a scanned or pasted document
   (pure; tested in test/s12extract.test.js). The text comes from on-device
   OCR (js/hq/ocr.js, Tesseract running in this browser) or from text you
   paste or share: nothing here reaches any service.

   What it finds, and how sure it is:
   - the kind of document: receipt, purchase confirmation, travel booking
     (flight, hotel, rail, car), or just a document;
   - receipts: merchant, date, total, tax, currency, line items;
   - purchases: item, merchant, order number, total, delivery date;
   - travel: provider, booking reference, flight numbers, dates and times,
     check-in and check-out, from/to airports.
   Every field says where it came from (the line it was read on) and a
   confidence (high, medium, low). Nothing is guessed silently: a field it
   can't read stays empty, and amounts are never invented. The preview lets
   you correct everything before anything is saved.
   ────────────────────────────────────────────────────────────────────────── */

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const SYM = { "$": "USD", "€": "EUR", "£": "GBP", "¥": "JPY", "₹": "INR", "C$": "CAD", "A$": "AUD" };
const CODES = ["USD", "EUR", "GBP", "CAD", "AUD", "JPY", "CHF", "INR", "NZD", "SEK", "NOK", "DKK", "MXN", "SGD", "HKD"];
const pad = (n) => String(n).padStart(2, "0");
const validDate = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };

/** Clean OCR text: normalise spaces, common OCR slips in numbers (O→0 inside digits, , and . spacing). */
export function cleanText(raw) {
  return String(raw || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00a0\u2007\u202f]/g, " ")
    .replace(/(\d)[oO](?=[\d.,])/g, "$10").replace(/([.,]\d)[oO]\b/g, "$10")
    .replace(/(\d) ([.,]) ?(\d{2})\b/g, "$1$2$3")
    .split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n");
}

/** A money amount in a piece of text → { value (number), currency | null } | null. Understands 1,234.56 and 1.234,56. */
export function parseAmount(s, fallbackCurrency = null) {
  const m = String(s).match(/(C\$|A\$|[$€£¥₹])?\s?(\d{1,3}(?:[,. ]\d{3})*(?:[.,]\d{2})|\d+(?:[.,]\d{2}))\s?(USD|EUR|GBP|CAD|AUD|JPY|CHF|INR|NZD|SEK|NOK|DKK|MXN|SGD|HKD|€)?/);
  if (!m) return null;
  let num = m[2];
  const lastSep = Math.max(num.lastIndexOf("."), num.lastIndexOf(","));
  if (lastSep > -1 && num.length - lastSep === 3) num = num.slice(0, lastSep).replace(/[.,\s]/g, "") + "." + num.slice(lastSep + 1);
  else num = num.replace(/[.,\s]/g, "");
  const value = Number(num);
  if (!Number.isFinite(value)) return null;
  const cur = (m[3] && (SYM[m[3]] || m[3])) || (m[1] && SYM[m[1]]) || fallbackCurrency;
  return { value, currency: cur || null };
}

/** Dates in text → [{ date: "YYYY-MM-DD", index }]. order: "mdy" (US) or "dmy" for ambiguous 03/04/2027. */
export function findDates(text, { order = "mdy", year = null } = {}) {
  const out = [];
  const push = (y, mo, d, index) => { if (y < 100) y += 2000; if (validDate(y, mo, d)) out.push({ date: `${y}-${pad(mo)}-${pad(d)}`, index }); };
  for (const m of text.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)) push(+m[1], +m[2], +m[3], m.index);
  for (const m of text.matchAll(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})\b/g)) {
    const a = +m[1], b = +m[2], y = +m[3];
    if (a > 12) push(y, b, a, m.index); else if (b > 12) push(y, a, b, m.index); else order === "dmy" ? push(y, b, a, m.index) : push(y, a, b, m.index);
  }
  for (const m of text.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?,?\s+(\d{4})?/gi)) push(m[3] ? +m[3] : year ?? new Date().getUTCFullYear(), MONTHS[m[2].toLowerCase()], +m[1], m.index);
  for (const m of text.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})?/gi)) push(m[3] ? +m[3] : year ?? new Date().getUTCFullYear(), MONTHS[m[1].toLowerCase()], +m[2], m.index);
  const seen = new Set();
  return out.sort((a, b) => a.index - b.index).filter((d) => (seen.has(`${d.date}@${d.index}`) ? false : seen.add(`${d.date}@${d.index}`)));
}
const TIME_RE = /\b([01]?\d|2[0-3])[:.h]([0-5]\d)\s?(am|pm)?\b|\b(1[0-2]|0?[1-9])\s?(am|pm)\b/gi;
function findTimes(text) {
  const out = [];
  for (const m of text.matchAll(TIME_RE)) {
    let h, mi, ap;
    if (m[1] !== undefined) { h = +m[1]; mi = +m[2]; ap = m[3]; } else { h = +m[4]; mi = 0; ap = m[5]; }
    if (ap) { ap = ap.toLowerCase(); if (ap === "pm" && h < 12) h += 12; if (ap === "am" && h === 12) h = 0; }
    out.push({ time: `${pad(h)}:${pad(mi)}`, index: m.index });
  }
  return out;
}

const lineOf = (text, index) => { const start = text.lastIndexOf("\n", index) + 1, end = text.indexOf("\n", index); return text.slice(start, end < 0 ? undefined : end); };
const field = (value, from, confidence) => (value === null || value === undefined || value === "" ? null : { value, from: String(from || "").slice(0, 160), confidence });

/** What kind of document this is. → { type, score, why } */
export function classify(text) {
  const t = text.toLowerCase();
  const score = {
    travel: (/\b(flight|boarding|departure|arrival|gate|seat|itinerary|check-in|check in|check-out|hotel|reservation|booking reference|record locator|pnr|airline|train|rail|coach|car hire|rental car)\b/g.exec(t) ? 2 : 0) + (t.match(/\b(flight|boarding|departs?|arrives?|check-in|check-out|nights?|pnr|record locator)\b/g) || []).length,
    purchase: (/\b(order (number|no|#)|order confirmation|your order|shipped|delivery|tracking|dispatched|estimated delivery)\b/.test(t) ? 3 : 0) + (t.match(/\b(order|shipping|delivered|qty|subtotal)\b/g) || []).length,
    receipt: (/\b(receipt|total|subtotal|change due|cash|card|visa|mastercard|amex|tip|gratuity|vat|tax|thank you for (your visit|shopping))\b/.test(t) ? 2 : 0) + (t.match(/\b(total|subtotal|tax|vat|cash|change|tip)\b/g) || []).length,
  };
  const best = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  if (best[1] < 2) return { type: "document", score: best[1], why: "Nothing typical of a receipt, order or booking" };
  return { type: best[0], score: best[1], why: { travel: "Booking words (flight, check-in, reference…)", purchase: "Order words (order number, shipping, delivery…)", receipt: "Receipt words (total, tax, card…)" }[best[0]] };
}

/** The business name: the first line that reads like a name (not a number, address, phone or web line). */
function merchantOf(lines) {
  for (const l of lines.slice(0, 6)) {
    if (l.length < 2 || l.length > 48) continue;
    if (/\d{3,}|www\.|https?:|@|\b(tel|phone|receipt|invoice|order|orders|date|street|ave|avenue|road|suite|shipping|shipped|delivery|free|subtotal|total|qty|nights?|thank|thanks|your|confirmation|reservation|booking)\b|^\W+$|\bst\.|\brd\.|!$/i.test(l)) continue;
    if (!/[A-Za-z]{2,}/.test(l)) continue;
    return l.replace(/[*#=_~]+/g, "").trim();
  }
  return null;
}

/**
 * Everything it can read from a document's text. opts: { currency (the owner's), order: "mdy" | "dmy", today }.
 * → { type, why, fields: { name: { value, from, confidence } | null }, items: [{ label, amount }], text }
 */
export function extract(raw, { currency = "USD", order = "mdy", today = null, type = null } = {}) {
  const text = cleanText(raw);
  const lines = text.split("\n");
  const c = classify(text);
  const kind = type || c.type;
  const year = today ? Number(today.slice(0, 4)) : null;
  const dates = findDates(text, { order, year });
  const f = {};
  // a currency written anywhere (a code wins over a symbol, a symbol over the owner's own)
  const code = CODES.find((k) => new RegExp(`\\b${k}\\b`).test(text));
  const sym = Object.keys(SYM).find((s) => text.includes(s));
  const cur = code || (sym && SYM[sym]) || null;
  f.currency = field(cur || currency, cur ? (code ? `"${code}" in the text` : `"${sym}" in the text`) : "your usual currency", cur ? "high" : "low");
  const money = (re) => { for (const l of lines) { if (!re.test(l)) continue; const a = parseAmount(l.replace(re, " "), cur || currency); if (a) return { ...a, from: l }; } return null; };
  if (kind === "receipt" || kind === "purchase" || kind === "document") {
    const total = money(/\b(grand total|total due|amount due|balance due|total paid|order total|total|to pay|amount paid|summe|gesamt|gesamtbetrag|montant|importe|totale)\b/i);
    f.total = total ? field(total.value, total.from, /grand|due|paid|order total/i.test(total.from) ? "high" : "medium") : null;
    const tax = money(/\b(tax|vat|gst|hst|sales tax)\b/i);
    f.tax = tax && (!total || tax.value < total.value) ? field(tax.value, tax.from, "medium") : null;
    // a purchase email often names the shop only in a phrase ("Thanks for shopping with X"); otherwise the heading line
    const shopAt = text.match(/\b(?:shopping|order(?:ing)?|purchase)\s+(?:at|with|from)\s+([A-Z][\w&'. -]{1,40}?)(?:[.!,\n]|$)/);
    const name = shopAt ? shopAt[1].trim() : merchantOf(lines);
    f.merchant = field(name, shopAt ? shopAt[0] : lines[0], shopAt ? "high" : kind === "purchase" ? "low" : "medium");
    // the date it happened: on a purchase, an order date, never the delivery date
    const orderLine = kind === "purchase" ? text.match(/\b(?:order(?:ed)?\s*(?:date|on|placed)|placed on|date of order)\b[^\n]*/i) : null;
    const d = kind === "purchase" ? (orderLine ? findDates(orderLine[0], { order, year })[0] : null) : dates[0];
    f.date = d ? field(d.date, kind === "purchase" ? orderLine[0] : lineOf(text, d.index), kind === "purchase" || dates.length === 1 ? "high" : "medium") : null;
  }
  if (kind === "purchase") {
    const on = text.match(/\border\s*(?:number|no\.?|#|id)?\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{4,24})/i);
    f.orderId = on ? field(on[1], lineOf(text, on.index), "high") : null;
    const del = text.match(/\b(?:estimated delivery|arriving|delivery by|delivered by|expected)\b[^\n]*/i);
    const dd = del ? findDates(del[0], { order, year })[0] : null;
    f.deliveryDate = dd ? field(dd.date, del[0], "medium") : null;
    const itemLine = lines.find((l) => /^\s*(?:qty|1 x|1x|item)\b/i.test(l)) || lines.find((l, i) => i > 0 && i < 12 && /[a-z]{3,}/i.test(l) && parseAmount(l) && !/total|tax|shipping|subtotal|discount/i.test(l));
    f.item = itemLine ? field(itemLine.replace(/(C\$|A\$|[$€£¥₹])?\s?\d[\d,. ]*\d(\.\d{2})?\s*$/, "").replace(/^(qty:?\s*\d+|1\s?x)\s*/i, "").trim().slice(0, 120) || null, itemLine, "low") : null;
  }
  if (kind === "travel") {
    const ref = text.match(/\b(?:booking|confirmation|reservation|record locator|pnr|reference|conf)\s*(?:reference|code|number|no\.?|#)?\s*[:#]?\s*([A-Z0-9]{5,10})\b/i);
    f.confirmation = ref && /\d|[A-Z]{5,}/.test(ref[1]) ? field(ref[1].toUpperCase(), lineOf(text, ref.index), "high") : null;
    const flights = [...text.matchAll(/\b(?:flight\s*(?:no\.?|number)?\s*:?\s*)?\b([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?(\d{2,4})\b/g)].filter((m) => /flight|depart|arriv|gate|seat|\b[A-Z]{3}\b\s*[-–→>]\s*[A-Z]{3}\b/i.test(lineOf(text, m.index)) || /flight/i.test(text.slice(Math.max(0, m.index - 20), m.index)));
    f.flights = flights.length ? field([...new Set(flights.map((m) => `${m[1]} ${m[2]}`))].slice(0, 6), lineOf(text, flights[0].index), "medium") : null;
    const route = text.match(/\b([A-Z]{3})\s*(?:[-–→>]|to)\s*([A-Z]{3})\b/);
    f.route = route ? field(`${route[1]} → ${route[2]}`, lineOf(text, route.index), "medium") : null;
    const ci = text.match(/\bcheck[- ]?in\b[^\n]*/i), co = text.match(/\bcheck[- ]?out\b[^\n]*/i);
    const ciD = ci ? findDates(ci[0], { order, year })[0] : null, coD = co ? findDates(co[0], { order, year })[0] : null;
    const times = findTimes(text);
    f.start = ciD ? field(ciD.date, ci[0], "high") : dates[0] ? field(dates[0].date, lineOf(text, dates[0].index), dates.length === 1 ? "medium" : "low") : null;
    f.end = coD ? field(coD.date, co[0], "high") : dates.length > 1 ? field(dates.at(-1).date, lineOf(text, dates.at(-1).index), "low") : null;
    f.time = times[0] ? field(times[0].time, lineOf(text, times[0].index), "low") : null;
    f.provider = field(merchantOf(lines), lines[0], "low");
    f.travelType = field(/\b(hotel|check-in|nights?|room)\b/i.test(text) ? "hotel" : /\b(train|rail)\b/i.test(text) ? "train" : /\b(car hire|rental car|pick-?up)\b/i.test(text) ? "car" : /\bflight|boarding|gate\b/i.test(text) ? "flight" : "other", "the words used", "medium");
    const total = money(/\b(total|amount paid|total price|grand total)\b/i);
    f.total = total ? field(total.value, total.from, "medium") : null;
  }
  // line items on receipts: a description followed by a price, not a total/tax line
  const items = kind === "receipt" ? lines.map((l) => { const m = l.match(/^(.*?[A-Za-z]{2,}.*?)\s+(C\$|A\$|[$€£¥₹])?\s?(\d{1,4}[.,]\d{2})\s*[A-Z]?$/); if (!m || /total|tax|vat|change|cash|card|visa|balance|tip|subtotal|due/i.test(m[1])) return null; return { label: m[1].replace(/^\d+\s?x\s?/i, "").trim().slice(0, 80), amount: parseAmount(m[3]).value }; }).filter(Boolean).slice(0, 40) : [];
  // a cross-check: line items that add up to the total raise its confidence; ones that don't lower it
  if (f.total && items.length >= 2) {
    const sum = Math.round(items.reduce((a, x) => a + x.amount, 0) * 100) / 100;
    const withTax = f.tax ? Math.round((sum + f.tax.value) * 100) / 100 : sum;
    if (Math.abs(withTax - f.total.value) < 0.011 || Math.abs(sum - f.total.value) < 0.011) f.total.confidence = "high";
    else f.total.note = `Line items add up to ${withTax.toFixed(2)}; check the total`;
  }
  return { type: kind, detected: c.type, why: c.why, fields: Object.fromEntries(Object.entries(f).filter(([, v]) => v)), items, text };
}

/**
 * The record a reviewed extraction becomes (the caller saves it with saveRecord). kind: "txn" | "purchase" |
 * "reservation" | "capture". Amounts stay as read (never rounded or guessed); an expense is stored negative.
 */
export function toRecord(kind, fields, { tripId = null, note = "" } = {}) {
  const v = (k) => fields[k]?.value ?? fields[k] ?? null;
  const src = note ? { note: String(note).slice(0, 400) } : {};
  if (kind === "txn") return { kind: "expense", date: v("date"), amount: v("total") != null ? -Math.abs(Number(v("total"))) : null, merchant: v("merchant") || undefined, ...src };
  if (kind === "purchase") return { item: v("item") || v("merchant") || "Purchase", merchant: v("merchant") || undefined, date: v("date") || undefined, amount: v("total") ?? undefined, currency: v("currency") || undefined, orderId: v("orderId") || undefined, status: "ordered", ...(v("deliveryDate") ? { notes: `Expected ${v("deliveryDate")}` } : {}) };
  if (kind === "reservation") return { tripId: tripId || undefined, type: ({ hotel: "lodging", flight: "flight", train: "train", car: "car" })[v("travelType")] || "other", name: v("provider") || (Array.isArray(v("flights")) ? v("flights").join(", ") : "Booking"), provider: v("provider") || undefined, confirmation: v("confirmation") || undefined, start: v("start") || undefined, end: v("end") || undefined, status: "booked", estimate: v("total") ?? undefined, currency: v("currency") || undefined };
  return { text: [v("merchant"), v("total") != null ? `${v("currency") || ""} ${v("total")}` : null, v("date")].filter(Boolean).join(" · ") || "Scanned document", status: "inbox" };
}
