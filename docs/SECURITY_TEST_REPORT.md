# Security test report (Sprint 06)

Everything here ran against local servers with made-up data. No real account, bank, email or calendar was touched, and production was never used for testing.

## Results

| Check | Command | Result |
|---|---|---|
| Full test suite | `npm test` | **548 pass, 0 fail**: the 506 from Sprint 05.1 plus 42 new |
| The suite with every write encrypted | `ASH_TEST_SEAL_RECORDS=1 npm test` | **541 pass, 0 fail, 7 skipped**. The 7 are the migration tests, which test turning the switch on themselves. |
| Page smoke test, six widths | `npm run smoke` | All pages passed |
| Connected smoke test, synthetic accounts | `npm run smoke -- --connected` | All pages passed |
| Dependency audit | `npm audit` | 0 vulnerabilities (46 packages) |
| Clean install from the lockfile | `npm ci` | Passed; both new libraries load |

## New tests

**`test/s6auth.test.js`: sign-in, 28 tests**

*Sessions:*
- A sign-in is a server session, and signing out ends it for good.
- Signing out another session takes effect on the server; "lost device" sends `Clear-Site-Data` once.
- Sign out everywhere ends the others and rotates this device's cookie.
- Lifetime and inactivity limits end sessions on the server, including ones already signed in.
- Old-style cookies upgrade during the window and are refused after it, so a cookie forged from a database copy fails.
- A forged `s2` cookie fails; only a keyed fingerprint is stored.

*Guessing:*
- Five failures per address, with progressive delays.
- A shared ceiling across 25 spread-out addresses.
- The owner's known device still signs in.
- Nothing permanent: limits reset after 15 minutes.

*Confirm it's you:*
- Token reveal, backup download, documents archive, import, erase, two-step setup and passkey setup all refuse once 10 minutes have passed.
- The password, or password plus code, reopens the window.
- Widening Ask Ash's access needs confirming; narrowing it doesn't.

*Cross-site requests:*
- Refused by Origin or `Sec-Fetch-Site` on writes, sign-out everywhere and sign-in.
- The configured public address always counts as the site's own.

*Headers:* HSTS, Permissions-Policy, COOP, CSP (`object-src 'none'`), and the frame and type options.

*Two-step setup:*
- A wrong code doesn't turn it on.
- The QR and key contain no email address.
- The secret is 160 bits.
- 10 unique recovery codes.
- Password-only sessions end.
- Neither the secret nor the codes are stored readably.

*Two-step bypass attempts, all refused:*
- the challenge cookie on the API;
- an old-style cookie;
- the Sheet's restore with the password only.

*The code step:*
- A code can't be used twice, even on a new challenge.
- Five wrong codes close the challenge.
- The challenge expires after 5 minutes.

*Recovery codes:* each works once; made-up ones fail; loosely typed ones work; the count drops.

*Two-step changes:*
- Confirming it's you with two-step on needs the code.
- Replacing the authenticator keeps the old one working until the new one is confirmed.
- Turning it off needs the password and a code.

*The security log:* the expected events are recorded, and no password or code appears anywhere in storage. The log itself is sealed.

*Tampering:*
- Edited security settings pause new sign-ins while devices already signed in keep working.
- `SECURITY_RESET` recovers, and applies once.

*Passkeys* (with a software authenticator built in the test, `test/softauthn.js`):
- Registration needs a confirmed session.
- Another site's registration is refused.
- A registration answer can't be replayed.
- Sign-in works.
- A sign-in answer can't be replayed.
- Another site's answer is refused.
- No user verification means refused.
- A counter going backwards (a cloned key) is refused.
- Challenges expire; a made-up challenge is refused.
- A passkey works as the second step and to confirm it's you.
- Removing one needs confirmation, and then it can't sign in.

*Also covered:*
- An older password hash is upgraded at sign-in.
- TOTP matches the RFC 6238 and RFC 4226 vectors.
- Upload tokens, links and keys are sealed and still work after a restart.
- Bodies before sign-in are small.

**`test/s6records.test.js`: record encryption and backups, 7 tests** (a realistic made-up database: 40 days, Apple data, about 40 records of 8 kinds, a photo, goals)

*Encrypting:*
- A protected backup is taken first.
- Every value is sealed and checked.
- No sentinel string is readable in the database afterwards.
- Every page reads exactly as before.
- The photo is sealed at rest and served as the original JPEG.
- New writes and new backups are sealed.
- Running it again is a no-op.
- The security log records it.

*Interrupted part-way:*
- The data stays readable.
- Writes during the run are sealed.
- After a restart, resuming finishes the job and checks it.

*Wrong key:*
- Stored records are untouched; nothing is shown as something it isn't.
- The run refuses to start.
- No incomplete backup is taken.
- The right key brings everything back.

*Decrypting* restores every value.

*Backups:*
- A checksum on each one.
- Verify passes, including a test restore into a separate store.
- Older backups sealed in place still verify.
- A deliberately damaged backup fails verify and is refused for restore.
- The protected backup survives pruning.

*Sealed exports:*
- Need a real passphrase.
- No sentinel is readable in the file.
- A wrong passphrase is refused.
- Importing into an empty site restores days and records.
- A backup can be downloaded sealed too.

*Without TOKEN_KEY:* encryption can't start.

**`test/s6content.test.js`: sweeps, 6 tests**

- **Every API route refuses without a session:**
  - 120 protected paths found by reading `server/app.mjs`, `connectapi.mjs` and `authflow.mjs` (123 in all, less the three token routes);
  - × 5 methods × 4 cookies: none, a half-finished challenge, a forged old-style cookie and a forged new one;
  - 2,400 requests, 0 leaks.
- The three token routes (`/api/ingest`, `/api/backup.json`, `/api/restore`) demand their own secret.
- **28 hostile email inputs**, including:
  - script tags;
  - event handlers;
  - `javascript:` hidden with entities, tabs or backticks;
  - `data:text/html`;
  - frames, forms, `base`, `meta` refresh;
  - style attributes, `@import`;
  - nested tag tricks;
  - comments, MathML;
  - tracking pixels.

  None leaves a working tag.
- The email frame has no `allow-scripts`, forms or top navigation; the CSP blocks outside images and plugins.
- **Ask Ash:**
  - no tool sends, changes, deletes, pays or books;
  - the money tool exists only when Money is allowed;
  - it's off by default with nothing allowed.
- **A bank connection (synthetic):**
  - the access address isn't sent to the page or stored readably;
  - a bad setup token isn't echoed back;
  - after disconnecting, sync is refused;
  - both events are in the security log.

## Browser checks (Chromium, real pages)

- **Desktop 1440 and phone 390:** the security centre, Devices & sessions and Security activity. No console errors.
- **Authenticator setup:** scan, type the key, confirm, recovery codes, "I've saved them". Done with a test-only secret on a scratch server; screenshots blur the QR and the codes.
- **Passkey:** added with Chromium's virtual authenticator (CDP `WebAuthn.addVirtualAuthenticator`), then sign-in with the passkey and no password.
- **The code step:** signing in with a recovery code lands on the security page with "9 left".
- **Confirm it's you,** with a server clock the script controls:
  - after 11 minutes a token reveal opens the dialog;
  - a wrong password shows the error;
  - the right one reveals the token;
  - a download link asks before downloading;
  - Cancel changes nothing.
- **Record encryption:**
  - both boxes must be ticked;
  - the run finishes with all checks passing;
  - verifying the latest backup passes all five checks;
  - encrypting older backups works;
  - the encrypted export downloads;
  - data still reads (20 days, 12 transactions, the journal);
  - no sample text remains in the stored file.

## Production simulations (local, mirroring Railway's headers)

- **An owner signed in before the update stays signed in.** Their cookie is swapped for a `__Host-` session cookie, and the old one is removed.
- **Writes and sign-in work behind a proxy that rewrites the host.** The configured public address counts as the site's own.
- **Existing data:**
  - an existing password hash is upgraded at sign-in, keeping its epoch;
  - two-step sign-in stays off; the old-cookie window runs 14 days;
  - existing plain upload tokens, backup links and API keys are sealed at the first start;
  - the phone's token, the Sheet's link and the keys keep working, including after a second start.

## Not tested here

- **Real devices:** Face ID or Touch ID on iPhone and Mac, a hardware security key, and Safari's handling of `Clear-Site-Data`. The same WebAuthn and header paths were exercised in Chromium only.
- **Real Postgres:** these runs used the file store. The same tests can run against Postgres with `TEST_DATABASE_URL`, which these runs didn't set.
- **The real Google Sheet script** with two-step sign-in on. Its new code path is small and was read, not run.
