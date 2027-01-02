/* Sprint 12: RSS and Atom feeds for the Opportunity Radar, the pure part (Node-importable, tested in
   test/s12radar.test.js). The server fetches feeds the owner added (server/radarfeeds.mjs); this reads them.

   Feed text is untrusted: titles and summaries become plain text (tags stripped, entities decoded, length capped),
   links are kept only when they're http(s), and nothing in a feed is ever followed, fetched or acted on. There's no
   XML parser here, so there's no entity expansion beyond the five standard ones and numeric references. */

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function decode(s) {
  return String(s || "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : ""; }
    return ENT[e.toLowerCase()] ?? m;
  });
}
const cdata = (s) => String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, x) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"));
/** Markup → plain text (for summaries that are HTML inside the feed). */
export function plain(s, max = 300) {
  // twice: feeds often carry markup escaped once (in a CDATA section or as &lt;p&gt;), which only shows after decoding
  const strip = (x) => x.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ").replace(/<(script|style)\b[\s\S]*$/gi, " ").replace(/<br\s*\/?>|<\/p>|<\/li>/gi, " ").replace(/<[^>]*>/g, " ");
  const t = strip(decode(strip(String(s || "")))).replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}
const tag = (block, name) => { const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, "i")); return m ? m[1] : ""; };
const attr = (el, name) => { const m = el.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i")); return m ? decode(m[2] ?? m[3] ?? "") : ""; };
export const safeLink = (u) => { try { const x = new URL(String(u || "").trim()); return x.protocol === "https:" || x.protocol === "http:" ? x.toString().slice(0, 1000) : ""; } catch { return ""; } };
const isoDate = (s) => { const t = Date.parse(String(s || "").trim()); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null; };

/** A short, stable id for an item (FNV-1a over its guid, link or title). */
export function itemKey(s) {
  let h = 0x811c9dc5;
  for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36).padStart(7, "0");
}

/** Parse RSS 2.0, RSS 1.0 (RDF) or Atom. → { title, items: [{ id, title, link, summary, date }] } (at most 50). Throws on non-feeds. */
export function parseFeed(xml, { max = 50 } = {}) {
  const src = cdata(String(xml || "").slice(0, 3_000_000).replace(/<!--[\s\S]*?-->/g, "").replace(/<!DOCTYPE[\s\S]*?>/gi, ""));
  const atom = /<feed[\s>]/i.test(src) && /<entry[\s>]/i.test(src);
  const rss = /<(rss|rdf:RDF)[\s>]/i.test(src) || /<channel[\s>]/i.test(src);
  if (!atom && !rss) throw new Error("That address doesn't answer with an RSS or Atom feed.");
  const head = atom ? src.split(/<entry[\s>]/i)[0] : (tag(src, "channel") || src).split(/<item[\s>]/i)[0];
  const title = plain(tag(head, "title"), 120);
  const blocks = [...src.matchAll(atom ? /<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi : /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].map((m) => m[1]).slice(0, max);
  const items = blocks.map((b) => {
    let link = "";
    if (atom) {
      const links = [...b.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
      const alt = links.find((l) => !/\srel\s*=/.test(l) || /rel\s*=\s*["']alternate["']/i.test(l)) || links[0];
      link = alt ? attr(alt, "href") : "";
    } else link = decode(tag(b, "link").trim()) || attr(b.match(/<link\b[^>]*>/i)?.[0] || "", "href");
    const t = plain(tag(b, "title"), 200);
    const summary = plain(tag(b, "summary") || tag(b, "description") || tag(b, "content") || tag(b, "content:encoded"), 300);
    const date = isoDate(tag(b, "updated") || tag(b, "published") || tag(b, "pubDate") || tag(b, "dc:date"));
    const guid = plain(tag(b, "id") || tag(b, "guid"), 500) || safeLink(link) || t;
    return { id: itemKey(guid), title: t || "(untitled)", link: safeLink(link), summary, date };
  }).filter((x) => x.title !== "(untitled)" || x.link);
  return { title, items };
}

/** Items worth showing from one feed: matching its keywords (if any), not dismissed, not already saved; newest first. */
export function freshItems(feed, items, { dismissed = {}, savedOrigins = new Set() } = {}) {
  const kw = (feed.keywords || []).map((k) => k.toLowerCase()).filter(Boolean);
  return items.filter((it) => {
    const key = `feed:${feed.id}:${it.id}`;
    if (dismissed[key] || savedOrigins.has(key)) return false;
    if (!kw.length) return true;
    const hay = `${it.title} ${it.summary}`.toLowerCase();
    return kw.some((k) => hay.includes(k));
  }).map((it) => ({ ...it, key: `feed:${feed.id}:${it.id}`, feedId: feed.id, feedName: feed.name, type: feed.type, matched: kw.filter((k) => `${it.title} ${it.summary}`.toLowerCase().includes(k)) }))
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
}
