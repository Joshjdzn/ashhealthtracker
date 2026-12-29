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

  /** One sync run. cp is the checkpoint ({ historyId, pending: { historyId, pageToken }, windowDays }); save(cp) keeps it. */
  async function sync({ conn, call, cp, save, budget = 300, endpoints, options = {} }) {
    const url = urlFor(endpoints);
    const acct = conn.id;
    const windowDays = cp.windowDays || options.windowDays || 90;
    let fetched = 0, changed = 0;
    if (!cp.historyId && !cp.pending) {
      const profile = await call(url("profile"));
      cp.windowDays = windowDays;
      cp.pending = { historyId: profile.historyId, pageToken: null };
      await save(cp);
    }
    if (cp.pending) {
      while (fetched < budget) {
        const page = await call(url("messages"), { query: { q: `newer_than:${windowDays}d`, maxResults: PAGE, includeSpamTrash: true, pageToken: cp.pending.pageToken || undefined } });
        const gids = (page.messages || []).map((m) => m.id);
        const known = await mail.has(gids.map((g) => `${acct}:${g}`));
        const todo = gids.filter((g) => !known.has(`${acct}:${g}`));
        const msgs = await fetchFull(call, url, todo, acct);
        changed += await mail.putMessages(msgs);
        fetched += todo.length;
        if (!page.nextPageToken) { cp.historyId = cp.pending.historyId; delete cp.pending; await save(cp); return { fetched, changed, more: false, phase: "initial" }; }
        cp.pending.pageToken = page.nextPageToken;
        await save(cp);
      }
      return { fetched, changed, more: true, phase: "initial" };
    }
    // incremental: what changed since the last historyId
    let pageToken, latest = cp.historyId;
    const touched = new Map(), deleted = new Set(); // gmail id → labels (if Gmail told us)
    do {
      let h;
      try { h = await call(url("history"), { query: { startHistoryId: cp.historyId, pageToken, historyTypes: ["messageAdded", "messageDeleted", "labelAdded", "labelRemoved"] } }); }
      catch (e) {
        if (e.status === 404) { // too old: read the window again (stored messages are skipped)
          const fresh = { windowDays };
          await save(fresh);
          return sync({ conn, call, cp: fresh, save, budget, endpoints, options });
        }
        throw e;
      }
      for (const x of h.history || []) {
        for (const a of [...(x.messagesAdded || []), ...(x.labelsAdded || []), ...(x.labelsRemoved || [])]) touched.set(a.message.id, a.message.labelIds || null);
        for (const a of x.messagesDeleted || []) deleted.add(a.message.id);
      }
      latest = h.historyId || latest;
      pageToken = h.nextPageToken;
    } while (pageToken);
    for (const d of deleted) touched.delete(d);
    const ids = [...touched.keys()];
    const known = await mail.has(ids.map((g) => `${acct}:${g}`));
    const fresh = ids.filter((g) => !known.has(`${acct}:${g}`));
    const msgs = await fetchFull(call, url, fresh.slice(0, budget), acct);
    changed += await mail.putMessages(msgs);
    const patch = [];
    for (const g of ids.filter((x) => known.has(`${acct}:${x}`))) {
      const l = touched.get(g) || (await call(url(`messages/${g}`), { query: { format: "minimal" } }).catch(() => null))?.labelIds;
      if (l) patch.push({ id: `${acct}:${g}`, labels: l });
    }
    if (patch.length) await mail.patchLabels(patch);
    if (deleted.size) await mail.removeMessages([...deleted].map((g) => `${acct}:${g}`));
    if (fresh.length > budget) { await save(cp); return { fetched: msgs.length, changed, more: true, phase: "incremental" }; }
    cp.historyId = latest;
    await save(cp);
    return { fetched: msgs.length, changed: changed + patch.length + deleted.size, more: false, phase: "incremental" };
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
export function buildRaw({ from, to = [], cc = [], bcc = [], subject = "", text = "", inReplyTo = "", references = "" }) {
  for (const a of [...to, ...cc, ...bcc]) if (!validEmail(a.email)) throw new ApiError("permanent", `"${a.email}" isn't an email address`);
  if (!to.length && !cc.length && !bcc.length) throw new ApiError("permanent", "Add at least one recipient");
  const lines = [
    `From: ${addrList([from])}`,
    to.length ? `To: ${addrList(to)}` : null,
    cc.length ? `Cc: ${addrList(cc)}` : null,
    bcc.length ? `Bcc: ${addrList(bcc)}` : null,
    `Subject: ${encWord(clean(subject))}`,
    inReplyTo ? `In-Reply-To: ${clean(inReplyTo)}` : null,
    references || inReplyTo ? `References: ${clean(`${references} ${inReplyTo}`.trim())}` : null,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ].filter(Boolean);
  const body = Buffer.from(String(text).replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");
  return Buffer.from(`${lines.join("\r\n")}\r\n\r\n${body}`, "utf8").toString("base64url");
}
