# Test report (Sprint 12)

Raw output of each run is in the review archive under `evidence/`.

## Data protection (after Sprint 12)

| Run | Command | Result |
|---|---|---|
| Standard | `npm test` | 1042 pass, 1 skipped (the Postgres case, run below), 0 fail |
| Sealed records | `ASH_TEST_SEAL_RECORDS=1 npm test` | 1034 pass, 9 skipped, 0 fail |
| Postgres | `TEST_DATABASE_URL=… node --test --test-concurrency=1 <12 files>` on a fresh local scratch database | 124 / 124 |
| Data protection | `test/dataprotect.test.js` (17) | pass: fingerprints, keep-newer merge, secrets scrubbed, sign-in and recent sign-in, recovery kit never cached or backed up, off-site archive sealed and checked (wrong key and tampering refused), receipts, isolated rehearsal, typed-word restores with preview, budget, damaged backup caught (verify, restore refusal, integrity, alert without content), booleans-only health, the deployment gate (pass, pin, pre-migration, damaged store, changed key, override, unreachable database), pre-migration copy at start, `recover.mjs` check/decrypt/restore-into-empty-only, no record content in any run |
| Retention | `test/backup.test.js` (new tiers, legacy backups kept, budget never removes the only copy) | pass |
| Sheet script | `test/sheet.test.js` (weekly encrypted copy: stored, read back, checksum, receipt, download dialog, damaged copy refused) | pass |
| Smoke | `npm run smoke` | all pages passed |
| Browser | Data protection at 1440 and 390, dark and light; restore dialog submitted through the UI | pass; no horizontal overflow, no page errors |
| Production | Railway's GitHub deployment for `8d95527` (the first deploy through the pre-deploy gate) | success, reported by Railway; the in-app history line wasn't visible from here (pages need sign-in) |

## Sprint 12

| Run | Command | Result |
|---|---|---|
| Standard | `npm test` | 1023 pass, 0 fail |
| Sealed records | `ASH_TEST_SEAL_RECORDS=1 npm test` | 1015 pass, 8 skipped, 0 fail |
| Postgres | `TEST_DATABASE_URL=… node --test --test-concurrency=1 <11 files>` on a local scratch database | 105 / 105 |
| Concurrency and revocation | `test/s12creds.test.js` (two workers, file and Postgres) | pass; reproduced the race on the old code first |
| Multi-page snapshot recovery | `test/s12sync.test.js` (16) | pass |
| Offline privacy | `test/s12offline.test.js` (8) + Playwright offline workflow | pass; browser 15/15 |
| Ecosystem compatibility | `test/s12adapt.test.js` (9) + Specular's real bridge code and migrations | pass; interop 17/17 |
| Backup, restore, migration | backup/restore suites in the standard and Postgres runs | pass |
| Smoke | `node scripts/smoke.mjs --large --connected` | 128 pages × 6 widths and themes; median draw 27 ms; palette 7.1 ms a keystroke |
| Interaction checks (Chromium) | scan, voice, weather, map, radar, offline, ecosystem, friction audit harnesses | all pass |
| WebKit | WebKitGTK 2.52 via WebKitWebDriver | 21 / 21 |
| Accessibility | names, labels, alt text, duplicate ids, positive tabindex, focus visible, 24 px targets on phones | 0 issues except exempt targets (browser checkboxes in labels, chart bars with a table alternative) |
| Performance | Chromium, sample data | first paint 124–244 ms; page switches 1–47 ms; `/api/state` 4 KB |
| Independent | the archive's `project/` in a new folder, `npm ci`, `npm test` | see the archive's `evidence/independent-test.log` |

Earlier sprints' reports follow.

## Sprint 11

Full details and the per-feature browser checks are in `DEVELOPMENT_PROGRESS.md` (Sprint 11). The raw output of each run is in the review archive under `evidence/`.

| Run | Command | Result |
|---|---|---|
| Standard | `npm test` | 922 pass, 0 fail (one intermittent failure in `hqintegrity` "a partial import…" seen once while three suites ran in parallel; not reproduced in isolation or in three further full runs) |
| Sealed records | `ASH_TEST_SEAL_RECORDS=1 npm test` | 914 pass, 8 skipped, 0 fail |
| Postgres | `TEST_DATABASE_URL=… node --test --test-concurrency=1 <10 files>` on a local scratch database | 90 / 90 |
| End-to-end workflows | `test/s11workflows.test.js` (A–F); G (offline, close, reopen, reconnect, conflict) in Playwright | A–F pass; G passes (both offline edits reached the server; the clashing one became a conflict) |
| Smoke | `npm run smoke` | 126 pages × 6 widths and themes passed; median draw about 26 ms; palette 2.4 ms a keystroke |
| Independent | the archive's `project/` extracted to a new folder, `npm ci`, `npm test` | 922 / 922 |
| Secret scan | grep for key formats, private keys, connection strings and personal values across the archive | only deliberately fake test keys and `.env.example` placeholders |

Not run here: live Google, Anthropic or bank providers; live peer apps; WebKit or Apple hardware; production.

## Commit ids after the history rewrite

The first push of this branch was refused by GitHub's secret scanning: a test in `test/s10studio.test.js` used a fake key shaped like a live payment-provider key. The unpushed commits were rewritten to change that one string (the test still checks that Ash HQ refuses it), which changed every later commit id. The application code is byte-identical before and after.

- The standard, sealed and independent runs above were repeated on the rewritten source, and their logs name the commit they ran on.
- The Postgres and smoke runs were made before the rewrite, on `a149375`. The rewritten equivalent of that commit is `83a6101`, and its tree differs only by that test string.
