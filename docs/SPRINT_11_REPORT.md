# Sprint 11 "Ultimate Edition" report

Sprint 11 consolidates Sprints 11–15, with the unfinished parts of Sprint 10 folded in. It was built on the working branch; every step is committed locally with tests and browser checks. The detailed, step-by-step record is `DEVELOPMENT_PROGRESS.md` (Sprint 11 section); this report summarises it, gives the requirement-by-requirement status, and states plainly what was and wasn't verified.

## What was verified, and what wasn't

- **Verified here:** the test suites (standard, sealed records, Postgres on a local scratch database), the 126-page smoke test at six widths and both themes, and Playwright checks of every new page at 1440 and 390, with synthetic or sample data.
- **Not verified:**
  - live Google, Anthropic or bank connections (no credentials were used);
  - a live Specular HQ or Entertainment OS (they don't exist yet; only mocks, always labelled as not live);
  - Apple hardware (nothing native was compiled);
  - real WebKit on iOS (Chromium emulation only);
  - the production database or deployment (no production access was used; nothing was pushed from here without the owner's approval).
- Ash HQ has not had an independent professional security audit. The review below is the developer's own.

## Tests

| Suite | Result |
|---|---|
| Standard (`npm test`) | 922 pass, 0 fail. One intermittent failure of `hqintegrity` "a partial import adds and updates records…" appeared once while three suites ran in parallel; it didn't recur in isolation or in three further full runs. It's recorded, not hidden. |
| Sealed records (`ASH_TEST_SEAL_RECORDS=1 npm test`) | 908 pass, 8 skipped (the same skips as earlier sprints), 0 fail |
| Postgres (the 10 files that use `TEST_DATABASE_URL`, `--test-concurrency=1`) | 90 / 90 |
| Smoke (`npm run smoke`) | 126 pages × 6 widths and themes: all passed; median draw about 26 ms |
| New Sprint 11 test files | 25 files, 93 tests (listed in DEVELOPMENT_PROGRESS.md) |

No legitimate test was changed to make it pass. Two tests changed:
- the Sprint 10 ecosystem test's id parsing was a real test bug (base64url secrets contain `_`); this is documented in SPRINT_10_AUDIT.md;
- a private name in a test string was replaced with an invented one.

## Bugs found and fixed during the sprint (beyond the features)
- `RegExp.test(undefined)` matches "undefined", which would have let a malformed link `{k: undefined}` into custom fields (fixed with string checks).
- A save that reached the server but lost its reply showed as a false conflict after reconnecting (now counted as saved when the server's copy has exactly the same content).
- A place's people, an experience's trip and people, and a moment's people weren't registered links, so data health and delete plans couldn't see them.
- Pages that set address parameters replaced all of them (filters vanished); new pages merge them.
- Class-name collisions with older stylesheets (`.med`, `.sr`, `.cf-*`), caught by the existing collision test or by review.

## Requirements matrix

Status uses the brief's vocabulary: **Complete** (built, tested and checked in a browser, in this sprint or an earlier one, noted), **Functional but limited** (works; the listed gaps remain), **Mock-tested only** (proven against test doubles, not a live provider), **Awaiting owner configuration**, **Awaiting peer application compatibility**, **Deferred** (deliberately not built this sprint), **Not verified** (can't be checked here).

| § | Requirement | Status | Where / notes |
|---|---|---|---|
| 3 | Audit of Sprint 10 | Complete | SPRINT_10_AUDIT.md; Emergency Centre and Life Modes finished (A1, A2) |
| 4 | Life orchestrator | Complete | B1 `orchestrator.js`, `#/orchestrate`; trip and business clashes, goal hours, free evenings, overlaps, heavy business weeks (C7) |
| 5 | Chief of staff, briefings | Complete | B2 `chiefofstaff.js`; morning, evening and weekly delivery (off until switched on; counts only in notifications) |
| 6 | Life analytics | Complete | B10 `analytics.js`, `#/analytics`; no composite "life score" |
| 7 | Procedures (SOPs) | Complete | B3 `sops.js`, `#/procedures`; started from the palette too (C9) |
| 8 | Email 2.0 | Complete | B11 priority, follow-ups, newsletters (unsubscribe only by deliberate confirm), muted senders; mail content treated as untrusted |
| 9 | Places library | Complete | B6 `#/places`; no paid maps, no location tracking |
| 10 | Life administration | Complete | B4 cases, B5 appointments; nothing submitted automatically |
| 11 | Advanced wealth | Complete | B9 card cycles, benefits, money owed, annual report; read-only, no invented balances |
| 12 | Purchase research | Complete | B8 `#/research`; never buys |
| 13 | People, gifts | Complete | B7 gifts and shared experiences; no rankings or judgements |
| 14 | Appointments | Complete | B5 |
| 15 | Personalization Centre | Complete | C2 `#/learned`: explicit, inferred and temporary preferences, Forget, learning off; nothing sensitive inferred |
| 16 | Recommendations | Complete | C2 cross-department suggestions with why, evidence, effort and feedback |
| 17 | Notifications | Complete | C4 seven classes, sources, grouping; discreet previews; delivery rules unchanged |
| 18 | Unified timeline | Complete | C8 `#/timeline`; derived only, journals never, private groups gated |
| 19 | Dashboards | Complete | D1 `#/dashboards`; templates, per-device layouts, drag and button alternatives, metric widget; Overview unchanged |
| 20 | Report builder | Complete | B10 plus D2: CSV, print/PDF, privacy-filtered share copy, weekly or monthly repeat |
| 21 | Your own fields | Complete | D3 `#/fields`; 14 types; values on the record, so they're in backups, encryption, privacy, search, links and deletion; nothing is ever executed |
| 22 | Automation 3.0 | Complete | C5 schedule trigger, otherwise branch, "ask me first", 10 templates, effectiveness without any time-saved figure; Sprint 09/10 reliability (leases, fencing, dry run, undo) unchanged |
| 23 | Data Health Centre | Complete | C1 `#/datahealth`; uncertain money, people and documents are never merged automatically |
| 24 | Ecosystem Bridge 2.0 | Mock-tested only; awaiting peer application compatibility | C7 contract check (14 steps, labelled not live on mocks), ecosystem search, heavy-week insight. **Gap:** no live peer to test against (Owner action once the other apps implement the contract) |
| 25 | Capture 3.0 | Complete | C3 durable queue, states, duplicates |
| 26 | Voice | Functional but limited | C3 dictation through the browser (consent, no continuous listening, indicator, no paid provider). **Gap:** spoken replies not built |
| 27 | Ask Ash 3.0 | Complete | C6 reminder, checklist, note draft and decision suggestions saved only on press and reported only when confirmed; tools used per answer; notes to keep in mind; department context; saved conversations |
| 28 | Offline | Complete | D4 durable outbox (expiry, sign-out clearing, private groups only if allowed, replay against the base version) on top of the existing read-only browser copy and travel offline copy |
| 29 | Native Apple companion | Functional but limited (companion keys work with Shortcuts); native app deferred and not verified | E1 scoped, revocable companion keys (glance, capture) that work today with Shortcuts; `docs/NATIVE_COMPANION.md`. **Not compiled or tested on Apple hardware; no Developer membership bought** |
| 30 | Premium visual pass | Functional but limited | Every new page was designed in tokens for both themes and checked at 1440 and 390. **Gap:** no whole-site restyle of older pages this sprint |
| 31 | Motion | Complete (earlier sprint) | `motion.js` (Full, Subtle, Off; reduced motion respected); the new grids reuse ccgrid's FLIP and drag |
| 32 | Mobile and tablet | Functional but limited | Phone layouts checked at 390 for every new page; smoke at 360/390/430/1280. **Gap:** no dedicated iPad multi-column pass; WebKit not tested |
| 33 | Command palette | Complete | C9 favourites, recents (this browser; records by id), procedures, projects, places, cases, gifts, research, rules |
| 34 | Onboarding | Complete (earlier sprint) | Setup Center and Get connected (Sprints 02/09); dashboard templates and empty states added |
| 35 | Import and migration | Complete (earlier sprint) | CSV import with mapping and duplicates (Sprint 02/07); re-import flagging proven in workflow B |
| 36 | Performance | Complete (earlier sprint; measured now) | Smoke median draw about 26 ms, palette 2.4 ms a keystroke; the timeline and dashboards derive on draw with bounded output |
| 37 | Security, privacy, reliability review | Complete | The section below |
| 38 | Production data preservation | Complete | No production access used; every migration is additive (new kinds and settings keys only) |
| 39 | Workflows A–G | Complete | `s11workflows` (A–F) and the browser offline workflow (G) |
| 40 | Testing | Complete | See Tests |
| 41 | Visual QA | Functional but limited | New pages at 1440 and 390, dark; smoke in light and dark at six widths. **Gap:** not every width (768, 834, 1024) was screenshotted page by page |
| 42–46 | Milestones, docs, archive, final report | Complete | This report, DEVELOPMENT_PROGRESS.md, CLAUDE.md notes, `ASH_HQ_SPRINT_11_REVIEW.zip` |

## Security and privacy review (Sprint 11 changes)

Each new surface, what could go wrong, and what prevents it:

- **Companion keys (`/api/companion/v1/*`).**
  - Bearer-only and off the session. Each key is scoped (glance, capture), rate limited (60 a minute) and revocable. Only a keyed fingerprint is stored (`vault.domain("companion")`); the secret never touches disk or logs.
  - Making a key needs a recent sign-in, and issuing and revoking are security-logged.
  - Glance returns counts only (tested: no titles). Capture forces the inbox status and a fresh id, and can't write anything else (tested).
- **Ecosystem contract check.**
  - Reads only, through the existing netguard fetch (https, public names, no redirects) and the sealed inbound key. It writes nothing but its result.
  - A run on a test double is labelled not live. Changing the address clears the old result.
- **Ecosystem search.** It covers received copies only, in categories you still receive. Money categories follow "Private items in search". Deep links must be https.
- **Ask Ash 3.0.**
  - The new tools only propose. Their inputs are clipped and validated, and the system prompt forbids claiming success; the page reports success only after the server confirms the save.
  - Notes to keep in mind are the owner's own text, sent labelled as background, not instructions. The department context is checked against a fixed list (injection attempts are ignored; tested).
  - Saved conversations are a private-group kind, off off-site copies.
- **Your own fields.** Values are shape-checked on every save, in the browser and on the server (bounded strings, numbers, booleans, short lists, links). Nothing is interpreted as code. URLs must be http or https and contain no credentials. A kind that refuses secrets refuses them in these fields too. Values inherit the record's privacy group and encryption.
- **Offline outbox.** Private groups are kept only when allowed on this device. Entries expire after 7 days, and signing out clears them (as it does the travel copy). Replay sends the base version, so a newer server record is never overwritten; a genuine clash becomes a conflict.
- **Reports.** A CSV cell can never run as a spreadsheet formula. The share copy leaves private figures out unless they're ticked. The recurring report notification carries no figures and uses discreet names when discreet previews are on.
- **Dashboards and palette.** Saved layouts are cleaned (ids, widths, limits). Palette recents keep records as kind and id, never their titles, and show them only while privacy settings allow.
- **Timeline.** Derived on the page, it never lists journals, and private groups are gated by the same setting as search.

Unchanged and respected: two-step sign-in, passkeys, sessions, encryption keys (no key was rotated or replaced), TOKEN_KEY, backups and restore (new kinds join through `RECORD_KINDS`; the backup lists are unchanged in shape), Google connections, the duplicate-send protection, and the health safeguards.

## Production and deployment
No production operation was run. Every change is additive: new record kinds (`gift`, `research`, `askchat` and others earlier in the sprint) and new settings keys (`dashboards`, `fields`, `analytics.saved[].every`, `ai.memory`), all with defaults, so existing data reads unchanged. Deploying is pushing the branch (Railway auto-deploys it). The push is left for the owner to approve.

## Owner actions
1. Approve the push of `claude/trusting-bardeen-kysq1o`. Railway deploys on push; back up first if you like (Settings → Backups).
2. Optional: make a companion key for a Shortcut (Devices & sessions), following `docs/NATIVE_COMPANION.md`.
3. When Specular HQ or Entertainment OS implements the contract: connect it, then run the Contract check on the Ecosystem page.
4. Any native iPhone build, and whether to join the Apple Developer Program, is your decision (see the doc).
