/* ──────────────────────────────────────────────────────────────────────────
   Migrations: the one place where a new version rewrites stored data.

   Every change that rewrites stored data is a step in MIGRATIONS. The server runs them at start-up (server/app.mjs),
   after the start-up backup. Before that, the deployment gate (scripts/predeploy.mjs → protect.predeploy) runs the
   same steps on an isolated copy of production restored from the verified pre-deployment backup (rehearseMigrations):
   a temporary file store with no server, no jobs, no network. The deployment is stopped if the rehearsal shows that

   - a record or a day that existed before is gone afterwards, or
   - the data afterwards isn't readable by this version, or
   - records or days changed although DATA_FORMAT (server/backup.mjs) wasn't raised. Raising it is what makes the
     gate keep a pre-migration backup for good, so a rewrite without it is refused.

   After the real start-up, the server checks again that every record and day is still there (postMigrationCheck) and
   alerts the owner if not; it never restores anything by itself.

   To add a migration: append a step (give it an id and a short note), make it idempotent (it runs at every start),
   raise DATA_FORMAT, and add a test. Messages here carry counts and kind names only, never record content or ids.
   ────────────────────────────────────────────────────────────────────────── */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrateDay } from "../js/sources.js";
import { DATA_ITEMS, validatePayload, restoreScope } from "./backup.mjs";
import { upgradeGrooming } from "./groomupgrade.mjs";

export const MIGRATIONS = [
  {
    id: "days-per-source",
    note: "Days from before Sprint 01 move to per-source buckets (manual, Apple); food and sleep from then await review.",
    async run(store, log) {
      if ((await store.getMeta("schema")) >= 2) return;
      const { days } = await store.getAll();
      const out = {};
      let moved = 0;
      for (const [k, d] of Object.entries(days)) {
        const bucketed = d && typeof d === "object" && ("manual" in d || "apple" in d || "legacy" in d);
        out[k] = bucketed ? d : migrateDay(d);
        if (!bucketed) moved += 1;
      }
      if (moved) await store.replaceDays(out);
      const goals = await store.getMeta("goals");
      if (goals && Array.isArray(goals.tracked)) {
        for (const id of ["active", "exercise"]) if (!goals.tracked.includes(id)) goals.tracked.push(id);
        await store.setMeta("goals", goals);
      }
      await store.setMeta("schema", 2);
      if (moved) log.log?.(`[web] Moved ${moved} days to per-source storage; food and sleep from before await review in Settings.`);
    },
  },
  {
    id: "grooming-v2",
    note: "Grooming version 2: overnight care, scheduled maintenance, new steps and products from today; past days keep their rules.",
    async run(store, log) {
      await upgradeGrooming(store, { log: (m) => log.log?.(m) });
    },
  },
];

/** Run every migration, in order. Each is idempotent. */
export async function runMigrations(store, { log = console } = {}) {
  for (const m of MIGRATIONS) await m.run(store, log);
}

/** The ids of every record (per kind) and every day: what no migration may lose. */
export function idsOf(p) {
  const kinds = {};
  for (const k of DATA_ITEMS) kinds[k] = new Set((p?.items?.[k] || []).map((x) => x?.id).filter(Boolean));
  return { kinds, days: new Set(Object.keys(p?.days || {})) };
}

/** What was there before and isn't after → ["transaction: 2 records", "days: 1"] (counts only). */
export function lostBetween(before, after) {
  const out = [];
  for (const k of Object.keys(before.kinds)) {
    let n = 0;
    for (const id of before.kinds[k]) if (!after.kinds[k]?.has(id)) n += 1;
    if (n) out.push(`${k}: ${n} record${n === 1 ? "" : "s"}`);
  }
  let d = 0;
  for (const k of before.days) if (!after.days.has(k)) d += 1;
  if (d) out.push(`days: ${d}`);
  return out;
}
const total = (ids) => Object.values(ids.kinds).reduce((n, s) => n + s.size, 0);

/* Records and days as text, to see whether a migration changed them (settings may change: migrations keep their own
   bookkeeping there). */
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((y) => [y, x[y]])) : x));
function changedBetween(a, b) {
  const out = [];
  for (const k of DATA_ITEMS) {
    const x = new Map((a.items?.[k] || []).map((r) => [r.id, canon(r)]));
    let n = 0;
    for (const r of b.items?.[k] || []) if (x.has(r.id) && x.get(r.id) !== canon(r)) n += 1;
    if (n) out.push(`${k}: ${n} changed`);
  }
  let d = 0;
  for (const [key, day] of Object.entries(b.days || {})) if (a.days?.[key] !== undefined && canon(a.days[key]) !== canon(day)) d += 1;
  if (d) out.push(`days: ${d} changed`);
  return out;
}

/* The same shape a backup has (server/backup.mjs collect), read from any store. */
async function payloadOf(store, metaKeys) {
  const d = await store.dump();
  const meta = {};
  for (const k of metaKeys) if (d.meta?.[k] != null) meta[k] = d.meta[k];
  const items = {};
  for (const k of DATA_ITEMS) items[k] = (d.items?.[k] || []).slice().sort((x, y) => String(x.id).localeCompare(String(y.id)));
  return { days: d.days || {}, meta, items };
}

/**
 * Rehearse the migrations on an isolated copy. payload: a verified backup's contents. bookkeeping: meta the migrations
 * key on that backups don't carry (e.g. { dataFormat }). formatRaised: this version raises DATA_FORMAT.
 * → { ok, steps: [{ name, ok, detail }], lost, changed, records, days }
 */
export async function rehearseMigrations(payload, { bookkeeping = {}, formatRaised = false, migrations = null, openStore = null } = {}) {
  const steps = [];
  const add = (name, ok, detail = "") => { steps.push({ name, ok, detail }); return ok; };
  const open = openStore || (await import("./db.mjs")).openStore;
  const dir = await mkdtemp(join(tmpdir(), "ash-migrate-"));
  let temp = null;
  try {
    temp = await open({ file: join(dir, "copy.json") });
    const scope = restoreScope(payload);
    await temp.restore(payload, scope);
    for (const [k, v] of Object.entries(bookkeeping)) if (v != null) await temp.setMeta(k, v);
    const before = await payloadOf(temp, scope.metaKeys);
    const quiet = { log: () => {}, warn: () => {}, error: () => {} };
    try {
      if (migrations) for (const m of migrations) await m.run(temp, quiet);
      else await runMigrations(temp, { log: quiet });
      add("migrations ran on the copy", true, `${(migrations || MIGRATIONS).length} step${(migrations || MIGRATIONS).length === 1 ? "" : "s"}`);
    } catch (e) {
      add("migrations ran on the copy", false, String(e.message).slice(0, 160));
      return { ok: false, steps, lost: [], changed: [] };
    }
    const after = await payloadOf(temp, scope.metaKeys);
    const a = idsOf(before), b = idsOf(after);
    const lost = lostBetween(a, b);
    add("every record and day kept", !lost.length, lost.length ? lost.slice(0, 5).join("; ") : `${total(a)} records and ${a.days.size} days`);
    const problems = validatePayload(after);
    add("data readable afterwards", !problems.length, problems.slice(0, 3).join("; "));
    const changed = changedBetween(before, after);
    add("records rewritten only with a new data format", formatRaised || !changed.length,
      changed.length ? `${changed.slice(0, 4).join("; ")}${formatRaised ? " (expected: the data format is raised)" : ": raise DATA_FORMAT in server/backup.mjs so a pre-migration copy is kept"}` : "nothing rewritten");
    return { ok: steps.every((s) => s.ok), steps, lost, changed, records: total(a), days: a.days.size };
  } finally {
    await temp?.close?.().catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
}

/** The names of every stored setting (sign-in, two-step, passkeys, connections, keys' canaries…): names only. */
export const metaNamesOf = (dump) => new Set(Object.keys(dump?.meta || {}).filter((k) => dump.meta[k] != null));

/**
 * After the real start-up migrations: is everything that was there before still there? pre/post from idsOf; preMeta/
 * postMeta from metaNamesOf, so a migration that drops sign-in, security or connection settings is caught too (they're
 * never in a backup, by design, so the deploy gate can't rehearse them).
 */
export function postMigrationCheck(pre, post, preMeta = null, postMeta = null) {
  const lost = lostBetween(pre, post);
  if (preMeta && postMeta) {
    const gone = [...preMeta].filter((k) => !postMeta.has(k)).sort();
    if (gone.length) lost.push(`settings: ${gone.slice(0, 6).join(", ")}${gone.length > 6 ? ` and ${gone.length - 6} more` : ""}`);
  }
  return { ok: !lost.length, lost, records: total(pre), days: pre.days.size };
}
