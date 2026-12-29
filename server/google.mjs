/* Google: OAuth for a web server app, and a small API caller.

   The flow (Google's "OAuth 2.0 for Web Server Applications"):
   1. /api/connect/google/start sends you to Google's consent page with the
      permissions you picked, a single-use `state` tied to your session, and
      a PKCE challenge (S256).
   2. Google sends you back to /api/connect/google/callback with a code; the
      server checks the state, swaps the code (plus the PKCE verifier and the
      client secret) for tokens, and seals them in the vault.
   3. Access tokens last about an hour and are refreshed with the refresh
      token. A refresh that fails with invalid_grant means Google dropped the
      grant (revoked, password change, or 7 days in "Testing" mode): the
      connection says "Reconnect needed" and stops trying.

   Nothing here logs a token, a code or an email body. */

import { createHash, randomBytes } from "node:crypto";

export const GOOGLE_ENDPOINTS = {
  auth: "https://accounts.google.com/o/oauth2/v2/auth",
  token: "https://oauth2.googleapis.com/token",
  revoke: "https://oauth2.googleapis.com/revoke",
  userinfo: "https://openidconnect.googleapis.com/v1/userinfo",
  gmail: "https://gmail.googleapis.com/gmail/v1",
  calendar: "https://www.googleapis.com/calendar/v3",
};

/** The permissions Ash HQ can ask for, each separately. Identity scopes are always added. */
export const GOOGLE_PERMS = {
  "mail.read": { scope: "https://www.googleapis.com/auth/gmail.readonly", service: "mail", label: "Read your email", detail: "Messages, threads, labels and attachments. Nothing is changed or sent." },
  "mail.modify": { scope: "https://www.googleapis.com/auth/gmail.modify", service: "mail", label: "Organise your email", detail: "Archive, mark read or unread, star, apply labels and move to trash (never delete for good)." },
  "mail.send": { scope: "https://www.googleapis.com/auth/gmail.send", service: "mail", label: "Send email you write here", detail: "Only messages you write and press Send on; Ash HQ never sends on its own." },
  "cal.read": { scope: "https://www.googleapis.com/auth/calendar.readonly", service: "calendar", label: "See your calendars", detail: "Calendars, events, attendees and free/busy." },
  "cal.write": { scope: "https://www.googleapis.com/auth/calendar.events", service: "calendar", label: "Change your calendar events", detail: "Create, move and delete events and send invitations, each after you preview it." },
};
const IDENTITY = ["openid", "email", "profile"];

/** Which of our permissions a granted scope string covers. modify includes read; events includes read of events. */
export function permsFromScope(scope) {
  const got = new Set(String(scope || "").split(/\s+/));
  const out = Object.entries(GOOGLE_PERMS).filter(([, p]) => got.has(p.scope)).map(([k]) => k);
  if (out.includes("mail.modify") && !out.includes("mail.read")) out.push("mail.read");
  return out.sort();
}

export const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

/** A failure with what to do about it: auth (reconnect), rate (wait), transient (retry), permanent (give up on this call). */
export class ApiError extends Error {
  constructor(kind, message, { status = 0, retryAfter = 0, reason = "" } = {}) {
    super(message);
    this.kind = kind; this.status = status; this.retryAfter = retryAfter; this.reason = reason;
  }
}

export function createGoogle({ clientId = "", clientSecret = "", redirectUri = "", endpoints = GOOGLE_ENDPOINTS, fetchImpl = globalThis.fetch } = {}) {
  const configured = !!(clientId && clientSecret && redirectUri);

  // pick: always show Google's account chooser (adding another account)
  function authUrl({ perms, state, challenge, loginHint, pick = false }) {
    const scopes = [...IDENTITY, ...perms.map((p) => GOOGLE_PERMS[p]?.scope).filter(Boolean)];
    const u = new URL(endpoints.auth);
    u.search = new URLSearchParams({
      client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: scopes.join(" "),
      access_type: "offline", prompt: pick ? "select_account consent" : "consent", include_granted_scopes: "true", state,
      code_challenge: challenge, code_challenge_method: "S256", ...(loginHint ? { login_hint: loginHint } : {}),
    }).toString();
    return u.toString();
  }

  async function tokenCall(params) {
    let r;
    try {
      r = await fetchImpl(endpoints.token, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params).toString() });
    } catch (e) { throw new ApiError("transient", `Couldn't reach Google: ${e.message}`); }
    const body = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (body.error === "invalid_grant") throw new ApiError("auth", "Google no longer accepts this connection: reconnect it", { status: r.status, reason: "invalid_grant" });
      if (r.status >= 500) throw new ApiError("transient", `Google's sign-in service failed (${r.status})`, { status: r.status });
      throw new ApiError("permanent", `Google refused: ${body.error_description || body.error || r.status}`, { status: r.status, reason: body.error || "" });
    }
    return body;
  }
  const exchange = (code, verifier) => tokenCall({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: verifier });
  const refresh = (refreshToken) => tokenCall({ refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token" });
  async function revoke(token) {
    try {
      const r = await fetchImpl(`${endpoints.revoke}?token=${encodeURIComponent(token)}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" } });
      return r.ok;
    } catch { return false; }
  }
  async function userinfo(accessToken) {
    const r = await fetchImpl(endpoints.userinfo, { headers: { authorization: `Bearer ${accessToken}` } });
    if (!r.ok) throw new ApiError(r.status === 401 ? "auth" : "transient", `Couldn't read the Google account (${r.status})`, { status: r.status });
    return r.json();
  }

  /**
   * A caller for one connection. getTokens() → { access, refresh, expiresAt };
   * saveTokens(t) keeps a refreshed access token.
   */
  function client({ getTokens, saveTokens }) {
    async function access(force = false) {
      const t = await getTokens();
      if (!t?.refresh && !t?.access) throw new ApiError("auth", "This connection has no tokens: reconnect it");
      if (!force && t.access && t.expiresAt && Date.parse(t.expiresAt) - Date.now() > 60_000) return t.access;
      if (!t.refresh) throw new ApiError("auth", "This connection can't refresh its access: reconnect it");
      const n = await refresh(t.refresh);
      const next = { ...t, access: n.access_token, expiresAt: new Date(Date.now() + (n.expires_in || 3600) * 1000).toISOString(), ...(n.refresh_token ? { refresh: n.refresh_token } : {}) };
      await saveTokens(n.scope ? { ...next, scope: n.scope } : next); // the scope says what's granted now
      return next.access;
    }
    async function call(url, { method = "GET", query, body, raw = false, headers = {} } = {}) {
      const u = new URL(url);
      for (const [k, v] of Object.entries(query || {})) {
        if (v == null) continue;
        for (const x of [].concat(v)) u.searchParams.append(k, String(x));
      }
      for (let attempt = 0; attempt < 2; attempt++) {
        const token = await access(attempt > 0);
        let r;
        try {
          r = await fetchImpl(u.toString(), { method, headers: { ...headers, authorization: `Bearer ${token}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
        } catch (e) { throw new ApiError("transient", `Couldn't reach Google: ${e.message}`); }
        if (r.status === 401 && attempt === 0) continue; // refresh once and retry
        if (r.ok) return raw ? r : r.status === 204 ? null : r.json();
        const err = await r.json().catch(() => ({}));
        const reason = err?.error?.errors?.[0]?.reason || err?.error?.status || "";
        const msg = err?.error?.message || `HTTP ${r.status}`;
        const retryAfter = Number(r.headers.get?.("retry-after")) || 0;
        if (r.status === 401) throw new ApiError("auth", "Google stopped accepting this connection: reconnect it", { status: 401 });
        if (r.status === 429 || (r.status === 403 && /rateLimit|RESOURCE_EXHAUSTED/i.test(reason))) throw new ApiError("rate", "Google asked to slow down; trying again later", { status: r.status, retryAfter, reason });
        // an API that isn't switched on in the Google Cloud project: a setup step, not a missing permission
        if (r.status === 403 && /accessNotConfigured|SERVICE_DISABLED|has not been used in project|is disabled/i.test(`${reason} ${msg} ${JSON.stringify(err?.error?.details || "")}`)) {
          const api = /calendar/i.test(u.hostname + u.pathname) ? "Google Calendar API" : /gmail/i.test(u.hostname + u.pathname) ? "Gmail API" : "API";
          throw new ApiError("setup", `The ${api} isn't turned on in your Google Cloud project. Turn it on in Google Cloud (APIs & Services → Library → ${api} → Enable), wait a minute, then press Sync now.`, { status: 403, reason: "accessNotConfigured" });
        }
        if (r.status === 403 && /insufficient|PERMISSION_DENIED|forbidden/i.test(reason + msg)) throw new ApiError("permission", `This needs a permission the connection doesn't have (${msg})`, { status: 403, reason });
        if (r.status >= 500) throw new ApiError("transient", `Google had a problem (${r.status})`, { status: r.status });
        throw new ApiError("permanent", msg, { status: r.status, reason });
      }
      throw new ApiError("auth", "Google stopped accepting this connection: reconnect it");
    }
    return { call, access };
  }

  return { configured, authUrl, exchange, refresh, revoke, userinfo, client, endpoints };
}
