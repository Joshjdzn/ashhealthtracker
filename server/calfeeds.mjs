/* ──────────────────────────────────────────────────────────────────────────
   Calendar subscriptions: a private ICS address (Google Calendar's "secret
   address in iCal format", iCloud's public calendar link, Outlook's ICS
   link…) that the server reads, so another calendar's events show in
   Ash HQ. Read-only, always: nothing is ever created, moved or deleted in
   the calendar it comes from.

   The address is a credential (whoever has it can read that calendar), so:
   - it's kept in the meta key "calfeeds" on the server only; the page only
     ever sees the host it points at, never the path or token;
   - it isn't in backups, exports or the off-site copy (re-add it after a
     restore; the events themselves are backed up);
   - errors are reported without it, and it's never logged.

   Fetching is guarded against reaching anything private (SSRF), by the
   shared guard in netguard.mjs: https only (webcal:// becomes https://), no
   user:password@, port 443, every address the name resolves to must be
   public (checked on the connection itself, so DNS can't switch it), every
   IPv6 spelling of a private address refused, at most 3 redirects (each
   checked the same way), 15 seconds, 5 MB.

   Events are stored as ordinary event records with a stable id per
   (subscription, event UID, occurrence), so refreshing never duplicates.
   Events that vanish from the feed are removed; a failed refresh keeps
   the last good copy and says so.
   ────────────────────────────────────────────────────────────────────────── */
import { isPrivateIp, guardedLookup, checkPublicUrl, safeRequest } from "./netguard.mjs";
import { createHash, randomBytes } from "node:crypto";
import { parseICS } from "../js/hq/ics.js";
import { cleanRecord } from "../js/hq/records.js";
import { googleUids, icsUid } from "../js/hq/gcalmap.js";

export const MAX_FEEDS = 10;
export const MAX_BYTES = 5_000_000;
export const EVERY_HOURS = 3; // refreshed this often while the server runs (and on demand)
const TIMEOUT_MS = 15_000;

/* ── what's allowed to be fetched (the guards live in netguard.mjs) ────── */
export { isPrivateIp, guardedLookup };

/** A subscription address, checked: an https URL object, or an Error saying what's wrong (never repeating the address). */
export function checkFeedUrl(raw) {
  let s = String(raw || "").trim();
  if (/^webcals?:\/\//i.test(s)) s = s.replace(/^webcals?:/i, "https:");
  if (s && !/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return new Error("That isn't a web address. Paste the calendar's ICS link (it usually ends in .ics).");
  const u = checkPublicUrl(s);
  if (u instanceof Error && /isn't a web address/.test(u.message)) return new Error("That isn't a web address. Paste the calendar's ICS link (it usually ends in .ics).");
  if (u instanceof Error && /Only https/.test(u.message)) return new Error("Only https addresses can be subscribed to.");
  return u;
}

/** GET an https URL as text, with the guards in netguard.mjs (at most 3 redirects, each checked). Rejects with a short, address-free message. */
export async function safeFetchText(url, { redirects = 3, maxBytes = MAX_BYTES, timeoutMs = TIMEOUT_MS } = {}) {
  const u = checkFeedUrl(url);
  if (u instanceof Error) throw u;
  let r;
  try { r = await safeRequest(u.toString(), { headers: { accept: "text/calendar, text/plain;q=0.8, */*;q=0.1", "user-agent": "AshHQ-calendar/1 (read-only)" }, redirects, maxBytes, timeoutMs }); }
  catch (e) {
    if (e.code === "ETOOBIG") throw new Error("That calendar is over 5 MB.");
    if (e.code === "ETIMEOUT") throw new Error("The calendar took too long to answer.");
    if (e.code === "EREDIRECT") throw new Error("The calendar redirected too many times.");
    if (e.code === "ENOTFOUND" || e.code === "EPRIVATE") throw e;
    throw new Error(/private network|isn't a web|https|port|username/.test(e.message) ? e.message : "Couldn't reach the calendar.");
  }
  if ([401, 403, 404, 410].includes(r.status)) throw new Error(`The calendar refused (${r.status}). The link may have been reset or removed at its source.`);
  if (r.status !== 200) throw new Error(`The calendar answered ${r.status}.`);
  return r.body.toString("utf8");
}

/* ── the subscriptions ─────────────────────────────────────────────────── */

const hash = (s) => createHash("sha256").update(s).digest("hex").slice(0, 20);
/** What the page may see of a subscription: never the address itself. */
export const publicFeed = (f) => ({ id: f.id, name: f.name, private: f.private === true, host: f.host || (() => { try { return new URL(f.url).hostname; } catch { return ""; } })(), color: f.color || null, enabled: f.enabled !== false, addedAt: f.addedAt, lastSync: f.lastSync || null, lastOk: f.lastOk || null, lastError: f.lastError || null, count: f.count ?? null, dupes: f.dupes || 0 });
/** Event ids from a subscription start with this, which is how they're recognised as read-only. */
export const feedPrefix = (id) => `ev_s${id}_`;
export const isFeedEvent = (id) => /^ev_s[a-z0-9]{6}_/.test(String(id || ""));

/**
 * fetchText(url) → text (injected in tests). tz(): the owner's time zone (async), so
 * UTC times land on the right local day. log: never given the address.
 */
export function createFeeds({ store, fetchText = safeFetchText, tz = () => null, now = () => Date.now(), log = console, vault = null }) {
  // The address is a password for that calendar: sealed at rest (vault.mjs), with a hash to spot duplicates.
  const seal = (u) => (vault ? vault.seal(u) : u);
  const addr = (f) => (vault ? vault.open(f.url) : f.url);
  const fingerprint = (u) => createHash("sha256").update(String(u)).digest("hex");
  const all = async () => {
    const list = (await store.getMeta("calfeeds")) || [];
    if (vault && list.some((f) => !vault.isSealed(f.url))) { // older plain addresses: seal them now
      for (const f of list) if (!vault.isSealed(f.url)) { const u = f.url; f.host ||= (() => { try { return new URL(u).hostname; } catch { return ""; } })(); f.hash ||= fingerprint(u); f.url = seal(u); }
      await store.setMeta("calfeeds", list);
    }
    return list;
  };
  const save = (list) => store.setMeta("calfeeds", list);

  async function list() { return (await all()).map(publicFeed); }

  async function add({ name, url, color, private: isPrivate }) {
    const feeds = await all();
    if (feeds.length >= MAX_FEEDS) throw Object.assign(new Error(`${MAX_FEEDS} calendars is the limit: remove one first.`), { status: 400 });
    const u = checkFeedUrl(url);
    if (u instanceof Error) throw Object.assign(u, { status: 400 });
    if (feeds.some((f) => (f.hash || fingerprint(addr(f))) === fingerprint(u.toString()))) throw Object.assign(new Error("That calendar is already subscribed."), { status: 409 });
    const feed = { id: randomBytes(4).toString("hex").slice(0, 6), name: String(name || "").trim().slice(0, 60) || u.hostname, url: seal(u.toString()), host: u.hostname, hash: fingerprint(u.toString()), color: /^#[0-9a-f]{6}$/i.test(color || "") ? color : null, enabled: true, private: isPrivate === true, addedAt: new Date(now()).toISOString() };
    // try it before keeping it: a wrong link is reported now, not discovered later
    const r = await syncOne(feed);
    if (!r.ok) throw Object.assign(new Error(r.error), { status: 400 });
    await save([...(await all()), feed]);
    return { feed: publicFeed(feed), ...r };
  }

  async function update(id, patch) {
    const feeds = await all();
    const f = feeds.find((x) => x.id === id);
    if (!f) throw Object.assign(new Error("That calendar isn't subscribed."), { status: 404 });
    if (typeof patch.name === "string" && patch.name.trim()) f.name = patch.name.trim().slice(0, 60);
    if (typeof patch.enabled === "boolean") f.enabled = patch.enabled;
    const privChanged = typeof patch.private === "boolean" && patch.private !== (f.private === true);
    if (typeof patch.private === "boolean") f.private = patch.private;
    if (patch.color === null || /^#[0-9a-f]{6}$/i.test(patch.color || "")) f.color = patch.color;
    await save(feeds);
    if (!f.enabled) await removeEvents(id);
    else if (typeof patch.enabled === "boolean" || privChanged) await syncOne(f).then(() => save(feeds));
    return publicFeed(f);
  }

  /** Disconnect: forget the address and remove its events. */
  async function remove(id) {
    const feeds = await all();
    if (!feeds.some((f) => f.id === id)) throw Object.assign(new Error("That calendar isn't subscribed."), { status: 404 });
    await save(feeds.filter((f) => f.id !== id));
    return { removed: await removeEvents(id) };
  }

  async function removeEvents(id) {
    let n = 0;
    for (const e of await store.listItems("event")) if (String(e.id).startsWith(feedPrefix(id))) { await store.deleteItem("event", e.id); n += 1; }
    return n;
  }

  /** Read one subscription and bring its events up to date. Mutates feed's status fields; the caller saves. */
  async function syncOne(feed) {
    feed.lastSync = new Date(now()).toISOString();
    let text;
    try {
      text = await fetchText(addr(feed));
      if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 2000))) throw new Error("That address didn't return a calendar (ICS) file.");
    } catch (e) {
      feed.lastError = String(e.message || "Couldn't read the calendar.").split(addr(feed)).join("the address").slice(0, 200);
      log.warn?.(`[calendar] ${feed.name}: ${feed.lastError}`);
      return { ok: false, error: feed.lastError };
    }
    const { events, skipped } = parseICS(text, feed.name, { tz: (await tz()) || null });
    const prefix = feedPrefix(feed.id);
    const keep = new Set();
    const at = new Date(now()).toISOString();
    // the same calendar connected through Google already brings these: shown once, from the connection
    const connected = googleUids(await store.listItems("event"));
    let dupes = 0;
    for (const ev of events) {
      if (connected.has(icsUid(ev))) { dupes += 1; continue; }
      const id = `${prefix}${hash(ev.extId)}`;
      keep.add(id);
      const prev = await store.getItem("event", id);
      const rec = cleanRecord("event", { ...ev, id, sub: feed.id, feed: feed.name, source: "external", createdAt: prev?.createdAt || at, ...(feed.private ? { private: true } : {}) });
      if (!rec) continue;
      // unchanged events aren't rewritten (updatedAt aside)
      const same = prev && JSON.stringify({ ...prev, updatedAt: 0 }) === JSON.stringify({ ...rec, updatedAt: 0 });
      if (!same) await store.putItem("event", id, rec);
    }
    let removed = 0;
    for (const e of await store.listItems("event")) if (String(e.id).startsWith(prefix) && !keep.has(e.id)) { await store.deleteItem("event", e.id); removed += 1; }
    feed.lastOk = at;
    feed.lastError = null;
    feed.count = keep.size;
    feed.dupes = dupes;
    return { ok: true, count: keep.size, skipped, removed, dupes };
  }

  /** Refresh one (id) or every enabled subscription; with `stale`, only those not read in EVERY_HOURS. */
  async function refresh({ id = null, stale = false } = {}) {
    const feeds = await all();
    const out = [];
    for (const f of feeds) {
      if (id && f.id !== id) continue;
      if (f.enabled === false) continue;
      if (stale && f.lastSync && now() - Date.parse(f.lastSync) < EVERY_HOURS * 3600_000) continue;
      out.push({ id: f.id, ...(await syncOne(f)) });
    }
    if (out.length) await save(feeds);
    if (id && !out.length && !feeds.some((f) => f.id === id)) throw Object.assign(new Error("That calendar isn't subscribed."), { status: 404 });
    return out;
  }

  let timer = null;
  function start() {
    stop();
    const tick = () => refresh({ stale: true }).catch((e) => log.warn?.(`[calendar] refresh failed: ${e.message}`));
    timer = setInterval(tick, 30 * 60_000);
    timer.unref?.();
    setTimeout(tick, 20_000).unref?.();
  }
  function stop() { if (timer) clearInterval(timer); timer = null; }

  return { list, add, update, remove, refresh, start, stop };
}
