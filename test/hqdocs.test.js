// Sprint 03, milestone 7: documents (validated, cleaned, encrypted files), purchases and reservations read
// from email (evidence only, never invented).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { sniff } from "../server/docs.mjs";
import { orderFrom, reservationsFrom, dateNear, time24, trackingLink } from "../js/hq/extract.js";
import { stripPrivate } from "../js/hq/records.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let dir, server, base, store;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-docs-"));
  store = await openStore({ file: join(dir, "data.json") });
  server = await createApp({ store, root, password: "", secret: "d".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { await new Promise((r) => server.close(r)); await store.close(); await rm(dir, { recursive: true, force: true }); });
const H = { "content-type": "application/octet-stream", "x-ash-upload": "1" };
const upload = (bytes, q = "") => fetch(`${base}/api/docs/file?name=scan.pdf${q}`, { method: "POST", headers: H, body: bytes });
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.from("A private insurance card SECRET-POLICY-42\n%%EOF")]);
// a JPEG with an EXIF (APP1) segment holding a "GPS" marker
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10, ...Buffer.from("Exif\0\0GPSLAT12"), 0xff, 0xdb, 0x00, 0x04, 0x00, 0x00, 0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 63, 0, 0x12, 0x34, 0x56, 0xff, 0xd9]);

test("only real PDFs and images are kept; the type comes from the bytes, never the name", async () => {
  assert.equal(sniff(PDF).mime, "application/pdf");
  assert.equal(sniff(Buffer.from("<html><script>alert(1)</script></html>")), null);
  assert.equal(sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')), null);
  assert.equal(sniff(Buffer.from("MZ\x90\x00 executable file")), null);
  for (const bad of [Buffer.from("<html><body>hi</body></html>"), Buffer.from("PK\x03\x04 a zip or office file"), Buffer.alloc(0)]) {
    const r = await upload(bad);
    assert.ok(r.status === 415 || r.status === 400, `refused (${r.status})`);
  }
  assert.equal((await fetch(`${base}/api/docs/file?name=x.pdf`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: PDF })).status, 415, "without the upload header (a cross-site form can't add it), refused");
  const big = await upload(Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(16 * 1024 * 1024)]));
  assert.equal(big.status, 413);
});

test("files are encrypted at rest, checked when read, served as downloads in a sandbox", async () => {
  const r = await upload(PDF);
  assert.equal(r.status, 200);
  const { file } = await r.json();
  assert.equal(file.mime, "application/pdf"); assert.equal(file.name, "scan.pdf");
  // nothing on disk holds the readable contents
  const blobDir = (await readdir(dir)).find((n) => n.endsWith(".blobs"));
  const stored = await readFile(join(dir, blobDir, `${file.id}.bin`));
  assert.ok(!stored.includes(Buffer.from("SECRET-POLICY-42")), "encrypted");
  const got = await fetch(`${base}/api/docs/file/${file.id}`);
  assert.equal(got.status, 200);
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), PDF);
  assert.match(got.headers.get("content-disposition"), /^attachment;/);
  assert.equal(got.headers.get("x-content-type-options"), "nosniff");
  assert.match(got.headers.get("content-security-policy"), /sandbox/);
  assert.equal(got.headers.get("cache-control"), "no-store");
  const inlinePdf = await fetch(`${base}/api/docs/file/${file.id}?inline=1`);
  assert.match(inlinePdf.headers.get("content-disposition"), /^attachment;/, "PDFs never render inline");
  // a JPEG loses its location data
  const j = await (await fetch(`${base}/api/docs/file?name=card.jpg`, { method: "POST", headers: H, body: JPEG })).json();
  const back = Buffer.from(await (await fetch(`${base}/api/docs/file/${j.file.id}?inline=1`)).arrayBuffer());
  assert.ok(!back.includes(Buffer.from("GPSLAT")), "EXIF removed");
  // deleting the document deletes its file
  await fetch(`${base}/api/items/doc/dc_1`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: "dc_1", title: "Insurance card", category: "insurance", file: file.id }) });
  await fetch(`${base}/api/items/doc/dc_1`, { method: "DELETE" });
  assert.equal((await fetch(`${base}/api/docs/file/${file.id}`)).status, 404);
  assert.equal((await fetch(`${base}/api/docs/file/../../etc/passwd`)).status, 404, "only real file ids");
});

test("identity documents need the server's own key, and never leave it", async () => {
  const r = await upload(PDF, "&identity=1");
  assert.equal(r.status, 409, "the session-secret fallback isn't enough for a passport");
  assert.match((await r.json()).error, /TOKEN_KEY/);
  const doc = { library: { docs: [{ id: "a", title: "Passport", identity: true }, { id: "b", title: "Warranty" }] } };
  assert.equal(stripPrivate(doc, {}).library.docs, undefined, "documents are a privacy group of their own");
  assert.deepEqual(stripPrivate(doc, { documents: true }).library.docs.map((d) => d.id), ["b"], "identity documents stay home even when documents may go off-site");
});

test("orders: status only from what an email says, with the phrase as evidence", () => {
  const d = "2026-12-28T10:00:00Z";
  const placed = orderFrom({ subject: "Your Shopwell order #114-2231987 has been placed", text: "Thanks for your order! Order #114-2231987. Noise-cancelling headphones $189.99. Returns accepted within 30 days of delivery.", from: { name: "Shopwell" }, date: d });
  assert.equal(placed.orderId, "114-2231987"); assert.equal(placed.status, "ordered"); assert.equal(placed.amount, 189.99);
  assert.equal(placed.item, "Noise-cancelling headphones"); assert.equal(placed.returnDays, 30); assert.match(placed.evidence, /Thanks for your order/);
  const shipped = orderFrom({ subject: "Shipped: your order #114-2231987", text: "Shipped with UPS. Tracking number 1Z999AA10123456784.", from: { name: "Shopwell" }, date: d });
  assert.equal(shipped.status, "shipped"); assert.equal(shipped.carrier, "UPS"); assert.equal(shipped.tracking, "1Z999AA10123456784");
  assert.equal(trackingLink("UPS", shipped.tracking), "https://www.ups.com/track?tracknum=1Z999AA10123456784");
  assert.equal(trackingLink("UPS", "<script>"), null);
  assert.equal(orderFrom({ subject: "Dinner Saturday?", text: "Are you free?", from: { name: "Sam" }, date: d }), null, "not an order");
  const noStatus = orderFrom({ subject: "Your receipt", text: "Order number A1B2C3D4", from: { name: "Shop" }, date: d });
  assert.equal(noStatus.status, null, "no status phrase: none is invented");
  // a hostile subject is just text
  const t0 = Date.now(); orderFrom({ subject: "order " + "#".repeat(50000), text: "a".repeat(20000), date: d }); assert.ok(Date.now() - t0 < 200);
});

test("reservations: flights and stays with their dates, times and codes, as written", () => {
  const d = "2026-12-28T10:00:00Z";
  const [f] = reservationsFrom({ subject: "Your flight confirmation – SKY7KQ2", text: "Confirmation code: SKY7KQ2\nFlight SB 482 from SFO to LIS\nDeparts Mar 14 at 10:35 AM, arrives Mar 15 at 6:50 AM.", from: { name: "SkyBridge Airlines" }, date: d });
  assert.deepEqual([f.kind, f.title, f.date, f.time, f.endDate, f.endTime, f.ref], ["flight", "SB 482 SFO → LIS", "2027-03-14", "10:35", "2027-03-15", "06:50", "SKY7KQ2"]);
  const [h] = reservationsFrom({ subject: "Reservation confirmed", text: "Confirmation number: CA-55821. Check-in: Mar 15 from 3:00 PM. Check-out: Mar 19 by 11:00 AM. Total: €612.", from: { name: "Casa Alfama Hotel" }, date: d });
  assert.deepEqual([h.kind, h.date, h.time, h.endDate, h.endTime, h.ref, h.amount, h.currency], ["lodging", "2027-03-15", "15:00", "2027-03-19", "11:00", "CA-55821", 612, "EUR"]);
  assert.equal(reservationsFrom({ subject: "Check-in opens soon", text: "Check-in opens 24 hours before departure.", date: d }).length, 0, "no date, no reservation");
  assert.equal(dateNear("Dec 2", "2026-12-28T00:00:00Z"), "2027-12-02", "a past day of the year means next year");
  assert.equal(time24("12:05 am"), "00:05");
});
