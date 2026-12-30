/* The HTTP side of connections and Ash Inbox (all behind sign-in).

     GET  /api/connections                    your connections (public view), what each provider needs
     POST /api/connections/synthetic          { preset: personal|business, name } a labelled made-up account
     POST /api/connections/simplefin          { token, name, kind } or { synthetic: true }: claim a SimpleFIN setup token
     DELETE /api/connections/:id?data=remove  also remove bank data a SimpleFIN connection imported (kept by default)
     GET  /api/connect/google/start?perms=…   → Google's consent page (state tied to this session)
     GET  /api/connect/google/callback        ← Google; checks the state, keeps sealed tokens, → Connections
     PUT  /api/connections/:id                { name, kind, services: { mail: { on, options }, … } }
     POST /api/connections/:id/sync           { service } sync now
     DELETE /api/connections/:id              revoke (where the provider allows), forget tokens, remove synced copies

     GET  /api/mail/threads?box&cat&side&acct&kind&unread&starred&attach&q&cursor&limit   one page of threads
     GET  /api/mail/summary?acct&kind         counts, accounts, and what needs a reply or is waiting
     GET  /api/mail/thread/:id                a thread with its messages (HTML made safe)
     POST /api/mail/thread/:id/cats           { add, rm } your correction (Ash HQ categories only)
     POST /api/mail/thread/:id/handled        { done } "no reply needed" (or undo)
     POST /api/mail/thread/:id/do             { action: archive|inbox|read|unread|star|unstar|trash, confirm }
                                              → Gmail, only with the Organise permission; trash needs confirm
     GET  /api/mail/attachment?msg&att        download (never shown inline)
     GET  /api/mail/drafts · PUT/DELETE /api/mail/drafts/:id   drafts, kept here until you send or delete
     POST /api/mail/send                      { draft, confirm: true, resend } — only with the Send permission; once per draft
     POST /api/mail/send/check                { draft } after an unconfirmed send: look for it in Sent (read-only)
     POST /api/mail/send/resolve              { draft, sent } you say whether it went
     POST /api/mail/rules/test                { rule } how many threads it would match, with examples
     POST /api/mail/reclassify                apply changed rules to everything stored

     GET  /api/calendar/calendars             connected calendars: which sync, which can be changed
     POST /api/calendar/create                { conn, cal, event, sendUpdates: all|none, meet } create in Google
     POST /api/calendar/rsvp                  { id, response: accepted|tentative|declined }
     POST /api/calendar/occurrence            { id, date, action: skip|edit, event, sendUpdates }: one date of a series
     POST /api/calendar/freebusy              { emails, from, to }: guests' busy times where shared, others unknown
     PUT/DELETE /api/items/event/ev_g…        (routed here) change or delete at Google first, ?notify=all

   Every write to Gmail is something you pressed; nothing here runs on its own. */

import { randomBytes } from "node:crypto";
import { ApiError, GOOGLE_PERMS } from "./google.mjs";
import { PROVIDERS } from "./connections.mjs";
import { buildRaw, validEmail } from "./gmail.mjs";
import { ruleMatches, parseAddressList } from "../js/hq/mail.js";
import { cleanMail, cleanRecord } from "../js/hq/records.js";
import { gcalRef } from "../js/hq/gcalmap.js";

const ACTIONS = {
  archive: { remove: ["INBOX"] }, inbox: { add: ["INBOX"] }, read: { remove: ["UNREAD"] }, unread: { add: ["UNREAD"] },
  star: { add: ["STARRED"] }, unstar: { remove: ["STARRED"] },
};

export function createConnectApi({ store, conns, mail, gmail, gcal, json, readJson, redirect, sessionOf, googleInfo, onCalendarPurge = async () => {} }) {
  const fail = (res, e) => {
    // an input problem (no status from a provider) is the request's fault: 400; a provider's 5xx is 502
    const status = e instanceof ApiError ? (e.kind === "permission" ? 403 : e.kind === "setup" ? 409 : e.kind === "auth" ? 401 : e.kind === "rate" ? 429 : e.kind === "permanent" && (!e.status || e.status < 500) ? 400 : 502) : (e.status || 500);
    return json(res, status === 401 ? 409 : status, { error: e.message || "Something went wrong", kind: e.kind || null });
  };
  const has = (c, perm) => (c?.perms || []).includes(perm) || (perm === "mail.read" && (c?.perms || []).includes("mail.modify"));
  const accountOfThread = async (tid) => conns.get(String(tid).split(":")[0]);
  const msgsOf = async (tid) => (await store.extList("mmsg", { tags: [`thr:${tid}`], limit: 500, order: "asc" })).rows.map((r) => r.data);
  const purge = async (c) => { await mail.purgeAccount(c.id); await store.extDeletePrefix("msent", `${c.id}:`); await onCalendarPurge(c); };

  /* ── sending, once ── */
  const creating = new Set(); // calendar request keys being added right now
  const sending = new Map(); // draft id → the send in flight (a second request for the same draft is refused)
  const SENDING_STALE = 2 * 60_000; // "sending" this long ago with no outcome (the server restarted mid-send): uncertain
  const sendStateOf = (d) => {
    const st = d?.send?.state || null;
    if (st === "sending" && !sending.has(d.id) && Date.now() - Date.parse(d.send.at) > SENDING_STALE) return "uncertain";
    return st;
  };
  const putDraftRow = (d) => store.extPut("mdraft", [{ id: d.id, sort: d.updatedAt || new Date().toISOString(), tags: [`acct:${d.acct}`, ...(d.send?.state ? [`send:${d.send.state}`] : [])], search: `${d.subject} ${d.to}`.toLowerCase(), data: d }]);
  /** It went: keep a receipt (so a repeated request answers "already sent") and drop the draft. Receipts last 30 days. */
  async function markSent(d, { gid, at, msgId }) {
    await store.extPut("msent", [{ id: d.id, sort: at, tags: [`acct:${d.acct}`], search: "", data: { draft: d.id, acct: d.acct, gid, at, msgId, subject: d.subject, to: d.to } }]);
    await store.extDelete("mdraft", [d.id]);
    const old = await store.extIds("msent", { until: new Date(Date.now() - 30 * 86400000).toISOString() });
    if (old.length) await store.extDelete("msent", old.map((x) => x.id));
  }
  /** Find an unconfirmed send in Gmail's Sent mail: by the Message-ID Ash HQ gave it, else by subject and recipients. */
  async function findSent(c, d) {
    const { call, endpoints } = conns.apiFor(c);
    const base = `${endpoints.gmail}/users/me`;
    if (d.send?.msgId) {
      const r = await call(`${base}/messages`, { query: { q: `rfc822msgid:${d.send.msgId.replace(/[<>]/g, "")}`, includeSpamTrash: true, maxResults: 5 } });
      if (r.messages?.length) return { exact: true, gid: r.messages[0].id };
    }
    const after = Math.floor((Date.parse(d.send?.at || 0) - 120_000) / 1000);
    const r = await call(`${base}/messages`, { query: { q: `in:sent after:${after}`, maxResults: 25 } });
    const want = parseAddressList(d.to).map((x) => x.email.toLowerCase());
    for (const m of r.messages || []) {
      const x = await call(`${base}/messages/${m.id}`, { query: { format: "metadata", metadataHeaders: ["Subject", "To"] } });
      const h = Object.fromEntries((x.payload?.headers || []).map((y) => [y.name.toLowerCase(), y.value]));
      const to = new Set(parseAddressList(h.to || "").map((y) => y.email.toLowerCase()));
      if ((h.subject || "") === (d.subject || "") && want.every((e) => to.has(e))) return { exact: false, gid: m.id, at: new Date(Number(x.internalDate) || Date.now()).toISOString() };
    }
    return null;
  }
  const purgeFinance = async (c) => {
    for (const t of await store.listItems("txn")) if (t.importId === `sf:${c.id}`) await store.deleteItem("txn", t.id);
    for (const a of await store.listItems("account")) if (String(a.extId || "").startsWith(`sf:${c.id}|`)) {
      if (a.id.startsWith("ac_sf")) await store.deleteItem("account", a.id); // made by the connection
      else await store.putItem("account", a.id, { ...a, extId: undefined, balances: (a.balances || []).filter((x) => x.source !== "connected") }); // yours: only its connected balances go
    }
  };

  async function handle(req, res, method, rawPath, url) {
    let path;
    try { path = decodeURIComponent(rawPath); } catch { return json(res, 400, { error: "Bad address" }); }
    try {
      /* ── connections ── */
      if (path === "/api/connections" && method === "GET") {
        const perms = { ...Object.fromEntries(Object.entries(GOOGLE_PERMS).map(([k, v]) => [k, { label: v.label, detail: v.detail, service: v.service }])), "fin.read": { label: "Read balances and transactions", detail: "Read-only: SimpleFIN can't move money or change anything at your bank.", service: "finance" } };
        return json(res, 200, { connections: await conns.list(), providers: googleInfo(), perms });
      }
      if (path === "/api/connections/synthetic" && method === "POST") {
        const b = await readJson(req);
        const c = await conns.createSynthetic({ preset: b?.preset === "business" ? "business" : "personal", name: typeof b?.name === "string" ? b.name.slice(0, 60) : "" });
        conns.runService(c.id, "mail", { manual: true }).catch(() => {});
        conns.runService(c.id, "calendar", { manual: true }).catch(() => {});
        return json(res, 200, { ok: true, id: c.id });
      }
      if (path === "/api/connections/simplefin" && method === "POST") {
        // a SimpleFIN setup token, claimed once here; or (synthetic) the invented Bridge
        const b = await readJson(req);
        const synthetic = b?.synthetic === true;
        if (!synthetic && !String(b?.token || "").trim()) return json(res, 400, { error: "Paste the setup token from your SimpleFIN Bridge account" });
        const c = await conns.createSimplefinConn({ token: String(b?.token || "").slice(0, 2000), name: typeof b?.name === "string" ? b.name.slice(0, 60) : "", kind: b?.kind, synthetic });
        await conns.runService(c.id, "finance", { manual: true }); // a first look: which accounts are there (balances only)
        return json(res, 200, { ok: true, id: c.id });
      }
      if (path === "/api/connect/google/start" && method === "GET") {
        const perms = String(url.searchParams.get("perms") || "").split(",").filter(Boolean);
        try {
          const to = conns.oauthStart({ perms, connId: url.searchParams.get("conn") || null, bindTo: sessionOf(req), loginHint: url.searchParams.get("hint") || "", pick: url.searchParams.get("pick") === "1" });
          return redirect(res, to);
        } catch (e) { return redirect(res, `/#/connections?error=${encodeURIComponent(e.message)}`); }
      }
      if (path === "/api/connect/google/callback" && method === "GET") {
        try {
          const c = await conns.oauthFinish({ state: url.searchParams.get("state"), code: url.searchParams.get("code"), error: url.searchParams.get("error"), bindTo: sessionOf(req) });
          for (const s of ["mail", "calendar"]) conns.runService(c.id, s).catch(() => {});
          return redirect(res, `/#/connections?connected=${encodeURIComponent(c.id)}`);
        } catch (e) { return redirect(res, `/#/connections?error=${encodeURIComponent(e.message)}`); }
      }
      const cm = path.match(/^\/api\/connections\/(c[0-9a-f]{8})(\/sync)?$/);
      if (cm) {
        const c = await conns.get(cm[1]);
        if (!c) return json(res, 404, { error: "No such connection" });
        if (method === "PUT" && !cm[2]) { await conns.edit(c.id, await readJson(req)); mail.invalidate(); return json(res, 200, { ok: true }); }
        if (method === "POST" && cm[2]) {
          const b = await readJson(req);
          const services = b?.service ? [b.service] : PROVIDERS[c.provider]?.services || [];
          const results = {};
          for (const s of services) results[s] = await conns.runService(c.id, s, { manual: true });
          return json(res, 200, { ok: Object.values(results).every((r) => r.ok || r.skipped), results });
        }
        if (method === "DELETE" && !cm[2]) {
          // bank data you imported is yours, like a CSV import: kept unless you ask for it to go
          const dropFinance = url.searchParams.get("data") === "remove";
          return json(res, 200, { ok: true, ...(await conns.remove(c.id, { purge: async (x) => { await purge(x); if (dropFinance || x.provider === "synthfin") await purgeFinance(x); } })) });
        }
      }

      /* ── calendar ── */
      if (path === "/api/calendar/calendars" && method === "GET") {
        const list = (await conns.list()).filter((c) => c.services.calendar?.allowed);
        const raw = await Promise.all(list.map((c) => conns.get(c.id)));
        return json(res, 200, { accounts: list.map((c, i) => ({ id: c.id, name: c.name, account: c.account, synthetic: c.synthetic, writable: c.perms.includes("cal.write"), status: c.services.calendar, calendars: (raw[i]?.services?.calendar?.cp?.cals || []).map((x) => ({ ...x, on: c.services.calendar.options?.cals?.[x.id] !== false, private: c.services.calendar.options?.priv?.[x.id] === true, writable: c.perms.includes("cal.write") && ["owner", "writer"].includes(x.role) })) })) });
      }
      if (path === "/api/calendar/create" && method === "POST") {
        const b = await readJson(req);
        const c = await conns.get(String(b?.conn || ""));
        if (!c) return json(res, 400, { error: "Pick a connected calendar" });
        if (!c.perms.includes("cal.write")) return json(res, 403, { error: "Creating events needs the “Change your calendar events” permission. Allow it from Connections.", kind: "permission" });
        const rec = cleanRecord("event", { ...(b?.event || {}), id: "tmp" });
        if (!rec) return json(res, 400, { error: "An event needs a title and a date" });
        if (rec.fromMail && (await store.listItems("event")).some((e) => e.fromMail === rec.fromMail && e.start === rec.start)) return json(res, 409, { error: "That email is already on your calendar", duplicate: true });
        const key = /^[\w-]{8,64}$/.test(b?.key || "") ? b.key : "";
        if (key && creating.has(key)) return json(res, 409, { error: "That event is already being added.", duplicate: true });
        if (key) creating.add(key);
        try {
          const item = await gcal.insert(conns.apiFor(c), c, String(b.cal || c.account), rec, { sendUpdates: b?.sendUpdates === "all" ? "all" : "none", meet: b?.meet === true, key });
          return json(res, 200, { ok: true, item });
        } finally { creating.delete(key); }
      }
      if (path === "/api/calendar/occurrence" && method === "POST") {
        // one date of a repeating Google event: { id, date, action: "skip" | "edit", event, sendUpdates }
        const b = await readJson(req);
        const series = await store.getItem("event", String(b?.id || ""));
        const ref = gcalRef(series);
        if (!series?.recur || !ref) return json(res, 404, { error: "That isn't a repeating event from a connected Google calendar" });
        if (!/^\d{4}-\d{2}-\d{2}$/.test(b?.date || "")) return json(res, 400, { error: "Which date?" });
        const c = await conns.get(ref.conn);
        if (!c?.perms.includes("cal.write")) return json(res, 403, { error: "Changing events needs the “Change your calendar events” permission. Allow it from Connections.", kind: "permission" });
        const sendUpdates = b?.sendUpdates === "all" ? "all" : "none";
        if (b.action === "skip") return json(res, 200, { ok: true, item: await gcal.skipOccurrence(conns.apiFor(c), c, series, b.date, { sendUpdates }) });
        if (b.action !== "edit") return json(res, 400, { error: "Skip or edit?" });
        const next = cleanRecord("event", { ...series, ...(b.event || {}), id: "tmp", recur: undefined });
        if (!next) return json(res, 400, { error: "An event needs a title and a date" });
        try {
          const item = await gcal.updateOccurrence(conns.apiFor(c), c, series, b.date, next, { sendUpdates });
          return json(res, 200, { ok: true, item, series: await store.getItem("event", series.id) });
        } catch (e) {
          if (e.status === 412) return json(res, 409, { error: "That date changed in Google Calendar since it was last synced, so your change wasn't applied. Sync, then try again.", conflict: true });
          throw e;
        }
      }
      if (path === "/api/calendar/rsvp" && method === "POST") {
        const b = await readJson(req);
        const prev = await store.getItem("event", String(b?.id || ""));
        const ref = gcalRef(prev);
        if (!ref) return json(res, 404, { error: "That event isn't from a connected Google calendar" });
        const c = await conns.get(ref.conn);
        if (!c?.perms.includes("cal.write")) return json(res, 403, { error: "Answering invitations needs the “Change your calendar events” permission.", kind: "permission" });
        if (!["accepted", "tentative", "declined"].includes(b?.response)) return json(res, 400, { error: "Accept, maybe or decline" });
        return json(res, 200, { ok: true, item: await gcal.respond(conns.apiFor(c), c, prev, b.response) });
      }

      if (path === "/api/calendar/freebusy" && method === "POST") {
        // guests' busy times, only where their calendar is shared with you; everyone else is "unknown"
        const b = await readJson(req);
        const emails = [...new Set((Array.isArray(b?.emails) ? b.emails : []).map((e) => String(e).trim().toLowerCase()).filter(validEmail))].slice(0, 20);
        const t0 = Date.parse(b?.from), t1 = Date.parse(b?.to);
        if (!emails.length) return json(res, 200, { people: [] });
        if (!(t1 > t0) || t1 - t0 > 62 * 86400000) return json(res, 400, { error: "Pick a range of up to two months" });
        const list = (await conns.list()).filter((c) => c.services.calendar?.allowed && c.services.calendar.on !== false);
        if (!list.length) return json(res, 200, { people: emails.map((email) => ({ email, known: false, why: "No Google calendar is connected" })) });
        const c = await conns.get(list[0].id);
        const { call, endpoints } = conns.apiFor(c);
        const r = await call(`${endpoints.calendar}/freeBusy`, { method: "POST", body: { timeMin: new Date(t0).toISOString(), timeMax: new Date(t1).toISOString(), items: emails.map((id) => ({ id })) } });
        return json(res, 200, { via: c.account, people: emails.map((email) => {
          const x = r?.calendars?.[email];
          if (!x || x.errors?.length) return { email, known: false, why: "Their calendar isn't shared with you" };
          return { email, known: true, busy: (x.busy || []).slice(0, 500).map((s) => ({ start: s.start, end: s.end })) };
        }) });
      }

      /* ── mail ── */
      if (!path.startsWith("/api/mail/")) return false;
      const q = (k) => url.searchParams.get(k) || undefined;
      if (path === "/api/mail/threads" && method === "GET") {
        return json(res, 200, await mail.list({ box: q("box") || "inbox", cat: q("cat"), side: q("side"), acct: q("acct"), kind: q("kind"), unread: q("unread") === "1", starred: q("starred") === "1", attach: q("attach") === "1", q: q("q"), cursor: q("cursor"), limit: Number(q("limit")) || 40 }));
      }
      if (path === "/api/mail/summary" && method === "GET") {
        const list = (await conns.list()).filter((c) => c.services.mail?.allowed);
        const [counts, needs, waiting] = await Promise.all([
          mail.counts({ acct: q("acct"), kind: q("kind") }),
          mail.list({ box: "all", cat: "action", limit: 8 }),
          mail.list({ box: "all", cat: "awaiting", limit: 8 }),
        ]);
        const live = new Set(list.map((c) => c.id)); // only accounts still connected
        const drafts = (await store.extList("mdraft", { limit: 50 })).rows.map((r) => r.data).filter((d) => live.has(d.acct)).map((d) => ({ id: d.id, acct: d.acct, to: d.to, subject: d.subject, mode: d.mode, updatedAt: d.updatedAt, sendState: sendStateOf(d), sendAt: d.send?.at || null, likely: d.send?.likely || null }));
        return json(res, 200, { drafts, counts, accounts: list.map((c) => ({ id: c.id, name: c.name, account: c.account, kind: c.kind, synthetic: c.synthetic, perms: c.perms, status: c.services.mail })), needsReply: needs.threads.filter((t) => live.has(t.acct)), awaiting: waiting.threads.filter((t) => live.has(t.acct)) });
      }
      const tm = path.match(/^\/api\/mail\/thread\/(c[0-9a-f]{8}:[\w-]{1,80})(\/(cats|handled|do))?$/);
      if (tm) {
        const tid = tm[1];
        if (method === "GET" && !tm[2]) {
          const t = await mail.thread(tid);
          if (!t) return json(res, 404, { error: "That conversation isn't here (it may have been removed at the source)" });
          const c = await accountOfThread(tid);
          return json(res, 200, { ...t, account: c ? { id: c.id, name: c.name, account: c.account, synthetic: c.provider === "synthetic", canModify: has(c, "mail.modify"), canSend: has(c, "mail.send") } : null });
        }
        if (method === "POST" && tm[3] === "cats") {
          const b = await readJson(req);
          const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 10) : []);
          return json(res, 200, { ok: true, thread: await mail.setState(tid, { add: list(b?.add), rm: list(b?.rm) }) });
        }
        if (method === "POST" && tm[3] === "handled") {
          const b = await readJson(req);
          return json(res, 200, { ok: true, thread: await mail.setState(tid, { done: b?.done !== false }) });
        }
        if (method === "POST" && tm[3] === "do") {
          const b = await readJson(req);
          const c = await accountOfThread(tid);
          if (!c) return json(res, 404, { error: "That account isn't connected any more" });
          if (!has(c, "mail.modify")) return json(res, 403, { error: "Organising email needs the “Organise your email” permission for this account. Grant it from Connections.", kind: "permission" });
          const msgs = await msgsOf(tid);
          const api = conns.apiFor(c);
          if (b?.action === "trash") {
            if (b?.confirm !== true) return json(res, 400, { error: "Moving to trash needs confirming" });
            await gmail.trashThread(api, msgs.map((m) => m.gid));
            await mail.patchLabels(msgs.map((m) => ({ id: m.id, labels: [...m.labels.filter((l) => l !== "INBOX"), "TRASH"] })));
            return json(res, 200, { ok: true });
          }
          const a = ACTIONS[b?.action];
          if (!a) return json(res, 400, { error: "Unknown action" });
          const targets = b.action === "read" ? msgs.filter((m) => m.unread) : b.action === "unread" ? msgs.slice(-1) : msgs;
          const done = await gmail.modifyThread(api, targets.map((m) => m.gid), a);
          await mail.patchLabels(done.map((r) => ({ id: `${c.id}:${r.id}`, labels: r.labelIds || [] })));
          return json(res, 200, { ok: true, thread: (await store.extGet("mthr", tid))?.data || null });
        }
      }
      if (path === "/api/mail/attachment" && method === "GET") {
        const id = String(q("msg") || ""), att = String(q("att") || "");
        if (!/^c[0-9a-f]{8}:[\w-]{1,80}$/.test(id) || !/^[\w-]{1,400}$/.test(att)) return json(res, 400, { error: "Bad request" });
        const row = await store.extGet("mmsg", id);
        const a = row?.data.attachments.find((x) => x.id === att);
        if (!a) return json(res, 404, { error: "No such attachment" });
        const c = await conns.get(row.data.acct);
        if (!c) return json(res, 404, { error: "That account isn't connected any more" });
        const bytes = await gmail.attachment(conns.apiFor(c), row.data.gid, att);
        const name = a.name.replace(/[^\w .()-]/g, "_").slice(0, 120) || "attachment";
        res.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${name}"`, "x-content-type-options": "nosniff", "cache-control": "private, no-store", "content-security-policy": "default-src 'none'; sandbox", "content-length": bytes.length });
        res.end(bytes);
        return true;
      }
      if (path === "/api/mail/drafts" && method === "GET") {
        const live = new Set((await conns.list()).map((c) => c.id));
        return json(res, 200, { drafts: (await store.extList("mdraft", { limit: 100 })).rows.map((r) => ({ ...r.data, sendState: sendStateOf(r.data), connected: live.has(r.data.acct) })) });
      }
      const dm = path.match(/^\/api\/mail\/drafts\/(c[0-9a-f]{8}:d[\w-]{4,40})$/);
      if (dm) {
        if (method === "PUT") {
          const b = await readJson(req);
          const acct = dm[1].split(":")[0];
          if (!(await conns.get(acct))) return json(res, 400, { error: "Pick an account to write from" });
          const prev = (await store.extGet("mdraft", dm[1]))?.data;
          if (sending.has(dm[1]) || sendStateOf(prev) === "sending") return json(res, 409, { error: "This message is being sent, so it can't be changed now.", state: "sending" });
          if (await store.extGet("msent", dm[1])) return json(res, 409, { error: "This message was already sent.", state: "sent" });
          const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
          const d = { id: dm[1], acct, to: str(b?.to, 2000), cc: str(b?.cc, 2000), bcc: str(b?.bcc, 2000), subject: str(b?.subject, 500), text: str(b?.text, 100_000), thread: /^c[0-9a-f]{8}:[\w-]{1,80}$/.test(b?.thread || "") ? b.thread : null, mode: ["new", "reply", "replyAll", "forward"].includes(b?.mode) ? b.mode : "new", inReplyTo: str(b?.inReplyTo, 500), references: str(b?.references, 2000), updatedAt: new Date().toISOString() };
          if (prev?.send) d.send = prev.send; // an unconfirmed send stays unconfirmed while you edit
          await putDraftRow(d);
          return json(res, 200, { ok: true, draft: { ...d, sendState: sendStateOf(d) } });
        }
        if (method === "DELETE") {
          if (sending.has(dm[1])) return json(res, 409, { error: "This message is being sent right now.", state: "sending" });
          await store.extDelete("mdraft", [dm[1]]); return json(res, 200, { ok: true });
        }
      }
      if (path === "/api/mail/send" && method === "POST") {
        // One message, sent at most once. The draft records "sending" before Gmail is asked; a clear
        // refusal from Gmail puts it back ("failed", nothing was sent); no answer (network, Gmail's 5xx)
        // leaves it "uncertain", and an uncertain draft is never sent again unless you say so.
        const b = await readJson(req);
        const id = String(b?.draft || "");
        if (sending.has(id)) return json(res, 409, { error: "This message is already being sent.", state: "sending" });
        const receipt = await store.extGet("msent", id);
        if (receipt) return json(res, 200, { ok: true, already: true, id: receipt.data.gid || null, state: "sent" });
        const row = await store.extGet("mdraft", id);
        if (!row) return json(res, 404, { error: "That draft isn't here any more" });
        if (b?.confirm !== true) return json(res, 400, { error: "Sending needs confirming" });
        const d = row.data;
        const st = sendStateOf(d);
        if (st === "sending") return json(res, 409, { error: "This message is already being sent.", state: "sending" });
        if (st === "uncertain" && b?.resend !== true) return json(res, 409, { error: "Gmail didn't confirm whether this was sent. Check your Sent folder first; send again only if it isn't there.", state: "uncertain" });
        const c = await conns.get(d.acct);
        if (!c) return json(res, 400, { error: "That account isn't connected any more" });
        if (!has(c, "mail.send")) return json(res, 403, { error: "Sending needs the “Send email you write here” permission for this account. Grant it from Connections; your draft is kept.", kind: "permission" });
        const to = parseAddressList(d.to), cc = parseAddressList(d.cc), bcc = parseAddressList(d.bcc);
        for (const a of [...to, ...cc, ...bcc]) if (!validEmail(a.email)) return json(res, 400, { error: `“${a.email}” isn't an email address` });
        const attempt = randomBytes(9).toString("hex");
        const msgId = `<ash.${attempt}@${String(c.account).split("@")[1] || "ash-hq.invalid"}>`; // lets "check" find it in Sent afterwards
        const raw = buildRaw({ from: { name: "", email: c.account }, to, cc, bcc, subject: d.subject, text: d.text, inReplyTo: d.inReplyTo, references: d.references, messageId: msgId });
        const gthread = d.thread ? d.thread.split(":")[1] : undefined;
        const at = new Date().toISOString();
        const run = (async () => {
          await putDraftRow({ ...d, send: { state: "sending", at, attempt, msgId } });
          let sent;
          try { sent = await gmail.send(conns.apiFor(c), { raw, threadId: gthread }); }
          catch (e) {
            // Gmail said no (permission, rate, a bad request): nothing went out. No answer: it might have.
            const definite = e instanceof ApiError && (["permission", "auth", "rate", "setup"].includes(e.kind) || (e.kind === "permanent" && e.status > 0 && e.status < 500));
            await putDraftRow({ ...d, send: definite ? { state: "failed", at, error: String(e.message).slice(0, 200) } : { state: "uncertain", at, attempt, msgId, error: String(e.message).slice(0, 200) } });
            throw Object.assign(e, { sendState: definite ? "failed" : "uncertain" });
          }
          await markSent(d, { gid: sent?.id || null, at, msgId });
          return sent;
        })();
        sending.set(id, run);
        try {
          const sent = await run;
          conns.runService(c.id, "mail", { manual: true }).catch(() => {});
          return json(res, 200, { ok: true, id: sent?.id || null, state: "sent" });
        } catch (e) {
          if (e.sendState === "uncertain") return json(res, 503, { error: "Gmail didn't confirm whether this was sent (the connection dropped or Gmail had a problem). Your draft is kept. Check your Sent folder before sending again.", state: "uncertain" });
          return fail(res, e);
        } finally { sending.delete(id); }
      }
      if (path === "/api/mail/send/check" && method === "POST") {
        // after an unconfirmed send: look for it in Gmail's Sent mail (read-only)
        const b = await readJson(req);
        const row = await store.extGet("mdraft", String(b?.draft || ""));
        if (!row) return json(res, 200, { state: (await store.extGet("msent", String(b?.draft || ""))) ? "sent" : "gone" });
        const d = row.data;
        if (sendStateOf(d) !== "uncertain") return json(res, 200, { state: sendStateOf(d) || "draft" });
        const c = await conns.get(d.acct);
        if (!c) return json(res, 200, { state: "uncertain", checked: false, why: "That account isn't connected any more" });
        const found = await findSent(c, d);
        if (found?.exact) { await markSent(d, { gid: found.gid, at: d.send.at, msgId: d.send.msgId }); return json(res, 200, { state: "sent", found: true }); }
        if (found) { await putDraftRow({ ...d, send: { ...d.send, likely: { gid: found.gid, at: found.at } } }); return json(res, 200, { state: "uncertain", likely: found }); }
        return json(res, 200, { state: "uncertain", found: false });
      }
      if (path === "/api/mail/send/resolve" && method === "POST") {
        // you checked: it was sent (keep a receipt, drop the draft) or it wasn't (back to an ordinary draft)
        const b = await readJson(req);
        const row = await store.extGet("mdraft", String(b?.draft || ""));
        if (!row) return json(res, 404, { error: "That draft isn't here any more" });
        if (sending.has(row.id)) return json(res, 409, { error: "This message is being sent right now.", state: "sending" });
        if (b?.sent === true) { await markSent(row.data, { gid: row.data.send?.likely?.gid || null, at: row.data.send?.at || new Date().toISOString(), msgId: row.data.send?.msgId || "" }); return json(res, 200, { ok: true, state: "sent" }); }
        await putDraftRow({ ...row.data, send: null });
        return json(res, 200, { ok: true, state: "draft" });
      }
      if (path === "/api/mail/rules/test" && method === "POST") {
        const b = await readJson(req);
        const rule = cleanMail({ rules: [{ ...(b?.rule || {}), on: true, then: { add: ["important"] } }] }).rules[0];
        if (!rule) return json(res, 400, { error: "Add at least one condition" });
        let candidates;
        if (rule.when.words) {
          const ids = new Map();
          for (const w of rule.when.words.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 5)) for (const r of (await store.extList("mthr", { q: w, limit: 500 })).rows) ids.set(r.id, r.data);
          candidates = [...ids.values()];
        } else candidates = (await store.extList("mthr", { notTags: ["trash"], limit: 500 })).rows.map((r) => r.data);
        const contacts = new Set();
        const hits = candidates.filter((t) => ruleMatches({ ...rule, when: { ...rule.when, words: undefined } }, { senders: t.senders || [], acct: t.acct, subject: t.subject, text: "", labels: t.labels || [], attach: t.attach, fromContact: (t.senders || []).some((e) => contacts.has(e)) }));
        return json(res, 200, { ok: true, count: hits.length, scanned: candidates.length, examples: hits.slice(0, 6).map((t) => ({ id: t.id, subject: t.subject, from: t.from, date: t.date })) });
      }
      if (path === "/api/mail/reclassify" && method === "POST") return json(res, 200, { ok: true, threads: await mail.reclassify() });
      return json(res, 404, { error: "Not found" });
    } catch (e) {
      return fail(res, e);
    }
  }
  /** PUT or DELETE /api/items/event/ev_g…: the change goes to Google first; only then is it kept here. */
  async function googleEvent(req, res, method, id) {
    try {
      const prev = await store.getItem("event", id);
      const ref = gcalRef(prev);
      if (!prev || !ref) return json(res, 404, { error: "That Google event isn't here any more; sync and try again" });
      const c = await conns.get(ref.conn);
      if (!c) return json(res, 409, { error: "That calendar isn't connected any more" });
      if (!c.perms.includes("cal.write")) return json(res, 409, { error: "This event comes from Google Calendar and this connection can only read it. Allow “Change your calendar events” in Connections to edit it here." });
      const notify = new URL(req.url, "http://x").searchParams.get("notify") === "all" ? "all" : "none";
      if (method === "DELETE") { await gcal.remove(conns.apiFor(c), c, prev, { sendUpdates: notify }); return json(res, 200, { ok: true }); }
      const body = await readJson(req);
      const base = typeof body?._base === "string" ? body._base : null;
      if (base && prev.updatedAt && prev.updatedAt > base) return json(res, 409, { error: "This changed somewhere else after you opened it, so your change wasn't applied.", conflict: true, current: prev });
      const next = cleanRecord("event", { ...body, id, createdAt: prev.createdAt });
      if (!next) return json(res, 400, { error: "An event needs a title and a date" });
      const item = await gcal.update(conns.apiFor(c), c, prev, next, { sendUpdates: notify });
      return json(res, 200, { ok: true, item });
    } catch (e) {
      if (e.conflict) return json(res, 409, { error: e.message, conflict: true, current: await store.getItem("event", id) });
      return fail(res, e);
    }
  }
  return { handle, googleEvent };
}

export const newDraftId = (acct) => `${acct}:d${randomBytes(6).toString("hex")}`;
