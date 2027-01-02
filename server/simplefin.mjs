/* SimpleFIN: read-only balances and transactions (protocol version 2,
   simplefin.org/protocol.html). Used through the SimpleFIN Bridge, a paid
   service the owner signs up for; Ash HQ never sees a bank password.

     setup token (base64 of a claim URL, from the Bridge)
       → POST the claim URL once → an Access URL with credentials in it
       → GET {access}/accounts?version=2&start-date=…   (HTTP Basic)

   The Access URL is sealed by the vault and never leaves the server. A token
   can be claimed only once; a 403 on claiming means someone else may have
   claimed it, so the owner is told to disable it at the Bridge.

   Nothing imports until the owner says which of the discovered accounts go
   where (a new account, an existing one, or not at all) and how far back to
   start: a connection never quietly backfills history. Imported transactions
   are facts like a CSV import's: later syncs add new ones and never change
   ones you edited. The protocol has no holdings; investment accounts give
   balances only (positions come from the brokers' own files).

   Requests are guarded (netguard.mjs): the setup token and the access
   address it returns must be https on port 443 at a SimpleFIN host
   (*.simplefin.org, or hosts you list in SIMPLEFIN_HOSTS for a bank that
   runs its own SimpleFIN server), never an IP address, and every address
   the name resolves to must be public. Redirects aren't followed. The
   access address's credentials are sent as a header, and no error message
   or log line ever contains them. Custom currencies (points, miles) are
   listed but never imported as money. */

import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { ApiError } from "./google.mjs";
import { checkPublicUrl, guardedFetch } from "./netguard.mjs";
import { cleanRecord } from "../js/hq/records.js";
import { guessKind } from "../js/hq/csv.js";
import { txnHash } from "../js/hq/wealth.js";

const h = (s, n = 12) => createHash("sha256").update(String(s)).digest("hex").slice(0, n);
const DAY = 86400;

/** The SimpleFIN hosts Ash HQ will talk to: the Bridge (*.simplefin.org), plus any listed in SIMPLEFIN_HOSTS. */
export const simplefinHosts = () => [".simplefin.org", ...String(process.env.SIMPLEFIN_HOSTS || "").split(",").map((x) => x.trim().toLowerCase()).filter((x) => /^\.?[a-z0-9.-]+\.[a-z]{2,}$/.test(x))];

/** A SimpleFIN address (claim or access) checked: https, port 443, an allowed host name (not an IP), nothing hidden. */
function checkSfUrl(raw, { allowHosts, synthetic = false, credentials = false, what = "address" }) {
  const str = String(raw || "").trim();
  if (!str || str.length > 1000 || !/^https:\/\/[\x21-\x7e]+$/.test(str)) throw new ApiError("permanent", what === "token" ? "That isn't a SimpleFIN setup token: copy the whole token from the Bridge" : "The SimpleFIN server returned an address Ash HQ won't use");
  let u;
  if (synthetic) { // the invented Bridge: an exact host, never the network
    try { u = new URL(str); } catch { throw new ApiError("permanent", "That isn't a SimpleFIN setup token"); }
    if (u.protocol !== "https:" || !allowHosts.includes(u.hostname)) throw new ApiError("permanent", "That token points somewhere SimpleFIN servers don't live");
  } else {
    u = checkPublicUrl(str, { allowCredentials: credentials, allowHosts });
    if (u instanceof Error) throw new ApiError("permanent", /isn't one Ash HQ|private network/.test(u.message) ? (what === "token" ? "That token points somewhere SimpleFIN servers don't live. Only the SimpleFIN Bridge (simplefin.org) is allowed unless SIMPLEFIN_HOSTS lists your bank's own SimpleFIN server." : "The SimpleFIN server returned an address at another host, so Ash HQ didn't use it.") : what === "token" ? `That isn't a usable SimpleFIN setup token (${u.message.toLowerCase().replace(/\.$/, "")})` : "The SimpleFIN server returned an address Ash HQ won't use (it must be https, with credentials)");
    if (isIP(u.hostname.replace(/^\[|\]$/g, ""))) throw new ApiError("permanent", "SimpleFIN addresses use a host name, not an IP address");
  }
  if (u.hash || (what === "token" && u.search)) throw new ApiError("permanent", what === "token" ? "That isn't a SimpleFIN setup token" : "The SimpleFIN server returned an address Ash HQ won't use");
  if (!credentials && (u.username || u.password)) throw new ApiError("permanent", "That isn't a SimpleFIN setup token");
  if (credentials && !(u.username && u.password)) throw new ApiError("permanent", "The SimpleFIN server returned an address Ash HQ won't use (it must be https, with credentials)");
  return u;
}

/** A setup token → the claim URL: base64 of an https address at a SimpleFIN host, ending in /claim/<token>. */
export function claimUrlOf(token, { allowHosts = null, synthetic = false } = {}) {
  const t = String(token || "").trim();
  if (!t || t.length > 4096 || !/^[A-Za-z0-9+/_=-]+$/.test(t)) throw new ApiError("permanent", "That isn't a SimpleFIN setup token: copy the whole token from the Bridge");
  const decoded = Buffer.from(t, "base64").toString("utf8").trim();
  const u = checkSfUrl(decoded, { allowHosts: allowHosts || simplefinHosts(), synthetic, what: "token" });
  if (!/\/claim\/[^/]+$/.test(u.pathname)) throw new ApiError("permanent", "That isn't a SimpleFIN setup token: it should point to a /claim/ address");
  return u;
}

/** fetchImpl: the stand-in (synthetic, with allowHosts); otherwise every request goes through the guard. */
export function createSimplefin({ fetchImpl = null, allowHosts = null, guard = {} } = {}) {
  const synthetic = !!fetchImpl;
  const hosts = allowHosts || simplefinHosts();
  // guard: { lookupImpl, requestImpl } lets tests run the real guarded path against a stand-in DNS and HTTPS
  const net = fetchImpl || guardedFetch({ check: { allowHosts: hosts }, redirects: 0, maxBytes: 25_000_000, timeoutMs: 60_000, ...guard });
  const reach = (host, e) => new ApiError("transient", `Couldn't reach the SimpleFIN server at ${host}${e?.code === "EREDIRECT" ? " (it tried to redirect)" : e?.code === "ETIMEOUT" ? " (it took too long)" : ""}. Nothing was changed.`);
  async function claim(token) {
    const url = claimUrlOf(token, { allowHosts: hosts, synthetic });
    let res;
    try { res = await net(url.href, { method: "POST", headers: { "content-length": "0" } }); } catch (e) { throw reach(url.hostname, e); }
    if (res.status === 403) throw new ApiError("permanent", "This token was already claimed. If you didn't use it here before, disable it at the SimpleFIN Bridge now (someone else may have it) and make a new one.");
    if (!res.ok) throw new ApiError(res.status >= 500 ? "transient" : "permanent", `The SimpleFIN server answered ${res.status}`);
    const access = (await res.text()).trim();
    const a = checkSfUrl(access, { allowHosts: hosts, synthetic, credentials: true, what: "access" });
    return { access: a.href, host: a.hostname };
  }
  /** GET /accounts. q: { start (unix s), end, balancesOnly } → the Account Set. */
  async function accounts(access, q = {}) {
    const a = checkSfUrl(access, { allowHosts: hosts, synthetic, credentials: true, what: "access" });
    const auth = `Basic ${Buffer.from(`${decodeURIComponent(a.username)}:${decodeURIComponent(a.password)}`).toString("base64")}`;
    a.username = ""; a.password = "";
    const u = new URL(`${a.href.replace(/\/$/, "")}/accounts`);
    u.searchParams.set("version", "2");
    if (q.start != null) u.searchParams.set("start-date", String(Math.floor(q.start)));
    if (q.end != null) u.searchParams.set("end-date", String(Math.floor(q.end)));
    if (q.balancesOnly) u.searchParams.set("balances-only", "1");
    let res;
    try { res = await net(u.href, { headers: { authorization: auth, accept: "application/json" } }); } catch (e) { throw reach(u.hostname, e); }
    if (res.status === 403) throw new ApiError("auth", "SimpleFIN refused the access (it was revoked, or the subscription ended). Connect again with a new token.");
    if (res.status === 402) throw new ApiError("permission", "SimpleFIN says payment is required: check your Bridge subscription.");
    if (res.status === 429) throw new ApiError("rate", "SimpleFIN asked to slow down", { retryAfter: Number(res.headers.get("retry-after")) || 3600 });
    if (!res.ok) throw new ApiError(res.status >= 500 ? "transient" : "permanent", `SimpleFIN answered ${res.status}`);
    let body;
    try { body = await res.json(); } catch { throw new ApiError("transient", "SimpleFIN's answer wasn't readable. Trying again later."); }
    return { accounts: Array.isArray(body?.accounts) ? body.accounts : [], connections: Array.isArray(body?.connections) ? body.connections : [], errlist: Array.isArray(body?.errlist) ? body.errlist : (body?.errors || []).map((m) => ({ code: "gen.", msg: String(m) })) };
  }
  return { claim, accounts };
}

/** Error text from the server is shown to you, so it's cleaned first (the protocol asks for this). */
export const cleanMsg = (s) => String(s || "").replace(/<[^>]*>?/g, "").replace(/[<>]/g, "").replace(/https?:\/\/\S+/g, "[link]").replace(/\s+/g, " ").trim().slice(0, 200);

const dayOf = (unix, tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(unix * 1000));
export function guessType(name = "", org = "") {
  const s = `${name} ${org}`.toLowerCase();
  if (/credit|card|visa|mastercard|amex|sapphire|freedom/.test(s)) return "credit";
  if (/loan|mortgage|auto/.test(s)) return "loan";
  if (/401|ira|roth|403b|retire|pension/.test(s)) return "retirement";
  if (/brokerage|invest|individual|joint|crypto|coinbase|robinhood|vanguard|fidelity|schwab|etrade/.test(s)) return "investment";
  if (/saving/.test(s)) return "savings";
  return "checking";
}
export const sfAccountId = (connId, acctId) => `ac_sf${h(`${connId}|${acctId}`, 10)}`;
export const sfTxnId = (connId, acctId, txId) => `tx_sf${h(`${connId}|${acctId}|${txId}`, 14)}`;

/**
 * The sync adapter (service "finance"). options: { map: { [sfAccountId]: "new" | <your account id> | "skip" }, since: "YYYY-MM-DD" }
 * cp: { found: [...discovered accounts], last: unix seconds of the last full read }
 */
export function createFinanceSync({ store, tz = async () => "UTC", categorize = null }) {
  async function sync({ conn, call, cp, save, options = {}, now = () => Date.now() }) {
    const zone = (await tz()) || "UTC";
    const map = options.map || {};
    const nowS = Math.floor(now() / 1000);
    const mapped = Object.entries(map).filter(([, v]) => v && v !== "skip");
    // the first look, and any time nothing is mapped: balances only, to list what's there
    const since = options.since ? Math.floor(Date.parse(`${options.since}T00:00:00Z`) / 1000) : null;
    const start = !mapped.length || since == null ? null : Math.max(since, (cp.last || since) - 5 * DAY, nowS - 90 * DAY); // overlap a few days: late postings
    const set = await call(start == null ? { balancesOnly: true } : { start, pending: false });
    const orgs = new Map(set.connections.map((c) => [c.conn_id, c.name]));
    // a custom currency (points, miles: the protocol gives a URL instead of a code) is listed but never counted as money
    cp.found = set.accounts.slice(0, 60).map((a) => ({ id: String(a.id).slice(0, 120), name: String(a.name || "Account").slice(0, 120), org: String(orgs.get(a.conn_id) || a.org?.name || "").slice(0, 120), currency: /^[A-Z]{3}$/.test(a.currency) ? a.currency : "custom", custom: !/^[A-Z]{3}$/.test(a.currency) || undefined, balance: Number(a.balance), date: a["balance-date"] ? dayOf(a["balance-date"], zone) : null }));
    cp.errors = set.errlist.slice(0, 10).map((e) => ({ code: String(e.code || "gen.").slice(0, 30), msg: cleanMsg(e.msg) }));
    let fetched = 0, changed = 0;
    const accounts = await store.listItems("account");
    const txns = start == null ? [] : await store.listItems("txn");
    const have = new Set(txns.map((t) => t.id));
    const hashes = new Set(txns.map((t) => `${t.accountId}|${t.hash || txnHash(t)}`));
    for (const a of set.accounts) {
      const ext = `sf:${conn.id}|${a.id}`;
      const choice = map[a.id];
      if (!choice || choice === "skip") continue;
      if (!/^[A-Z]{3}$/.test(a.currency || "")) continue; // points or miles: not money
      // where it goes: a new Ash HQ account (made once), or one of yours
      let acc = choice === "new" ? accounts.find((x) => x.extId === ext) : accounts.find((x) => x.id === choice);
      if (!acc && choice === "new") {
        const found = cp.found.find((f) => f.id === String(a.id).slice(0, 120));
        acc = cleanRecord("account", { id: sfAccountId(conn.id, a.id), name: `${found.org ? `${found.org} · ` : ""}${found.name}`.slice(0, 120), institution: found.org, type: guessType(found.name, found.org), currency: found.currency, extId: ext, balances: [] });
        accounts.push(acc);
      }
      if (!acc) continue;
      // the balance, as of the date the bank gave (a fact; one per day)
      const bal = Number(a.balance);
      if (Number.isFinite(bal) && a["balance-date"]) {
        const date = dayOf(a["balance-date"], zone);
        const amount = ["credit", "loan", "liability"].includes(acc.type) ? Math.abs(bal) : bal;
        const rest = (acc.balances || []).filter((b) => !(b.date === date && b.source === "connected"));
        if (!(acc.balances || []).some((b) => b.date === date && b.source === "connected" && b.amount === amount)) {
          acc = cleanRecord("account", { ...acc, extId: acc.extId || ext, balances: [...rest, { date, amount, source: "connected" }].sort((x, y) => (x.date < y.date ? -1 : 1)).slice(-2000) });
          await store.putItem("account", acc.id, acc); changed += 1;
        }
      }
      for (const t of a.transactions || []) {
        fetched += 1;
        if (t.pending) continue;
        const id = sfTxnId(conn.id, a.id, t.id);
        if (have.has(id)) continue; // yours now: never changed by a later sync
        const amount = Math.round(Number(t.amount) * 100) / 100;
        if (!Number.isFinite(amount) || !amount) continue;
        const date = dayOf(t.posted || t.transacted_at, zone);
        if (since && date < options.since) continue;
        const merchant = String(t.description || t.payee || "").slice(0, 200);
        let rec = { id, date, amount, merchant, kind: guessKind(merchant, amount), accountId: acc.id, importId: `sf:${conn.id}`, source: "connected" };
        rec.hash = txnHash(rec);
        if (hashes.has(`${acc.id}|${rec.hash}`)) continue; // already here from a CSV file
        if (categorize) rec = categorize(rec, txns) || rec;
        const clean = cleanRecord("txn", rec);
        if (!clean) continue;
        await store.putItem("txn", id, clean);
        have.add(id); hashes.add(`${acc.id}|${rec.hash}`); txns.push(clean); changed += 1;
      }
    }
    if (start != null) cp.last = nowS;
    await save(cp);
    return { fetched, changed, phase: start == null ? "waiting for your choices" : "incremental" };
  }
  return { sync };
}

/* ── the stand-in: an invented Bridge with made-up accounts, for trying it and for the tests ── */
export const FAKE_SIMPLEFIN_HOST = "fake-simplefin.invalid";
export function fakeSimplefinToken(name = "demo") { return Buffer.from(`https://${FAKE_SIMPLEFIN_HOST}/simplefin/claim/${name}`).toString("base64"); }
export function createFakeSimplefin({ now = Date.now() } = {}) {
  const claimed = new Set();
  const s = (daysAgo) => Math.floor(now / 1000) - daysAgo * DAY;
  const tx = (id, daysAgo, amount, description) => ({ id, posted: s(daysAgo), amount: amount.toFixed(2), description });
  const accounts = [
    { id: "ACT-chk", name: "Everyday Checking ...0042", conn_id: "CON-nb", currency: "USD", balance: "3240.18", "balance-date": s(0), transactions: [tx("t1", 1, -64.2, "GREENLEAF MARKET"), tx("t2", 3, 2450, "PAYROLL NORTHWIND"), tx("t3", 5, -1650, "RENT PAYMENT ONLINE"), tx("t4", 8, -12.99, "STREAMBOX SUBSCRIPTION"), tx("t5", 40, -58.1, "GREENLEAF MARKET"), tx("t6", 70, -12.99, "STREAMBOX SUBSCRIPTION")] },
    { id: "ACT-card", name: "Rewards Card ...7781", conn_id: "CON-nb", currency: "USD", balance: "-412.55", "balance-date": s(0), transactions: [tx("c1", 2, -38.5, "CORNER BISTRO"), tx("c2", 6, -129, "SHOPWELL ONLINE"), tx("c3", 9, 500, "PAYMENT THANK YOU")] },
    { id: "ACT-brk", name: "Brokerage ...9910", conn_id: "CON-ib", currency: "USD", balance: "48210.77", "balance-date": s(1), transactions: [] },
    { id: "ACT-miles", name: "SkyBridge Miles", conn_id: "CON-nb", currency: "https://fake-simplefin.invalid/currencies/miles", balance: "48200", "balance-date": s(2), transactions: [] },
    { id: "ACT-pending", name: "Savings ...3301", conn_id: "CON-nb", currency: "USD", balance: "12000.00", "balance-date": s(0), transactions: [{ ...tx("p1", 0, -20, "PENDING THING"), pending: true }] },
  ];
  const connections = [{ conn_id: "CON-nb", name: "North Bank (invented)", org_id: "ORG-nb", sfin_url: `https://${FAKE_SIMPLEFIN_HOST}` }, { conn_id: "CON-ib", name: "Index Brokerage (invented)", org_id: "ORG-ib", sfin_url: `https://${FAKE_SIMPLEFIN_HOST}` }];
  const calls = [];
  let fail = null;
  async function fakeFetch(href, init = {}) {
    const u = new URL(href);
    calls.push({ path: u.pathname, query: Object.fromEntries(u.searchParams), auth: init.headers?.authorization || null });
    const resp = (status, body, type = "application/json") => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": type } });
    if (fail) { const f = fail; fail = null; return resp(f, { errlist: [] }); }
    const m = u.pathname.match(/^\/simplefin\/claim\/(\w+)$/);
    if (m && init.method === "POST") {
      if (claimed.has(m[1])) return resp(403, "Forbidden", "text/plain");
      claimed.add(m[1]);
      return resp(200, `https://user-${m[1]}:secret-${m[1]}@${FAKE_SIMPLEFIN_HOST}/simplefin`, "text/plain"); // release-scan: synthetic (the test double's invented address)
    }
    if (u.pathname === "/simplefin/accounts") {
      if (!String(init.headers?.authorization || "").startsWith("Basic ")) return resp(403, { errlist: [{ code: "gen.auth", msg: "No credentials provided" }] });
      const start = Number(u.searchParams.get("start-date")) || 0;
      const only = u.searchParams.get("balances-only") === "1";
      return resp(200, { errlist: [{ code: "act.missingdata", msg: "Incomplete transaction listing for <b>Savings</b>. Try again later. https://example.invalid/x", account_id: "ACT-pending" }], connections, accounts: accounts.map((a) => ({ ...a, transactions: only ? undefined : a.transactions.filter((t) => t.posted >= start) })) });
    }
    return resp(404, { errlist: [] });
  }
  return { fetch: fakeFetch, calls, failNext: (status) => { fail = status; }, addTxn: (acct, t) => accounts.find((a) => a.id === acct).transactions.push(t), accounts };
}
