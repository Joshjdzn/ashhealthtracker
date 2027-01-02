/* Email HTML, made safe to show.

   Email is untrusted: anyone can send anything. Before a message's HTML is
   shown it passes through this allow-list. It is then drawn inside a
   sandboxed frame with no scripts (js/hq/inboxview.js), under the page's own
   content-security policy, which blocks outside images too — three layers.

   Kept: text, and plain formatting (paragraphs, lists, tables, emphasis,
   quotes, headings, links). Dropped with their contents: scripts, styles,
   frames, objects, forms, SVG and MathML, templates. Dropped but their text
   kept: every other tag. Attributes: only a few harmless ones; every style,
   class, id and event handler goes. Links: only http(s), mailto and tel,
   opened in a new tab with no referrer. Images: outside images are never
   loaded (they're how senders track opens); small inline data images stay;
   each blocked image is counted so the reader can see what was held back.

   Every "<" and ">" in text is re-escaped, so a broken or nested tag can't
   turn into a real one. Pure: tested in test/hqmail.test.js. */

const DROP_WITH_CONTENT = new Set(["script", "style", "head", "title", "iframe", "frame", "frameset", "object", "embed", "applet", "svg", "math", "template", "noscript", "form", "textarea", "select", "button", "audio", "video", "canvas", "xml"]);
const VOID_DROP = new Set(["link", "meta", "base", "input", "source", "track", "param", "col", "wbr", "area", "map"]);
const ALLOWED = new Set(["p", "br", "div", "span", "a", "b", "strong", "i", "em", "u", "s", "small", "sub", "sup", "ul", "ol", "li", "dl", "dt", "dd", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "caption", "blockquote", "pre", "code", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "img", "center", "font", "abbr", "cite", "q", "address", "figure", "figcaption", "mark", "del", "ins"]);
const RENAME = { center: "div", font: "span" };
const ATTRS = { a: ["href", "title"], img: ["alt", "width", "height"], td: ["colspan", "rowspan", "align", "valign"], th: ["colspan", "rowspan", "align", "valign"], ol: ["start"], p: ["align"], div: ["align"], abbr: ["title"], q: ["cite"] };
const VOID = new Set(["br", "hr", "img"]);

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", colon: ":", tab: "\t", newline: "\n" };
/** Decode entities enough to judge a URL's scheme (javascript&colon; and &#106;… tricks). */
export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (m, e) => {
    if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ""; }
    return ENT[e.toLowerCase()] ?? m;
  });
}
const escAttr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escText = (s) => String(s).replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Is this a link we'll let someone open? Returns the cleaned URL or null. */
export function safeHref(raw) {
  const u = decodeEntities(raw).replace(/[\u0000-\u001f\u007f\s]+/g, "").trim();
  if (/^(https?:\/\/|mailto:|tel:)/i.test(u)) return u;
  return null;
}
const SAFE_DATA_IMG = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]{1,200000}$/i;

export function sanitizeEmailHtml(html, { maxLength = 400_000 } = {}) {
  let src = String(html || "").slice(0, maxLength).replace(/<!--[\s\S]*?(-->|$)/g, "").replace(/<!\[CDATA\[[\s\S]*?(\]\]>|$)/g, "").replace(/<!doctype[^>]*>/gi, "").replace(/<\?[\s\S]*?(\?>|$)/g, "");
  const out = [];
  const open = [];
  let blocked = 0, links = 0;
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g;
  let i = 0, m;
  while ((m = tagRe.exec(src))) {
    if (m.index > i) out.push(escText(src.slice(i, m.index)));
    i = tagRe.lastIndex;
    const closing = m[1] === "/";
    const name = m[2].toLowerCase();
    if (DROP_WITH_CONTENT.has(name)) {
      if (!closing && !m[4]) {
        // skip to the matching close tag (or the end)
        const close = new RegExp(`</${name}\\s*>`, "ig");
        close.lastIndex = i;
        const c = close.exec(src);
        i = c ? close.lastIndex : src.length;
        tagRe.lastIndex = i;
      }
      continue;
    }
    if (VOID_DROP.has(name) || !ALLOWED.has(name)) continue;
    const tag = RENAME[name] || name;
    if (closing) {
      const at = open.lastIndexOf(tag);
      if (at === -1) continue;
      while (open.length > at) out.push(`</${open.pop()}>`);
      continue;
    }
    const attrs = {};
    const attrRe = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let a;
    while ((a = attrRe.exec(m[3] || ""))) attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? "";
    const keep = [];
    for (const k of ATTRS[tag] || []) {
      if (!(k in attrs)) continue;
      if ((k === "width" || k === "height" || k === "colspan" || k === "rowspan" || k === "start") && !/^\d{1,4}%?$/.test(attrs[k])) continue;
      keep.push(`${k}="${escAttr(decodeEntities(attrs[k]).slice(0, 300))}"`);
    }
    if (tag === "a") {
      const href = attrs.href != null ? safeHref(attrs.href) : null;
      const rest = keep.filter((x) => !x.startsWith("href="));
      out.push(href ? `<a href="${escAttr(href)}" target="_blank" rel="noopener noreferrer nofollow"${rest.length ? ` ${rest.join(" ")}` : ""}>` : `<a${rest.length ? ` ${rest.join(" ")}` : ""}>`);
      if (href) links += 1;
      open.push("a");
      continue;
    }
    if (tag === "img") {
      const srcAttr = decodeEntities(attrs.src || "").trim();
      if (SAFE_DATA_IMG.test(srcAttr)) out.push(`<img src="${escAttr(srcAttr)}"${keep.length ? ` ${keep.join(" ")}` : ""}>`);
      else if (srcAttr) { blocked += 1; out.push(`<span class="mx-img" title="Image not loaded">${attrs.alt ? `[${escText(decodeEntities(attrs.alt).slice(0, 80))}]` : ""}</span>`); }
      continue;
    }
    out.push(`<${tag}${keep.length ? ` ${keep.join(" ")}` : ""}>`);
    if (!VOID.has(tag) && !m[4]) open.push(tag);
  }
  if (i < src.length) out.push(escText(src.slice(i)));
  while (open.length) out.push(`</${open.pop()}>`);
  return { html: out.join(""), blockedImages: blocked, links };
}

/** Plain text, escaped, with bare links made clickable (same rules). */
export function textToHtml(text) {
  const esc = String(text || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return esc.replace(/\bhttps?:\/\/[^\s<>"']{2,2000}/g, (u) => {
    const href = safeHref(u.replace(/&amp;/g, "&"));
    return href ? `<a href="${escAttr(href)}" target="_blank" rel="noopener noreferrer nofollow">${u}</a>` : u;
  }).replace(/\n/g, "<br>");
}

const TEXT_DROP = new Set(["script", "style", "head", "title", "template", "noscript", "svg", "math", "xml"]);
const TEXT_BLOCK = new Set(["br", "p", "div", "tr", "li", "ul", "ol", "table", "tbody", "thead", "tfoot", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "blockquote", "pre", "section", "article", "header", "footer", "center", "dt", "dd"]);
const TEXT_ENT = { rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", mdash: "—", ndash: "–", hellip: "…", euro: "€", pound: "£", yen: "¥", copy: "©", reg: "®", trade: "™", middot: "·", bull: "•", zwnj: "", zwj: "", shy: "" };
/**
 * Email HTML → its plain words, for reading what a message says (an order number, a status, a date) when it came with
 * no plain-text part. Never for showing: the result is text, and callers escape it. One pass over the input (no
 * backtracking regexes on untrusted markup); scripts, styles and the head are dropped with their contents; block tags
 * become line breaks, table cells spaces; entities are decoded; bounded by maxLength.
 */
export function htmlToText(html, { maxLength = 60_000 } = {}) {
  const src = String(html || "").slice(0, 400_000);
  const low = src.toLowerCase();
  const out = [];
  let i = 0, gt = -1;
  while (i < src.length) {
    const lt = src.indexOf("<", i);
    if (lt < 0) { out.push(src.slice(i)); break; }
    if (lt > i) out.push(src.slice(i, lt));
    if (src.startsWith("<!--", lt)) { const e = src.indexOf("-->", lt + 4); if (e < 0) break; i = e + 3; continue; }
    if (gt <= lt) gt = src.indexOf(">", lt + 1);
    if (gt < 0) { out.push(src.slice(lt)); break; }
    const m = /^<(\/?)([a-z][a-z0-9]*)/i.exec(src.slice(lt, Math.min(gt + 1, lt + 40)));
    if (!m) { out.push("<"); i = lt + 1; continue; } // a bare "<" in the text
    const name = m[2].toLowerCase();
    if (!m[1] && TEXT_DROP.has(name) && src[gt - 1] !== "/") {
      const e = low.indexOf(`</${name}`, gt + 1);
      if (e < 0) break;
      const e2 = src.indexOf(">", e);
      i = e2 < 0 ? src.length : e2 + 1;
      continue;
    }
    out.push(TEXT_BLOCK.has(name) ? "\n" : name === "td" || name === "th" ? " " : "");
    i = gt + 1;
  }
  return decodeEntities(out.join(""))
    .replace(/&([a-z]+);/gi, (x, n) => TEXT_ENT[n.toLowerCase()] ?? x)
    .replace(/[ \t\r\f\v\u00a0\u034f\u200b-\u200d\u2060\ufeff]+/g, " ")
    .replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim()
    .slice(0, maxLength);
}
