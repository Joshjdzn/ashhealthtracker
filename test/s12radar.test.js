// Sprint 12: Opportunity Radar feeds. RSS and Atom read as untrusted text (no markup, no unsafe links, no entity
// tricks), keyword filters, set-aside and saved items never come back, the server reads only https feeds the owner
// added, keeps addresses out of errors, and nothing is stored or acted on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFeed, plain, decode, safeLink, freshItems, itemKey } from "../js/hq/feeds.js";
import { createFeeds } from "../server/radarfeeds.mjs";
import { cleanHQ } from "../js/hq/records.js";

const RSS = `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY boom "bang">]><rss version="2.0"><channel><title>Sample Venue &amp; Bar</title>
<item><title>Jazz night &#8211; Friday</title><link>https://venue.example/events/jazz</link><guid>ev-1</guid><pubDate>Fri, 01 Jan 2027 10:00:00 GMT</pubDate><description><![CDATA[<p>Live <b>jazz</b> with <script>alert(1)</script>the trio.</p><img src=x onerror=alert(2)>]]></description></item>
<item><title>Pottery workshop</title><link>javascript:alert(3)</link><guid>ev-2</guid><description>&lt;p&gt;Hands-on &amp;boom; clay&lt;/p&gt;</description></item>
<item><title><![CDATA[Comedy <i>special</i>]]></title><link>https://venue.example/c</link><pubDate>not a date</pubDate></item>
</channel></rss>`;
const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom"><title type="text">Sample Courses</title>
<entry><title>Intro to watercolour</title><id>tag:courses.example,2027:1</id><updated>2027-01-02T09:00:00Z</updated><link rel="self" href="https://courses.example/self/1"/><link rel="alternate" href="https://courses.example/c/1"/><summary>Six weeks, Tuesdays.</summary></entry>
<entry><title>Spanish for travellers</title><id>tag:courses.example,2027:2</id><published>2026-12-20T09:00:00Z</published><link href="https://courses.example/c/2"/><content type="html">&lt;p&gt;Beginner level.&lt;/p&gt;</content></entry>
</feed>`;

test("RSS: text only, scripts and markup gone, unsafe links dropped, dates checked", () => {
  const f = parseFeed(RSS);
  assert.equal(f.title, "Sample Venue & Bar");
  assert.equal(f.items.length, 3);
  assert.deepEqual(f.items[0], { id: itemKey("ev-1"), title: "Jazz night – Friday", link: "https://venue.example/events/jazz", summary: "Live jazz with the trio.", date: "2027-01-01" });
  assert.equal(f.items[1].link, "", "a javascript: link is never kept");
  assert.equal(f.items[1].summary, "Hands-on &boom; clay", "no custom entities are expanded");
  assert.equal(f.items[2].title, "Comedy special");
  assert.equal(f.items[2].date, null, "a bad date stays missing");
});

test("Atom: the alternate link, content or summary, updated or published", () => {
  const f = parseFeed(ATOM);
  assert.equal(f.title, "Sample Courses");
  assert.equal(f.items[0].link, "https://courses.example/c/1");
  assert.equal(f.items[0].date, "2027-01-02");
  assert.equal(f.items[1].summary, "Beginner level.");
  assert.equal(f.items[1].date, "2026-12-20");
});

test("not a feed, and the helpers", () => {
  assert.throws(() => parseFeed("<html><body>Hi</body></html>"), /RSS or Atom/);
  assert.equal(plain("<p>a</p><p>b</p>"), "a b");
  assert.equal(plain("x".repeat(400), 10).length, 10);
  assert.equal(decode("&#x1F600; &#0; &#55296;"), "😀  ");
  assert.equal(safeLink("data:text/html,hi"), ""); assert.equal(safeLink("http://a.example/x"), "http://a.example/x");
});

test("keywords filter; set-aside and saved items don't come back; newest first", () => {
  const items = parseFeed(ATOM).items;
  const feed = { id: "rfabcd1234", name: "Courses", type: "learning", keywords: [] };
  const all = freshItems(feed, items);
  assert.deepEqual(all.map((x) => x.title), ["Intro to watercolour", "Spanish for travellers"]);
  assert.equal(all[0].key, `feed:rfabcd1234:${items[0].id}`);
  assert.deepEqual(freshItems({ ...feed, keywords: ["spanish"] }, items).map((x) => x.title), ["Spanish for travellers"]);
  assert.deepEqual(freshItems(feed, items, { dismissed: { [all[0].key]: "2027-01-02" } }).map((x) => x.title), ["Spanish for travellers"]);
  assert.deepEqual(freshItems(feed, items, { savedOrigins: new Set([all[1].key]) }).map((x) => x.title), ["Intro to watercolour"]);
});

test("feed settings: https only, no duplicates, at most 20; set-aside items kept tidy", () => {
  const r = cleanHQ({ radar: { feeds: [{ url: "https://a.example/feed", type: "event", keywords: ["jazz", ""] }, { url: "http://b.example/feed" }, { url: "https://a.example/feed" }, { url: "javascript:alert(1)" }], dismissed: { "feed:rfabcd1234:abc": "2027-01-01", "bad key": "2027-01-01", "feed:rfabcd1234:def": "nope" } } }).radar;
  assert.equal(r.feeds.length, 1);
  assert.deepEqual(r.feeds[0].keywords, ["jazz"]);
  assert.match(r.feeds[0].id, /^rf[a-z0-9]{4,20}$/);
  assert.deepEqual(r.dismissed, { "feed:rfabcd1234:abc": "2027-01-01" });
  assert.deepEqual(cleanHQ({}).radar, { feeds: [], dismissed: {} });
});

test("the reader: https only, cached for an hour, last good copy kept, addresses never in errors", async () => {
  let t = Date.parse("2027-01-02T10:00:00Z"), calls = [], mode = "ok";
  const feeds = createFeeds({ now: () => t, requestImpl: async (url, opts) => { calls.push({ url, opts }); if (mode === "ok") return { status: 200, body: Buffer.from(RSS) }; if (mode === "404") return { status: 404, body: Buffer.from("") }; throw new Error("Couldn't reach https://secret.example/feed?token=abc"); } });
  assert.deepEqual(await feeds.one("http://plain.example/feed"), { ok: false, error: "Only https feed addresses are read." });
  assert.equal(calls.length, 0);
  const a = await feeds.one("https://venue.example/feed.xml");
  assert.equal(a.ok, true); assert.equal(a.items.length, 3); assert.equal(calls[0].opts.redirects, 3); assert.ok(calls[0].opts.maxBytes <= 2_000_000);
  await feeds.one("https://venue.example/feed.xml"); assert.equal(calls.length, 1, "cached");
  t += 61 * 60_000; mode = "down";
  const s = await feeds.one("https://venue.example/feed.xml");
  assert.equal(s.stale, true); assert.equal(s.items.length, 3);
  const n = await feeds.one("https://secret.example/feed?token=abc");
  assert.equal(n.ok, false); assert.ok(!/secret\.example|token/.test(n.error), `no address in: ${n.error}`);
  mode = "404"; assert.match((await feeds.one("https://other.example/f", { fresh: true })).error, /404/);
  const all = await feeds.readAll([{ id: "rf1111", name: "On", url: "https://venue.example/feed.xml", on: true }, { id: "rf2222", name: "Off", url: "https://x.example/f", on: false }]);
  assert.deepEqual(all.map((x) => x.id), ["rf1111"], "paused feeds aren't read");
});

test("the routes: check before adding, read the owner's feeds only", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises"); const { tmpdir } = await import("node:os"); const { join, dirname } = await import("node:path"); const { fileURLToPath } = await import("node:url");
  const { openStore } = await import("../server/db.mjs"); const { createApp } = await import("../server/app.mjs");
  const dir = await mkdtemp(join(tmpdir(), "ash-s12rad-"));
  const store = await openStore({ file: join(dir, "data.json") });
  const seen = [];
  const server = await createApp({ store, root: join(dirname(fileURLToPath(import.meta.url)), ".."), password: "", secret: "r".repeat(32), requireAuth: false, backupSchedule: false, notifySchedule: false, feedSchedule: false, connSchedule: false, jobSchedule: false,
    feedRequest: async (url) => { seen.push(url); return url.includes("atom") ? { status: 200, body: Buffer.from(ATOM) } : { status: 200, body: Buffer.from("<html>not a feed</html>") }; } });
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  const post = (p, b) => fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  try {
    assert.equal((await post("/api/radar/check", { url: "http://x.example/feed" })).status, 400);
    const bad = await post("/api/radar/check", { url: "https://x.example/page" });
    assert.equal(bad.status, 422); assert.match(bad.body.error, /RSS or Atom/);
    const ok = await post("/api/radar/check", { url: "https://courses.example/atom.xml" });
    assert.equal(ok.status, 200); assert.equal(ok.body.title, "Sample Courses"); assert.equal(ok.body.count, 2);
    assert.deepEqual((await (await fetch(`${base}/api/radar/feeds`)).json()).feeds, [], "nothing is read until a feed is added");
    const hq = cleanHQ({ radar: { feeds: [{ url: "https://courses.example/atom.xml", name: "Courses", type: "learning" }] } });
    await fetch(`${base}/api/hq`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(hq) });
    const r = await (await fetch(`${base}/api/radar/feeds`)).json();
    assert.equal(r.feeds.length, 1); assert.equal(r.feeds[0].ok, true); assert.equal(r.feeds[0].items.length, 2);
    assert.ok(seen.every((u) => u.startsWith("https://")));
  } finally { await server.shutdown(); await rm(dir, { recursive: true, force: true }); }
});
