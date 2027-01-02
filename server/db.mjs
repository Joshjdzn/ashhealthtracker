/* ──────────────────────────────────────────────────────────────────────────
   Storage. Postgres when DATABASE_URL is set (Railway), otherwise one JSON
   file on disk — enough to run and test locally without a database.

   Both keep the same shape:
     days  key "YYYY-MM-DD" → { manual: {...}, apple: {...}, legacy: {...} }
           (see js/sources.js — each source writes only its own bucket)
     meta  "goals", "lastSync", "prefs", "tokens", "auth", "sessionSecret", "foodApis",
           "trainingPlan", "achievementTiers", "achievementLedger", …
     items kind + id → data: saved foods ("food"), custom meals ("meal"),
           rewards ("reward"), cached food lookups ("lookup") and AI
           estimates ("estimate")
     snapshots  backups of all of the above, gzipped (see backup.mjs)
     ext   synced copies of outside data (email threads and messages, …), by
           collection + id, with a sort key, search text and tags so pages can
           ask for one bounded, filtered, paginated slice. Never in /api/state
           and never in backups: it comes back from its source.
     blobs files (documents), stored as given (the caller encrypts them)

   dump() and restore() read and write everything at once, for backups.
   ────────────────────────────────────────────────────────────────────────── */
import { readFile, writeFile, mkdir, rename, rm, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { ConflictError, LeaseLostError, revOfPlain, lockOrder, fenceOk, checkExpect, isGuard, atPath, checkGuard, syncResult } from "./storeguard.mjs";

export async function openStore({ databaseUrl, file }) {
  return databaseUrl ? openPg(databaseUrl) : openFile(file);
}

/* ── Postgres ──────────────────────────────────────────────────────────── */

async function openPg(url) {
  const { default: pg } = await import("pg");
  // Railway's private network (and localhost) speak plain TCP; a public
  // database URL gets TLS. PGSSLMODE=disable forces it off.
  const plain = /@(localhost|127\.0\.0\.1)[:/]/.test(url) || /\.railway\.internal[:/]/.test(url)
    || process.env.PGSSLMODE === "disable";
  const pool = new pg.Pool({ connectionString: url, max: 5, ssl: plain ? false : { rejectUnauthorized: false } });
  await pool.query(`
    create table if not exists days (
      key text primary key,
      data jsonb not null,
      updated_at timestamptz not null default now()
    );
    create table if not exists meta (
      k text primary key,
      v jsonb not null
    );
    create table if not exists items (
      kind text not null,
      id text not null,
      data jsonb not null,
      updated_at timestamptz not null default now(),
      primary key (kind, id)
    );
    create table if not exists snapshots (
      id text primary key,
      created_at timestamptz not null,
      info jsonb not null,
      data bytea not null
    );
    create table if not exists photos (
      id text primary key,
      created_at timestamptz not null default now(),
      info jsonb not null,
      data bytea not null
    );
    create table if not exists ext (
      coll text not null,
      id text not null,
      sort text not null default '',
      search text not null default '',
      tags text[] not null default '{}',
      data jsonb not null,
      primary key (coll, id)
    );
    create index if not exists ext_sort on ext (coll, sort desc, id desc);
    create index if not exists ext_tags on ext using gin (tags);
    create table if not exists blobs (
      id text primary key,
      created_at timestamptz not null default now(),
      info jsonb not null,
      data bytea not null
    );
    create table if not exists leases (
      name text primary key,
      holder text not null,
      until bigint not null
    );
    alter table leases add column if not exists fence bigint not null default 0;
  `);

  const tx = async (fn) => {
    const c = await pool.connect();
    try {
      await c.query("begin");
      const r = await fn(c);
      await c.query("commit");
      return r;
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
  };

  /**
   * Sprint 10: take (or extend) a lease and get its fencing token. The token grows every time the lease changes
   * hands (or is taken again after it lapsed or was released), so writes fenced with an old token are refused.
   * → token (≥ 1) or 0 when someone else holds it. One statement, so two processes can't both win.
   */
  const acquire = async (name, holder, ttlMs, at = Date.now()) => {
    const r = await pool.query(`insert into leases (name, holder, until, fence) values ($1, $2, $3, 1)
      on conflict (name) do update set holder = excluded.holder, until = excluded.until,
        fence = case when leases.holder = excluded.holder and leases.until >= $4 then leases.fence else leases.fence + 1 end
      where leases.until < $4 or leases.holder = excluded.holder returning fence`, [name, holder, at + ttlMs, at]);
    return r.rowCount === 1 ? Number(r.rows[0].fence) : 0;
  };

  return {
    kind: "postgres",
    /**
     * Several record writes that succeed or fail together (one transaction): an automation's changes and the history
     * entry that records them can never be saved apart. entries: [{ kind, id, data } | { kind, id, del: true }]
     */
    async putItems(entries, { fence = null, at = Date.now(), revOf = revOfPlain } = {}) {
      await tx(async (c) => {
        // Sprint 10: the checks happen here, with the rows locked, so nothing can change between check and write
        if (fence) {
          const l = (await c.query("select holder, until, fence from leases where name = $1 for update", [fence.name])).rows[0];
          if (!fenceOk(l, fence, at)) throw new LeaseLostError(fence.name, !l ? "released" : l.holder !== fence.holder ? "taken over" : "expired or renewed by another run");
        }
        const conflicts = [];
        // Sprint 12: guards (a configuration revision that must not have moved), checked with the setting locked
        for (const e of entries.filter(isGuard).sort((a, b) => (a.guardMeta < b.guardMeta ? -1 : 1))) {
          const row = (await c.query("select v from meta where k = $1 for update", [e.guardMeta])).rows[0];
          const bad = checkGuard(e, atPath(row?.v ?? null, e.path));
          if (bad) conflicts.push(bad);
        }
        for (const e of lockOrder(entries)) {
          const row = (await c.query("select data from items where kind = $1 and id = $2 for update", [e.kind, e.id])).rows[0];
          const bad = checkExpect(e, row?.data ?? null, revOf);
          if (bad) conflicts.push(bad);
        }
        if (conflicts.length) throw new ConflictError(conflicts);
        for (const e of entries) {
          if (isGuard(e)) continue;
          if (e.meta) await c.query("insert into meta (k, v) values ($1, $2) on conflict (k) do update set v = excluded.v", [e.meta, JSON.stringify(e.value)]);
          else if (e.del) await c.query("delete from items where kind = $1 and id = $2", [e.kind, e.id]);
          else if (e.expect === null) {
            // must not exist: a concurrent insert of the same id can't slip past (no row to lock yet)
            const r = await c.query("insert into items (kind, id, data) values ($1, $2, $3::jsonb) on conflict (kind, id) do nothing", [e.kind, e.id, JSON.stringify(e.data)]);
            if (r.rowCount !== 1) throw new ConflictError([{ kind: e.kind, id: e.id, expected: null, actual: "exists" }]);
          } else await c.query(`insert into items (kind, id, data) values ($1, $2, $3::jsonb)
            on conflict (kind, id) do update set data = excluded.data, updated_at = now()`, [e.kind, e.id, JSON.stringify(e.data)]);
        }
      });
    },
    /**
     * A time-limited lease: true if `holder` now holds `name` (it was free, expired, or already this holder's).
     * One statement, so two processes can't both win. Used so only one worker runs scheduled automation.
     */
    async lease(name, holder, ttlMs, at = Date.now()) { return (await acquire(name, holder, ttlMs, at)) > 0; },
    /** One setting, written only if the fence still holds (job state from a worker that lost its lease is refused). */
    async putMeta(k, v, { fence = null, at = Date.now() } = {}) {
      await tx(async (c) => {
        if (fence) {
          const l = (await c.query("select holder, until, fence from leases where name = $1 for update", [fence.name])).rows[0];
          if (!fenceOk(l, fence, at)) throw new LeaseLostError(fence.name);
        }
        await c.query("insert into meta (k, v) values ($1, $2) on conflict (k) do update set v = excluded.v", [k, JSON.stringify(v)]);
      });
    },
    /**
     * Sprint 12: atomic read-modify-write of one setting (see storeguard.mjs). The key is serialised with a
     * transaction-scoped advisory lock (so a missing row can't be created twice) and the row is locked too, so
     * putItems meta entries and guards wait for it. → { value, written }
     */
    async updateMeta(k, fn, { fence = null, at = Date.now() } = {}) {
      return tx(async (c) => {
        if (fence) {
          const l = (await c.query("select holder, until, fence from leases where name = $1 for update", [fence.name])).rows[0];
          if (!fenceOk(l, fence, at)) throw new LeaseLostError(fence.name);
        }
        await c.query("select pg_advisory_xact_lock(hashtext($1))", [`meta:${k}`]);
        const cur = (await c.query("select v from meta where k = $1 for update", [k])).rows[0]?.v ?? null;
        const next = syncResult(fn(cur == null ? null : structuredClone(cur)));
        if (next === undefined) return { value: cur, written: false };
        await c.query("insert into meta (k, v) values ($1, $2) on conflict (k) do update set v = excluded.v", [k, JSON.stringify(next)]);
        return { value: next, written: true };
      });
    },
    acquireLease: (...a) => acquire(...a), // Sprint 10: the lease and its fencing token (see acquire above)
    /** Extend a lease only if this holder still has it with this token and it hasn't lapsed. → true/false */
    async renewLease(name, holder, token, ttlMs, at = Date.now()) {
      const r = await pool.query("update leases set until = $3 where name = $1 and holder = $2 and fence = $4 and until >= $5", [name, holder, at + ttlMs, token, at]);
      return r.rowCount === 1;
    },
    // released leases keep their row (and token), so the next holder's token is always higher
    async releaseLease(name, holder) { await pool.query("update leases set until = 0 where name = $1 and holder = $2", [name, holder]); },
    async leaseInfo(name) { const r = await pool.query("select holder, until, fence from leases where name = $1", [name]); const x = r.rows[0]; return x && Number(x.until) > 0 ? { holder: x.holder, until: Number(x.until), fence: Number(x.fence) } : null; },
    async getAll() {
      const [d, m] = await Promise.all([
        pool.query("select key, data from days"),
        pool.query("select k, v from meta"),
      ]);
      const days = Object.fromEntries(d.rows.map((r) => [r.key, r.data]));
      const meta = Object.fromEntries(m.rows.map((r) => [r.k, r.v]));
      return { days, goals: meta.goals ?? null, lastSync: meta.lastSync ?? null };
    },
    async getDay(key) {
      const r = await pool.query("select data from days where key = $1", [key]);
      return r.rows[0]?.data ?? null;
    },
    async listItems(kind) {
      const r = await pool.query("select data from items where kind = $1 order by updated_at desc", [kind]);
      return r.rows.map((x) => x.data);
    },
    async getItem(kind, id) {
      const r = await pool.query("select data from items where kind = $1 and id = $2", [kind, id]);
      return r.rows[0]?.data ?? null;
    },
    async putItem(kind, id, data) {
      await pool.query(
        `insert into items (kind, id, data) values ($1, $2, $3::jsonb)
         on conflict (kind, id) do update set data = excluded.data, updated_at = now()`,
        [kind, id, JSON.stringify(data)],
      );
    },
    async deleteItem(kind, id) {
      await pool.query("delete from items where kind = $1 and id = $2", [kind, id]);
    },
    async putDay(key, data) {
      await pool.query(
        `insert into days (key, data) values ($1, $2::jsonb)
         on conflict (key) do update set data = excluded.data, updated_at = now()`,
        [key, JSON.stringify(data)],
      );
    },
    async deleteDay(key) {
      await pool.query("delete from days where key = $1", [key]);
    },
    /** Apple's fields merge into the day's "apple" bucket; manual and legacy are untouched. */
    async mergeApple(days) {
      await tx(async (c) => {
        for (const [key, apple] of Object.entries(days)) {
          await c.query(
            `insert into days (key, data) values ($1, jsonb_build_object('manual', '{}'::jsonb, 'apple', $2::jsonb))
             on conflict (key) do update set
               data = jsonb_set(days.data, '{apple}', coalesce(days.data->'apple', '{}'::jsonb) || $2::jsonb, true),
               updated_at = now()`,
            [key, JSON.stringify(apple)],
          );
        }
      });
    },
    /** Replaces the day's "apple" bucket as given (record encryption merges in the app, then seals); manual stays. */
    async putApple(key, apple) {
      await pool.query(
        `insert into days (key, data) values ($1, jsonb_build_object('manual', '{}'::jsonb, 'apple', $2::jsonb))
         on conflict (key) do update set data = jsonb_set(days.data, '{apple}', $2::jsonb, true), updated_at = now()`,
        [key, JSON.stringify(apple)],
      );
    },
    /** Replaces the day's "manual" bucket only; Apple's data for that day stays. */
    async putManual(key, manual) {
      await pool.query(
        `insert into days (key, data) values ($1, jsonb_build_object('manual', $2::jsonb, 'apple', '{}'::jsonb))
         on conflict (key) do update set data = jsonb_set(days.data, '{manual}', $2::jsonb, true), updated_at = now()`,
        [key, JSON.stringify(manual)],
      );
    },
    async replaceDays(days) {
      await tx(async (c) => {
        await c.query("delete from days");
        for (const [key, data] of Object.entries(days)) {
          await c.query("insert into days (key, data) values ($1, $2::jsonb)", [key, JSON.stringify(data)]);
        }
      });
    },
    async getMeta(k) {
      const r = await pool.query("select v from meta where k = $1", [k]);
      return r.rows[0]?.v ?? null;
    },
    async setMeta(k, v) {
      await pool.query(
        "insert into meta (k, v) values ($1, $2) on conflict (k) do update set v = excluded.v",
        [k, JSON.stringify(v)],
      );
    },
    async ping() {
      await pool.query("select 1");
    },

    /* everything at once, for backups */
    async dump() {
      const [d, m, i] = await Promise.all([
        pool.query("select key, data from days"),
        pool.query("select k, v from meta"),
        pool.query("select kind, data from items"),
      ]);
      const items = {};
      for (const r of i.rows) (items[r.kind] ||= []).push(r.data);
      return {
        days: Object.fromEntries(d.rows.map((r) => [r.key, r.data])),
        meta: Object.fromEntries(m.rows.map((r) => [r.k, r.v])),
        items,
      };
    },
    /** Put back days, the given meta keys and item kinds — all or nothing. */
    async restore({ days, meta, items }, { metaKeys, itemKinds }) {
      await tx(async (c) => {
        await c.query("delete from days");
        for (const [key, data] of Object.entries(days || {})) {
          await c.query("insert into days (key, data) values ($1, $2::jsonb)", [key, JSON.stringify(data)]);
        }
        await c.query("delete from items where kind = any($1)", [itemKinds]);
        for (const kind of itemKinds) {
          for (const data of items?.[kind] || []) {
            await c.query("insert into items (kind, id, data) values ($1, $2, $3::jsonb)", [kind, data.id, JSON.stringify(data)]);
          }
        }
        for (const k of metaKeys) {
          if (meta?.[k] === undefined || meta[k] === null) await c.query("delete from meta where k = $1", [k]);
          else await c.query("insert into meta (k, v) values ($1, $2) on conflict (k) do update set v = excluded.v", [k, JSON.stringify(meta[k])]);
        }
      });
    },
    async putSnapshot({ data, ...info }) {
      await pool.query("insert into snapshots (id, created_at, info, data) values ($1, $2, $3::jsonb, $4)",
        [info.id, info.createdAt, JSON.stringify(info), data]);
    },
    async listSnapshots() {
      const r = await pool.query("select info from snapshots order by created_at desc");
      return r.rows.map((x) => x.info);
    },
    async getSnapshot(id) {
      const r = await pool.query("select info, data from snapshots where id = $1", [id]);
      return r.rows[0] ? { ...r.rows[0].info, data: r.rows[0].data } : null;
    },
    async deleteSnapshot(id) {
      await pool.query("delete from snapshots where id = $1", [id]);
    },
    async deleteSnapshots(ids) {
      await pool.query("delete from snapshots where id = any($1)", [ids]);
    },
    /** Same backup, new bytes and details (sealing an older backup in place; checked by the caller). */
    async replaceSnapshot({ data, ...info }) {
      await pool.query("update snapshots set info = $2::jsonb, data = $3 where id = $1", [info.id, JSON.stringify(info), data]);
    },
    async replacePhoto(info, data) {
      await pool.query("update photos set info = $2::jsonb, data = $3 where id = $1", [info.id, JSON.stringify(info), data]);
    },
    // Progress photos: kept apart from your log, so they never ride along in snapshots or exports.
    async putPhoto(info, data) {
      await pool.query("insert into photos (id, info, data) values ($1, $2::jsonb, $3)", [info.id, JSON.stringify(info), data]);
    },
    async listPhotos() {
      const r = await pool.query("select info from photos order by created_at");
      return r.rows.map((x) => x.info);
    },
    async getPhoto(id) {
      const r = await pool.query("select info, data from photos where id = $1", [id]);
      return r.rows[0] ? { info: r.rows[0].info, data: r.rows[0].data } : null;
    },
    async deletePhoto(id) {
      await pool.query("delete from photos where id = $1", [id]);
    },

    /* synced outside data (see the note at the top) */
    async extPut(coll, rows) {
      if (!rows.length) return;
      await tx(async (c) => {
        for (const r of rows) {
          await c.query(
            `insert into ext (coll, id, sort, search, tags, data) values ($1, $2, $3, $4, $5, $6::jsonb)
             on conflict (coll, id) do update set sort = excluded.sort, search = excluded.search, tags = excluded.tags, data = excluded.data`,
            [coll, r.id, r.sort || "", r.search || "", r.tags || [], JSON.stringify(r.data)],
          );
        }
      });
    },
    /**
     * Sprint 12: write each row only if what's stored is still exactly `expect` (the raw value read earlier). → how
     * many were written. The re-seal migration uses it, so a row changed meanwhile is never reverted to the old copy.
     */
    async extPutIf(coll, rows) {
      let n = 0;
      if (!rows.length) return 0;
      await tx(async (c) => {
        for (const r of rows) {
          const q = await c.query("update ext set sort = $3, search = $4, tags = $5, data = $6::jsonb where coll = $1 and id = $2 and data = $7::jsonb",
            [coll, r.id, r.sort || "", r.search || "", r.tags || [], JSON.stringify(r.data), JSON.stringify(r.expect)]);
          n += q.rowCount;
        }
      });
      return n;
    },
    async extGet(coll, id) {
      const r = await pool.query("select id, sort, tags, data from ext where coll = $1 and id = $2", [coll, id]);
      return r.rows[0] || null;
    },
    async extGetMany(coll, ids) {
      if (!ids.length) return [];
      const r = await pool.query("select id, sort, tags, data from ext where coll = $1 and id = any($2)", [coll, ids]);
      return r.rows;
    },
    async extDelete(coll, ids) {
      if (ids.length) await pool.query("delete from ext where coll = $1 and id = any($2)", [coll, ids]);
    },
    async extDeletePrefix(coll, prefix) {
      await pool.query("delete from ext where coll = $1 and starts_with(id, $2)", [coll, prefix]);
    },
    async extList(coll, o = {}) {
      const { where, args } = extWhere(coll, o);
      const limit = Math.max(1, Math.min(500, o.limit || 50));
      const asc = o.order === "asc";
      if (o.cursor) {
        const [cs, ci] = o.cursor.split("\u0000");
        args.push(cs, ci ?? "");
        where.push(asc ? `(sort, id) > ($${args.length - 1}, $${args.length})` : `(sort, id) < ($${args.length - 1}, $${args.length})`);
      }
      args.push(limit + 1);
      const r = await pool.query(`select id, sort, tags, data from ext where ${where.join(" and ")} order by sort ${asc ? "asc" : "desc"}, id ${asc ? "asc" : "desc"} limit $${args.length}`, args);
      const rows = r.rows.slice(0, limit);
      return { rows, next: r.rows.length > limit ? `${rows.at(-1).sort}\u0000${rows.at(-1).id}` : null };
    },
    /** Ids, sort keys and tags only (no data), every row that matches: cheap enough to reconcile a whole mailbox. */
    async extIds(coll, o = {}) {
      const { where, args } = extWhere(coll, o);
      if (o.ids) { args.push(o.ids); where.push(`id = any($${args.length})`); }
      const r = await pool.query(`select id, sort, tags from ext where ${where.join(" and ")}`, args);
      return r.rows;
    },
    async extCount(coll, o = {}) {
      const { where, args } = extWhere(coll, o);
      const r = await pool.query(`select count(*)::int as n from ext where ${where.join(" and ")}`, args);
      return r.rows[0].n;
    },
    /** How many rows carry each tag that starts with `prefix` (within the filter). */
    async extTagCounts(coll, prefix, o = {}) {
      const { where, args } = extWhere(coll, o);
      args.push(`${prefix}%`);
      const r = await pool.query(`select t, count(*)::int as n from ext, unnest(tags) t where ${where.join(" and ")} and t like $${args.length} group by t`, args);
      return Object.fromEntries(r.rows.map((x) => [x.t, x.n]));
    },

    /* files (documents); the caller encrypts the bytes */
    async putBlob(info, data) {
      await pool.query("insert into blobs (id, info, data) values ($1, $2::jsonb, $3) on conflict (id) do update set info = excluded.info, data = excluded.data", [info.id, JSON.stringify(info), data]);
    },
    async getBlob(id) {
      const r = await pool.query("select info, data from blobs where id = $1", [id]);
      return r.rows[0] ? { info: r.rows[0].info, data: r.rows[0].data } : null;
    },
    async deleteBlob(id) { await pool.query("delete from blobs where id = $1", [id]); },
    async listBlobs() { return (await pool.query("select info from blobs order by created_at desc")).rows.map((r) => r.info); },
    close: () => pool.end(),
  };
}

/** The where clause for an ext query: tags (all), anyTags, notTags, a prefix, a sort range, and words to search for. */
function extWhere(coll, o) {
  const where = ["coll = $1"], args = [coll];
  if (o.tags?.length) { args.push(o.tags); where.push(`tags @> $${args.length}`); }
  if (o.anyTags?.length) { args.push(o.anyTags); where.push(`tags && $${args.length}`); }
  if (o.notTags?.length) { args.push(o.notTags); where.push(`not (tags && $${args.length})`); }
  if (o.prefix) { args.push(o.prefix); where.push(`starts_with(id, $${args.length})`); }
  if (o.since) { args.push(o.since); where.push(`sort >= $${args.length}`); }
  if (o.until) { args.push(o.until); where.push(`sort <= $${args.length}`); }
  for (const w of extWords(o.q)) { args.push(`%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`); where.push(`search like $${args.length}`); }
  return { where, args };
}
export const extWords = (q) => String(q || "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
/** Does a row match an ext query? (the file store's version of extWhere) */
export function extMatch(row, o = {}) {
  const tags = row.tags || [];
  if (o.tags?.some((t) => !tags.includes(t))) return false;
  if (o.anyTags?.length && !o.anyTags.some((t) => tags.includes(t))) return false;
  if (o.notTags?.some((t) => tags.includes(t))) return false;
  if (o.prefix && !row.id.startsWith(o.prefix)) return false;
  if (o.since && (row.sort || "") < o.since) return false;
  if (o.until && (row.sort || "") > o.until) return false;
  const text = row.search || "";
  return extWords(o.q).every((w) => text.includes(w));
}

/* ── JSON file ─────────────────────────────────────────────────────────── */

async function openFile(file) {
  const snapDir = `${file}.backups`;
  const photoDir = `${file}.photos`;
  let doc = { days: {}, meta: {}, items: {} };
  try {
    const parsed = JSON.parse(await readFile(file, "utf8"));
    doc = { days: parsed.days || {}, meta: parsed.meta || {}, items: parsed.items || {} };
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const leases = new Map();
  // Writes queue behind each other so two saves can't interleave; one
  // failed write doesn't stop the ones after it.
  let chain = Promise.resolve();
  const flush = () => {
    chain = chain.catch(() => {}).then(async () => {
      await mkdir(dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      await writeFile(tmp, JSON.stringify(doc));
      await rename(tmp, file);
    });
    return chain;
  };

  // Synced outside data lives in its own file, written at most every 300 ms,
  // so a sync of thousands of messages isn't thousands of full rewrites.
  const extFile = `${file}.ext.json`, blobDir = `${file}.blobs`;
  let ext = null, extTimer = null, extChain = Promise.resolve();
  const extLoad = async () => {
    if (ext) return ext;
    try { ext = JSON.parse(await readFile(extFile, "utf8")); } catch (e) { if (e.code !== "ENOENT") throw e; ext = {}; }
    return ext;
  };
  const extWrite = async () => {
    await mkdir(dirname(extFile), { recursive: true });
    await writeFile(`${extFile}.tmp`, JSON.stringify(ext));
    await rename(`${extFile}.tmp`, extFile);
  };
  const extFlush = () => {
    clearTimeout(extTimer);
    extTimer = setTimeout(() => { extTimer = null; extChain = extChain.catch(() => {}).then(extWrite); }, 300);
    extTimer.unref?.();
  };
  const extRows = async (coll) => Object.values((await extLoad())[coll] || {});
  const pub = (r) => r && { id: r.id, sort: r.sort, tags: r.tags, data: structuredClone(r.data) };
  const extKey = (r) => `${r.sort}\u0000${r.id}`;

  const api = {
    kind: "file",
    async extPut(coll, rows) {
      if (!rows.length) return;
      const c = ((await extLoad())[coll] ||= {});
      for (const r of rows) c[r.id] = { id: r.id, sort: r.sort || "", search: r.search || "", tags: r.tags || [], data: r.data };
      extFlush();
    },
    async extPutIf(coll, rows) {
      const c = ((await extLoad())[coll] ||= {});
      let n = 0;
      for (const r of rows) { const cur = c[r.id]; if (!cur || JSON.stringify(cur.data) !== JSON.stringify(r.expect)) continue; c[r.id] = { id: r.id, sort: r.sort || "", search: r.search || "", tags: r.tags || [], data: r.data }; n += 1; }
      if (n) extFlush();
      return n;
    },
    async extGet(coll, id) { return pub((await extLoad())[coll]?.[id]) || null; },
    async extGetMany(coll, ids) { const c = (await extLoad())[coll] || {}; return ids.map((id) => pub(c[id])).filter(Boolean); },
    async extDelete(coll, ids) { const c = (await extLoad())[coll]; if (c) { for (const id of ids) delete c[id]; extFlush(); } },
    async extDeletePrefix(coll, prefix) { const c = (await extLoad())[coll]; if (c) { for (const id of Object.keys(c)) if (id.startsWith(prefix)) delete c[id]; extFlush(); } },
    async extList(coll, o = {}) {
      const limit = Math.max(1, Math.min(500, o.limit || 50));
      const asc = o.order === "asc";
      let rows = (await extRows(coll)).filter((r) => extMatch(r, o));
      rows.sort((a, b) => (extKey(a) < extKey(b) ? -1 : extKey(a) > extKey(b) ? 1 : 0));
      if (!asc) rows.reverse();
      if (o.cursor) rows = rows.filter((r) => (asc ? extKey(r) > o.cursor : extKey(r) < o.cursor));
      const page = rows.slice(0, limit);
      return { rows: page.map(pub), next: rows.length > limit ? extKey(page.at(-1)) : null };
    },
    async extIds(coll, o = {}) {
      const ids = o.ids ? new Set(o.ids) : null;
      return (await extRows(coll)).filter((r) => (!ids || ids.has(r.id)) && extMatch(r, o)).map((r) => ({ id: r.id, sort: r.sort, tags: [...(r.tags || [])] }));
    },
    async extCount(coll, o = {}) { return (await extRows(coll)).filter((r) => extMatch(r, o)).length; },
    async extTagCounts(coll, prefix, o = {}) {
      const out = {};
      for (const r of await extRows(coll)) if (extMatch(r, o)) for (const t of r.tags || []) if (t.startsWith(prefix)) out[t] = (out[t] || 0) + 1;
      return out;
    },
    async putBlob(info, data) {
      await mkdir(blobDir, { recursive: true });
      await writeFile(join(blobDir, `${info.id}.bin`), data);
      await writeFile(join(blobDir, `${info.id}.json`), JSON.stringify(info));
    },
    async getBlob(id) {
      try { return { info: JSON.parse(await readFile(join(blobDir, `${id}.json`), "utf8")), data: await readFile(join(blobDir, `${id}.bin`)) }; }
      catch (e) { if (e.code === "ENOENT") return null; throw e; }
    },
    async deleteBlob(id) { await rm(join(blobDir, `${id}.bin`), { force: true }); await rm(join(blobDir, `${id}.json`), { force: true }); },
    async listBlobs() {
      let names = [];
      try { names = await readdir(blobDir); } catch (e) { if (e.code !== "ENOENT") throw e; }
      return Promise.all(names.filter((n) => n.endsWith(".json")).map(async (n) => JSON.parse(await readFile(join(blobDir, n), "utf8"))));
    },
    async getAll() {
      return { days: structuredClone(doc.days), goals: doc.meta.goals ?? null, lastSync: doc.meta.lastSync ?? null };
    },
    async getDay(key) { return doc.days[key] ? structuredClone(doc.days[key]) : null; },
    async listItems(kind) {
      return Object.values(doc.items[kind] || {}).sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))).map((x) => structuredClone(x));
    },
    async getItem(kind, id) { return doc.items[kind]?.[id] ? structuredClone(doc.items[kind][id]) : null; },
    async putItem(kind, id, data) { (doc.items[kind] ||= {})[id] = data; await flush(); },
    /**
     * All or nothing, as on Postgres: one file write holds every change; if it fails, memory goes back as it was.
     * The fence and revision checks run in the same synchronous step as the change (nothing else can interleave).
     */
    async putItems(entries, { fence = null, at = Date.now(), revOf = revOfPlain } = {}) {
      if (fence && !fenceOk(leases.get(fence.name), fence, at)) { const l = leases.get(fence.name); throw new LeaseLostError(fence.name, !l || !l.until ? "released" : l.holder !== fence.holder ? "taken over" : "expired or renewed by another run"); }
      const conflicts = [];
      for (const e of entries.filter(isGuard)) { const bad = checkGuard(e, atPath(doc.meta[e.guardMeta] ?? null, e.path)); if (bad) conflicts.push(bad); }
      for (const e of lockOrder(entries)) { const bad = checkExpect(e, doc.items[e.kind]?.[e.id] ?? null, revOf); if (bad) conflicts.push(bad); }
      if (conflicts.length) throw new ConflictError(conflicts);
      entries = entries.filter((e) => !isGuard(e));
      const before = entries.map((e) => (e.meta ? ["\u0000meta", e.meta, doc.meta[e.meta]] : [e.kind, e.id, doc.items[e.kind]?.[e.id]]));
      for (const e of entries) { if (e.meta) doc.meta[e.meta] = e.value; else if (e.del) { if (doc.items[e.kind]) delete doc.items[e.kind][e.id]; } else (doc.items[e.kind] ||= {})[e.id] = e.data; }
      try { if (api.failWrite) api.failWrite(entries); await flush(); } catch (err) {
        for (const [k, id, v] of before.reverse()) {
          if (k === "\u0000meta") { if (v === undefined) delete doc.meta[id]; else doc.meta[id] = v; continue; }
          if (v === undefined) { if (doc.items[k]) delete doc.items[k][id]; } else (doc.items[k] ||= {})[id] = v;
        }
        throw err;
      }
    },
    async putMeta(k, v, { fence = null, at = Date.now() } = {}) {
      if (fence && !fenceOk(leases.get(fence.name), fence, at)) throw new LeaseLostError(fence.name);
      doc.meta[k] = v; await flush();
    },
    /** Sprint 12: atomic read-modify-write of one setting: fn runs synchronously, so nothing can interleave. */
    async updateMeta(k, fn, { fence = null, at = Date.now() } = {}) {
      if (fence && !fenceOk(leases.get(fence.name), fence, at)) throw new LeaseLostError(fence.name);
      const had = doc.meta[k];
      const next = syncResult(fn(had === undefined || had === null ? null : structuredClone(had)));
      if (next === undefined) return { value: had ?? null, written: false };
      doc.meta[k] = structuredClone(next);
      try { await flush(); } catch (err) { if (doc.meta[k] !== undefined && JSON.stringify(doc.meta[k]) === JSON.stringify(next)) { if (had === undefined) delete doc.meta[k]; else doc.meta[k] = had; } throw err; }
      return { value: structuredClone(next), written: true };
    },
    /** Leases within one process (the file store is for local, single-process use), with fencing tokens as on Postgres. */
    async lease(name, holder, ttlMs, at = Date.now()) { return (await api.acquireLease(name, holder, ttlMs, at)) > 0; },
    async acquireLease(name, holder, ttlMs, at = Date.now()) {
      const l = leases.get(name);
      if (l && l.until >= at && l.holder !== holder) return 0;
      const fence = l && l.holder === holder && l.until >= at ? l.fence : (l?.fence || 0) + 1;
      leases.set(name, { holder, until: at + ttlMs, fence });
      return fence;
    },
    async renewLease(name, holder, token, ttlMs, at = Date.now()) {
      const l = leases.get(name);
      if (!l || l.holder !== holder || l.fence !== token || l.until < at) return false;
      l.until = at + ttlMs;
      return true;
    },
    async releaseLease(name, holder) { const l = leases.get(name); if (l?.holder === holder) l.until = 0; },
    async leaseInfo(name) { const l = leases.get(name); return l && l.until > 0 ? { ...l } : null; },
    async deleteItem(kind, id) { if (doc.items[kind]) delete doc.items[kind][id]; await flush(); },
    async putDay(key, data) { doc.days[key] = data; await flush(); },
    async deleteDay(key) { delete doc.days[key]; await flush(); },
    async mergeApple(days) {
      for (const [key, apple] of Object.entries(days)) {
        const d = doc.days[key] || { manual: {}, apple: {} };
        doc.days[key] = { ...d, apple: { ...(d.apple || {}), ...apple } };
      }
      await flush();
    },
    async putManual(key, manual) {
      doc.days[key] = { ...(doc.days[key] || { apple: {} }), manual };
      await flush();
    },
    async putApple(key, apple) {
      doc.days[key] = { ...(doc.days[key] || { manual: {} }), apple };
      await flush();
    },
    async replaceDays(days) { doc.days = { ...days }; await flush(); },
    async getMeta(k) { return doc.meta[k] === undefined ? null : structuredClone(doc.meta[k]); },
    async setMeta(k, v) { doc.meta[k] = v; await flush(); },
    async ping() {},

    /* everything at once, for backups */
    async dump() {
      const items = {};
      for (const [kind, byId] of Object.entries(doc.items)) items[kind] = Object.values(byId);
      return structuredClone({ days: doc.days, meta: doc.meta, items });
    },
    async restore({ days, meta, items }, { metaKeys, itemKinds }) {
      const next = structuredClone({ days: days || {}, meta: meta || {}, items: items || {} });
      doc.days = next.days;
      for (const kind of itemKinds) doc.items[kind] = Object.fromEntries((next.items[kind] || []).map((x) => [x.id, x]));
      for (const k of metaKeys) {
        if (next.meta[k] === undefined || next.meta[k] === null) delete doc.meta[k];
        else doc.meta[k] = next.meta[k];
      }
      await flush();
    },
    // Snapshots sit beside the data file: an index plus one gzip file each.
    async putSnapshot({ data, ...info }) {
      await mkdir(snapDir, { recursive: true });
      await writeFile(join(snapDir, `${info.id}.json.gz`), data);
      const index = await readIndex();
      index.unshift(info);
      await writeIndex(index);
    },
    async replaceSnapshot({ data, ...info }) {
      await writeFile(join(snapDir, `${info.id}.json.gz.tmp`), data);
      await rename(join(snapDir, `${info.id}.json.gz.tmp`), join(snapDir, `${info.id}.json.gz`));
      await writeIndex((await readIndex()).map((x) => (x.id === info.id ? info : x)));
    },
    async listSnapshots() {
      return (await readIndex()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async getSnapshot(id) {
      const info = (await readIndex()).find((x) => x.id === id);
      if (!info) return null;
      return { ...info, data: await readFile(join(snapDir, `${id}.json.gz`)) };
    },
    async deleteSnapshot(id) { await this.deleteSnapshots([id]); },
    async deleteSnapshots(ids) {
      const drop = new Set(ids);
      await writeIndex((await readIndex()).filter((x) => !drop.has(x.id)));
      for (const id of ids) await rm(join(snapDir, `${id}.json.gz`), { force: true });
    },
    // Photos sit beside the data file too: an index plus one .jpg each.
    async putPhoto(info, data) {
      await mkdir(photoDir, { recursive: true });
      await writeFile(join(photoDir, `${info.id}.jpg`), data);
      await writePhotoIndex([...(await readPhotoIndex()), info]);
    },
    async replacePhoto(info, data) {
      await writeFile(join(photoDir, `${info.id}.jpg.tmp`), data);
      await rename(join(photoDir, `${info.id}.jpg.tmp`), join(photoDir, `${info.id}.jpg`));
      await writePhotoIndex((await readPhotoIndex()).map((x) => (x.id === info.id ? info : x)));
    },
    async listPhotos() { return readPhotoIndex(); },
    async getPhoto(id) {
      const info = (await readPhotoIndex()).find((x) => x.id === id);
      if (!info) return null;
      return { info, data: await readFile(join(photoDir, `${id}.jpg`)) };
    },
    async deletePhoto(id) {
      await writePhotoIndex((await readPhotoIndex()).filter((x) => x.id !== id));
      await rm(join(photoDir, `${id}.jpg`), { force: true });
    },
    // Sprint 12: keep waiting while writes queued during the close are still arriving, so nothing lands after it returns
    close: async () => {
      for (let i = 0; i < 10; i++) {
        const c = chain, e = extChain;
        await c.catch(() => {});
        if (extTimer) { clearTimeout(extTimer); extTimer = null; extChain = extChain.catch(() => {}).then(extWrite); }
        await extChain.catch(() => {});
        if (c === chain && e === extChain && !extTimer) return;
      }
    },
  };
  return api;

  async function readIndex() {
    try {
      return JSON.parse(await readFile(join(snapDir, "index.json"), "utf8"));
    } catch (e) {
      if (e.code === "ENOENT") return [];
      throw e;
    }
  }
  async function readPhotoIndex() {
    try {
      return JSON.parse(await readFile(join(photoDir, "index.json"), "utf8"));
    } catch (e) {
      if (e.code === "ENOENT") return [];
      throw e;
    }
  }
  async function writePhotoIndex(index) {
    await mkdir(photoDir, { recursive: true });
    const tmp = join(photoDir, "index.json.tmp");
    await writeFile(tmp, JSON.stringify(index));
    await rename(tmp, join(photoDir, "index.json"));
  }
  async function writeIndex(index) {
    const tmp = join(snapDir, "index.json.tmp");
    await writeFile(tmp, JSON.stringify(index));
    await rename(tmp, join(snapDir, "index.json"));
  }
}
