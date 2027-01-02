/* Synced email, kept in the bounded "ext" store (server/db.mjs), never in
   /api/state:
     mmsg  one row per message: id "<connection>:<gmail id>", sorted by date,
           tagged with its thread and account
     mthr  one row per thread: the summary from js/hq/mail.js (participants,
           flags, categories and why), tagged for every Inbox filter, with
           search text from its messages

   Writes are idempotent (the same message twice is one row). Whenever a
   message arrives, changes or goes, its thread's summary is rebuilt and
   reclassified. Your own corrections (meta "mailstate") and rules (Ash HQ
   settings) apply on every rebuild, so a correction sticks. */

import { summarizeThread, threadTags, MAIL_CATS } from "../js/hq/mail.js";
import { sanitizeEmailHtml, textToHtml, htmlToText } from "../js/hq/sanitize.js";
import { cleanHQ } from "../js/hq/records.js";

const SEARCH_MAX = 30_000;
const words = (...xs) => xs.filter(Boolean).join(" ").toLowerCase().replace(/\s+/g, " ").slice(0, SEARCH_MAX);

export function createMailStore({ store, accounts, now = () => Date.now() }) {
  /** Classification context: who "me" is, who you know, your rules and corrections. Cached briefly. */
  let ctxCache = null;
  async function baseCtx() {
    if (ctxCache && now() - ctxCache.at < 30_000) return ctxCache;
    const hq = cleanHQ(await store.getMeta("hq"));
    const state = (await store.getMeta("mailstate")) || {};
    const people = await store.listItems("person");
    const me = new Set((await accounts()).map((a) => a.email).filter(Boolean));
    const contacts = new Set(people.map((p) => String(p.email || "").toLowerCase()).filter((e) => e.includes("@")));
    const sentTo = await store.extList("mthr", { tags: ["sent"], limit: 500 });
    for (const r of sentTo.rows) for (const p of r.data.participants || []) if (p.email && !me.has(p.email)) contacts.add(p.email);
    // Sprint 11 §8: family and friends come only from the relations you gave people you saved, matched by their saved email
    const today = new Date(now()).toISOString().slice(0, 10), rel = new Map();
    for (const p of people) {
      const e = String(p.email || "").toLowerCase(); if (!e.includes("@")) continue;
      const types = (p.relations || []).filter((r) => !r.until || r.until >= today).map((r) => r.type);
      if (/\b(family|mother|father|mom|dad|sister|brother|parent|son|daughter|aunt|uncle|cousin|grand)/i.test(p.relation || "")) types.push("family");
      if (/\bfriend\b/i.test(p.relation || "")) types.push("friend");
      if (types.length) rel.set(e, { name: p.preferred || p.name, types });
    }
    ctxCache = { at: now(), hq, state, me, contacts, rel, vip: new Set((hq.mail.vip || []).map((e) => e.toLowerCase())) };
    return ctxCache;
  }
  const invalidate = () => { ctxCache = null; };

  async function rethread(threadIds) {
    const c = await baseCtx();
    const kinds = Object.fromEntries((await accounts()).map((a) => [a.id, a.kind]));
    const rows = [], gone = [];
    for (const tid of new Set(threadIds)) {
      const msgs = (await store.extList("mmsg", { tags: [`thr:${tid}`], limit: 500, order: "asc" })).rows.map((r) => r.data);
      if (!msgs.length) { gone.push(tid); continue; }
      const acct = msgs[0].acct;
      const t = summarizeThread(msgs, {
        me: c.me, acctKind: kinds[acct] || "personal", contacts: c.contacts, vip: c.vip, rel: c.rel,
        businessDomains: c.hq.mail.businessDomains, rules: c.hq.mail.rules, override: c.state.over?.[tid], now: new Date(now()).toISOString(),
      });
      if (c.state.done?.[tid] && c.state.done[tid] >= (t.lastIn || "")) { t.cats = t.cats.filter((x) => x !== "action"); t.needsReply = false; t.handled = c.state.done[tid]; }
      rows.push({ id: tid, sort: t.date, tags: threadTags(t, kinds[acct]), search: words(t.subject, ...t.participants.map((p) => `${p.name} ${p.email}`), ...msgs.map((m) => `${m.from.name} ${m.from.email} ${m.text || m.snippet}`), ...msgs.flatMap((m) => m.attachments.map((a) => a.name))), data: t });
    }
    await store.extPut("mthr", rows);
    if (gone.length) await store.extDelete("mthr", gone);
    return rows.length;
  }

  // A message row's tags carry its thread, account and labels ("l:INBOX"), so a whole mailbox can be
  // reconciled from ids and tags alone, without reading any message body. "lv" marks rows that have them.
  const msgTags = (m) => [`thr:${m.threadId}`, `acct:${m.acct}`, "lv", ...(m.labels || []).slice(0, 40).map((l) => `l:${l}`)];
  async function putMessages(msgs) {
    if (!msgs.length) return 0;
    await store.extPut("mmsg", msgs.map((m) => ({ id: m.id, sort: m.date, tags: msgTags(m), search: "", data: m })));
    return rethread(msgs.map((m) => m.threadId));
  }
  const withLabels = (d, labels) => ({ ...d, labels, unread: labels.includes("UNREAD"), starred: labels.includes("STARRED"), inbox: labels.includes("INBOX"), spam: labels.includes("SPAM"), trash: labels.includes("TRASH"), sent: labels.includes("SENT"), draft: labels.includes("DRAFT") });
  /** Update labels on stored messages (a label change synced from Gmail, or one we made). */
  async function patchLabels(updates) {
    const byId = new Map(updates.map((u) => [u.id, u.labels]));
    const out = [];
    const ids = [...byId.keys()];
    for (let i = 0; i < ids.length; i += 200) {
      const rows = await store.extGetMany("mmsg", ids.slice(i, i + 200));
      const next = rows.map((r) => { const d = withLabels(r.data, byId.get(r.id)); return { id: r.id, sort: r.sort, tags: msgTags(d), search: "", data: d }; });
      await store.extPut("mmsg", next);
      await rethread(next.map((r) => r.data.threadId));
      out.push(...next.map((r) => r.id));
    }
    return out;
  }
  async function removeMessages(ids) {
    const rows = await store.extIds("mmsg", { ids });
    await store.extDelete("mmsg", ids);
    await rethread(rows.map((r) => (r.tags.find((t) => t.startsWith("thr:")) || "").slice(4)).filter(Boolean));
  }
  const has = async (ids) => (ids.length ? new Set((await store.extIds("mmsg", { ids })).map((r) => r.id)) : new Set());
  /**
   * Every stored message of one account as { id, gid, date, labels }, from ids and tags only.
   * Rows written before labels were tagged are read once (200 at a time) and given their tags.
   */
  async function index(acct) {
    const rows = await store.extIds("mmsg", { tags: [`acct:${acct}`] });
    const old = rows.filter((r) => !r.tags.includes("lv")).map((r) => r.id);
    for (let i = 0; i < old.length; i += 200) {
      const full = await store.extGetMany("mmsg", old.slice(i, i + 200));
      await store.extPut("mmsg", full.map((r) => ({ id: r.id, sort: r.sort, tags: msgTags(r.data), search: "", data: r.data })));
      for (const r of full) { const x = rows.find((y) => y.id === r.id); if (x) x.tags = msgTags(r.data); }
    }
    return rows.map((r) => ({ id: r.id, gid: r.id.slice(acct.length + 1), date: r.sort, labels: r.tags.filter((t) => t.startsWith("l:")).map((t) => t.slice(2)) }));
  }

  /** One page of threads. box: inbox|all|archived|sent|drafts|spam|trash; cat; side (personal|business, on top of cat); acct; kind; unread; q. */
  async function list({ acct, kind, cat, side, box = "inbox", unread, starred, attach, q, cursor, limit = 40 } = {}) {
    const tags = [], notTags = [];
    if (acct) tags.push(`acct:${acct}`);
    if (kind) tags.push(`kind:${kind}`);
    if (cat) tags.push(`cat:${cat}`);
    if ((side === "personal" || side === "business") && side !== cat) tags.push(`cat:${side}`);
    if (unread) tags.push("unread");
    if (starred) tags.push("starred");
    if (attach) tags.push("attach");
    if (["inbox", "archived", "sent", "drafts", "spam", "trash"].includes(box)) tags.push(box);
    else if (box === "all") notTags.push("spam", "trash");
    if (cat && cat !== "spam" && box !== "spam") notTags.push("spam");
    if (box !== "trash") notTags.push("trash");
    const r = await store.extList("mthr", { tags, notTags: [...new Set(notTags)], q, cursor, limit: Math.min(100, limit) });
    return { threads: r.rows.map((x) => x.data), next: r.next };
  }
  async function counts({ acct, kind } = {}) {
    const base = [...(acct ? [`acct:${acct}`] : []), ...(kind ? [`kind:${kind}`] : [])];
    const notTags = ["spam", "trash"];
    const [cats, unread, inbox, total] = await Promise.all([
      store.extTagCounts("mthr", "cat:", { tags: base, notTags }),
      store.extCount("mthr", { tags: [...base, "inbox", "unread"], notTags }),
      store.extCount("mthr", { tags: [...base, "inbox"], notTags }),
      store.extCount("mthr", { tags: base }),
    ]);
    const spam = await store.extCount("mthr", { tags: [...base, "cat:spam"] });
    return { cats: { ...Object.fromEntries(Object.entries(cats).map(([k, v]) => [k.slice(4), v])), spam }, unread, inbox, total };
  }
  /** A thread with its messages, the HTML made safe. Nothing outside is loaded. */
  async function thread(id) {
    const t = await store.extGet("mthr", id);
    if (!t) return null;
    const msgs = (await store.extList("mmsg", { tags: [`thr:${id}`], limit: 500, order: "asc" })).rows.map((r) => r.data);
    return {
      thread: t.data,
      messages: msgs.map((m) => {
        const safe = m.html ? sanitizeEmailHtml(m.html) : null;
        // a message sent as HTML only (most shop and booking emails) still gets its words as text, so what reads it
        // (order and booking recognition, quoting a reply) sees the whole message rather than Gmail's short preview
        const text = m.text || (m.html ? htmlToText(m.html) : "");
        return { ...m, text, html: undefined, body: safe ? safe.html : textToHtml(m.text || m.snippet), blockedImages: safe?.blockedImages || 0, plain: !safe };
      }),
    };
  }
  async function reclassify({ acct } = {}) {
    invalidate();
    let cursor = null, n = 0;
    do {
      const page = await store.extList("mthr", { tags: acct ? [`acct:${acct}`] : [], cursor, limit: 200 });
      n += await rethread(page.rows.map((r) => r.id));
      cursor = page.next;
    } while (cursor);
    return n;
  }
  async function purgeAccount(acct) {
    await store.extDeletePrefix("mmsg", `${acct}:`);
    await store.extDeletePrefix("mthr", `${acct}:`);
    await store.extDeletePrefix("mdraft", `${acct}:`);
    invalidate();
  }
  /** Your corrections and "handled" marks, kept in meta "mailstate" (backed up: they hold ids, not mail). */
  async function setState(tid, patch) {
    const st = (await store.getMeta("mailstate")) || {};
    st.over ||= {}; st.done ||= {};
    if (patch.add || patch.rm) {
      const o = st.over[tid] || { add: [], rm: [] };
      for (const c of patch.add || []) { o.add = [...new Set([...o.add, c])]; o.rm = o.rm.filter((x) => x !== c); }
      for (const c of patch.rm || []) { o.rm = [...new Set([...o.rm, c])]; o.add = o.add.filter((x) => x !== c); }
      st.over[tid] = o;
    }
    if (patch.done === true) st.done[tid] = new Date(now()).toISOString();
    if (patch.done === false) delete st.done[tid];
    // keep it bounded: the newest 5,000 corrections
    for (const k of ["over", "done"]) { const keys = Object.keys(st[k]); if (keys.length > 5000) for (const x of keys.slice(0, keys.length - 5000)) delete st[k][x]; }
    await store.setMeta("mailstate", st);
    invalidate();
    await rethread([tid]);
    return (await store.extGet("mthr", tid))?.data || null;
  }
  return { putMessages, patchLabels, removeMessages, has, index, rethread, list, counts, thread, reclassify, purgeAccount, setState, invalidate, CATS: MAIL_CATS };
}
