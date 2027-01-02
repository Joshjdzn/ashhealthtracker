// Sprint 06: encrypting records at rest, and backup security. A realistic made-up database is encrypted,
// interrupted, resumed, re-run, opened with the wrong key, decrypted again; backups are sealed, checked,
// damaged on purpose, verified by a test restore; sealed exports go out and come back. Nothing real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { canonical } from "../server/sealrec.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// these test the switch itself, so they don't apply when the whole suite runs with it forced on (ASH_TEST_SEAL_RECORDS=1)
const t = process.env.ASH_TEST_SEAL_RECORDS === "1" ? test.skip : test;
const KEY = "k".repeat(48);
const SENTINELS = ["diary-sentinel-words", "Sentinel Merchant LLC", "sentinel-trip-notes", "Sentinel Person", "sentinel goal title", "183.7"];

function jpeg() {
  const seg = (m, body) => { const b = Buffer.from(body); const h = Buffer.from([0xff, m, 0, 0]); h.writeUInt16BE(b.length + 2, 2); return Buffer.concat([h, b]); };
  return Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, "JFIF\0\x01\x01\0\0\x01\0\x01\0\0"), seg(0xdb, Buffer.alloc(65, 1)), seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56]), Buffer.from([0xff, 0xd9])]);
}

async function world({ tokenKey = KEY, dir } = {}) {
  dir ||= await mkdtemp(join(tmpdir(), "ash-s6r-"));
  const store = await openStore({ file: join(dir, "db.json") });
  const app = await createApp({ store, root, password: "", secret: "s".repeat(40), tokenKey, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false });
  await new Promise((r) => app.listen(0, r));
  const base = `http://127.0.0.1:${app.address().port}`;
  const call = async (method, path, body) => { const r = await fetch(base + path, { method, headers: body !== undefined ? { "content-type": "application/json" } : {}, body: body !== undefined ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null), res: r }; };
  return { dir, store, app, base, call, close: async () => { app.close(); await store.close(); } };
}
/** A few months of made-up life: days (logged and Apple), records of many kinds, a photo, goals. */
async function seed(w) {
  for (let i = 0; i < 40; i++) {
    const d = new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10);
    await w.call("PUT", `/api/days/${d}`, { kcal: 1900 + i, protein: 140, weight: i === 7 ? 183.7 : 180 + i / 10, bed: "23:10", wake: "07:00" });
  }
  await w.store.mergeApple({ "2026-10-03": { steps: 9321, activeKcal: 512 }, "2026-10-04": { steps: 11002 } });
  const put = (kind, id, rec) => w.call("PUT", `/api/items/${kind}/${id}`, rec);
  await put("journal", "jr_a", { date: "2026-10-05", title: "Thoughts", body: "diary-sentinel-words and more" });
  await put("account", "ac_a", { name: "Checking", type: "checking", institution: "Sample Bank" });
  for (let i = 0; i < 30; i++) await put("txn", `tx_${i}`, { date: `2026-10-${String(1 + (i % 28)).padStart(2, "0")}`, amount: -(10 + i), merchant: i === 3 ? "Sentinel Merchant LLC" : `Shop ${i}`, account: "ac_a" });
  await put("trip", "tr_a", { name: "Lisbon", notes: "sentinel-trip-notes" });
  await put("person", "pp_a", { name: "Sentinel Person", relation: "Friend" });
  await put("goal", "gl_a", { title: "sentinel goal title", status: "active", horizon: "year" });
  await put("event", "ev_a", { title: "Dentist", start: "2026-11-02", startTime: "09:00", endTime: "10:00" });
  await put("food", "fd_a", { name: "Oats", kcal: 150, protein: 5 });
  await w.call("PUT", "/api/goals", { kcalLow: 1800, kcalHigh: 2200, weightGoal: 175 });
  const ph = await w.call("POST", "/api/photos", { date: "2026-10-10", pose: "front", data: jpeg().toString("base64") });
  assert.equal(ph.status, 200);
  return ph.body.photo.id;
}
/** Everything the page would show, to compare before and after. */
async function view(w) {
  const s = (await w.call("GET", "/api/state")).body;
  return canonical({ days: s.days, goals: s.goals, library: Object.fromEntries(Object.entries(s.library).map(([k, l]) => [k, l.slice().sort((a, b) => a.id.localeCompare(b.id))])) });
}
const rawText = async (w) => (await readFile(join(w.dir, "db.json"), "utf8"));
const photoBytes = async (w, id) => readFile(join(w.dir, "db.json.photos", `${id}.jpg`)).catch(async () => { const f = await readdir(w.dir); throw new Error(`no photo file (${f.join(",")})`); });

t("encrypting records: protected backup first, every value sealed and checked, reads unchanged, nothing readable at rest", async () => {
  const w = await world();
  const photoId = await seed(w);
  const before = await view(w);
  const raw0 = await rawText(w);
  assert.ok(SENTINELS.every((x) => raw0.includes(x)), "plain before (the sentinels are findable)");
  const st0 = (await w.call("GET", "/api/security/records")).body;
  assert.equal(st0.on, false);
  assert.ok(st0.plain > 50 && st0.sealed === 0);
  assert.equal(st0.canStart, true);

  assert.equal((await w.call("POST", "/api/security/records/encrypt", {})).status, 400, "needs confirming");
  const r = await w.call("POST", "/api/security/records/encrypt", { confirm: "encrypt" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.job.state, "done");
  assert.deepEqual(r.body.job.problems, []);
  assert.equal(r.body.status.plain, 0);
  assert.equal(r.body.status.unreadable, 0);
  assert.ok(r.body.job.done.items >= 37 && r.body.job.done.days >= 40 && r.body.job.done.photos === 1);
  assert.equal(r.body.job.verify.ok, true, "same ids and counts as before");

  const raw1 = await rawText(w);
  for (const x of SENTINELS) assert.ok(!raw1.includes(x), `“${x}” isn't readable in the database any more`);
  assert.equal(await view(w), before, "every page shows exactly what it did");
  const pb = await photoBytes(w, photoId);
  assert.equal(pb.subarray(0, 5).toString(), "ASHP1", "the photo is sealed at rest");
  const img = await fetch(`${w.base}/api/photos/${photoId}`);
  assert.equal(img.status, 200);
  assert.ok(Buffer.from(await img.arrayBuffer()).subarray(0, 2).equals(Buffer.from([0xff, 0xd8])), "and comes back as the JPEG");

  // the protected backup taken first is plain (it's the way back), marked, and survives pruning
  const snaps = await w.store.listSnapshots();
  const prot = snaps.find((x) => x.id === r.body.status.backupId);
  assert.ok(prot?.protect, "a protected backup");
  assert.equal(prot.enc, undefined, "taken before encrypting");
  // new writes are sealed; a new backup is sealed
  await w.call("PUT", "/api/items/journal/jr_b", { date: "2026-11-01", body: "fresh-sentinel-after" });
  assert.ok(!(await rawText(w)).includes("fresh-sentinel-after"));
  const b = await w.call("POST", "/api/backups", {});
  assert.ok(b.body.snapshot?.enc, "backups taken now are encrypted");
  // running it again changes nothing
  const again = await w.call("POST", "/api/security/records/encrypt", { confirm: "encrypt" });
  assert.equal(again.body.job.state, "done");
  assert.deepEqual(again.body.job.done, { days: 0, items: 0, meta: 0, photos: 0 });
  // the security log says so
  const log = await w.call("GET", "/api/security/events?limit=50");
  assert.ok(log.body.events.some((e) => e.type === "records.encrypted"));
  await w.close();
  await rm(w.dir, { recursive: true, force: true });
});

t("an interrupted run leaves everything readable and carries on where it stopped", async () => {
  const w = await world();
  await seed(w);
  const before = await view(w);
  await assert.rejects(w.app.recordSeal.encryptAll({ failAfter: 12 }), /part-way/);
  const mid = (await w.call("GET", "/api/security/records")).body;
  assert.ok(mid.sealed > 0 && mid.plain > 0, "part sealed, part not");
  assert.equal(mid.job.state, "running");
  assert.equal(await view(w), before, "a half-finished run reads the same");
  // something written in between is sealed (the switch is on)
  await w.call("PUT", "/api/items/journal/jr_mid", { date: "2026-11-02", body: "written-mid-run" });
  assert.ok(!(await rawText(w)).includes("written-mid-run"));
  // a restart resumes it (boot), here run directly
  await w.close();
  const w2 = await world({ dir: w.dir });
  const job = await w2.app.recordSeal.encryptAll({ resume: true });
  assert.equal(job.state, "done");
  const end = (await w2.call("GET", "/api/security/records")).body;
  assert.equal(end.plain, 0);
  const after = JSON.parse(await view(w2)), want = JSON.parse(before);
  assert.deepEqual(after.days, want.days);
  assert.equal(after.library.journals.length, want.library.journals.length + 1, "plus the one written mid-run");
  await w2.close();
  await rm(w.dir, { recursive: true, force: true });
});

t("the wrong key: nothing is deleted, nothing is invented, and the right key brings it all back", async () => {
  const w = await world();
  await seed(w);
  const before = await view(w);
  await w.call("POST", "/api/security/records/encrypt", { confirm: "encrypt" });
  const stored = async () => { const j = JSON.parse(await rawText(w)); return canonical({ days: j.days, items: j.items }); };
  const rawSealed = await stored();
  await w.close();
  const wrong = await world({ dir: w.dir, tokenKey: "z".repeat(48) });
  const st = (await wrong.call("GET", "/api/security/records")).body;
  assert.ok(st.unreadable > 40, "counted as unreadable");
  assert.ok(st.unreadableIds.length > 0);
  const s = (await wrong.call("GET", "/api/state")).body;
  assert.equal(s.library.txns.length, 0, "unreadable records aren't shown as something they're not");
  assert.equal((await wrong.call("POST", "/api/security/records/encrypt", { confirm: "encrypt" })).status, 409, "refuses to run on a key that can't read what's there");
  await wrong.close();
  assert.equal(await stored(), rawSealed, "the stored records are untouched");
  assert.ok(!(await w.store.listSnapshots()).some((x) => x.reason === "When the server started" && Date.parse(x.createdAt) > Date.now() - 60_000 && x.summary?.records === 0), "no backup was taken without the records it couldn't open");
  const right = await world({ dir: w.dir });
  assert.equal(await view(right), before, "with the right key, everything is back");
  await right.close();
  await rm(w.dir, { recursive: true, force: true });
});

t("decrypting puts every value back as it was", async () => {
  const w = await world();
  await seed(w);
  const before = await view(w);
  await w.call("POST", "/api/security/records/encrypt", { confirm: "encrypt" });
  const r = await w.call("POST", "/api/security/records/decrypt", { confirm: "decrypt" });
  assert.equal(r.status, 200);
  assert.equal(r.body.job.state, "decrypted");
  assert.equal(r.body.status.sealed, 0);
  assert.equal(r.body.status.on, false);
  assert.equal(await view(w), before);
  assert.ok(SENTINELS.every(async (x) => (await rawText(w)).includes(x)));
  await w.close();
  await rm(w.dir, { recursive: true, force: true });
});

t("backups: checksums catch damage, verify does a real test restore, older backups can be sealed, protected ones are kept", async () => {
  const w = await world();
  await seed(w);
  const plain = (await w.call("POST", "/api/backups", {})).body.snapshot;
  assert.ok(plain.sum && !plain.enc, "a checksum on every new backup");
  const v = (await w.call("GET", `/api/backups/${plain.id}/verify`)).body;
  assert.equal(v.ok, true, JSON.stringify(v.checks));
  assert.ok(v.checks.some((c) => c.name === "test restore" && c.ok));

  await w.call("POST", "/api/security/records/encrypt", { confirm: "encrypt" });
  // seal the older ones in place
  const sealed = await w.call("POST", "/api/security/backups/seal-older", {});
  assert.equal(sealed.status, 200);
  assert.ok(sealed.body.sealed >= 1);
  assert.deepEqual(sealed.body.failed, []);
  const list = await w.store.listSnapshots();
  assert.ok(list.every((x) => x.enc), "every backup is encrypted now");
  const v2 = (await w.call("GET", `/api/backups/${plain.id}/verify`)).body;
  assert.equal(v2.ok, true, "and still verifies and restores");

  // damage one on purpose: the checksum catches it, verify says so, restoring it is refused
  const dir = join(w.dir, "db.json.backups");
  const { writeFile } = await import("node:fs/promises");
  const f = join(dir, `${plain.id}.json.gz`);
  const bytes = await readFile(f);
  bytes[bytes.length - 3] ^= 0xff;
  await writeFile(f, bytes);
  const bad = (await w.call("GET", `/api/backups/${plain.id}/verify`)).body;
  assert.equal(bad.ok, false);
  assert.match(bad.checks[0].detail, /damaged/);
  const rs = await w.call("POST", `/api/backups/${plain.id}/restore`, { mode: "replace", confirm: "REPLACE" });
  assert.equal(rs.status, 422, "a damaged backup is never restored");

  // the protected backup survives pruning however many backups pile up
  const prot = list.find((x) => x.protect);
  assert.ok(prot);
  await w.app.backups.prune();
  assert.ok((await w.store.listSnapshots()).some((x) => x.id === prot.id));
  await w.close();
  await rm(w.dir, { recursive: true, force: true });
});

t("sealed exports: only the passphrase opens them, and they import like any export", async () => {
  const w = await world();
  await seed(w);
  const before = await view(w);
  assert.equal((await w.call("POST", "/api/export/sealed", { passphrase: "short" })).status, 400, "a real passphrase, please");
  const r = await fetch(`${w.base}/api/export/sealed`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ passphrase: "four unrelated words here" }) });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-disposition"), /ash-hq-sealed-/);
  const file = await r.json();
  assert.equal(file.format, "ash-hq/sealed-export-1");
  const txt = JSON.stringify(file);
  for (const x of SENTINELS) assert.ok(!txt.includes(x), `“${x}” isn't in the file`);
  // a fresh, empty site takes it back
  const empty = await world();
  assert.equal((await empty.call("POST", "/api/import", { sealed: file, passphrase: "wrong words entirely" })).status, 401);
  const ok = await empty.call("POST", "/api/import", { sealed: file, passphrase: "four unrelated words here" });
  assert.equal(ok.status, 200);
  const a = JSON.parse(await view(empty)), b = JSON.parse(before);
  const logged = (days) => Object.fromEntries(Object.entries(days).map(([k, d]) => [k, { manual: d.manual, apple: d.apple }]));
  assert.deepEqual(logged(a.days), logged(b.days), "what you logged and what Apple sent, day by day");
  const facts = (list) => list.map(({ updatedAt, ...r }) => r); // an import saves each record again (a new updatedAt)
  assert.deepEqual(facts(a.library.txns), facts(b.library.txns));
  assert.deepEqual(facts(a.library.journals), facts(b.library.journals));
  // a backup can go out sealed too
  const snap = (await w.call("POST", "/api/backups", {})).body.snapshot || (await w.store.listSnapshots())[0];
  const sb = await fetch(`${w.base}/api/backups/${snap.id}/download-sealed`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ passphrase: "four unrelated words here" }) });
  assert.equal(sb.status, 200);
  assert.equal((await sb.json()).format, "ash-hq/sealed-export-1");
  await w.close(); await empty.close();
  await rm(w.dir, { recursive: true, force: true }); await rm(empty.dir, { recursive: true, force: true });
});

t("record encryption needs a dedicated TOKEN_KEY", async () => {
  const w = await world({ tokenKey: "" });
  const st = (await w.call("GET", "/api/security/records")).body;
  assert.equal(st.canStart, false);
  assert.match(st.why, /TOKEN_KEY/);
  assert.equal((await w.call("POST", "/api/security/records/encrypt", { confirm: "encrypt" })).status, 409);
  await w.close();
  await rm(w.dir, { recursive: true, force: true });
});
