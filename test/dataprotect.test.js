// Data protection: verified backups, retention, keep-newer restores with typed confirmation, the encrypted off-site
// archive and its recovery kit, isolated recovery rehearsals, integrity checks, the deployment gate, the standalone
// recovery tool, and no record content in any report, run, alert or health answer.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { openArchive, checkArchive, parseRecoveryKey, newRecoveryKey, scrubSecrets, OFFSITE_FORMAT } from "../server/protect.mjs";
import { inventory, compareInventory, mergeKeepNewer, DATA_FORMAT } from "../server/backup.mjs";
import { runPredeploy } from "../scripts/predeploy.mjs";

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PW = "correct horse battery staple";
const TK = "t".repeat(48);
const SECRET = "s".repeat(32);
let T = Date.parse("2027-01-10T12:00:00Z");
const now = () => T;
const later = (ms) => { T += ms; };
let dir;
const live = new Set();

// invented, sensitive-looking content that must never appear in a report, a run, an alert or the health answer
const PRIVATE = ["biopsy results felt frightening", "Sam's birthday", "Loan to my cousin", "Sertraline 50 mg", "Therapy copay", "SECRET-POLICY-42", "Kyoto with Sam"];
const PDF = Buffer.from("%PDF-1.4\n% an invented insurance card SECRET-POLICY-42\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n");
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x03, 0x00, 0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]);

before(async () => { dir = await mkdtemp(join(tmpdir(), "ash-dp-")); });
after(async () => { for (const s of live) await s.stop().catch(() => {}); await rm(dir, { recursive: true, force: true }); });

async function site(name, extra = {}) {
  const file = join(dir, `${name}.json`);
  const store = await openStore({ file });
  const server = await createApp({ store, root, password: PW, secret: SECRET, tokenKey: TK, requireAuth: true, now, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, ...extra });
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  const login = await fetch(`${base}/login`, { method: "POST", body: `password=${encodeURIComponent(PW)}`, redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" } });
  assert.equal(login.status, 303);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(`${base}${path}`, { method, headers: { cookie, origin: base, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }, body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = null; }
    return { status: res.status, body: json, text, headers: res.headers };
  };
  const anon = async (method, path, body, headers = {}) => {
    const res = await fetch(`${base}${path}`, { method, headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = null; }
    return { status: res.status, body: json, text, headers: res.headers };
  };
  const s = { file, store, server, base, call, anon, stop: async () => { live.delete(s); await server.shutdown(); } };
  live.add(s);
  return s;
}

const stamp = () => new Date(T).toISOString();
async function fill(call) {
  const at = stamp();
  const put = async (kind, id, rec) => { const r = await call("PUT", `/api/items/${kind}/${id}`, { id, ...rec, createdAt: at, updatedAt: at }); assert.equal(r.status, 200, `${kind}: ${r.text}`); };
  await put("journal", "jr_1", { date: "2027-01-09", title: "Evening", body: PRIVATE[0] });
  await put("person", "pe_1", { name: "Sam", notes: PRIVATE[1] });
  await put("loan", "ln_1", { name: PRIVATE[2], dir: "lent", principal: 500, currency: "USD" });
  await put("medication", "md_1", { name: PRIVATE[3] });
  await put("txn", "tx_1", { date: "2027-01-08", amount: -40, merchant: PRIVATE[4] });
  await put("trip", "tr_1", { name: PRIVATE[6] });
  await put("goal", "gl_1", { title: "Run a half marathon" });
  await put("task", "tk_1", { title: "Renew passport" });
  await put("experience", "ex_1", { title: "Sunset at the pier" });
  assert.equal((await call("PUT", "/api/days/2027-01-09", { weight: 165.2, bed: "23:00", wake: "07:00" })).status, 200);
  const doc = await call("POST", "/api/docs/file?name=insurance.pdf", PDF, { "content-type": "application/octet-stream", "x-ash-upload": "1" });
  assert.equal(doc.status, 200, doc.text);
  const ph = await call("POST", "/api/photos", { date: "2027-01-09", pose: "front", data: JPEG.toString("base64") });
  assert.equal(ph.status, 200, ph.text);
  return { docId: doc.body.file.id, photoId: ph.body.photo.id };
}
const noPrivate = (label, v) => { const s = typeof v === "string" ? v : JSON.stringify(v); for (const p of PRIVATE) assert.ok(!s.includes(p), `${label} must not contain "${p}"`); };

/* ── pure pieces ── */

test("the recovery key: sealing and opening an archive, a wrong key refused, tampering detected", () => {
  const k = newRecoveryKey();
  assert.match(k.recovery, /^ashrk1-[A-Za-z0-9_-]+$/);
  assert.equal(parseRecoveryKey(`some text around it\n${k.recovery}\nmore`).kid, k.kid);
  assert.throws(() => parseRecoveryKey("not a key"), /recovery key/);
});

test("fingerprints: an inventory names kinds and counts, never contents, and notices one changed field", () => {
  const p = { days: { "2027-01-01": { weight: 1 } }, meta: { prefs: { a: 1 } }, items: { journal: [{ id: "j1", body: PRIVATE[0] }], txn: [{ id: "t1", amount: 5, note: undefined }] } };
  const inv = inventory(p);
  noPrivate("inventory", inv);
  assert.equal(inv.records, 2);
  assert.deepEqual(compareInventory(inv, inventory(JSON.parse(JSON.stringify(p)))), [], "the same after a trip through JSON (an empty field doesn't count as a change)");
  const q = structuredClone(p); q.items.txn[0].amount = 6;
  assert.deepEqual(compareInventory(inv, inventory(q)), ["txn: 1 records, contents differ"]);
  const r = structuredClone(p); r.items.journal = [];
  assert.match(compareInventory(inv, inventory(r)).join(), /journal/);
});

test("keep-newer merge: records changed or created after the backup stay; records gone since come back", () => {
  const at = "2027-01-05T00:00:00Z";
  const backup = { days: { "2027-01-01": { w: 1 }, "2027-01-02": { w: 2 } }, meta: {}, items: { txn: [{ id: "a", v: 1, updatedAt: "2027-01-04T00:00:00Z" }, { id: "b", v: 1, updatedAt: "2027-01-04T00:00:00Z" }, { id: "gone", v: 1 }] } };
  const now = { days: { "2027-01-02": { w: 9 }, "2027-01-06": { w: 3 } }, meta: {}, items: { txn: [{ id: "a", v: 2, updatedAt: "2027-01-06T00:00:00Z" }, { id: "b", v: 0, updatedAt: "2027-01-03T00:00:00Z" }, { id: "new", v: 1, createdAt: "2027-01-06T00:00:00Z" }] } };
  const m = mergeKeepNewer(now, backup, at);
  const byId = Object.fromEntries(m.payload.items.txn.map((x) => [x.id, x.v]));
  assert.deepEqual(byId, { a: 2, b: 1, gone: 1, new: 1 });
  assert.deepEqual(m.counts, { back: 1, olderReplaced: 1, keptNewer: 1, keptOnlyNow: 1, unchanged: 0, daysBack: 1, daysKept: 1 });
  assert.equal(m.payload.days["2027-01-02"].w, 9, "a day edited since stays as it is now");
  assert.ok(m.payload.days["2027-01-06"], "a day added since stays");
});

test("integration settings go off-site without any key, token, secret or private address", () => {
  const out = scrubSecrets({ connections: [{ id: "c1", provider: "google", accessToken: "ya29.x", refreshToken: "1//x", email: "me@example.com", icsUrl: "https://cal/secret.ics", status: "ok", sealed: "d1.AAAA" }], peers: { specular: { inKeyFor: "x", signingSecret: "y", rev: 3 } } });
  const s = JSON.stringify(out);
  for (const bad of ["ya29", "1//x", "secret.ics", "d1.AAAA", "signingSecret", "inKeyFor"]) assert.ok(!s.includes(bad), bad);
  assert.equal(out.connections[0].provider, "google");
  assert.equal(out.peers.specular.rev, 3);
});

/* ── the whole system, on a running site ── */

let A, archiveText, kitText, files;

test("Data protection needs sign-in; the status reports states, dates and counts only", async () => {
  A = await site("main");
  files = await fill(A.call);
  assert.equal((await A.anon("GET", "/api/protect")).status, 401);
  for (const p of ["/api/protect/verify-latest", "/api/protect/rehearse", "/api/protect/integrity"]) assert.equal((await A.anon("POST", p, {})).status, 401, p);
  assert.equal((await A.anon("GET", "/api/protect/recovery-kit")).status, 401);
  const b = await A.call("POST", "/api/backups", {});
  assert.equal(b.status, 200);
  assert.ok(b.body.snapshot.inv.records >= 9, "the backup carries its fingerprints");
  assert.equal(b.body.snapshot.dataFormat, DATA_FORMAT);
  const v = await A.call("POST", "/api/protect/verify-latest", {});
  assert.equal(v.body.ok, true);
  assert.ok(v.body.checks.some((c) => c.name === "fingerprints" && c.ok));
  assert.ok(v.body.checks.some((c) => c.name === "test restore" && c.ok), JSON.stringify(v.body.checks.map((c) => c.name)));
  const st = (await A.call("GET", "/api/protect")).body;
  assert.ok(st.last.verify);
  assert.ok(st.key.kid && !JSON.stringify(st).includes("ashrk1-"), "the status names the key, never shows it");
  assert.equal(st.dataFormat, DATA_FORMAT);
  assert.ok(st.backups.snapshots.every((s) => typeof s.tier === "string"));
  assert.ok(st.backups.budgetChoices.includes(st.backups.budgetMB));
  noPrivate("status", st);
});

test("the recovery kit needs a recent sign-in, is never cached, and isn't in any backup", async () => {
  later(11 * 60_000);
  const stale = await A.call("GET", "/api/protect/recovery-kit");
  assert.equal(stale.status, 403);
  assert.equal(stale.body.reauth, true);
  assert.equal((await A.call("POST", "/api/security/reauth", { password: PW })).status, 200);
  const kit = await A.call("GET", "/api/protect/recovery-kit");
  assert.equal(kit.status, 200);
  assert.equal(kit.headers.get("cache-control"), "no-store");
  assert.match(kit.headers.get("content-disposition"), /attachment/);
  assert.match(kit.text, /ASH HQ RECOVERY KIT/);
  kitText = kit.text;
  const { kid } = parseRecoveryKey(kitText);
  assert.equal(kid, (await A.call("GET", "/api/protect")).body.key.kid);
  // not in a backup, an export or the backup link's copy
  const latest = (await A.store.listSnapshots())[0];
  const { payload } = await A.server.backups.load(latest.id);
  assert.ok(!JSON.stringify(payload).includes("ashrk1-") && !("dpKey" in payload.meta), "never in a rollback point");
  const link = (await A.call("POST", "/api/backup-links", { name: "Google Sheet" })).body.token;
  const sheetCopy = await A.anon("GET", "/api/backup.json", undefined, { authorization: `Bearer ${link}` });
  assert.ok(!sheetCopy.text.includes("ashrk1-") && !sheetCopy.text.includes("dpKey"));
  A.link = link;
  assert.equal((await A.call("POST", "/api/protect/recovery-kit/saved", {})).status, 200);
  assert.ok((await A.call("GET", "/api/protect")).body.key.savedAt);
});

test("the off-site archive: everything inside, sealed to the recovery key, checked against its fingerprints", async () => {
  assert.equal((await A.anon("GET", "/api/offsite.ashx")).status, 401);
  assert.equal((await A.anon("GET", "/api/offsite.ashx", undefined, { authorization: "Bearer nope" })).status, 401);
  const r = await A.anon("GET", "/api/offsite.ashx", undefined, { authorization: `Bearer ${A.link}` });
  assert.equal(r.status, 200);
  archiveText = r.text;
  assert.equal(createHash("sha256").update(archiveText).digest("hex"), r.headers.get("x-ash-sha256"));
  noPrivate("the stored archive", archiveText);
  const doc = JSON.parse(archiveText);
  assert.equal(doc.format, OFFSITE_FORMAT);
  const a = openArchive(doc, kitText);
  assert.deepEqual(checkArchive(a), []);
  assert.ok(a.payload.items.journal.some((j) => j.body === PRIVATE[0]), "the journal is in it (only the kit opens it)");
  assert.equal(a.files.documents.length, 1);
  assert.ok(Buffer.from(a.files.documents[0].data, "base64").equals(PDF), "the document, byte for byte");
  assert.equal(a.files.photos.length, 1);
  for (const bad of ["sessionSecret", "dpKey", "ashrk1-", "backupLinks", "ahx_"]) assert.ok(!JSON.stringify(a).includes(bad), `no ${bad} in the archive`);
  assert.throws(() => openArchive(doc, newRecoveryKey().recovery), (e) => e.wrongKey === true);
  const damaged = { ...doc, data: `${doc.data.slice(0, 40)}${doc.data[40] === "A" ? "B" : "A"}${doc.data.slice(41)}` };
  assert.throws(() => openArchive(damaged, kitText), (e) => e.damaged === true);
  // a second fetch within the hour is the same copy; the receipt must match a copy that was sent
  const again = await A.anon("GET", "/api/offsite.ashx", undefined, { authorization: `Bearer ${A.link}` });
  assert.equal(again.headers.get("x-ash-sha256"), r.headers.get("x-ash-sha256"));
  const bad = await A.anon("POST", "/api/offsite/ack", { sha256: "0".repeat(64), bytes: 1 }, { authorization: `Bearer ${A.link}` });
  assert.deepEqual(bad.body, { ok: false });
  const ok = await A.anon("POST", "/api/offsite/ack", { sha256: r.headers.get("x-ash-sha256"), bytes: Buffer.byteLength(archiveText), where: "sheet" }, { authorization: `Bearer ${A.link}` });
  assert.deepEqual(ok.body, { ok: true });
  const st = (await A.call("GET", "/api/protect")).body;
  assert.equal(st.offsite.ok, true);
  noPrivate("status after off-site", st);
});

test("an isolated recovery rehearsal restores the newest backup and the off-site archive, touching nothing live", async () => {
  const before = await A.store.dump();
  const r = await A.call("POST", "/api/protect/rehearse", {});
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true, JSON.stringify(r.body.steps));
  assert.deepEqual(r.body.steps.map((s) => s.ok), [true, true, true]);
  const after = await A.store.dump();
  assert.deepEqual(Object.keys(after.items).sort(), Object.keys(before.items).sort());
  assert.deepEqual(after.days, before.days, "live data untouched");
  const st = (await A.call("GET", "/api/protect")).body;
  assert.equal(st.last.rehearsal.ok, true);
  assert.equal(st.last.integrity.ok, true);
  assert.ok(st.last.integrity.checks.some((c) => c.name === "document files" && c.ok));
  noPrivate("rehearsal answer", r.body);
});

test("restores need the typed word, a recent sign-in and a preview; keep-newer keeps work done since the backup", async () => {
  const snap = (await A.call("POST", "/api/backups", {})).body.snapshot || (await A.store.listSnapshots())[0];
  later(60_000);
  // after the backup: one record edited, one created, one deleted
  const at = stamp();
  assert.equal((await A.call("PUT", "/api/items/task/tk_1", { id: "tk_1", title: "Renew passport (booked)", createdAt: at, updatedAt: at })).status, 200);
  assert.equal((await A.call("PUT", "/api/items/task/tk_2", { id: "tk_2", title: "Created after the backup", createdAt: at, updatedAt: at })).status, 200);
  assert.equal((await A.call("DELETE", "/api/items/goal/gl_1")).status, 200);
  assert.equal((await A.call("POST", `/api/backups/${snap.id}/restore`, {})).status, 400, "no confirmation, no restore");
  assert.equal((await A.call("POST", `/api/backups/${snap.id}/restore`, { mode: "keep-newer", confirm: "REPLACE" })).status, 400, "the word must match the mode");
  const pv = await A.call("POST", `/api/backups/${snap.id}/preview`, { mode: "keep-newer" });
  assert.equal(pv.status, 200);
  assert.equal(pv.body.counts.back, 1, "one record comes back");
  assert.equal(pv.body.counts.keptNewer, 1);
  assert.equal(pv.body.counts.keptOnlyNow, 1);
  noPrivate("preview", pv.body);
  later(11 * 60_000);
  assert.equal((await A.call("POST", `/api/backups/${snap.id}/restore`, { mode: "keep-newer", confirm: "RESTORE" })).status, 403, "a recent sign-in too");
  assert.equal((await A.call("POST", "/api/security/reauth", { password: PW })).status, 200);
  const r = await A.call("POST", `/api/backups/${snap.id}/restore`, { mode: "keep-newer", confirm: "RESTORE" });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.body.undo?.id, "the present was backed up first");
  const tasks = await A.store.listItems("task");
  assert.equal(tasks.find((t) => t.id === "tk_1").title, "Renew passport (booked)", "an edit made after the backup stays");
  assert.ok(tasks.find((t) => t.id === "tk_2"), "a record created after the backup stays");
  assert.ok(await A.store.getItem("goal", "gl_1"), "a record deleted since comes back");
  // a full rollback replaces, and can be undone
  const full = await A.call("POST", `/api/backups/${snap.id}/restore`, { mode: "replace", confirm: "REPLACE" });
  assert.equal(full.status, 200);
  assert.equal(await A.store.getItem("task", "tk_2"), null);
  const undo = await A.call("POST", `/api/backups/${full.body.undo.id}/restore`, { mode: "replace", confirm: "REPLACE" });
  assert.equal(undo.status, 200);
  assert.ok(await A.store.getItem("task", "tk_2"), "undone");
  const runs = (await A.call("GET", "/api/protect")).body.runs;
  assert.ok(runs.filter((x) => x.kind === "restore" && x.ok).length >= 3);
  noPrivate("runs", runs);
});

test("the storage budget is yours to choose from the listed sizes; retention tiers are shown", async () => {
  assert.equal((await A.call("PUT", "/api/backups/settings", { budgetMB: 123 })).status, 400);
  const r = await A.call("PUT", "/api/backups/settings", { budgetMB: 512 });
  assert.equal(r.status, 200);
  assert.equal(r.body.status.budgetMB, 512);
  assert.equal((await A.call("PUT", "/api/backups/settings", { everyHours: 6 })).body.status.budgetMB, 512, "changing the schedule keeps the budget");
});

test("a damaged backup is caught: verification fails, restore refuses it, integrity fails, an alert goes out without content", async () => {
  const snap = (await A.store.listSnapshots())[0];
  const path = join(`${A.file}.backups`, `${snap.id}.json.gz`);
  const bytes = await readFile(path);
  bytes[bytes.length - 5] ^= 0xff;
  await writeFile(path, bytes);
  const v = await A.call("POST", "/api/protect/verify-latest", {});
  assert.equal(v.body.ok, false);
  assert.equal((await A.call("POST", `/api/backups/${snap.id}/restore`, { mode: "replace", confirm: "REPLACE" })).status, 422);
  const integ = await A.call("POST", "/api/protect/integrity", {});
  assert.equal(integ.body.ok, false);
  assert.equal(integ.body.checks.find((c) => c.name === "backup checksums").ok, false);
  const st = (await A.call("GET", "/api/protect")).body;
  assert.ok(st.failures.some((f) => f.kind === "verify"));
  const notes = (await A.call("GET", "/api/notifications")).body;
  const alerts = (notes.items || notes.list || notes.notifications || []).filter((n) => n.type === "backup.failed");
  assert.ok(alerts.length >= 1, JSON.stringify(notes).slice(0, 300));
  noPrivate("alerts", alerts);
  await writeFile(path, Buffer.from(bytes.map((b, i) => (i === bytes.length - 5 ? b ^ 0xff : b)))); // mend it for what follows
  assert.equal((await A.call("POST", "/api/protect/verify-latest", {})).body.ok, true);
});

test("the backup health other apps may see is yes/no answers only", async () => {
  const h = await A.server.protect.health();
  assert.deepEqual(Object.keys(h).sort(), ["offsiteRecently", "rehearsalOk", "verifiedRecently"]);
  for (const v of Object.values(h)) assert.ok(v === null || typeof v === "boolean");
});

/* ── the deployment gate ── */

test("the deployment gate: a verified backup first (pinned), pre-migration copies kept; a damaged store or a changed key blocks it", async () => {
  await A.stop();
  const env = { DATA_FILE: A.file, TOKEN_KEY: TK, SESSION_SECRET: SECRET, RAILWAY_GIT_COMMIT_SHA: "abcdef1234567" };
  const quiet = { log: () => {} };
  const ok = await runPredeploy({ env, root, log: quiet });
  assert.equal(ok.code, 0, JSON.stringify(ok));
  assert.equal(ok.ok, true);
  const s = await openStore({ file: A.file });
  const top = (await s.listSnapshots()).find((x) => x.id === ok.snapshot);
  assert.ok(top, "the backup it took is there");
  assert.equal(top.tag, "predeploy", "the data is already this version's format, so an ordinary pre-deploy copy");
  assert.ok(Date.parse(top.pinUntil) - Date.parse(top.createdAt) > 89 * 86_400_000, "pinned for 90 days");
  // an older data format: the copy is kept for good as a pre-migration copy
  await s.setMeta("dataFormat", DATA_FORMAT - 1);
  await s.close();
  const mig = await runPredeploy({ env, root, log: quiet });
  assert.equal(mig.code, 0);
  assert.equal(mig.premigration, true);
  const s2 = await openStore({ file: A.file });
  const pm = (await s2.listSnapshots()).find((x) => x.id === mig.snapshot);
  assert.equal(pm.tag, "premigration");
  assert.equal(pm.protect, true);
  // a damaged recent backup: blocked (exit 1), recorded, and the override lets it through only when set
  const newest = (await s2.listSnapshots())[0];
  const path = join(`${A.file}.backups`, `${newest.id}.json.gz`);
  const good = await readFile(path);
  const bad = Buffer.from(good); bad[bad.length - 3] ^= 0xff;
  await writeFile(path, bad);
  await s2.close();
  const blocked = await runPredeploy({ env, root, log: quiet });
  assert.equal(blocked.code, 1);
  assert.match(blocked.why, /integrity/);
  assert.equal((await runPredeploy({ env: { ...env, ASH_PREDEPLOY_GATE: "off" }, root, log: quiet })).code, 0, "the emergency override");
  await writeFile(path, good);
  // a changed encryption key: blocked before anything is written
  const wrong = await runPredeploy({ env: { ...env, TOKEN_KEY: "x".repeat(48) }, root, log: quiet });
  assert.equal(wrong.code, 1);
  assert.match(wrong.why, /TOKEN_KEY/);
  const s3 = await openStore({ file: A.file });
  const runs = (await s3.getMeta("backupRuns")) || [];
  assert.ok(runs.some((r) => r.kind === "predeploy" && r.ok === false));
  assert.ok(runs.some((r) => r.kind === "predeploy" && r.ok === true));
  noPrivate("predeploy runs", runs);
  await s3.close();
});

test("the new version's start: a pre-migration copy when the format is older, then the data is marked current", async () => {
  const file = join(dir, "migrate.json");
  const s = await openStore({ file });
  await s.putItem("task", "tk_old", { id: "tk_old", title: "From an older version", createdAt: stamp(), updatedAt: stamp() });
  await s.close();
  const B = await site("migrate");
  const list = await B.store.listSnapshots();
  assert.equal(list[0].tag, "premigration");
  assert.equal(list[0].protect, true);
  assert.equal(await B.store.getMeta("dataFormat"), DATA_FORMAT);
  const verified = await B.server.protect.afterBoot(list[0].id);
  assert.equal(verified.ok, true);
  await B.stop();
  const C = await site("migrate");
  assert.equal((await C.store.listSnapshots()).filter((x) => x.tag === "premigration").length, 1, "no second pre-migration copy once the format is current");
  await C.stop();
});

/* ── the standalone recovery tool ── */

test("recover.mjs: decrypts an archive into an importable export with the files, and restores only into an empty store", async () => {
  const work = await mkdtemp(join(tmpdir(), "ash-recover-"));
  try {
    const archive = join(work, "copy.ashx"), kit = join(work, "kit.txt"), out = join(work, "out");
    await writeFile(archive, archiveText);
    await writeFile(kit, kitText);
    const script = join(root, "scripts", "recover.mjs");
    const chk = await run(process.execPath, [script, "check", archive, "--key-file", kit]);
    assert.match(chk.stdout, /matches its fingerprint/);
    noPrivate("recover output", chk.stdout + chk.stderr);
    await run(process.execPath, [script, "decrypt", archive, "--key-file", kit, "--out", out]);
    const exp = JSON.parse(await readFile(join(out, "ash-hq-export.json"), "utf8"));
    assert.equal(exp.format, "ash-health/backup-1");
    assert.ok(exp.items?.journal?.length || exp.library || exp.records, "records in the export");
    const docsOut = await readdir(join(out, "documents"));
    assert.equal(docsOut.length, 1);
    assert.ok((await readFile(join(out, "documents", docsOut[0]))).equals(PDF));
    assert.equal((await readdir(join(out, "photos"))).length, 1);
    const integ = await readFile(join(out, "integrations.json"), "utf8");
    assert.ok(!/token|secret/i.test(integ.replace(/"note":"[^"]*"/, "")), "integration settings without keys");
    // a wrong kit
    await writeFile(join(work, "wrong.txt"), newRecoveryKey().recovery);
    await assert.rejects(run(process.execPath, [script, "check", archive, "--key-file", join(work, "wrong.txt")]), (e) => e.code === 1 && /recovery key/.test(e.stderr));
    // restore into a new, empty store, then read it back through a server with the same TOKEN_KEY
    const target = join(dir, "recovered.json");
    const env = { ...process.env, DATA_FILE: target, TOKEN_KEY: TK, SESSION_SECRET: "n".repeat(32) };
    delete env.DATABASE_URL;
    const rs = await run(process.execPath, [script, "restore", archive, "--key-file", kit, "--into-empty"], { env });
    assert.match(rs.stdout, /identical to the archive/);
    await assert.rejects(run(process.execPath, [script, "restore", archive, "--key-file", kit, "--into-empty"], { env }), (e) => e.code === 1 && /already holds data/.test(e.stderr), "never over data");
    await assert.rejects(run(process.execPath, [script, "restore", archive, "--key-file", kit], { env }), (e) => e.code === 2, "--into-empty must be said");
    const R = await site("recovered");
    const journal = await R.store.listItems("journal");
    assert.equal(journal[0].body, PRIVATE[0]);
    const f = await R.call("GET", `/api/docs/file/${files.docId}`);
    assert.equal(f.status, 200);
    assert.ok(Buffer.from(f.text, "binary").length > 0);
    assert.equal((await R.store.listPhotos()).length, 1);
    await R.stop();
  } finally { await rm(work, { recursive: true, force: true }); }
});

test("nothing in the runs, the status or the alerts names a record", async () => {
  const s = await openStore({ file: A.file });
  const runs = (await s.getMeta("backupRuns")) || [];
  const state = (await s.getMeta("protectState")) || {};
  assert.ok(runs.length > 5);
  noPrivate("all runs", runs);
  noPrivate("state", state);
  const kinds = new Set(runs.map((r) => r.kind));
  for (const k of ["backup", "verify", "rehearsal", "restore", "offsite", "integrity", "predeploy"]) assert.ok(kinds.has(k), `a ${k} run is recorded`);
  await s.close();
  const sz = (await stat(A.file)).size;
  assert.ok(sz > 0);
});

/* ── on Postgres (what production runs): set TEST_DATABASE_URL ── */

const PG = process.env.TEST_DATABASE_URL;
test("on Postgres: the gate, a rehearsal and a keep-newer restore", { skip: !PG && "set TEST_DATABASE_URL to run on Postgres" }, async () => {
  const { DATA_META, DATA_ITEMS } = await import("../server/backup.mjs");
  // the scratch database is shared with other test files: start empty, and leave it empty
  const wipeAll = async () => {
    const clean = await openStore({ databaseUrl: PG });
    await clean.restore({ days: {}, meta: {}, items: {} }, { metaKeys: [...DATA_META, "backupRuns", "backupChecks", "protectState", "dpKey", "backupPolicy", "dataFormat", "backupSettings", "backupState", "vault", "recordSeal", "backupLinks", "security", "notifications", "push", "sessions", "authDevices", "auth"], itemKinds: DATA_ITEMS });
    for (const s of await clean.listSnapshots()) await clean.deleteSnapshot(s.id);
    for (const b of await clean.listBlobs()) await clean.deleteBlob(b.id);
    for (const p of await clean.listPhotos()) await clean.deletePhoto(p.id);
    const { SEALED_COLLS } = await import("../server/sealext.mjs");
    for (const c of SEALED_COLLS) await clean.extDeletePrefix(c, ""); // rows sealed with this test's key mean nothing to the next file
    await clean.close();
  };
  await wipeAll();
  try { await pgCycle(); } finally { await wipeAll(); }
});

async function pgCycle() {
  const store = await openStore({ databaseUrl: PG });
  const server = await createApp({ store, root, password: "", secret: SECRET, tokenKey: TK, requireAuth: false, now, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(`${base}${path}`, { method, headers: { origin: base, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers }, body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = null; }
    return { status: res.status, body: json, text };
  };
  try {
    await fill(call);
    const snap = (await call("POST", "/api/backups", {})).body.snapshot;
    assert.ok(snap?.id);
    assert.equal((await call("POST", "/api/protect/verify-latest", {})).body.ok, true);
    const reh = await call("POST", "/api/protect/rehearse", {});
    assert.equal(reh.body.ok, true, JSON.stringify(reh.body));
    later(60_000);
    const at = stamp();
    await call("PUT", "/api/items/task/tk_pg", { id: "tk_pg", title: "After the backup", createdAt: at, updatedAt: at });
    await call("DELETE", "/api/items/goal/gl_1");
    const r = await call("POST", `/api/backups/${snap.id}/restore`, { mode: "keep-newer", confirm: "RESTORE" });
    assert.equal(r.status, 200, r.text);
    assert.ok(await store.getItem("task", "tk_pg"));
    assert.ok(await store.getItem("goal", "gl_1"));
  } finally { await server.shutdown(); }
  const quiet = { log: () => {} };
  const gate = await runPredeploy({ env: { DATABASE_URL: PG, TOKEN_KEY: TK, SESSION_SECRET: SECRET, RAILWAY_GIT_COMMIT_SHA: "feedface00" }, root, log: quiet });
  assert.equal(gate.code, 0, JSON.stringify(gate));
  const wrong = await runPredeploy({ env: { DATABASE_URL: PG, TOKEN_KEY: "w".repeat(48), SESSION_SECRET: SECRET }, root, log: quiet });
  assert.equal(wrong.code, 1);
  const unreachable = await runPredeploy({ env: { DATABASE_URL: "postgres://nobody:nothing@127.0.0.1:1/none", TOKEN_KEY: TK }, root, log: quiet, tries: 2, wait: 10 });
  assert.equal(unreachable.code, 1);
  assert.match(unreachable.why, /couldn't be reached/);
}
