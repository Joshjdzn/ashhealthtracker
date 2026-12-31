/* Authenticator codes (TOTP, RFC 6238) and recovery codes.

   TOTP is the standard every authenticator app and password manager speaks:
   HMAC-SHA1 over the number of 30-second steps since 1970, cut to 6 digits
   (RFC 4226's dynamic truncation). This is the published algorithm, built on
   Node's own HMAC; nothing here is a homemade cipher. SHA-1 is what
   authenticator apps support everywhere, and inside HMAC it isn't weakened by
   SHA-1's collision problems.

     - The secret is 20 random bytes (160 bits, RFC 4226's recommendation),
       shown once as base32 and a QR code, then kept sealed by the vault.
     - A code is accepted for its own 30 seconds and one step either side
       (clock drift), compared in constant time.
     - Replay: the step a code was accepted for is remembered, and a code for
       that step or an earlier one is refused, so an overheard code can't be
       used again.

   Recovery codes: ten, each 10 characters from a 31-letter alphabet with no
   look-alikes (about 50 bits each), made by the system's random generator,
   shown once and stored only as scrypt hashes. Each works once. */

import { createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";

export const STEP = 30, DIGITS = 6, DRIFT = 1;
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32(buf) {
  let bits = 0, val = 0, out = "";
  for (const b of buf) {
    val = (val << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
export function unbase32(s) {
  const clean = String(s || "").toUpperCase().replace(/[\s=-]/g, "");
  if (!/^[A-Z2-7]*$/.test(clean)) throw new Error("Not base32");
  let bits = 0, val = 0;
  const out = [];
  for (const ch of clean) {
    val = (val << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** The code for one time step (RFC 4226 HOTP with the step as the counter). */
export function hotp(secret, counter, { digits = DIGITS, algorithm = "sha1" } = {}) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac(algorithm, secret).update(msg).digest();
  const off = mac[mac.length - 1] & 0x0f;
  const bin = ((mac[off] & 0x7f) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
}
export const stepAt = (ms) => Math.floor(ms / 1000 / STEP);
export const totp = (secret, ms = Date.now(), o = {}) => hotp(secret, stepAt(ms), o);

/**
 * Check a code. → the step it matched (to remember for replay protection), or null.
 * `after`: the last step already used; only later steps count.
 */
export function verifyTotp(secret, code, { now = Date.now(), after = -1, drift = DRIFT } = {}) {
  const given = String(code ?? "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(given)) return null;
  const at = stepAt(now);
  let hit = null;
  // every candidate is computed and compared, so the time taken doesn't say which matched
  for (let d = -drift; d <= drift; d++) {
    const s = at + d;
    const ok = timingSafeEqual(Buffer.from(hotp(secret, s)), Buffer.from(given));
    if (ok && s > after && hit === null) hit = s;
  }
  return hit;
}

export const newTotpSecret = () => randomBytes(20);

/** The address an authenticator app reads from the QR code. No personal details: the site's name and host. */
export function otpauthUri(secret, { issuer = "Ash HQ", account = "Ash HQ" } = {}) {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${base32(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP}`;
}
/** The secret for typing in by hand: groups of four. */
export const groupKey = (secret) => base32(secret).replace(/(.{4})/g, "$1 ").trim();

/* ── recovery codes ── */

const RC_ALPHA = "abcdefghjkmnpqrstuvwxyz23456789"; // no i, l, o, 0, 1
export const RC_COUNT = 10;
const RC_SCRYPT = { N: 16384, r: 8, p: 1 };

export function newRecoveryCodes(n = RC_COUNT) {
  const out = [];
  while (out.length < n) {
    let s = "";
    for (let i = 0; i < 10; i++) s += RC_ALPHA[randomInt(RC_ALPHA.length)];
    const code = `${s.slice(0, 5)}-${s.slice(5)}`;
    if (!out.includes(code)) out.push(code);
  }
  return out;
}
/** What a typed recovery code is compared as: lowercase letters and digits, no spaces or dashes. */
export const normRecovery = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
export const looksLikeRecovery = (s) => normRecovery(s).length === 10 && /^[a-z2-9]+$/.test(normRecovery(s));

export function hashRecovery(code) {
  const salt = randomBytes(16);
  const hash = scryptSync(normRecovery(code), salt, 32, RC_SCRYPT);
  return { s: salt.toString("base64url"), h: hash.toString("base64url"), usedAt: null };
}
/** → the index of the unused code that matches, or -1. Every unused code is checked (no early exit). */
export function matchRecovery(list, code) {
  const given = normRecovery(code);
  if (given.length !== 10) return -1;
  let found = -1;
  (list || []).forEach((rc, i) => {
    if (!rc || rc.usedAt) return;
    const want = Buffer.from(rc.h, "base64url");
    const got = scryptSync(given, Buffer.from(rc.s, "base64url"), 32, RC_SCRYPT);
    if (want.length === got.length && timingSafeEqual(want, got) && found === -1) found = i;
  });
  return found;
}
