# Sprint 10 completion audit (Sprint 11, Milestone A)

This audit was done at the start of Sprint 11, against the Sprint 10 brief and the source as committed (`7e36b51`). A feature is marked **Complete** only if its workflow, persistence, validation, editing, linking, privacy, backups and phone layout all work. A page existing isn't enough. The final status of every Sprint 10 and Sprint 11 requirement is in the requirements matrix in `docs/SPRINT_11_REPORT.md`; this file records where Sprint 11 started.

## Baseline, before any Sprint 11 change

| Check | Result |
|---|---|
| `npm test` (standard) | 829 pass, 0 fail |
| `ASH_TEST_SEAL_RECORDS=1 npm test` (every write sealed) | 821 pass, 0 fail, 8 skipped. The skipped tests are the ones that check plain-text storage. |
| Postgres suites (`TEST_DATABASE_URL=…`, `--test-concurrency=1`, 10 files) | 90 pass, 0 fail |
| `npm run smoke` (107 pages × 1440 dark, 1280 light, 390 dark and light, 360 light, 430 dark) | All pages passed. Median draw 26 ms; slowest is Health's forecast at about 290 ms. |
| Intermittent failure | One run out of 11 failed. It wasn't load. Root cause (found in Sprint 11 B): `s10ecosystem` pulled the key's secret out with `split("_")[2]`, but the secret is base64url and can contain `_` itself. About one key in nine gave a short fragment, or an empty string, which the overview JSON always "contained". The test now takes everything after the second `_`. No product change was needed: keys and fingerprints were never exposed. |

## By Sprint 10 section

| § | Area | Status at audit | Notes and remaining work |
|---|---|---|---|
| 3 | Review fixes: CAS writes, fencing, true dry run, partial reporting, failed reads, caching | Complete | Milestone A (`9508e44`). Tests: `s10reliability`. |
| 4 | Ecosystem Bridge | Mock-tested only | Contract, routes, auth, scopes, sync, Connections Centre and handoff are done. The peer apps aren't reachable from this environment, so there's no live test (Sprint 11 §24). |
| 5 | People 3.0 | Complete | Profile workspace, relationships over time, timeline, prep briefing, social planning, relationship map. Memory links added in D4. |
| 6 | Wealth: loans, Venmo, subscriptions, analysis | Complete | Card statement versus current balance was only partial; Sprint 11 §11 finishes it. |
| 7 | Travel | Functional but limited | Weather is always shown as unavailable (no verified source is connected). The Greece trip has options only, as the brief required. |
| 8 | Knowledge | Complete | Notes, graph, study, flashcards, quiz. Summaries by AI remain optional and off. |
| 9 | Health, long-term | Complete | Seven medical kinds and a timeline. Kept out of integrations and AI. |
| 10 | Appearance | Functional but limited | Weather-aware outfits aren't possible without a weather source. Packing into trips works. |
| 11 | Home and vehicles | Complete | |
| 12 | Life archive | Functional but limited | There's no map view. Places are plotted only in Sprint 11's Places library, from coordinates the owner entered. |
| 13 | Goals | Complete | |
| 14 | Time and 168 hours | Complete | Drag-create and resize predate Sprint 10 (Sprint 08). |
| 15 | Documents | Functional but limited | OCR and metadata extraction are deferred; categories are suggested from the title. |
| 16 | Mind | Complete | |
| 17 | Decisions | Complete | |
| 18 | Life simulator | Complete | D3. |
| 19 | Opportunity radar | Complete | D2. Nothing is scraped; every item is saved by the owner or drawn from their records. |
| 20 | Food | Complete | D2. |
| 21 | Digital life | Complete | D1. Secrets are refused by the client and the server. |
| 22 | Projects | Complete | D1. |
| 23 | Collections | Complete | D1. |
| 24 | Memory engine | Complete | D4. |
| 25 | Capture 2.0 | Functional but limited | D4. Typed text only: photos and receipts can't be read (no OCR). |
| 26 | Experiments | Complete | D2. |
| 27 | Time Machine | Complete | D3. |
| 28 | Life Modes | Not built | Built in Sprint 11 Milestone A, together with notification priorities (Sprint 11 §17). |
| 29 | Visual automation builder | Not built | Sprint 08 rules and the Sprint 09 jobs exist, but there's no WHEN → IF → THEN builder. Built as Automation 3.0 (Sprint 11 §22). |
| 30 | Emergency Centre | Not built | Built in Sprint 11 Milestone A. |
| 31 | Reviews | Complete | D3. |
| 32 | Ask Ash across departments | Partial | The Sprint 09 tools exist; the new Sprint 10 kinds weren't exposed. Sprint 11 §27. |
| 33 | Design | Functional but limited | New pages follow the design system; older pages were reviewed in the Sprint 11 visual pass. |
| 34 | iOS and PWA: durable offline quick capture | Not built | Unsent saves lived only in memory and were lost when the app closed. Sprint 11 §28 adds a durable queue. |
| 35 | Data model | Complete | Every new kind is in backups, export, import, search and privacy groups. Sealing is checked by the sealed test run. |
| 36 | Overview and Action Center | Partial | Sprint 10 items (refills, cancel-by dates, trip suggestions) weren't surfaced. Handled by Sprint 11's orchestrator and recommendations. |
| 37 | Security and data | Complete | There was no production migration: every new kind is additive, and `cleanHQ` defaults missing settings. |
| 38–43 | Tests, visual QA, docs, matrix, archive, report | Folded into Sprint 11 | The owner consolidated Sprints 11–15 before the Sprint 10 archive was produced. One archive, `ASH_HQ_SPRINT_11_REVIEW.zip`, covers both sprints. |

## Found and fixed during the audit

- D2 committed with a failing test: the opportunity field `source` collided with provenance. Renamed to `site` (`d7d87ee`).
- Settings changes made while exploring sample data are saved to the real settings. This predates Sprint 10. Memory keeps its own sample-mode changes local, and the general fix is queued as a separate task: "Keep settings changes local while exploring samples".
- `bizmetric.source` collides with provenance. Queued as a separate task: "Fix business metric source text being overwritten".
