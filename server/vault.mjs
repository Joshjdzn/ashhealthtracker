/* The vault: encrypts what must never sit in the database as plain text —
   provider tokens (Google, …), secret calendar addresses, uploaded documents.

   AES-256-GCM with a key derived (HKDF-SHA256) from TOKEN_KEY when it's set
   on Railway, otherwise from the session secret. TOKEN_KEY is better: the
   session secret may itself be kept in the database, and then a copy of the
   database holds both the lock and the key. The Automation Center says which
   one is in use, never the key.

   Sealed text looks like "v1.<base64url(iv | tag | ciphertext)>". Anything
   that isn't (an older plain value) is returned as it is by open(), so
   existing data keeps working and is sealed the next time it's written. */

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

export function createVault({ tokenKey = "", secret = "" } = {}) {
  const material = tokenKey || secret;
  if (!material) throw new Error("The vault needs TOKEN_KEY or a session secret");
  const key = Buffer.from(hkdfSync("sha256", Buffer.from(material), Buffer.from("ash-hq"), Buffer.from("vault v1"), 32));
  const source = tokenKey ? "TOKEN_KEY" : "session secret";

  function sealBytes(buf) {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", key, iv);
    const ct = Buffer.concat([c.update(buf), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), ct]);
  }
  function openBytes(buf) {
    const b = Buffer.from(buf);
    const d = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]);
  }
  const seal = (value) => `v1.${sealBytes(Buffer.from(JSON.stringify(value))).toString("base64url")}`;
  function open(text) {
    if (typeof text !== "string" || !text.startsWith("v1.")) return text ?? null; // not sealed (older data)
    return JSON.parse(openBytes(Buffer.from(text.slice(3), "base64url")).toString("utf8"));
  }
  const isSealed = (text) => typeof text === "string" && text.startsWith("v1.");
  return { seal, open, sealBytes, openBytes, isSealed, source };
}
