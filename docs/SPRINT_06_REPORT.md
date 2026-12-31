# Sprint 06: security, privacy and financial readiness

All fifteen milestones are done and deployed. Each was pushed only after the full test suite, the smoke tests and a browser check passed. Nothing was switched on for you, no key was rotated, and you weren't signed out:
- your existing sign-in moved to the new session system on its first request;
- two-step sign-in and record encryption wait for you.

This is a self-review with tests, **not an independent professional security audit**.

Tests: 548, all passing (506 + 42). Details are in [SECURITY_TEST_REPORT.md](SECURITY_TEST_REPORT.md).

## What changed, by milestone

1. **Threat model and audit.**
   - [THREAT_MODEL.md](THREAT_MODEL.md) and the findings register in [SECURITY_AUDIT.md](SECURITY_AUDIT.md): 31 findings.
   - No Critical. The five High findings are resolved; two of them (F-02, F-04) end with a step you take.
   - The open Medium and Low items are listed with their reasons.
2. **Authenticator two-step sign-in.**
   - TOTP (RFC 6238), set up by QR code or typed key, and confirmed before it turns on.
   - A five-minute challenge with five tries; replay protection.
   - Ten single-use recovery codes, stored as hashes and shown once.
   - Replacing the authenticator keeps the old one until the new one works; turning it off needs the password and a code.
   - The password alone opens nothing when it's on, including the Sheet's restore and old cookies.
3. **Passkeys.**
   - Face ID, Touch ID, Windows Hello, Android, security keys and password managers, via SimpleWebAuthn (pinned).
   - User verification is required; the origin and site are checked; challenges are single-use; counter checks catch cloned keys.
   - Name, rename and remove; use one to sign in, as the second step, or to confirm it's you.
4. **Authentication hardening.**
   - Guessing limits per known device, per network address (Railway's `X-Real-IP`) and overall.
   - Slower answers after each wrong one; nothing permanent.
   - scrypt settings raised (old hashes upgraded at sign-in).
   - New passwords: 12+ characters and not one of the most common.
   - `PASSWORD_RESET` applies once; `SECURITY_RESET` is new.
   - Sensitive actions need a confirmation in the last 10 minutes.
5. **Sessions and devices.**
   - Sessions are kept on the server.
   - Devices & sessions shows each device, how it signed in, when, last active, when it ends, and an approximate network.
   - Sign out one, or all others; "lost device" also clears that browser's copy when it next connects.
   - Lifetime and inactivity limits are configurable.
   - Cookies use the `__Host-` prefix and rotate on sign-out-everywhere and password change.
   - Requests from other sites are refused.
6. **Encryption.**
   - Always on now: upload tokens, backup links and API keys, sealed with their own keys.
   - When you choose: records, days, personal settings and progress photos, encrypted at rest. The run is versioned, resumable, idempotent and verified, takes a protected backup first and can be reversed. Details in [DATA_ENCRYPTION.md](DATA_ENCRYPTION.md).
7. **Backups.**
   - A checksum on every new backup.
   - Verify restores into a separate temporary store and compares.
   - A damaged backup is refused.
   - Encrypted while record encryption is on; older ones can be sealed.
   - The pre-encryption backup is kept for good.
   - Passphrase-encrypted exports; import reads them.
   - [RECOVERY_GUIDE.md](RECOVERY_GUIDE.md).
8. **API security.**
   - Every route refuses without a session (tested: 120 routes, 2,400 requests).
   - New headers: HSTS, Permissions-Policy, COOP/CORP, CSP `object-src` and `base-uri`.
   - Error logs no longer include query strings; small bodies before sign-in.
9. **Email, documents and AI.** Existing defences re-tested against 28 hostile inputs:
   - the sanitiser, the sandboxed frame without scripts, the CSP;
   - Ask Ash reads only what you allow and can only propose.
10. **Financial readiness.**
    - SimpleFIN stays read-only; setup tokens are never echoed; access addresses are sealed and never sent to the page.
    - A disconnected bank can't sync.
    - Money reaches Ask Ash only if you allow it.
    - Connecting a bank needs a fresh confirmation, and is logged.
11. **Security activity.**
    - A sealed log of sign-ins, failures, sessions, two-step and passkey changes, recovery codes, exports, restores, tokens and links, privacy changes and connections.
    - Important events also notify you. It never records a password, code or token.
12. **Privacy & security centre.**
    - The guided setup.
    - Sign-in, devices, recent activity.
    - Encryption key; record encryption; backups.
    - What leaves the server; recommendations drawn only from facts; documents.
    - No score, no badges, no all-clear.
13. **Guided activation.** The five steps at the top of the centre, each done by its real state, then "ready for a limited bank connection".
14. **Testing.** 42 new tests, the whole suite with every write encrypted, the browser flows on desktop and phone, production simulations and `npm audit`.
15. **Safe rollout.** Every push was backward compatible:
    - nothing turned on automatically;
    - your sessions, Google tokens, data and backups untouched;
    - existing secrets sealed in place, and still working.

Also between sprints: trips can list who's coming, picked from People.

## Your checklist after Sprint 06

**Already protecting you (nothing to do)**
- Server-side sessions, with sign-out that takes effect immediately.
- Limits on password guessing.
- Cross-site request refusal and the new browser headers.
- Upload tokens, backup links and API keys sealed in the database.
- Checksums on new backups, and Verify.
- The security log and security notifications.
- Sensitive actions ask you to confirm it's you.

**Optional, needing you (about 10 minutes, in Privacy & security)**
1. **Set up two-step sign-in** with your authenticator app, and **save the recovery codes** in your password manager.
2. **Add a passkey** on your iPhone and Mac (optional, recommended).
3. **Check Devices & sessions,** and press "These are all mine".
4. **Copy TOKEN_KEY from Railway into your password manager,** then press "I've saved TOKEN_KEY and checked my backups".
5. Optionally, in Settings, **set your password in Ash HQ** if it still comes from `APP_PASSWORD`. Then only a hash is kept.

**Security migrations that need you**
- **Encrypt your records** (Privacy & security → Encrypt your records…). Recommended before connecting banks. It takes a protected backup first and can be reversed. Do it after step 4.
- **Encrypt older backups** (Backups card) after that, if you want them sealed too.
- **End older sign-ins** ("End that now"). This happens by itself when you turn on two-step sign-in, otherwise after 14 days.

**Known unresolved risks** (all Low or by design; see the register)
- With a copy of the database, someone can still read your records until you switch on record encryption, and after that still the kinds, dates and counts.
- Someone who controls your Railway account or the running server can read everything. Protect Railway, Google and GitHub with their own two-step sign-in.
- A lost device that never reconnects keeps its browser copy (no private groups unless you allowed them).
- The Postgres certificate isn't checked on public database addresses (the private address is in use); Google Fonts; inline styles; the push signing key stored plain; tokens accepted in query strings for compatibility.
- Not yet tried on real devices: Face ID, Touch ID or security keys (tested with a virtual authenticator).

**Is it reasonable to connect a bank now?** Yes, for a **limited connection** (one account first) once steps 1, 2 and 4 are done. Bank access through SimpleFIN is read-only, the access address is encrypted, and Ash HQ never sees bank passwords.

**Before connecting all institutions:**
- Switch on record encryption.
- Check the first account's data arrives correctly.
- Make sure Railway and Google have their own two-step sign-in.
- Keep an encrypted export somewhere off the server.
