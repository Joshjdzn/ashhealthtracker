#!/usr/bin/env node
/* ──────────────────────────────────────────────────────────────────────────
   Disaster recovery from an encrypted off-site archive (docs/BACKUP_AND_RECOVERY.md, "Disaster recovery").
   Needs only Node and this folder: no running Ash HQ, no Railway, no Google account.

     node scripts/recover.mjs check   <archive.ashx> --key-file kit.txt
         Opens the archive with your recovery kit and checks every record and file against its fingerprints.

     node scripts/recover.mjs decrypt <archive.ashx> --key-file kit.txt --out recovered/
         The same checks, then writes:
           ash-hq-export.json    an export Ash HQ imports (Settings → Data → Import)
           documents/, photos/   your files, byte for byte
           recently-deleted.json, integrations.json (settings only: no keys or tokens), inventory.json

     node scripts/recover.mjs restore <archive.ashx> --key-file kit.txt --into-empty
         Writes everything into a new, EMPTY Ash HQ store: set DATABASE_URL (or DATA_FILE) and TOKEN_KEY for the new
         deployment first. It refuses a store that already holds records, days or files, so it can never overwrite
         data. Afterwards it reads everything back and compares it with the archive's fingerprints.

   It prints counts only, never a record's content. The recovery kit is read from the file you name; nothing is kept.
   ────────────────────────────────────────────────────────────────────────── */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join, resolve, basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { openArchive, checkArchive, parseRecoveryKey } from "../server/protect.mjs";
import { toExport, restoreScope, inventory, compareInventory, isEmpty, DATA_ITEMS, DATA_FORMAT } from "../server/backup.mjs";

const safe = (s) => String(s || "file").replace(/[^\w.\- ]+/g, "_").slice(0, 80);
const EXT = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/heic": "heic" };

function args(argv) {
  const [cmd, file, ...rest] = argv;
  const o = { cmd, file };
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--key-file") o.keyFile = rest[++i];
    else if (rest[i] === "--out") o.out = rest[++i];
    else if (rest[i] === "--into-empty") o.intoEmpty = true;
  }
  return o;
}

/** Open and check an archive. → { archive, problems } */
export async function openFile(file, keyText) {
  const doc = JSON.parse(await readFile(file, "utf8"));
  const archive = openArchive(doc, parseRecoveryKey(keyText).priv);
  return { archive, problems: checkArchive(archive) };
}

const describe = (a) => `${a.inventory.records} records in ${Object.keys(a.inventory.kinds).length} kinds, ${a.inventory.days.n} days, ${a.inventory.meta.n} settings, ${a.files.documents.length} documents, ${a.files.photos.length} photos (taken ${a.takenAt})`;

export async function decrypt(a, out) {
  await mkdir(join(out, "documents"), { recursive: true });
  await mkdir(join(out, "photos"), { recursive: true });
  await writeFile(join(out, "ash-hq-export.json"), JSON.stringify(toExport(a.payload, a.takenAt), null, 1));
  for (const f of a.files.documents) await writeFile(join(out, "documents", `${f.info.id}-${safe(f.info.name || `document.${EXT[f.info.mime] || "bin"}`)}`), Buffer.from(f.data, "base64"));
  for (const f of a.files.photos) await writeFile(join(out, "photos", `${f.info.id}.jpg`), Buffer.from(f.data, "base64"));
  await writeFile(join(out, "recently-deleted.json"), JSON.stringify(a.extra?.bin || [], null, 1));
  await writeFile(join(out, "integrations.json"), JSON.stringify(a.extra?.integrations || {}, null, 1));
  await writeFile(join(out, "inventory.json"), JSON.stringify({ takenAt: a.takenAt, appCommit: a.appCommit, dataFormat: a.dataFormat, inventory: a.inventory, omitted: a.omitted }, null, 1));
}

/** Restore into an empty store (opened with the new deployment's variables). → { ok, problems } */
export async function restoreInto(a, { env = process.env, store: given = null, log = console } = {}) {
  const { openStore } = await import("../server/db.mjs");
  const { pickStorage } = await import("../server/storage.mjs");
  const { createVault } = await import("../server/vault.mjs");
  const { sealRecords } = await import("../server/sealrec.mjs");
  const { sealExt } = await import("../server/sealext.mjs");
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  let store = given;
  if (!store) {
    if (!env.DATABASE_URL && !env.DATA_FILE) throw new Error("Set DATABASE_URL (or DATA_FILE) for the new, empty Ash HQ first.");
    const storage = pickStorage(env, root);
    store = await openStore({ databaseUrl: storage.databaseUrl, file: storage.file });
  }
  try {
    const secret = env.SESSION_SECRET || (await store.getMeta("sessionSecret")) || randomBytes(32).toString("hex");
    if (!env.SESSION_SECRET && !(await store.getMeta("sessionSecret"))) await store.setMeta("sessionSecret", secret);
    const vault = createVault({ tokenKey: env.TOKEN_KEY || "", secret, secretSource: env.SESSION_SECRET ? "env" : "database" });
    if (!store.extRaw) sealExt(store, vault);
    if (!store.recSeal) sealRecords(store, vault, { kinds: DATA_ITEMS });
    // refuse anything that isn't empty: a recovery never overwrites data
    const d = await store.dump();
    const live = { days: d.days || {}, meta: d.meta || {}, items: d.items || {} };
    const files = ((await store.listBlobs?.()) || []).length + ((await store.listPhotos?.()) || []).length;
    if (!isEmpty(live) || Object.values(live.items).some((l) => l?.length) || files) throw new Error("That store already holds data. Recovery only writes into a new, empty Ash HQ, so nothing was changed.");

    await store.restore(a.payload, restoreScope(a.payload));
    for (const f of a.files.documents) await store.putBlob({ ...f.info, restoredAt: new Date().toISOString(), k: vault.keyId }, vault.sealBytes(Buffer.from(f.data, "base64")));
    for (const f of a.files.photos) await store.putPhoto(f.info, Buffer.from(f.data, "base64"));
    if (a.extra?.bin?.length) await store.extPut("bin", a.extra.bin.map((r) => ({ id: r.id, sort: r.sort, tags: r.tags || [], search: "", data: r.data })));
    await store.setMeta("dataFormat", Math.min(Number(a.dataFormat) || DATA_FORMAT, DATA_FORMAT));

    // read everything back and compare with the archive's fingerprints
    const back = await store.dump();
    const sorted = Object.fromEntries(Object.keys(a.payload.items || {}).map((k) => [k, back.items?.[k] || []]));
    const meta = Object.fromEntries(Object.keys(a.payload.meta || {}).map((k) => [k, back.meta?.[k]]));
    const problems = compareInventory(inventory(a.payload), inventory({ days: back.days, meta, items: sorted }));
    const docs = (await store.listBlobs()).length, photos = (await store.listPhotos()).length;
    if (docs !== a.files.documents.length) problems.push(`documents: ${docs} of ${a.files.documents.length}`);
    if (photos !== a.files.photos.length) problems.push(`photos: ${photos} of ${a.files.photos.length}`);
    log.log?.(problems.length ? `[recover] Written, but the read-back differs: ${problems.join("; ")}` : "[recover] Written and read back: identical to the archive.");
    return { ok: !problems.length, problems };
  } finally {
    if (!given) await store.close?.().catch(() => {});
  }
}

async function main() {
  const o = args(process.argv.slice(2));
  if (!["check", "decrypt", "restore"].includes(o.cmd) || !o.file || !o.keyFile) {
    console.log("Usage:\n  node scripts/recover.mjs check <archive> --key-file kit.txt\n  node scripts/recover.mjs decrypt <archive> --key-file kit.txt --out <folder>\n  node scripts/recover.mjs restore <archive> --key-file kit.txt --into-empty");
    process.exit(2);
  }
  let opened;
  try { opened = await openFile(o.file, await readFile(o.keyFile, "utf8")); } catch (e) { console.error(`[recover] ${e.message}`); process.exit(1); }
  const { archive: a, problems } = opened;
  console.log(`[recover] ${basename(o.file)}: ${describe(a)}`);
  if (a.omitted?.length) console.log(`[recover] ${a.omitted.length} file(s) weren't in this archive (too large or unreadable): they're in the database's own backups.`);
  if (problems.length) { console.error(`[recover] The archive opened but doesn't match its fingerprints: ${problems.slice(0, 5).join("; ")}`); process.exit(1); }
  console.log("[recover] Every record and file matches its fingerprint.");
  if (o.cmd === "decrypt") {
    if (!o.out) { console.error("[recover] Say where to write it: --out <folder>"); process.exit(2); }
    await decrypt(a, o.out);
    console.log(`[recover] Written to ${o.out}: import ash-hq-export.json in Settings → Data, and keep documents/ and photos/.`);
  }
  if (o.cmd === "restore") {
    if (!o.intoEmpty) { console.error("[recover] Restore only writes into an empty Ash HQ: add --into-empty to confirm that's what this is."); process.exit(2); }
    try {
      const r = await restoreInto(a);
      if (!r.ok) process.exit(1);
      console.log("[recover] Done. To look it over first, start it isolated (ASH_ISOLATED=1 npm start): no syncing, notifications, automation or outside requests. Then set your password, and set up sign-in, passkeys and connected accounts again (none are ever in a backup).");
    } catch (e) { console.error(`[recover] ${e.message}`); process.exit(1); }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
