// Sprint 12 §3: structured information from scanned or pasted documents (js/hq/docextract.js). The text comes from
// on-device OCR or from what you paste; these tests use realistic synthetic documents. Nothing is guessed: a field
// that can't be read stays empty, and amounts are never invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { extract, parseAmount, findDates, classify, toRecord, cleanText } from "../js/hq/docextract.js";
import { cleanRecord } from "../js/hq/records.js";

const v = (r) => Object.fromEntries(Object.entries(r.fields).map(([k, f]) => [k, f.value]));

test("a café receipt: merchant, date, total, tax and line items that add up", () => {
  const r = extract("BLUE BOTTLE COFFEE\n123 Market St\nSan Francisco CA\n01/15/2027 08:42\nLatte 5.25\nCroissant 4.50\nSubtotal 9.75\nTax 0.85\nTOTAL $10.60\nVISA **** 4242\nThank you for your visit", { today: "2027-01-20" });
  assert.equal(r.type, "receipt");
  assert.deepEqual(v(r), { currency: "USD", total: 10.6, tax: 0.85, merchant: "BLUE BOTTLE COFFEE", date: "2027-01-15" });
  assert.equal(r.fields.total.confidence, "high", "the items plus tax add up to the total");
  assert.deepEqual(r.items, [{ label: "Latte", amount: 5.25 }, { label: "Croissant", amount: 4.5 }]);
});

test("items that don't add up lower the total's standing and say so", () => {
  const r = extract("CORNER SHOP\n2027-01-10\nMilk 1.20\nBread 2.10\nTOTAL 9.99", {});
  assert.match(r.fields.total.note, /add up to 3\.30/);
});

test("European formats: 1.234,56 €, day-first dates when asked", () => {
  assert.deepEqual(parseAmount("Gesamt 1.234,56 €"), { value: 1234.56, currency: "EUR" });
  assert.deepEqual(parseAmount("TOTAL £612.00"), { value: 612, currency: "GBP" });
  assert.deepEqual(findDates("03/04/2027", { order: "dmy" }).map((d) => d.date), ["2027-04-03"]);
  assert.deepEqual(findDates("03/04/2027", { order: "mdy" }).map((d) => d.date), ["2027-03-04"]);
  assert.deepEqual(findDates("13/04/2027").map((d) => d.date), ["2027-04-13"], "13 can only be a day");
  assert.deepEqual(findDates("31/02/2027"), [], "an impossible date is not a date");
  const r = extract("BÄCKEREI MÜLLER\n12.01.2027\nBrötchen 0,90\nKaffee 2,40\nSUMME 3,30 €", { order: "dmy" });
  assert.deepEqual([v(r).total, v(r).currency, v(r).date], [3.3, "EUR", "2027-01-12"]);
});

test("an order confirmation: item, shop, order number and date, with the delivery date kept apart", () => {
  const r = extract("Your order has shipped!\nThanks for shopping with Northwind Audio.\nOrder # 112-3344556-7788990\nOrdered on Jan 18, 2027\nNoise-cancelling headphones $249.99\nShipping FREE\nOrder total: $249.99\nEstimated delivery: Jan 24, 2027", { today: "2027-01-20" });
  assert.equal(r.type, "purchase");
  assert.deepEqual(v(r), { currency: "USD", total: 249.99, merchant: "Northwind Audio", date: "2027-01-18", orderId: "112-3344556-7788990", deliveryDate: "2027-01-24", item: "Noise-cancelling headphones" });
  const noOrderDate = extract("Your order has shipped!\nOrder # A1B2C3D4\nOrder total: $12.00\nEstimated delivery: Jan 24, 2027", { today: "2027-01-20" });
  assert.equal(noOrderDate.fields.date, undefined, "the delivery date is never taken for the order date");
});

test("a flight and a hotel: reference, flights, route, dates; type inferred", () => {
  const f = extract("TAP Air Portugal\nBooking reference: XK7Q2M\nFlight TP 1351 LIS → LHR\nDeparts 12 Feb 2027 09:15\nArrives 12 Feb 2027 11:55\nTotal paid EUR 189.40", { today: "2027-01-20" });
  assert.equal(f.type, "travel");
  assert.deepEqual([v(f).confirmation, v(f).flights, v(f).route, v(f).start, v(f).travelType, v(f).currency, v(f).total], ["XK7Q2M", ["TP 1351"], "LIS → LHR", "2027-02-12", "flight", "EUR", 189.4]);
  const h = extract("Hotel Lumen\nReservation confirmation 48213977\nCheck-in: Mon, Mar 3, 2027 from 3pm\nCheck-out: Thu, Mar 6, 2027 by 11am\n3 nights\nTotal £612.00", { today: "2027-01-20" });
  assert.deepEqual([v(h).provider, v(h).confirmation, v(h).start, v(h).end, v(h).time, v(h).travelType], ["Hotel Lumen", "48213977", "2027-03-03", "2027-03-06", "15:00", "hotel"]);
  assert.equal(h.fields.start.confidence, "high");
});

test("a page that's none of these is a document; nothing is invented", () => {
  const r = extract("Meeting notes\nDiscuss the roadmap with the team", {});
  assert.equal(classify(r.text).type, "document");
  assert.equal(r.fields.total, undefined);
  assert.equal(r.fields.currency.confidence, "low", "the currency is only your usual one, and says so");
});

test("OCR slips are cleaned; choosing another type reads the fields for it", () => {
  assert.equal(cleanText("TOTAL 1O.5O\n\n  Tax   0 . 85 "), "TOTAL 10.50\nTax 0.85");
  const r = extract("ACME\n2027-01-05\nTotal 20.00", { type: "purchase" });
  assert.equal(r.type, "purchase");
  assert.equal(r.detected, "receipt");
});

test("the records a reviewed scan becomes are valid, and an expense is stored negative", () => {
  const f = { merchant: { value: "Blue Bottle" }, date: { value: "2027-01-15" }, total: { value: 10.6 }, currency: { value: "USD" } };
  const txn = cleanRecord("txn", toRecord("txn", f));
  assert.deepEqual([txn.kind, txn.amount, txn.merchant, txn.date], ["expense", -10.6, "Blue Bottle", "2027-01-15"]);
  assert.ok(cleanRecord("purchase", toRecord("purchase", { ...f, item: { value: "Headphones" }, orderId: { value: "112-1" } })));
  const res = cleanRecord("reservation", toRecord("reservation", { provider: { value: "Hotel Lumen" }, confirmation: { value: "48213977" }, start: { value: "2027-03-03" }, end: { value: "2027-03-06" }, travelType: { value: "hotel" } }, { tripId: "tr_abc" }));
  assert.deepEqual([res.type, res.confirmation, res.tripId], ["lodging", "48213977", "tr_abc"], "a hotel is a lodging reservation");
  assert.ok(cleanRecord("capture", toRecord("capture", f)).text.includes("10.6"));
});
