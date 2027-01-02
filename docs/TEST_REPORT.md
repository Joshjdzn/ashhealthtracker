# Test report (Sprint 11)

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
