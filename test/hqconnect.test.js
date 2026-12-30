// Sprint 03, milestones 1–2: connections, OAuth, sealed tokens, sync and Ash Inbox,
// checked against the stand-in Google API (server/fakegoogle.mjs). No real account is used.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { createVault } from "../server/vault.mjs";
import { createConnections } from "../server/connections.mjs";
import { createFakeGoogle, FAKE_ENDPOINTS } from "../server/fakegoogle.mjs";
import { buildRaw } from "../server/gmail.mjs";
import { DATA_META } from "../server/backup.mjs";
import { sanitizeEmailHtml, safeHref, textToHtml } from "../js/hq/sanitize.js";
import { summarizeThread, extractDeadlines, parseAddressList, ruleMatches } from "../js/hq/mail.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let lastChallenge = null;
const fake = createFakeGoogle({ preset: "personal", email: "owner@gmail.example", tokens: { scope: "openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/calendar.readonly", verifierCheck: (v) => createHash("sha256").update(v).digest("base64url") === lastChallenge } });

let dir, server, base, store;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-connect-"));
  store = await openStore({ file: join(dir, "data.json") });
  server = await createApp({
    store, root, password: "", secret: "s".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false,
    google: { clientId: "client-123", clientSecret: "client-secret-xyz", redirectUri: "http://localhost/api/connect/google/callback", endpoints: FAKE_ENDPOINTS, fetchImpl: fake.fetch },
  });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { await new Promise((r) => server.close(r)); await store.close(); await rm(dir, { recursive: true, force: true }); });
const call = async (method, path, body) => {
  const res = await fetch(`${base}${path}`, { method, redirect: "manual", headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, location: res.headers.get("location"), headers: res.headers, body: (() => { try { return JSON.parse(text); } catch { return null; } })() };
};

/* ── the vault ── */
test("the vault seals and opens, refuses tampering, and passes older plain values through", () => {
  const v = createVault({ secret: "x".repeat(32) });
  const sealed = v.seal({ refresh: "rt-secret" });
  assert.match(sealed, /^v1\./);
  assert.ok(!sealed.includes("rt-secret"));
  assert.deepEqual(v.open(sealed), { refresh: "rt-secret" });
  const bad = sealed.slice(0, -4) + (sealed.endsWith("AAAA") ? "BBBB" : "AAAA");
  assert.throws(() => v.open(bad));
  assert.equal(v.open("plain-old-value"), "plain-old-value");
  assert.throws(() => createVault({ secret: "y".repeat(32) }).open(sealed), "another key can't open it");
  assert.equal(createVault({ tokenKey: "k", secret: "s" }).source, "TOKEN_KEY");
});

/* ── OAuth ── */
test("Google OAuth: state + PKCE, tokens sealed and never returned, state single-use", async () => {
  const start = await call("GET", "/api/connect/google/start?perms=mail.read,cal.read");
  assert.equal(start.status, 303);
  const u = new URL(start.location);
  assert.equal(u.origin + u.pathname, FAKE_ENDPOINTS.auth);
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.equal(u.searchParams.get("access_type"), "offline");
  assert.match(u.searchParams.get("scope"), /gmail\.readonly/);
  assert.doesNotMatch(u.searchParams.get("scope"), /gmail\.modify|gmail\.send|calendar\.events/, "only what was asked for");
  lastChallenge = u.searchParams.get("code_challenge");
  const state = u.searchParams.get("state");
  assert.ok(state.length >= 30);

  const forged = await call("GET", `/api/connect/google/callback?state=forged&code=good-code`);
  assert.match(forged.location, /#\/connections\?error=/);

  const ok = await call("GET", `/api/connect/google/callback?state=${state}&code=good-code`);
  assert.match(ok.location, /#\/connections\?connected=c[0-9a-f]{8}/);
  const again = await call("GET", `/api/connect/google/callback?state=${state}&code=good-code`);
  assert.match(again.location, /error=/, "a state works once");

  const list = await call("GET", "/api/connections");
  assert.equal(list.status, 200);
  const c = list.body.connections.find((x) => x.provider === "google");
  assert.equal(c.account, "owner@gmail.example");
  assert.deepEqual(c.perms, ["cal.read", "mail.read"]);
  for (const secret of ["at-1", "rt-1", "client-secret-xyz", "v1."]) assert.ok(!list.text.includes(secret), `${secret} must not reach the page`);
  const raw = JSON.stringify(await store.getMeta("connections"));
  assert.ok(!raw.includes("rt-1") && !raw.includes("at-1"), "tokens are sealed at rest");
  assert.ok(!DATA_META.includes("connections"), "connections are never in backups");
  const state2 = await call("GET", "/api/state");
  assert.ok(!state2.text.includes("owner@gmail.example") || !state2.text.includes("rt-1"));
});

test("a callback from another session is refused (state is bound to the session that started it)", async () => {
  const s = await openStore({ file: join(dir, "bind.json") });
  const f2 = createFakeGoogle({ preset: "empty" });
  const conns = createConnections({ store: s, vault: createVault({ secret: "z".repeat(32) }), google: { clientId: "a", clientSecret: "b", redirectUri: "http://x/cb", endpoints: FAKE_ENDPOINTS, fetchImpl: f2.fetch } });
  const url = new URL(conns.oauthStart({ perms: ["mail.read"], bindTo: "cookie-A" }));
  await assert.rejects(conns.oauthFinish({ state: url.searchParams.get("state"), code: "good-code", bindTo: "cookie-B" }), /another session/);
  const url2 = new URL(conns.oauthStart({ perms: ["mail.read"], bindTo: "cookie-A" }));
  await assert.rejects(conns.oauthFinish({ state: url2.searchParams.get("state"), error: "access_denied", bindTo: "cookie-A" }), /didn't allow/);
  assert.throws(() => conns.oauthStart({ perms: [], bindTo: "a" }), /at least one permission/);
  await s.close();
});

/* ── sync and classification ── */
let acct;
test("first sync reads the mailbox once; threads are classified with reasons", async () => {
  acct = (await call("GET", "/api/connections")).body.connections.find((x) => x.provider === "google").id;
  const r = await call("POST", `/api/connections/${acct}/sync`, { service: "mail" });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.results.mail.ok, true, JSON.stringify(r.body));
  const inbox = await call("GET", "/api/mail/threads?box=inbox&limit=100");
  assert.ok(inbox.body.threads.length >= 15);
  const find = (re) => inbox.body.threads.find((t) => re.test(t.subject));
  const bank = find(/statement is ready/);
  assert.ok(bank.cats.includes("finance"), JSON.stringify(bank.cats));
  assert.ok(bank.why.finance[0].length > 5, "a reason is given");
  const dinner = find(/Dinner Saturday/);
  assert.ok(dinner.cats.includes("action"), `asked a question: ${JSON.stringify(dinner)}`);
  assert.ok(dinner.deadlines.some((d) => d.phrase.toLowerCase().includes("by thursday")));
  assert.ok(find(/flight confirmation/).cats.includes("travel"));
  assert.ok(find(/Appointment reminder/).cats.includes("appointments"));
  assert.ok(find(/Weekly Long Read|cities, sleep/).cats.includes("newsletters"));
  assert.ok(find(/order #114/i).cats.includes("receipts"));
  assert.ok(!find(/statement is ready/).cats.includes("action"), "a bank notice never needs a reply");
  assert.ok(!find(/New sign-in/).cats.includes("action"));
  const spam = await call("GET", "/api/mail/threads?box=spam");
  assert.ok(spam.body.threads.some((t) => t.cats.includes("spam")));
  const all = await call("GET", "/api/mail/threads?box=all&cat=awaiting");
  assert.ok(all.body.threads.some((t) => /lease renewal/.test(t.subject)), "you asked and nobody answered");
  const again = await call("POST", `/api/connections/${acct}/sync`, { service: "mail" });
  assert.equal(again.body.results.mail.fetched, 0, "nothing re-downloaded");
  const summary = await call("GET", "/api/mail/summary");
  assert.ok(summary.body.counts.cats.finance >= 3);
  assert.ok(summary.body.needsReply.length >= 1);  // personal or business, on top of whatever box or category is open
  // personal or business, on top of whatever box or category is open (this mailbox has no business mail)
  const per = (await call("GET", "/api/mail/threads?box=all&cat=action&side=personal&limit=100")).body.threads;
  const perInbox = (await call("GET", "/api/mail/threads?box=inbox&side=personal&limit=100")).body.threads;
  assert.ok(per.length && per.every((t) => t.cats.includes("personal") && t.cats.includes("action")));
  assert.ok(perInbox.length && perInbox.length < inbox.body.threads.length && perInbox.every((t) => t.cats.includes("personal")));
  assert.equal((await call("GET", "/api/mail/threads?box=inbox&side=business&limit=100")).body.threads.length, 0);
  const odd = (await call("GET", "/api/mail/threads?box=inbox&side=nonsense&limit=100")).body.threads;
  assert.equal(odd.length, inbox.body.threads.length, "an unknown side is ignored");
});

test("incremental sync: new mail, label changes and deletions; no duplicates; expired history re-reads safely", async () => {
  const before = (await call("GET", "/api/mail/threads?box=all&limit=100")).body.threads.length;
  fake.deliver([0, 10, '"Sam Rivera" <sam.rivera@mail.example>', "Quick question", "Can you send me the address for Saturday?", { labels: ["INBOX", "UNREAD"] }]);
  let r = await call("POST", `/api/connections/${acct}/sync`, { service: "mail" });
  assert.equal(r.body.results.mail.phase, "incremental");
  let list = (await call("GET", "/api/mail/threads?box=all&limit=100")).body.threads;
  assert.equal(list.length, before + 1);
  const q = list.find((t) => t.subject === "Quick question");
  assert.ok(q.unread && q.cats.includes("action"));
  const msgId = [...fake.state.msgs.values()].find((m) => m.payload.headers.some((h) => h.value === "Quick question")).id;
  // read elsewhere (another device): the label change syncs
  const m = fake.state.msgs.get(msgId); m.labelIds = m.labelIds.filter((l) => l !== "UNREAD");
  await fake.fetch(`${FAKE_ENDPOINTS.gmail}/users/me/messages/${msgId}/modify`, { method: "POST", headers: { authorization: "Bearer x" }, body: JSON.stringify({ removeLabelIds: ["UNREAD"] }) });
  await call("POST", `/api/connections/${acct}/sync`, { service: "mail" });
  list = (await call("GET", "/api/mail/threads?box=all&limit=100")).body.threads;
  assert.equal(list.find((t) => t.subject === "Quick question").unread, false);
  fake.deleteMessage(msgId);
  await call("POST", `/api/connections/${acct}/sync`, { service: "mail" });
  list = (await call("GET", "/api/mail/threads?box=all&limit=100")).body.threads;
  assert.equal(list.length, before, "deleted at the source, gone here");
  fake.expireHistory();
  r = await call("POST", `/api/connections/${acct}/sync`, { service: "mail" });
  assert.equal(r.body.results.mail.ok, true);
  assert.equal((await call("GET", "/api/mail/threads?box=all&limit=100")).body.threads.length, before, "re-reading the window adds no duplicates");
});

test("rate limits and failures back off; a revoked grant asks to reconnect", async () => {
  fake.failNext(429);
  let r = await call("POST", `/api/connections/${acct}/sync`, { service: "mail" });
  assert.equal(r.body.results.mail.kind, "rate");
  let c = (await call("GET", "/api/connections")).body.connections.find((x) => x.id === acct);
  assert.equal(c.services.mail.status, "rate");
  assert.ok(Date.parse(c.services.mail.nextAt) > Date.now() + 25_000, "waits at least what Google asked");
  fake.failNext(503);
  r = await call("POST", `/api/connections/${acct}/sync`, { service: "mail" });
  assert.equal(r.body.results.mail.kind, "transient");
  r = await call("POST", `/api/connections/${acct}/sync`, { service: "mail" });
  assert.equal(r.body.results.mail.ok, true, "recovers on its own");
  c = (await call("GET", "/api/connections")).body.connections.find((x) => x.id === acct);
  assert.equal(c.services.mail.status, "ok");
});

test("actions need their permission: organise, trash (confirmed), send", async () => {
  const t = (await call("GET", "/api/mail/threads?box=inbox&limit=5")).body.threads[0];
  const noPerm = await call("POST", `/api/mail/thread/${encodeURIComponent(t.id)}/do`, { action: "archive" });
  assert.equal(noPerm.status, 403);
  assert.match(noPerm.body.error, /Organise your email/);
  // a correction is internal and always allowed
  const fixed = await call("POST", `/api/mail/thread/${encodeURIComponent(t.id)}/cats`, { add: ["important"], rm: ["finance"] });
  assert.ok(fixed.body.thread.cats.includes("important") && !fixed.body.thread.cats.includes("finance"));
  assert.ok(fixed.body.thread.why.important.includes("You put it here"));
  await call("POST", `/api/connections/${acct}/sync`, { service: "mail" });
  const kept = (await call("GET", `/api/mail/thread/${encodeURIComponent(t.id)}`)).body.thread;
  assert.ok(kept.cats.includes("important") && !kept.cats.includes("finance"), "a correction survives a sync");

  const draftId = `${acct}:dabc123`;
  await call("PUT", `/api/mail/drafts/${encodeURIComponent(draftId)}`, { to: "sam.rivera@mail.example", subject: "Hi", text: "Hello" });
  const send = await call("POST", "/api/mail/send", { draft: draftId, confirm: true });
  assert.equal(send.status, 403, "no Send permission");
  assert.equal((await call("GET", "/api/mail/drafts")).body.drafts.length, 1, "the draft is kept");
});

test("a synthetic account is labelled, and runs every action through the real connector", async () => {
  const r = await call("POST", "/api/connections/synthetic", { preset: "personal" });
  const id = r.body.id;
  await call("POST", `/api/connections/${id}/sync`, { service: "mail" });
  const c = (await call("GET", "/api/connections")).body.connections.find((x) => x.id === id);
  assert.equal(c.synthetic, true);
  assert.match(c.providerName, /Synthetic/);
  const t = (await call("GET", `/api/mail/threads?acct=${id}&box=inbox&limit=50`)).body.threads.find((x) => x.unread);
  const read = await call("POST", `/api/mail/thread/${encodeURIComponent(t.id)}/do`, { action: "read" });
  assert.equal(read.status, 200, read.text);
  assert.equal(read.body.thread.unread, false);
  const arch = await call("POST", `/api/mail/thread/${encodeURIComponent(t.id)}/do`, { action: "archive" });
  assert.equal(arch.body.thread.inbox, false);
  assert.equal((await call("POST", `/api/mail/thread/${encodeURIComponent(t.id)}/do`, { action: "trash" })).status, 400, "trash needs confirming");
  const draftId = `${id}:dzz9999`;
  await call("PUT", `/api/mail/drafts/${encodeURIComponent(draftId)}`, { to: "Priya <priya@mail.example>", subject: "Book dates", text: "The 12th or 19th work for me." });
  assert.equal((await call("POST", "/api/mail/send", { draft: draftId })).status, 400, "sending needs confirming");
  const sent = await call("POST", "/api/mail/send", { draft: draftId, confirm: true });
  assert.equal(sent.status, 200, sent.text);
  assert.equal((await call("GET", "/api/mail/drafts")).body.drafts.filter((d) => d.acct === id).length, 0);
  const bad = `${id}:dbad0000`;
  await call("PUT", `/api/mail/drafts/${encodeURIComponent(bad)}`, { to: "not an address", subject: "x", text: "y" });
  assert.equal((await call("POST", "/api/mail/send", { draft: bad, confirm: true })).status, 400);
  // attachments download, never inline
  const withAtt = (await call("GET", `/api/mail/threads?acct=${id}&box=all&attach=1`)).body.threads[0];
  const full = (await call("GET", `/api/mail/thread/${encodeURIComponent(withAtt.id)}`)).body;
  const m = full.messages.find((x) => x.attachments.length);
  const dl = await call("GET", `/api/mail/attachment?msg=${encodeURIComponent(m.id)}&att=${encodeURIComponent(m.attachments[0].id)}`);
  assert.equal(dl.status, 200);
  assert.match(dl.headers.get("content-disposition"), /^attachment;/);
  assert.equal(dl.headers.get("x-content-type-options"), "nosniff");
  // shown safely: no tracking image, no script
  for (const msg of full.messages) { assert.doesNotMatch(msg.body, /<script|tracker\.example|onerror=/i); }
  assert.ok(full.messages.some((x) => x.blockedImages > 0), "the tracking pixel was held back and counted");
});

test("disconnecting revokes at Google, forgets tokens and removes synced mail", async () => {
  const before = (await call("GET", `/api/mail/threads?acct=${acct}&box=all`)).body.threads.length;
  assert.ok(before > 0);
  const d = await call("DELETE", `/api/connections/${acct}`);
  assert.equal(d.body.revoked, true);
  assert.equal((await call("GET", `/api/mail/threads?acct=${acct}&box=all`)).body.threads.length, 0);
  assert.ok(!(await store.getMeta("connections")).some((c) => c.id === acct));
});

/* ── pure pieces ── */
test("email HTML: scripts, handlers, javascript links, nested tricks and outside images never survive", () => {
  const cases = [
    "<script>alert(1)</script><p>hi</p>",
    '<img src=x onerror="alert(1)">',
    '<a href="javascript:alert(1)">x</a>',
    '<a href="jav&#x61;script:alert(1)">x</a>',
    '<a href=" javascript:alert(1)">x</a>',
    "<scr<script>ipt>alert(1)</scr</script>ipt>",
    '<svg><script>alert(1)</script></svg>',
    '<iframe src="https://evil.example"></iframe>',
    '<div style="background:url(https://track.example/p.gif)">x</div>',
    '<p onclick="steal()">p</p>',
    '<form action="https://evil.example"><input name=p></form>',
    '<base href="https://evil.example/"><a href="/x">x</a>',
    '<math><mi xlink:href="javascript:alert(1)">x</mi></math>',
    '<a href="data:text/html,<script>alert(1)</script>">x</a>',
  ];
  for (const c of cases) {
    const out = sanitizeEmailHtml(c).html;
    assert.doesNotMatch(out, /<script|onerror|onclick|javascript:|<iframe|<svg|<form|<base|style=|data:text/i, `${c} → ${out}`);
  }
  const ok = sanitizeEmailHtml('<p>Hi <b>there</b></p><a href="https://example.com/x?a=1&amp;b=2">link</a><img src="https://t.example/o.gif"><img src="data:image/png;base64,iVBORw0KGgo=">');
  assert.match(ok.html, /<p>Hi <b>there<\/b><\/p>/);
  assert.match(ok.html, /href="https:\/\/example\.com\/x\?a=1&amp;b=2" target="_blank" rel="noopener noreferrer nofollow"/);
  assert.equal(ok.blockedImages, 1);
  assert.match(ok.html, /src="data:image\/png/);
  assert.equal(safeHref("mailto:a@b.c"), "mailto:a@b.c");
  assert.equal(safeHref("vbscript:x"), null);
  assert.match(textToHtml("see https://example.com <b>x</b>"), /<a href="https:\/\/example\.com"[^>]*>https:\/\/example\.com<\/a> &lt;b&gt;/);
  const big = "<a " + "x ".repeat(20000);
  const t0 = Date.now(); sanitizeEmailHtml(big); assert.ok(Date.now() - t0 < 1000, "no catastrophic backtracking");
});

test("deadlines, addresses and rules", () => {
  const d = extractDeadlines("Could you review and send comments by Friday? Payment due Mar 15. Reply before 3/20.", "2026-12-29T10:00:00Z");
  assert.equal(d[0].date, "2027-01-01");
  assert.ok(d.some((x) => x.date === "2027-03-15"));
  assert.ok(d.some((x) => x.date === "2027-03-20"));
  assert.deepEqual(extractDeadlines("Walk 30 minutes by 5 pm", "2026-12-29T10:00:00Z").filter((x) => x.date), [], "times of day aren't deadlines");
  assert.deepEqual(parseAddressList('"Lee, Dana" <dana@x.example>, b@y.example').map((a) => a.email), ["dana@x.example", "b@y.example"]);
  const view = { senders: ["alerts@chase.com"], acct: "c1", subject: "Your statement", text: "", labels: [], attach: false, fromContact: false };
  assert.ok(ruleMatches({ when: { domain: "chase.com" } }, view));
  assert.ok(!ruleMatches({ when: { domain: "chase.com", attach: true } }, view), "every condition must hold");
  assert.ok(!ruleMatches({ when: {} }, view), "a rule with no conditions matches nothing");
});

test("a thread you've answered doesn't need a reply; notifications never do", () => {
  const me = new Set(["me@x.example"]);
  const msg = (from, date, text, extra = {}) => ({ id: date, threadId: "c1:t", acct: "c1", from: { name: "", email: from }, to: [{ email: from === "me@x.example" ? "sam@y.example" : "me@x.example" }], date, subject: "Plans", text, snippet: text, labels: ["INBOX"], attachments: [], ...extra });
  const asked = summarizeThread([msg("sam@y.example", "2026-12-20T10:00:00Z", "Can you come?")], { me });
  assert.ok(asked.needsReply);
  const answered = summarizeThread([msg("sam@y.example", "2026-12-20T10:00:00Z", "Can you come?"), msg("me@x.example", "2026-12-20T12:00:00Z", "Yes!", { sent: true })], { me });
  assert.ok(!answered.needsReply);
  const bot = summarizeThread([msg("no-reply@service.example", "2026-12-20T10:00:00Z", "Can you rate your experience?")], { me });
  assert.ok(!bot.needsReply);
  assert.ok(bot.cats.includes("notifications"));
});

test("an outgoing message can't smuggle headers", () => {
  const raw = Buffer.from(buildRaw({ from: { email: "me@x.example" }, to: [{ name: "A\r\nBcc: evil@x.example", email: "a@y.example" }], subject: "Hi\r\nBcc: evil@z.example", text: "Body" }), "base64url").toString("utf8");
  const headers = raw.split("\r\n\r\n")[0];
  assert.doesNotMatch(headers, /^Bcc:/m);
  assert.match(headers, /^Subject: Hi Bcc: evil@z\.example$/m);
  assert.throws(() => buildRaw({ from: { email: "me@x.example" }, to: [{ email: "nope" }], subject: "x", text: "y" }));
});

/* ── M1.4: conflicts and external-calendar privacy ── */
import { createFeeds } from "../server/calfeeds.mjs";
import { stripPrivate, groupOf } from "../js/hq/records.js";
import { parseICS } from "../js/hq/ics.js";

test("a save based on an older version is refused (409) and changes nothing; the current version is returned", async () => {
  const put = (body) => call("PUT", "/api/items/task/t_conf1", body);
  const first = await put({ id: "t_conf1", title: "Draft", status: "open" });
  const v1 = first.body.item.updatedAt;
  await new Promise((r) => setTimeout(r, 5));
  const second = await put({ id: "t_conf1", title: "Changed elsewhere", status: "open", _base: v1 });
  assert.equal(second.status, 200, "based on the current version: fine");
  const stale = await put({ id: "t_conf1", title: "My offline edit", status: "open", _base: v1 });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.conflict, true);
  assert.equal(stale.body.current.title, "Changed elsewhere");
  assert.equal((await store.getItem("task", "t_conf1")).title, "Changed elsewhere", "nothing overwritten");
  const forced = await put({ id: "t_conf1", title: "My offline edit", status: "open" });
  assert.equal(forced.status, 200, "applying it on purpose (no base) still works");
});

test("events from outside calendars are their own privacy group, left out of copies unless allowed", () => {
  const lib = { events: [
    { id: "e1", title: "Mine", start: "2026-12-30" },
    { id: "ev_sabc123_x", title: "Therapy (from Google)", start: "2026-12-30", sub: "abc123" },
    { id: "e3", title: "Imported", start: "2026-12-30", extId: "uid@x" },
    { id: "e4", title: "Secret", start: "2026-12-30", private: true, extId: "uid2@x" },
  ] };
  assert.equal(groupOf("event", lib.events[1]), "calendars");
  assert.equal(groupOf("event", lib.events[3]), "private", "private wins");
  assert.equal(groupOf("event", lib.events[0]), null);
  const off = stripPrivate({ library: lib }, {});
  assert.deepEqual(off.library.events.map((e) => e.id), ["e1"]);
  assert.ok(off.omitted.includes("calendars"));
  const allowed = stripPrivate({ library: lib }, { calendars: true });
  assert.deepEqual(allowed.library.events.map((e) => e.id), ["e1", "ev_sabc123_x", "e3"]);
  const ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a@x\r\nDTSTART:20261230T090000Z\r\nSUMMARY:Doctor\r\nCLASS:PRIVATE\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:b@x\r\nDTSTART:20261230T100000Z\r\nSUMMARY:Open\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
  const { events } = parseICS(ics, "Work");
  assert.equal(events.find((e) => e.title === "Doctor").private, true);
  assert.equal(events.find((e) => e.title === "Open").private, undefined);
});

test("a calendar's secret address is sealed at rest; a private calendar's events are private", async () => {
  const s = await openStore({ file: join(dir, "feeds.json") });
  const url = "https://calendar.example.com/ical/me/private-SECRETTOKEN123/basic.ics";
  const feeds = createFeeds({ store: s, vault: createVault({ secret: "q".repeat(32) }), fetchText: async (u) => { assert.equal(u, url); return "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a@x\r\nDTSTART:20261230T090000Z\r\nSUMMARY:Standup\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"; } });
  const r = await feeds.add({ name: "Work", url, private: true });
  assert.equal(r.feed.host, "calendar.example.com");
  assert.ok(!JSON.stringify(await s.getMeta("calfeeds")).includes("SECRETTOKEN123"), "sealed at rest");
  assert.ok(!JSON.stringify(await feeds.list()).includes("SECRETTOKEN123"));
  const evs = await s.listItems("event");
  assert.equal(evs[0].private, true);
  await assert.rejects(feeds.add({ name: "Again", url }), /already subscribed/, "duplicates still caught through the hash");
  await s.setMeta("calfeeds", [{ id: "old111", name: "Old", url, enabled: true }]); // an older plain address…
  await feeds.list();
  assert.ok(!JSON.stringify(await s.getMeta("calfeeds")).includes("SECRETTOKEN123"), "…is sealed the next time it's read");
  await s.close();
});

test("adding TOKEN_KEY later doesn't lock anything out: older seals still open", async () => {
  const { createVault } = await import("../server/vault.mjs");
  const before = createVault({ secret: "s".repeat(32) });
  const sealed = before.seal({ access: "tok" }), bytes = before.sealBytes(Buffer.from("file"));
  const after = createVault({ tokenKey: "k".repeat(48), secret: "s".repeat(32) });
  assert.deepEqual(after.open(sealed), { access: "tok" });
  assert.equal(after.openBytes(bytes).toString(), "file");
  assert.throws(() => createVault({ secret: "s".repeat(32) }).open(after.seal({ x: 1 })), "new seals need TOKEN_KEY");
  assert.throws(() => createVault({ tokenKey: "other".repeat(10) }).open(sealed), "without the old secret, an old seal stays closed");
});
