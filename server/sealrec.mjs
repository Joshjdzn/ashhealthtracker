/* ──────────────────────────────────────────────────────────────────────────
   Encrypting your records at rest (Sprint 06). Off until you switch it on in
   Privacy & security, because it makes this server's copies depend on
   TOKEN_KEY: lose the key and they can't be read (your downloaded exports and
   the off-site copy stay readable without it, by design).

   What's sealed, each value with AES-256-GCM under its own key (HKDF from
   TOKEN_KEY, "records"), bound to where it belongs (associated data), so a
   value moved to another row won't open:
     - every record you keep (Health library, every Ash HQ record: money,
       journal, calendar, people, trips, documents' details…)  "item|<kind>|<id>"
     - every day's buckets (what you logged, Apple Health)     "day|<date>|<bucket>"
     - your settings that describe you (goals and profile, Ash HQ settings,
       training plan, grooming routine, the last Apple sync)     "meta|<key>"
     - progress photos (their own key, "photos")                 "photo|<id>"
   Backups taken while it's on are sealed too (backup.mjs, "backups" key).

   What stays readable: each row's kind, id and update time, the day's date,
   a photo's date and pose, and how many of each there are. That's how the
   database finds and orders things without opening every row.

   Reads always open what's sealed, whether the switch is on or off, and pass
   plain values through, so a half-finished run (or one being undone) is
   always consistent. A value that won't open (wrong key) is left exactly as
   stored, counted and listed by id on the status page: never deleted.

   The run (encryptAll): versioned, resumable, idempotent and verified.
     1. a protected backup first (kept by the pruning, labelled);
     2. the switch goes on, so everything written from now on is sealed;
     3. every plain value is sealed, read back, opened and compared with what
        it was (if it doesn't match, it goes back to plain and is reported);
        progress is saved as it goes, and an interrupted run carries on;
     4. a final check: same ids and counts as before, nothing left plain,
        nothing that won't open.
   decryptAll() does the reverse, the same way. Neither deletes anything.
   ────────────────────────────────────────────────────────────────────────── */

export const SEALED_META = ["goals", "hq", "trainingPlan", "grooming", "lastSync"];
const PHOTO_MAGIC = Buffer.from("ASHP1");
const isBox = (v) => !!v && typeof v === "object" && typeof v.__s === "string" && v.__s.startsWith("d1.");

/** Canonical JSON (sorted keys), for comparing a value before and after a round trip. */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

/**
 * Wrap the store in place. `kinds`: the item kinds that are records (DATA_ITEMS). The switch is read from
 * meta "recordSeal" ({ on }) and kept in memory; `wrap.set(on)` changes it.
 */
export function sealRecords(store, vault, { kinds }) {
  const rec = vault.domain("records"), pho = vault.domain("photos");
  const KIND = new Set(kinds);
  const raw = {};
  for (const k of ["getAll", "getDay", "putDay", "putManual", "putApple", "mergeApple", "replaceDays", "getMeta", "setMeta", "dump", "restore", "listItems", "getItem", "putItem", "putPhoto", "getPhoto", "replacePhoto"]) if (store[k]) raw[k] = store[k].bind(store);
  const health = { unreadable: 0, ids: new Set(), lastAt: null };
  let on = false, ever = false; // ever: records were encrypted at some point (some may still be)
  const miss = (where) => { health.unreadable += 1; health.ids.add(where); health.lastAt = new Date().toISOString(); };

  const box = (value, aad) => ({ __s: rec.seal(value, aad), __k: rec.keyId });
  const UNREAD = Symbol("unreadable");
  function unbox(v, aad) {
    if (!isBox(v)) return v;
    try { return rec.open(v.__s, aad); } catch { miss(aad); return UNREAD; }
  }
  /* days: each top-level bucket sealed on its own (so "set the manual bucket" still works in the database) */
  const sealDay = (key, d) => (d && typeof d === "object" ? Object.fromEntries(Object.entries(d).map(([b, v]) => [b, isBox(v) ? v : box(v, `day|${key}|${b}`)])) : d);
  function openDay(key, d) {
    if (!d || typeof d !== "object") return d;
    const out = {};
    for (const [b, v] of Object.entries(d)) { const x = unbox(v, `day|${key}|${b}`); if (x !== UNREAD) out[b] = x; }
    return out;
  }
  const sealItem = (kind, data) => (KIND.has(kind) && data && !isBox(data) ? { ...box(data, `item|${kind}|${data.id}`), id: data.id } : data);
  const openItem = (kind, data) => (isBox(data) ? unbox(data, `item|${kind}|${data.id}`) : data);
  const sealMeta = (k, v) => (SEALED_META.includes(k) && v != null && !isBox(v) ? box(v, `meta|${k}`) : v);
  const openMeta = (k, v) => { const x = isBox(v) ? unbox(v, `meta|${k}`) : v; return x === UNREAD ? null : x; };

  store.getAll = async () => {
    const r = await raw.getAll();
    const days = {};
    for (const [k, d] of Object.entries(r.days || {})) days[k] = openDay(k, d);
    return { ...r, days, goals: openMeta("goals", r.goals), lastSync: openMeta("lastSync", r.lastSync) };
  };
  store.getDay = async (key) => openDay(key, await raw.getDay(key));
  store.putDay = (key, data) => raw.putDay(key, on ? sealDay(key, data) : data);
  store.putManual = (key, manual) => raw.putManual(key, on ? box(manual, `day|${key}|manual`) : manual);
  store.replaceDays = (days) => raw.replaceDays(on ? Object.fromEntries(Object.entries(days).map(([k, d]) => [k, sealDay(k, d)])) : days);
  store.mergeApple = async (days) => {
    // the database can't merge sealed buckets: merge here, then set the bucket (the server runs one sync at a time)
    // sealed buckets exist only if encryption is (or was) on: otherwise the database merges, as before
    const any = on || (ever && (await Promise.all(Object.keys(days).map(async (k) => isBox((await raw.getDay(k))?.apple)))).some(Boolean));
    if (!any || !raw.putApple) return raw.mergeApple(days);
    for (const [k, apple] of Object.entries(days)) {
      const prev = openDay(k, await raw.getDay(k))?.apple || {};
      const next = { ...prev, ...apple };
      await raw.putApple(k, on ? box(next, `day|${k}|apple`) : next);
    }
  };
  // a guard reads the stored value as is, so it can only look inside settings that are never sealed
  const guardOk = (e) => { if (SEALED_META.includes(e.guardMeta)) throw new Error(`A guard can't read the sealed setting ${e.guardMeta}`); return e; };
  store.getMeta = async (k) => openMeta(k, await raw.getMeta(k));
  store.setMeta = (k, v) => raw.setMeta(k, on ? sealMeta(k, v) : v);
  if (store.putMeta) { const rawPut = store.putMeta.bind(store); store.putMeta = (k, v, o) => rawPut(k, on ? sealMeta(k, v) : v, o); }
  // Sprint 12: the read-modify-write sees the opened value and stores it sealed, still in one step
  if (store.updateMeta) {
    const rawUpd = store.updateMeta.bind(store);
    store.updateMeta = async (k, fn, o) => {
      const r = await rawUpd(k, (cur) => { const v = fn(openMeta(k, cur)); return v === undefined ? undefined : on ? sealMeta(k, v) : v; }, o);
      return { ...r, value: openMeta(k, r.value) };
    };
  }
  store.listItems = async (kind) => (await raw.listItems(kind)).map((d) => openItem(kind, d)).filter((d) => d !== UNREAD);
  store.getItem = async (kind, id) => { const d = openItem(kind, await raw.getItem(kind, id)); return d === UNREAD ? null : d; };
  store.putItem = (kind, id, data, ...rest) => raw.putItem(kind, id, on ? sealItem(kind, data) : data, ...rest);
  // several writes at once (automation changes + their history): sealed the same way, still one transaction
  if (store.putItems) {
    const rawMany = store.putItems.bind(store);
    // revisions are read through the seal, so a sealed record's updatedAt is compared like a plain one (Sprint 10)
    const revOf = (kind, d) => { if (d == null) return null; const x = openItem(kind, d); return x === UNREAD ? "unreadable" : x?.updatedAt ?? ""; };
    store.putItems = (entries, opts = {}) => rawMany(entries.map((e) => (typeof e.guardMeta === "string" ? guardOk(e) : e.meta ? (on ? { ...e, value: sealMeta(e.meta, e.value) } : e) : e.del || !on ? e : { ...e, data: sealItem(e.kind, e.data) })), { ...opts, revOf });
  }
  store.dump = async () => {
    const d = await raw.dump();
    const days = {}, meta = {}, items = {};
    for (const [k, v] of Object.entries(d.days || {})) days[k] = openDay(k, v);
    for (const [k, v] of Object.entries(d.meta || {})) meta[k] = openMeta(k, v);
    for (const [kind, list] of Object.entries(d.items || {})) items[kind] = list.map((x) => openItem(kind, x)).filter((x) => x !== UNREAD);
    return { days, meta, items };
  };
  store.restore = (payload, scope) => {
    if (!on) return raw.restore(payload, scope);
    const days = Object.fromEntries(Object.entries(payload.days || {}).map(([k, d]) => [k, sealDay(k, d)]));
    const meta = Object.fromEntries(Object.entries(payload.meta || {}).map(([k, v]) => [k, sealMeta(k, v)]));
    const items = Object.fromEntries(Object.entries(payload.items || {}).map(([kind, list]) => [kind, (list || []).map((x) => sealItem(kind, x))]));
    return raw.restore({ days, meta, items }, scope);
  };
  if (raw.putPhoto) {
    store.putPhoto = (info, data) => raw.putPhoto(on ? { ...info, enc: pho.keyId } : info, on ? Buffer.concat([PHOTO_MAGIC, pho.sealBytes(data, `photo|${info.id}`)]) : data);
    store.getPhoto = async (id) => {
      const p = await raw.getPhoto(id);
      if (!p || !Buffer.isBuffer(p.data) || !p.data.subarray(0, 5).equals(PHOTO_MAGIC)) return p;
      try { return { ...p, data: pho.openBytes(p.data.subarray(5), `photo|${id}`) }; } catch { miss(`photo|${id}`); return null; }
    };
  }

  const wrap = {
    raw, health, isBox, box, unbox, sealDay, openDay, sealItem, openItem, sealMeta, openMeta, UNREAD, rec, pho, PHOTO_MAGIC,
    get on() { return on; },
    set(v) { on = !!v; if (on) ever = true; },
    setEver(v) { ever = !!v || on; },
  };
  store.recSeal = wrap;
  return wrap;
}

/**
 * The run that seals (or opens) what's already stored. `backups` takes the protected backup first.
 * `log(type, detail)` records it in the security log. `failAfter` (tests) stops a run part-way, as a crash would.
 */
export function createRecordSeal({ store, vault, backups, kinds, log = async () => {}, now = () => Date.now() }) {
  const w = store.recSeal;
  let running = null;
  const at = () => new Date(now()).toISOString();
  const getState = async () => (await w.raw.getMeta("recordSeal")) || { on: false, v: 1 };
  const setState = (s) => w.raw.setMeta("recordSeal", s);

  /** At start (the switch itself is read before anything else, in app.mjs): resume an interrupted run in the background. */
  async function boot({ resume = true } = {}) {
    const s = await getState();
    if (resume && s.job && (s.job.state === "running" || s.job.state === "reverting")) {
      setTimeout(() => (s.job.state === "running" ? encryptAll({ resume: true }) : decryptAll({ resume: true })).catch((e) => console.error("[records] resuming failed:", e.message)), 5_000).unref?.();
    }
    return s;
  }

  /** What's stored how: counts of sealed, plain and unreadable values, by category. Reads raw rows; changes nothing. */
  async function scan() {
    const out = { days: { sealed: 0, plain: 0 }, items: { sealed: 0, plain: 0 }, meta: { sealed: 0, plain: 0 }, photos: { sealed: 0, plain: 0 }, unreadable: [], ids: { items: {}, days: [] } };
    const d = await w.raw.dump();
    for (const [k, day] of Object.entries(d.days || {})) {
      out.ids.days.push(k);
      for (const [b, v] of Object.entries(day || {})) {
        if (w.isBox(v)) { out.days.sealed += 1; try { w.rec.open(v.__s, `day|${k}|${b}`); } catch { out.unreadable.push(`day|${k}|${b}`); } } else out.days.plain += 1;
      }
    }
    for (const kind of kinds) {
      for (const x of d.items?.[kind] || []) {
        (out.ids.items[kind] ||= []).push(x?.id);
        if (w.isBox(x)) { out.items.sealed += 1; try { w.rec.open(x.__s, `item|${kind}|${x.id}`); } catch { out.unreadable.push(`item|${kind}|${x.id}`); } } else out.items.plain += 1;
      }
    }
    for (const k of SEALED_META) {
      const v = d.meta?.[k];
      if (v == null) continue;
      if (w.isBox(v)) { out.meta.sealed += 1; try { w.rec.open(v.__s, `meta|${k}`); } catch { out.unreadable.push(`meta|${k}`); } } else out.meta.plain += 1;
    }
    for (const info of (await store.listPhotos?.()) || []) {
      const p = await w.raw.getPhoto(info.id);
      if (!p) continue;
      if (Buffer.isBuffer(p.data) && p.data.subarray(0, 5).equals(w.PHOTO_MAGIC)) { out.photos.sealed += 1; try { w.pho.openBytes(p.data.subarray(5), `photo|${info.id}`); } catch { out.unreadable.push(`photo|${info.id}`); } } else out.photos.plain += 1;
    }
    out.plain = out.days.plain + out.items.plain + out.meta.plain + out.photos.plain;
    out.sealed = out.days.sealed + out.items.sealed + out.meta.sealed + out.photos.sealed;
    return out;
  }

  async function status() {
    const s = await getState();
    const sc = await scan();
    return {
      on: !!s.on, since: s.since || null, keyId: s.keyId || null, job: s.job || null, backupId: s.backupId || null,
      counts: { days: sc.days, items: sc.items, meta: sc.meta, photos: sc.photos }, plain: sc.plain, sealed: sc.sealed,
      unreadable: sc.unreadable.length, unreadableIds: sc.unreadable.slice(0, 50), running: !!running,
      canStart: vault.source === "TOKEN_KEY", why: vault.source === "TOKEN_KEY" ? null : "Record encryption needs a dedicated TOKEN_KEY on Railway, so the key isn't kept next to the data.",
    };
  }

  /** Seal (forward) or open (back) every value, verifying each one. → the final scan. */
  async function walk(forward, job, failAfter) {
    let n = 0;
    const step = async () => {
      n += 1;
      if (failAfter && n > failAfter) throw new Error("stopped part-way (test)");
      if (n % 50 === 0) await setState({ ...(await getState()), job });
    };
    const problems = job.problems;
    const d = await w.raw.dump();
    // days, bucket by bucket
    for (const [k, day] of Object.entries(d.days || {})) {
      const next = {};
      let changed = false;
      for (const [b, v] of Object.entries(day || {})) {
        const aad = `day|${k}|${b}`;
        if (forward && !w.isBox(v)) {
          const sealed = w.box(v, aad);
          if (canonical(w.rec.open(sealed.__s, aad)) !== canonical(v)) { problems.push(aad); next[b] = v; continue; }
          next[b] = sealed; changed = true;
        } else if (!forward && w.isBox(v)) {
          try { next[b] = w.rec.open(v.__s, aad); changed = true; } catch { problems.push(aad); next[b] = v; }
        } else next[b] = v;
      }
      if (changed) {
        await w.raw.putDay(k, next);
        // read back and compare what opens with what was there
        const back = w.openDay(k, await w.raw.getDay(k));
        if (canonical(back) !== canonical(w.openDay(k, day))) { problems.push(`day|${k}`); await w.raw.putDay(k, day); }
        else job.done.days += 1;
        await step();
      }
    }
    for (const kind of kinds) {
      for (const x of d.items?.[kind] || []) {
        if (!x?.id) continue;
        const aad = `item|${kind}|${x.id}`;
        if (forward && !w.isBox(x)) {
          await w.raw.putItem(kind, x.id, w.sealItem(kind, x));
          const back = await w.raw.getItem(kind, x.id);
          let ok = false;
          try { ok = w.isBox(back) && canonical(w.rec.open(back.__s, aad)) === canonical(x); } catch { ok = false; }
          if (!ok) { problems.push(aad); await w.raw.putItem(kind, x.id, x); } else job.done.items += 1;
          await step();
        } else if (!forward && w.isBox(x)) {
          let plain;
          try { plain = w.rec.open(x.__s, aad); } catch { problems.push(aad); continue; }
          await w.raw.putItem(kind, x.id, plain);
          const back = await w.raw.getItem(kind, x.id);
          if (canonical(back) !== canonical(plain)) { problems.push(aad); await w.raw.putItem(kind, x.id, x); } else job.done.items += 1;
          await step();
        }
      }
    }
    for (const k of SEALED_META) {
      const v = d.meta?.[k];
      if (v == null) continue;
      if (forward && !w.isBox(v)) {
        const sealed = w.box(v, `meta|${k}`);
        await w.raw.setMeta(k, sealed);
        const back = await w.raw.getMeta(k);
        let ok = false;
        try { ok = canonical(w.rec.open(back.__s, `meta|${k}`)) === canonical(v); } catch { ok = false; }
        if (!ok) { problems.push(`meta|${k}`); await w.raw.setMeta(k, v); } else job.done.meta += 1;
      } else if (!forward && w.isBox(v)) {
        try { await w.raw.setMeta(k, w.rec.open(v.__s, `meta|${k}`)); job.done.meta += 1; } catch { problems.push(`meta|${k}`); }
      }
    }
    for (const info of (await store.listPhotos?.()) || []) {
      const p = await w.raw.getPhoto(info.id);
      if (!p || !Buffer.isBuffer(p.data)) continue;
      const sealed = p.data.subarray(0, 5).equals(w.PHOTO_MAGIC);
      const aad = `photo|${info.id}`;
      if (forward && !sealed) {
        const box = Buffer.concat([w.PHOTO_MAGIC, w.pho.sealBytes(p.data, aad)]);
        if (!w.pho.openBytes(box.subarray(5), aad).equals(p.data)) { problems.push(aad); continue; }
        await replacePhoto(info, p.data, box, { ...info, enc: w.pho.keyId });
        job.done.photos += 1;
      } else if (!forward && sealed) {
        let plain;
        try { plain = w.pho.openBytes(p.data.subarray(5), aad); } catch { problems.push(aad); continue; }
        const { enc, ...rest } = info;
        await replacePhoto(info, p.data, plain, rest);
        job.done.photos += 1;
      }
    }
  }
  /** Write a photo's new bytes under the same id (checked after; put back as it was if it didn't save). */
  async function replacePhoto(info, before, bytes, nextInfo) {
    await w.raw.replacePhoto(nextInfo, bytes);
    const back = await w.raw.getPhoto(info.id);
    if (!back || !Buffer.from(back.data).equals(bytes)) { await w.raw.replacePhoto(info, before); throw new Error(`photo ${info.id} didn't save as expected`); }
  }

  async function encryptAll({ resume = false, failAfter = 0 } = {}) {
    if (running) return running;
    if (vault.source !== "TOKEN_KEY") throw Object.assign(new Error("Record encryption needs a dedicated TOKEN_KEY on Railway."), { status: 409 });
    running = (async () => {
      let s = await getState();
      const before = await scan();
      if (before.unreadable.length) throw Object.assign(new Error(`${before.unreadable.length} sealed values won't open with this key. Fix the key first (see Encryption key).`), { status: 409 });
      if (!resume || !s.job || s.job.state !== "running") {
        // 1. a protected backup of everything as it is now (plain), kept by the pruning
        const b = await backups.take("Before encrypting your records", { kind: "manual", protect: true, force: true });
        const snap = b.snapshot || b.latest;
        s = { ...s, v: 1, backupId: snap?.id || null, manifest: manifestOf(before) };
        await log("records.backup", { id: snap?.id || null });
      }
      // 2. the switch goes on: everything written from now is sealed
      w.set(true);
      const job = { state: "running", startedAt: s.job?.state === "running" ? s.job.startedAt : at(), done: s.job?.state === "running" ? s.job.done : { days: 0, items: 0, meta: 0, photos: 0 }, problems: [] };
      s = { ...s, on: true, since: s.since || at(), keyId: w.rec.keyId, job };
      await setState(s);
      // 3. seal, read back, compare
      await walk(true, job, failAfter);
      // 4. the final check
      const after = await scan();
      const check = compare(s.manifest, after);
      job.state = after.plain === 0 && !after.unreadable.length && check.ok && !job.problems.length ? "done" : "needs-attention";
      job.finishedAt = at();
      job.verify = { plain: after.plain, unreadable: after.unreadable.length, ...check };
      await setState({ ...s, job });
      await log("records.encrypted", { state: job.state, ...job.done, problems: job.problems.length });
      return { ...job, after: { sealed: after.sealed, plain: after.plain } };
    })().finally(() => { running = null; });
    return running;
  }

  async function decryptAll({ resume = false, failAfter = 0 } = {}) {
    if (running) return running;
    running = (async () => {
      let s = await getState();
      w.set(false); // from now on, written plain
      const job = { state: "reverting", startedAt: resume && s.job?.state === "reverting" ? s.job.startedAt : at(), done: resume && s.job?.state === "reverting" ? s.job.done : { days: 0, items: 0, meta: 0, photos: 0 }, problems: [] };
      s = { ...s, on: false, job, manifest: s.manifest || manifestOf(await scan()) };
      await setState(s);
      await walk(false, job, failAfter);
      const after = await scan();
      const check = compare(s.manifest, after);
      job.state = after.sealed === 0 && check.ok && !job.problems.length ? "decrypted" : "needs-attention";
      job.finishedAt = at();
      job.verify = { sealed: after.sealed, ...check };
      await setState({ ...s, job });
      await log("records.decrypted", { state: job.state, ...job.done, problems: job.problems.length });
      return job;
    })().finally(() => { running = null; });
    return running;
  }

  return { boot, scan, status, encryptAll, decryptAll, running: () => !!running };
}

/** Every id before a run, to check nothing went missing. */
function manifestOf(sc) {
  return { days: sc.ids.days.slice(), items: Object.fromEntries(Object.entries(sc.ids.items).map(([k, ids]) => [k, ids.slice()])), at: new Date().toISOString() };
}
/** Is everything that was there before still there? (New records written during the run are fine; a missing one isn't.) */
function compare(m, sc) {
  if (!m) return { ok: true };
  const missing = [];
  const days = new Set(sc.ids.days);
  for (const d of m.days || []) if (!days.has(d)) missing.push(`day ${d}`);
  for (const [k, ids] of Object.entries(m.items || {})) {
    const now = new Set(sc.ids.items[k] || []);
    for (const id of ids) if (!now.has(id)) missing.push(`${k} ${id}`);
  }
  const added = sc.ids.days.length - (m.days?.length || 0) + Object.entries(sc.ids.items).reduce((n, [k, ids]) => n + ids.length - (m.items?.[k]?.length || 0), 0);
  return { ok: !missing.length, missing: missing.slice(0, 50), added: Math.max(0, added) };
}
