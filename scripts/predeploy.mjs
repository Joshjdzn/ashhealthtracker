#!/usr/bin/env node
/* ──────────────────────────────────────────────────────────────────────────
   The deployment gate (Railway runs this before a new version goes live: railway.json → deploy.preDeployCommand).

   No verified copy, no deployment. It checks that the database reads and the encryption key still opens what's
   sealed, takes a backup of everything as it is now (kept 90 days; kept for good when this version brings a new data
   format), verifies that backup (checksum, fingerprints of every record, a test restore into an empty store) and
   checks that this version reads the data. Any failure exits 1: Railway then fails the deployment and the version
   already running keeps serving, untouched.

   It reads the same variables as the server (DATABASE_URL or DATA_FILE, TOKEN_KEY, SESSION_SECRET) and never prints
   a record, a key or a secret. Emergency override (only if the gate itself is faulty): ASH_PREDEPLOY_GATE=off still
   takes and verifies the backup, but lets the deployment continue whatever happens. See docs/BACKUP_AND_RECOVERY.md.
   ────────────────────────────────────────────────────────────────────────── */
import { randomBytes } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { pickStorage } from "../server/storage.mjs";
import { createVault } from "../server/vault.mjs";
import { sealRecords } from "../server/sealrec.mjs";
import { sealExt } from "../server/sealext.mjs";
import { createBackups, DATA_ITEMS } from "../server/backup.mjs";
import { createProtect } from "../server/protect.mjs";
import { createNotifier } from "../server/notify.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** → { ok, code (the exit code), why?, steps } */
export async function runPredeploy({ env = process.env, root = resolve(dirname(fileURLToPath(import.meta.url)), ".."), log = console, tries = 5, wait = 6000, store: given = null } = {}) {
  const gateOff = String(env.ASH_PREDEPLOY_GATE || "").toLowerCase() === "off";
  const version = env.RAILWAY_GIT_COMMIT_SHA || "";
  const out = (r) => {
    const code = r.ok || gateOff ? 0 : 1;
    const steps = (r.steps || []).map((s) => `${s.ok ? "ok  " : "FAIL"} ${s.name}`).join("\n  ");
    log.log(`[predeploy] ${r.ok ? "Deployment allowed" : gateOff ? "Check failed, but the gate is off (ASH_PREDEPLOY_GATE=off): continuing" : "Deployment blocked"}${r.why ? `: ${r.why}` : ""}${steps ? `\n  ${steps}` : ""}`);
    return { ...r, code };
  };
  const storage = pickStorage(env, root);
  if (!given && storage.onRailway && storage.kind !== "postgres") {
    // a volume isn't mounted while Railway runs this step: the backup taken when the new version starts (and its
    // verification) covers a file store instead
    return out({ ok: true, skipped: "file store", why: "the data is in a file on a volume, which is backed up when the new version starts", steps: [] });
  }

  let store = given;
  const pending = [];
  for (let i = 1; !store && i <= tries; i++) {
    try { store = await openStore({ databaseUrl: storage.databaseUrl, file: storage.file }); await store.ping?.(); }
    catch (e) { store = null; log.log(`[predeploy] The database didn't answer (try ${i} of ${tries}): ${String(e.message).slice(0, 120)}`); if (i < tries) await sleep(wait * i); }
  }
  if (!store) return out({ ok: false, why: "the database couldn't be reached", steps: [{ name: "database reachable", ok: false }] });

  try {
    // the same layers the server puts on the store, so sealed email, records and backups open as they do there
    const secret = env.SESSION_SECRET || (await store.getMeta("sessionSecret")) || randomBytes(32).toString("hex");
    const vault = createVault({ tokenKey: env.TOKEN_KEY || "", secret, secretSource: env.SESSION_SECRET ? "env" : "database" });
    if (!store.extRaw) sealExt(store, vault);
    if (!store.recSeal) sealRecords(store, vault, { kinds: DATA_ITEMS });
    const rs = (await store.recSeal.raw.getMeta("recordSeal")) || {};
    store.recSeal.set(!!rs.on);
    store.recSeal.setEver(!!(rs.on || rs.since || rs.job));

    // the encryption key: if it no longer opens the canary, the new version couldn't read what's sealed (read-only check)
    const v = await store.getMeta("vault");
    if (v?.canary) {
      let good = false;
      try { const r = vault.openInfo(v.canary); good = r.value?.ok === "ash-canary"; } catch { good = false; }
      if (!good) {
        const notifier = createNotifier({ store });
        await notifier.event("protect-alert", { what: "predeploy", title: "A deployment was blocked to protect your data", message: "The encryption key (TOKEN_KEY) doesn't open your encrypted data" }).catch(() => {});
        return out({ ok: false, why: "the encryption key (TOKEN_KEY) doesn't open what's encrypted: restore the previous TOKEN_KEY in Railway, then deploy again", steps: [{ name: "encryption key", ok: false }] });
      }
    }

    const notifier = createNotifier({ store });
    const bk = vault.domain("backups");
    const backups = createBackups({ store, persistent: true, version, log: { log: () => {}, error: (...a) => log.log("[predeploy] backup:", String(a.at(-1) ?? "").slice(0, 160)) },
      sealer: { on: () => store.recSeal.on, unreadable: () => store.recSeal.health.unreadable, keyId: bk.keyId, seal: (b, aad) => bk.sealBytes(b, aad), open: (b, aad) => bk.openBytes(b, aad) } });
    // alerts are awaited before the store closes: the process exits right after, and a blocked deploy's alert must land
    const protect = createProtect({ store, backups, vault, version, notify: (d) => { const p = notifier.event("protect-alert", d).catch(() => {}); pending.push(p); return p; } });
    await protect.ensureKey();
    const r = await protect.predeploy({ sealerHealth: () => store.recSeal?.health?.unreadable || 0 });
    return out(r);
  } catch (e) {
    return out({ ok: false, why: `the check couldn't finish (${String(e.message).slice(0, 160)})`, steps: [] });
  } finally {
    await Promise.allSettled(pending);
    if (!given) await store.close?.().catch(() => {});
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = await runPredeploy();
  process.exit(r.code);
}
