/* A software passkey for tests: makes WebAuthn registration and sign-in
   answers the way a real authenticator does (ES256 key, "none" attestation,
   authenticator data, a DER signature over authData + hash(clientData)), so
   the server's real checks (SimpleWebAuthn) run end to end without a
   browser. Knobs let a test break one thing at a time: the origin, user
   verification, the counter, the challenge. */
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";

const sha = (b) => createHash("sha256").update(b).digest();
const b64u = (b) => Buffer.from(b).toString("base64url");

/* the little CBOR the attestation object and COSE key need: ints, bytes, text, maps (entries in order) */
function head(major, n) {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  if (n < 65536) { const b = Buffer.alloc(3); b[0] = (major << 5) | 25; b.writeUInt16BE(n, 1); return b; }
  const b = Buffer.alloc(5); b[0] = (major << 5) | 26; b.writeUInt32BE(n, 1); return b;
}
export function cbor(v) {
  if (typeof v === "number") return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return Buffer.concat([head(2, v.length), Buffer.from(v)]);
  if (typeof v === "string") { const t = Buffer.from(v, "utf8"); return Buffer.concat([head(3, t.length), t]); }
  if (v instanceof Map) return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])]);
  if (v && typeof v === "object") return cbor(new Map(Object.entries(v)));
  throw new Error(`cbor: ${typeof v}`);
}

export function softAuthenticator() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const credId = randomBytes(16);
  const cose = cbor(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")], [-3, Buffer.from(jwk.y, "base64url")]]));
  let counter = 0, userHandle = null;

  const authData = ({ rpID, uv, attested, count }) => {
    const flags = 0x01 | (uv ? 0x04 : 0) | (attested ? 0x40 : 0);
    const c = Buffer.alloc(4); c.writeUInt32BE(count >>> 0);
    const parts = [sha(Buffer.from(rpID)), Buffer.from([flags]), c];
    if (attested) { const len = Buffer.alloc(2); len.writeUInt16BE(credId.length); parts.push(Buffer.alloc(16), len, credId, cose); }
    return Buffer.concat(parts);
  };

  return {
    id: b64u(credId),
    /** options: the server's registration options. */
    create(options, { origin, rpID = options.rp.id, uv = true } = {}) {
      userHandle = options.user.id;
      const clientData = Buffer.from(JSON.stringify({ type: "webauthn.create", challenge: options.challenge, origin, crossOrigin: false }));
      const att = cbor({ fmt: "none", attStmt: new Map(), authData: authData({ rpID, uv, attested: true, count: 0 }) });
      return { id: b64u(credId), rawId: b64u(credId), type: "public-key", response: { clientDataJSON: b64u(clientData), attestationObject: b64u(att), transports: ["internal", "hybrid"] }, clientExtensionResults: {}, authenticatorAttachment: "platform" };
    },
    /** options: the server's request options. `count` overrides the counter (to test a cloned key). */
    get(options, { origin, rpID = options.rpId, uv = true, count, challenge = options.challenge } = {}) {
      counter = count ?? counter + 1;
      const ad = authData({ rpID, uv, attested: false, count: counter });
      const clientData = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin, crossOrigin: false }));
      const sig = sign("sha256", Buffer.concat([ad, sha(clientData)]), privateKey); // DER, as WebAuthn uses for ES256
      return { id: b64u(credId), rawId: b64u(credId), type: "public-key", response: { clientDataJSON: b64u(clientData), authenticatorData: b64u(ad), signature: b64u(sig), userHandle: userHandle || undefined }, clientExtensionResults: {}, authenticatorAttachment: "platform" };
    },
  };
}
