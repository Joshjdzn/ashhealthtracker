/* Ash Inbox's logic: messages from a provider made into one shape, threads
   summarised, and every thread sorted into meaningful categories — each with
   the reason it was put there.

   Pure and shared: the server classifies while it syncs, the page uses the
   same names and reasons, and tests import it directly.

   Categories are Ash HQ's own. They never change Gmail's labels; labels are
   read as one signal among others. A thread can sit in several categories.
   Nothing here assumes an email needs a reply: "Needs a reply" needs a real
   person writing to you directly, a question or a request, and no answer
   from you since. */

export const MAIL_CATS = [
  { id: "action", name: "Needs a reply", desc: "A person wrote to you directly, asked or requested something, and you haven't answered." },
  { id: "important", name: "Important", desc: "From people you write to, people you marked important, or flagged important at the source." },
  { id: "awaiting", name: "Waiting on them", desc: "You wrote last, asked something, and no one has answered yet." },
  { id: "business", name: "Business", desc: "Business account, or a domain you marked as business." },
  { id: "personal", name: "Personal", desc: "Real people writing to a personal account." },
  { id: "finance", name: "Finance", desc: "Banks, cards, brokerages, bills, statements and payments." },
  { id: "receipts", name: "Receipts & orders", desc: "Orders, receipts, invoices and shipping." },
  { id: "travel", name: "Travel", desc: "Flights, hotels, reservations and itineraries." },
  { id: "appointments", name: "Appointments", desc: "Appointments, bookings and invitations with a time." },
  { id: "documents", name: "Documents", desc: "Messages carrying documents (PDFs, contracts, statements)." },
  { id: "newsletters", name: "Newsletters", desc: "Mailing lists and subscriptions." },
  { id: "notifications", name: "Notifications", desc: "Automatic messages from services." },
  { id: "low", name: "Low priority", desc: "Promotions and bulk mail." },
  { id: "spam", name: "Possible spam", desc: "In spam at the source, or showing signs of phishing." },
];
export const CAT_IDS = MAIL_CATS.map((c) => c.id);
export const catName = (id, custom = []) => MAIL_CATS.find((c) => c.id === id)?.name || custom.find((c) => c.id === id)?.name || id;

/* ── addresses and messages ─────────────────────────────────────────────── */

export function parseAddress(raw) {
  const s = String(raw || "").trim();
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim(), email: m[2].trim().toLowerCase() };
  const e = s.match(/[^\s<>,;"]+@[^\s<>,;"]+/);
  return { name: "", email: (e ? e[0] : s).toLowerCase() };
}
/** "a@x, "B" <b@y>" → [{name, email}] (commas inside quotes respected). */
export function parseAddressList(raw) {
  const out = [];
  let cur = "", q = false;
  for (const ch of String(raw || "")) {
    if (ch === '"') q = !q;
    if (ch === "," && !q) { if (cur.trim()) out.push(parseAddress(cur)); cur = ""; } else cur += ch;
  }
  if (cur.trim()) out.push(parseAddress(cur));
  return out.filter((a) => a.email.includes("@"));
}
const domainOf = (email) => String(email || "").split("@")[1] || "";
const b64 = (s) => (typeof Buffer !== "undefined" ? Buffer.from(String(s || ""), "base64url").toString("utf8") : decodeURIComponent(escape(atob(String(s || "").replace(/-/g, "+").replace(/_/g, "/")))));

const BODY_MAX = 60_000;
/** A Gmail API message (format=full) → Ash HQ's message shape. `acct` is the connection id. */
export function normalizeGmail(msg, acct) {
  const headers = {};
  for (const h of msg.payload?.headers || []) headers[h.name.toLowerCase()] = h.value;
  let text = "", html = "";
  const attachments = [];
  const walk = (p) => {
    if (!p) return;
    if (p.filename && (p.body?.attachmentId || p.body?.data)) {
      attachments.push({ id: p.body.attachmentId || `inline-${p.partId}`, name: String(p.filename).slice(0, 200), mime: p.mimeType || "application/octet-stream", size: p.body.size || 0 });
    } else if (p.mimeType === "text/plain" && p.body?.data && !text) text = b64(p.body.data);
    else if (p.mimeType === "text/html" && p.body?.data && !html) html = b64(p.body.data);
    else if (p.mimeType === "text/calendar") attachments.push({ id: p.body?.attachmentId || `inline-${p.partId}`, name: "invite.ics", mime: "text/calendar", size: p.body?.size || 0 });
    for (const c of p.parts || []) walk(c);
  };
  walk(msg.payload);
  const labels = msg.labelIds || [];
  const from = parseAddress(headers.from);
  return {
    id: `${acct}:${msg.id}`, gid: msg.id, acct, threadId: `${acct}:${msg.threadId}`, gthread: msg.threadId,
    date: new Date(Number(msg.internalDate) || Date.parse(headers.date) || 0).toISOString(),
    from, to: parseAddressList(headers.to), cc: parseAddressList(headers.cc),
    subject: String(headers.subject || "").slice(0, 500), snippet: decodeSnippet(msg.snippet || "").slice(0, 300),
    text: text.slice(0, BODY_MAX), html: html.slice(0, BODY_MAX * 4),
    labels, unread: labels.includes("UNREAD"), starred: labels.includes("STARRED"), draft: labels.includes("DRAFT"),
    sent: labels.includes("SENT"), spam: labels.includes("SPAM"), trash: labels.includes("TRASH"), inbox: labels.includes("INBOX"),
    attachments, msgId: headers["message-id"] || "", inReplyTo: headers["in-reply-to"] || "", references: headers.references || "",
    list: !!(headers["list-unsubscribe"] || headers["list-id"]), auto: /^(auto-generated|auto-replied)/i.test(headers["auto-submitted"] || ""),
    replyTo: headers["reply-to"] ? parseAddress(headers["reply-to"]) : null,
  };
}
const decodeSnippet = (s) => String(s).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

/* ── signals ─────────────────────────────────────────────────────────────── */

const AUTO_SENDER = /^(no-?reply|do-?not-?reply|notifications?|alerts?|mailer-daemon|postmaster|bounce|news(letter)?|updates?|info|support|billing|receipts?|orders?|ship(-?confirm|ping)?|statements?|reservations?|appointments?|security|account|team|hello|marketing|deals)([+._-].*)?@/i;
const FINANCE = /\b(statement|balance|payment (is )?due|minimum payment|autopay|deposit|withdrawal|transfer|wire|direct deposit|credit card|account ending|brokerage|ira|401\(k\)|dividend|portfolio|trade confirmation|tax (form|document)|1099|w-2|bill (is )?(ready|due)|your bill|invoice|you (bought|sold|paid|received))\b/i;
const FINANCE_DOMAINS = /(chase|vanguard|fidelity|robinhood|coinbase|schwab|amex|americanexpress|capitalone|citi|wellsfargo|bankofamerica|paypal|venmo|discover|bank|brokerage|credit|coin|invest|finance)/i;
const RECEIPT = /\b(order (#|number|confirmation|placed)|your order|receipt|invoice|shipped|has shipped|out for delivery|delivered|tracking (number|#)|refund|return (window|label|accepted)|purchase)\b/i;
const TRAVEL = /\b(flight|boarding pass|itinerary|confirmation code|check-?in (opens|from|time)|check-?out|reservation (confirmed|number)|hotel|booking (confirmed|reference)|airbnb|rental car|gate|departs?|arrives?)\b/i;
const APPOINTMENT = /\b(appointment|you'?re (booked|scheduled)|reservation for|reminder of your|scheduled for|meeting (invite|invitation)|invitation:|rsvp)\b/i;
const NEWSLETTER = /\b(newsletter|digest|weekly|this week|edition|unsubscribe)\b/i;
const PHISH = /\b(verify your (account|password|identity)|account (will be )?suspended|unusual sign-?in.*click|confirm your password|update your payment (details|information) immediately|urgent action required)\b/i;
const ASK = /\?|\b(can|could|would|will) you\b|\bplease\b|\blet me know\b|\bget back to me\b|\bany update\b|\bthoughts\b|\bwhen (are|is|can|would)\b|\bdo you\b|\bare you\b|\bconfirm\b|\breview\b|\bsend (me|over|us)\b/i;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/**
 * Deadlines mentioned in text: "by Friday", "before the 20th", "due Mar 15", "respond by 3/1".
 * → [{ phrase, date: "YYYY-MM-DD" | null }] (null when the words name no day we can pin down).
 */
export function extractDeadlines(text, refIso) {
  const ref = new Date(refIso || Date.now());
  const out = [];
  const re = /\b(?:by|before|due(?: on| by)?|no later than|deadline(?: is|:)?|until)\s+(?:the\s+)?(?:(?<wd>monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|tonight|end of (?:the )?(?:day|week|month))|(?<dn>\d{1,2})(?:st|nd|rd|th)?(?!\s*(?:%|percent|min|hours?|days?|am|pm|:|\/|\d))|(?<md>(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2})|(?<sl>\d{1,2}\/\d{1,2}(?:\/\d{2,4})?))/gi;
  let m;
  while ((m = re.exec(String(text || "").slice(0, 20_000))) && out.length < 5) {
    const g = m.groups;
    let d = null;
    const key = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    const wd = (g.wd || "").toLowerCase();
    if (WEEKDAYS.includes(wd)) { const x = new Date(ref); const add = (WEEKDAYS.indexOf(wd) - x.getDay() + 7) % 7 || 7; x.setDate(x.getDate() + add); d = key(x); }
    else if (wd === "tomorrow") { const x = new Date(ref); x.setDate(x.getDate() + 1); d = key(x); }
    else if (wd === "tonight" || /^end of (the )?day$/.test(wd)) d = key(ref);
    else if (/^end of (the )?week$/.test(wd)) { const x = new Date(ref); x.setDate(x.getDate() + ((5 - x.getDay() + 7) % 7)); d = key(x); }
    else if (/^end of (the )?month$/.test(wd)) d = key(new Date(ref.getFullYear(), ref.getMonth() + 1, 0, 12));
    else if (g.dn) { const day = Number(g.dn); if (day >= 1 && day <= 31) { const x = new Date(ref.getFullYear(), ref.getMonth(), day, 12); if (x < new Date(ref.getFullYear(), ref.getMonth(), ref.getDate())) x.setMonth(x.getMonth() + 1); d = key(x); } }
    else if (g.md) { const [mon, day] = g.md.split(/\.?\s+/); const mi = MONTHS.indexOf(mon.slice(0, 3).toLowerCase()); const x = new Date(ref.getFullYear(), mi, Number(day), 12); if (x < new Date(ref.getTime() - 86400000 * 60)) x.setFullYear(x.getFullYear() + 1); d = key(x); }
    else if (g.sl) { const [mo, day, yr] = g.sl.split("/").map(Number); const y = yr ? (yr < 100 ? 2000 + yr : yr) : ref.getFullYear(); const x = new Date(y, mo - 1, day, 12); if (!yr && x < new Date(ref.getTime() - 86400000 * 60)) x.setFullYear(x.getFullYear() + 1); d = Number.isNaN(x.getTime()) || mo > 12 || day > 31 ? null : key(x); }
    out.push({ phrase: m[0].trim(), date: d });
  }
  return out;
}

/* ── rules you write ─────────────────────────────────────────────────────── */

/**
 * A rule: { id, name, on, when: { from, domain, acct, subject, words, label, attach, contact, sent }, then: { add: [cat], remove: [cat] } }
 * Text conditions are case-insensitive "contains" (from/domain match the address end).
 */
export function ruleMatches(rule, v) {
  const w = rule?.when || {};
  const has = (hay, needle) => String(hay || "").toLowerCase().includes(String(needle).toLowerCase());
  const conds = [];
  if (w.from) conds.push(v.senders.some((e) => has(e, w.from)));
  if (w.domain) conds.push(v.senders.some((e) => domainOf(e) === String(w.domain).toLowerCase().replace(/^@/, "") || domainOf(e).endsWith(`.${String(w.domain).toLowerCase().replace(/^@/, "")}`)));
  if (w.acct) conds.push(v.acct === w.acct);
  if (w.subject) conds.push(has(v.subject, w.subject));
  if (w.words) conds.push(String(w.words).split(",").map((x) => x.trim()).filter(Boolean).some((x) => has(v.text, x) || has(v.subject, x)));
  if (w.label) conds.push(v.labels.includes(w.label));
  if (w.attach === true) conds.push(v.attach);
  if (w.contact === true) conds.push(v.fromContact);
  if (w.contact === false) conds.push(!v.fromContact);
  return conds.length > 0 && conds.every(Boolean);
}

/* ── a thread, summarised and classified ─────────────────────────────────── */

/**
 * msgs: the thread's messages (any order). ctx: { me: Set(emails), acctKind: "personal"|"business",
 * contacts: Set(emails), vip: Set(emails), businessDomains: [domains], rules: [rule], override: { add, rm },
 * now, customCats: [{ id, name }] }
 * → the summary stored for the thread: participants, counts, flags, cats, why, deadlines.
 */
export function summarizeThread(msgs, ctx = {}) {
  const list = [...msgs].filter((m) => !m.draft).sort((a, b) => a.date.localeCompare(b.date));
  const drafts = msgs.filter((m) => m.draft);
  const all = list.length ? list : drafts;
  const last = all.at(-1) || {};
  const me = ctx.me || new Set();
  const isMe = (e) => me.has(e);
  const incoming = list.filter((m) => !isMe(m.from.email) && !m.sent);
  const lastIn = incoming.at(-1) || null;
  const lastOut = list.filter((m) => isMe(m.from.email) || m.sent).at(-1) || null;
  const labels = [...new Set(msgs.flatMap((m) => m.labels || []))];
  const senders = [...new Set(incoming.map((m) => m.from.email))];
  const subject = (list[0] || all[0] || {}).subject || "(no subject)";
  const text = all.map((m) => `${m.subject}\n${m.text || m.snippet || ""}`).join("\n").slice(0, 40_000);
  const attach = msgs.some((m) => (m.attachments || []).some((a) => a.mime !== "text/calendar"));
  const docs = msgs.some((m) => (m.attachments || []).some((a) => /pdf|word|officedocument|opendocument|rtf/i.test(a.mime) || /\.(pdf|docx?|xlsx?|pages|key)$/i.test(a.name)));
  const invite = msgs.some((m) => (m.attachments || []).some((a) => a.mime === "text/calendar"));
  const contacts = ctx.contacts || new Set();
  const fromContact = senders.some((e) => contacts.has(e));
  const fromVip = senders.some((e) => ctx.vip?.has(e));
  const human = (m) => m && !AUTO_SENDER.test(m.from.email) && !m.list && !m.auto && !(m.labels || []).some((l) => l === "CATEGORY_PROMOTIONS" || l === "CATEGORY_SOCIAL");
  const view = { senders, acct: last.acct, subject, text, labels, attach, fromContact };

  const cats = new Map(); // id → [reasons]
  const add = (id, why) => { if (!cats.has(id)) cats.set(id, []); if (why) cats.get(id).push(why); };
  const domainsIn = senders.map(domainOf);

  // spam first: nothing else should lift a phishing message
  if (labels.includes("SPAM")) add("spam", "In spam at the source");
  else if (PHISH.test(text) && !fromContact) add("spam", "Reads like phishing (asks you to verify or confirm a password)");

  if (FINANCE.test(text) || domainsIn.some((d) => FINANCE_DOMAINS.test(d))) add("finance", FINANCE_DOMAINS.test(domainsIn.join(" ")) ? `From a financial sender (${domainsIn.find((d) => FINANCE_DOMAINS.test(d))})` : `Mentions "${(text.match(FINANCE) || [""])[0]}"`);
  if (RECEIPT.test(text)) add("receipts", `Mentions "${(text.match(RECEIPT) || [""])[0]}"`);
  if (TRAVEL.test(text)) add("travel", `Mentions "${(text.match(TRAVEL) || [""])[0]}"`);
  if (invite) add("appointments", "Carries a calendar invitation");
  else if (APPOINTMENT.test(text)) add("appointments", `Mentions "${(text.match(APPOINTMENT) || [""])[0]}"`);
  if (docs) add("documents", "Has a document attached");
  const listMail = list.some((m) => m.list);
  if (listMail) add("newsletters", NEWSLETTER.test(text) ? "A mailing list (unsubscribe link, newsletter wording)" : "Sent to a mailing list (has an unsubscribe link)");
  if (incoming.length && incoming.every((m) => AUTO_SENDER.test(m.from.email) || m.auto) && !listMail) add("notifications", `Automatic sender (${incoming[0].from.email})`);
  if (labels.includes("CATEGORY_PROMOTIONS")) add("low", "Promotions at the source");

  const business = ctx.acctKind === "business" || domainsIn.some((d) => (ctx.businessDomains || []).some((b) => d === b || d.endsWith(`.${b}`)));
  if (business) add("business", ctx.acctKind === "business" ? "Business account" : "A domain you marked as business");
  if (!business && incoming.some(human)) add("personal", fromContact ? "From someone you know" : "A person writing to you");

  if (fromVip) add("important", "From someone you marked important");
  else if (labels.includes("IMPORTANT") && incoming.some(human)) add("important", "Marked important at the source, from a person");
  else if (fromContact && incoming.some(human)) add("important", "From someone you write to");

  // Needs a reply: the last word is theirs, from a person, addressed to you, asking something.
  const directToMe = lastIn && (lastIn.to || []).some((a) => isMe(a.email));
  const needsReply = !!(lastIn && human(lastIn) && directToMe && (!lastOut || lastOut.date < lastIn.date) && ASK.test(`${lastIn.subject}\n${lastIn.text || lastIn.snippet}`) && !cats.has("spam"));
  if (needsReply) add("action", `${lastIn.from.name || lastIn.from.email} asked or requested something and you haven't replied`);
  // Waiting on them: the last word is yours, it asked something, and it's been at least a day.
  const awaiting = !!(lastOut && (!lastIn || lastIn.date < lastOut.date) && ASK.test(lastOut.text || lastOut.snippet || "") && (ctx.now ? (Date.parse(ctx.now) - Date.parse(lastOut.date)) > 86400000 : true));
  if (awaiting) add("awaiting", `You asked something on ${lastOut.date.slice(0, 10)} and no one has answered`);

  for (const r of ctx.rules || []) {
    if (!r.on || !ruleMatches(r, view)) continue;
    for (const c of r.then?.add || []) add(c, `Your rule "${r.name || "untitled"}"`);
    for (const c of r.then?.remove || []) cats.delete(c);
  }
  for (const c of ctx.override?.add || []) add(c, "You put it here");
  for (const c of ctx.override?.rm || []) cats.delete(c);

  const deadlines = lastIn && !cats.has("spam") && !cats.has("low") ? extractDeadlines(`${lastIn.subject}\n${lastIn.text || lastIn.snippet}`, lastIn.date) : [];
  const participants = [...new Map(all.flatMap((m) => [m.from, ...(m.to || [])]).filter((a) => a?.email && !isMe(a.email)).map((a) => [a.email, a])).values()].slice(0, 8);
  return {
    id: last.threadId, acct: last.acct, gthread: last.gthread, subject, snippet: (lastIn || last).snippet || "",
    date: last.date, first: (list[0] || last).date, count: list.length, drafts: drafts.length,
    from: (lastIn || last).from, participants, senders,
    unread: msgs.some((m) => m.unread), starred: msgs.some((m) => m.starred), attach, invite,
    inbox: msgs.some((m) => m.inbox), sent: msgs.some((m) => m.sent), spam: msgs.some((m) => m.spam), trash: msgs.every((m) => m.trash),
    labels, cats: [...cats.keys()], why: Object.fromEntries([...cats].map(([k, v]) => [k, [...new Set(v)].slice(0, 3)])),
    needsReply, awaiting, lastIn: lastIn?.date || null, lastOut: lastOut?.date || null, deadlines,
  };
}

/** Tags for the stored thread row: what the Inbox filters on. */
export function threadTags(t, acctKind) {
  const tags = [`acct:${t.acct}`, `kind:${acctKind || "personal"}`, ...t.cats.map((c) => `cat:${c}`)];
  if (t.unread) tags.push("unread");
  if (t.starred) tags.push("starred");
  if (t.attach) tags.push("attach");
  if (t.trash) tags.push("trash");
  else if (t.spam) tags.push("spam");
  else if (t.inbox) tags.push("inbox");
  else if (t.count) tags.push("archived");
  if (t.sent) tags.push("sent");
  if (t.drafts) tags.push("drafts");
  for (const l of t.labels) if (!/^(CATEGORY_|UNREAD|STARRED|INBOX|SENT|DRAFT|SPAM|TRASH|IMPORTANT|CHAT)/.test(l)) tags.push(`label:${l}`);
  return tags;
}
