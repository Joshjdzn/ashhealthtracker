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

   Data protection (after Sprint 12, server/protect.mjs): each backup also
   carries an inventory (counts and fingerprints per kind, never contents);
   the newest of each month is kept for 24 months; backups taken before a
   deployment are pinned for 90 days and those before a data-format change
   are kept for good; a storage budget thins the oldest tiers first; the
   newest verified backup is never thinned; and backups that existed before
   this policy (its "since" date) are never thinned automatically. A restore
   can keep everything created or changed after the backup ("keep-newer").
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
export const BUDGET_MB = [256, 512, 1024, 2048, 4096];
export const DEFAULT_BUDGET_MB = 1024;
/** Bump when a deployment rewrites stored data: the backup before it is then kept for good ("premigration"). */
export const DATA_FORMAT = 13;
export const PIN_DAYS = 90;
export const MAX_PREMIGRATION = 3;

const HOUR = 3600_000, DAY = 24 * HOUR;
const CHECK_MS = 10 * 60_000;

/** JSON with object keys sorted, so the same data always hashes the same. */
/** Like canonical, but as JSON sees it (undefined object values dropped, undefined in arrays as null), so a
 *  fingerprint taken before a backup is written matches the one taken after it's read back. */
function canonJ(v) {
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? "null" : canonJ(x))).join(",")}]`;
  if (v && typeof v === "object") { if (typeof v.toJSON === "function") return canonJ(v.toJSON()); return `{${Object.keys(v).filter((k) => v[k] !== undefined && typeof v[k] !== "function").sort().map((k) => `${JSON.stringify(k)}:${canonJ(v[k])}`).join(",")}}`; }
  return JSON.stringify(v ?? null);
}
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

const fp16 = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);
/**
 * What a backup holds, without what it says: per kind, how many and a fingerprint over every record's id and
 * content (sorted), so two copies can be compared record by record without reading either. Days and settings too;
 * files by their checksums. The same standard as Specular HQ's and Entertainment OS's inventories.
 */
export function inventory(p, files = null) {
  const kinds = {};
  for (const k of DATA_ITEMS) {
    const list = p.items?.[k] || [];
    if (!list.length) continue;
    kinds[k] = { n: list.length, fp: fp16(list.map((x) => `${x.id}:${fp16(canonJ(x))}`).sort().join("\n")) };
  }
  const dayKeys = Object.keys(p.days || {}).sort();
  const metaKeys = Object.keys(p.meta || {}).filter((k) => p.meta[k] != null).sort();
  const inv = {
    kinds,
    days: { n: dayKeys.length, fp: fp16(dayKeys.map((k) => `${k}:${fp16(canonJ(p.days[k]))}`).join("\n")) },
    meta: { n: metaKeys.length, fp: fp16(metaKeys.map((k) => `${k}:${fp16(canonJ(p.meta[k]))}`).join("\n")) },
    records: Object.values(kinds).reduce((n, x) => n + x.n, 0),
  };
  if (files) inv.files = Object.fromEntries(Object.entries(files).map(([k, list]) => [k, { n: list.length, bytes: list.reduce((a, f) => a + (f.size || 0), 0), fp: fp16(list.map((f) => `${f.id}:${f.sha || ""}`).sort().join("\n")) }]));
  return inv;
}
/** Two inventories compared: → [] when identical, else what differs (kind names and counts only). */
export function compareInventory(a, b) {
  const out = [];
  if (!a || !b) return ["an inventory is missing"];
  for (const k of new Set([...Object.keys(a.kinds || {}), ...Object.keys(b.kinds || {})])) {
    const x = a.kinds?.[k], y = b.kinds?.[k];
    if (!x || !y) out.push(`${k}: ${x?.n || 0} vs ${y?.n || 0}`);
    else if (x.n !== y.n || x.fp !== y.fp) out.push(`${k}: ${x.n === y.n ? `${x.n} records, contents differ` : `${x.n} vs ${y.n}`}`);
  }
  for (const part of ["days", "meta"]) if (a[part]?.fp !== b[part]?.fp) out.push(`${part === "meta" ? "settings" : "days"}: ${a[part]?.n ?? 0} vs ${b[part]?.n ?? 0}${a[part]?.n === b[part]?.n ? ", contents differ" : ""}`);
  return out;
}

const WEEK = 7 * 24 * 3600_000;
/**
 * Which backups to keep (pure; tested). → { keep: Map(id → why), drop: [ids], over, bytes }
 * why: legacy · protected · premigration · pinned · recent · manual · daily · weekly · monthly · verified.
 * Never drops: a backup from before the policy, a protected or pinned one, the newest verified one, or the last one.
 */
export function retentionPlan(list, { t, since = null, budgetBytes = Infinity, verified = new Set() }) {
  const keep = new Map();
  const sorted = list.slice().sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const days = new Set(), weeks = new Set(), months = new Set();
  let manual = 0, premig = 0;
  sorted.forEach((s, i) => {
    const at = Date.parse(s.createdAt), age = t - at;
    if (since && at < Date.parse(since)) return keep.set(s.id, "legacy");
    // the newest three pre-migration copies are kept for good; older ones fall back to the ordinary tiers
    if (s.protect && s.tag === "premigration") { if (premig < MAX_PREMIGRATION) { premig += 1; return keep.set(s.id, "premigration"); } }
    else if (s.protect) return keep.set(s.id, "protected");
    if (s.pinUntil && Date.parse(s.pinUntil) > t) return keep.set(s.id, "pinned");
    if (i < 3 || age < 2 * DAY) return keep.set(s.id, "recent");
    if (s.kind === "manual" && manual < 30) { manual += 1; return keep.set(s.id, "manual"); }
    if (age < 30 * DAY) { const d = s.createdAt.slice(0, 10); if (!days.has(d)) { days.add(d); keep.set(s.id, "daily"); } return; }
    if (age < 26 * WEEK) { const w = Math.floor(at / WEEK); if (!weeks.has(w)) { weeks.add(w); keep.set(s.id, "weekly"); } return; }
    if (age < 731 * DAY) { const m = s.createdAt.slice(0, 7); if (!months.has(m)) { months.add(m); keep.set(s.id, "monthly"); } }
  });
  const newestVerified = sorted.find((s) => verified.has(s.id));
  if (newestVerified) keep.set(newestVerified.id, keep.get(newestVerified.id) === "legacy" ? "legacy" : "verified");
  if (!keep.size && sorted.length) keep.set(sorted[0].id, "recent");
  // the storage budget thins the oldest ordinary tiers first; never the untouchable ones
  let bytes = sorted.filter((s) => keep.has(s.id)).reduce((a, s) => a + (s.bytes || 0), 0);
  const thinnable = ["monthly", "weekly", "daily"];
  for (const tier of thinnable) {
    for (const s of sorted.slice().reverse()) {
      if (bytes <= budgetBytes) break;
      if (keep.get(s.id) !== tier || keep.size <= 1) continue;
      keep.delete(s.id); bytes -= s.bytes || 0;
    }
  }
  return { keep, drop: sorted.filter((s) => !keep.has(s.id)).map((s) => s.id), over: bytes > budgetBytes, bytes };
}

/**
 * A restore that keeps newer work (pure; tested). Records changed or created after the backup stay as they are now;
 * records the backup has that are gone now come back; a day that differs and can't be dated is left as it is now.
 * → { payload (what to write), counts }
 */
export function mergeKeepNewer(live, backup, backupAt, { settings = false, scope = null } = {}) {
  const t = Date.parse(backupAt);
  const stamp = (x) => Date.parse(x?.updatedAt || x?.createdAt || "") || null;
  const counts = { back: 0, olderReplaced: 0, keptNewer: 0, keptOnlyNow: 0, unchanged: 0, daysBack: 0, daysKept: 0 };
  const items = {};
  for (const kind of scope?.itemKinds || [...new Set([...Object.keys(live.items || {}), ...Object.keys(backup.items || {})])]) {
    const now = new Map((live.items?.[kind] || []).map((x) => [x.id, x]));
    const then = new Map((backup.items?.[kind] || []).map((x) => [x.id, x]));
    const out = [];
    for (const [id, b] of then) {
      const l = now.get(id);
      if (!l) { out.push(b); counts.back += 1; continue; }
      if (canonical(l) === canonical(b)) { out.push(l); counts.unchanged += 1; continue; }
      const ls = stamp(l);
      if (ls != null && ls <= t) { out.push(b); counts.olderReplaced += 1; } else { out.push(l); counts.keptNewer += 1; }
    }
    for (const [id, l] of now) if (!then.has(id)) { out.push(l); counts.keptOnlyNow += 1; }
    items[kind] = out.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  }
  const days = { ...(live.days || {}) };
  for (const [k, d] of Object.entries(backup.days || {})) {
    if (!(k in days)) { days[k] = d; counts.daysBack += 1; } else if (canonical(days[k]) !== canonical(d)) counts.daysKept += 1;
  }
  const meta = settings ? { ...(live.meta || {}), ...(backup.meta || {}) } : { ...(live.meta || {}) };
  return { payload: { days, meta, items }, counts };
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

  const settings = async () => ({ everyHours: DEFAULT_EVERY, budgetMB: DEFAULT_BUDGET_MB, ...((await store.getMeta("backupSettings")) || {}) });
  const checked = async (at) => store.setMeta("backupState", { checkedAt: new Date(at).toISOString() });

  /**
   * Take a backup. kind: "auto" (schedule) · "boot" (before an update) ·
   * "safety" (before something replaces data) · "manual".
   * Skips an empty log, and a log identical to the newest backup.
   */
  async function take(reason, { kind = "auto", protect = false, force = false, pinDays = 0, tag = "" } = {}) {
    const missed = sealer?.unreadable?.() ?? 0;
    const p = await collect();
    if (isEmpty(p)) return { skipped: "empty" };
    // some sealed records won't open (wrong TOKEN_KEY?): a backup now would quietly leave them out, so none is taken
    if ((sealer?.unreadable?.() ?? 0) > missed) { log.error?.("[backup] Skipped: some encrypted records can't be opened with this key."); return { skipped: "unreadable" }; }
    const hash = createHash("sha256").update(canonical(p)).digest("hex");
    const latest = (await store.listSnapshots())[0];
    // unchanged since the newest backup: nothing new is taken, unless a protected copy was asked for and that one isn't
    if (latest?.hash === hash && !force && !(protect && !latest.protect)) {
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
      inv: inventory(p), dataFormat: DATA_FORMAT, ...(pinDays ? { pinUntil: new Date(at + pinDays * DAY).toISOString() } : {}), ...(tag ? { tag } : {}),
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

  /**
   * Roll back to a backup — after backing up the present, so this can be undone.
   * mode "replace": everything in the backup's scope becomes the backup (changes since are in the safety backup).
   * mode "keep-newer": bring back what's gone and older versions, keep anything created or changed after it.
   */
  async function restore(id, { mode = "replace", settings = true } = {}) {
    const found = await load(id);
    if (!found) throw Object.assign(new Error("That backup no longer exists"), { status: 404 });
    const problems = validatePayload(found.payload);
    if (problems.length) throw Object.assign(new Error(`This backup didn't pass its checks (${problems[0]}), so nothing was changed.`), { status: 422 });
    if (found.info.inv && compareInventory(found.info.inv, inventory(found.payload)).length) throw Object.assign(new Error("This backup's records don't match the fingerprints taken with it, so nothing was changed."), { status: 422, damaged: true });
    const when = new Date(found.info.createdAt).toISOString().slice(0, 16).replace("T", " ");
    const before = await take(`Before ${mode === "keep-newer" ? "restoring from" : "rolling back to"} ${when} UTC`, { kind: "safety", force: true });
    if (before.skipped && before.skipped !== "empty") throw Object.assign(new Error("A safety backup of how things are now couldn't be made, so nothing was changed."), { status: 409 });
    const scope = restoreScope(found.payload);
    let counts = null;
    if (mode === "keep-newer") {
      const merged = mergeKeepNewer(await collect(), found.payload, found.info.createdAt, { settings, scope });
      counts = merged.counts;
      await store.restore(merged.payload, scope);
    } else await store.restore(found.payload, scope);
    return { restored: found.info, mode, counts, undo: before.snapshot || before.latest || null };
  }

  /** What a restore would change, in counts only (nothing is written). */
  async function preview(id, { mode = "keep-newer", settings = false } = {}) {
    const found = await load(id);
    if (!found) throw Object.assign(new Error("That backup no longer exists"), { status: 404 });
    const scope = restoreScope(found.payload);
    const live = await collect();
    if (mode === "keep-newer") return { mode, counts: mergeKeepNewer(live, found.payload, found.info.createdAt, { settings, scope }).counts };
    const lost = scope.itemKinds.reduce((n, k) => { const ids = new Set((found.payload.items?.[k] || []).map((x) => x.id)); return n + (live.items?.[k] || []).filter((x) => !ids.has(x.id)).length; }, 0);
    return { mode, counts: { records: inventory(found.payload).records, days: Object.keys(found.payload.days || {}).length, recordsOnlyNow: lost, daysOnlyNow: Object.keys(live.days || {}).filter((k) => !(k in (found.payload.days || {}))).length } };
  }

  /** The policy's start: backups from before it are never thinned automatically. Set once, atomically. */
  async function policy() {
    const at = new Date(now()).toISOString();
    if (store.updateMeta) { const r = await store.updateMeta("backupPolicy", (cur) => (cur?.since ? undefined : { v: 1, since: at })); return r.value || (await store.getMeta("backupPolicy")); }
    let p = await store.getMeta("backupPolicy");
    if (!p?.since) { p = { v: 1, since: at }; await store.setMeta("backupPolicy", p); }
    return p;
  }
  const verifiedMap = async () => (await store.getMeta("backupChecks")) || {};
  async function plan(list = null) {
    const all = list || (await store.listSnapshots());
    const { budgetMB } = await settings();
    const checks = await verifiedMap();
    return retentionPlan(all, { t: now(), since: (await policy()).since, budgetBytes: (budgetMB || DEFAULT_BUDGET_MB) * 1024 * 1024, verified: new Set(Object.keys(checks).filter((id) => checks[id]?.ok)) });
  }
  /** Thin out old backups (see the header and retentionPlan). → the ids removed */
  async function prune() {
    const p = await plan();
    if (p.drop.length) await store.deleteSnapshots(p.drop);
    return p.drop;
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
    const p = await plan(list);
    const checks = await verifiedMap();
    const { budgetMB } = await settings();
    return {
      persistent, everyHours, choices: EVERY_HOURS, budgetMB: budgetMB || DEFAULT_BUDGET_MB, budgetChoices: BUDGET_MB,
      lastAt: latest?.createdAt || null, checkedAt: state.checkedAt || null,
      nextAt: everyHours && base ? new Date(base + everyHours * HOUR).toISOString() : null,
      count: list.length, bytes: list.reduce((a, s) => a + (s.bytes || 0), 0), overBudget: p.over, policySince: (await policy()).since,
      snapshots: list.map((s) => ({ ...s, tier: p.keep.get(s.id) || "leaving", verified: checks[s.id] ? !!checks[s.id].ok : null, verifiedAt: checks[s.id]?.at || null })),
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
    await store.setMeta("backupSettings", { ...((await store.getMeta("backupSettings")) || {}), everyHours });
    return status();
  }
  async function setBudget(budgetMB) {
    if (!BUDGET_MB.includes(budgetMB)) throw Object.assign(new Error("Pick one of the listed sizes"), { status: 400 });
    await store.setMeta("backupSettings", { ...((await store.getMeta("backupSettings")) || {}), budgetMB });
    return status();
  }
  /** Remember a verification result (the newest verified backup is never thinned). */
  async function markChecked(id, ok, at = new Date(now()).toISOString()) {
    const ids = new Set((await store.listSnapshots()).map((s) => s.id));
    const upd = (cur) => Object.fromEntries(Object.entries({ ...(cur || {}), [id]: { ok, at } }).filter(([k]) => ids.has(k)));
    if (store.updateMeta) await store.updateMeta("backupChecks", upd); else await store.setMeta("backupChecks", upd(await store.getMeta("backupChecks")));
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
    try { found = await load(id); } catch (e) { add(e.damaged ? "checksum and format" : "decryption", false, e.message); await markChecked(id, false).catch(() => {}); return { ok: false, checks, info: s }; }
    add("checksum", true, s.sum ? "matches what was stored" : "none recorded (taken before checksums)");
    add("encryption", true, s.enc ? "opened with the current key" : "not encrypted");
    const problems = validatePayload(found.payload);
    if (!add("structure", !problems.length, problems.length ? problems.slice(0, 3).join("; ") : `${Object.keys(found.payload.days || {}).length} days, ${Object.values(found.payload.items || {}).reduce((n, l) => n + (l?.length || 0), 0)} records`)) return { ok: false, checks, info: s };
    if (s.hash) add("contents", createHash("sha256").update(canonical(found.payload)).digest("hex") === s.hash, "the same as when it was taken");
    const invNow = inventory(found.payload);
    if (s.inv) { const diff = compareInventory(s.inv, invNow); add("fingerprints", !diff.length, diff.length ? diff.slice(0, 3).join("; ") : `${invNow.records} records in ${Object.keys(invNow.kinds).length} kinds match their fingerprints`); }
    else add("fingerprints", true, "none recorded (taken before fingerprints)");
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
        const backInv = inventory({ days: back.days, meta: Object.fromEntries(scope.metaKeys.map((k) => [k, back.meta?.[k]])), items: Object.fromEntries(scope.itemKinds.map((k) => [k, (back.items?.[k] || []).slice().sort((a, b) => String(a.id).localeCompare(String(b.id)))])) });
        const invSame = !compareInventory({ ...invNow, meta: { fp: "" } }, { ...backInv, meta: { fp: "" } }).length;
        add("test restore", same && invSame, same && invSame ? "restored into a separate store and read back identically, record by record" : "the restored copy differed");
      } finally { await temp.close(); }
    } catch (e) { add("test restore", false, e.message); } finally { await rm(dir, { recursive: true, force: true }); }
    const ok = checks.every((c) => c.ok);
    const at = new Date(now()).toISOString();
    await markChecked(id, ok, at).catch(() => {});
    return { ok, checks, info: s, at };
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

  return { take, load, restore, preview, prune, plan, policy, tick, start, stop, status, recovery, setEvery, setBudget, markChecked, collect, verify, sealOlder, settings };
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
