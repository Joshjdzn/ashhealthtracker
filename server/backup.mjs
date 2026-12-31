/* ──────────────────────────────────────────────────────────────────────────
   Backups ("rollback points") of everything you've logged and chosen.

   When one is taken:
     · every few hours (3 by default, set in Settings) — if anything changed
     · every time the server starts, i.e. before each update touches data
     · before anything that replaces data: erase, import, review, restore
     · whenever you press "Back up now"
   An unchanged log is never stored twice.

   What's in one: every day (food diary, sleep, lifts, Apple Health),
   saved foods, meals, rewards, goals, training plan, achievement
   settings and history, dashboard defaults, and every Ash HQ record and
   setting (tasks, events, journal, money, home, travel, goals…). What isn't: the password,
   sessions, upload tokens and lookup keys — those are security, not
   data, so a rollback can never lock you out or bring back a token you
   revoked — and the food-lookup caches, which refill themselves.

   Restoring first backs up how things are right now, so any rollback
   can itself be undone.

   Kept: everything from the last 2 days, then the newest of each day for
   30 days, then the newest of each week for 6 months, plus up to 30 you
   made yourself.
   ────────────────────────────────────────────────────────────────────────── */
import { createHash, randomBytes, scryptSync, createCipheriv, createDecipheriv } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KIND_IDS as RECORD_KINDS } from "../js/hq/records.js";
import { gzipSync, gunzipSync } from "node:zlib";

/* Sprint 06: backup security.
   - Every new backup carries a SHA-256 checksum of exactly what's stored ("sum"); loading one checks it first,
     so a damaged backup is refused rather than restored. Backups from before have no checksum and say so.
   - While record encryption is on (sealrec.mjs), a new backup is sealed with its own key ("backups", from
     TOKEN_KEY), bound to its id. It's marked enc and opens only with that key. Older backups stay as they
     were (plain) until you choose "Encrypt older backups"; nothing is deleted.
   - verify(id): checksum, decryption, structure, then a test restore into a separate, temporary store whose
     contents must come back identical. It never touches your data.
   - A protected backup (the one taken before encrypting records) is never pruned.
   - Sealed exports: a backup or your current data as a file encrypted with a passphrase you choose
     (scrypt + AES-256-GCM), for keeping copies anywhere. Import reads it with the same passphrase. */
const SNAP_MAGIC = Buffer.from("ASHB1");
const sha = (b) => createHash("sha256").update(b).digest("hex");
export const SEALED_EXPORT = "ash-hq/sealed-export-1";
const KDF = { N: 65536, r: 8, p: 1 };

export const DATA_META = ["goals", "prefs", "trainingPlan", "grooming", "productsSeeded", "achievementTiers", "achievementCatalog", "achievementLedger", "lastSync", "fieldsSeen", "schema", "notifySettings", "recipesSeeded", "hq", "mailstate"];
// Every Ash HQ record kind is data too: tasks, events, journals, accounts… (js/hq/records.js)
export const DATA_ITEMS = ["food", "meal", "reward", "recipe", "combo", "product", "book", ...RECORD_KINDS];
export const EVERY_HOURS = [0, 1, 3, 6, 12, 24];
export const DEFAULT_EVERY = 3;

const HOUR = 3600_000, DAY = 24 * HOUR;
const CHECK_MS = 10 * 60_000;

/** JSON with object keys sorted, so the same data always hashes the same. */
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

export function summarize(p) {
  const keys = Object.keys(p.days || {}).sort();
  let entries = 0, lifts = 0;
  for (const d of Object.values(p.days || {})) {
    entries += d?.manual?.foods?.length || 0;
    if (d?.manual?.lifts?.length) lifts += 1;
  }
  return {
    days: keys.length, from: keys[0] || null, to: keys.at(-1) || null, entries, liftDays: lifts,
    foods: p.items?.food?.length || 0, meals: p.items?.meal?.length || 0, rewards: p.items?.reward?.length || 0,
    recipes: p.items?.recipe?.length || 0, products: p.items?.product?.length || 0,
    records: RECORD_KINDS.reduce((n, k) => n + (p.items?.[k]?.length || 0), 0),
  };
}

// the example recipes alone don't make a log worth backing up; HQ records (tasks, money, journal…) do, Health days or not
export const isEmpty = (p) => !Object.keys(p.days || {}).length && !DATA_ITEMS.some((k) => p.items?.[k]?.some((x) => !x.example));

/** A backup as an export file: the same shape Settings → Export writes, so Import reads it. */
export function toExport(p, takenAt) {
  return {
    format: "ash-health/backup-1", takenAt,
    days: p.days, goals: p.meta?.goals ?? undefined, plan: p.meta?.trainingPlan ?? null, prefs: p.meta?.prefs ?? undefined,
    grooming: p.meta?.grooming ?? null,
    library: Object.fromEntries(DATA_ITEMS.map((k) => [`${k}s`, p.items?.[k] || []])),
    hq: p.meta?.hq ?? null,
    achievements: { tiers: p.meta?.achievementTiers ?? {}, ledger: p.meta?.achievementLedger ?? null },
  };
}

/**
 * What a rollback replaces. A backup from before Ash HQ holds no HQ record
 * kinds at all: rolling back to it keeps today's HQ records and settings
 * (it never knew them) and replaces only what it did hold.
 */
export function restoreScope(payload) {
  const items = payload?.items || {};
  const legacy = !RECORD_KINDS.some((k) => k in items);
  return {
    itemKinds: legacy ? DATA_ITEMS.filter((k) => !RECORD_KINDS.includes(k)) : DATA_ITEMS,
    metaKeys: legacy ? DATA_META.filter((k) => k !== "hq") : DATA_META,
  };
}

export function createBackups({ store, persistent = true, version = "", now = () => Date.now(), log = console, sealer = null }) {
  let timer = null;

  async function collect() {
    const d = await store.dump();
    const meta = {};
    for (const k of DATA_META) if (d.meta[k] !== undefined && d.meta[k] !== null) meta[k] = d.meta[k];
    const items = {};
    for (const kind of DATA_ITEMS) items[kind] = (d.items[kind] || []).slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
    return { days: d.days, meta, items };
  }

  const settings = async () => ({ everyHours: DEFAULT_EVERY, ...((await store.getMeta("backupSettings")) || {}) });
  const checked = async (at) => store.setMeta("backupState", { checkedAt: new Date(at).toISOString() });

  /**
   * Take a backup. kind: "auto" (schedule) · "boot" (before an update) ·
   * "safety" (before something replaces data) · "manual".
   * Skips an empty log, and a log identical to the newest backup.
   */
  async function take(reason, { kind = "auto", protect = false, force = false } = {}) {
    const missed = sealer?.unreadable?.() ?? 0;
    const p = await collect();
    if (isEmpty(p)) return { skipped: "empty" };
    // some sealed records won't open (wrong TOKEN_KEY?): a backup now would quietly leave them out, so none is taken
    if ((sealer?.unreadable?.() ?? 0) > missed) { log.error?.("[backup] Skipped: some encrypted records can't be opened with this key."); return { skipped: "unreadable" }; }
    const hash = createHash("sha256").update(canonical(p)).digest("hex");
    const latest = (await store.listSnapshots())[0];
    if (latest?.hash === hash && !force) {
      await checked(now());
      return { skipped: "unchanged", latest };
    }
    const at = now();
    const id = `bk_${at.toString(36)}${randomBytes(3).toString("hex")}`;
    const gz = gzipSync(JSON.stringify(p));
    const sealIt = !!sealer?.on();
    const data = sealIt ? Buffer.concat([SNAP_MAGIC, sealer.seal(gz, `snap|${id}`)]) : gz;
    const info = {
      id, createdAt: new Date(at).toISOString(), reason, kind, version, hash, bytes: data.length, summary: summarize(p),
      fmt: 2, sum: sha(data), ...(sealIt ? { enc: { v: 1, k: sealer.keyId } } : {}), ...(protect ? { protect: true } : {}),
    };
    await store.putSnapshot({ ...info, data });
    await checked(at);
    await prune();
    return { snapshot: info };
  }

  /** A backup's contents, after checking it: checksum (when it has one), then decryption (when sealed). */
  async function load(id) {
    const s = await store.getSnapshot(id);
    if (!s) return null;
    const { data, ...info } = s;
    const bytes = Buffer.from(data);
    if (info.sum && sha(bytes) !== info.sum) throw Object.assign(new Error("This backup is damaged: its checksum doesn't match what was stored, so it wasn't used."), { status: 422, damaged: true });
    let gz = bytes;
    if (info.enc || bytes.subarray(0, 5).equals(SNAP_MAGIC)) {
      if (!sealer) throw Object.assign(new Error("This backup is encrypted, and no key is available to open it."), { status: 409 });
      try { gz = sealer.open(bytes.subarray(5), `snap|${id}`); } catch { throw Object.assign(new Error("This backup is encrypted with a key that isn't available (TOKEN_KEY changed?)."), { status: 409, wrongKey: true }); }
    }
    let payload;
    try { payload = JSON.parse(gunzipSync(gz).toString("utf8")); } catch { throw Object.assign(new Error("This backup can't be read (it isn't a complete backup)."), { status: 422, damaged: true }); }
    return { info, payload };
  }

  /** Roll back to a backup — after backing up the present, so this can be undone. */
  async function restore(id) {
    const found = await load(id);
    if (!found) throw Object.assign(new Error("That backup no longer exists"), { status: 404 });
    const problems = validatePayload(found.payload);
    if (problems.length) throw Object.assign(new Error(`This backup didn't pass its checks (${problems[0]}), so nothing was changed.`), { status: 422 });
    const when = new Date(found.info.createdAt).toISOString().slice(0, 16).replace("T", " ");
    const before = await take(`Before rolling back to ${when} UTC`, { kind: "safety" });
    await store.restore(found.payload, restoreScope(found.payload));
    return { restored: found.info, undo: before.snapshot || before.latest || null };
  }

  /** Thin out old backups (see the header). */
  async function prune() {
    const list = await store.listSnapshots();
    const t = now();
    const keep = new Set(list.slice(0, 3).map((s) => s.id));
    const days = new Set(), weeks = new Set();
    let manual = 0;
    for (const s of list) {
      const at = Date.parse(s.createdAt);
      const age = t - at;
      if (s.protect) { keep.add(s.id); continue; } // the backup taken before encrypting records: never pruned
      if (s.kind === "manual" && manual < 30) { manual += 1; keep.add(s.id); continue; }
      if (age < 2 * DAY) { keep.add(s.id); continue; }
      if (age < 30 * DAY) {
        const day = s.createdAt.slice(0, 10);
        if (!days.has(day)) { days.add(day); keep.add(s.id); }
        continue;
      }
      if (age < 182 * DAY) {
        const week = Math.floor(at / (7 * DAY));
        if (!weeks.has(week)) { weeks.add(week); keep.add(s.id); }
      }
    }
    const drop = list.filter((s) => !keep.has(s.id)).map((s) => s.id);
    if (drop.length) await store.deleteSnapshots(drop);
  }

  /** Called every 10 minutes: takes the scheduled backup once it's due. */
  async function tick() {
    const { everyHours } = await settings();
    if (!everyHours) return null;
    const latest = (await store.listSnapshots())[0];
    const state = (await store.getMeta("backupState")) || {};
    const last = Math.max(latest ? Date.parse(latest.createdAt) : 0, state.checkedAt ? Date.parse(state.checkedAt) : 0);
    if (now() - last < everyHours * HOUR) return null;
    return take(`Every ${everyHours} hour${everyHours === 1 ? "" : "s"}`, { kind: "auto" });
  }

  function start() {
    if (timer) return;
    const run = () => tick().catch((e) => log.error("[backup] scheduled backup failed:", e.message));
    run();
    timer = setInterval(run, CHECK_MS);
    timer.unref?.();
  }
  function stop() { clearInterval(timer); timer = null; }

  async function status() {
    const list = await store.listSnapshots();
    const { everyHours } = await settings();
    const state = (await store.getMeta("backupState")) || {};
    const latest = list[0] || null;
    const base = Math.max(latest ? Date.parse(latest.createdAt) : 0, state.checkedAt ? Date.parse(state.checkedAt) : 0);
    return {
      persistent, everyHours, choices: EVERY_HOURS,
      lastAt: latest?.createdAt || null, checkedAt: state.checkedAt || null,
      nextAt: everyHours && base ? new Date(base + everyHours * HOUR).toISOString() : null,
      count: list.length, snapshots: list,
    };
  }

  /** A backup that could refill an empty log, if the log is empty. */
  async function recovery() {
    if (!isEmpty(await store.dump())) return null;
    const best = (await store.listSnapshots()).find((s) => s.summary?.days > 0 || s.summary?.foods > 0 || s.summary?.records > 0);
    return best ? { id: best.id, createdAt: best.createdAt, summary: best.summary } : null;
  }

  async function setEvery(everyHours) {
    if (!EVERY_HOURS.includes(everyHours)) throw Object.assign(new Error("Pick one of the listed schedules"), { status: 400 });
    await store.setMeta("backupSettings", { everyHours });
    return status();
  }

  /**
   * Check a backup without touching your data: checksum, decryption, structure, and a test restore into a
   * separate temporary store whose contents must come back the same. → { ok, checks: [{ name, ok, detail }] }
   */
  async function verify(id) {
    const checks = [];
    const add = (name, ok, detail = "") => { checks.push({ name, ok, detail }); return ok; };
    const s = (await store.listSnapshots()).find((x) => x.id === id);
    if (!s) return { ok: false, checks: [{ name: "exists", ok: false, detail: "That backup no longer exists" }] };
    let found;
    try { found = await load(id); } catch (e) { add(e.damaged ? "checksum and format" : "decryption", false, e.message); return { ok: false, checks, info: s }; }
    add("checksum", true, s.sum ? "matches what was stored" : "none recorded (taken before checksums)");
    add("encryption", true, s.enc ? "opened with the current key" : "not encrypted");
    const problems = validatePayload(found.payload);
    if (!add("structure", !problems.length, problems.length ? problems.slice(0, 3).join("; ") : `${Object.keys(found.payload.days || {}).length} days, ${Object.values(found.payload.items || {}).reduce((n, l) => n + (l?.length || 0), 0)} records`)) return { ok: false, checks, info: s };
    if (s.hash) add("contents", createHash("sha256").update(canonical(found.payload)).digest("hex") === s.hash, "the same as when it was taken");
    // a test restore, somewhere else entirely
    const dir = await mkdtemp(join(tmpdir(), "ash-verify-"));
    try {
      const { openStore } = await import("./db.mjs");
      const temp = await openStore({ file: join(dir, "verify.json") });
      try {
        const scope = restoreScope(found.payload);
        await temp.restore(found.payload, scope);
        const back = await temp.dump();
        const same = canonical(found.payload.days || {}) === canonical(back.days || {})
          && scope.itemKinds.every((k) => canonical((found.payload.items?.[k] || []).slice().sort((a, b) => String(a.id).localeCompare(String(b.id)))) === canonical((back.items?.[k] || []).slice().sort((a, b) => String(a.id).localeCompare(String(b.id)))))
          && scope.metaKeys.every((k) => canonical(found.payload.meta?.[k] ?? null) === canonical(back.meta?.[k] ?? null));
        add("test restore", same, same ? "restored into a separate store and read back identically" : "the restored copy differed");
      } finally { await temp.close(); }
    } catch (e) { add("test restore", false, e.message); } finally { await rm(dir, { recursive: true, force: true }); }
    const ok = checks.every((c) => c.ok);
    return { ok, checks, info: s, at: new Date(now()).toISOString() };
  }

  /** Seal backups taken before record encryption (or while it was off) in place, each checked. Deletes nothing. */
  async function sealOlder() {
    if (!sealer) throw Object.assign(new Error("No key to encrypt with"), { status: 409 });
    let sealed = 0, skipped = 0;
    const failed = [];
    for (const info of await store.listSnapshots()) {
      if (info.enc) { skipped += 1; continue; }
      const s = await store.getSnapshot(info.id);
      const bytes = Buffer.from(s.data);
      if (info.sum && sha(bytes) !== info.sum) { failed.push({ id: info.id, why: "damaged (checksum)" }); continue; }
      const box = Buffer.concat([SNAP_MAGIC, sealer.seal(bytes, `snap|${info.id}`)]);
      if (!sealer.open(box.subarray(5), `snap|${info.id}`).equals(bytes)) { failed.push({ id: info.id, why: "didn't check out" }); continue; }
      const { data, ...rest } = s;
      const next = { ...rest, fmt: 2, sum: sha(box), bytes: box.length, enc: { v: 1, k: sealer.keyId } };
      await store.replaceSnapshot({ ...next, data: box });
      try { await load(info.id); sealed += 1; } catch (e) { await store.replaceSnapshot({ ...rest, data }); failed.push({ id: info.id, why: e.message }); }
    }
    return { sealed, skipped, failed };
  }

  return { take, load, restore, prune, tick, start, stop, status, recovery, setEvery, collect, verify, sealOlder };
}

const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** A backup's shape checked before it's restored or trusted: dates, records with ids, known kinds. → problems. */
export function validatePayload(p) {
  const out = [];
  if (!p || typeof p !== "object") return ["not a backup"];
  if (!p.days || typeof p.days !== "object" || Array.isArray(p.days)) out.push("no days");
  else for (const [k, d] of Object.entries(p.days)) { if (!KEY_RE.test(k)) { out.push(`a day named “${String(k).slice(0, 20)}”`); break; } if (!d || typeof d !== "object") { out.push(`day ${k} isn't readable`); break; } }
  if (p.items && typeof p.items === "object") {
    for (const [kind, list] of Object.entries(p.items)) {
      if (!DATA_ITEMS.includes(kind)) { out.push(`an unknown kind “${String(kind).slice(0, 20)}”`); continue; }
      if (!Array.isArray(list)) { out.push(`${kind} isn't a list`); continue; }
      if (list.some((x) => !x || typeof x !== "object" || typeof x.id !== "string" || !x.id)) out.push(`a ${kind} without an id`);
    }
  }
  if (p.meta && (typeof p.meta !== "object" || Array.isArray(p.meta))) out.push("settings aren't readable");
  return out;
}

/** An export file sealed with a passphrase. The passphrase is never stored; without it the file can't be opened. */
export function sealExport(doc, passphrase, { now = Date.now() } = {}) {
  const salt = randomBytes(16), iv = randomBytes(12);
  const key = scryptSync(String(passphrase), salt, 32, { ...KDF, maxmem: 160 * 1024 * 1024 });
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(SEALED_EXPORT));
  const data = Buffer.concat([c.update(gzipSync(JSON.stringify(doc))), c.final()]);
  return {
    format: SEALED_EXPORT, note: "An Ash HQ export encrypted with your passphrase. Import it in Ash HQ → Settings → Import, with the same passphrase.",
    takenAt: doc.takenAt || new Date(now).toISOString(), kdf: { alg: "scrypt", ...KDF, salt: salt.toString("base64") }, cipher: "aes-256-gcm",
    iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64"),
  };
}
export const isSealedExport = (o) => !!o && typeof o === "object" && o.format === SEALED_EXPORT && typeof o.data === "string";
export function openSealedExport(o, passphrase) {
  if (!isSealedExport(o)) throw Object.assign(new Error("That isn't a sealed Ash HQ export"), { status: 400 });
  const k = o.kdf || {};
  if (k.alg !== "scrypt" || ![k.N, k.r, k.p].every((x) => Number.isInteger(x) && x > 0) || k.N > 1 << 20 || k.r > 16 || k.p > 4) throw Object.assign(new Error("That export uses settings Ash HQ doesn't accept"), { status: 400 });
  try {
    const key = scryptSync(String(passphrase ?? ""), Buffer.from(k.salt, "base64"), 32, { N: k.N, r: k.r, p: k.p, maxmem: 300 * 1024 * 1024 });
    const d = createDecipheriv("aes-256-gcm", key, Buffer.from(o.iv, "base64"));
    d.setAAD(Buffer.from(SEALED_EXPORT));
    d.setAuthTag(Buffer.from(o.tag, "base64"));
    return JSON.parse(gunzipSync(Buffer.concat([d.update(Buffer.from(o.data, "base64")), d.final()])).toString("utf8"));
  } catch { throw Object.assign(new Error("That passphrase doesn't open this export (or the file is damaged)."), { status: 401 }); }
}
