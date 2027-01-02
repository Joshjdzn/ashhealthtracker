# Sprint 12 report: final production and premium experience

Everything below was done in this sprint, on `claude/trusting-bardeen-kysq1o`. What was **not** done, or was verified only
partly, is stated in each section and summarised under *Honest limitations*.

## 1. Review fixes
- **Credential revocation is atomic** (companion keys and ecosystem keys): one locked read-modify-write for create, use
  and revoke (`server/credstore.mjs`, `store.updateMeta`); a use racing a revocation can't resurrect a key; rate limits
  are shared by every worker. Reproduced on the old code first; `test/s12creds.test.js`.
- **Snapshot sync is durable:** keyset pages with an epoch and a fence; membership stored per page; a tainted or
  interrupted snapshot never deletes; the sync reads on past the snapshot. `test/s12sync.test.js` (16).
- **Permission changes fence the sync:** changing an address, key, permissions or protocol moves a revision that
  stops an in-flight sync from writing under the old permissions.
- **Offline outbox integrity:** entries belong to their tab; a full or blocked store never pushes out older unsent work;
  expired entries go to the Action Center, not the server; signing out elsewhere clears private local copies.
  `test/s12offline.test.js`, plus a browser run (15/15).
- **Known bugs fixed:** sample mode could write real settings (now refused at the API and stripped from `saveHQ`);
  `bizmetric.source` collided with record provenance (now `from`, old text carried over); the intermittent
  partial-import test (a teardown race, 1 in 24 → 0 in 30); a vault re-seal race (conditional writes).
- Found and fixed along the way: the site's Permissions-Policy blocked its own microphone (Sprint 11 dictation could
  never start); widgets added after Sprint 05 were dropped from saved Overview layouts; two identical "Scan a document"
  buttons; the Overview greeting overflowed phones and tablets; trip sharing read non-existent fields (vacations never
  shared with Specular).

## 2. Interoperability
Specular HQ's real bridge (`Joshjdzn/ashspecular`, `claude/sprint-02-review-1798855454` at `7f59551`) was compared field
by field; Ash HQ gained an adapter for its provisional push protocol (HMAC-signed `availability.window` messages,
nonces, a kill switch) rather than asking Specular to change. **Verified with Specular's unmodified bridge code and its
84 migrations on a local Postgres: 17/17.** The forum app (`SpecularOfficial/specular-hq`) and Watch Journal
(`joshjrath/newimdb`) have no bridge yet; nothing was faked for them. A seven-step connect flow and an owner checklist
are in the Connections page and `docs/ECOSYSTEM_COMPATIBILITY_REPORT.md`. **Not verified:** the two live deployments
talking to each other (needs both owners' keys).

## 3. Deferred features
- **Scan a receipt or booking:** text read on the device (Tesseract.js, vendored, WebAssembly), fields extracted with a
  confidence mark, always reviewed before saving; the image is never uploaded. Browser check: a receipt image read in
  0.8 s, every field right.
- **Spoken replies and asking by voice** (Ask Ash): device voices, Listen/Pause/Stop on each answer, a per-device
  setting; online voices labelled and off unless allowed. Checked in Chromium with the speech engines replaced by
  recorders (headless browsers have no voices or microphone); **not heard on a real device.**
- **Weather:** Open-Meteo, off until switched on, rounded coordinates of places you chose, never live location; the
  age of every forecast shown, "unavailable" when it is; trip forecasts, packing suggestions with reasons, outfit and
  outdoor notes. The parser was checked against **real Open-Meteo answers** fetched with curl; the server's own
  request couldn't run live here (no direct DNS in this sandbox).
- **Maps:** a self-hosted public-domain world outline, pins for places with coordinates, visited countries from your
  records with their source, zoom/fit/drag in the address, the list as the precise alternative. No map service.
- **Opportunity Radar feeds:** RSS/Atom feeds you add, read by the server through the outside-address guard, items as
  suggestions to save or set aside; feed text treated as untrusted.

## 4–5. Design, tablet and phone
Before/after screenshots: `screenshots/desktop`, `mobile`, `tablet`, plus phone-landscape and tablet-landscape.
- **Tablets** (iPad portrait, 861–1199 px) get an 88 px icon rail instead of the full sidebar; content gets the width.
- **Phones held sideways** get a slim side bar instead of the bottom bar.
- **Desktop rail** reads as a clean index; the sample notice is a slim strip; phone headers are compact; lists are
  rows, not boxes in boxes; target sizes meet WCAG 2.2's 24 px on phones (browser-drawn checkboxes in labels aside).
- **Motion:** the department tabs' indicator glides (measured: 10 → 350 px over about 240 ms, ease-out; instant with
  reduced motion). Five real screen recordings in `recordings/`.
- **Scope, honestly:** this was a structural pass on the shell, navigation, density and layouts across every
  department, not a rebuild of each department's page internals.

Testing, reported separately as asked:
- **Chromium (Playwright emulation):** desktop 1440, laptop 1280, tablet 1024×1366 and 1366×1024, phones 360/390/430 and
  844×390 landscape, both themes.
- **WebKit (real engine, WebKitGTK 2.52 MiniBrowser via WebKitWebDriver under Xvfb):** 18 pages at desktop, tablet and
  phone widths drew with no sideways scroll and no script errors; the map drew; the tab animation ran with the right
  keyframes. This is WebKit, **not Safari and not iOS**.
- **Physical hardware:** none. No iPhone, iPad or Mac was available.

## 6. Apple companion
Credentials fixed first (section 1). Shortcuts setup, widget-safe glance fields and revocation documented in
`docs/NATIVE_COMPANION.md`. **No SwiftUI project was created:** no macOS/Xcode here, so it couldn't be compiled or run.

## 7. Everyday friction
The 13 tasks measured in the running app: `docs/UX_FRICTION_AUDIT.md`. A payment with someone can now be started in
two steps (it couldn't be started at all); a loan, the week ahead, subscriptions and business from Specular HQ are one
step from Quick add or ⌘K. No security confirmation was removed.

## 8. Production
Railway's GitHub deployments show `97db3fd` built and started successfully (d6fa213 superseded); this sprint's later
pushes deploy the same way. The site itself wasn't reachable from here, so database, records, sign-in, jobs, backups
and connections were **not** checked against production. The new **Deployment check** page (`#/deploycheck`) shows
all of them from inside the running server; `docs/PRODUCTION_VERIFICATION.md` has the two-minute check. Every change
is additive; no key changed; a backup is taken at every start.

## 9. Testing
See `docs/TEST_REPORT.md`. Standard 1023/1023; sealed records 1015 + 8 skipped; Postgres 105/105; smoke 128 pages × 6
widths and themes with the large dataset; WebKit 21 checks; accessibility (names, labels, alt, ids, focus) 0 issues;
archive tested independently.

## Addendum: automated backup and disaster recovery

Requested after the sprint and delivered as its own milestone (`docs/BACKUP_AND_RECOVERY.md`):

- **Automatic backups:** on a schedule, when each version starts, before every restore and import, and before every
  deployment through Railway's pre-deploy step (`scripts/predeploy.mjs`), which blocks the deploy if the backup can't
  be taken and verified or the encryption key no longer opens the data. Pre-migration copies are kept for good
  (the newest three); deployment copies are pinned for 90 days.
- **Retention and storage:** daily for 30 days, weekly for 26 weeks and monthly for 2 years, within a storage limit
  you choose (256 MB to 4 GB). Backups from before the policy are never thinned; the only copy is never removed.
- **Verification:** SHA-256 checksums, per-kind record fingerprints (counts and hashes only), test restores into an
  isolated store, integrity checks (database, records, encryption, backups, document files, photos), a daily
  verification job and a weekly recovery rehearsal.
- **Off-site:** a weekly archive of everything (records, documents, photos) encrypted to a recovery key made
  automatically; the owner keeps the kit. The existing Google Sheet stores six weekly copies, reads each back,
  checks it and confirms receipt. No new service, nothing paid.
- **Restores:** keep newer work by default (records added or changed after the backup stay), or replace everything;
  a preview in counts, a typed word and a recent sign-in; the present backed up first; each restore undoable.
- **Recovery without the server:** `scripts/recover.mjs` checks, decrypts (importable export plus files) or restores
  into an empty store only.
- **Dashboard:** Settings → Security & data → Data protection.
- **Privacy:** runs, alerts, the status and the Ecosystem Bridge's health answer hold states, dates and counts only.
- **Fix found on the way:** fingerprints had counted an empty field as a change, which would have refused
  legitimate restores.
- **Not done for you:** storing the recovery kit, pasting the updated Sheet script, and Railway's own volume backups
  (a setting in Railway, possibly with a storage cost). See `docs/OWNER_ACTIONS.md`.

## Honest limitations
- No physical iPhone/iPad/Mac testing; WebKit tested only as WebKitGTK.
- No live Ash HQ ↔ Specular HQ connection between deployments; the forum app and Watch Journal have no bridge.
- Production health not checked from outside; owner check in `docs/PRODUCTION_VERIFICATION.md`.
- Voice verified with stubbed engines; OCR quality depends on the photo (English only); weather verified on real
  answers but not by the server's own live request.
- The design pass is structural; department internals weren't individually rebuilt.
- No native Apple app; no independent security audit has been done.
