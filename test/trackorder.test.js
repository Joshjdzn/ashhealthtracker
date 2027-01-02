// "Track this order" on order emails: most shops send HTML-only mail, so the order check used to read only Gmail's
// 300-character preview, and its phrases missed common wording. All emails here are invented.
import test from "node:test";
import assert from "node:assert/strict";
import { htmlToText } from "../js/hq/sanitize.js";
import { orderFrom } from "../js/hq/extract.js";
import { createMailStore } from "../server/mailstore.mjs";

const d = "2026-12-20T10:00:00Z";
const shop = { name: "Northwind Outfitters", email: "orders@northwind.example" };

test("htmlToText keeps the words and drops what isn't text", () => {
  const t = htmlToText(`<html><head><title>x</title><style>p{color:red}</style></head><body>
    <table><tr><td>Order&nbsp;#</td><td>NW-884213</td></tr></table><p>Thank you for your order!</p>
    <!-- tracking pixel --><script>alert("no")</script><div>Don&rsquo;t reply &amp; 5 &lt; 6</div><br>Bye</body></html>`);
  assert.match(t, /Order # NW-884213/);
  assert.match(t, /Thank you for your order!/);
  assert.match(t, /Don’t reply & 5 < 6/);
  assert.doesNotMatch(t, /alert|color:red|tracking pixel|<\/?[a-z]/i);
  assert.doesNotMatch(t, /^x$/m, "the head and its title are dropped");
  assert.equal(htmlToText("a < b and c > d"), "a < b and c > d", "a bare < in text stays");
  assert.equal(htmlToText(""), "");
  assert.ok(htmlToText("<p>" + "word ".repeat(30000) + "</p>", { maxLength: 1000 }).length <= 1000, "bounded");
});

test("htmlToText stays fast on hostile markup", () => {
  const t0 = Date.now();
  for (const s of ["<style>".repeat(60000), "<a ".repeat(120000), "<!--".repeat(90000), "<".repeat(300000) + ">", "<p x='".repeat(50000)]) htmlToText(s);
  assert.ok(Date.now() - t0 < 1500, `took ${Date.now() - t0} ms`);
});

test("common order wording is recognised", () => {
  const cases = [
    ["Thank you for your order", "Order ID: NW-884213. Total $64.20", "ordered", "NW-884213"],
    ["Your order is on the way", "Order #10442 ships with USPS.", "shipped", "10442"],
    ["Delivered: Ceramic pour-over set", "Your package was left at your front door.", "delivered", null],
    ["Your order has been shipped", "Order number: 7781-2290. Tracking number 1Z999AA10123456784 with UPS.", "shipped", "7781-2290"],
    ["Your receipt from Northwind", "Receipt #2231-9981. Amount paid $12.00", "ordered", null],
    ["Order confirmed", "We received your order 5582913.", "ordered", "5582913"],
    ["Your order was cancelled", "Order #55120 was cancelled at your request.", "cancelled", "55120"],
  ];
  for (const [subject, text, status, id] of cases) {
    const o = orderFrom({ subject, text, from: shop, date: d });
    assert.ok(o, subject);
    assert.equal(o.status, status, subject);
    assert.equal(o.orderId, id, subject);
    assert.equal(o.merchant, "Northwind Outfitters");
  }
});

test("a promise about later is not the order's status, and the subject leads", () => {
  const o = orderFrom({ subject: "Thanks for your order!", text: "Order #A11-20931. Once your order has shipped we'll send tracking. When it's delivered, enjoy.", from: shop, date: d });
  assert.equal(o.status, "ordered");
  const s = orderFrom({ subject: "Your order #A11-20931", text: "Good news: your order has shipped with FedEx.", from: shop, date: d });
  assert.equal(s.status, "shipped", "the body decides when the subject doesn't say");
});

test("friends and ordinary mail are not orders", () => {
  for (const [subject, text] of [
    ["On my way!", "I'm on the way, see you soon"],
    ["Weekend plans", "Thanks for your order of pizza last time lol"],
    ["Arriving tomorrow", "See you at the airport"],
    ["Dinner Saturday?", "Are you free?"],
  ]) assert.equal(orderFrom({ subject, text, from: { name: "Sam" }, date: d }), null, subject);
  assert.equal(orderFrom({ subject: "Your Northwind order", text: "Order number below. Thanks!", from: shop, date: d })?.orderId ?? null, null, "a word is not an order number");
});

test("an HTML-only shop email is read in full when its thread opens", async () => {
  const html = `<html><body><div style="display:none">Preview text that says nothing</div><table><tr><td>
    <h1>Thank you for your order</h1><p>Order number: <b>NW-778812</b></p><p>Trail mug, 12 oz $18.00</p></td></tr></table></body></html>`;
  const msgs = [{ id: "a:m1", acct: "a", threadId: "a:t1", subject: "Your Northwind purchase", snippet: "Preview text that says nothing", text: "", html, from: shop, date: d }];
  const store = {
    extGet: async (coll, id) => (coll === "mthr" && id === "a:t1" ? { data: { id: "a:t1", subject: "Your Northwind purchase", cats: ["receipts"] } } : null),
    extList: async () => ({ rows: msgs.map((data) => ({ data })) }),
  };
  const mail = createMailStore({ store, accounts: async () => [] });
  const t = await mail.thread("a:t1");
  const m = t.messages[0];
  assert.equal(m.html, undefined, "the raw HTML still never leaves the server");
  assert.match(m.text, /Order number: NW-778812/);
  assert.match(m.body, /Thank you for your order/, "the safe body is unchanged");
  const o = orderFrom({ subject: m.subject, text: m.text, from: m.from, date: m.date });
  assert.equal(o.status, "ordered");
  assert.equal(o.orderId, "NW-778812");
  // before: only the preview was read, and it says nothing
  assert.equal(orderFrom({ subject: m.subject, text: m.snippet, from: m.from, date: m.date }), null);
  // a message that has its own plain text keeps it
  msgs[0] = { ...msgs[0], text: "Plain copy. Order #1234567" };
  assert.equal((await mail.thread("a:t1")).messages[0].text, "Plain copy. Order #1234567");
});

test("order and receipt emails offer tracking even when nothing is recognised (but not money mail)", async () => {
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(new URL("../js/hq/docsview.js", import.meta.url), "utf8");
  assert.match(src, /includes\("receipts"\) && !\(t\.cats \|\| \[\]\)\.includes\("finance"\)/);
  assert.match(src, /Track as an order/);
  assert.match(src, /choose “Track this order” at the top of the email/, "the Purchases page says where the button is");
});
