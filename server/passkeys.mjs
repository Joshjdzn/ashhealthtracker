/* Passkeys (WebAuthn): Face ID, Touch ID, Windows Hello, Android, security
   keys and password managers that store passkeys.

   The checks are done by SimpleWebAuthn (@simplewebauthn/server, pinned),
   a maintained implementation of the W3C WebAuthn spec, not by hand:
     - every ceremony has a fresh random challenge, kept on the server for
       three minutes and usable once (taken out of the list before it's
       checked, so a replayed answer finds nothing);
     - the answer must come from this site's own address (origin) and name
       (relying party ID);
     - user verification is required: the device checked a fingerprint,
       face or PIN, not just a tap;
     - the signature counter must move forward when the authenticator keeps
       one, which catches a cloned key.
   A passkey with user verification is two factors in one (the device, plus
   the face or PIN that unlocks it), so it can be the whole sign-in or the
   second step after a password, and it never weakens two-step sign-in.

   Only public keys are stored (in the sealed security settings). The
   library is loaded on first use, so a problem with it can never stop the
   site from starting: passwords and authenticator codes keep working. */

let lib = null;
const sw = async () => (lib ||= await import("@simplewebauthn/server"));
const TTL = 3 * 60_000;

export class PasskeyError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

/** The challenge inside a browser's answer (clientDataJSON is base64url JSON). */
export function challengeOf(response) {
  try { return JSON.parse(Buffer.from(String(response?.response?.clientDataJSON || ""), "base64url").toString("utf8")).challenge || null; } catch { return null; }
}

/**
 * `rpFor(req)` → { rpID, origin }: from the site's configured public address when there is one
 * (production), otherwise from the request (local use, where the browser is the only judge anyway).
 */
export function createPasskeys({ core, rpFor, now = () => Date.now() }) {
  const ceremonies = new Map(); // challenge → { purpose, bind, exp }
  const keep = (challenge, purpose, bind) => {
    for (const [k, c] of ceremonies) if (c.exp < now()) ceremonies.delete(k);
    if (ceremonies.size > 100) ceremonies.delete(ceremonies.keys().next().value);
    ceremonies.set(challenge, { purpose, bind: bind || "", exp: now() + TTL });
  };
  /** Single use: removed before anything is checked. */
  const take = (challenge, purpose, bind) => {
    const c = challenge && ceremonies.get(challenge);
    if (challenge) ceremonies.delete(challenge);
    if (!c || c.exp < now()) throw new PasskeyError("That passkey request expired. Try again.", 410);
    if (c.purpose !== purpose || c.bind !== (bind || "")) throw new PasskeyError("That passkey answer doesn't belong to this request.", 400);
    return c;
  };

  async function registerOptions({ req, bind }) {
    const { generateRegistrationOptions } = await sw();
    const { rpID } = rpFor(req);
    const opts = await generateRegistrationOptions({
      rpName: "Ash HQ", rpID, userName: "Ash HQ", userDisplayName: "Ash HQ",
      userID: Buffer.from(await core.webauthnUser(), "base64url"),
      attestationType: "none", timeout: 120_000,
      excludeCredentials: core.passkeys().map((p) => ({ id: p.id, transports: p.transports || undefined })),
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      supportedAlgorithmIDs: [-7, -8, -257],
    });
    keep(opts.challenge, "register", bind);
    return opts;
  }

  async function registerVerify({ req, bind, response, name }) {
    const { verifyRegistrationResponse } = await sw();
    const challenge = challengeOf(response);
    take(challenge, "register", bind);
    const { rpID, origin } = rpFor(req);
    let v;
    try {
      v = await verifyRegistrationResponse({ response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
    } catch (e) { throw new PasskeyError(`That passkey couldn't be added (${String(e.message || e).slice(0, 120)}).`); }
    if (!v.verified) throw new PasskeyError("That passkey couldn't be verified.");
    const info = v.registrationInfo;
    if (core.passkeys().some((p) => p.id === info.credential.id)) throw new PasskeyError("That passkey is already registered.", 409);
    const pk = {
      id: info.credential.id, publicKey: Buffer.from(info.credential.publicKey).toString("base64url"), counter: info.credential.counter || 0,
      transports: (info.credential.transports || response?.response?.transports || []).filter((t) => typeof t === "string").slice(0, 6),
      name: cleanName(name) || defaultName(req), createdAt: new Date(now()).toISOString(), lastUsedAt: null,
      deviceType: info.credentialDeviceType, backedUp: !!info.credentialBackedUp, aaguid: info.aaguid || null,
    };
    await core.addPasskey(pk);
    return pk;
  }

  /** purpose: "login" (no password first), "step" (after the password), "reauth" (confirming it's you). */
  async function authOptions({ req, purpose, bind }) {
    const { generateAuthenticationOptions } = await sw();
    const { rpID } = rpFor(req);
    const list = core.passkeys();
    if (!list.length) throw new PasskeyError("No passkeys are set up yet.", 409);
    // signing in from scratch doesn't list the passkeys (the device offers its own); afterwards it helps the browser pick
    const opts = await generateAuthenticationOptions({ rpID, userVerification: "required", timeout: 120_000, allowCredentials: purpose === "login" ? [] : list.map((p) => ({ id: p.id, transports: p.transports || undefined })) });
    keep(opts.challenge, purpose, bind);
    return opts;
  }

  async function authVerify({ req, purpose, bind, response }) {
    const { verifyAuthenticationResponse } = await sw();
    const challenge = challengeOf(response);
    take(challenge, purpose, bind);
    const pk = core.passkeys().find((p) => p.id === response?.id);
    if (!pk) throw new PasskeyError("That passkey isn't registered here (it may have been removed).", 401);
    const user = core.sec?.webauthnUser;
    if (response?.response?.userHandle && user && response.response.userHandle !== user) throw new PasskeyError("That passkey belongs to another account.", 401);
    const { rpID, origin } = rpFor(req);
    let v;
    try {
      v = await verifyAuthenticationResponse({ response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true, credential: { id: pk.id, publicKey: Buffer.from(pk.publicKey, "base64url"), counter: pk.counter || 0, transports: pk.transports || undefined } });
    } catch (e) { throw new PasskeyError(/counter/i.test(String(e.message)) ? "That passkey's counter went backwards, so it was refused (a copied key?)." : "That passkey couldn't be verified.", 401); }
    if (!v.verified) throw new PasskeyError("That passkey couldn't be verified.", 401);
    await core.updatePasskey(pk.id, { counter: v.authenticationInfo.newCounter, lastUsedAt: new Date(now()).toISOString(), backedUp: !!v.authenticationInfo.credentialBackedUp });
    return pk;
  }

  return { registerOptions, registerVerify, authOptions, authVerify, pending: () => ceremonies.size };
}

const cleanName = (n) => String(n ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 40);
function defaultName(req) {
  const ua = String(req?.headers?.["user-agent"] || "");
  return /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Android/.test(ua) ? "Android phone" : /Windows/.test(ua) ? "Windows PC" : "Passkey";
}
