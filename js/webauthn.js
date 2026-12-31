/* Passkeys in the browser: turns the server's JSON options into what
   navigator.credentials expects (binary fields as ArrayBuffers) and the
   device's answer back into JSON. No checking happens here: the server
   verifies everything (server/passkeys.mjs). Used by the sign-in page
   (js/login.js) and by Privacy & security. */

const toBuf = (s) => {
  const b = String(s).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b + "===".slice((b.length + 3) % 4));
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
};
const toB64u = (buf) => {
  const u = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export const passkeysSupported = () => !!(globalThis.PublicKeyCredential && navigator.credentials?.create);

/** Register: the server's creation options → the new credential, as JSON for the server. */
export async function createPasskey(o) {
  const cred = await navigator.credentials.create({
    publicKey: { ...o, challenge: toBuf(o.challenge), user: { ...o.user, id: toBuf(o.user.id) }, excludeCredentials: (o.excludeCredentials || []).map((c) => ({ ...c, id: toBuf(c.id) })) },
  });
  const r = cred.response;
  return {
    id: cred.id, rawId: toB64u(cred.rawId), type: cred.type,
    response: { clientDataJSON: toB64u(r.clientDataJSON), attestationObject: toB64u(r.attestationObject), transports: typeof r.getTransports === "function" ? r.getTransports() : [] },
    clientExtensionResults: cred.getClientExtensionResults?.() || {}, authenticatorAttachment: cred.authenticatorAttachment || undefined,
  };
}

/** Sign in or confirm: the server's request options → the signed answer, as JSON for the server. */
export async function usePasskey(o) {
  const cred = await navigator.credentials.get({
    publicKey: { ...o, challenge: toBuf(o.challenge), allowCredentials: (o.allowCredentials || []).map((c) => ({ ...c, id: toBuf(c.id) })) },
  });
  const r = cred.response;
  return {
    id: cred.id, rawId: toB64u(cred.rawId), type: cred.type,
    response: { clientDataJSON: toB64u(r.clientDataJSON), authenticatorData: toB64u(r.authenticatorData), signature: toB64u(r.signature), userHandle: r.userHandle ? toB64u(r.userHandle) : undefined },
    clientExtensionResults: cred.getClientExtensionResults?.() || {}, authenticatorAttachment: cred.authenticatorAttachment || undefined,
  };
}

/** A plain sentence for what went wrong on the device side. */
export function passkeyErrorText(e) {
  if (e?.name === "NotAllowedError") return "The passkey request was cancelled or timed out.";
  if (e?.name === "InvalidStateError") return "This device already has a passkey for Ash HQ.";
  if (e?.name === "SecurityError") return "Passkeys only work on the site's own address (https).";
  return e?.message || "The passkey didn't work.";
}
