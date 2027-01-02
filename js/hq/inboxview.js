/* Ash Inbox (#/inbox): every connected mailbox in one place, sorted into
   categories that say why, with the conversations that need you first.

   Desktop: three panes — boxes and categories, the thread list, the open
   conversation. Phone: the list, then the conversation full screen.
   Mail is fetched a page at a time from the server (server/connectapi.mjs);
   none of it enters the app's global state or its backups.

   Email is untrusted. Bodies arrive already sanitised (js/hq/sanitize.js)
   and are drawn in a sandboxed frame that can't run scripts, under the
   page's content-security policy (outside images never load). Nothing in an
   email can trigger an action: every action is a button you press.

   Keyboard (when you're not typing): j/k next/previous · o or Enter open ·
   u back · e archive · r reply · a reply all · f forward · c compose ·
   s star · # trash · x select · / search · ? help. */

import { esc, icon, header, empty, plural } from "./kit.js";
import { R, H, list, byId } from "./registry.js";
import { eventFromMail, mailToEvent } from "./gcalview.js";
import { hqOf } from "./records.js";
import { MAIL_CATS, catName, parseAddressList, priorityOf } from "./mail.js";
import { saveHQ } from "./registry.js";

const BOXES = [
  ["inbox", "Inbox", "inbox"], ["action", "Needs a reply", "reply", "cat"], ["awaiting", "Waiting on them", "timer", "cat"],
  ["important", "Important", "star", "cat"], ["starred", "Starred", "star"], ["all", "All mail", "mail"],
  ["sent", "Sent", "send"], ["drafts", "Drafts", "edit"], ["spam", "Spam", "shield"], ["trash", "Trash", "trash"],
];
const SORTED = ["family", "friends", "finance", "receipts", "travel", "reservations", "appointments", "subscriptions", "documents", "admin", "security", "business", "personal", "newsletters", "notifications", "low"];
const CAT_ICON = { family: "heart", friends: "people", security: "shield", subscriptions: "repeat", reservations: "ticket", admin: "file", finance: "wallet", receipts: "receipt", travel: "plane", appointments: "calendar", documents: "file", business: "leverage", personal: "people", newsletters: "book", notifications: "bell", low: "archive" };

/* ── state kept on this page (never in global state) ── */
const c = { key: null, threads: [], next: null, loading: false, error: null, summary: null, sumLoading: false, sumAt: 0, open: null, openId: null, openLoading: false, sel: new Set(), focus: -1, drafts: [] };
const params = (ctx) => {
  const p = ctx.params || {};
  const cat = p.cat || null;
  return { box: p.box || (cat ? "all" : "inbox"), cat, side: ["personal", "business"].includes(p.side) ? p.side : null, acct: p.acct || null, q: p.q || "", unread: p.u === "1", attach: p.at === "1", t: p.t || null };
};
const listKey = (p) => JSON.stringify([p.box, p.cat, p.side, p.acct, p.q, p.unread, p.attach]);
/** The list's address with some parameters changed (null removes one). */
const listHref = (p, patch) => `#/inbox?${new URLSearchParams(Object.entries({ box: p.box !== "inbox" ? p.box : null, cat: p.cat, side: p.side, acct: p.acct, q: p.q, u: p.unread ? "1" : null, at: p.attach ? "1" : null, ...patch }).filter(([, v]) => v))}`;

async function loadList(p, more = false) {
  if (c.loading) return;
  c.loading = true; c.error = null;
  try {
    const box = p.box === "starred" ? "all" : p.box;
    const r = await H.api.mailThreads({ box, cat: p.cat, side: p.side, acct: p.acct, q: p.q, unread: p.unread ? 1 : null, attach: p.attach ? 1 : null, starred: p.box === "starred" ? 1 : null, cursor: more ? c.next : null, limit: 40 });
    c.threads = more ? [...c.threads, ...r.threads] : r.threads;
    c.next = r.next;
    c.key = listKey(p);
  } catch (e) { c.error = e.message; c.key = listKey(p); }
  c.loading = false;
  H.render();
}
async function loadSummary(force = false) {
  if (c.sumLoading || (!force && c.summary && Date.now() - c.sumAt < 60_000)) return;
  c.sumLoading = true;
  try { c.summary = await H.api.mailSummary(); c.sumAt = Date.now(); } catch (e) { c.summary = c.summary || { error: e.message, accounts: [], counts: { cats: {} } }; }
  c.sumLoading = false;
  H.render();
}
async function loadThread(id) {
  c.openId = id; c.openLoading = true; c.open = null;
  try {
    c.open = await H.api.mailThread(id);
    const t = c.open.thread;
    if (t.unread && c.open.account?.canModify && hqOf(H.state()).mail.openMarksRead !== false) {
      H.api.mailDo(id, "read").then((r) => { if (r?.thread) { patchThread(r.thread); H.render(); } }).catch(() => {});
    }
  } catch (e) { c.open = { error: e.message }; }
  c.openLoading = false;
  H.render();
}
function patchThread(t) {
  c.threads = c.threads.map((x) => (x.id === t.id ? t : x));
  if (c.open?.thread?.id === t.id) c.open.thread = t;
}
export const inboxCache = c; // the Action Center and search read what's loaded here

/* ── drawing ── */

const theme = () => (globalThis.document?.documentElement.dataset.theme === "light" ? "light" : "dark");
function when(iso) {
  const d = new Date(iso), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const days = (now - d) / 86400000;
  if (days < 6) return d.toLocaleDateString([], { weekday: "short" });
  return d.toLocaleDateString([], { month: "short", day: "numeric", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}
function ago(iso) {
  const m = (Date.now() - new Date(iso)) / 60000;
  if (m < 1) return "just now";
  if (m < 60) return `${Math.round(m)} min ago`;
  return new Date(iso).toDateString() === new Date().toDateString() ? `at ${when(iso)}` : when(iso);
}
const who = (a) => esc(a?.name || a?.email || "Unknown");
const compact = () => hqOf(H.state()).mail.compact === true;
/** When each account was last checked, and any that couldn't be: shown plainly, never hidden. */
function syncLine(accts) {
  if (!accts.length) return "";
  const st = accts.map((a) => ({ a, s: a.status || {} }));
  const bad = st.filter((x) => x.s.lastError && (!x.s.lastOk || x.s.lastError.at > x.s.lastOk));
  const running = st.some((x) => x.s.running);
  const last = st.map((x) => x.s.lastOk).filter(Boolean).sort().at(-1);
  const off = st.filter((x) => x.s.on === false);
  const parts = [
    running ? `<span class="ix-sync run">${icon("repeat")}Checking now…</span>` : last ? `<span class="ix-sync ok">${icon("check")}Checked ${esc(ago(last))}</span>` : `<span class="ix-sync">${icon("clock")}Not checked yet</span>`,
    ...bad.map((x) => `<a class="ix-sync bad" href="#/connections" title="${esc(x.s.lastError.message || "")}">${icon("alert")}Couldn't check ${esc(x.a.name)}${x.s.lastOk ? ` since ${esc(ago(x.s.lastOk))}` : ""}: ${esc(String(x.s.lastError.message || "see Connections").slice(0, 90))}</a>`),
    ...off.map((x) => `<a class="ix-sync" href="#/connections">${icon("pause")}${esc(x.a.name)}: syncing paused</a>`),
  ];
  return `<div class="ix-syncs" role="status">${parts.join("")}</div>`;
}
const acctOf = (id) => c.summary?.accounts?.find((a) => a.id === id) || null;
const acctDot = (id) => { const a = acctOf(id); if (!a) return ""; const i = c.summary.accounts.indexOf(a); return `<i class="ix-acct a${i % 6}" title="${esc(a.name)}${a.synthetic ? " (synthetic)" : ""}"></i>`; };
const customCats = () => hqOf(H.state()).mail.categories || [];

function navLink(p, label, ico, set, count, on) {
  const qs = new URLSearchParams(Object.entries(set).filter(([, v]) => v)).toString();
  return `<a class="ix-nav${on ? " on" : ""}" href="#/inbox${qs ? `?${qs}` : ""}">${icon(ico)}<span>${esc(label)}</span>${count ? `<b>${count}</b>` : ""}</a>`;
}
function boxesHtml(p) {
  const cnt = c.summary?.counts || { cats: {} };
  const keep = { acct: p.acct, side: p.side }; // the account and the personal/business choice carry across boxes
  const boxes = BOXES.map(([id, label, ico, kind]) => {
    const on = kind === "cat" ? p.cat === id : !p.cat && p.box === id;
    const n = kind === "cat" ? cnt.cats?.[id] : id === "inbox" ? cnt.unread : 0;
    return navLink(p, label, ico, kind === "cat" ? { ...keep, cat: id } : { ...keep, box: id === "inbox" ? null : id }, n || "", on);
  }).join("");
  const sorted = [...SORTED.map((id) => [id, catName(id)]), ...customCats().map((x) => [x.id, x.name])]
    .map(([id, name]) => navLink(p, name, CAT_ICON[id] || "grid", { ...keep, ...(id === "personal" || id === "business" ? { side: null } : {}), cat: id }, cnt.cats?.[id] || "", p.cat === id)).join("");
  const accts = c.summary?.accounts || [];
  return `<nav class="ix-boxes" aria-label="Mailboxes and categories">
    ${boxes}
    <div class="ix-sec">Sorted for you</div>${sorted}
    ${accts.length > 1 ? `<div class="ix-sec">Accounts</div>${navLink(p, "All accounts", "inbox", { box: p.box !== "inbox" ? p.box : null, cat: p.cat }, "", !p.acct)}${accts.map((a, i) => `<a class="ix-nav${p.acct === a.id ? " on" : ""}" href="#/inbox?${new URLSearchParams({ ...(p.cat ? { cat: p.cat } : {}), ...(p.box !== "inbox" ? { box: p.box } : {}), acct: a.id })}"><i class="ix-acct a${i % 6}"></i><span>${esc(a.name)}</span>${a.synthetic ? "<em>synthetic</em>" : ""}</a>`).join("")}` : ""}
    <div class="ix-links"><a href="#/mailfollow">${icon("timer")}Follow-ups</a><a href="#/newsletters">${icon("book")}Newsletters</a><a href="#/mailrules">${icon("sliders")}Rules &amp; categories</a><a href="#/connections">${icon("link")}Connections</a></div>
  </nav>`;
}

/* Sprint 11 §8: the priority inbox's context, from your settings (who you marked important, who you asked to see less of, your own calls) */
let prioCache = null;
function prioCtx() {
  const m = hqOf(H.state()).mail;
  if (prioCache?.m === m) return prioCache.ctx;
  prioCache = { m, ctx: { now: new Date().toISOString(), vip: new Set(m.vip || []), muted: new Set(m.muted || []), prio: m.prio || {} } };
  return prioCache.ctx;
}
function rowHtml(t, i, p) {
  const cats = t.cats.filter((x) => !["action", "personal", "business"].includes(x)).slice(0, 2);
  const dl = t.deadlines?.find((d) => d.date);
  return `<li class="ix-row${t.unread ? " unread" : ""}${p.t === t.id ? " on" : ""}${c.focus === i ? " focus" : ""}" data-tid="${esc(t.id)}">
    <label class="ix-sel" title="Select"><input type="checkbox" data-ix-sel="${esc(t.id)}"${c.sel.has(t.id) ? " checked" : ""} aria-label="Select ${esc(t.subject)}"></label>
    <a class="ix-open" href="${listHref(p, { t: t.id })}">
      <span class="ix-l1">${acctDot(t.acct)}<span class="ix-from">${who(t.from)}${t.count > 1 ? ` <em>${t.count}</em>` : ""}</span>${t.starred ? `<span class="ix-star" title="Starred">${icon("star")}</span>` : ""}${t.attach ? `<span class="ix-clip" title="Attachment">${icon("clip")}</span>` : ""}<time datetime="${esc(t.date)}">${esc(when(t.date))}</time></span>
      <span class="ix-subj">${esc(t.subject)}</span>
      <span class="ix-snip">${esc(t.snippet)}</span>
      <span class="ix-tags">${(() => { const pr = priorityOf(t, prioCtx()); return pr.level === "high" ? `<span class="ix-tag hi" title="${esc(`Priority: ${pr.reasons.join("; ")}`)}">Priority</span>` : ""; })()}${t.needsReply ? `<span class="ix-tag need">Needs a reply</span>` : ""}${t.awaiting ? `<span class="ix-tag wait">Waiting on them</span>` : ""}${dl ? `<span class="ix-tag due" title="${esc(dl.phrase)}">Due ${esc(new Date(`${dl.date}T12:00`).toLocaleDateString([], { month: "short", day: "numeric" }))}</span>` : ""}${cats.map((x) => `<span class="ix-tag">${esc(catName(x, customCats()))}</span>`).join("")}</span>
    </a>
  </li>`;
}

function listHtml(p) {
  const title = p.cat ? catName(p.cat, customCats()) : BOXES.find((b) => b[0] === p.box)?.[1] || "Inbox";
  const loading = c.key !== listKey(p);
  const sel = [...c.sel];
  return `<section class="ix-list" aria-label="${esc(title)}">
    <form class="ix-search" data-form="mail-search" role="search"><span>${icon("search")}</span><input name="q" type="search" value="${esc(p.q)}" placeholder="Search mail: people, words, attachments" aria-label="Search mail" autocomplete="off"></form>
    <div class="ix-bar">
      <h2>${esc(title)}</h2>
      <a class="ix-chip${p.unread ? " on" : ""}" href="${listHref(p, { u: p.unread ? null : "1" })}">Unread</a>
      <a class="ix-chip${p.attach ? " on" : ""}" href="${listHref(p, { at: p.attach ? null : "1" })}">${icon("clip")}Files</a>
      <button type="button" class="ix-chip ix-dens${compact() ? " on" : ""}" data-act="mail-density" aria-pressed="${compact()}" title="Compact list: one line per conversation">Compact</button>
    </div>
    ${p.cat === "personal" || p.cat === "business" ? "" : `<div class="ix-side seg sm" role="group" aria-label="Personal or business mail">${[[null, "All"], ["personal", "Personal"], ["business", "Business"]].map(([v, l]) => `<a href="${listHref(p, { side: v })}" class="${p.side === v ? "on" : ""}" aria-current="${p.side === v ? "true" : "false"}">${l}</a>`).join("")}</div>`}
    ${sel.length ? `<div class="ix-bulk" role="toolbar" aria-label="Selected conversations"><b>${sel.length} selected</b>
      <button type="button" class="btn sm" data-act="mail-bulk-cats">Categories…</button>
      <button type="button" class="btn sm" data-act="mail-bulk" data-v="handled">No reply needed</button>
      <button type="button" class="btn sm" data-act="mail-bulk" data-v="read">Mark read</button>
      <button type="button" class="btn sm" data-act="mail-bulk" data-v="archive">Archive</button>
      <button type="button" class="linkbtn" data-act="mail-sel-none">Clear</button></div>` : ""}
    ${unconfirmedHtml()}
    ${p.box === "inbox" && !p.cat && !p.q ? sortPreview() : ""}
    ${p.box === "drafts" ? draftsHtml() : ""}
    ${c.error && !loading ? `<p class="ix-err">${esc(c.error)}</p>` : ""}
    ${loading && !c.threads.length ? `<div class="ix-skel" aria-busy="true">${"<i></i>".repeat(6)}</div>` : !c.threads.length ? `<div class="ix-none">${p.q ? `Nothing matches “${esc(p.q)}”.` : p.cat === "action" ? "Nothing needs a reply. Mail that asks you something, from a person, shows up here." : "Nothing here."}</div>` : `<ul class="ix-rows${loading ? " stale" : ""}">${c.threads.map((t, i) => rowHtml(t, i, p)).join("")}</ul>`}
    ${c.next ? `<button type="button" class="btn ix-more" data-act="mail-more">${c.loading ? "Loading…" : "Load more"}</button>` : ""}
  </section>`;
}

const SEND_BADGE = { uncertain: ["Not confirmed", "warn"], sending: ["Sending…", ""], failed: ["Not sent", "warn"] };
/** Messages written in Ash HQ and not sent yet (Gmail's own drafts are listed below them). */
function draftsHtml() {
  const ds = c.summary?.drafts || [];
  if (!ds.length) return "";
  return `<div class="ix-sec">Written in Ash HQ</div><ul class="ix-drafts">${ds.map((d) => {
    const b = SEND_BADGE[d.sendState];
    return `<li><button type="button" class="ix-draft" data-act="mail-draft-open" data-id="${esc(d.id)}">${acctDot(d.acct)}<span class="ix-dt"><b>${esc(d.to || "No recipient yet")}</b><em>${esc(d.subject || "(no subject)")}</em></span>${b ? `<i class="ix-badge ${b[1]}">${b[0]}</i>` : `<time>${esc(when(d.updatedAt))}</time>`}</button></li>`;
  }).join("")}</ul>`;
}
const PREVIEW_KEY = "ash-mail-sorted-seen";
const seenPreview = () => { try { return localStorage.getItem(PREVIEW_KEY) === "1"; } catch { return true; } };
/** The first time: how the mail was sorted, and that a wrong one is easy to fix (and can teach a rule). */
function sortPreview() {
  const cats = c.summary?.counts?.cats || {};
  const total = c.summary?.counts?.total || 0;
  if (seenPreview() || !total) return "";
  const top = MAIL_CATS.filter((x) => x.id !== "spam" && cats[x.id]).sort((a, b) => (cats[b.id] || 0) - (cats[a.id] || 0)).slice(0, 6);
  return `<div class="ix-preview"><div><b>How your mail was sorted</b><span>${top.map((x) => `<a class="ix-pc" href="#/inbox?cat=${x.id}">${esc(x.name)} <i>${cats[x.id]}</i></a>`).join("")}</span>
    <em>Each conversation's <b>Why?</b> shows the reasons. If one is wrong, change its categories: Ash HQ offers to do the same for that sender, as a rule you can see.</em></div>
    <button type="button" class="btn sm ghost" data-act="ix-preview-ok">Got it</button></div>`;
}
R.acts["ix-preview-ok"] = () => { try { localStorage.setItem(PREVIEW_KEY, "1"); } catch { /* fine */ } H.render(); return false; };
/** A send Gmail never confirmed: shown on every list until you decide. */
function unconfirmedHtml() {
  const u = (c.summary?.drafts || []).filter((d) => d.sendState === "uncertain");
  if (!u.length) return "";
  return `<button type="button" class="ix-unconf" data-act="mail-draft-open" data-id="${esc(u[0].id)}">${icon("alert")}<span><b>${u.length === 1 ? `“${esc(u[0].subject || "(no subject)")}” may not have been sent` : `${u.length} messages may not have been sent`}</b><em>Gmail didn't confirm it. Check before sending again.</em></span></button>`;
}

function srcdoc(m) {
  const L = theme() === "light";
  const css = `body{margin:0;padding:2px 2px 6px;font:14.5px/1.6 -apple-system,"Segoe UI",system-ui,sans-serif;color:${L ? "#1b1e25" : "#e6e8ee"};background:transparent;overflow-wrap:anywhere}a{color:${L ? "#1f6fc2" : "#8cc6ff"}}img{max-width:100%;height:auto}table{max-width:100%!important;border-collapse:collapse}td,th{vertical-align:top}blockquote{margin:6px 0 6px 4px;padding-left:12px;border-left:2px solid ${L ? "#d5d9e0" : "#3a404c"};color:${L ? "#5c6474" : "#9aa2b1"}}pre{white-space:pre-wrap}.mx-img{display:inline-block;min-width:14px;padding:1px 6px;border-radius:5px;background:${L ? "#eceef2" : "#252a34"};color:${L ? "#5c6474" : "#8a91a1"};font-size:12px}`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="${L ? "light" : "dark"}"><base target="_blank"><style>${css}</style></head><body>${m.body}</body></html>`;
}
const attrEsc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;");

function messageHtml(m, i, list, acct) {
  const last = i === list.length - 1;
  const expanded = last || m.unread || list.length <= 2;
  const people = (xs) => xs.map((a) => `<span title="${esc(a.email)}">${esc(a.name || a.email)}</span>`).join(", ");
  const att = (m.attachments || []).filter((a) => a.mime !== "text/calendar" || true);
  if (m.draft) {
    return `<div class="ix-msg draft"><div class="ix-draftl">${icon("edit")}<span><b>Draft in Gmail</b> · not sent${m.snippet ? `: ${esc(m.snippet)}` : ""}</span><time datetime="${esc(m.date)}">${esc(when(m.date))}</time></div></div>`;
  }
  return `<details class="ix-msg"${expanded ? " open" : ""}>
    <summary><span class="ix-av" aria-hidden="true">${esc((m.from.name || m.from.email || "?").slice(0, 1).toUpperCase())}</span>
      <span class="ix-mh"><b>${who(m.from)}</b>${m.sent ? " <em>you</em>" : ""}<span class="ix-mto">to ${people(m.to) || "—"}${m.cc?.length ? `, cc ${people(m.cc)}` : ""}</span><span class="ix-msnip">${esc(m.snippet)}</span></span>
      <time datetime="${esc(m.date)}">${esc(new Date(m.date).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}</time></summary>
    <div class="ix-mb">
      <p class="ix-addr">From <b>${esc(m.from.email)}</b>${m.replyTo && m.replyTo.email !== m.from.email ? ` · replies go to <b>${esc(m.replyTo.email)}</b>` : ""}</p>
      <iframe class="ix-body" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" title="Message from ${esc(m.from.name || m.from.email)}" srcdoc="${attrEsc(srcdoc(m))}"></iframe>
      ${m.blockedImages ? `<p class="ix-note">${icon("shield")}${plural(m.blockedImages, "outside image")} not loaded: senders use them to see when you open mail.</p>` : ""}
      ${att.length ? `<ul class="ix-atts">${att.map((a) => `<li><a href="/api/mail/attachment?msg=${encodeURIComponent(m.id)}&amp;att=${encodeURIComponent(a.id)}" download>${icon("clip")}<span>${esc(a.name)}</span><em>${a.size ? `${Math.max(1, Math.round(a.size / 1024))} KB` : ""}</em></a></li>`).join("")}</ul>` : ""}
    </div>
  </details>`;
}

function readHtml(p) {
  if (!p.t) return `<section class="ix-read empty" aria-label="Conversation">${c.summary?.accounts?.length ? `<div class="ix-pick">${icon("mail")}<p>Pick a conversation.<br><span>j / k to move, o to open, c to write.</span></p></div>` : ""}</section>`;
  if (c.openId !== p.t || c.openLoading) return `<section class="ix-read" aria-busy="true"><div class="ix-skel tall">${"<i></i>".repeat(3)}</div></section>`;
  if (!c.open || c.open.error) return `<section class="ix-read"><p class="ix-err">${esc(c.open?.error || "Couldn't open that conversation.")}</p></section>`;
  const { thread: t, messages, account: a } = c.open;
  const mod = a?.canModify;
  const no = mod ? "" : ` disabled title="Needs the “Organise your email” permission (Connections)"`;
  const why = t.cats.map((x) => `<li><b>${esc(catName(x, customCats()))}</b><span>${esc((t.why?.[x] || []).join(" · ") || "")}</span></li>`).join("");
  const back = new URLSearchParams(Object.entries({ box: p.box !== "inbox" ? p.box : null, cat: p.cat, acct: p.acct, q: p.q }).filter(([, v]) => v)).toString();
  return `<section class="ix-read" aria-label="Conversation">
    <header class="ix-rh">
      <a class="ix-back" href="#/inbox${back ? `?${back}` : ""}" aria-label="Back to the list">${icon("back")}</a>
      <div class="ix-rt"><h2>${esc(t.subject)}</h2>
        <p>${a ? `${esc(a.name)}${a.synthetic ? ` <em class="ix-synth">synthetic test account</em>` : ""}` : ""} · ${plural(t.count, "message")}</p></div>
      <div class="ix-acts" role="toolbar" aria-label="Conversation actions">
        <button type="button" class="ib" data-act="mail-reply" data-v="reply" title="Reply (r)">${icon("reply")}</button>
        <button type="button" class="ib" data-act="mail-reply" data-v="replyAll" title="Reply all (a)">${icon("replyall")}</button>
        <button type="button" class="ib" data-act="mail-reply" data-v="forward" title="Forward (f)">${icon("forward")}</button>
        <span class="ix-sep"></span>
        <button type="button" class="ib" data-act="mail-do" data-v="${t.inbox ? "archive" : "inbox"}" title="${t.inbox ? "Archive (e)" : "Move to inbox"}"${no}>${icon(t.inbox ? "archive" : "inbox")}</button>
        <button type="button" class="ib" data-act="mail-do" data-v="${t.starred ? "unstar" : "star"}" title="${t.starred ? "Unstar" : "Star"} (s)"${no}>${icon("star")}</button>
        <button type="button" class="ib" data-act="mail-do" data-v="unread" title="Mark unread"${no}>${icon("mail")}</button>
        <button type="button" class="ib" data-act="mail-do" data-v="trash" title="Move to trash (#)"${no}>${icon("trash")}</button>
      </div>
    </header>
    <div class="ix-why">
      <details><summary>${t.cats.length ? t.cats.map((x) => `<span class="ix-tag${x === "action" ? " need" : x === "awaiting" ? " wait" : ""}">${esc(catName(x, customCats()))}</span>`).join("") : `<span class="ix-tag">Not sorted</span>`}<span class="ix-whyl">Why?</span></summary><ul>${why || "<li>No category matched.</li>"}</ul></details>
      <div class="ix-wact">
        ${t.needsReply ? `<button type="button" class="btn sm" data-act="mail-handled" data-v="1">No reply needed</button>` : t.handled ? `<button type="button" class="btn sm" data-act="mail-handled" data-v="0">Needs a reply after all</button>` : ""}
        <button type="button" class="btn sm" data-act="mail-cats">Categories…</button>
        ${(() => { const pr = priorityOf(t, prioCtx()), own = hqOf(H.state()).mail.prio?.[t.id]; return `<span class="ix-prio" title="${esc(pr.reasons.join("; "))}">Priority: <b>${pr.level}</b></span>${own ? `<button type="button" class="btn sm ghost" data-act="mail-prio" data-v="">Back to automatic</button>` : `<button type="button" class="btn sm ghost" data-act="mail-prio" data-v="high">More important</button><button type="button" class="btn sm ghost" data-act="mail-prio" data-v="low">Less important</button>`}${t.from?.email ? `<button type="button" class="btn sm ghost" data-act="mail-mute" data-e="${esc(t.from.email)}">${(hqOf(H.state()).mail.muted || []).includes(t.from.email.toLowerCase()) ? "See more from this sender" : "Less from this sender"}</button>` : ""}`; })()}
      </div>
      ${mailLinks(t, messages)}
      ${t.deadlines?.length ? `<p class="ix-dl">${icon("calendar")}Mentions ${t.deadlines.map((d) => `<b>${esc(d.phrase)}</b>${d.date ? ` (${esc(new Date(`${d.date}T12:00`).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }))})` : ""}`).join(", ")}.</p>` : ""}
    </div>
    <div class="ix-msgs">${messages.map((m, i) => messageHtml(m, i, messages, a)).join("")}</div>
    <div class="ix-replybar"><button type="button" class="btn" data-act="mail-reply" data-v="reply">${icon("reply")}Reply</button><button type="button" class="btn" data-act="mail-reply" data-v="forward">${icon("forward")}Forward</button></div>
  </section>`;
}

R.pages.inbox = {
  title: "Inbox",
  render: (ctx) => {
    const p = params(ctx);
    const accts = c.summary?.accounts || [];
    const noAccounts = c.summary && !accts.length;
    const synth = accts.length && accts.every((a) => a.synthetic);
    const sub = !c.summary ? "Loading your mail…" : noAccounts ? "Connect an email account to start." : `${plural(accts.length, "account")}${synth ? " · synthetic test data, not a real mailbox" : ""} · ${c.summary.counts.unread || 0} unread in the inbox${c.summary.counts.cats?.action ? ` · ${c.summary.counts.cats.action} need a reply` : ""}`;
    const head = header(ctx, { title: "Inbox", sub: `${esc(sub)}${noAccounts ? "" : syncLine(accts)}`, actions: noAccounts ? "" : `<button type="button" class="btn" data-act="mail-sync" title="Check for new mail">${icon("repeat")}<span>Check mail</span></button><button type="button" class="btn primary" data-act="mail-compose">${icon("edit")}<span>Write</span></button>` });
    if (noAccounts) {
      return `${head}<section class="card">${empty({ ico: "mail", title: "No mailbox connected yet", text: "Connect a Gmail account (read-only to start; you choose each permission) to see all your mail in one place, sorted by what it needs from you. Or try it first with a synthetic test account made of invented messages.", action: `<a class="btn primary" href="#/connections">${icon("link")}<span>Connect an account</span></a>` })}</section>`;
    }
    // exploring sample data: there's no sample mailbox, so this is the real one, shown as it is and left unchanged
    const sample = ctx.state.explore ? `<p class="hint" role="note">You're exploring sample data, but this is your real mail. It's shown as it is, and nothing you do here changes it or sends anything.</p>` : "";
    return `${head}${sample}<div class="ix${p.t ? " reading" : ""}${compact() ? " compact" : ""}">${boxesHtml(p)}${listHtml(p)}${readHtml(p)}</div>`;
  },
  mount: (view, ctx) => {
    const p = params(ctx);
    loadSummary();
    if (c.key !== listKey(p) && !c.loading) { c.sel.clear(); c.focus = -1; loadList(p); }
    if (p.t && c.openId !== p.t && !c.openLoading) loadThread(p.t);
    if (!p.t && c.openId) { c.openId = null; c.open = null; }
    // size each message frame to its content (it can't run scripts, so the page measures it)
    for (const f of view.querySelectorAll("iframe.ix-body")) {
      const fit = () => { try { const d = f.contentDocument; if (d?.body) f.style.height = `${Math.min(6000, d.documentElement.scrollHeight + 4)}px`; } catch { /* fine */ } };
      f.addEventListener("load", fit, { once: true });
      fit();
    }
    view.querySelector(".ix-row.on")?.scrollIntoView({ block: "nearest" });
  },
};

/* ── actions ── */
const go = (patch) => { const p = { ...(H.ctx().params || {}), ...patch }; H.setRouteParams(Object.fromEntries(Object.entries(p).filter(([, v]) => v != null && v !== ""))); };
R.forms["mail-search"] = (f) => { go({ q: f.elements.q.value.trim() || null, t: null }); };
R.acts["mail-more"] = () => { loadList(params(H.ctx()), true); return false; };
R.acts["mail-sync"] = async () => {
  const accts = c.summary?.accounts || [];
  H.toast("Checking for new mail…");
  const results = await Promise.all(accts.map((a) => H.api.syncConnection(a.id, "mail").catch((e) => ({ ok: false, error: e.message }))));
  const bad = results.filter((r) => !r.ok);
  H.toast(bad.length ? `Couldn't check ${plural(bad.length, "account")}: ${bad[0].error || bad[0].results?.mail?.error || "see Connections"}` : "Up to date");
  c.key = null; c.sumAt = 0; loadSummary(true); loadList(params(H.ctx()));
  return false;
};
R.acts["mail-do"] = async (el) => {
  const t = c.open?.thread; if (!t) return false;
  const action = el.dataset.v;
  if (action === "trash" && !confirm("Move this conversation to trash? You can restore it from Trash in Gmail for 30 days.")) return false;
  try {
    const r = await H.api.mailDo(t.id, action, action === "trash");
    if (r.thread) patchThread(r.thread);
    H.toast({ archive: "Archived", inbox: "Moved to the inbox", trash: "Moved to trash", star: "Starred", unstar: "Unstarred", unread: "Marked unread", read: "Marked read" }[action] || "Done");
    if (action === "archive" || action === "trash") { c.threads = c.threads.filter((x) => x.id !== t.id); go({ t: null }); }
    c.sumAt = 0; loadSummary(true);
  } catch (e) { H.toast(e.message); }
  H.render();
  return false;
};
R.acts["mail-handled"] = async (el) => {
  const t = c.open?.thread; if (!t) return false;
  try { const r = await H.api.mailHandled(t.id, el.dataset.v === "1"); patchThread(r.thread); H.toast(el.dataset.v === "1" ? "Marked as needing no reply" : "Back in Needs a reply"); c.sumAt = 0; loadSummary(true); } catch (e) { H.toast(e.message); }
  H.render();
  return false;
};
R.acts["mail-sel-none"] = () => { c.sel.clear(); H.render(); return false; };
R.acts["mail-bulk"] = async (el) => {
  const ids = [...c.sel]; const v = el.dataset.v;
  let ok = 0, err = null;
  for (const id of ids) {
    try {
      if (v === "handled") await H.api.mailHandled(id, true);
      else await H.api.mailDo(id, v);
      ok += 1;
    } catch (e) { err = e.message; }
  }
  H.toast(err ? `${ok} done; ${err}` : `${plural(ok, "conversation")} updated`);
  c.sel.clear(); c.key = null; c.sumAt = 0; loadSummary(true); loadList(params(H.ctx()));
  return false;
};
R.acts["mail-cats"] = () => { const t = c.open?.thread; if (t) H.openPanel({ kind: "mailcats", ids: [t.id], cur: t.cats }); return false; };
R.acts["mail-bulk-cats"] = () => { if (c.sel.size) H.openPanel({ kind: "mailcats", ids: [...c.sel], cur: [] }); return false; };
R.panels.mailcats = (ctx, p) => {
  const all = [...MAIL_CATS.filter((x) => x.id !== "spam"), ...customCats().map((x) => ({ ...x, desc: "Your category" }))];
  return `<header class="ph"><div><div class="eyebrow">Ash HQ categories</div><h2>${p.ids.length > 1 ? `Sort ${plural(p.ids.length, "conversation")}` : "Categories"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <form data-form="mail-cats" class="mc-form">
      <p class="hint small">These are Ash HQ's categories. Gmail's labels aren't changed. Your choice sticks: later syncs and rules won't undo it.</p>
      <ul class="mc-list">${all.map((x) => `<li><label><input type="checkbox" name="c" value="${x.id}"${p.cur.includes(x.id) ? " checked" : ""}><span><b>${esc(x.name)}</b><em>${esc(x.desc || "")}</em></span></label></li>`).join("")}</ul>
      <div class="formfoot"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary">Save</button></div>
    </form>`;
};
R.forms["mail-cats"] = async (f) => {
  const p = H.panel(); if (!p) return;
  const want = new Set([...f.querySelectorAll("input[name=c]:checked")].map((x) => x.value));
  const all = [...MAIL_CATS.map((x) => x.id), ...customCats().map((x) => x.id)].filter((x) => x !== "spam");
  let change = null, failed = null;
  for (const id of p.ids) {
    const cur = new Set(p.ids.length === 1 ? p.cur : []);
    const add = [...want].filter((x) => !cur.has(x));
    const rm = p.ids.length === 1 ? all.filter((x) => cur.has(x) && !want.has(x)) : [];
    try { const r = await H.api.mailCats(id, add, rm); if (r.thread) patchThread(r.thread); change = { add, rm }; } catch (e) { failed = e; H.toast(e.message); }
  }
  // nothing changed (exploring sample data refuses it before it's sent, or the server said no): say that, not "Sorted"
  if (failed && !change) { H.closePanel(); H.toast(failed.message); H.render(); return; }
  c.sel.clear(); c.sumAt = 0; loadSummary(true);
  // one conversation from one sender: offer to do the same next time (a rule you can see, edit or switch off)
  const t = p.ids.length === 1 && c.threads.find((x) => x.id === p.ids[0]) || (c.open?.thread?.id === p.ids[0] ? c.open.thread : null);
  const sender = t?.from?.email && !t.from.email.includes(" ") ? t.from.email.toLowerCase() : null;
  const exists = sender && (hqOf(H.state()).mail.rules || []).some((x) => x.when.from === sender && !Object.keys(x.when).some((k) => k !== "from"));
  if (change && (change.add.length || change.rm.length) && sender && !exists) { H.openPanel({ kind: "mailteach", sender, add: change.add, rm: change.rm, name: t.from.name || sender }); }
  else { H.closePanel(); H.toast("Sorted"); }
  H.render();
};
R.panels.mailteach = (ctx, p) => {
  const names = (ids) => ids.map((x) => catName(x, customCats())).join(", ");
  return `<header class="ph"><div><div class="eyebrow">Sorted</div><h2>Do the same for future mail from ${esc(p.name)}?</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <div class="mt-body">
      <p>New mail from <b>${esc(p.sender)}</b> would ${[p.add.length ? `go in <b>${esc(names(p.add))}</b>` : "", p.rm.length ? `leave <b>${esc(names(p.rm))}</b>` : ""].filter(Boolean).join(" and ")}.</p>
      <p class="hint small">This becomes a rule you can see, edit or switch off in Inbox → Rules. It only changes Ash HQ's categories, never Gmail.</p>
      <div class="formfoot"><button type="button" class="btn ghost" data-close>Just this one</button><button type="button" class="btn primary" data-act="mail-teach">Always for this sender</button></div>
    </div>`;
};
R.acts["mail-teach"] = async () => {
  const p = H.panel(); if (!p) return false;
  const hq = hqOf(H.state());
  const rule = { id: `r${Math.random().toString(36).slice(2, 9)}`, name: `Mail from ${p.name}`.slice(0, 80), on: true, when: { from: p.sender }, then: { add: p.add, remove: p.rm }, learned: true };
  const stored = saveHQ({ ...hq, mail: { ...hq.mail, rules: [...(hq.mail.rules || []), rule] } });
  H.closePanel();
  // the rule is stored first, then everything already here is sorted by it (exploring samples: neither happens)
  const how = await stored;
  if (how === "sample") { H.toast("You're exploring sample data, so that rule stays in this tab only."); return false; }
  try { if (how === "saved") await H.api.reclassifyMail(); } catch { /* applied on the next sync anyway */ }
  c.key = null; c.sumAt = 0; loadSummary(true); loadList(params(H.ctx()));
  H.toast(`Done. Mail from ${p.sender} is sorted this way from now on (Inbox → Rules).`);
  return false;
};
R.acts["mail-to-task"] = () => {
  const t = c.open?.thread; if (!t) return false;
  const have = taskFromMail(t.id);
  if (have) { H.runAct("hq-edit", { kind: "task", id: have.id }); return false; } // made once: open it rather than add another
  const d = t.deadlines?.find((x) => x.date);
  H.runAct("hq-new", { kind: "task", preset: JSON.stringify({ title: `Reply: ${t.subject}`.slice(0, 200), due: d?.date || undefined, fromMail: t.id, notes: `From ${t.from?.name || t.from?.email} in Inbox (${t.subject}).${t.deadlines?.length ? ` Mentions: ${t.deadlines.map((x) => x.phrase).join(", ")}` : ""}` }) });
  return false;
};
R.acts["mail-to-event"] = () => {
  const t = c.open?.thread; if (!t) return false;
  const have = eventFromMail(H.state(), t.id);
  if (have) { H.runAct("ev-open", { id: have.id, date: have.start }); return false; }
  mailToEvent(t);
  return false;
};
const taskFromMail = (tid) => list(H.state(), "task").find((x) => x.fromMail === tid) || null;
/** What this conversation already became (an event, a task), or the buttons to make one: never twice. */
R.inboxOpen = () => c.open && !c.open.error ? c.open : null; // the open conversation, for other modules' buttons
function mailLinks(t, messages = []) {
  const ev = eventFromMail(H.state(), t.id), task = taskFromMail(t.id);
  const extra = R.mailExtras?.(t, messages) || "";
  const calish = t.cats.some((x) => ["appointments", "travel"].includes(x)) || t.deadlines?.some((d) => d.date);
  const actionish = t.needsReply || t.cats.includes("action") || t.deadlines?.length;
  if (!ev && !task && !calish && !actionish && !extra) return "";
  const day = (k) => new Date(`${k}T12:00`).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  return `<div class="ix-make">
    ${ev ? `<button type="button" class="ix-made" data-act="mail-to-event">${icon("calendar")}<span>On your calendar: <b>${esc(ev.title)}</b>, ${esc(day(ev.start))}</span></button>` : calish ? `<button type="button" class="btn sm" data-act="mail-to-event">${icon("calendar")}<span>Add to calendar</span></button>` : ""}
    ${task ? `<button type="button" class="ix-made" data-act="mail-to-task">${icon("tasks")}<span>Task: <b>${esc(task.title)}</b>${task.status === "done" ? " (done)" : task.due ? `, due ${esc(day(task.due))}` : ""}</span></button>` : actionish ? `<button type="button" class="btn sm" data-act="mail-to-task">${icon("tasks")}<span>Make a task</span></button>` : ""}
    ${extra}
  </div>`;
}

/* ── writing ── */
const draftId = (acct) => `${acct}:d${Math.random().toString(36).slice(2, 12)}`;
function quote(m) {
  const head = `On ${new Date(m.date).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}, ${m.from.name || m.from.email} wrote:`;
  const body = (m.text || m.snippet || "").split("\n").slice(0, 200).map((l) => `> ${l}`).join("\n");
  return `\n\n${head}\n${body}`;
}
R.acts["mail-compose"] = () => {
  const accts = c.summary?.accounts || [];
  const acct = params(H.ctx()).acct || accts[0]?.id;
  if (!acct) { location.hash = "#/connections"; return false; }
  const sig = hqOf(H.state()).mail.signatures?.[acct];
  H.openPanel({ kind: "compose", wide: true, draft: { id: draftId(acct), acct, to: "", cc: "", bcc: "", subject: "", text: sig ? `\n\n${sig}` : "", mode: "new" } });
  return false;
};
R.acts["mail-reply"] = (el) => {
  const o = c.open; if (!o?.messages?.length) return false;
  const mode = el.dataset.v;
  const msgs = o.messages;
  const last = [...msgs].reverse().find((m) => !m.sent) || msgs.at(-1);
  const me = (o.account?.account || "").toLowerCase();
  const fmt = (list) => list.filter((x) => x.email && x.email !== me).map((x) => (x.name ? `${x.name} <${x.email}>` : x.email)).join(", ");
  const target = last.replyTo || last.from;
  const to = mode === "forward" ? "" : fmt([target]);
  const cc = mode === "replyAll" ? fmt([...(last.to || []), ...(last.cc || [])].filter((x) => x.email !== target.email)) : "";
  const subj = o.thread.subject || "";
  const subject = mode === "forward" ? (/^fwd?:/i.test(subj) ? subj : `Fwd: ${subj}`) : (/^re:/i.test(subj) ? subj : `Re: ${subj}`);
  const sig = hqOf(H.state()).mail.signatures?.[o.thread.acct];
  const text = `${sig ? `\n\n${sig}` : ""}${mode === "forward" ? `\n\n---------- Forwarded message ----------\nFrom: ${last.from.name || ""} <${last.from.email}>\nDate: ${new Date(last.date).toLocaleString()}\nSubject: ${last.subject}\n\n${last.text || last.snippet || ""}` : quote(last)}`;
  H.openPanel({ kind: "compose", wide: true, draft: { id: draftId(o.thread.acct), acct: o.thread.acct, to, cc, bcc: "", subject, text, mode, thread: mode === "forward" ? null : o.thread.id, inReplyTo: mode === "forward" ? "" : last.msgId, references: mode === "forward" ? "" : `${last.references || ""} ${last.msgId || ""}`.trim() } });
  return false;
};
const draftState = { timer: null, status: "", sending: false };
R.acts["mail-cc"] = () => {
  const p = H.panel(); if (!p) return false;
  const f = document.querySelector("form[data-form=mail-send]");
  if (f) p.draft = readDraft(f); // keep what's typed
  p.cc = true; H.refreshPanel();
  document.querySelector('form[data-form=mail-send] input[name="cc"]')?.focus();
  return false;
};
R.acts["mail-draft-open"] = async (el) => {
  try {
    const all = (await H.api.mailDrafts()).drafts || [];
    const d = all.find((x) => x.id === el.dataset.id);
    if (!d) { H.toast("That draft isn't here any more"); c.sumAt = 0; loadSummary(true); return false; }
    const { sendState, connected, ...draft } = d;
    H.openPanel({ kind: "compose", wide: true, draft, uncertain: sendState === "uncertain", likely: d.send?.likely || null });
  } catch (e) { H.toast(e.message); }
  return false;
};
R.panels.compose = (ctx, p) => {
  const d = p.draft;
  const accts = c.summary?.accounts || [];
  const a = accts.find((x) => x.id === d.acct);
  const canSend = (a?.perms || []).includes("mail.send");
  const title = { reply: "Reply", replyAll: "Reply all", forward: "Forward" }[d.mode] || "New message";
  if (p.uncertain) {
    const at = d.send?.at ? new Date(d.send.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "earlier";
    return `<header class="ph"><div><div class="eyebrow">Not confirmed</div><h2>${esc(d.subject || "(no subject)")}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
      <div class="cp-check cp-unconf">
        <p class="cp-why">${icon("alert")}<span>You pressed Send ${esc(at)}, but Gmail's answer never arrived, so it may or may not have gone to <b>${esc(d.to || "the recipients")}</b>. Ash HQ won't send it again on its own.</span></p>
        ${p.likely ? `<p class="hint">Found a sent message with the same subject to the same people (${esc(new Date(p.likely.at).toLocaleString([], { timeStyle: "short", dateStyle: "medium" }))}). If that's this one, mark it sent.</p>` : p.checked ? `<p class="hint">It isn't in your Sent mail yet. Gmail can take a minute to show it; check again, or send it again if you're sure it didn't go.</p>` : ""}
        <div class="cp-acts">
          <button type="button" class="btn" data-act="mail-send-check"${p.checking ? " disabled" : ""}>${icon("search")}<span>${p.checking ? "Checking…" : p.checked ? "Check again" : "Check Sent mail"}</span></button>
          <button type="button" class="btn" data-act="mail-send-resolve" data-v="sent">${icon("check")}<span>It was sent</span></button>
          <button type="button" class="btn ghost" data-act="mail-send-resolve" data-v="draft">Keep as a draft</button>
          <button type="button" class="btn ${p.again ? "danger" : "ghost"}" data-act="mail-send-again"${draftState.sending ? " disabled" : ""}>${icon("send")}<span>${draftState.sending ? "Sending…" : p.again ? "Send again anyway" : "Send again"}</span></button>
        </div>
        ${p.again ? `<p class="hint small">Only if it isn't in Sent: sending again may give them two copies.</p>` : ""}
      </div>`;
  }
  if (p.confirm) {
    const to = parseAddressList(d.to), cc = parseAddressList(d.cc), bcc = parseAddressList(d.bcc);
    return `<header class="ph"><div><div class="eyebrow">Check before sending</div><h2>${esc(d.subject || "(no subject)")}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
      <div class="cp-check">
        <dl><div><dt>From</dt><dd>${esc(a?.account || "")}${a?.synthetic ? ` <em class="ix-synth">synthetic: goes to the made-up mailbox, no real email is sent</em>` : ""}</dd></div>
        <div><dt>To</dt><dd>${esc(to.map((x) => x.email).join(", ") || "—")}</dd></div>${cc.length ? `<div><dt>Cc</dt><dd>${esc(cc.map((x) => x.email).join(", "))}</dd></div>` : ""}${bcc.length ? `<div><dt>Bcc</dt><dd>${esc(bcc.map((x) => x.email).join(", "))}</dd></div>` : ""}</dl>
        <pre class="cp-prev">${esc(d.text.slice(0, 4000))}</pre>
        <div class="formfoot"><button type="button" class="btn ghost" data-act="mail-send-back">Back to editing</button><button type="button" class="btn primary" data-act="mail-send-now"${draftState.sending ? " disabled" : ""}>${icon("send")}<span>${draftState.sending ? "Sending…" : "Send now"}</span></button></div>
      </div>`;
  }
  const showCc = p.cc || d.cc || d.bcc;
  return `<header class="ph"><div><div class="eyebrow">${esc(title)}${a ? ` · ${esc(a.name)}` : ""}</div><h2>${esc(d.subject || (d.mode === "new" ? "Write a message" : title))}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <form class="cp" data-form="mail-send" data-draft="${esc(d.id)}" autocomplete="off">
      <label class="cp-row"><span>From</span><select name="acct"${d.thread ? " disabled" : ""}>${accts.map((x) => `<option value="${esc(x.id)}"${x.id === d.acct ? " selected" : ""}>${esc(x.name)}${x.synthetic ? " (synthetic)" : ""}</option>`).join("")}</select></label>
      <div class="cp-row cp-to"><label for="cp-to">To</label><input id="cp-to" name="to" value="${esc(d.to)}" placeholder="name@example.com, …" inputmode="email" autocomplete="email">${showCc ? "" : `<button type="button" class="linkbtn cp-ccb" data-act="mail-cc">Cc Bcc</button>`}</div>
      ${showCc ? `<label class="cp-row"><span>Cc</span><input name="cc" value="${esc(d.cc)}" inputmode="email"></label>
      <label class="cp-row"><span>Bcc</span><input name="bcc" value="${esc(d.bcc)}" inputmode="email"></label>` : `<input type="hidden" name="cc" value=""><input type="hidden" name="bcc" value="">`}
      <label class="cp-row"><span>Subject</span><input name="subject" value="${esc(d.subject)}"></label>
      <textarea name="text" rows="14" aria-label="Message">${esc(d.text)}</textarea>
      <div class="cp-foot">
        <span class="cp-status" data-cp-status>${esc(draftState.status)}</span>
        <button type="button" class="btn ghost" data-act="mail-draft-delete">Discard</button>
        ${canSend ? `<button type="submit" class="btn primary">${icon("send")}<span>Review &amp; send</span></button>` : `<a class="btn" href="/api/connect/google/start?perms=mail.send&amp;conn=${encodeURIComponent(d.acct)}" title="Ash HQ never sends on its own: you press Send each time.">Allow sending from this account</a>`}
      </div>
      ${canSend ? "" : `<p class="hint small">This account can't send from Ash HQ yet. Your draft is kept here; allowing sending asks Google for that one extra permission.</p>`}
    </form>`;
};
function readDraft(f) {
  const p = H.panel();
  const g = (n) => f.elements[n]?.value ?? "";
  return { ...p.draft, acct: f.elements.acct?.disabled ? p.draft.acct : g("acct"), to: g("to"), cc: g("cc"), bcc: g("bcc"), subject: g("subject"), text: g("text") };
}
async function saveDraft(f) {
  const d = readDraft(f);
  const p = H.panel(); if (!p) return;
  p.draft = d;
  try { await H.api.putDraft(d); draftState.status = `Draft saved ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`; }
  catch (e) { draftState.status = `Draft not saved: ${e.message}`; }
  const el = document.querySelector("[data-cp-status]"); if (el) el.textContent = draftState.status;
}
R.drafts = R.drafts || {};
if (globalThis.document) {
  document.addEventListener("input", (e) => {
    const f = e.target.closest?.("form[data-form=mail-send]");
    if (!f) return;
    draftState.status = "Editing…";
    clearTimeout(draftState.timer);
    draftState.timer = setTimeout(() => saveDraft(f), 1200);
  });
}
R.forms["mail-send"] = async (f) => {
  clearTimeout(draftState.timer);
  await saveDraft(f);
  const p = H.panel(); if (!p) return;
  if (!parseAddressList(`${p.draft.to},${p.draft.cc},${p.draft.bcc}`).length) { H.toast("Add at least one recipient"); return; }
  p.confirm = true;
  H.refreshPanel();
};
R.acts["mail-send-back"] = () => { const p = H.panel(); if (p) { p.confirm = false; H.refreshPanel(); } return false; };
async function doSend(resend) {
  const p = H.panel(); if (!p || draftState.sending) return false;
  draftState.sending = true; H.refreshPanel();
  try {
    const r = await H.api.sendMail(p.draft.id, resend);
    H.closePanel();
    H.toast(r?.already ? "That message was already sent" : "Sent");
    c.key = null; c.openId = null; c.sumAt = 0;
    setTimeout(() => { loadSummary(true); loadList(params(H.ctx())); }, 800);
  } catch (e) {
    const st = e.data?.state;
    if (st === "uncertain") { Object.assign(p, { uncertain: true, confirm: false, again: false, checked: false }); p.draft = { ...p.draft, send: { state: "uncertain", at: new Date().toISOString() } }; }
    else if (st === "sending") H.toast("It's already being sent. Wait a moment, then look in the Inbox.");
    else if (st === "sent") { H.closePanel(); H.toast("That message was already sent"); }
    else H.toast(`Not sent: ${e.message}`);
    c.sumAt = 0; loadSummary(true);
  }
  draftState.sending = false; H.refreshPanel?.();
  return false;
}
R.acts["mail-send-now"] = () => doSend(false);
R.acts["mail-send-again"] = () => {
  const p = H.panel(); if (!p) return false;
  if (!p.again) { p.again = true; H.refreshPanel(); return false; } // a second press, after the warning
  return doSend(true);
};
R.acts["mail-send-check"] = async () => {
  const p = H.panel(); if (!p || p.checking) return false;
  p.checking = true; H.refreshPanel();
  try {
    const r = await H.api.checkSent(p.draft.id);
    if (r.state === "sent") { H.closePanel(); H.toast("Found it in Sent: it was delivered to Gmail"); c.sumAt = 0; loadSummary(true); return false; }
    p.checked = true; p.likely = r.likely || null;
  } catch (e) { H.toast(e.message); }
  p.checking = false; H.refreshPanel();
  return false;
};
R.acts["mail-send-resolve"] = async (el) => {
  const p = H.panel(); if (!p) return false;
  const sent = el.dataset.v === "sent";
  try {
    await H.api.resolveSend(p.draft.id, sent);
    if (sent) { H.closePanel(); H.toast("Marked as sent"); }
    else { p.uncertain = false; p.draft = { ...p.draft, send: null }; H.refreshPanel(); H.toast("Kept as a draft"); }
    c.sumAt = 0; loadSummary(true);
  } catch (e) { H.toast(e.message); }
  return false;
};
R.acts["mail-draft-delete"] = async () => {
  const p = H.panel(); if (!p) return false;
  clearTimeout(draftState.timer);
  try { await H.api.deleteDraft(p.draft.id); } catch (e) { if (e.sample) { H.toast(e.message); return false; } /* otherwise it may never have been saved */ }
  H.closePanel(); H.toast("Draft discarded");
  return false;
};

/* ── keyboard ── */
if (globalThis.document) {
  document.addEventListener("keydown", (e) => {
    if (H.ctx?.()?.page !== "inbox") return;
    const a = document.activeElement;
    if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]") || (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)))) return;
    const p = params(H.ctx());
    const rows = c.threads;
    const k = e.key;
    const act = (name, v) => { e.preventDefault(); e.stopPropagation(); H.runAct(name, v ? { v } : {}); };
    if (k === "j" || k === "k") {
      e.preventDefault(); e.stopPropagation();
      const cur = rows.findIndex((t) => t.id === p.t);
      const base = c.focus >= 0 ? c.focus : cur;
      c.focus = Math.max(0, Math.min(rows.length - 1, base + (k === "j" ? 1 : -1)));
      if (p.t && rows[c.focus]) go({ t: rows[c.focus].id }); else H.render();
    } else if ((k === "o" || k === "Enter") && rows[c.focus]) { e.preventDefault(); e.stopPropagation(); go({ t: rows[c.focus].id }); }
    else if (k === "u" && p.t) { e.preventDefault(); e.stopPropagation(); go({ t: null }); }
    else if (k === "/") { e.preventDefault(); e.stopPropagation(); document.querySelector(".ix-search input")?.focus(); }
    else if (k === "c") act("mail-compose");
    else if (k === "x" && rows[c.focus]) { e.preventDefault(); e.stopPropagation(); const id = rows[c.focus].id; c.sel.has(id) ? c.sel.delete(id) : c.sel.add(id); H.render(); }
    else if (p.t && c.open?.thread) {
      if (k === "r") act("mail-reply", "reply");
      else if (k === "a") act("mail-reply", "replyAll");
      else if (k === "f") act("mail-reply", "forward");
      else if (k === "e" && c.open.account?.canModify) act("mail-do", c.open.thread.inbox ? "archive" : "inbox");
      else if (k === "s" && c.open.account?.canModify) act("mail-do", c.open.thread.starred ? "unstar" : "star");
      else if (k === "#" && c.open.account?.canModify) act("mail-do", "trash");
    }
    if (k === "?") { e.preventDefault(); e.stopPropagation(); H.openPanel({ kind: "mailkeys" }); }
  });
  document.addEventListener("change", (e) => {
    const id = e.target.dataset?.ixSel;
    if (!id) return;
    e.target.checked ? c.sel.add(id) : c.sel.delete(id);
    H.render();
  });
}

/* ── Rules & categories (#/mailrules) ── */
R.pages.mailrules = {
  title: "Inbox rules",
  render: (ctx) => {
    const m = hqOf(ctx.state).mail;
    const accts = c.summary?.accounts || [];
    const cats = [...MAIL_CATS, ...m.categories];
    const rule = (r, i) => `<li class="mr-row${r.on ? "" : " off"}">
      <div class="mr-main"><b>${esc(r.name)}</b><span>When ${esc(Object.entries(r.when).map(([k, v]) => `${{ from: "sender contains", domain: "sender's domain is", acct: "account is", subject: "subject contains", words: "mentions", label: "has label", attach: "has a file", contact: v ? "from someone you know" : "from someone new" }[k] || k}${typeof v === "string" ? ` “${k === "acct" ? accts.find((a) => a.id === v)?.name || v : v}”` : ""}`).join(" and "))} → ${esc([...r.then.add.map((x) => `add ${catName(x, m.categories)}`), ...r.then.remove.map((x) => `remove ${catName(x, m.categories)}`)].join(", "))}</span></div>
      <div class="mr-acts"><button type="button" class="nav" data-act="mr-move" data-i="${i}" data-v="-1"${i === 0 ? " disabled" : ""} aria-label="Earlier">↑</button><button type="button" class="nav" data-act="mr-move" data-i="${i}" data-v="1"${i === m.rules.length - 1 ? " disabled" : ""} aria-label="Later">↓</button>
      <button type="button" class="switch${r.on ? " on" : ""}" role="switch" aria-checked="${r.on}" data-act="mr-toggle" data-i="${i}" aria-label="Rule on"><i></i></button>
      <button type="button" class="btn sm" data-act="mr-edit" data-i="${i}">Edit</button></div>
    </li>`;
    return `${header(ctx, { title: "Inbox rules", sub: "Rules sort mail into Ash HQ's categories. They never delete mail or change Gmail's labels, and they can always be undone by editing or switching them off." })}
      <div class="hq-cols"><div class="col">
        <section class="card hq-sec"><div class="cardhead"><h2 data-ico="list">Your rules</h2><button type="button" class="btn sm primary" data-act="mr-edit" data-i="-1">${icon("plus")}<span>New rule</span></button></div>
          ${m.rules.length ? `<ol class="mr-list">${m.rules.map(rule).join("")}</ol><p class="hint small">Rules run in order, after Ash HQ's own sorting; a later rule can remove what an earlier one added. Your corrections on a single conversation always win.</p>` : `<p class="hint">No rules yet. Ash HQ already sorts mail on its own (and tells you why); add a rule when you want something sorted your way, like every email from a domain into Business.</p>`}
        </section>
        <section class="card hq-sec"><div class="cardhead"><h2 data-ico="grid">Categories</h2></div>
          <ul class="mr-cats">${cats.map((x) => `<li><b>${esc(x.name)}</b><span>${esc(x.desc || "Your own category")}</span>${x.id.startsWith("u") ? `<button type="button" class="linkbtn" data-act="mr-cat-del" data-v="${x.id}">Remove</button>` : ""}</li>`).join("")}</ul>
          <form class="mr-add" data-form="mr-cat-add"><input name="name" maxlength="40" placeholder="New category name" aria-label="New category name"><button type="submit" class="btn sm">Add</button></form>
        </section>
      </div><div class="col">
        <section class="card hq-sec"><div class="cardhead"><h2 data-ico="star">Always important</h2></div>
          <form data-form="mr-lists"><label class="field"><span>People (one address per line)</span><textarea name="vip" rows="4" placeholder="someone@example.com">${esc(m.vip.join("\n"))}</textarea></label>
          <label class="field"><span>Domains that mean business</span><textarea name="biz" rows="3" placeholder="specularstudio.example">${esc(m.businessDomains.join("\n"))}</textarea></label>
          <label class="hq-check"><input type="checkbox" name="omr"${m.openMarksRead ? " checked" : ""}> Opening a conversation marks it read in Gmail (when that account allows organising)</label>
          <div class="formfoot"><button type="submit" class="btn primary">Save</button></div></form>
        </section>
        <section class="card hq-sec"><div class="cardhead"><h2 data-ico="edit">Signatures</h2></div>
          ${accts.length ? `<form data-form="mr-sigs">${accts.map((a) => `<label class="field"><span>${esc(a.name)}</span><textarea name="sig:${a.id}" rows="3">${esc(m.signatures?.[a.id] || "")}</textarea></label>`).join("")}<div class="formfoot"><button type="submit" class="btn primary">Save</button></div></form>` : `<p class="hint">Connect an account to add a signature.</p>`}
        </section>
        <section class="card hq-sec"><div class="cardhead"><h2 data-ico="spark">AI help with email</h2></div>
          <p class="hint">Ash AI can answer questions about your email when you allow “Email” on the <a href="#/ask">Ask Ash</a> page (it then sees only the subject, sender, date and preview of matching mail, marked as untrusted). It doesn't sort, summarise or write mail on its own; the rule-based sorting here works without it.</p>
        </section>
      </div></div>`;
  },
  mount: () => { loadSummary(); },
};
const mailHQ = () => hqOf(H.state()).mail;
const saveMail = async (next, msg) => {
  const hq = hqOf(H.state());
  const stored = saveHQ({ ...hq, mail: { ...hq.mail, ...next } });
  if (msg) H.toast(msg);
  if (await stored === "sample") return; // exploring: kept in this tab, so there's nothing to re-sort by
  try { await H.api.reclassifyMail(); c.key = null; c.sumAt = 0; } catch { /* reclassified on the next sync */ }
};
R.acts["mr-toggle"] = (el) => { const rules = [...mailHQ().rules]; const i = Number(el.dataset.i); rules[i] = { ...rules[i], on: !rules[i].on }; saveMail({ rules }, rules[i].on ? "Rule on" : "Rule off"); return false; };
R.acts["mr-move"] = (el) => { const rules = [...mailHQ().rules]; const i = Number(el.dataset.i), j = i + Number(el.dataset.v); if (j < 0 || j >= rules.length) return false; [rules[i], rules[j]] = [rules[j], rules[i]]; saveMail({ rules }); return false; };
R.acts["mr-edit"] = (el) => { const i = Number(el.dataset.i); H.openPanel({ kind: "mailrule", i, rule: i >= 0 ? structuredClone(mailHQ().rules[i]) : { name: "", on: true, when: {}, then: { add: [], remove: [] } } }); return false; };
R.panels.mailrule = (ctx, p) => {
  const r = p.rule, w = r.when, m = mailHQ();
  const accts = c.summary?.accounts || [];
  const cats = [...MAIL_CATS, ...m.categories];
  const box = (name, list) => `<div class="mr-cats-pick">${cats.map((x) => `<label><input type="checkbox" name="${name}" value="${x.id}"${list.includes(x.id) ? " checked" : ""}>${esc(x.name)}</label>`).join("")}</div>`;
  return `<header class="ph"><div><div class="eyebrow">Inbox rule</div><h2>${p.i >= 0 ? "Edit rule" : "New rule"}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
    <form data-form="mailrule" class="mr-form">
      <label class="field"><span>Name</span><input name="name" value="${esc(r.name)}" maxlength="80" placeholder="Bank mail"></label>
      <fieldset><legend>When a conversation…</legend>
        <label class="field"><span>Sender contains</span><input name="from" value="${esc(w.from || "")}" placeholder="alerts@"></label>
        <label class="field"><span>Sender's domain is</span><input name="domain" value="${esc(w.domain || "")}" placeholder="chase.com"></label>
        <label class="field"><span>Subject contains</span><input name="subject" value="${esc(w.subject || "")}"></label>
        <label class="field"><span>Mentions any of (commas between)</span><input name="words" value="${esc(w.words || "")}" placeholder="invoice, receipt"></label>
        <label class="field"><span>Account</span><select name="acct"><option value="">Any</option>${accts.map((a) => `<option value="${a.id}"${w.acct === a.id ? " selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label>
        <label class="field"><span>Sender</span><select name="contact"><option value="">Anyone</option><option value="yes"${w.contact === true ? " selected" : ""}>Someone you know</option><option value="no"${w.contact === false ? " selected" : ""}>Someone new</option></select></label>
        <label class="hq-check"><input type="checkbox" name="attach"${w.attach ? " checked" : ""}> Has a file attached</label>
      </fieldset>
      <fieldset><legend>Then add these categories</legend>${box("add", r.then.add)}</fieldset>
      <fieldset><legend>…and take these away</legend>${box("remove", r.then.remove)}</fieldset>
      <div class="mr-test" data-mr-test>${p.test ? `<p><b>${plural(p.test.count, "conversation")}</b> match out of ${p.test.scanned} checked.${p.test.examples.length ? "" : ""}</p><ul>${p.test.examples.map((x) => `<li>${esc(x.subject)} <em>${esc(x.from?.email || "")}</em></li>`).join("")}</ul>` : `<p class="hint small">Test it to see which conversations it would match. Nothing changes until you save.</p>`}</div>
      <div class="formfoot">${p.i >= 0 ? `<button type="button" class="btn ghost" data-act="mr-del">Delete</button>` : ""}<button type="button" class="btn" data-act="mr-test">Test</button><button type="submit" class="btn primary">Save rule</button></div>
    </form>`;
};
function readRule(f) {
  const g = (n) => String(f.elements[n]?.value || "").trim();
  const when = {};
  for (const k of ["from", "domain", "subject", "words", "acct"]) if (g(k)) when[k] = g(k);
  if (f.elements.attach.checked) when.attach = true;
  if (g("contact") === "yes") when.contact = true; else if (g("contact") === "no") when.contact = false;
  const pick = (n) => [...f.querySelectorAll(`input[name=${n}]:checked`)].map((x) => x.value);
  const p = H.panel();
  return { ...(p.rule.id ? { id: p.rule.id } : { id: `r${Math.random().toString(36).slice(2, 9)}` }), name: g("name") || "Untitled rule", on: p.rule.on !== false, when, then: { add: pick("add"), remove: pick("remove") } };
}
R.acts["mr-test"] = async () => {
  const f = document.querySelector("form[data-form=mailrule]"); if (!f) return false;
  const p = H.panel(); p.rule = readRule(f);
  try { p.test = await H.api.testMailRule(p.rule); } catch (e) { H.toast(e.message); return false; }
  H.refreshPanel();
  return false;
};
R.forms.mailrule = (f) => {
  const p = H.panel(); const r = readRule(f);
  if (!Object.keys(r.when).length) { H.toast("Add at least one condition"); return; }
  if (!r.then.add.length && !r.then.remove.length) { H.toast("Choose a category to add or take away"); return; }
  const rules = [...mailHQ().rules];
  if (p.i >= 0) rules[p.i] = r; else rules.push(r);
  H.closePanel();
  saveMail({ rules }, "Rule saved; your mail is being re-sorted");
};
R.acts["mr-del"] = () => { const p = H.panel(); if (!p || p.i < 0 || !confirm("Delete this rule? Mail it sorted goes back to Ash HQ's own sorting.")) return false; const rules = mailHQ().rules.filter((_, i) => i !== p.i); H.closePanel(); saveMail({ rules }, "Rule deleted"); return false; };
R.forms["mr-cat-add"] = (f) => {
  const name = f.elements.name.value.trim(); if (!name) return;
  const categories = [...mailHQ().categories, { id: `u${Math.random().toString(36).slice(2, 8)}`, name }];
  saveMail({ categories }, `Added “${name}”`);
};
R.acts["mr-cat-del"] = (el) => { if (!confirm("Remove this category? Rules that use it lose that part.")) return false; saveMail({ categories: mailHQ().categories.filter((x) => x.id !== el.dataset.v) }, "Category removed"); return false; };
R.forms["mr-lists"] = (f) => {
  const lines = (v) => String(v || "").split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
  saveMail({ vip: lines(f.elements.vip.value), businessDomains: lines(f.elements.biz.value), openMarksRead: f.elements.omr.checked }, "Saved");
};
R.forms["mr-sigs"] = (f) => {
  const signatures = {};
  for (const el of f.querySelectorAll("textarea")) { const id = el.name.slice(4); if (el.value.trim()) signatures[id] = el.value.trim(); }
  const hq = hqOf(H.state());
  saveHQ({ ...hq, mail: { ...hq.mail, signatures } });
  H.toast("Signatures saved");
};

/* nav counts: unread in the inbox, shown beside Inbox in the rail */
R.counts = R.counts || {};
R.counts.inboxnav = () => (c.summary?.counts?.unread ? String(c.summary.counts.unread) : "");
R.counts.tabinbox = () => (c.summary?.counts?.unread ? "•" : ""); // the phone tab bar: a dot, not a number
export function inboxSummary() { loadSummary(); return c.summary; }

/* ── compact list and the shortcut sheet ── */
R.acts["mail-density"] = () => { const hq = hqOf(H.state()); saveHQ({ ...hq, mail: { ...hq.mail, compact: !hq.mail.compact } }); return false; };
const KEYS = [
  ["Move", [["j", "Next conversation"], ["k", "Previous conversation"], ["o or Enter", "Open"], ["u", "Back to the list"], ["x", "Select"], ["/", "Search"]]],
  ["In a conversation", [["r", "Reply"], ["a", "Reply all"], ["f", "Forward"], ["e", "Archive (or back to the inbox)"], ["s", "Star"], ["#", "Move to trash"]]],
  ["Anywhere", [["c", "Write"], ["?", "This list"]]],
];
R.panels.mailkeys = () => `<header class="ph"><div><div class="eyebrow">Inbox</div><h2>Keyboard shortcuts</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
  <div class="ix-keys">${KEYS.map(([g, ks]) => `<section><h3>${esc(g)}</h3><dl>${ks.map(([k, d]) => `<div><dt>${k.split(" or ").map((x) => `<kbd>${esc(x)}</kbd>`).join(" or ")}</dt><dd>${esc(d)}</dd></div>`).join("")}</dl></section>`).join("")}
  <p class="hint small">Archive, star and trash need the account's permission to change mail; Ash HQ asks before anything is sent.</p></div>`;

/* Sprint 11 §8: corrections: your own priority for a conversation, and less from a sender (kept in settings; nothing changes at Gmail) */
R.acts["mail-prio"] = (el) => {
  const t = c.open?.thread; if (!t) return false;
  const hq = hqOf(H.state()), prio = { ...(hq.mail.prio || {}) };
  if (el.dataset.v) prio[t.id] = el.dataset.v; else delete prio[t.id];
  saveHQ({ ...hq, mail: { ...hq.mail, prio } });
  H.toast(el.dataset.v ? `Marked ${el.dataset.v === "high" ? "more" : "less"} important` : "Back to automatic");
  return false;
};
R.acts["mail-mute"] = (el) => {
  const e = String(el.dataset.e || "").toLowerCase(); if (!e) return false;
  const hq = hqOf(H.state()), muted = new Set(hq.mail.muted || []);
  const was = muted.has(e); if (was) muted.delete(e); else muted.add(e);
  saveHQ({ ...hq, mail: { ...hq.mail, muted: [...muted] } });
  H.toast(was ? `Showing ${e} as usual` : `Less from ${e}: lower priority, never deleted`, { label: "Undo", run: () => saveHQ({ ...hqOf(H.state()), mail: { ...hqOf(H.state()).mail, muted: hq.mail.muted } }) });
  return false;
};
