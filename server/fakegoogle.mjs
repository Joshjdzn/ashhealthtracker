/* A stand-in for Google's Gmail and Calendar APIs, answering the same
   requests in the same shapes (the parts Ash HQ uses), from made-up data.

   Two uses:
   - The "Synthetic test account" connection runs the real Gmail and
     Calendar connectors against it, so the Inbox, the classification and
     the calendar sync can be tried end to end without a Google account.
     Everything it holds is invented (example.* addresses) and every screen
     labels it "Synthetic".
   - Tests use it, with its token endpoint, to check the OAuth and sync code.

   It is never presented as a real account and never reaches the network. */

const b64u = (s) => Buffer.from(s, "utf8").toString("base64url");
const hdr = (h) => Object.entries(h).filter(([, v]) => v != null).map(([name, value]) => ({ name, value: String(value) }));

/* ── the made-up mailbox ─────────────────────────────────────────────────── */

const PEOPLE = {
  sam: '"Sam Rivera" <sam.rivera@mail.example>',
  priya: '"Priya Shah" <priya@mail.example>',
  mom: '"Mom" <mom@family.example>',
  dana: '"Dana Lee" <dana@clientco.example>',
  marco: '"Marco Ruiz" <marco@partnerstudio.example>',
};

/** [daysAgo, hour, from, subject, text, opts] → a Gmail-format message. Dates are relative to `now`. */
function presetMessages(preset, me) {
  const P = PEOPLE;
  const personal = [
    [0.1, 9, '"North Bank" <alerts@northbank.example>', "Your statement is ready", "Your checking account statement for last month is ready to view online. Statement balance: $4,218.55.", { labels: ["INBOX", "UNREAD", "CATEGORY_UPDATES"] }],
    [0.2, 8, '"North Bank Card" <alerts@northbank.example>', "Payment due on the 15th", "Your credit card payment of $612.40 is due on the 15th. Minimum payment due: $35.00.", { labels: ["INBOX", "UNREAD", "CATEGORY_UPDATES"] }],
    [0.3, 18, P.sam, "Dinner Saturday?", "Hey! Are you free for dinner this Saturday around 7? Can you let me know by Thursday so I can book?", { labels: ["INBOX", "UNREAD", "IMPORTANT"], thread: "t-sam-dinner" }],
    [1.8, 14, '"Shopwell" <orders@shopwell.example>', "Your Shopwell order #114-2231987 has been placed", "Thanks for your order! Order #114-2231987. Noise-cancelling headphones $189.99. Estimated delivery: Friday. Returns accepted within 30 days of delivery.", { labels: ["INBOX", "CATEGORY_UPDATES"] }],
    [0.4, 10, '"Shopwell" <ship-confirm@shopwell.example>', "Shipped: your order #114-2231987", "Your package has shipped with ExampleShip. Tracking number EX1234567890. Order #114-2231987.", { labels: ["INBOX", "CATEGORY_UPDATES"] }],
    [1.1, 16, '"Northwind Outfitters" <orders@northwind.example>', "Your Northwind purchase", "", { labels: ["INBOX", "CATEGORY_UPDATES"], snippet: "Your trail gear is being packed with care.", htmlOnly: '<html><head><style>td{padding:8px}</style></head><body><div style="display:none">Your trail gear is being packed with care.</div><table><tr><td><h1>Thank you for your order</h1><p>Order number: <b>NW-778812</b></p><table><tr><td>Trail mug, 12 oz</td><td>$18.00</td></tr></table><p>Total $18.00</p><p>Returns accepted within 30 days.</p></td></tr></table></body></html>' }],
    [1.5, 7, '"SkyBridge Airlines" <reservations@skybridge.example>', "Your flight confirmation – SKY7KQ2", "Confirmation code: SKY7KQ2\nFlight SB 482 from SFO to LIS\nDeparts Mar 14 at 10:35 AM, arrives Mar 15 at 6:50 AM.\nCheck-in opens 24 hours before departure.", { labels: ["INBOX", "IMPORTANT"] }],
    [1.6, 9, '"Casa Alfama Hotel" <stay@casaalfama.example>', "Reservation confirmed: Mar 15 – Mar 19", "Your reservation is confirmed. Confirmation number: CA-55821. Check-in: Mar 15 from 3:00 PM. Check-out: Mar 19 by 11:00 AM. Total: €612.", { labels: ["INBOX"] }],
    [2, 16, '"Bright Smile Dental" <appointments@brightsmile.example>', "Appointment reminder", "This is a reminder of your dental cleaning appointment on Tuesday at 2:30 PM with Dr. Okafor. Reply C to confirm.", { labels: ["INBOX", "UNREAD"] }],
    [2.2, 11, P.priya, "Re: book club pick", "I'm thinking we read The Overstory next. Could you send me the dates that work for you before the 20th?", { labels: ["INBOX", "UNREAD"], thread: "t-priya-book" }],
    [3, 9, '"The Weekly Long Read" <newsletter@longread.example>', "This week: cities, sleep and the art of the walk", "Five essays worth your time this week. Unsubscribe at any time.", { labels: ["INBOX", "CATEGORY_PROMOTIONS"], listUnsub: "<https://longread.example/unsubscribe>" }],
    [3.5, 12, '"CodeHub" <noreply@codehub.example>', "[ash-notes] New sign-in to your account", "A new sign-in to your CodeHub account was detected from a new device.", { labels: ["INBOX", "CATEGORY_UPDATES"] }],
    [4, 15, P.mom, "Photos from the weekend", "Here are the photos from Sunday! Love you.", { labels: ["INBOX"], attach: [["sunday-1.jpg", "image/jpeg", 2048]] }],
    [5, 10, '"Summit Brokerage" <statements@summitbrokerage.example>', "Your quarterly investment statement is available", "Your quarterly statement for your brokerage and IRA accounts is now available in your documents.", { labels: ["INBOX", "CATEGORY_UPDATES"] }],
    [5.5, 13, '"CoinVault" <no-reply@coinvault.example>', "You bought 0.0105 BTC", "Your purchase of 0.0105 BTC for $500.00 is complete. Fees: $7.40.", { labels: ["INBOX", "CATEGORY_UPDATES"] }],
    [6, 17, '"StreamBox" <billing@streambox.example>', "Your subscription price is changing", "Starting next month your StreamBox Premium plan will be $22.99/month (was $19.99).", { labels: ["INBOX", "CATEGORY_UPDATES"] }],
    [7, 9, '"Account Team" <security@paypa1-verify.example>', "Urgent: verify your account now", "Your account will be suspended. Click here to verify your password immediately.", { labels: ["SPAM"] }],
    [8, 11, '"City Insurance" <policies@cityins.example>', "Your renters insurance renewal documents", "Your policy renews on the 1st. Your renewal documents are attached.", { labels: ["INBOX"], attach: [["renewal-policy.pdf", "application/pdf", 18234]] }],
    [9, 20, P.sam, "Re: hiking trip", "Sounds great, let's do it.", { labels: ["INBOX"], thread: "t-sam-hike" }],
    [10, 8, '"Daily Deals" <deals@megastore.example>', "48 hours only: 40% off everything", "Huge savings this weekend only.", { labels: ["INBOX", "CATEGORY_PROMOTIONS"], listUnsub: "<mailto:unsub@megastore.example>" }],
    [12, 10, '"City Utilities" <billing@cityutil.example>', "Your electricity bill: $84.12", "Your bill of $84.12 is due on the 22nd. Autopay is on.", { labels: ["INBOX", "CATEGORY_UPDATES"] }],
  ];
  const sent = [
    [5, 19, me, "Re: hiking trip", "Want to do the coast trail on the 28th? I can drive.", { labels: ["SENT"], thread: "t-sam-hike", to: P.sam, direction: "out" }],
    [6, 10, me, "Question about the lease renewal", "Hi, could you confirm whether the renewal terms change this year? Thanks!", { labels: ["SENT"], thread: "t-landlord", to: '"Harbor Rentals" <office@harborrentals.example>', direction: "out" }],
    [0.6, 21, me, "Re: Dinner Saturday?", "", { labels: ["DRAFT"], thread: "t-sam-dinner", to: P.sam, direction: "out", draft: true }],
  ];
  const business = [
    [0.15, 9, P.dana, "Contract revisions for the spring campaign", "Hi — attached are our revisions. Could you review and send comments by Friday? We'd like to sign next week.", { labels: ["INBOX", "UNREAD", "IMPORTANT"], attach: [["Campaign-Agreement-v3.pdf", "application/pdf", 88211]], thread: "t-dana-contract" }],
    [1, 15, P.marco, "Invoice INV-2207", "Please find invoice INV-2207 for $3,400.00 attached. Payment due within 30 days.", { labels: ["INBOX"], attach: [["INV-2207.pdf", "application/pdf", 22400]] }],
    [2, 10, '"Workspace Billing" <billing@workspace.example>', "Receipt for your Workspace subscription", "Receipt #WS-88213. Amount paid: $72.00.", { labels: ["INBOX", "CATEGORY_UPDATES"] }],
    [3, 16, '"Discord" <noreply@discord.example>', "You have 14 unread messages in Specular", "You have unread messages.", { labels: ["INBOX", "CATEGORY_UPDATES"] }],
    [4, 9, me, "Kickoff follow-up", "Thanks for the call. I'll send the timeline by Wednesday — could you confirm the budget range?", { labels: ["SENT"], thread: "t-dana-kickoff", to: P.dana, direction: "out" }],
  ];
  if (preset === "business") return business.map((m) => (m[2] === me ? m : m));
  return [...personal, ...sent];
}

function buildMessage(spec, i, now, me) {
  const [daysAgo, hour, from, subject, text, o = {}] = spec;
  const d = new Date(now - daysAgo * 86400000);
  d.setHours(hour, (i * 7) % 60, 0, 0);
  const id = `m${(1000 + i).toString(16)}${Math.abs(hashCode(subject)).toString(16).slice(0, 6)}`;
  const threadId = o.thread || `t-${id}`;
  // o.htmlOnly: a message sent as HTML with no plain-text part (how most shops send), its preview in o.snippet
  const parts = o.htmlOnly ? [{ partId: "0", mimeType: "text/html", filename: "", headers: hdr({ "Content-Type": "text/html; charset=UTF-8" }), body: { size: o.htmlOnly.length, data: b64u(o.htmlOnly) } }]
    : [{ partId: "0", mimeType: "text/plain", filename: "", headers: hdr({ "Content-Type": "text/plain; charset=UTF-8" }), body: { size: text.length, data: b64u(text) } }];
  if (o.html !== false && !o.htmlOnly) {
    const html = `<div style="font-family:sans-serif"><p>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p><img src="https://tracker.example/open.gif?u=1" width="1" height="1"><p><a href="https://${from.match(/@([^>]+)>/)?.[1] || "example.com"}/">Open in browser</a></p></div>`;
    parts.push({ partId: "1", mimeType: "text/html", filename: "", headers: hdr({ "Content-Type": "text/html; charset=UTF-8" }), body: { size: html.length, data: b64u(html) } });
  }
  const atts = (o.attach || []).map(([name, mime, size], j) => ({ partId: String(2 + j), mimeType: mime, filename: name, headers: hdr({ "Content-Disposition": `attachment; filename="${name}"` }), body: { size, attachmentId: `att-${id}-${j}` } }));
  return {
    id, threadId, labelIds: o.labels || ["INBOX"], snippet: o.snippet || text.slice(0, 120), internalDate: String(d.getTime()), sizeEstimate: 2000 + text.length,
    payload: {
      mimeType: atts.length ? "multipart/mixed" : "multipart/alternative",
      headers: hdr({ From: from, To: o.to || me, Subject: subject, Date: d.toUTCString(), "Message-ID": `<${id}@fake.example>`, ...(o.listUnsub ? { "List-Unsubscribe": o.listUnsub } : {}) }),
      body: { size: 0 },
      parts: atts.length ? [{ partId: "a", mimeType: "multipart/alternative", filename: "", headers: [], body: { size: 0 }, parts }, ...atts] : parts,
    },
  };
}
function hashCode(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return h; }

/* ── the made-up calendars ───────────────────────────────────────────────── */

function presetCalendars(preset, now, me) {
  const day = (n, h, m = 0) => { const d = new Date(now); d.setDate(d.getDate() + n); d.setHours(h, m, 0, 0); return d.toISOString(); };
  const date = (n) => { const d = new Date(now); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const ev = (id, o) => ({ id, iCalUID: `${id}@google.com`, status: "confirmed", etag: `"e-${id}-1"`, updated: new Date(now).toISOString(), organizer: { email: me, self: true }, htmlLink: `https://calendar.example/event?eid=${id}`, ...o });
  const cals = [{ id: me, summary: preset === "business" ? "Studio" : "Personal", primary: true, accessRole: "owner", backgroundColor: "#7986cb", timeZone: "America/Los_Angeles" }];
  const events = {
    [me]: preset === "business" ? [
      ev("gb1", { summary: "Client review: Dana", start: { dateTime: day(1, 11) }, end: { dateTime: day(1, 12) }, attendees: [{ email: me, self: true, responseStatus: "accepted" }, { email: "dana@clientco.example", displayName: "Dana Lee", responseStatus: "needsAction" }] }),
      ev("gb2", { summary: "Studio planning", start: { dateTime: day(2, 9, 30) }, end: { dateTime: day(2, 10, 30) }, recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO"] }),
    ] : [
      ev("gp1", { summary: "Dental cleaning", location: "Bright Smile Dental", start: { dateTime: day(2, 14, 30) }, end: { dateTime: day(2, 15, 30) } }),
      ev("gp2", { summary: "Yoga", start: { dateTime: day(1, 7) }, end: { dateTime: day(1, 8) }, recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU,TH"] }),
      ev("gp3", { summary: "Therapy", start: { dateTime: day(3, 17) }, end: { dateTime: day(3, 18) }, visibility: "private" }),
      ev("gp4", { summary: "Mom's birthday", start: { date: date(9) }, end: { date: date(10) } }),
      ev("gp6", { summary: "Book club at Priya's", location: "Priya's place", start: { dateTime: day(6, 19) }, end: { dateTime: day(6, 21) }, organizer: { email: "priya@mail.example", displayName: "Priya Shah" }, attendees: [{ email: "priya@mail.example", displayName: "Priya Shah", organizer: true, responseStatus: "accepted" }, { email: me, self: true, responseStatus: "needsAction" }, { email: "sam@mail.example", displayName: "Sam Rivera", responseStatus: "tentative" }] }),
      ev("gp5", { summary: "Coffee with Priya", start: { dateTime: day(4, 10) }, end: { dateTime: day(4, 11) }, attendees: [{ email: me, self: true, responseStatus: "accepted" }, { email: "priya@mail.example", displayName: "Priya Shah", responseStatus: "accepted" }] }),
    ],
  };
  if (preset !== "business") {
    cals.push({ id: "family@group.calendar.example", summary: "Family", accessRole: "writer", backgroundColor: "#33b679", timeZone: "America/Los_Angeles" });
    events["family@group.calendar.example"] = [ev("gf1", { summary: "Family dinner", start: { dateTime: day(5, 18) }, end: { dateTime: day(5, 20) }, organizer: { email: "mom@family.example" } })];
  }
  // other people's free/busy that is shared with you (Priya shares hers; nobody else does)
  const shared = preset === "business" ? {} : { "priya@mail.example": [{ start: day(1, 9), end: day(1, 12) }, { start: day(2, 13), end: day(2, 17) }, { start: day(3, 9), end: day(3, 10) }] };
  return { cals, events, shared };
}

/* Google answers with instants that carry their offset; a wall time sent with a timeZone is turned into one. */
function wallToInstant(dateTime, tz) {
  if (!dateTime || /([zZ]|[+-]\d\d:\d\d)$/.test(dateTime) || !tz) return dateTime;
  const guess = Date.parse(`${dateTime}Z`);
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  const asIfUtc = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`);
  return new Date(guess - (asIfUtc - guess)).toISOString();
}
const normTimes = (e) => { for (const k of ["start", "end"]) if (e[k]?.dateTime) e[k] = { ...e[k], dateTime: wallToInstant(e[k].dateTime, e[k].timeZone) }; return e; };

/** A series' occurrences between two instants (FREQ=DAILY, or WEEKLY with BYDAY): enough for the stand-in. */
function expand(e, t0, t1) {
  const rule = (e.recurrence || []).find((x) => /^RRULE:/.test(x));
  if (!rule || !e.start?.dateTime) return [];
  const byday = (rule.match(/BYDAY=([A-Z,]+)/) || [])[1]?.split(",");
  const daily = /FREQ=DAILY/.test(rule);
  const s0 = Date.parse(e.start.dateTime), len = Date.parse(e.end.dateTime) - s0;
  const out = [];
  for (let t = s0; t <= t1 && out.length < 400; t += 86400000) {
    const wd = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"][new Date(t).getUTCDay()];
    if (t < t0 || (!daily && byday && !byday.includes(wd)) || (!daily && !byday && t !== s0 && (t - s0) % (7 * 86400000))) continue;
    const st = new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
    out.push({ id: `${e.id}_${st.replace(/[-:]/g, "")}`, recurringEventId: e.id, originalStartTime: { dateTime: st }, start: { dateTime: st }, end: { dateTime: new Date(t + len).toISOString().replace(/\.\d{3}Z$/, "Z") }, summary: e.summary, location: e.location, attendees: e.attendees, organizer: e.organizer, status: "confirmed", etag: `"i-${e.id}-${t}"`, htmlLink: e.htmlLink });
  }
  return out;
}

/* ── the fake API ────────────────────────────────────────────────────────── */

export const FAKE_BASE = "https://fake-google.invalid";
export const FAKE_ENDPOINTS = {
  auth: `${FAKE_BASE}/o/oauth2/v2/auth`, token: `${FAKE_BASE}/token`, revoke: `${FAKE_BASE}/revoke`,
  userinfo: `${FAKE_BASE}/userinfo`, gmail: `${FAKE_BASE}/gmail/v1`, calendar: `${FAKE_BASE}/calendar/v3`,
};

/**
 * createFakeGoogle({ preset: "personal"|"business"|"empty", email, now })
 * → { fetch, deliver(spec), state, failNext(status, n), calls }
 */
export function createFakeGoogle({ preset = "personal", email, now = Date.now(), tokens = {} } = {}) {
  const me = email || (preset === "business" ? "you@studio.example" : "you@personal.example");
  const meAddr = `"You" <${me}>`;
  let history = 1000;
  const msgs = new Map();
  const log = []; // [{ id: historyId, type, msgId, labels }]
  const add = (m, type = "messagesAdded") => { m.historyId = String(++history); msgs.set(m.id, m); log.push({ id: history, type, msgId: m.id, threadId: m.threadId, labelIds: m.labelIds }); };
  if (preset !== "empty") presetMessages(preset, meAddr).forEach((spec, i) => add(buildMessage(spec, i, now, meAddr)));
  const { cals, events, shared = {} } = preset === "empty" ? { cals: [{ id: me, summary: "Calendar", primary: true, accessRole: "owner" }], events: { [me]: [] } } : presetCalendars(preset, now, me);
  const evLog = []; // changes for syncToken
  const sentInvites = []; // who'd have been emailed an invitation (sendUpdates=all)
  let evSeq = 1;
  const failures = [];
  const calls = [];
  const minHistory = { value: 0 }; // history older than this "expired" (404)
  const sends = []; // every message actually sent (tests count these)
  const matchFail = [];
  const sendDelay = { ms: 0 };
  const loseReply = { n: 0 };

  const json = (body, status = 200, headers = {}) => new Response(body == null ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  const err = (status, message, reason = "") => json({ error: { code: status, message, errors: [{ reason }] } }, status);

  async function fakeFetch(input, init = {}) {
    const url = new URL(typeof input === "string" ? input : input.url);
    const method = (init.method || "GET").toUpperCase();
    const path = url.pathname;
    calls.push(`${method} ${path}`);
    const mi = matchFail.findIndex((x) => x.re.test(path));
    if (mi >= 0) { const [m] = matchFail.splice(mi, 1); return err(m.status, "fail"); }
    const f = failures.shift();
    if (f) return f.status === 429 ? json({ error: { code: 429, message: "Rate Limit Exceeded", errors: [{ reason: "rateLimitExceeded" }] } }, 429, { "retry-after": "30" }) : err(f.status, f.message || "fail");
    const body = init.body ? (typeof init.body === "string" && init.body.startsWith("{") ? JSON.parse(init.body) : Object.fromEntries(new URLSearchParams(init.body))) : {};
    const auth = init.headers?.authorization || init.headers?.Authorization || "";

    // tokens.accounts: { code → { sub, email, scope } } lets one stand-in sign in as several Google accounts
    const acctOf = (code) => tokens.accounts?.[code] || null;
    if (path === "/token") {
      if (body.grant_type === "authorization_code") {
        const a = acctOf(body.code);
        if (!a && body.code !== (tokens.code || "good-code")) return json({ error: "invalid_grant" }, 400);
        if (tokens.verifierCheck && !tokens.verifierCheck(body.code_verifier)) return json({ error: "invalid_grant", error_description: "PKCE verifier mismatch" }, 400);
        if (a) return json({ access_token: `at-${body.code}.1`, refresh_token: `rt-${body.code}`, expires_in: 3600, scope: a.scope, token_type: "Bearer" });
        return json({ access_token: "at-1", refresh_token: "rt-1", expires_in: 3600, scope: tokens.scope || "openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/calendar.readonly", token_type: "Bearer" });
      }
      if (body.grant_type === "refresh_token") {
        const code = String(body.refresh_token || "").replace(/^rt-/, "");
        const a = acctOf(code);
        if (a) return a.revoked ? json({ error: "invalid_grant" }, 400) : json({ access_token: `at-${code}.${Date.now()}`, expires_in: 3600, ...(a.scope ? { scope: a.scope } : {}) });
        if (tokens.revoked || body.refresh_token !== "rt-1" && body.refresh_token !== "synthetic") return json({ error: "invalid_grant" }, 400);
        return json({ access_token: `at-${Date.now()}`, expires_in: 3600, ...(tokens.refreshScope ? { scope: tokens.refreshScope } : {}) });
      }
      return json({ error: "unsupported_grant_type" }, 400);
    }
    if (path === "/revoke") {
      const code = String(url.searchParams.get("token") || "").replace(/^(rt|at)-/, "").split(".")[0];
      if (acctOf(code)) acctOf(code).revoked = true; else tokens.revoked = true;
      (tokens.revokedTokens ||= []).push(url.searchParams.get("token"));
      return new Response(null, { status: 200 });
    }
    if (!/^Bearer \S+/.test(auth)) return err(401, "Login Required", "required");
    if (path === "/userinfo") {
      const a = acctOf(auth.replace(/^Bearer at-/, "").split(".")[0]);
      if (a) return json({ sub: a.sub, email: a.email, email_verified: true, name: a.name || a.email });
      return json({ sub: tokens.sub || "fake-sub", email: me, email_verified: true, name: preset === "business" ? "Studio (synthetic)" : "You (synthetic)" });
    }
    if (tokens.disabledApis?.some((x) => path.includes(x))) return json({ error: { code: 403, message: `${path.includes("gmail") ? "Gmail" : "Google Calendar"} API has not been used in project 123456 before or it is disabled.`, status: "PERMISSION_DENIED", errors: [{ reason: "accessNotConfigured" }] } }, 403);

    // ── Gmail ──
    const g = path.match(/^\/gmail\/v1\/users\/me\/(.+)$/);
    if (g) {
      const rest = g[1];
      if (rest === "profile") return json({ emailAddress: me, messagesTotal: msgs.size, threadsTotal: new Set([...msgs.values()].map((m) => m.threadId)).size, historyId: String(history) });
      if (rest === "labels") return json({ labels: ["INBOX", "SENT", "DRAFT", "SPAM", "TRASH", "UNREAD", "STARRED", "IMPORTANT", "CATEGORY_PROMOTIONS", "CATEGORY_UPDATES"].map((id) => ({ id, name: id, type: "system" })).concat([{ id: "Label_1", name: "Receipts", type: "user" }]) });
      if (rest === "messages" && method === "GET") {
        let list = [...msgs.values()].sort((a, b) => Number(b.internalDate) - Number(a.internalDate));
        const labelIds = url.searchParams.getAll("labelIds");
        if (labelIds.length) list = list.filter((m) => labelIds.every((l) => m.labelIds.includes(l)));
        if (!url.searchParams.get("includeSpamTrash")) list = list.filter((m) => !m.labelIds.some((l) => l === "SPAM" || l === "TRASH"));
        const q = url.searchParams.get("q") || "";
        const nd = q.match(/newer_than:(\d+)d/);
        if (nd) list = list.filter((m) => Number(m.internalDate) >= now - Number(nd[1]) * 86400000);
        const rid = q.match(/rfc822msgid:(\S+)/);
        if (rid) list = list.filter((m) => (m.payload.headers.find((h) => h.name === "Message-ID")?.value || "").replace(/[<>]/g, "") === rid[1]);
        if (/\bin:sent\b/.test(q)) list = list.filter((m) => m.labelIds.includes("SENT"));
        const af = q.match(/after:(\d+)/);
        if (af) list = list.filter((m) => Number(m.internalDate) >= Number(af[1]) * 1000);
        const max = Math.min(500, Number(url.searchParams.get("maxResults")) || 100);
        const start = Number(url.searchParams.get("pageToken") || 0);
        const page = list.slice(start, start + max);
        return json({ messages: page.map((m) => ({ id: m.id, threadId: m.threadId })), ...(start + max < list.length ? { nextPageToken: String(start + max) } : {}), resultSizeEstimate: list.length });
      }
      const mm = rest.match(/^messages\/([\w-]+)(\/(modify|trash|untrash))?$/);
      if (mm && rest !== "messages/send") {
        const m = msgs.get(mm[1]);
        if (!m) return err(404, "Requested entity was not found.", "notFound");
        if (!mm[3] && method === "GET") {
          const fmt = url.searchParams.get("format") || "full";
          if (fmt === "minimal") return json({ id: m.id, threadId: m.threadId, labelIds: m.labelIds, historyId: m.historyId, internalDate: m.internalDate });
          if (fmt === "metadata") return json({ id: m.id, threadId: m.threadId, labelIds: m.labelIds, internalDate: m.internalDate, payload: { headers: m.payload.headers } });
          return json(structuredClone(m));
        }
        if (mm[3] === "modify" && method === "POST") {
          const set = new Set(m.labelIds);
          for (const l of body.addLabelIds || []) set.add(l);
          for (const l of body.removeLabelIds || []) set.delete(l);
          m.labelIds = [...set];
          m.historyId = String(++history);
          log.push({ id: history, type: "labelsChanged", msgId: m.id, threadId: m.threadId, labelIds: m.labelIds });
          return json({ id: m.id, threadId: m.threadId, labelIds: m.labelIds });
        }
        if (mm[3] === "trash" && method === "POST") {
          m.labelIds = [...m.labelIds.filter((l) => l !== "INBOX"), "TRASH"];
          m.historyId = String(++history);
          log.push({ id: history, type: "labelsChanged", msgId: m.id, threadId: m.threadId, labelIds: m.labelIds });
          return json({ id: m.id, threadId: m.threadId, labelIds: m.labelIds });
        }
      }
      const am = rest.match(/^messages\/([\w-]+)\/attachments\/([\w-]+)$/);
      if (am) {
        const m = msgs.get(am[1]);
        if (!m) return err(404, "Not found", "notFound");
        return json({ size: 64, data: Buffer.from(`Synthetic attachment ${am[2]} (made-up content for testing).`).toString("base64url") });
      }
      if (rest === "messages/send" && method === "POST") {
        if (sendDelay.ms) await new Promise((res) => setTimeout(res, sendDelay.ms));
        const raw = Buffer.from(body.raw || "", "base64url").toString("utf8");
        const subject = raw.match(/^Subject: (.*)$/mi)?.[1] || "(no subject)";
        const to = raw.match(/^To: (.*)$/mi)?.[1] || "";
        let text = raw.split(/\r?\n\r?\n/).slice(1).join("\n\n");
        if (/^Content-Transfer-Encoding: base64/mi.test(raw)) text = Buffer.from(text.replace(/\s+/g, ""), "base64").toString("utf8");
        const m = buildMessage([0, new Date().getHours(), meAddr, subject, text, { labels: ["SENT"], to, thread: body.threadId, html: false }], msgs.size + 100, Date.now(), meAddr);
        m.id = `sent${++evSeq}`;
        const given = raw.match(/^Message-ID: (<[^>\r\n]+>)/mi)?.[1];
        if (given) m.payload.headers = m.payload.headers.map((h) => (h.name === "Message-ID" ? { ...h, value: given } : h));
        m.payload.headers = m.payload.headers.map((h) => (h.name === "Subject" ? { ...h, value: subject } : h.name === "To" ? { ...h, value: to } : h));
        add(m);
        sends.push(m.id);
        if (loseReply.n > 0) { loseReply.n -= 1; throw new TypeError("fetch failed: the connection was reset"); } // it went, but the answer never arrived
        return json({ id: m.id, threadId: m.threadId, labelIds: m.labelIds });
      }
      if (rest === "history" && method === "GET") {
        const start = Number(url.searchParams.get("startHistoryId"));
        if (!start || start < minHistory.value) return err(404, "Requested entity was not found.", "notFound");
        const items = log.filter((h) => h.id > start).map((h) => (h.type === "messagesAdded"
          ? { id: String(h.id), messagesAdded: [{ message: { id: h.msgId, threadId: h.threadId, labelIds: h.labelIds } }] }
          : h.type === "messagesDeleted"
            ? { id: String(h.id), messagesDeleted: [{ message: { id: h.msgId, threadId: h.threadId } }] }
            : { id: String(h.id), labelsAdded: [{ message: { id: h.msgId, threadId: h.threadId, labelIds: h.labelIds }, labelIds: h.labelIds }] }));
        return json({ history: items, historyId: String(history) });
      }
      return err(404, "Not found", "notFound");
    }

    // ── Calendar ──
    const c = path.match(/^\/calendar\/v3\/(.+)$/);
    if (c) {
      const rest = c[1];
      if (rest === "users/me/calendarList") return json({ items: cals });
      if (rest === "freeBusy" && method === "POST") {
        const out = {};
        for (const { id } of body.items || []) out[id] = shared[id] ? { busy: shared[id].filter((b) => b.end >= body.timeMin && b.start <= body.timeMax) } : !events[id] ? { errors: [{ domain: "global", reason: "notFound" }], busy: [] } : { busy: (events[id] || []).filter((e) => e.status !== "cancelled" && e.start.dateTime && e.end.dateTime >= body.timeMin && e.start.dateTime <= body.timeMax && e.transparency !== "transparent").map((e) => ({ start: e.start.dateTime, end: e.end.dateTime })) };
        return json({ calendars: out });
      }
      const ci = rest.match(/^calendars\/([^/]+)\/events\/([^/]+)\/instances$/);
      if (ci && method === "GET") {
        const list = events[decodeURIComponent(ci[1])];
        const e = list?.find((x) => x.id === decodeURIComponent(ci[2]));
        if (!e) return err(404, "Not Found", "notFound");
        const t0 = Date.parse(url.searchParams.get("timeMin") || 0), t1 = Date.parse(url.searchParams.get("timeMax") || "2100-01-01");
        const items = expand(e, t0, t1).map((i) => list.find((x) => x.id === i.id) || i).filter((i) => i.status !== "cancelled");
        return json({ items });
      }
      const ce = rest.match(/^calendars\/([^/]+)\/events(\/([^/]+))?$/);
      if (ce) {
        const calId = decodeURIComponent(ce[1]);
        const list = events[calId];
        if (!list) return err(404, "Not Found", "notFound");
        if (!ce[3] && method === "GET") {
          const syncToken = url.searchParams.get("syncToken");
          if (syncToken) {
            const n = Number(syncToken.replace("st-", ""));
            if (!n || n < 1) return err(410, "Sync token is no longer valid", "fullSyncRequired");
            const changed = evLog.filter((x) => x.seq > n && x.calId === calId).map((x) => x.event);
            return json({ items: changed, nextSyncToken: `st-${evSeq}` });
          }
          return json({ items: list.map((e) => structuredClone(e)), nextSyncToken: `st-${evSeq}` });
        }
        if (!ce[3] && method === "POST") {
          if (body.id && !/^[a-v0-9]{5,1024}$/.test(body.id)) return err(400, "Invalid resource id value.", "invalid");
          if (body.id && list.some((x) => x.id === body.id)) return err(409, "The requested identifier already exists.", "duplicate");
          ++evSeq;
          const e = { ...normTimes(body), id: body.id || `new${evSeq}`, status: body.status || "confirmed", etag: `"e-${evSeq}"`, updated: new Date().toISOString(), organizer: { email: me, self: true }, htmlLink: `https://calendar.example/event?eid=new${evSeq}` };
          if (body.conferenceData?.createRequest && url.searchParams.get("conferenceDataVersion") === "1") { e.hangoutLink = `https://meet.example/${evSeq}-syn-thetic`; delete e.conferenceData; }
          sentInvites.push(...(url.searchParams.get("sendUpdates") === "all" ? (body.attendees || []).map((a) => a.email) : []));
          if (e.attendees) e.attendees = e.attendees.map((a) => ({ ...a, responseStatus: a.self || a.email === me ? "accepted" : "needsAction" }));
          list.push(e);
          evLog.push({ seq: evSeq, calId, event: structuredClone(e) });
          return json(e);
        }
        let e = list.find((x) => x.id === decodeURIComponent(ce[3] || ""));
        if (!e) { // an occurrence of a series that has no exception yet: make one, as Google does on a change
          const sid = decodeURIComponent(ce[3] || "").replace(/_\d{8}(T\d{6}Z)?$/, "");
          const series = list.find((x) => x.id === sid && x.recurrence);
          const inst = series && expand(series, 0, Date.parse("2100-01-01")).find((i) => i.id === decodeURIComponent(ce[3]));
          if (inst && (method === "PATCH" || method === "DELETE" || method === "GET")) { e = inst; list.push(e); }
        }
        if (!e) return err(404, "Not Found", "notFound");
        if (method === "PATCH") {
          const ifMatch = init.headers?.["if-match"] || init.headers?.["If-Match"];
          if (ifMatch && ifMatch !== e.etag) return err(412, "Precondition Failed", "conditionNotMet");
          Object.assign(e, normTimes(body), { etag: `"e-${e.id}-${++evSeq}"`, updated: new Date().toISOString() });
          evLog.push({ seq: evSeq, calId, event: structuredClone(e) });
          return json(e);
        }
        if (method === "DELETE") {
          e.status = "cancelled";
          evLog.push({ seq: ++evSeq, calId, event: structuredClone(e) });
          if (!e.recurringEventId) list.splice(list.indexOf(e), 1); // a cancelled occurrence stays, like Google's exceptions
          return new Response(null, { status: 204 });
        }
        if (method === "GET") return json(e);
      }
      return err(404, "Not found", "notFound");
    }
    return err(404, "Not found", "notFound");
  }

  return {
    fetch: fakeFetch,
    email: me,
    calls,
    sentInvites,
    failNext(status, n = 1, message) { for (let i = 0; i < n; i++) failures.push({ status, message }); },
    expireHistory() { minHistory.value = history; }, // what came before now is too old; a checkpoint taken from now on is fine
    /** Fail the next request whose path matches (e.g. halfway through a recovery). */
    failNextMatching(re, status = 503) { matchFail.push({ re, status }); },
    sends,
    slowSends(ms) { sendDelay.ms = ms; },
    /** The next send goes through but its answer is lost (a dropped connection). */
    loseNextSendReply(n = 1) { loseReply.n = n; },
    /** A new message arrives (tests, and the synthetic account's "new mail" button). */
    deliver(spec) { const m = buildMessage(spec, msgs.size + 1, Date.now(), meAddr); m.id = `n${++evSeq}`; add(m); return m; },
    /** Change a message's labels as another device would (recorded in history like Gmail does). */
    relabel(id, labelIds) { const m = msgs.get(id); if (!m) return null; m.labelIds = [...labelIds]; m.historyId = String(++history); log.push({ id: history, type: "labelsChanged", msgId: m.id, threadId: m.threadId, labelIds: m.labelIds }); return m; },
    deleteMessage(id) { const m = msgs.get(id); if (!m) return; msgs.delete(id); history += 1; log.push({ id: history, type: "messagesDeleted", msgId: id, threadId: m.threadId }); },
    /** Change a calendar event as if from another device. */
    editEvent(calId, id, patch) { const e = events[calId]?.find((x) => x.id === id); if (!e) return null; Object.assign(e, patch, { etag: `"e-${id}-${++evSeq}"`, updated: new Date().toISOString() }); evLog.push({ seq: evSeq, calId, event: structuredClone(e) }); return e; },
    state: { msgs, events, cals },
  };
}
