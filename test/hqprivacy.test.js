// Sprint 04, milestone 3: privacy and recovery. Email, drafts and logs encrypted at rest with search
// still working; moving to a dedicated key; noticing a changed key; the documents archive; Ask Ash
// limits, its record of what was sent, and categories enforced on the server. Stand-ins only.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { ownerDay } from "../server/notify.mjs";
import { writeZip, readZip } from "../server/ziparchive.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SECRET = "p".repeat(32), KEY1 = "dedicated-key-one-0123456789abcdef", KEY2 = "a-different-key-9876543210fedcba";
let dir, file;
const opts = (extra = {}) => ({ root, password: "", secret: SECRET, requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, ...extra });
async function boot(extra) {
  const store = await openStore({ file });
  const server = await createApp({ store, ...opts(extra) });
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(`${base}${path}`, { method, headers: body === undefined ? headers : Buffer.isBuffer(body) ? { "content-type": "application/octet-stream", "x-ash-upload": "1", ...headers } : { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body) });
    const buf = Buffer.from(await res.arrayBuffer());
    const text = buf.toString("utf8");
    return { status: res.status, text, buf, headers: res.headers, body: (() => { try { return JSON.parse(text); } catch { return null; } })() };
  };
  const stop = async () => { await new Promise((r) => server.close(r)); await new Promise((r) => setTimeout(r, 400)); await store.close(); };
  return { store, server, call, stop };
}
const rawExt = async () => { await new Promise((r) => setTimeout(r, 450)); return readFile(`${file}.ext.json`, "utf8"); }; // the file store writes ext ~300 ms after a change
const PDF = Buffer.from("%PDF-1.4\n% invented test document\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n");

before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-privacy-")); file = join(dir, "data.json"); });
after(async () => { await rm(dir, { recursive: true, force: true }); });

let conn, docId;
test("email, drafts and receipts are encrypted at rest, and search still finds them", async () => {
  const a = await boot(); // the session-secret key, as before TOKEN_KEY is set
  conn = (await a.call("POST", "/api/connections/synthetic", { preset: "personal" })).body.id;
  await a.call("POST", `/api/connections/${conn}/sync`, { service: "mail" });
  await a.call("PUT", `/api/mail/drafts/${encodeURIComponent(`${conn}:dprivacy1`)}`, { to: "sam.rivera@mail.example", subject: "Lantern festival tickets", text: "Shall I book four?" });
  const raw = await rawExt();
  for (const plain of ["Dinner Saturday", "Can you let me know by Thursday", "sam.rivera", "Lantern festival", "Shall I book four", "North Bank", "renewal-policy.pdf"]) assert.ok(!raw.includes(plain), `“${plain}” must not be readable in the stored data`);
  assert.match(raw, /"__s":"v1\./, "rows are sealed by the vault");
  // search works on keyed tokens: whole words, word starts, people's addresses
  const q = async (s) => (await a.call("GET", `/api/mail/threads?box=all&q=${encodeURIComponent(s)}`)).body.threads.map((t) => t.subject);
  assert.ok((await q("dinner")).includes("Dinner Saturday?"));
  assert.ok((await q("satur")).includes("Dinner Saturday?"), "the start of a word finds it");
  assert.ok((await q("sam.rivera@mail.example")).includes("Dinner Saturday?"), "an address finds it");
  assert.ok((await q("statement ready")).includes("Your statement is ready"), "every word must match");
  assert.deepEqual(await q("zebra"), []);
  const thr = (await a.call("GET", "/api/mail/threads?box=all&limit=1")).body.threads[0];
  assert.ok((await a.call("GET", `/api/mail/thread/${encodeURIComponent(thr.id)}`)).body.messages.length, "a conversation opens normally");
  // a document file, and a calendar subscription address, sealed with the same (older) key
  const up = await fetch(`http://localhost:${a.server.address().port}/api/docs/file?name=warranty.pdf`, { method: "POST", headers: { "content-type": "application/octet-stream", "x-ash-upload": "1" }, body: PDF });
  docId = (await up.json()).file.id;
  const sec = (await a.call("GET", "/api/security")).body;
  assert.equal(sec.key.dedicated, false);
  assert.equal(sec.key.source, "database", "the fallback key comes from a secret stored in the database");
  assert.ok(sec.sealed.includes("mmsg") && sec.sealed.includes("ailog"));
  await a.stop();
});

test("adding TOKEN_KEY moves everything sealed to it, and nothing is lost on the way", async () => {
  const b = await boot({ tokenKey: KEY1 });
  let sec = (await b.call("GET", "/api/security")).body;
  assert.equal(sec.key.dedicated, true);
  assert.equal(sec.key.state, "older", "the canary still opens, with the previous key");
  assert.ok(sec.migration.pending > 0, "tokens, document and mail are still on the previous key");
  // everything still works before the move
  assert.ok((await b.call("GET", "/api/mail/threads?box=all")).body.threads.length > 5);
  const r = await b.call("POST", "/api/security/rekey", {});
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.pending, 0, JSON.stringify(r.body));
  assert.ok(r.body.done.connections >= 1 && r.body.done.documents === 1 && r.body.done.rows.mmsg > 5 && r.body.done.rows.mthr > 3);
  sec = (await b.call("GET", "/api/security")).body;
  assert.equal(sec.key.state, "ok");
  // search uses the new key's tokens; the document opens; the connection still syncs
  assert.ok((await b.call("GET", "/api/mail/threads?box=all&q=dinner")).body.threads.length === 1, "search rebuilt with the new key");
  assert.equal((await b.call("GET", "/api/mail/drafts")).body.drafts[0].subject, "Lantern festival tickets");
  const f = await b.call("GET", `/api/docs/file/${docId}`);
  assert.equal(f.status, 200);
  assert.ok(f.buf.equals(PDF), "the document is byte-for-byte what was uploaded");
  assert.equal((await b.call("POST", `/api/connections/${conn}/sync`, { service: "mail" })).body.ok, true);
  for (const secret of [KEY1, SECRET]) assert.ok(!JSON.stringify(sec).includes(secret), "no key in the status");
  await b.stop();
  // the previous key alone can no longer open what moved: a fresh server without TOKEN_KEY can't read the mail
});

test("a changed or lost TOKEN_KEY is noticed and explained; nothing crashes, and starting fresh deletes nothing", async () => {
  const c = await boot({ tokenKey: KEY2 });
  const sec = (await c.call("GET", "/api/security")).body;
  assert.equal(sec.key.state, "changed");
  const list = await c.call("GET", "/api/mail/threads?box=all");
  assert.equal(list.status, 200, "the Inbox still answers");
  assert.equal(list.body.threads.length, 0, "rows the key can't open are left out, not shown broken");
  const sync = await c.call("POST", `/api/connections/${conn}/sync`, { service: "mail" });
  assert.match(JSON.stringify(sync.body), /Reconnect|can't be opened/);
  assert.equal((await c.call("GET", `/api/docs/file/${docId}`)).status >= 400, true, "the old document can't be opened with a different key");
  assert.equal((await c.call("POST", "/api/security/reset-key", {})).status, 400, "starting fresh needs confirming");
  assert.equal((await c.call("POST", "/api/security/reset-key", { confirm: "start-fresh" })).status, 200);
  assert.equal((await c.call("GET", "/api/security")).body.key.state, "ok");
  assert.equal((await c.store.listBlobs()).length, 1, "the document file is kept, in case the old key turns up");
  await c.stop();
});

test("the documents archive brings files back with their ids; identity documents only when asked", async () => {
  const d = await boot({ tokenKey: KEY1 }); // the key the files were moved to
  const base = `http://localhost:${d.server.address().port}`;
  const upload = async (name, identity = false) => (await (await fetch(`${base}/api/docs/file?name=${name}${identity ? "&identity=1" : ""}`, { method: "POST", headers: { "content-type": "application/octet-stream", "x-ash-upload": "1" }, body: Buffer.concat([PDF, Buffer.from(name)]) })).json()).file;
  const passport = await upload("passport.pdf", true);
  const receipt = await upload("receipt.pdf");
  await d.store.putItem("doc", "doc_r", { id: "doc_r", title: "Laptop receipt", file: receipt.id, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z" });
  const z = await d.call("GET", "/api/docs/archive");
  assert.equal(z.status, 200);
  assert.equal(z.headers.get("content-type"), "application/zip");
  const entries = readZip(z.buf);
  const man = JSON.parse(entries.find((e) => e.name === "ash-documents.json").data);
  assert.ok(!man.files.some((f) => f.identity), "identity documents stay out unless asked");
  assert.equal(man.files.find((f) => f.file === receipt.id).doc.title, "Laptop receipt", "each file is linked to its record");
  const zi = readZip((await d.call("GET", "/api/docs/archive?identity=1")).buf);
  assert.ok(JSON.parse(zi.find((e) => e.name === "ash-documents.json").data).files.some((f) => f.file === passport.id));
  // a new server: the records came back from a backup, the files didn't
  for (const b of await d.store.listBlobs()) await d.store.deleteBlob(b.id);
  assert.equal((await d.call("GET", "/api/docs/missing")).body.missing.length, 1);
  const r = await d.call("POST", "/api/docs/archive", Buffer.from(writeZip(zi))); // the archive downloaded earlier, identity documents included
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.failed.length, 0, JSON.stringify(r.body));
  assert.ok(r.body.restored >= 3, "every file in the archive is back");
  assert.equal((await d.call("GET", "/api/docs/missing")).body.missing.length, 0);
  const back = await d.call("GET", `/api/docs/file/${receipt.id}`);
  assert.ok(back.buf.equals(Buffer.concat([PDF, Buffer.from("receipt.pdf")])), "the same id, the same bytes");
  assert.equal((await d.call("POST", "/api/docs/archive", Buffer.from(writeZip(zi)))).body.present >= 3, true, "restoring twice keeps what's there");
  // a changed file, an archive that isn't one, and unsafe names are refused
  const tampered = zi.map((e) => (e.name.endsWith("receipt.pdf") ? { ...e, data: Buffer.concat([e.data, Buffer.from("x")]) } : e));
  for (const b of await d.store.listBlobs()) await d.store.deleteBlob(b.id);
  const t = await d.call("POST", "/api/docs/archive", Buffer.from(writeZip(tampered)));
  assert.ok(t.body.failed.some((f) => /changed since/.test(f.why)), "a file that changed isn't restored");
  assert.equal((await d.call("POST", "/api/docs/archive", Buffer.from(writeZip([{ name: "notes.txt", data: Buffer.from("hi") }])))).status, 400);
  assert.throws(() => readZip(writeZip([{ name: "../../etc/passwd", data: Buffer.from("x") }])), /unsafe/);
  assert.equal((await d.call("POST", "/api/docs/archive", Buffer.from("not a zip"))).status, 400);
  await d.stop();
});

test("Ask Ash: limits on the server, a sealed record of exactly what was sent, and categories enforced", async () => {
  const seen = [];
  let script = [];
  const fake = () => ({ messages: { create: async (req) => { seen.push(JSON.parse(JSON.stringify(req))); return script.shift() || { stop_reason: "end_turn", content: [{ type: "text", text: "Done." }], usage: { input_tokens: 100, output_tokens: 20 } }; } } });
  const e = await boot({ tokenKey: KEY1, assistantClient: fake });
  const now = new Date().toISOString(), today = now.slice(0, 10);
  await e.store.putItem("task", "t1", { id: "t1", title: "Renew passport", status: "open", due: today, createdAt: now, updatedAt: now });
  await e.store.putItem("txn", "x1", { id: "x1", date: today, amount: -42, merchant: "Pharmacy", kind: "expense", category: "Health", createdAt: now, updatedAt: now });
  await e.store.setMeta("hq", { ai: { on: true, allow: { time: true }, model: "claude-haiku-5-5", limits: { daily: 2, steps: 2, maxTokens: 1000, monthlyTokens: 100000 } } });
  // the model asks for money and email it wasn't allowed: no data comes back, on the server
  script = [
    { stop_reason: "tool_use", content: [{ type: "tool_use", id: "u1", name: "tasks", input: {} }, { type: "tool_use", id: "u2", name: "spending", input: { month: today.slice(0, 7) } }, { type: "tool_use", id: "u3", name: "search_email", input: { query: "bank" } }], usage: { input_tokens: 500, output_tokens: 50 } },
    { stop_reason: "end_turn", content: [{ type: "text", text: "Renew passport is due today." }], usage: { input_tokens: 700, output_tokens: 30 } },
  ];
  const r = await e.call("POST", "/api/ask", { messages: [{ role: "user", text: "What's due, and what did I spend?" }] });
  assert.equal(r.status, 200, r.text);
  assert.equal(seen[0].model, "claude-haiku-5-5", "the chosen model");
  assert.equal(seen[0].max_tokens, 1000, "the answer-length limit");
  assert.ok(!seen[0].tools.some((t) => ["spending", "search_email"].includes(t.name)), "not offered");
  const results = seen[1].messages.at(-1).content;
  assert.match(results.find((x) => x.tool_use_id === "u2").content, /isn't allowed/);
  assert.match(results.find((x) => x.tool_use_id === "u3").content, /isn't allowed/);
  assert.ok(!JSON.stringify(seen).includes("Pharmacy"), "money never reached it");
  assert.deepEqual(r.body.tokens, { input: 1200, output: 80 });
  // the record: the question, each result exactly as sent, the answer, sealed at rest
  const log = (await e.call("GET", "/api/ask/log")).body.entries;
  assert.equal(log[0].question, "What's due, and what did I spend?");
  assert.equal(log[0].calls.find((c) => c.tool === "tasks").result, results.find((x) => x.tool_use_id === "u1").content, "exactly what was returned to Claude");
  assert.match(log[0].answer, /Renew passport/);
  assert.ok(!(await rawExt()).includes("What's due, and what did I spend"), "the record is encrypted at rest");
  // a step limit: two look-ups at most
  script = [1, 2, 3].map((i) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: `s${i}`, name: "tasks", input: {} }], usage: { input_tokens: 10, output_tokens: 5 } }));
  const capped = await e.call("POST", "/api/ask", { messages: [{ role: "user", text: "Loop please" }] });
  assert.match(capped.body.answer, /more steps than the limit/);
  // the daily limit (2 questions) is reached
  const third = await e.call("POST", "/api/ask", { messages: [{ role: "user", text: "One more?" }] });
  assert.equal(third.status, 429);
  assert.match(third.body.error, /Today's limit of 2 questions/);
  const u = (await e.call("GET", "/api/ask/usage")).body;
  assert.equal(u.today.requests, 2);
  assert.ok(u.models.some((m) => m.id === "claude-opus-5-5"));
  // a monthly token limit, and switching the record off
  await e.store.setMeta("hq", { ai: { on: true, allow: { time: true }, log: false, limits: { daily: 50, monthlyTokens: 10000 } } });
  const ownerMonth = (await ownerDay(e.store)).key.slice(0, 7); // the server counts by your day, not the UTC date
  await e.store.setMeta("aiusage", { days: {}, months: { [ownerMonth]: { requests: 9, tokens: 10000 } } });
  assert.match((await e.call("POST", "/api/ask", { messages: [{ role: "user", text: "Hi" }] })).body.error, /month's limit/);
  await e.store.setMeta("aiusage", { days: {}, months: {} });
  const before = (await e.call("GET", "/api/ask/log")).body.entries.length;
  await e.call("POST", "/api/ask", { messages: [{ role: "user", text: "Not recorded" }] });
  assert.equal((await e.call("GET", "/api/ask/log")).body.entries.length, before, "no record when it's switched off");
  assert.equal((await e.call("DELETE", "/api/ask/log")).body.removed, before);
  assert.equal((await e.call("GET", "/api/ask/log")).body.entries.length, 0);
  await e.stop();
});
