/* ──────────────────────────────────────────────────────────────────────────
   Data protection: verification, off-site copies, recovery rehearsals and the deployment gate, on top of the
   rollback points in backup.mjs. The same standard as Specular HQ and Entertainment OS: checksummed backups, an
   inventory of counts and fingerprints per kind (never contents), restore rehearsals into an isolated store,
   "no verified copy, no deployment", and a history of runs (backup, verify, rehearsal, restore, prune, offsite,
   integrity, predeploy) that holds no record content.

   Off-site copies: once a week the owner's Google Sheet (its Apps Script, in the owner's own Google account) fetches
   a full archive: every record, day and setting, document files, photos and recently deleted records, plus the
   integration settings without any key or token. It's encrypted to a recovery key (X25519 + HKDF-SHA256 +
   AES-256-GCM): the server holds only the public half for encrypting, and a copy of the private half wrapped with
   the vault (TOKEN_KEY) so it can rehearse a recovery. The owner keeps the recovery kit (the private half) outside
   Ash HQ; without it, nobody (Google included) can open the archive. Neither the kit nor any key is ever in a backup.
   ────────────────────────────────────────────────────────────────────────── */
import { createHash, randomBytes, generateKeyPairSync, createPublicKey, createPrivateKey, diffieHellman, hkdfSync, createCipheriv, createDecipheriv } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inventory, compareInventory, validatePayload, restoreScope, isEmpty, DATA_FORMAT, PIN_DAYS } from "./backup.mjs";
import { rehearseMigrations } from "./migrations.mjs";

export const OFFSITE_FORMAT = "ash-hq/offsite-1";
export const ARCHIVE_FORMAT = "ash-hq/full-archive-1";
export const ALG = "X25519-HKDF-SHA256-AES-256-GCM";
export const RUN_KINDS = ["backup", "verify", "rehearsal", "restore", "prune", "offsite", "integrity", "predeploy", "postdeploy"];
const MAX_ARCHIVE = 45 * 1024 * 1024; // Apps Script reads at most 50 MB from one request
const DAY = 86_400_000;
const sha = (b) => createHash("sha256").update(b).digest("hex");
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

/* ── the recovery key ───────────────────────────────────────────────────── */
export const kidOf = (pubDer) => sha(pubDer).slice(0, 16);
/** A new recovery key pair. → { pub (base64 SPKI), kid, recovery ("ashrk1-…", the private half, for the kit) } */
export function newRecoveryKey() {
  const { publicKey, privateKey } = generateKeyPairSync("x25519");
  const pub = publicKey.export({ type: "spki", format: "der" });
  return { pub: pub.toString("base64"), kid: kidOf(pub), recovery: `ashrk1-${privateKey.export({ type: "pkcs8", format: "der" }).toString("base64url")}` };
}
/** The private key from a recovery kit (or the text containing it). → { priv, kid } */
export function parseRecoveryKey(text) {
  const m = String(text || "").match(/ashrk1-([A-Za-z0-9_-]{40,200})/);
  if (!m) throw Object.assign(new Error("That isn't an Ash HQ recovery key (it starts with ashrk1-)."), { status: 400 });
  let priv;
  try { priv = createPrivateKey({ key: Buffer.from(m[1], "base64url"), format: "der", type: "pkcs8" }); } catch { throw Object.assign(new Error("That recovery key is damaged."), { status: 400 }); }
  return { priv, kid: kidOf(createPublicKey(priv).export({ type: "spki", format: "der" })) };
}
const keyFor = (shared, epk, pub) => Buffer.from(hkdfSync("sha256", shared, Buffer.concat([epk, pub]), Buffer.from(OFFSITE_FORMAT), 32));

/** Encrypt an archive to a recovery public key. → the off-site document (JSON-ready) */
export function sealArchive(plain, { pub, kid, createdAt, appCommit = null }) {
  const pubDer = Buffer.from(pub, "base64");
  const eph = generateKeyPairSync("x25519");
  const epk = eph.publicKey.export({ type: "spki", format: "der" });
  const key = keyFor(diffieHellman({ privateKey: eph.privateKey, publicKey: createPublicKey({ key: pubDer, format: "der", type: "spki" }) }), epk, pubDer);
  const header = { format: OFFSITE_FORMAT, alg: ALG, kid, createdAt, app: "ash-hq", appCommit, epk: epk.toString("base64") };
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(canonical(header)));
  const data = Buffer.concat([c.update(gzipSync(JSON.stringify(plain))), c.final()]);
  return { ...header, note: "An Ash HQ archive encrypted to your recovery key. Open it with scripts/recover.mjs and your recovery kit (docs/BACKUP_AND_RECOVERY.md).", iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") };
}
/** Open an off-site document with a recovery private key (a KeyObject or kit text). → the archive */
export function openArchive(doc, privOrText) {
  if (!doc || doc.format !== OFFSITE_FORMAT || doc.alg !== ALG) throw Object.assign(new Error("That isn't an Ash HQ off-site archive."), { status: 400 });
  const { priv, kid } = typeof privOrText === "string" ? parseRecoveryKey(privOrText) : { priv: privOrText, kid: kidOf(createPublicKey(privOrText).export({ type: "spki", format: "der" })) };
  if (kid !== doc.kid) throw Object.assign(new Error(`This archive was made for recovery key ${doc.kid}; the key given is ${kid}.`), { status: 401, wrongKey: true });
  const header = { format: doc.format, alg: doc.alg, kid: doc.kid, createdAt: doc.createdAt, app: doc.app, appCommit: doc.appCommit ?? null, epk: doc.epk };
  const epk = Buffer.from(doc.epk, "base64");
  const pubDer = createPublicKey(priv).export({ type: "spki", format: "der" });
  try {
    const key = keyFor(diffieHellman({ privateKey: priv, publicKey: createPublicKey({ key: epk, format: "der", type: "spki" }) }), epk, pubDer);
    const d = createDecipheriv("aes-256-gcm", key, Buffer.from(doc.iv, "base64"));
    d.setAAD(Buffer.from(canonical(header)));
    d.setAuthTag(Buffer.from(doc.tag, "base64"));
    return JSON.parse(gunzipSync(Buffer.concat([d.update(Buffer.from(doc.data, "base64")), d.final()])).toString("utf8"));
  } catch { throw Object.assign(new Error("This archive doesn't open with that key, or it's damaged."), { status: 422, damaged: true }); }
}
/** Check an opened archive against its own inventory. → [] when everything is there */
export function checkArchive(a) {
  if (!a || a.format !== ARCHIVE_FORMAT) return ["not a full archive"];
  const problems = validatePayload(a.payload);
  if (problems.length) return problems;
  // every file's checksum recomputed from its bytes, then the whole set compared with the inventory taken when it was made
  const files = Object.fromEntries(Object.entries(a.files || {}).map(([k, list]) => [k, (list || []).map((f) => { const b = Buffer.from(f.data || "", "base64"); return { id: f.info?.id, sha: sha(b), size: b.length }; })]));
  const bad = Object.values(a.files || {}).flat().filter((f) => sha(Buffer.from(f.data || "", "base64")) !== f.sha);
  const again = inventory(a.payload, files);
  const diff = compareInventory(a.inventory, again);
  for (const [k, v] of Object.entries(a.inventory?.files || {})) if (again.files?.[k]?.fp !== v.fp || again.files?.[k]?.n !== v.n) diff.push(`${k}: files differ`);
  return [...diff, ...bad.map(() => "a file's checksum doesn't match")];
}

/** Integration settings with every key, token, secret and private address left out (they're never in backups). */
export function scrubSecrets(v, depth = 0) {
  if (depth > 8 || v == null) return v ?? null;
  if (Array.isArray(v)) return v.slice(0, 200).map((x) => scrubSecrets(x, depth + 1));
  if (typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([k]) => !/token|secret|refresh|access|password|passphrase|key|cookie|auth|credential|url|address|ics|nonce|signing/i.test(k)).map(([k, x]) => [k, scrubSecrets(x, depth + 1)]));
  if (typeof v === "string" && /^(d1\.|v1:|s2\.|ashrk1-)/.test(v)) return null; // a sealed value or a credential
  return v;
}

export function createProtect({ store, backups, vault, version = "", now = () => Date.now(), notify = () => {}, log = console }) {
  const iso = (t = now()) => new Date(t).toISOString();
  const keyBox = vault.domain("recovery-key");
  const commit = version ? version.slice(0, 12) : null;

  /* ── the history of runs: counts, states and dates only ── */
  async function record(run) {
    const r = { id: `rn_${now().toString(36)}${randomBytes(2).toString("hex")}`, at: iso(), appCommit: commit, ...run };
    // the same failure again (a backup retried every 10 minutes): one entry with a count, so it can't push the rest of
    // the history out
    const upd = (cur) => {
      const list = Array.isArray(cur) ? cur : [];
      const top = list[0];
      if (top && !r.ok && !top.ok && top.kind === r.kind && top.label === r.label) return [{ ...top, at: r.at, appCommit: r.appCommit, firstAt: top.firstAt || top.at, repeats: (top.repeats || 1) + 1 }, ...list.slice(1)];
      return [r, ...list].slice(0, 300);
    };
    if (store.updateMeta) await store.updateMeta("backupRuns", upd); else await store.setMeta("backupRuns", upd(await store.getMeta("backupRuns")));
    if (!r.ok && r.alert !== false) notify({ what: r.kind, title: ALERT_TITLE[r.kind] || "A data-protection check failed", message: r.label });
    return r;
  }
  const runs = async () => (await store.getMeta("backupRuns")) || [];
  const setState = async (patch) => { const upd = (cur) => ({ ...(cur || {}), ...patch }); if (store.updateMeta) await store.updateMeta("protectState", upd); else await store.setMeta("protectState", upd(await store.getMeta("protectState"))); };
  const state = async () => (await store.getMeta("protectState")) || {};

  /* ── the recovery key: created once, automatically; the kit is shown after a recent sign-in ── */
  async function ensureKey() {
    const cur = await store.getMeta("dpKey");
    if (cur?.pub) return cur;
    const k = newRecoveryKey();
    const rec = { v: 1, kid: k.kid, pub: k.pub, createdAt: iso(), wrapped: keyBox.seal(k.recovery, `dpkey|${k.kid}`), savedAt: null, old: [] };
    if (store.updateMeta) { const r = await store.updateMeta("dpKey", (c) => (c?.pub ? undefined : rec)); return r.value || (await store.getMeta("dpKey")); }
    await store.setMeta("dpKey", rec);
    return rec;
  }
  async function recoveryText(kid = null) {
    const k = await ensureKey();
    const entry = !kid || kid === k.kid ? k : (k.old || []).find((o) => o.kid === kid);
    if (!entry) throw Object.assign(new Error("No such recovery key"), { status: 404 });
    try { return keyBox.open(entry.wrapped, `dpkey|${entry.kid}`); } catch { throw Object.assign(new Error("The recovery key can't be opened with this server's key (TOKEN_KEY changed?). Use your saved recovery kit."), { status: 409 }); }
  }
  async function kit() {
    const k = await ensureKey();
    const key = await recoveryText();
    const text = `ASH HQ RECOVERY KIT
Keep this outside Ash HQ: a password manager, or printed and stored safely. Anyone with it can open your
encrypted off-site archives, so treat it like a master password. It is not in any backup.

Recovery key (id ${k.kid}, made ${k.createdAt.slice(0, 10)}):
${key}

To recover from an off-site archive (docs/BACKUP_AND_RECOVERY.md, "Disaster recovery"):
  1. Download the newest encrypted copy from your Google Sheet (Ash HQ menu -> Download the encrypted copy).
  2. Put this kit in a file, for example kit.txt.
  3. node scripts/recover.mjs decrypt ash-hq-offsite.ashx --key-file kit.txt --out recovered/
     This checks every record against the archive's fingerprints and writes an export Ash HQ can import,
     plus your documents and photos.
  4. Or restore everything into a new, empty Ash HQ:
     node scripts/recover.mjs restore ash-hq-offsite.ashx --key-file kit.txt --into-empty
     (with DATABASE_URL and TOKEN_KEY set for the new deployment; it refuses a store that has data in it).

Also keep a copy of TOKEN_KEY (Railway -> your service -> Variables): it opens the rollback points kept in the
database while records are encrypted at rest. Sign-in, passkeys and connected accounts are set up again after a
disaster recovery; no password, key or token is ever in a backup.
`;
    return { kid: k.kid, text };
  }
  async function markKitSaved() { const k = await ensureKey(); const upd = (c) => ({ ...(c || k), savedAt: iso() }); if (store.updateMeta) await store.updateMeta("dpKey", upd); else await store.setMeta("dpKey", upd(k)); }
  async function rotateKey() {
    const cur = await ensureKey();
    const k = newRecoveryKey();
    const next = { v: 1, kid: k.kid, pub: k.pub, createdAt: iso(), wrapped: keyBox.seal(k.recovery, `dpkey|${k.kid}`), savedAt: null, old: [{ kid: cur.kid, createdAt: cur.createdAt, wrapped: cur.wrapped }, ...(cur.old || [])].slice(0, 5) };
    await store.setMeta("dpKey", next);
    return { kid: k.kid };
  }

  /* ── the full archive (what goes off-site) ── */
  async function listAll(coll) {
    const out = [];
    let cursor = null;
    for (let i = 0; i < 100; i++) {
      const r = await store.extList(coll, { limit: 500, cursor }).catch(() => null);
      const rows = Array.isArray(r) ? r : r?.rows || [];
      out.push(...rows.map((x) => ({ id: x.id, sort: x.sort, tags: x.tags, data: x.data })));
      cursor = Array.isArray(r) ? null : r?.next || null;
      if (!cursor) break;
    }
    return out;
  }
  async function buildArchive() {
    const payload = await backups.collect();
    const files = { documents: [], photos: [] }, omitted = [];
    let size = Buffer.byteLength(JSON.stringify(payload));
    const room = (n) => size + n * 1.37 < MAX_ARCHIVE;
    for (const info of (await store.listBlobs?.().catch(() => [])) || []) {
      const row = await store.getBlob(info.id).catch(() => null);
      if (!row) { omitted.push({ id: info.id, why: "missing" }); continue; }
      let bytes;
      try { bytes = vault.openBytes(Buffer.from(row.data)); } catch { omitted.push({ id: info.id, why: "couldn't be opened with this server's key" }); continue; }
      if (!room(bytes.length)) { omitted.push({ id: info.id, bytes: bytes.length, why: "too large for the weekly copy (it stays in the database's backups)" }); continue; }
      size += bytes.length * 1.37;
      const { k: _k, ...plainInfo } = info; // which vault key sealed it doesn't travel
      files.documents.push({ info: plainInfo, sha: sha(bytes), size: bytes.length, data: bytes.toString("base64") });
    }
    for (const info of (await store.listPhotos?.().catch(() => [])) || []) {
      const row = await store.getPhoto(info.id).catch(() => null);
      if (!row) { omitted.push({ id: info.id, why: "missing" }); continue; }
      const bytes = Buffer.from(row.data);
      if (!room(bytes.length)) { omitted.push({ id: info.id, bytes: bytes.length, why: "too large for the weekly copy" }); continue; }
      size += bytes.length * 1.37;
      files.photos.push({ info: row.info, sha: sha(bytes), size: bytes.length, data: bytes.toString("base64") });
    }
    const meta = async (k) => (await store.getMeta(k).catch(() => null)) ?? null;
    const integrations = { connections: scrubSecrets(await meta("connections")), ecosystem: scrubSecrets(await meta("eco.peers")), calendarFeeds: scrubSecrets(await meta("calfeeds")), shares: scrubSecrets(await meta("shares")) };
    const fileInv = Object.fromEntries(Object.entries(files).map(([k, l]) => [k, l.map((f) => ({ id: f.info.id, sha: f.sha, size: f.size }))]));
    return {
      format: ARCHIVE_FORMAT, takenAt: iso(), appCommit: commit, dataFormat: DATA_FORMAT, payload, files, omitted,
      extra: { bin: await listAll("bin"), integrations, note: "Sign-in, passkeys, keys and connected-account tokens are never in a backup: set them up again after a disaster recovery." },
      inventory: inventory(payload, fileInv),
    };
  }
  async function sealedArchive() {
    const k = await ensureKey();
    const plain = await buildArchive();
    const doc = sealArchive(plain, { pub: k.pub, kid: k.kid, createdAt: plain.takenAt, appCommit: commit });
    return { text: JSON.stringify(doc), plain, kid: k.kid };
  }

  /* ── off-site: the sheet fetches, then says what it stored ── */
  let served = null; // { text, sha256, at, t } — one build an hour at most
  async function offsiteServe({ via = "link" } = {}) {
    if (served && now() - served.t < 3600_000) return served;
    const { text, plain, kid } = await sealedArchive();
    const s = sha(text), bytes = Buffer.byteLength(text);
    served = { text, sha256: s, bytes, at: iso(), t: now() };
    const st = await state();
    await setState({ served: [{ sha: s, bytes, at: iso(), kid, via }, ...(st.served || [])].slice(0, 6) });
    await record({ kind: "offsite", ok: true, alert: false, pending: true, label: "Encrypted copy sent for the off-site store; waiting for its receipt", sha256: s, bytes, encrypted: true, keyId: kid, detail: { records: plain.inventory.records, documents: plain.files.documents.length, photos: plain.files.photos.length, omitted: plain.omitted.length } });
    return served;
  }
  async function offsiteAck({ sha256, bytes, where = "sheet" } = {}) {
    where = /^[a-z0-9 -]{1,24}$/i.test(String(where || "")) ? String(where) : "sheet"; // a short label, from the link holder
    sha256 = /^[0-9a-f]{64}$/.test(String(sha256 || "")) ? String(sha256) : "";
    const st = await state();
    const hit = (st.served || []).find((x) => x.sha === sha256 && (!bytes || x.bytes === Number(bytes)));
    if (!hit) {
      await record({ kind: "offsite", ok: false, label: "The off-site copy that arrived doesn't match any copy sent in the last days (damaged on the way?)", sha256: sha256 || null, detail: { where } });
      return { ok: false };
    }
    if (served?.sha256 === hit.sha) served = null; // the copy arrived: no need to hold it in memory
    await setState({ lastAck: { sha: hit.sha, bytes: hit.bytes, at: iso(), where, kid: hit.kid } });
    await record({ kind: "offsite", ok: true, label: `Received intact by the ${where === "sheet" ? "Google Sheet" : where} (checksum confirmed)`, sha256: hit.sha, bytes: hit.bytes, encrypted: true, keyId: hit.kid });
    return { ok: true };
  }

  /* ── integrity: the database, encrypted records, backups, files ── */
  async function integrity({ full = true, sealerHealth = () => 0 } = {}) {
    const checks = [];
    const add = (name, ok, detail) => { checks.push({ name, ok, detail }); return ok; };
    let payload;
    try { await store.ping?.(); payload = await backups.collect(); add("database", true, `${Object.keys(payload.days || {}).length} days and ${inventory(payload).records} records readable`); }
    catch (e) { add("database", false, `couldn't be read (${String(e.message).slice(0, 80)})`); return finishIntegrity(checks); }
    const problems = validatePayload(payload);
    add("records", !problems.length, problems.length ? problems.slice(0, 3).join("; ") : "every record has an id and a known kind");
    const unreadable = sealerHealth();
    add("encrypted records", !unreadable, unreadable ? `${unreadable} encrypted values can't be opened with this key` : "all open with the current key");
    const list = await store.listSnapshots();
    let damaged = 0, checked = 0;
    for (const s of full ? list : list.slice(0, 3)) {
      if (!s.sum) continue;
      const row = await store.getSnapshot(s.id).catch(() => null);
      checked += 1;
      if (!row || sha(Buffer.from(row.data)) !== s.sum) damaged += 1;
    }
    add("backup checksums", !damaged, damaged ? `${damaged} of ${checked} backups don't match their checksums` : `${checked} backup${checked === 1 ? "" : "s"} match their checksums`);
    if (full) {
      let bad = 0, n = 0;
      for (const info of (await store.listBlobs?.().catch(() => [])) || []) {
        n += 1;
        try { const row = await store.getBlob(info.id); const b = vault.openBytes(Buffer.from(row.data)); if (info.sha && sha(b) !== info.sha) bad += 1; } catch { bad += 1; }
      }
      add("document files", !bad, bad ? `${bad} of ${n} files don't open or don't match their checksums` : `${n} file${n === 1 ? "" : "s"} open and match their checksums`);
      let p = 0, pb = 0;
      for (const info of (await store.listPhotos?.().catch(() => [])) || []) { p += 1; const row = await store.getPhoto(info.id).catch(() => null); if (!row || !row.data?.length) pb += 1; }
      add("photos", !pb, pb ? `${pb} of ${p} photos can't be read` : `${p} photo${p === 1 ? "" : "s"} readable`);
    }
    return finishIntegrity(checks);
  }
  async function finishIntegrity(checks) {
    const ok = checks.every((c) => c.ok);
    const res = { ok, checks, at: iso() };
    await setState({ lastIntegrity: res });
    await record({ kind: "integrity", ok, label: ok ? "Integrity checks passed" : `Integrity check failed: ${checks.find((c) => !c.ok)?.name}`, detail: { checks: checks.map((c) => ({ name: c.name, ok: c.ok })) } });
    return res;
  }

  /* ── verification of one backup (checksum, decryption, fingerprints, test restore) ── */
  async function verifyBackup(id, { label } = {}) {
    const r = await backups.verify(id);
    await record({ kind: "verify", ok: r.ok, snapshotId: id, label: label || (r.ok ? "Backup verified: checksum, fingerprints and a test restore" : `Backup failed verification: ${r.checks.find((c) => !c.ok)?.name}`), sha256: r.info?.sum || null, bytes: r.info?.bytes || null, encrypted: !!r.info?.enc, detail: { checks: r.checks.map((c) => ({ name: c.name, ok: c.ok })) } });
    return r;
  }
  async function verifyNewest() {
    const s = (await store.listSnapshots())[0];
    // nothing recorded yet means nothing to back up, which isn't a failure; data with no backup is
    if (!s) return isEmpty(await backups.collect()) ? { ok: true, skipped: "nothing recorded yet" } : { ok: false, skipped: "no backups yet" };
    return verifyBackup(s.id);
  }

  /* ── the rehearsal: restore the newest backup and an off-site archive into isolated stores ── */
  async function rehearse({ sealerHealth } = {}) {
    const steps = [];
    const started = now();
    const integ = await integrity({ full: true, sealerHealth });
    steps.push({ name: "integrity", ok: integ.ok });
    const v = await verifyNewest();
    steps.push({ name: "newest backup restored in isolation", ok: !!v.ok });
    let offOk = false, offDetail = "";
    const dir = await mkdtemp(join(tmpdir(), "ash-rehearse-"));
    try {
      const { text, plain, kid } = await sealedArchive();
      const back = openArchive(JSON.parse(text), parseRecoveryKey(await recoveryText(kid)).priv);
      const problems = checkArchive(back);
      const { openStore } = await import("./db.mjs");
      const temp = await openStore({ file: join(dir, "rehearse.json") });
      try {
        await temp.restore(back.payload, restoreScope(back.payload));
        const d = await temp.dump();
        const again = inventory({ days: d.days, meta: Object.fromEntries(Object.keys(back.payload.meta || {}).map((k) => [k, d.meta?.[k]])), items: Object.fromEntries(Object.keys(back.payload.items || {}).map((k) => [k, (d.items?.[k] || []).slice().sort((a, b) => String(a.id).localeCompare(String(b.id)))])) });
        const diff = compareInventory(inventory(back.payload), again);
        offOk = !problems.length && !diff.length && plain.inventory.records === back.inventory.records;
        offDetail = offOk ? `${back.inventory.records} records, ${back.files.documents.length} documents and ${back.files.photos.length} photos encrypted, opened with the recovery key and restored identically` : [...problems, ...diff].slice(0, 3).join("; ");
      } finally { await temp.close(); }
    } catch (e) { offDetail = String(e.message).slice(0, 160); } finally { await rm(dir, { recursive: true, force: true }); }
    steps.push({ name: "off-site archive opened with the recovery key and restored in isolation", ok: offOk });
    const ok = steps.every((s) => s.ok);
    await setState({ lastRehearsal: { at: iso(), ok, ms: now() - started } });
    await record({ kind: "rehearsal", ok, label: ok ? "Recovery rehearsal passed" : `Recovery rehearsal failed: ${steps.find((s) => !s.ok)?.name}`, detail: { steps, offsite: offDetail.replace(/[^\w\s.,;:()'-]/g, "") } });
    return { ok, steps, offsite: offDetail };
  }

  /* ── the deployment gate: a verified backup before new code goes live, or the deploy is stopped ── */
  async function predeploy({ sealerHealth } = {}) {
    const steps = [];
    const stop = async (why) => {
      await record({ kind: "predeploy", ok: false, label: `Deployment${commit ? ` ${commit.slice(0, 7)}` : ""} blocked: ${why}`, detail: { steps } });
      return { ok: false, why, steps };
    };
    const integ = await integrity({ full: false, sealerHealth });
    steps.push({ name: "integrity", ok: integ.ok });
    if (!integ.ok) return stop(`integrity check failed (${integ.checks.find((c) => !c.ok)?.name})`);
    const fmt = (await store.getMeta("dataFormat")) ?? 0;
    const premigration = fmt < DATA_FORMAT;
    const label = `Before deploying ${commit ? commit.slice(0, 7) : "an update"}${premigration ? ` (data format ${fmt} → ${DATA_FORMAT})` : ""}`;
    const b = await backups.take(label, { kind: "boot", force: true, pinDays: PIN_DAYS, tag: premigration ? "premigration" : "predeploy", protect: premigration });
    if (!b.snapshot) {
      if (b.skipped === "empty") { steps.push({ name: "backup", ok: true, detail: "nothing recorded yet" }); await record({ kind: "predeploy", ok: true, label: "Deployment allowed: nothing recorded yet", detail: { steps } }); return { ok: true, steps }; }
      steps.push({ name: "backup", ok: false });
      return stop(`the backup couldn't be made (${b.skipped})`);
    }
    steps.push({ name: "backup", ok: true });
    await record({ kind: "backup", ok: true, snapshotId: b.snapshot.id, label, sha256: b.snapshot.sum, bytes: b.snapshot.bytes, encrypted: !!b.snapshot.enc, detail: { records: b.snapshot.inv.records, tag: b.snapshot.tag } });
    const v = await verifyBackup(b.snapshot.id, { label: `${label}: verified` });
    steps.push({ name: "verification", ok: v.ok });
    if (!v.ok) return stop(`the backup failed verification (${v.checks.find((c) => !c.ok)?.name})`);
    const live = validatePayload(await backups.collect());
    steps.push({ name: "data readable by the new version", ok: !live.length });
    if (live.length) return stop(`the new version can't read some data (${live[0]})`);
    // this version's migrations, rehearsed on an isolated copy restored from the backup just verified
    let mig;
    try {
      const copy = (await backups.load(b.snapshot.id)).payload;
      mig = await rehearseMigrations(copy, { bookkeeping: { dataFormat: fmt || null }, formatRaised: premigration });
    } catch (e) { mig = { ok: false, steps: [{ name: "migration rehearsal", ok: false, detail: String(e.message).slice(0, 160) }] }; }
    steps.push({ name: "migrations rehearsed on an isolated copy", ok: mig.ok, detail: mig.steps.map((x) => `${x.ok ? "ok" : "FAIL"} ${x.name}${x.detail ? ` (${x.detail})` : ""}`).join("; ").slice(0, 400) });
    if (!mig.ok) { const bad = mig.steps.find((x) => !x.ok); return stop(`the migration rehearsal failed: ${bad?.name}${bad?.detail ? ` (${bad.detail})` : ""}`); }
    await record({ kind: "predeploy", ok: true, snapshotId: b.snapshot.id, label: `Deployment${commit ? ` ${commit.slice(0, 7)}` : ""} allowed: verified backup taken${premigration ? " and kept as a pre-migration copy" : ""}`, detail: { steps } });
    return { ok: true, steps, snapshot: b.snapshot.id, premigration };
  }

  /** Is the stored data older than this version's format (so the next backup is a pre-migration copy)? */
  async function needsMigrationCopy() { return ((await store.getMeta("dataFormat")) ?? 0) < DATA_FORMAT; }
  /** After the start's backup: the data is now this version's format. */
  async function markFormat() {
    const upd = (cur) => ((cur ?? 0) < DATA_FORMAT ? DATA_FORMAT : undefined);
    if (store.updateMeta) await store.updateMeta("dataFormat", upd); else if (upd(await store.getMeta("dataFormat")) !== undefined) await store.setMeta("dataFormat", DATA_FORMAT);
  }
  /** After the server starts: the boot backup verified, and the data format recorded. */
  async function afterBoot(bootSnapshotId) {
    await markFormat();
    if (bootSnapshotId) return verifyBackup(bootSnapshotId, { label: "Backup taken when this version started: verified" });
    return null;
  }

  /* ── scheduled checks ── */
  function jobs({ sealerHealth }) {
    return [
      { id: "protect-daily", label: "Backup verification", dept: "system", every: DAY, afterSync: false,
        async run({ dry }) {
          if (dry) return { summary: "Would verify the newest backup and check the off-site copy's age", changes: 0 };
          if (served && now() - served.t > 3600_000) served = null;
          const v = await verifyNewest();
          const st = await state();
          const lastAck = st.lastAck?.at ? Date.parse(st.lastAck.at) : 0;
          const anyServed = (st.served || []).length > 0;
          if (anyServed && now() - lastAck > 9 * DAY && !(st.overdueWarnedAt && now() - Date.parse(st.overdueWarnedAt) < 3 * DAY)) {
            await setState({ overdueWarnedAt: iso() });
            await record({ kind: "offsite", ok: false, label: "The weekly off-site copy is overdue: the Google Sheet hasn't confirmed one in 9 days" });
          }
          if (v.ok === false && !v.skipped) throw new Error("The newest backup failed verification");
          return { summary: v.skipped === "nothing recorded yet" ? "Nothing recorded yet" : v.skipped ? "No backups yet" : "Newest backup verified", changes: 0 };
        } },
      { id: "protect-weekly", label: "Recovery rehearsal", dept: "system", every: 7 * DAY, afterSync: false,
        async run({ dry }) {
          if (dry) return { summary: "Would restore the newest backup and an encrypted off-site archive into isolated stores", changes: 0 };
          const r = await rehearse({ sealerHealth });
          if (!r.ok) throw new Error("The recovery rehearsal failed");
          return { summary: "Recovery rehearsal passed", changes: 0 };
        } },
    ];
  }

  /* ── what the Data protection section shows ── */
  async function status() {
    const [b, all, st, k] = await Promise.all([backups.status(), runs(), state(), ensureKey()]);
    const lastOk = (kind, pred = () => true) => all.find((r) => r.kind === kind && r.ok && pred(r))?.at || null;
    const since = now() - 30 * DAY;
    const failures = all.filter((r) => !r.ok && Date.parse(r.at) > since).filter((r) => !all.some((x) => x.kind === r.kind && x.ok && Date.parse(x.at) > Date.parse(r.at))).slice(0, 10);
    const lastAck = st.lastAck || null;
    return {
      backups: b, runs: all.slice(0, 40), failures,
      last: { backup: b.lastAt, verify: lastOk("verify"), rehearsal: st.lastRehearsal || null, restore: lastOk("restore"), predeploy: all.find((r) => r.kind === "predeploy") || null, offsite: lastAck, integrity: st.lastIntegrity || null },
      offsite: { served: (st.served || [])[0] || null, lastAck, ok: !!lastAck && now() - Date.parse(lastAck.at) < 9 * DAY },
      key: { kid: k.kid, createdAt: k.createdAt, savedAt: k.savedAt || null, older: (k.old || []).map((o) => o.kid) },
      dataFormat: DATA_FORMAT,
    };
  }
  /** What another app may know (Ecosystem Bridge): yes/no answers only, no dates of content, no contents. */
  async function health() {
    const [all, st] = await Promise.all([runs(), state()]);
    const recent = (kind, days) => all.some((r) => r.kind === kind && r.ok && now() - Date.parse(r.at) < days * DAY);
    return { verifiedRecently: recent("verify", 2), offsiteRecently: (st.served || []).length ? !!st.lastAck && now() - Date.parse(st.lastAck.at) < 9 * DAY : null, rehearsalOk: st.lastRehearsal ? !!st.lastRehearsal.ok : null };
  }

  return { record, runs, ensureKey, kit, recoveryText, markKitSaved, rotateKey, buildArchive, sealedArchive, offsiteServe, offsiteAck, integrity, verifyBackup, verifyNewest, rehearse, predeploy, afterBoot, needsMigrationCopy, markFormat, jobs, status, health };
}

const ALERT_TITLE = {
  verify: "A backup failed verification", rehearsal: "The recovery rehearsal failed", offsite: "The off-site backup needs attention",
  integrity: "A data integrity check failed", predeploy: "A deployment was blocked to protect your data", backup: "A backup failed", restore: "A restore didn't complete",
  postdeploy: "Some data is missing after an update started",
};
