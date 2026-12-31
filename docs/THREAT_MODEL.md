# Ash HQ threat model (Sprint 06)

Ash HQ is a personal system with one owner and no other users. It runs as a single Node process on Railway, with Postgres on Railway's private network. This model covers what's worth protecting, from whom, through which doors, and what stands in the way. Finding IDs (F-xx) refer to [SECURITY_AUDIT.md](SECURITY_AUDIT.md).

## What's worth protecting

| Asset | Where it lives | Why it matters |
|---|---|---|
| Health logs, progress photos | `days`, `photos` tables | Intimate; can't be changed back once seen |
| Money: accounts, transactions, holdings; soon bank connections | `items` | Financial exposure; fraud targeting |
| Journal, decisions, people, trips, documents | `items`, encrypted `blobs` | Personal and third-party privacy |
| Email and calendar (synced copies) | encrypted `ext` | Other people's messages; account takeover clues |
| Google and SimpleFIN tokens | encrypted `meta` | Act in your Gmail and Calendar; read your bank data |
| Sign-in: password hash, two-step secret, recovery codes, passkeys, sessions | `meta` (two-step settings sealed) | The key to everything above |
| TOKEN_KEY | Railway variable | Opens everything sealed |
| Backups and exports | `snapshots`, downloaded files, Google Sheet | A full copy of the above |

## Who might try

1. **Someone with your password**, from a phishing page, reuse or a leak: they try to sign in.
2. **An online guesser** with no password, often spread across many addresses.
3. **Someone holding a copy of the database**: a leaked `DATABASE_PUBLIC_URL`, a misplaced backup, a Railway support incident. They may also be able to write to it.
4. **A malicious website** you visit while signed in, trying cross-site requests or framing.
5. **Malicious content**: an email, an attachment, a calendar invite or an imported file, aimed at you, the page or Ask Ash.
6. **Someone with your device** (lost, stolen, shared).
7. **Someone with your Railway, Google or GitHub account.** Out of Ash HQ's reach: they control the server or its data at the source.

## Doors in, and what guards them

| Door | Who's checked | Guard |
|---|---|---|
| `/login`, `/login/verify`, `/login/passkey/*` | anyone | Rate limits per device, per address and overall; progressive delays; two-step challenge; cross-site refusal; small bodies |
| Every other `/api/*` and page | session | Server-side session lookup (keyed fingerprint), lifetime and inactivity limits, cross-site refusal, JSON-only writes; sensitive actions need a confirmation in the last 10 minutes |
| `/api/ingest` | upload token | Per-device tokens, constant-time comparison, sealed at rest, revocable |
| `/api/backup.json` | backup link | Read-only; private groups left out unless allowed; sealed at rest, revocable |
| `/api/restore` | password (+ code when two-step is on) | Rate limit; backs up first; 30 MB cap |
| `/api/connect/google/callback` | session + OAuth state | Single-use state tied to the session id, PKCE |
| Outside fetches (ICS, SimpleFIN) | — | `netguard`: https:443, public addresses only, no redirects |
| Email and documents shown in the page | — | Sanitiser, sandboxed frame without scripts, strict CSP, downloads only |
| Ask Ash | session + your switch | Off by default; allowed categories only; read-only tools; untrusted marking; spend limits |

## Threats by category

**Password compromise or unauthorized sign-in (actors 1, 2).**
- Two-step sign-in or a passkey stops a stolen password (F-04). This is off until you set it up.
- Guessing is limited without risking a permanent lockout for you (F-03).
- New-sign-in notifications and the security log show what happened (F-13).
- The password must be 12+ characters and isn't one of the most common (F-16).

**Session theft (1, 6).**
- Cookies are HttpOnly, Secure and SameSite=Lax, with the `__Host-` prefix on https.
- Server-side revocation, lifetime and inactivity limits, and "lost device" clearing (F-01, F-12).
- Cookies are rotated when you sign out everywhere or change the password.
- Session fixation isn't possible: the server makes every session id, and only after full sign-in.

**Database compromise (3).**
- Already sealed: provider tokens, calendar addresses, documents, email, the security log and the two-step settings.
- Sealed now: upload tokens, links and keys (F-07).
- Sealed when you switch it on: records (F-08).
- A database copy can't mint sessions (F-02, after the upgrade window).
- Editing the sealed security settings breaks the seal, so sign-in refuses until `SECURITY_RESET`.
- What still leaks: kinds, ids, dates, counts, timestamps and the password hash (scrypt), plus the equality of search tokens.

**Credential leaks.**
- Never in responses, logs or archives.
- Query strings are kept out of logs (F-14), but are still accepted for compatibility (F-24).
- Masked previews only.

**Malicious content (5).**
- The XSS defence has three layers: sanitiser, sandbox and CSP (re-tested in `s6content`).
- Attachments are downloads only.
- External links open with `noopener noreferrer`.
- Outside images (tracking) aren't loaded.

**CSRF (4).** Fetch metadata plus Origin checks on every write with a cookie, including sign-in (F-11); JSON-only writes; SameSite cookies; `frame-ancestors 'none'`.

**SQL injection.** Parameterised queries throughout (F-28).

**SSRF.** `netguard` (F-29).

**Unauthorized API requests and privilege escalation.**
- There's one role (owner), so escalation means getting around sign-in.
- Every API route refuses without a valid session, tested by reading the server's own source (`s6content`).
- Sensitive actions need a fresh confirmation (F-06).

**Exposed backups.**
- Server backups get a checksum, and are sealed once records are (F-09).
- Off-site copies leave out private groups unless you allow them.
- Downloadable exports can be passphrase-encrypted.
- Restoring from the Sheet needs a code when two-step sign-in is on (F-05).

**Integration abuse.**
- Google writes happen only from your explicit actions, with confirmation.
- SimpleFIN is read-only.
- Disconnecting stops syncing (tested).
- Connecting a bank needs a fresh confirmation.

**Dependency vulnerabilities.** `npm audit` is clean; two pinned additions, loaded only on first use (F-27).

**Sensitive logging.**
- The security log stores device labels and coarsened networks only; it's sealed.
- No passwords, codes or tokens are logged (tested).

**AI prompt injection.** See F-26: the model can't act, only propose.

## Outside Ash HQ's control

- **Railway, Google, GitHub and email accounts.** Protect each with its own two-step sign-in. Railway holds TOKEN_KEY and the database.
- **The running server.** Whoever controls it can read everything it can (F-30).
- **Your devices** and their screen locks. Passkeys rely on them.
