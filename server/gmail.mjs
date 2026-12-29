/* The Gmail connector: syncing, and the actions you allow.

   Sync (one run, resumable from its checkpoint):
   - First time: note the mailbox's historyId, then read messages from the
     last `windowDays` (90 by default) page by page, a bounded number per run.
     The page token is saved after every page, so a failure or a timeout
     picks up where it stopped. Messages already stored are skipped.
   - After that: only what changed since the historyId (new messages, label
     changes, deletions), via users.history.list. If Gmail says that history
     is too old (404), the window is read again.
   Every write is idempotent: a message is one row however often it's seen.

   Actions (archive, read/unread, star, labels, trash, send) need the
   matching permission and are only ever run when you press the button. */

import { normalizeGmail } from "../js/hq/mail.js";
import { ApiError } from "./google.mjs";

const PAGE = 100;
// labels the Inbox depends on: reconciled from label listings when the history checkpoint expires
const TRACKED = ["INBOX", "UNREAD", "STARRED", "IMPORTANT", "SPAM", "TRASH", "SENT", "DRAFT"];

export function createGmail({ mail }) {
  // Each call carries its own endpoints, so two accounts syncing at once never mix addresses.
  const urlFor = (endpoints) => (p) => `${endpoints.gmail}/users/me/${p}`;

  async function fetchFull(call, url, gids, acct) {
    const out = [];
    for (let i = 0; i < gids.length; i += 4) {
      const batch = await Promise.all(gids.slice(i, i + 4).map(async (gid) => {
        try { return normalizeGmail(await call(url(`messages/${gid}`), { query: { format: "full" } }), acct); }
        catch (e) { if (e.kind === "permanent" && e.status === 404) return null; throw e; }
      }));
      out.push(...batch.filter(Boolean));
    }
    return out;
  }

  /** Every message id a listing returns (ids only: cheap, 500 a page). */
  async function listIds(call, url, query) {
    const out = new Set();
    let pageToken, guard = 0;
    do {
      const page = await call(url("messages"), { query: { ...query, maxResults: 500, includeSpamTrash: true, pageToken } });
      for (const m of page.messages || []) out.add(m.id);
      pageToken = page.nextPageToken;
    } while (pageToken && guard++ < 1000);
    return out;
  }

  /**
   * Gmail's history checkpoint expired: compare what's stored with what Gmail has now, instead of only
   * adding what's missing. Read-only until the listings are complete, so an interruption changes nothing.
   *   - the scope covers everything stored (from a day before the oldest stored message) or the window
   *   - stored messages Gmail no longer has are checked one by one, and only a confirmed 404 removes them
   *   - labels that drive the Inbox (inbox, unread, starred, …) are compared from label listings, so no
   *     message body is fetched again; messages whose labels differ are re-read in minimal form
   * Then the normal page-by-page read fetches whatever is new.
   */
  async function recover({ call, url, acct, cp, save, windowDays, now }) {
    const profile = await call(url("profile"));
    const stored = await mail.index(acct);
    const oldest = stored.reduce((m, r) => (r.date && (!m || r.date < m) ? r.date : m), "");
    const windowStart = now() - windowDays * 86400000;
    const q = oldest && Date.parse(oldest) - 86400000 < windowStart ? `after:${Math.floor((Date.parse(oldest) - 86400000) / 1000)}` : `newer_than:${windowDays}d`;
    const present = await listIds(call, url, { q });
    const sets = {};
    for (const l of TRACKED) sets[l] = await listIds(call, url, { q, labelIds: l });
    const missing = stored.filter((m) => !present.has(m.gid));
    const relabel = [], gone = [];
    // a stored message the listing didn't return: confirm with Gmail before removing the copy
    for (let i = 0; i < missing.length; i += 8) {
      await Promise.all(missing.slice(i, i + 8).map(async (m) => {
        try {
          const x = await call(url(`messages/${m.gid}`), { query: { format: "minimal" } });
          relabel.push({ id: m.id, labels: x.labelIds || [] });
        } catch (e) { if (e.status === 404) gone.push(m.id); else throw e; }
      }));
    }
    for (const m of stored) {
      if (!present.has(m.gid)) continue;
      const want = TRACKED.filter((l) => sets[l].has(m.gid));
      const have = m.labels.filter((l) => TRACKED.includes(l));
      if (want.slice().sort().join() !== have.slice().sort().join()) relabel.push({ id: m.id, labels: [...m.labels.filter((l) => !TRACKED.includes(l)), ...want] });
    }
    if (gone.length) await mail.removeMessages(gone);
    if (relabel.length) await mail.patchLabels(relabel);
    const next = { windowDays, pending: { historyId: profile.historyId, pageToken: null, q }, recovered: { at: new Date(now()).toISOString(), removed: gone.length, relabeled: relabel.length, checked: stored.length } };
    await save(next);
    return next;
  }

  /** One sync run. cp is the checkpoint ({ historyId, pending: { historyId, pageToken, q }, windowDays }); save(cp) keeps it. */
  async function sync({ conn, call, cp, save, budget = 300, endpoints, options = {}, now = () => Date.now() }) {
    const url = urlFor(endpoints);
    const acct = conn.id;
    const windowDays = cp.windowDays || options.windowDays || 90;
    let fetched = 0, changed = 0, recovered = null;
    if (cp.recover) { // history expired last time: reconcile first (restarts from scratch if it was interrupted)
      const next = await recover({ call, url, acct, cp, save, windowDays, now });
      recovered = next.recovered;
      changed += recovered.removed + recovered.relabeled;
      cp = next;
    }
    if (!cp.historyId && !cp.pending) {
      // the historyId is taken before the listing, so anything that changes during it is caught next time
      const profile = await call(url("profile"));
      cp.windowDays = windowDays;
      cp.pending = { historyId: profile.historyId, pageToken: null };
      await save(cp);
    }
    if (cp.pending) {
      while (fetched < budget) {
        const page = await call(url("messages"), { query: { q: cp.pending.q || `newer_than:${windowDays}d`, maxResults: PAGE, includeSpamTrash: true, pageToken: cp.pending.pageToken || undefined } });
        const gids = (page.messages || []).map((m) => m.id);
        const known = await mail.has(gids.map((g) => `${acct}:${g}`));
        const todo = gids.filter((g) => !known.has(`${acct}:${g}`));
        const msgs = await fetchFull(call, url, todo, acct);
        changed += await mail.putMessages(msgs);
        fetched += todo.length;
        if (!page.nextPageToken) {
          cp.historyId = cp.pending.historyId;
          delete cp.pending;
          await save(cp);
          return { fetched, changed, more: false, phase: recovered ? "recovered" : "initial", ...(recovered ? { recovered } : {}) };
        }
        cp.pending.pageToken = page.nextPageToken;
        await save(cp);
      }
      return { fetched, changed, more: true, phase: recovered ? "recovered" : "initial", ...(recovered ? { recovered } : {}) };
    }
    // incremental: what changed since the last historyId
    let pageToken, latest = cp.historyId, guard = 0;
    const touched = new Map(), deleted = new Set(); // gmail id → labels (when Gmail told us), in history order
    do {
      let h;
      try { h = await call(url("history"), { query: { startHistoryId: cp.historyId, pageToken, maxResults: 500, historyTypes: ["messageAdded", "messageDeleted", "labelAdded", "labelRemoved"] } }); }
      catch (e) {
        if (e.status === 404) { // the checkpoint is too old: reconcile everything stored, then carry on
          const fresh = { windowDays, recover: true, historyId: cp.historyId };
          await save(fresh);
          return sync({ conn, call, cp: fresh, save, budget, endpoints, options, now });
        }
        throw e;
      }
      for (const x of h.history || []) {
        for (const a of x.messagesAdded || []) { deleted.delete(a.message.id); touched.set(a.message.id, a.message.labelIds || null); }
        // the message in a label record carries its labels after the change; if it doesn't, it's read again below
        for (const a of [...(x.labelsAdded || []), ...(x.labelsRemoved || [])]) touched.set(a.message.id, a.message.labelIds || null);
        for (const a of x.messagesDeleted || []) { deleted.add(a.message.id); touched.delete(a.message.id); }
      }
      latest = h.historyId || latest;
      pageToken = h.nextPageToken;
    } while (pageToken && guard++ < 200);
    const ids = [...touched.keys()];
    const known = await mail.has(ids.map((g) => `${acct}:${g}`));
    const fresh = ids.filter((g) => !known.has(`${acct}:${g}`));
    const msgs = await fetchFull(call, url, fresh.slice(0, budget), acct);
    changed += await mail.putMessages(msgs);
    const patch = [], vanished = [];
    const knownIds = ids.filter((x) => known.has(`${acct}:${x}`));
    for (let i = 0; i < knownIds.length; i += 8) {
      await Promise.all(knownIds.slice(i, i + 8).map(async (g) => {
        let l = touched.get(g);
        if (!l) {
          try { l = (await call(url(`messages/${g}`), { query: { format: "minimal" } }))?.labelIds || []; }
          catch (e) { if (e.status === 404) { vanished.push(g); return; } throw e; }
        }
        patch.push({ id: `${acct}:${g}`, labels: l });
      }));
    }
    if (patch.length) await mail.patchLabels(patch);
    const removed = [...deleted, ...vanished];
    if (removed.length) await mail.removeMessages(removed.map((g) => `${acct}:${g}`));
    if (fresh.length > budget) { await save(cp); return { fetched: msgs.length, changed, more: true, phase: "incremental" }; } // the checkpoint stays: the rest comes next run
    cp.historyId = latest;
    await save(cp);
    return { fetched: msgs.length, changed: changed + patch.length + removed.length, more: false, phase: "incremental" };
  }

  /** Change labels on every message of a thread (archive = remove INBOX; read = remove UNREAD; …). */
  async function modifyThread({ call, endpoints }, msgGids, { add = [], remove = [] }) {
    const url = urlFor(endpoints);
    const out = [];
    for (const gid of msgGids) out.push(await call(url(`messages/${gid}/modify`), { method: "POST", body: { addLabelIds: add, removeLabelIds: remove } }));
    return out;
  }
  async function trashThread({ call, endpoints }, msgGids) {
    const url = urlFor(endpoints);
    const out = [];
    for (const gid of msgGids) out.push(await call(url(`messages/${gid}/trash`), { method: "POST", body: {} }));
    return out;
  }
  async function attachment({ call, endpoints }, msgGid, attId) {
    const r = await call(urlFor(endpoints)(`messages/${msgGid}/attachments/${attId}`));
    return Buffer.from(r.data || "", "base64url");
  }
  const send = ({ call, endpoints }, { raw, threadId }) => call(urlFor(endpoints)("messages/send"), { method: "POST", body: { raw, ...(threadId ? { threadId } : {}) } });
  const labels = async ({ call, endpoints }) => (await call(urlFor(endpoints)("labels"))).labels || [];
  return { sync, modifyThread, trashThread, attachment, send, labels };
}

/* ── writing a message ───────────────────────────────────────────────────── */

const clean = (s) => String(s || "").replace(/[\r\n]+/g, " ").trim(); // no header injection
const encWord = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);
const addrList = (list) => (list || []).map((a) => (a.name ? `${encWord(clean(a.name).replace(/"/g, ""))} <${clean(a.email)}>` : clean(a.email))).join(", ");
export const validEmail = (e) => /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/.test(String(e || ""));

/** A plain-text RFC 5322 message, base64url-encoded for Gmail's send endpoint. */
export function buildRaw({ from, to = [], cc = [], bcc = [], subject = "", text = "", inReplyTo = "", references = "", messageId = "" }) {
  for (const a of [...to, ...cc, ...bcc]) if (!validEmail(a.email)) throw new ApiError("permanent", `"${a.email}" isn't an email address`);
  if (!to.length && !cc.length && !bcc.length) throw new ApiError("permanent", "Add at least one recipient");
  const lines = [
    `From: ${addrList([from])}`,
    to.length ? `To: ${addrList(to)}` : null,
    cc.length ? `Cc: ${addrList(cc)}` : null,
    bcc.length ? `Bcc: ${addrList(bcc)}` : null,
    `Subject: ${encWord(clean(subject))}`,
    /^<[\w.+-]{1,120}@[\w.-]{1,200}>$/.test(messageId) ? `Message-ID: ${messageId}` : null,
    inReplyTo ? `In-Reply-To: ${clean(inReplyTo)}` : null,
    references || inReplyTo ? `References: ${clean(`${references} ${inReplyTo}`.trim())}` : null,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ].filter(Boolean);
  const body = Buffer.from(String(text).replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");
  return Buffer.from(`${lines.join("\r\n")}\r\n\r\n${body}`, "utf8").toString("base64url");
}
