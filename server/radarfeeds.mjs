/* Sprint 12: reading the owner's RSS and Atom feeds for the Opportunity Radar.

   - Only feeds the owner added (hq.radar.feeds), only over https, through netguard (public addresses, at most three
     redirects each checked, 2 MB and 15 seconds at most). A feed's address can hold a private token, so it never
     appears in an error or a log.
   - Nothing is stored: answers are kept in memory for an hour per feed. Saving an item makes an opportunity record on
     the page, only when the owner presses Save. Nothing in a feed is followed, bought, booked or signed up for. */
import { safeRequest } from "./netguard.mjs";
import { parseFeed } from "../js/hq/feeds.js";

const TTL = 60 * 60 * 1000;

export function createFeeds({ requestImpl = null, now = () => Date.now() } = {}) {
  const cache = new Map(); // url → { at, value }
  const get = async (url) => {
    const opts = { redirects: 3, maxBytes: 2_000_000, timeoutMs: 15_000, headers: { accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.1" } };
    const r = requestImpl ? await requestImpl(url, opts) : await safeRequest(url, opts);
    if (r.status < 200 || r.status >= 300) throw new Error(r.status === 404 ? "The feed wasn't found (404)." : r.status === 401 || r.status === 403 ? `The feed refused the request (${r.status}).` : `The feed answered ${r.status}.`);
    return parseFeed(Buffer.isBuffer(r.body) ? r.body.toString("utf8") : String(r.body || ""));
  };
  /** One feed, cached. → { ok: true, title, items, fetchedAt } | { ok: false, error, fetchedAt? } */
  async function one(url, { fresh = false } = {}) {
    if (!/^https:\/\//i.test(String(url || ""))) return { ok: false, error: "Only https feed addresses are read." };
    const hit = cache.get(url);
    if (!fresh && hit && now() - hit.at < TTL) return hit.value;
    try {
      const f = await get(url);
      const value = { ok: true, title: f.title, items: f.items, fetchedAt: new Date(now()).toISOString() };
      cache.set(url, { at: now(), value });
      if (cache.size > 40) cache.delete(cache.keys().next().value);
      return value;
    } catch (e) {
      // the last good answer stays usable (marked), otherwise the reason, without the address
      if (hit) return { ...hit.value, stale: true, error: e.message };
      return { ok: false, error: String(e.message || "The feed couldn't be read.").replace(/https?:\/\/\S+/g, "the feed") };
    }
  }
  /** Every feed that's on. → [{ id, name, ok, error?, title?, items?, fetchedAt? }] */
  async function readAll(feeds) {
    const on = (feeds || []).filter((f) => f.on !== false).slice(0, 20);
    return Promise.all(on.map(async (f) => ({ id: f.id, name: f.name, ...(await one(f.url)) })));
  }
  return { one, readAll, _cache: cache };
}
