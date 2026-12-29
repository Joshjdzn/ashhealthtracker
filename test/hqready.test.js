// Sprint 04: production readiness. Integration correctness checked against the stand-in Google
// (server/fakegoogle.mjs): which account a reconnection belongs to, what's granted now, accounts
// kept apart, Gmail recovery after an expired checkpoint, sending exactly once, and one date of a
// repeating calendar event. No real account is used; none of this proves a live Google connection.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "../server/db.mjs";
import { createApp } from "../server/app.mjs";
import { createFakeGoogle, FAKE_ENDPOINTS } from "../server/fakegoogle.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SC = { read: "https://www.googleapis.com/auth/gmail.readonly", cal: "https://www.googleapis.com/auth/calendar.readonly", send: "https://www.googleapis.com/auth/gmail.send" };
// one sign-in service for three made-up Google accounts, each with its own mailbox
const accounts = {
  "code-a": { sub: "1001", email: "alex@personal.example", scope: `openid email ${SC.read} ${SC.cal} ${SC.send}` },
  "code-b": { sub: "2002", email: "alex@studio.example", scope: `openid email ${SC.read}` },
  "code-c": { sub: "3003", email: "stranger@else.example", scope: `openid email ${SC.read}` },
};
const idp = createFakeGoogle({ preset: "empty", tokens: { accounts } });
const boxes = { "code-a": createFakeGoogle({ preset: "personal", email: accounts["code-a"].email }), "code-b": createFakeGoogle({ preset: "business", email: accounts["code-b"].email }) };
const route = (input, init = {}) => {
  const u = new URL(typeof input === "string" ? input : input.url);
  if (["/token", "/revoke", "/userinfo"].includes(u.pathname)) return idp.fetch(input, init);
  const code = String(init.headers?.authorization || "").replace(/^Bearer at-/, "").split(".")[0];
  return (boxes[code] || idp).fetch(input, { ...init, headers: { ...init.headers, authorization: "Bearer x" } });
};

let dir, server, base, store;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ash-ready-"));
  store = await openStore({ file: join(dir, "data.json") });
  await store.setMeta("notifySettings", { timeZone: "America/Los_Angeles" });
  server = await createApp({
    store, root, password: "", secret: "r".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false,
    google: { clientId: "client-1", clientSecret: "secret-1", redirectUri: "http://localhost/api/connect/google/callback", endpoints: FAKE_ENDPOINTS, fetchImpl: route },
  });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { await new Promise((r) => server.close(r)); await store.close(); await rm(dir, { recursive: true, force: true }); });
const call = async (method, path, body) => {
  const res = await fetch(`${base}${path}`, { method, redirect: "manual", headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text, location: res.headers.get("location"), body: (() => { try { return JSON.parse(text); } catch { return null; } })() };
};
/** Sign in through the real OAuth routes: start (optionally for an existing connection), then Google's callback with this code. */
async function signIn(code, { conn, perms = "mail.read,cal.read" } = {}) {
  const start = await call("GET", `/api/connect/google/start?perms=${perms}${conn ? `&conn=${conn}` : ""}`);
  const state = new URL(start.location).searchParams.get("state");
  const cb = await call("GET", `/api/connect/google/callback?state=${state}&code=${code}`);
  return decodeURIComponent(cb.location || "");
}
const conns = async () => (await call("GET", "/api/connections")).body.connections.filter((c) => c.provider === "google");
const rawConn = async (id) => (await store.getMeta("connections")).find((c) => c.id === id);
// what a reconnection may change (background syncs also touch status fields, so those aren't compared)
const identity = (c) => ({ tokens: c.tokens, perms: c.perms, subject: c.subject, account: c.account, status: c.status });

let A, B;
test("two Google accounts connect as two connections, each bound to Google's account id", async () => {
  assert.match(await signIn("code-a"), /connected=c[0-9a-f]{8}/);
  assert.match(await signIn("code-b"), /connected=c[0-9a-f]{8}/);
  const list = await conns();
  assert.equal(list.length, 2);
  A = list.find((c) => c.account === accounts["code-a"].email);
  B = list.find((c) => c.account === accounts["code-b"].email);
  assert.equal(A.identity, "verified");
  assert.deepEqual(A.perms, ["cal.read", "mail.read", "mail.send"]);
  assert.deepEqual(B.perms, ["mail.read"]);
  assert.equal((await rawConn(A.id)).subject, "1001");
  const again = await signIn("code-a");
  assert.match(again, new RegExp(`connected=${A.id}`), "the same account signing in again is the same connection");
  assert.equal((await conns()).length, 2);
});

test("reconnecting one account while signed in as another changes nothing", async () => {
  const beforeA = identity(await rawConn(A.id)), beforeB = identity(await rawConn(B.id));
  const wrong = await signIn("code-b", { conn: A.id });
  assert.match(wrong, /error=.*You signed in as alex@studio\.example, but this connection is alex@personal\.example\. Nothing was changed/);
  assert.deepEqual(identity(await rawConn(A.id)), beforeA, "A's tokens and permissions are untouched");
  assert.deepEqual(identity(await rawConn(B.id)), beforeB, "B is untouched too");
  assert.ok(!accounts["code-b"].revoked, "B's grant isn't revoked: another connection uses that account");
  const stranger = await signIn("code-c", { conn: A.id });
  assert.match(stranger, /error=.*stranger@else\.example/);
  assert.deepEqual(identity(await rawConn(A.id)), beforeA);
  assert.equal((await conns()).length, 2, "no connection is made for the stranger");
  assert.ok(accounts["code-c"].revoked, "the stray grant for an unconnected account is revoked");
});

test("permissions follow what Google says is granted now: a removed permission is gone here", async () => {
  accounts["code-a"].scope = `openid email ${SC.read}`; // calendar and send were unticked on Google's screen
  assert.match(await signIn("code-a", { conn: A.id }), new RegExp(`connected=${A.id}`));
  let a = (await conns()).find((c) => c.id === A.id);
  assert.deepEqual(a.perms, ["mail.read"], "not kept merely because they were granted before");
  assert.equal(a.services.calendar.allowed, false);
  accounts["code-a"].scope = `openid email ${SC.read} ${SC.cal} ${SC.send}`;
  await signIn("code-a", { conn: A.id, perms: "cal.read,mail.send" });
  a = (await conns()).find((c) => c.id === A.id);
  assert.deepEqual(a.perms, ["cal.read", "mail.read", "mail.send"], "allowing more adds them back");
  // a refresh whose scope is narrower (taken away at Google) narrows the connection
  const raw = await rawConn(A.id);
  const t = server.conns.tokensOf(raw);
  await store.setMeta("connections", (await store.getMeta("connections")).map((c) => (c.id === A.id ? { ...c, tokens: raw.tokens } : c)));
  accounts["code-a"].scope = `openid email ${SC.read} ${SC.send}`;
  const { call: gcall, endpoints } = server.conns.apiFor(raw);
  await store.setMeta("connections", (await store.getMeta("connections")).map((c) => (c.id === A.id ? { ...c, tokens: c.tokens } : c)));
  assert.ok(t.refresh);
  // force a refresh: the stored access token is marked expired
  const list = await store.getMeta("connections");
  const vaultTokens = { ...t, expiresAt: new Date(0).toISOString() };
  const { createVault } = await import("../server/vault.mjs");
  const v = createVault({ secret: "r".repeat(32) });
  await store.setMeta("connections", list.map((c) => (c.id === A.id ? { ...c, tokens: v.seal(vaultTokens) } : c)));
  await gcall(`${endpoints.gmail}/users/me/profile`);
  a = (await conns()).find((c) => c.id === A.id);
  assert.deepEqual(a.perms, ["mail.read", "mail.send"], "the refreshed scope is what's granted now");
  accounts["code-a"].scope = `openid email ${SC.read} ${SC.cal} ${SC.send}`;
  await signIn("code-a", { conn: A.id, perms: "cal.read" });
});

test("each account's mail stays its own; disconnecting one leaves the other", async () => {
  await call("POST", `/api/connections/${A.id}/sync`, { service: "mail" });
  await call("POST", `/api/connections/${B.id}/sync`, { service: "mail" });
  const a = (await call("GET", `/api/mail/threads?box=all&acct=${A.id}&limit=100`)).body.threads;
  const b = (await call("GET", `/api/mail/threads?box=all&acct=${B.id}&limit=100`)).body.threads;
  assert.ok(a.length > 5 && b.length >= 4);
  assert.ok(a.every((t) => t.id.startsWith(`${A.id}:`)) && b.every((t) => t.id.startsWith(`${B.id}:`)));
  assert.ok(!a.some((t) => /Contract revisions/.test(t.subject)), "the studio's mail isn't in the personal account");
  assert.ok(!b.some((t) => /Dinner Saturday/.test(t.subject)));
});

test("a Google API that isn't switched on is a setup step, not a missing permission", async () => {
  const fake = boxes["code-b"];
  const orig = fake.fetch;
  boxes["code-b"] = { ...fake, fetch: (input, init) => (String(input).includes("/gmail/") ? Promise.resolve(new Response(JSON.stringify({ error: { code: 403, message: "Gmail API has not been used in project 123456 before or it is disabled.", status: "PERMISSION_DENIED", errors: [{ reason: "accessNotConfigured" }] } }), { status: 403, headers: { "content-type": "application/json" } })) : orig(input, init)) };
  const r = await call("POST", `/api/connections/${B.id}/sync`, { service: "mail" });
  assert.equal(r.body.results.mail.kind, "setup");
  const b = (await conns()).find((c) => c.id === B.id);
  assert.equal(b.services.mail.status, "setup");
  assert.match(b.services.mail.lastError.message, /Gmail API isn't turned on in your Google Cloud project/);
  assert.equal(b.services.mail.nextAt, null, "no retries until you've switched it on");
  boxes["code-b"] = fake;
  const ok = await call("POST", `/api/connections/${B.id}/sync`, { service: "mail" });
  assert.equal(ok.body.results.mail.ok, true, ok.text);
});

test("an expired Gmail checkpoint reconciles deletions and label changes, without duplicates", async () => {
  const box = boxes["code-a"];
  const list = async () => (await call("GET", `/api/mail/threads?box=all&acct=${A.id}&limit=100`)).body.threads;
  const before = await list();
  const msgs = [...box.state.msgs.values()];
  const promo = msgs.find((m) => m.payload.headers.some((h) => h.value === "48 hours only: 40% off everything"));
  const bank = msgs.find((m) => m.payload.headers.some((h) => h.value === "Your statement is ready"));
  const mom = msgs.find((m) => m.payload.headers.some((h) => h.value === "Photos from the weekend"));
  box.deleteMessage(promo.id); // deleted on another device
  box.relabel(bank.id, ["INBOX"]); // read elsewhere
  box.relabel(mom.id, ["STARRED"]); // archived and starred elsewhere
  box.expireHistory(); // …and the checkpoint is now too old
  box.failNextMatching(/\/messages$/); // the first attempt is interrupted halfway through the recovery
  const first = await call("POST", `/api/connections/${A.id}/sync`, { service: "mail" });
  assert.equal(first.body.results.mail.ok, false);
  assert.equal((await list()).length, before.length, "an interrupted recovery changed nothing");
  const r = await call("POST", `/api/connections/${A.id}/sync`, { service: "mail" });
  assert.equal(r.body.results.mail.ok, true, r.text);
  assert.equal(r.body.results.mail.phase, "recovered");
  assert.equal(r.body.results.mail.recovered.removed, 1);
  assert.ok(r.body.results.mail.recovered.relabeled >= 2);
  const after = await list();
  assert.equal(after.length, before.length - 1, "the deleted message's conversation is gone, nothing doubled");
  assert.equal(new Set(after.map((t) => t.id)).size, after.length);
  assert.equal(after.find((t) => t.subject === "Your statement is ready").unread, false);
  const m = after.find((t) => t.subject === "Photos from the weekend");
  assert.ok(m.starred && !m.inbox, "archived and starred, as in Gmail");
  const next = await call("POST", `/api/connections/${A.id}/sync`, { service: "mail" });
  assert.equal(next.body.results.mail.phase, "incremental", "back to incremental with a fresh checkpoint");
});

test("a message is sent once: double presses, a lost reply, and checking Sent before sending again", async () => {
  const box = boxes["code-a"];
  const id = `${A.id}:dsend01`;
  await call("PUT", `/api/mail/drafts/${encodeURIComponent(id)}`, { to: "sam.rivera@mail.example", subject: "Saturday", text: "See you at 7." });
  const n0 = box.sends.length;
  box.slowSends(150); // Gmail takes a moment, so the second press really arrives mid-send
  const [x, y] = await Promise.all([call("POST", "/api/mail/send", { draft: id, confirm: true }), call("POST", "/api/mail/send", { draft: id, confirm: true })]);
  assert.deepEqual([x.status, y.status].sort(), [200, 409], x.text + " | " + y.text);
  assert.equal(box.sends.length, n0 + 1, "exactly one message left");
  box.slowSends(0);
  const again = await call("POST", "/api/mail/send", { draft: id, confirm: true });
  assert.equal(again.status, 200);
  assert.equal(again.body.already, true, "a repeat after it went answers 'already sent'");
  assert.equal(box.sends.length, n0 + 1);
  assert.equal((await call("PUT", `/api/mail/drafts/${encodeURIComponent(id)}`, { to: "x@y.example", subject: "late autosave" })).status, 409, "a late autosave can't bring a sent draft back");

  // the reply is lost: it went, but Ash HQ can't know
  const id2 = `${A.id}:dsend02`;
  await call("PUT", `/api/mail/drafts/${encodeURIComponent(id2)}`, { to: "priya@mail.example", subject: "Book dates", text: "The 14th or 21st?" });
  box.loseNextSendReply();
  const lost = await call("POST", "/api/mail/send", { draft: id2, confirm: true });
  assert.equal(lost.status, 503);
  assert.equal(lost.body.state, "uncertain");
  assert.equal(box.sends.length, n0 + 2);
  const sum = (await call("GET", "/api/mail/summary")).body;
  assert.equal(sum.drafts.find((d) => d.id === id2).sendState, "uncertain", "the draft is kept and marked");
  const retry = await call("POST", "/api/mail/send", { draft: id2, confirm: true });
  assert.equal(retry.status, 409, "never sent again automatically");
  assert.equal(box.sends.length, n0 + 2);
  const edit = await call("PUT", `/api/mail/drafts/${encodeURIComponent(id2)}`, { to: "priya@mail.example", subject: "Book dates", text: "The 14th or 21st? (edited)" });
  assert.equal(edit.body.draft.sendState, "uncertain", "editing doesn't forget that it may have gone");
  const check = await call("POST", "/api/mail/send/check", { draft: id2 });
  assert.equal(check.body.state, "sent", "found in Sent by the Message-ID Ash HQ gave it");
  assert.equal((await call("POST", "/api/mail/send", { draft: id2, confirm: true })).body.already, true);
  assert.equal(box.sends.length, n0 + 2);

  // not found, and you say it didn't go: it's an ordinary draft again, and Send works
  const id3 = `${A.id}:dsend03`;
  await call("PUT", `/api/mail/drafts/${encodeURIComponent(id3)}`, { to: "mom@family.example", subject: "Sunday", text: "Lunch?" });
  box.failNext(503);
  const down = await call("POST", "/api/mail/send", { draft: id3, confirm: true });
  assert.equal(down.body.state, "uncertain", "Gmail's own failure could still have sent it");
  const none = await call("POST", "/api/mail/send/check", { draft: id3 });
  assert.equal(none.body.state, "uncertain");
  assert.equal(none.body.found, false);
  const resend = await call("POST", "/api/mail/send", { draft: id3, confirm: true, resend: true });
  assert.equal(resend.status, 200, "sending again is your explicit choice");
  assert.equal(box.sends.length, n0 + 3);
  // a definite refusal (rate limit) leaves an ordinary draft you can send later
  const id4 = `${A.id}:dsend04`;
  await call("PUT", `/api/mail/drafts/${encodeURIComponent(id4)}`, { to: "mom@family.example", subject: "Later", text: "x" });
  box.failNext(429);
  const rate = await call("POST", "/api/mail/send", { draft: id4, confirm: true });
  assert.equal(rate.status, 429);
  assert.equal((await call("GET", "/api/mail/summary")).body.drafts.find((d) => d.id === id4).sendState, "failed");
  assert.equal((await call("POST", "/api/mail/send", { draft: id4, confirm: true })).status, 200, "a refused send can simply be sent again");
});

test("one date of a repeating Google event changes or is skipped at Google; the series stays", async () => {
  const conn = (await call("POST", "/api/connections/synthetic", { preset: "personal" })).body.id;
  await call("POST", `/api/connections/${conn}/sync`, { service: "calendar" });
  const evs = async () => (await store.listItems("event")).filter((e) => e.gcal?.startsWith(`${conn}|`));
  const yoga = (await evs()).find((e) => e.title === "Yoga");
  const fake = server.conns.fakeFor(await rawConn(conn));
  // the first Tuesday or Thursday from the series' start
  const inst = async () => (await (await fake.fetch(`${FAKE_ENDPOINTS.calendar}/calendars/${encodeURIComponent(fake.email)}/events/gp2/instances?timeMin=2000-01-01T00:00:00Z&timeMax=2100-01-01T00:00:00Z`, { headers: { authorization: "Bearer x" } })).json()).items;
  const laDate = (iso) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
  const occ = await inst();
  const first = laDate(occ[0].start.dateTime);
  const r = await call("POST", "/api/calendar/occurrence", { id: yoga.id, date: first, action: "edit", event: { title: "Yoga (moved)", startTime: "08:30", endTime: "09:30" } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.item.of, yoga.id);
  assert.equal(r.body.item.ofDate, first);
  assert.equal(r.body.item.startTime, "08:30");
  assert.ok(r.body.series.recur.skip.includes(first), "the series leaves that date to the exception");
  const series = fake.state.events[fake.email].find((e) => e.id === "gp2");
  assert.equal(series.summary, "Yoga", "the series itself wasn't rewritten at Google");
  // a sync afterwards agrees and adds nothing twice
  await call("POST", `/api/connections/${conn}/sync`, { service: "calendar" });
  const after = await evs();
  assert.equal(after.filter((e) => e.of === yoga.id).length, 1);
  assert.equal(after.find((e) => e.of === yoga.id).title, "Yoga (moved)");
  // skipping another date cancels just that occurrence
  const occs = fake.state.events[fake.email].length;
  const next = after.find((e) => e.id === yoga.id);
  const k2 = laDate(occ[2].start.dateTime);
  const skip = await call("POST", "/api/calendar/occurrence", { id: next.id, date: k2, action: "skip" });
  assert.equal(skip.status, 200, skip.text);
  assert.ok(skip.body.item.recur.skip.includes(k2));
  assert.ok(fake.state.events[fake.email].length >= occs, "Google keeps a cancelled occurrence, not a deleted series");
  assert.ok(fake.state.events[fake.email].some((e) => e.id === "gp2" && e.status !== "cancelled"));
  const bad = await call("POST", "/api/calendar/occurrence", { id: next.id, date: "2001-01-01", action: "skip" });
  assert.equal(bad.status, 400, "a date the series doesn't have is refused");
});

test("creating a Google event twice with the same request key makes one event", async () => {
  const conn = (await call("GET", "/api/calendar/calendars")).body.accounts.find((a) => a.synthetic).id;
  const raw = await rawConn(conn);
  const fake = server.conns.fakeFor(raw);
  const n = fake.state.events[fake.email].length;
  const ev = { title: "Dentist follow-up", start: "2030-05-02", startTime: "10:00", endTime: "10:30" };
  const [x, y] = await Promise.all([
    call("POST", "/api/calendar/create", { conn, cal: fake.email, event: ev, key: "kreq-0001" }),
    call("POST", "/api/calendar/create", { conn, cal: fake.email, event: ev, key: "kreq-0001" }),
  ]);
  assert.deepEqual([x.status, y.status].sort(), [200, 409]);
  const z = await call("POST", "/api/calendar/create", { conn, cal: fake.email, event: ev, key: "kreq-0001" }); // a retry after a lost reply
  assert.equal(z.status, 200, z.text);
  assert.equal(fake.state.events[fake.email].length, n + 1, "one event at Google");
  assert.equal((await store.listItems("event")).filter((e) => e.title === "Dentist follow-up").length, 1, "and one here");
});

test("calendar times use the primary calendar's zone until the page sets yours, and re-read when it changes", async () => {
  const conn = (await call("POST", "/api/connections/synthetic", { preset: "business" })).body.id;
  await store.setMeta("notifySettings", {}); // the page hasn't reported a zone yet: the server would be in UTC
  await call("POST", `/api/connections/${conn}/sync`, { service: "calendar" });
  const raw = await rawConn(conn);
  assert.equal(raw.services.calendar.cp.zone, "America/Los_Angeles", "the primary calendar's zone, not the server's");
  const review = (await store.listItems("event")).find((e) => e.gcal?.startsWith(`${conn}|`) && e.title === "Client review: Dana");
  const fk = server.conns.fakeFor(raw);
  const gb1 = fk.state.events[fk.email].find((e) => e.id === "gb1");
  const at = (zone) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(gb1.start.dateTime));
  assert.equal(review.startTime, at("America/Los_Angeles"));
  await store.setMeta("notifySettings", { timeZone: "America/New_York" });
  await call("POST", `/api/connections/${conn}/sync`, { service: "calendar" });
  const moved = (await store.listItems("event")).find((e) => e.id === review.id);
  assert.equal(moved.startTime, at("America/New_York"), "your zone changed, so every time moved with it");
  assert.notEqual(moved.startTime, review.startTime);
  await store.setMeta("notifySettings", { timeZone: "America/Los_Angeles" });
});

test("the same Google calendar subscribed by its ICS address and connected through Google shows once", async () => {
  const { createFeeds } = await import("../server/calfeeds.mjs");
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0",
    "BEGIN:VEVENT", "UID:gp1@google.com", "DTSTART:20300301T170000Z", "DTEND:20300301T180000Z", "SUMMARY:Dental cleaning", "END:VEVENT",
    "BEGIN:VEVENT", "UID:only-in-the-feed@example.com", "DTSTART:20300302T170000Z", "DTEND:20300302T180000Z", "SUMMARY:Feed-only event", "END:VEVENT",
    "END:VCALENDAR"].join("\r\n");
  const feeds = createFeeds({ store, fetchText: async () => ics, tz: async () => "America/Los_Angeles" });
  const { feed: f, dupes } = await feeds.add({ name: "Personal (ICS)", url: "https://calendar.example.com/private-abc/basic.ics" });
  assert.equal(dupes, 1, "skipped on the very first read too");
  const out = await feeds.refresh({ id: f.id });
  assert.equal(out[0].dupes, 1, "the connected event isn't copied again");
  const fromFeed = (await store.listItems("event")).filter((e) => e.sub === f.id);
  assert.deepEqual(fromFeed.map((e) => e.title), ["Feed-only event"]);
  assert.equal((await feeds.list())[0].dupes, 1, "the page can say why some events aren't repeated");
  await feeds.remove(f.id);
});

/* ── the financial connector's network guard ── */
import { EventEmitter } from "node:events";
import { isPrivateIp, checkPublicUrl, safeRequest } from "../server/netguard.mjs";
import { claimUrlOf, createSimplefin } from "../server/simplefin.mjs";

/** A stand-in DNS and HTTPS layer: the guard runs for real (its lookup decides), nothing reaches the network. */
function fakeNet(dns, route) {
  const seen = [];
  return {
    seen,
    lookupImpl: (host, opts, cb) => { const ip = dns[host]; if (!ip) return cb(Object.assign(new Error("not found"), { code: "ENOTFOUND" })); cb(null, [{ address: ip, family: ip.includes(":") ? 6 : 4 }]); },
    requestImpl: (target, opts, onRes) => {
      const req = new EventEmitter();
      req.write = () => {}; req.destroy = () => {};
      req.end = () => opts.lookup(target.hostname, {}, (err) => {
        if (err) return req.emit("error", err);
        seen.push({ url: target.toString(), method: opts.method, auth: opts.headers?.authorization || null });
        const r = route(target, opts);
        const res = new EventEmitter();
        res.statusCode = r.status; res.headers = r.headers || {}; res.resume = () => {};
        onRes(res);
        queueMicrotask(() => { res.emit("data", Buffer.from(r.body || "")); res.emit("end"); });
      });
      return req;
    },
  };
}
const tok = (url) => Buffer.from(url).toString("base64");

test("private addresses are refused in every spelling, including IPv6 forms of IPv4", () => {
  for (const ip of ["127.0.0.1", "10.0.0.1", "172.31.255.255", "192.168.0.1", "169.254.169.254", "100.100.100.200", "0.0.0.0", "198.18.0.1", "203.0.113.9", "::1", "::", "fd12::1", "fe80::1", "fec0::1", "ff02::1",
    "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe", "::ffff:0:7f00:1", "::7f00:1", "64:ff9b::a00:1", "2002:7f00:1::", "2001:0:4136:e378::1", "2001:db8::1"]) assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ["8.8.8.8", "151.101.1.69", "2606:4700::1111", "2a00:1450:4001:80b::200e", "::ffff:8.8.8.8"]) assert.equal(isPrivateIp(ip), false, ip);
  for (const u of ["http://bridge.simplefin.org/x", "https://bridge.simplefin.org:8443/x", "https://[::ffff:7f00:1]/x", "https://0x7f.1/x", "https://2130706433/x", "https://localhost/x", "https://db.internal/x", "https://printer.local/x", "https://intranet/x", "https://u:p@bridge.simplefin.org/x", "https://bridge.simplefin.org/a b"]) {
    assert.ok(checkPublicUrl(u) instanceof Error, u);
  }
  assert.ok(!(checkPublicUrl("https://bridge.simplefin.org/simplefin") instanceof Error));
  assert.ok(checkPublicUrl("https://bridge.simplefin.org.evil.example.com/x", { allowHosts: [".simplefin.org"] }) instanceof Error, "a lookalike domain isn't the Bridge");
  assert.ok(checkPublicUrl("https://simplefin.org.attacker.net/x", { allowHosts: [".simplefin.org"] }) instanceof Error);
});

test("SimpleFIN setup tokens: only a /claim/ address at a SimpleFIN host, and malformed tokens are refused", () => {
  assert.equal(claimUrlOf(tok("https://bridge.simplefin.org/simplefin/claim/abc123")).hostname, "bridge.simplefin.org");
  assert.equal(claimUrlOf(tok("https://beta-bridge.simplefin.org/simplefin/claim/abc123")).hostname, "beta-bridge.simplefin.org");
  const bad = {
    "a host that isn't SimpleFIN": "https://claims.example.org/simplefin/claim/x",
    "a lookalike": "https://bridge.simplefin.org.evil.net/simplefin/claim/x",
    "an IP address": "https://203.0.114.10/simplefin/claim/x",
    "a private IP": "https://10.0.0.2/simplefin/claim/x",
    "another port": "https://bridge.simplefin.org:444/simplefin/claim/x",
    "plain http": "http://bridge.simplefin.org/simplefin/claim/x",
    "credentials": "https://a:b@bridge.simplefin.org/simplefin/claim/x",
    "not a claim address": "https://bridge.simplefin.org/simplefin/accounts",
    "a hidden newline": "https://bridge.simplefin.org/simplefin/claim/x\nHost: 10.0.0.1",
  };
  for (const [why, url] of Object.entries(bad)) assert.throws(() => claimUrlOf(tok(url)), /SimpleFIN|https|token|host name/, why);
  assert.throws(() => claimUrlOf("%%%not-base64%%%"), /isn't a SimpleFIN setup token/);
  assert.throws(() => claimUrlOf("A".repeat(5000)), /isn't a SimpleFIN setup token/);
  process.env.SIMPLEFIN_HOSTS = "sfin.mybank.com";
  assert.equal(claimUrlOf(tok("https://sfin.mybank.com/claim/x")).hostname, "sfin.mybank.com", "a bank's own SimpleFIN server, when you list it");
  delete process.env.SIMPLEFIN_HOSTS;
  assert.throws(() => claimUrlOf(tok("https://sfin.mybank.com/claim/x")), /SimpleFIN/);
});

test("the SimpleFIN client refuses DNS that points inside, redirects, and access addresses elsewhere; credentials never leak", async () => {
  const claimTok = tok("https://bridge.simplefin.org/simplefin/claim/demo");
  // DNS answers with a private address: nothing is requested
  let net = fakeNet({ "bridge.simplefin.org": "10.0.0.8" }, () => ({ status: 200, body: "x" }));
  await assert.rejects(createSimplefin({ guard: net }).claim(claimTok), /Couldn't reach the SimpleFIN server at bridge\.simplefin\.org/);
  assert.equal(net.seen.length, 0, "the private address was never contacted");
  // a redirect is refused, and its target never requested
  net = fakeNet({ "bridge.simplefin.org": "151.101.1.69", "evil.example.org": "151.101.1.70" }, () => ({ status: 302, headers: { location: "https://evil.example.org/steal" } }));
  await assert.rejects(createSimplefin({ guard: net }).claim(claimTok), /tried to redirect/);
  assert.equal(net.seen.length, 1);
  // the claim answers with an access address at another host, an IP, another port or without credentials
  for (const access of ["https://u:p@evil.example.org/simplefin", "https://u:p@169.254.169.254/simplefin", "https://u:p@bridge.simplefin.org:8443/simplefin", "https://bridge.simplefin.org/simplefin", "http://u:p@bridge.simplefin.org/simplefin", "not a url"]) {
    net = fakeNet({ "bridge.simplefin.org": "151.101.1.69" }, () => ({ status: 200, body: access }));
    await assert.rejects(createSimplefin({ guard: net }).claim(claimTok), /won't use|another host|host name/, access);
  }
  // a proper claim, then /accounts: credentials go in a header, never in the URL or an error
  const secret = "s3cr3t-pass-9931";
  net = fakeNet({ "bridge.simplefin.org": "151.101.1.69" }, (u) => (u.pathname.endsWith("/claim/demo") ? { status: 200, body: `https://user-77:${secret}@bridge.simplefin.org/simplefin` } : { status: 403, body: "{}" }));
  const client = createSimplefin({ guard: net });
  const { access, host } = await client.claim(claimTok);
  assert.equal(host, "bridge.simplefin.org");
  const err = await client.accounts(access, { balancesOnly: true }).catch((e) => e);
  assert.match(err.message, /refused the access/);
  const call = net.seen.at(-1);
  assert.ok(!call.url.includes(secret) && !call.url.includes("user-77"), "no credentials in the requested URL");
  assert.equal(call.auth, `Basic ${Buffer.from(`user-77:${secret}`).toString("base64")}`);
  assert.ok(!err.message.includes(secret));
  // the network failing mid-way: the message names the host only
  net = fakeNet({}, () => ({ status: 200 }));
  const down = await createSimplefin({ guard: net }).accounts(access).catch((e) => e);
  assert.match(down.message, /Couldn't reach the SimpleFIN server at bridge\.simplefin\.org/);
  assert.ok(!down.message.includes(secret) && !down.message.includes("user-77"));
  // safeRequest on its own: a redirect to a private address isn't followed even when redirects are allowed
  net = fakeNet({ "calendar.example.com": "151.101.1.69" }, () => ({ status: 301, headers: { location: "https://127.0.0.1/admin" } }));
  await assert.rejects(safeRequest("https://calendar.example.com/a.ics", { redirects: 3, lookupImpl: net.lookupImpl, requestImpl: net.requestImpl }), /private network/);
});

test("an unrecognised statement's shape keeps its layout and masks every value", async () => {
  const { fileShape } = await import("../js/hq/institutions.js");
  const rows = [["Account holder: Jordan Avery"], ["Account: Everyday Checking ...4417"], ["Posting Date", "Description", "Amount", "Running Bal."],
    ["03/14/2026", "PAYROLL NORTHWIND 88231", "2450.00", "10,234.55"], ["03/15/2026", "Greenleaf Market #12", "-64.20", "10,170.35"], ["03/16/2026", "Rent to J. Smith", "-1650.00", "8,520.35"], ["03/17/2026", "Coffee", "-4.50", "8,515.85"]];
  const s = fileShape(rows);
  assert.equal(s.headerAt, 2);
  assert.deepEqual(s.columns.map((c) => c.kind), ["date (month/day/year or day/month/year)", "text", "number", "number"]);
  assert.match(s.text, /^Posting Date,Description,Amount,Running Bal\.$/m, "the column names are kept");
  for (const secret of ["Jordan", "Avery", "4417", "NORTHWIND", "Greenleaf", "2450", "10,234.55", "Smith", "Coffee", "-4.50"]) assert.ok(!s.text.includes(secret), secret);
  assert.equal(s.text.split("\n").length, 1 + 3 + 3, "a note, the heading lines, the column names and three masked rows");
});

/* ── first use ── */
test("what's missing in your finances is listed as gaps, never as zero", async () => {
  const { coverage } = await import("../js/hq/wealthintel.js");
  const accts = [
    { id: "a1", name: "Checking", type: "checking", balances: [{ date: "2026-12-20", amount: 100 }] },
    { id: "a2", name: "Card", type: "credit", balances: [] },
    { id: "a3", name: "Brokerage", type: "investment", balances: [{ date: "2026-09-01", amount: 5000 }] },
    { id: "a4", name: "Old account", type: "checking", archived: true, balances: [] },
  ];
  const tx = [["a1", "2026-06-03"], ["a1", "2026-07-10"], ["a1", "2026-09-02"], ["a1", "2026-12-20"]].map(([accountId, date], i) => ({ id: `t${i}`, accountId, date }));
  const out = coverage(accts, tx, [], "2026-12-29");
  const by = Object.fromEntries(out.map((x) => [x.a.id, x.issues.map((i) => i.kind)]));
  assert.deepEqual(by.a1, ["gap"], "months with no transactions inside a run");
  assert.match(out.find((x) => x.a.id === "a1").issues[0].text, /2026-08, 2026-10, 2026-11/);
  assert.deepEqual(by.a2, ["balance", "txns"]);
  assert.deepEqual(by.a3, ["balance", "holdings"]);
  assert.ok(!by.a4, "archived accounts aren't nagged about");
  assert.deepEqual(coverage(accts.slice(2, 3), [], [{ accountId: "a3" }], "2026-09-10"), [], "a fresh balance and holdings: nothing missing");
});

test("starting points: templates are added switched off, internal ones first; a learned sender rule is a plain rule", async () => {
  const { TEMPLATES, cleanRule, externalActs } = await import("../js/hq/rules.js");
  const ext = TEMPLATES.map((t) => externalActs(cleanRule(t)).length > 0);
  assert.equal(ext.indexOf(true), ext.length - 1, "the one that changes Gmail is last");
  assert.ok(TEMPLATES.length >= 8);
  const { cleanMail, MUTABLE } = await import("../js/hq/records.js");
  const learned = cleanMail({ rules: [{ name: "Mail from Dana", when: { from: "dana@clientco.example" }, then: { add: ["important"], remove: ["newsletters"] } }] }).rules[0];
  assert.deepEqual(learned.when, { from: "dana@clientco.example" });
  assert.equal(learned.on, true);
  assert.ok(!MUTABLE.includes("conflict") && !MUTABLE.includes("unsent") && !MUTABLE.includes("conn"), "safety items can't be switched off");
  const { cleanHQ } = await import("../js/hq/records.js");
  assert.deepEqual(cleanHQ({ actions: { mute: { overlap: "2026-12-01", conflict: "2026-12-01", nonsense: "x" } } }).actions.mute, { overlap: "2026-12-01" });
});
