/* Moving sealed data to the key in use.

   When TOKEN_KEY is added after Ash HQ has been running, everything sealed
   before was sealed with the session-secret key. It still opens (the vault
   tries the older key), but until it's re-sealed, a copy of the database
   plus the session secret could open it. This walks everything sealed and
   re-seals what needs it:
     - connection tokens (meta "connections"), through the connections'
       own serialised update so a sync can't overwrite it
     - secret calendar addresses (meta "calfeeds")
     - uploaded document files (blobs)
     - synced email, drafts, receipts and logs (sealext.mjs), including rows
       written before they were sealed at all; conversation summaries are
       rebuilt from their messages so their search tokens use the new key
     - the canary
   It's safe to run again at any time: what's already on the key in use is
   left alone. It runs on its own after the server starts, and from the
   Security panel. Nothing here deletes anything. */

import { SEALED_COLLS } from "./sealext.mjs";

const searchOf = {
  mmsg: () => "",
  mthr: null, // rebuilt from its messages by the mail store
  mdraft: (d) => `${d?.subject || ""} ${d?.to || ""}`,
  msent: () => "",
  rulelog: (d) => `${d?.name || ""} ${d?.label || ""}`,
  ailog: (d) => String(d?.question || ""),
  seclog: () => "",
  bin: () => "",
};

export function createRekey({ store, vault, mail, conns, feeds, log = console }) {
  let last = null, running = null;

  /** How much is still on the old key, or not sealed yet (a scan; nothing changes). */
  async function scan() {
    const out = { connections: 0, feeds: 0, documents: 0, rows: {}, unreadable: 0, at: new Date().toISOString() };
    for (const c of (await store.getMeta("connections")) || []) {
      if (!c.tokens) continue;
      try { const i = vault.openInfo(c.tokens); if (i.older || !i.sealed) out.connections += 1; } catch { out.unreadable += 1; }
    }
    for (const f of (await store.getMeta("calfeeds")) || []) {
      try { const i = vault.openInfo(f.url); if (i.older || !i.sealed) out.feeds += 1; } catch { out.unreadable += 1; }
    }
    for (const info of await store.listBlobs()) {
      if (info.k === vault.keyId) continue; // sealed with the key in use: no need to open it
      const b = await store.getBlob(info.id);
      if (!b) continue;
      try { if (vault.openBytesInfo(b.data).older) out.documents += 1; } catch { out.unreadable += 1; }
    }
    for (const coll of SEALED_COLLS) {
      let cursor = null, n = 0;
      do {
        const page = await store.extRaw.extList(coll, { cursor, limit: 500 });
        for (const r of page.rows) if (!r.data || r.data.__k !== vault.keyId) n += 1;
        cursor = page.next;
      } while (cursor);
      if (n) out.rows[coll] = n;
    }
    out.pending = out.connections + out.feeds + out.documents + Object.values(out.rows).reduce((a, b) => a + b, 0);
    return out;
  }

  async function runOnce() {
    const done = { connections: 0, feeds: 0, documents: 0, rows: {}, skipped: 0 };
    done.connections = await conns.resealTokens();
    // calendar addresses
    // Sprint 12: one atomic step on the list as stored (a feed added or removed meanwhile is never lost or revived)
    const reseal = (fl) => {
      let n = 0, skipped = 0;
      const next = fl.map((f) => { try { const i = vault.openInfo(f.url); if (i.older || !i.sealed) { n += 1; return { ...f, url: vault.seal(i.value) }; } } catch { skipped += 1; } return f; });
      return { next, n, skipped };
    };
    if (store.updateMeta) {
      let res = { n: 0, skipped: 0 };
      await store.updateMeta("calfeeds", (cur) => { if (!Array.isArray(cur)) return undefined; res = reseal(cur); return res.n ? res.next : undefined; });
      done.feeds += res.n; done.skipped += res.skipped;
    } else {
      const r = reseal((await store.getMeta("calfeeds")) || []);
      if (r.n) await store.setMeta("calfeeds", r.next);
      done.feeds += r.n; done.skipped += r.skipped;
    }
    // document files
    for (const info of await store.listBlobs()) {
      if (info.k === vault.keyId) continue;
      const b = await store.getBlob(info.id);
      if (!b) continue;
      try { const r = vault.openBytesInfo(b.data); if (r.older) { await store.putBlob({ ...info, k: vault.keyId }, vault.sealBytes(r.bytes)); done.documents += 1; } else if (!info.k) await store.putBlob({ ...info, k: vault.keyId }, b.data); } catch { done.skipped += 1; }
    }
    // synced and logged rows (messages before summaries: a summary is rebuilt from its messages)
    const threads = new Set();
    for (const coll of SEALED_COLLS) {
      let cursor = null;
      do {
        const page = await store.extRaw.extList(coll, { cursor, limit: 200 });
        const redo = [];
        for (const r of page.rows) {
          if (r.data && r.data.__k === vault.keyId) continue;
          let data = r.data;
          if (data && typeof data.__s === "string") { try { data = vault.open(data.__s); } catch { done.skipped += 1; continue; } }
          if (coll === "mthr") { threads.add(r.id); continue; }
          redo.push({ id: r.id, sort: r.sort, tags: r.tags, search: searchOf[coll](data), data, expect: r.data });
        }
        // Sprint 12: only rows still exactly as read (a row rewritten meanwhile is already on the key in use)
        if (redo.length) {
          const n = store.extPutIf ? await store.extPutIf(coll, redo) : (await store.extPut(coll, redo.map(({ expect: _e, ...x }) => x)), redo.length);
          done.rows[coll] = (done.rows[coll] || 0) + n;
          if (n < redo.length) done.changedMeanwhile = (done.changedMeanwhile || 0) + redo.length - n;
        }
        cursor = page.next;
      } while (cursor);
    }
    if (threads.size) {
      const ids = [...threads];
      for (let i = 0; i < ids.length; i += 100) await mail.rethread(ids.slice(i, i + 100));
      done.rows.mthr = ids.length;
    }
    // the canary, last: once it opens with the key in use, the move is complete
    const v = await store.getMeta("vault");
    if (v?.canary) { try { const i = vault.openInfo(v.canary); if (i.older) await store.setMeta("vault", { ...v, canary: vault.seal(i.value), keyId: vault.keyId, source: vault.source, movedAt: new Date().toISOString() }); } catch { /* changed key: the status says so */ } }
    last = { ...(await scan()), done };
    if (Object.values(done.rows).some(Boolean) || done.connections || done.feeds || done.documents) log.info?.(`[vault] re-sealed with the key in use: ${JSON.stringify({ ...done, rows: Object.keys(done.rows).length })}`);
    return last;
  }
  const run = () => (running ||= runOnce().finally(() => { running = null; }));
  async function status() { return last || (last = await scan()); }
  return { scan, run, status, running: () => !!running };
}
