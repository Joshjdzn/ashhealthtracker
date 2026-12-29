/* The vault: application-level encryption for what must never sit in the
   database as plain text: provider tokens (Google, SimpleFIN), secret
   calendar addresses, uploaded documents, and synced email, drafts, the
   automation log and the Ask Ash log (sealext.mjs).

   AES-256-GCM with a key derived (HKDF-SHA256) from TOKEN_KEY when it's set
   on Railway, otherwise from the session secret. TOKEN_KEY is better: unless
   SESSION_SECRET is set as a variable, the session secret is kept in the
   database, and then a copy of the database holds both the lock and the key.
   The page says which one is in use (never the key itself).

   Sealed text looks like "v1.<base64url(iv | tag | ciphertext)>". Anything
   that isn't (an older plain value) is returned as it is by open(), so
   existing data keeps working and is sealed the next time it's written.

   Changing keys: adding TOKEN_KEY later doesn't lock anything out. What was
   sealed with the session-secret key still opens ("older"), and the
   migration (rekey.mjs) re-seals it with TOKEN_KEY. Losing or changing
   TOKEN_KEY itself can't be undone: what was sealed with it can't be opened
   by any other key. The canary (a small value sealed when the key was first
   used) is how the server notices, so it can say so instead of failing
   quietly.

   Search over sealed text uses a keyed index (indexToken): each word, and
   the start of each word, becomes an HMAC of it. The database holds tokens,
   not words. */

import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

export function createVault({ tokenKey = "", secret = "", secretSource = "database" } = {}) {
  const material = tokenKey || secret;
  if (!material) throw new Error("The vault needs TOKEN_KEY or a session secret");
  const derive = (m, info = "vault v1") => Buffer.from(hkdfSync("sha256", Buffer.from(m), Buffer.from("ash-hq"), Buffer.from(info), 32));
  const key = derive(material);
  // Adding TOKEN_KEY later must not lock anything out: what was sealed with the session-secret key can
  // still be opened (and is re-sealed with TOKEN_KEY by the migration). New seals use TOKEN_KEY.
  const older = tokenKey && secret && secret !== tokenKey ? derive(secret) : null;
  const source = tokenKey ? "TOKEN_KEY" : "session secret";
  // where the key comes from, for the status page: a variable on Railway, or a value kept in the database
  const keyOutsideDb = !!tokenKey || secretSource === "env";
  const idOf = (k) => createHmac("sha256", k).update("ash key id").digest("hex").slice(0, 10); // names a key without revealing it
  const keyId = idOf(key), olderId = older ? idOf(older) : null;
  const indexKey = derive(material, "search index v1");

  function sealBytes(buf) {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", key, iv);
    const ct = Buffer.concat([c.update(buf), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), ct]);
  }
  function openWith(k, b) {
    const d = createDecipheriv("aes-256-gcm", k, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]);
  }
  /** Bytes → { bytes, older }: older is true when only the previous (session-secret) key opened it. */
  function openBytesInfo(buf) {
    const b = Buffer.from(buf);
    try { return { bytes: openWith(key, b), older: false }; } catch (e) { if (!older) throw e; return { bytes: openWith(older, b), older: true }; }
  }
  const openBytes = (buf) => openBytesInfo(buf).bytes;
  const seal = (value) => `v1.${sealBytes(Buffer.from(JSON.stringify(value))).toString("base64url")}`;
  /** → { value, older, sealed } */
  function openInfo(text) {
    if (typeof text !== "string" || !text.startsWith("v1.")) return { value: text ?? null, older: false, sealed: false };
    const r = openBytesInfo(Buffer.from(text.slice(3), "base64url"));
    return { value: JSON.parse(r.bytes.toString("utf8")), older: r.older, sealed: true };
  }
  const open = (text) => openInfo(text).value;
  const isSealed = (text) => typeof text === "string" && text.startsWith("v1.");
  /** A search token for a word (or a word's start): an HMAC with the index key, 48 bits as hex. */
  const indexToken = (s) => createHmac("sha256", indexKey).update(s).digest("hex").slice(0, 12);

  /* The canary: sealed once with the key in use. On start, if it won't open, the key changed. */
  async function checkCanary(store) {
    const v = (await store.getMeta("vault")) || null;
    if (!v?.canary) {
      await store.setMeta("vault", { canary: seal({ ok: "ash-canary" }), keyId, source, since: new Date().toISOString() });
      return { state: "new", keyId };
    }
    try {
      const r = openInfo(v.canary);
      if (r.value?.ok !== "ash-canary") throw new Error("canary");
      if (r.older) return { state: "older", keyId, since: v.since }; // TOKEN_KEY was added: the migration re-seals
      if (v.keyId !== keyId) await store.setMeta("vault", { ...v, keyId, source });
      return { state: "ok", keyId, since: v.since };
    } catch {
      return { state: "changed", keyId, previous: v.keyId || null, since: v.since };
    }
  }
  /** Start over with the key in use (after a lost key): a new canary. What the old key sealed stays unreadable. */
  async function resetCanary(store) {
    await store.setMeta("vault", { canary: seal({ ok: "ash-canary" }), keyId, source, since: new Date().toISOString(), reset: new Date().toISOString() });
  }
  return { seal, open, openInfo, sealBytes, openBytes, openBytesInfo, isSealed, indexToken, checkCanary, resetCanary, source, keyId, olderId, keyOutsideDb, hasOlder: !!older };
}
