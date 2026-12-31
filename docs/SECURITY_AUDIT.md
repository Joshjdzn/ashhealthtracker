# Ash HQ security audit (Sprint 06)

This is a self-review of the code, done during development, with tests for each finding. **It is not an independent professional security audit**, and Ash HQ has not had one.

**Method.** I read every server module and the browser code that handles sessions, storage and outside content. Each finding below records:
- what was found;
- what was done about it;
- how the fix was verified (a test name, a browser check or a code reference);
- what risk remains.

Severity follows a simple scale:
- **Critical:** remote access to data without credentials.
- **High:** a realistic route to account takeover or bypassing a control.
- **Medium:** weakens a control, or exposes data to someone who already has some access.
- **Low:** hardening, or a narrow exposure.

There were no Critical findings. All High findings are resolved. F-02 and F-04 have one closing step that's the owner's choice: ending the window for older cookies, and turning on two-step sign-in.

## Findings register

| ID | Severity | Finding | Component | Resolution | Verified by | Remaining | Open? |
|---|---|---|---|---|---|---|---|
| F-01 | High | Session cookies were stateless signed values. You couldn't sign out one device, signing out didn't end the session on the server, cookies lasted 60 days and there was no inactivity limit. | `server/auth.mjs`, `server/app.mjs` | Sessions are now kept on the server (`server/authcore.mjs`). The cookie is `s2.<id>.<secret>` and the server keeps only a keyed fingerprint. Each session can be signed out on its own, and sessions expire by lifetime (default 30 days) and by inactivity (default 14 days), both configurable. Signing out ends the session on the server. | `s6auth`: "a sign-in is a session on the server", "signing out one session…", "lifetime and inactivity limits…", "sign out everywhere…"; browser: Devices & sessions | None known | No |
| F-02 | High | When `SESSION_SECRET` isn't set, the cookie-signing secret lives in the database. Anyone with a copy of the database could mint a valid cookie and then use the connected Gmail and Calendar through Ash HQ, even though their tokens are sealed with TOKEN_KEY. | `server.mjs`, `server/auth.mjs` | New sessions store a fingerprint made with a key derived from TOKEN_KEY, so a database copy can't produce a working cookie. Old-style cookies are accepted only during a 14-day upgrade window. The window closes at once when two-step sign-in is turned on, when every other device is signed out, or when you press "End that now". | `s6auth`: "a forged session can't be made from a copy of the database", "cookies from before this update keep working for a while, then stop" | Until the window closes, a database copy could still mint an old-style cookie. You can close it now. | Owner action |
| F-03 | High | Login rate limiting used the first `X-Forwarded-For` value, which the client controls, so per-address limits could be bypassed. There was no overall limit, so guessing could be spread across many addresses. | `server/app.mjs` | The client address now comes from Railway's `X-Real-IP` (which the edge overwrites), otherwise the last proxy hop. Limits apply per address and per known device (device cookie), plus a shared ceiling of 20 failures per 15 minutes. Wrong answers get slower each time (up to 2 s). A device that has signed in before keeps its own allowance, so someone guessing from elsewhere can't lock you out. Nothing is permanent: limits reset after 15 minutes. | `s6auth`: "wrong passwords: a few per address, slower each time, a shared ceiling, and the owner's own device isn't locked out"; "helpers: the client address…" | Limits live in memory and reset when the server restarts (an attacker can't trigger a restart). | No |
| F-04 | High | The password was the only factor. | sign-in | Optional TOTP two-step sign-in (RFC 6238, checked against the RFC's test vectors) with QR or typed-key setup, confirmation before it turns on, a five-minute challenge, five tries per challenge, replay protection and ten single-use recovery codes stored as scrypt hashes. Passkeys (WebAuthn via SimpleWebAuthn, pinned) require user verification. | `s6auth` (the two-step, recovery-code, passkey and TOTP-vector tests); browser: enrollment, code step, recovery code, passkey with Chromium's virtual authenticator | Off until you set it up (by design: "preserve access until I complete enrollment"). | Owner action |
| F-05 | High | `/api/restore` (the Google Sheet's Restore) replaced all your data with the password alone. With two-step sign-in on, that would have been a route around it. | `server/app.mjs` | With two-step sign-in on, it also needs an authenticator or recovery code. The Sheet's script asks for one when told to. | `s6auth`: "with two-step sign-in on, a correct password alone opens nothing" | A brand-new site restored after total loss has no two-step settings, so only the password applies there, by design. | No |
| F-06 | Medium | Sensitive actions needed only an existing session: revealing tokens, downloading everything, restoring, importing, erasing, connecting a bank, letting more data off-site or to Ask Ash. | API | These need a sign-in or a "confirm it's you" in the last 10 minutes (password, plus a code when two-step is on, or a passkey). The page asks and retries; download links check first. | `s6auth`: "sensitive actions need a recent sign-in…"; browser check with a controlled clock (dialog, wrong password, retry, download, cancel) | None known | No |
| F-07 | Medium | Upload tokens, backup links and the Anthropic, USDA and FatSecret keys were stored in plain text in the database. | `server/app.mjs` meta | Sealed with their own key (HKDF from TOKEN_KEY, "secrets"). Plain values from before are sealed at the next start and keep working. | `s6auth`: "upload tokens, backup links and lookup keys are sealed…"; production simulation with plain values | If TOKEN_KEY is lost, these must be made again (as for Google tokens) | No |
| F-08 | Medium | Records were stored unencrypted in the database: money, journal, calendar, people, trips, health days. So were progress photos and backups. | storage | Encryption at rest that you switch on (`server/sealrec.mjs`): each value under its own key and bound to its row. The run takes a protected backup first and checks every value; it is resumable, idempotent and verified; it can be reversed. | `s6records` (7 tests); the full suite with every write sealed (`ASH_TEST_SEAL_RECORDS=1`: 541 pass, 7 skipped by design); browser run | Off until you switch it on. Kinds, ids, dates and counts stay readable (see DATA_ENCRYPTION.md). | Owner action |
| F-09 | Medium | Backups had no integrity check, and a restore wasn't validated first. | `server/backup.mjs` | A SHA-256 checksum on every new backup, checked before use; a structure check before restore; `verify` restores into a separate temporary store and compares; the protected backup is never pruned; older backups can be sealed in place. | `s6records`: "backups: checksums catch damage, verify does a real test restore…" | Backups from before Sprint 06 have no checksum (they're labelled "No checksum (older)"). | No |
| F-10 | Medium | Missing browser security headers: HSTS, Permissions-Policy, COOP/CORP, and CSP `object-src` and `base-uri`. | `server/app.mjs` | Added on every response. | `s6auth`: "security headers on every response" | `style-src 'unsafe-inline'` remains (F-22) | No |
| F-11 | Medium | CSRF defence relied on the JSON content type and SameSite=Lax only, and the login form had none. | `server/app.mjs` | Fetch-metadata and Origin checks on every state-changing request with a cookie, including sign-in, the code step, passkeys and sign-out. The site's configured address always counts as its own (so a proxy that rewrites Host can't lock you out). | `s6auth`: "requests from another site are refused…", "cross-site detection…"; production simulation | None known | No |
| F-12 | Medium | A lost device kept the browser's recovery copy of your log in IndexedDB, and revoking its access couldn't remove it. | `js/recovery.js` | "Lost device" signs the session out and, when that browser next connects, sends `Clear-Site-Data: "cache", "storage"`. "Sign out and clear this browser" does the same for a shared computer. | `s6auth`: "…'clear it' wipes that browser on contact" | A device that never connects again keeps its copy. It holds no private groups unless you allowed them. | Partly |
| F-13 | Medium | There was little security history (a few notifications only). | — | A sealed security log (`seclog`) of sign-ins, failures, sessions, two-step and passkey changes, recovery-code use, exports, restores, token and link changes, privacy changes and connections. Important events also notify. No passwords, codes or tokens are ever logged. | `s6auth`: "the security log records what happened, never a password or a code" | Kept about a year (at most 2,000 events) | No |
| F-14 | Low | Server error logs included the full URL, and a query string can carry a token. | `server/app.mjs` | Errors log the path only. | code review (`[web]` log line) | — | No |
| F-15 | Low | Password hashing used scrypt N=2^14, r=8, p=1, below OWASP's minimum. | `server/auth.mjs` | New hashes use N=2^14, r=8, p=5 (an OWASP-equivalent setting); older hashes are re-made at the next correct sign-in. No password change needed. | `s6auth`: "an older password hash is upgraded…"; production simulation | — | No |
| F-16 | Low | New passwords needed only 8 characters. | settings | At least 12 characters, and not one of the most common passwords (NIST SP 800-63B style: length over complexity). | `server.test.js`; `s6auth` helpers | Existing passwords aren't forced to change | No |
| F-17 | Low | `PASSWORD_RESET=1` re-applied on every start while it was set, signing everyone out on each deploy. | `server.mjs` | Applies once; removing the variable re-arms it. `SECURITY_RESET=<value>` (new) applies once per value. | `s6auth`: "…SECURITY_RESET is the way back" (applies once) | — | No |
| F-18 | Low | `/api/restore` reads its body before checking the password (up to 40 MB). | `server/app.mjs` | Capped at 30 MB and rate-limited first. | code review | A password guesser can still make the server read up to 30 MB per allowed try | Yes (low) |
| F-19 | Low | Passkey endpoints reachable before sign-in would read large bodies. | `server/authflow.mjs` | 64 KB limit. | `s6auth`: "before sign-in, request bodies stay small" | — | No |
| F-20 | Low | Postgres TLS doesn't verify the certificate when a public database address is used. | `server/db.mjs` | Unchanged. Railway's private network address (`*.railway.internal`) is the recommended setup. | code review | Someone able to intercept traffic to a public database address could read it | Yes (low) |
| F-21 | Low | Google Fonts are requested from Google on every load (your address and timing reach Google). | `index.html`, sign-in page | Unchanged. | — | Self-hosting the fonts would remove it | Yes (low) |
| F-22 | Low | The CSP allows inline styles (`style-src 'unsafe-inline'`). | `server/app.mjs` | Unchanged: the interface uses style attributes. Scripts stay strict (`script-src 'self'`), and all output is escaped. | — | CSS injection would need an escaping bug first | Yes (low) |
| F-23 | Low | The web push signing key (VAPID) is stored in plain text in the database. | `server/notify.mjs` | Unchanged. | — | With the database, someone could send notifications to your subscribed devices (no data access) | Yes (low) |
| F-24 | Low | Upload tokens and backup links are accepted in the query string (`?token=`) for compatibility with existing shortcuts and the Sheet. | `server/app.mjs` | App logs never include the query. The `Authorization` header is recommended. | — | Proxy access logs outside Ash HQ may record query strings | Yes (low) |
| F-25 | Info | Limiters, two-step challenges and passkey challenges live in memory: one server instance is assumed, and they reset on restart. | auth | By design for a single-instance personal app. | — | Running several instances would need shared state | Yes (by design) |
| F-26 | Info | Prompt injection through email or imported text. | `server/assistant.mjs` | Existing controls verified: Ask Ash is off by default and limited to the categories you allow; tools only read; email is marked untrusted; there's no tool that sends, changes, deletes or pays; proposals are buttons you press. | `hqask` tests; `s6content`: "Ask Ash can only read and propose…" | A model can still be misled into a wrong summary | Yes (inherent) |
| F-27 | Info | Dependencies | `package-lock.json` | `npm audit`: 0 known vulnerabilities. New dependencies pinned exactly (`@simplewebauthn/server` 13.3.3, `uqr` 0.1.3), both loaded only on first use. | `npm audit`, `npm ci` from the lockfile | — | No |
| F-28 | Info | SQL injection | `server/db.mjs` | All queries are parameterised; LIKE patterns are escaped. | code review | — | No |
| F-29 | Info | Server-side request forgery (user-supplied addresses) | `server/netguard.mjs` | Existing guard unchanged: https on 443, public names only, every resolved address checked, no redirects. | existing tests (`hqfeeds`, `hqfinance`) | — | No |
| F-30 | Info | What app-level encryption can't do | — | Documented plainly in the app and in DATA_ENCRYPTION.md: someone who controls the running server, or your Railway account (which holds TOKEN_KEY), can read everything. | — | Protect the Railway, Google and GitHub accounts with their own two-step sign-in | Yes (inherent) |
| F-31 | Low | When `SESSION_SECRET` isn't set, a session secret is still stored in the database. | `server.mjs` | It now only checks old-style cookies during the upgrade window, and serves as a comparison key. | — | None once the window is closed | Yes (low) |

## Other areas reviewed (no new finding)

- **Email display:** an allow-list sanitiser, a sandboxed frame without scripts, and a CSP that blocks outside images. Re-tested against 28 hostile inputs (`s6content`).
- **Attachments and documents:** served as downloads with `nosniff` and a sandbox CSP, and never cached. Identity documents need TOKEN_KEY (existing).
- **OAuth (Google):** state is single-use, PKCE is used, and the flow is now tied to the session id (not the cookie value, which can change).
- **SimpleFIN:**
  - read-only; setup tokens are never echoed or logged;
  - the access address is sealed and never sent to the page;
  - a disconnected bank can't sync (`s6content`);
  - money reaches Ask Ash only if you allow it (`s6content`);
  - business accounts stay distinguishable (`account.scope`).
- **Apple Health ingest:** a separate token per device, compared in constant time, now sealed at rest. Unchanged otherwise.
- **The service worker** caches nothing.

## How to run the checks

```
npm ci
npm test                                   # 548 tests
ASH_TEST_SEAL_RECORDS=1 npm test           # the suite with every write encrypted (the migration tests skip)
npm run smoke && npm run smoke -- --connected
npm audit
```
