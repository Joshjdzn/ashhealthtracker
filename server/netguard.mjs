/* Requests to addresses someone else supplied (a calendar's ICS link, a
   SimpleFIN setup token and the access address its server returns), guarded
   so they can only ever reach the public internet:

   - https only, port 443 only, no user:password in a link you paste
     (SimpleFIN's access address carries its own credentials: allowed there
     and sent as an Authorization header, never in the URL);
   - the host must be a public name or address. Every address a name
     resolves to is checked, and the check runs on the connection itself
     (the lookup Node uses to connect), so DNS can't answer "public" to the
     check and "private" to the connection;
   - IP literals are checked in every spelling the URL parser lets through:
     dotted, hex and decimal IPv4 (normalised by the parser), IPv4-mapped,
     -compatible and -translated IPv6, NAT64, 6to4 and Teredo;
   - redirects are refused unless the caller allows a few, and each hop is
     checked the same way;
   - a time limit and a size limit, and error messages that never repeat
     the address (it can be a credential).

   Nothing here logs an address. */

import { lookup as dnsLookup } from "node:dns";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { isolatedNow, ISOLATED_MESSAGE } from "./isolation.mjs";

/** An IPv6 address as eight 16-bit numbers (null if it isn't one). */
function v6Groups(ip) {
  let x = String(ip).toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const tail = x.match(/(\d+\.\d+\.\d+\.\d+)$/); // a dotted IPv4 tail: two more groups
  if (tail) {
    const p = tail[1].split(".").map(Number);
    if (p.some((n) => n > 255)) return null;
    x = `${x.slice(0, -tail[1].length)}${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}`;
  }
  const halves = x.split("::");
  if (halves.length > 2) return null;
  const a = halves[0] ? halves[0].split(":") : [];
  const b = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - a.length - b.length : 0;
  const all = [...a, ...Array(Math.max(0, fill)).fill("0"), ...b];
  if (all.length !== 8 || all.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return all.map((g) => parseInt(g, 16));
}
const v4FromGroups = (hi, lo) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

/** True for any address that isn't on the public internet (loopback, private, link-local, CGNAT, multicast, reserved, documentation…). */
export function isPrivateIp(ip) {
  const v = isIP(String(ip).replace(/^\[|\]$/g, ""));
  if (v === 4) {
    const [a, b, c] = String(ip).split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 192 && b === 88 && c === 99) || (a === 198 && (b === 18 || b === 19))
      || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113) || a >= 224;
  }
  if (v === 6) {
    const g = v6Groups(ip);
    if (!g) return true;
    const zero = (from, to) => g.slice(from, to).every((n) => n === 0);
    if (zero(0, 8) || (zero(0, 7) && g[7] === 1)) return true; // :: and ::1
    if (zero(0, 5) && g[5] === 0xffff) return isPrivateIp(v4FromGroups(g[6], g[7])); // ::ffff:a.b.c.d (mapped)
    if (zero(0, 4) && g[4] === 0xffff && g[5] === 0) return isPrivateIp(v4FromGroups(g[6], g[7])); // ::ffff:0:a.b.c.d (translated)
    if (zero(0, 6)) return true; // ::a.b.c.d (compatible, deprecated): never a real public host
    if (g[0] === 0x64 && g[1] === 0xff9b) return true; // NAT64
    if (g[0] === 0x2002) return true; // 6to4 carries an IPv4 address inside
    if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo
    if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentation
    if (g[0] === 0x100 && zero(1, 4)) return true; // discard
    if ((g[0] & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
    if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true; // link-local, site-local
    if ((g[0] & 0xff00) === 0xff00) return true; // multicast
    return false;
  }
  return true; // not an address at all: refuse
}

/**
 * A URL someone supplied, checked: a URL object, or an Error saying what's wrong (never repeating the address).
 * allowCredentials: a SimpleFIN access address carries user:password. allowHosts: exact names, or ".suffix" for a domain.
 */
export function checkPublicUrl(raw, { allowCredentials = false, allowHosts = null, maxLength = 2000 } = {}) {
  const s = String(raw || "").trim();
  if (!s || s.length > maxLength) return new Error("That address is missing or too long.");
  if (/[\s\x00-\x1f\x7f]/.test(s)) return new Error("That address has spaces or hidden characters in it.");
  let u;
  try { u = new URL(s); } catch { return new Error("That isn't a web address."); }
  if (u.protocol !== "https:") return new Error("Only https addresses are allowed.");
  if ((u.username || u.password) && !allowCredentials) return new Error("Addresses with a username or password in them aren't accepted.");
  if (u.port && u.port !== "443") return new Error("Only the standard https port is allowed.");
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || /\.(localhost|local|internal|lan|home|corp|invalid|test|example)$/.test(host) || (!isIP(host) && !host.includes("."))) return new Error("That address points at a private network.");
  if (isIP(host) && isPrivateIp(host)) return new Error("That address points at a private network.");
  if (allowHosts && !allowHosts.some((h) => (h.startsWith(".") ? host.endsWith(h) && host.length > h.length : host === h))) return new Error("That address isn't one Ash HQ is set up to reach.");
  return u;
}

/** A lookup for the connection itself that refuses private answers. lookupImpl is node:dns lookup (tests pass their own). */
export function makeGuardedLookup(lookupImpl = dnsLookup) {
  return function guardedLookup(hostname, options, cb) {
    const opts = typeof options === "function" ? {} : options || {};
    const done = typeof options === "function" ? options : cb;
    lookupImpl(hostname, { ...opts, all: true }, (err, addrs) => {
      if (err) return done(err);
      const list = Array.isArray(addrs) ? addrs : [{ address: addrs, family: isIP(addrs) }];
      if (!list.length || list.some((a) => isPrivateIp(a.address))) return done(Object.assign(new Error("That address points at a private network."), { code: "EPRIVATE" }));
      if (opts.all) return done(null, list);
      return done(null, list[0].address, list[0].family);
    });
  };
}
export const guardedLookup = makeGuardedLookup();

/**
 * One guarded HTTPS request → { status, headers, body (Buffer) }. Rejects with a short, address-free Error.
 * redirects: how many to follow (0 = a redirect is an error). check: the URL check for every hop.
 */
export function safeRequest(url, { method = "GET", headers = {}, body = null, redirects = 0, maxBytes = 5_000_000, timeoutMs = 15_000, check = {}, lookupImpl, requestImpl = httpsRequest } = {}) {
  return new Promise((resolve, reject) => {
    if (isolatedNow()) return reject(Object.assign(new Error(ISOLATED_MESSAGE), { isolated: true }));
    const u = checkPublicUrl(url, check);
    if (u instanceof Error) return reject(u);
    const target = new URL(u.toString());
    target.username = ""; target.password = ""; // credentials go in a header (the caller's), never on the wire as part of the URL
    const lookup = lookupImpl ? makeGuardedLookup(lookupImpl) : guardedLookup;
    let req;
    try {
      req = requestImpl(target, { method, lookup, headers: { "user-agent": "AshHQ/1 (read-only)", ...headers, ...(body != null ? { "content-length": Buffer.byteLength(body) } : {}) }, timeout: timeoutMs }, (res) => {
        const code = res.statusCode || 0;
        if (code >= 300 && code < 400) {
          res.resume();
          if (redirects <= 0 || !res.headers.location) return reject(Object.assign(new Error("The server tried to send Ash HQ somewhere else, and redirects aren't followed here."), { status: code, code: "EREDIRECT" }));
          let next;
          try { next = new URL(res.headers.location, target).toString(); } catch { return reject(new Error("The server redirected somewhere unreadable.")); }
          return safeRequest(next, { method: method === "POST" ? "GET" : method, headers, redirects: redirects - 1, maxBytes, timeoutMs, check: { ...check, allowCredentials: false }, lookupImpl, requestImpl }).then(resolve, reject);
        }
        let size = 0;
        const chunks = [];
        res.on("data", (c) => {
          size += c.length;
          if (size > maxBytes) { req.destroy(); reject(Object.assign(new Error("The answer was larger than Ash HQ accepts."), { code: "ETOOBIG" })); return; }
          chunks.push(c);
        });
        res.on("end", () => resolve({ status: code, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on("error", () => reject(new Error("The connection dropped while reading the answer.")));
      });
    } catch { return reject(new Error("Couldn't start the request.")); }
    req.on("timeout", () => { req.destroy(); reject(Object.assign(new Error("The server took too long to answer."), { code: "ETIMEOUT" })); });
    req.on("error", (e) => reject(Object.assign(new Error(e.code === "EPRIVATE" ? e.message : e.code === "ENOTFOUND" ? "That address couldn't be found." : "Couldn't reach the server."), { code: e.code || "ENET" })));
    if (body != null) req.write(body);
    req.end();
  });
}

/** safeRequest with a fetch-like answer ({ ok, status, headers.get, text(), json() }), for code written against fetch. */
export function guardedFetch(defaults = {}) {
  return async (url, init = {}) => {
    const r = await safeRequest(url, { ...defaults, method: init.method || "GET", headers: init.headers || {}, body: init.body ?? null });
    const text = r.body.toString("utf8");
    return {
      ok: r.status >= 200 && r.status < 300, status: r.status,
      headers: { get: (k) => { const v = r.headers[String(k).toLowerCase()]; return Array.isArray(v) ? v[0] : v ?? null; } },
      text: async () => text, json: async () => JSON.parse(text),
    };
  };
}
