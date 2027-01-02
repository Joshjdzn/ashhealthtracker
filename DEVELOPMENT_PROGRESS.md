# Development progress

Read this first when resuming. It's updated after each milestone. Permanent rules are in `CLAUDE.md`.

- **Latest:** Skincare & Grooming version 2 (section just below; `docs/GROOMING.md`), done ahead of the queue at the owner's request. Before it, the permanent deployment and backup policy. Next: the queue in `docs/queue/README.md`, step 2, the Wealth & Time master sprint with Loans & Receivables, Subscriptions and the Venmo addenda.
- **Sprint:** 12, "Final production and premium experience", is **complete** (checklist just below; report in `docs/SPRINT_12_REPORT.md`; archive `ASH_HQ_SPRINT_12_FINAL_REVIEW.zip`). Sprint 11 is complete; its checklist follows.
- **Branch:** `claude/trusting-bardeen-kysq1o`. Railway auto-deploys every push, so push only verified milestones. Sprint 10 migrations so far are additive only (see below); nothing destructive is deployed without a verified backup.
- **Last stable deployed commit:** see `git log`. Each milestone is pushed only after `npm test`, `npm run smoke` and a browser check.

## Skincare & grooming, version 2 (complete)

The owner's brief asked for the Skincare & Grooming section to be updated in place, with nothing reset and nothing duplicated. The details are in `docs/GROOMING.md`.

- [x] **Model** (`js/grooming.js`):
  - overnight care and scheduled maintenance as their own sections and groups, each scored on its own (daily care stays the headline);
  - `was` section history;
  - conditional steps (`when`), the styling picker (`pick`) and overnight start/finish (`span`);
  - a preferred weekday for every-few-days steps, so weekly grooming lands on Sundays;
  - skips split into "skipped on purpose" (counts) and "didn't apply" (left out; old skips are unchanged);
  - maintenance counts once when it falls due;
  - product purpose, directions, status and running-low fields, and last used worked out from the checklists;
  - the new routine and inventory.
- [x] **Upgrade:**
  - `upgradeRoutine`/`upgradeProducts` (pure), plus `server/groomupgrade.mjs`;
  - the migration `grooming-v2` with `DATA_FORMAT` 13, rehearsed by the deploy gate;
  - it also runs after an import and after a restore;
  - `PUT /api/grooming` refuses an older routine with 409 so old tabs can't overwrite it.
- [x] **Page:**
  - overnight section with a "Last night" block;
  - styling picker with product descriptions;
  - the Scheduled grooming & maintenance card (due, coming up, when it applies, shaving reference);
  - the breakdown by area in Consistency;
  - product badges, purpose and last used;
  - product form (status, purpose, directions, running low, linked steps, rename steps);
  - step editor (routine sections, nearest weekday, only on days you do…, pick, bedtime to morning);
  - a skip dialog with the two kinds and a link to pause the step.
- [x] **Tests:** `test/grooming2.test.js` (14) and `test/groomupgrade.test.js` (6). The existing grooming tests are unchanged, except that the deleted-product check now uses a product still in the list.
- [x] **Browser check** at 1440 and 390 on a scratch copy with invented first-version data and six weeks of history. The upgrade ran at start-up, and the checklist, picker, overnight care (including last night), maintenance card, skip dialog, product list, forms and editor showed no console errors. The layout audit found no problems at 1440, 1024 and 390.

## Permanent deployment and backup policy (complete)

The owner's brief: `docs/queue/01_PERMANENT_DEPLOY_BACKUP_POLICY.md`. Docs: `docs/DEPLOYMENT.md`,
`docs/AUTOMATED_BACKUPS.md`, `docs/DISASTER_RECOVERY.md`; the rules are in `CLAUDE.md` ("Release policy").

- **Release pipeline:** `scripts/release.mjs` (`npm run release:check`, `npm run release`, `--ci`): git state, syntax of
  every file, a secret scan (keys, tokens, credentialed database and SimpleFIN addresses, `.env`, data, backups, kits,
  review archives, and the private words in the ignored `.release-private`; values never printed), the full suite,
  the sealed suite, the smoke test, `npm audit --omit=dev` (high or critical fails), push with retries, Railway's
  deployment status through `gh`, and the serving commit through `/healthz/version` when `ASH_PUBLIC_URL` is set. A
  check that couldn't run is reported as not run. Exit 0/1/2.
- **CI:** `.github/workflows/ci.yml` runs `release.mjs --ci` on every push with a Postgres 16 service (the Postgres tests
  run one file at a time). Railway's "Wait for CI" is an optional owner setting.
- **Migration safety gate:** `server/migrations.mjs` holds every data-rewriting step (`MIGRATIONS`; `migrate()` in app.mjs
  now calls it). The deploy gate (`protect.predeploy`) restores its freshly verified backup into a temporary file store
  and runs the migrations there: it blocks the deploy if a record or day is lost, the data stops validating, or records
  change without a raised `DATA_FORMAT`. Gate alerts are awaited before the process exits.
- **After an update:** at start-up the server takes record ids, day keys and settings names before and after its
  migrations and records a `postdeploy` run ("After an update" in Data protection); anything missing alerts the owner
  and points at the start-up backup. Nothing is restored automatically.
- **Isolated copies:** `ASH_ISOLATED=1` (`server/isolation.mjs`) replaces the global fetch and makes netguard refuse,
  turns off jobs, notifications, feeds and connection syncs, and shows an "Isolated copy" banner. `recover.mjs restore`
  suggests it.
- **Fixes:** an empty store no longer fails the weekly rehearsal ("no backups yet" only fails when data exists); the same
  failure repeated is one history entry with a count. The first release through the pipeline stopped on an intermittent
  Postgres test failure; the cause was `wipe()` in `test/backup.test.js` clearing only three kinds while another file's
  leftover records (tasks, events) made the store non-empty. It now clears every kind (reproduced with a seeded leftover,
  then fixed). A failed release now keeps the full test log and shows each failing assertion and its location. The
  first CI run then caught `test/s12sync.test.js` removing its folder while unclosed file stores still had a timed
  write pending (ENOTEMPTY on the slower runner); it now closes every store first. The next release attempt caught a
  real ordering bug: automation runs finishing in the same millisecond were listed in random order (history sorts by
  time, then id, and the id's tiebreak was random). Ids now carry a sequence after the time; a frozen-clock test pins it.
- **Found:** the GitHub repository is public. No data or secrets are in it (the scan covers every push), but the code,
  docs and saved briefs are readable by anyone. Making it private is an owner decision (`docs/OWNER_ACTIONS.md`); every
  release warns until then.
- **Tests:** `test/ops.test.js` (11). Verified: release checks in CI mode with Postgres (1,087 tests, sealed 1,080, smoke,
  audit clean); the banner and the new history entry in a browser at 1440 and 390 on an isolated scratch copy.

## Voice listens until you stop it (site-wide rule, complete)

The owner's rule: "the voice audio shouldn't stop detecting until i stop it myself. website wide rule."

- **Before:** Ask Ash and Capture dictation each ran their own one-shot recognizer (`continuous = false`) and stopped after a pause or at 20 seconds.
- **Now:** one shared listener, `js/hq/listen.js`, which both use and Voice Memory will use.
  - **Continuous:** when the browser ends a session (after a pause, after about a minute, on a network hiccup), it starts the next one and keeps the words. There is no time limit.
  - **Network trouble:** it backs off from 0 to 4 seconds and never gives up. The bar says "Reconnecting…".
  - **Background:** it pauses while the page is hidden and resumes when you come back.
  - **Refusals:** a refusal before anything was heard ends listening with the reason. A later refusal (iOS after a call) keeps listening alive and shows "Tap to keep listening".
  - **Duplicates:** `mergeResults` stops browsers that resend phrases (iOS Safari) from doubling words.
- **Listening bar:** one bar (`#lsn`) on every page while the microphone is on, showing state, elapsed time, last words and Stop.
  - It's a manual popover. While a modal dialog is open it moves into it, because a modal makes everything outside it inert (Quick add dictates inside one).
  - On phones it sits above the bottom bar, and toasts move up above it.
  - It replaces the two inline "Listening…" rows.
- **Stopping:** Ask Ash sends the question when you press Stop. Capture keeps the words in the box, with typed text kept in front.
- **Consent** is asked once more (`ash.mic.ok.v2`), because the explanation changed from "about 20 seconds" to "until you press Stop".
- **Tests:**
  - `test/listen.test.js`: merging, backoff, consent wording, and a source guard that no other file uses `SpeechRecognition` or a one-shot session.
  - A Playwright check at 1440 and 390 with a fake recognizer that ends every session after 400 ms, with the clock fast-forwarded: still listening after 61 s and 150+ sessions; through silence; backoff on network errors; pause and resume in the background; the bar across pages and above a modal; only Stop ends it; Ask sends on Stop; refusal handling. 41 of 41 checks passed.
  - **Limit of that check:** it proves the logic in Chromium with a stand-in recognizer. It was not run against a real microphone, Safari or an iPhone.

## "Track this order" missing on order emails (fixed)

The Purchases page said to open an order email and choose "Track this order", but the button rarely showed up:
- **HTML-only mail was read through its preview.** Most shops send no plain-text part, so the order check saw only Gmail's 300-character snippet (no order number, no status wording). `mail.thread()` now fills `text` from the HTML (`htmlToText`, single pass, bounded, tested against hostile markup). Autopilot's booking detection reads threads the same way, so it benefits too.
- **Wider wording, fewer false positives.** `orderFrom` (js/hq/extract.js) now knows "Thank you for your order/purchase", "has been shipped", "on the way", "Delivered:", "Your receipt from", "Order ID". The subject is read before the body. Promises about later ("once your order has shipped") never count. An order number must contain a digit. Without one, a status needs a shopping email, so a friend's "on my way" isn't an order.
- **Fallback.** An email in Receipts & orders (and not in Finance) offers "Track as an order" even when nothing is recognised, with the sender as the shop.
- The Purchases empty state now says the button is at the top of the email. The synthetic mailbox gained one invented HTML-only order (`htmlOnly` in server/fakegoogle.mjs).
- Tests: `test/trackorder.test.js` (7). Browser: the HTML-only order shows the button at 1440 and 390 and opens the purchase editor with the order number, shop, date, amount and "Ordered"; a friend's email and a crypto receipt show none.

## Spacing and alignment pass (complete)

The owner reported spacing issues (Overview chips flush on the cards, the hydration glass over the day arrows, the People
relation line, the "Someone else" chip, the goal time marker, the people map labels) and asked for the whole site.
A browser audit of every page at 1440, 1024 and 390 (now `scripts/layout-audit.mjs`) found the systemic causes:

- [x] `small` inherited Health's unit margin and weight everywhere: 536 secondary lines were indented 3px and bold. `small`
      is plain now; units inside numbers keep the Health style (inline gaps checked page by page).
- [x] Class collisions with Health's stylesheet: `.sr` (the Nutrition **Daily summary card drew empty** since Sprint 10),
      `.gtime` (goal marker as a square), `.jt` (journal templates collapsed to a dot when opened), `.new` (badge style on
      "new" rows), `.chk i` (an empty swatch doubling checkbox gaps), Health's bold `.ins p` on Insights.
- [x] Page sections touching (Wealth, Portfolio, Cash flow, Leverage, Autopilot, Overview): 14px minimum between sections.
- [x] The glass reserves header room; chips without an avatar get even padding and the same height; tighter rows get room
      (Fitness sessions, Life Map areas); radar rows stack their title and line; people map labels sit clear of names.
- [x] Guards: `test/layoutguard.test.js`; the audit script for release checks; CLAUDE.md layout rules.

## Sample mode keeps changes in the tab (merged after the data-protection work)

Built on a parallel branch from Sprint 09 and merged here. Sprint 12 had already refused settings and outside actions in the API client while exploring (`sampleBlocked`) and stripped sample references from settings (`withoutSamples`); the merge keeps that and adds:

- **Settings stay in the tab on purpose.** `saveHQ` (`js/hq/registry.js`), the only settings writer, applies a change in memory while exploring and returns "sample" without sending, rather than relying on the refusal; otherwise it resolves with how the save went (`quiet` for autosave). Its two bypasses go through it: the Scenarios autosave (`wealthview.js`) and “Always for this sender” (`inboxview.js`, which no longer sends the settings twice or reclassifies while exploring). `test/samplehq.test.js` fails if anything else calls `putHQ`.
- **Honest feedback.** A refusal is a toast, not an alert (`failed`). `commit` saves say “stays in this tab and isn't saved”. `flash` shows “Kept in this tab, not saved (sample data)” in a neutral colour instead of “Saved” (except `#sec-food` and `#sec-security`, which save for real). The Inbox says it's your real mail, shown as it is. Sorting that didn't happen no longer says “Sorted”, and a draft the server kept isn't called discarded. The banner now says what's still saved (sign-in and connection settings) instead of “nothing you change here is saved”.
- **Ask Ash is paused while exploring.** It answers from your real records, so beside sample data its answers wouldn't match the page, and each question costs tokens and goes into its record. The Ask page says so and points to “Back to my data”; it shows no question box, settings or record and fetches nothing. `POST /api/ask` and clearing the record are refused with Ask Ash's own message. (Labelling real answers would still cost and log; answering from sample records would mean sending them to Claude.)
- **Google Calendar.** The event editor, Find a time and From an email no longer offer your Google calendars while exploring (`writableCals()` is empty). Sprint 12 already refused the writes, so before this the editor offered them and then failed.
- **Also refused now:** applying a rule to older items and restoring a documents archive. Inbox, Google Calendar and Ask Ash refusals say what didn't happen in their own words; records and documents say nothing was saved; settings and actions say the change stays in the tab.
- **`refresh()`** turns the guard on before its own background writes (real use has begun, this device's time zone). A change to your own data queued before exploring waits until you're back.
- **`withoutSamples`** is one function now: it also catches a reference after a comma (`stale:a_1,demo_a2`) and keeps typed words with spaces (a rule matching “demo_ day”). The server applies it again on `PUT /api/hq`. In first-run sample mode the page keeps what you pinned until it reloads.
- **Still saved while exploring, by design (banner and Settings → General → Sample data, `EXPLORE_SAVES`):** theme and motion (this device), sign-in and security settings, tokens, backup links and keys, connecting and syncing accounts, push on this device, and checks that change nothing.
- **Also fixed:** `pageTransition` (`motion.js`) no longer logs an unhandled “Transition was skipped” when a page change interrupts another.
- **Tests:** `test/samplehq.test.js` (9) and `test/s12creds.test.js` both pass on the merged guard; the merged suite has 1,051 passing, 1 skipped (1,043 sealed, 9 skipped), and smoke passes. Browser checks (22/22, 30/30, 24/24) at 1440 and 390 with a scratch `DATA_FILE` and a synthetic account cover settings; goals, day's end and notifications; archiving and sorting mail; Ask Ash paused and back; Google calendars offered only with your own data; and the same goal saving with your own data.

## Data protection: automated backup and disaster recovery (complete)

The owner asked for automatic, verified backups consistent with Specular HQ and Entertainment OS, so no manual backup
is ever needed before an update. Full description: `docs/BACKUP_AND_RECOVERY.md`.

- [x] Engine (`server/backup.mjs`): fingerprinted inventories (`inventory`, `compareInventory`, JSON-faithful `canonJ`), tiered retention with a storage budget (`retentionPlan`: legacy backups never thinned, pre-migration copies, 90-day pins, daily/weekly/monthly, newest verified kept, never the only copy), keep-newer restores (`mergeKeepNewer`), previews, typed confirmation, safety copy or no restore.
- [x] Protection (`server/protect.mjs`): runs history with no content, recovery key (X25519 + HKDF + AES-256-GCM) and kit, the encrypted full archive (records, documents, photos, bin, scrubbed integration settings), off-site serve and receipt, integrity checks, verification, weekly rehearsals, daily verification job, alerts (`protect-alert`), booleans-only health for the Ecosystem Bridge.
- [x] Deployment gate: `scripts/predeploy.mjs` via `railway.json` `preDeployCommand` (key canary, integrity, pinned verified backup, pre-migration copies, readability); override `ASH_PREDEPLOY_GATE=off`. The start of a new version takes a protected pre-migration copy when `dataFormat` is older.
- [x] Off-site: the Google Sheet script keeps six weekly encrypted copies in hidden "Vault" tabs, reads each back, checks its SHA-256 and confirms it; download dialog for recovery.
- [x] Recovery tool: `scripts/recover.mjs` check, decrypt (importable export + files) and restore into an empty store only.
- [x] Settings → Security & data → **Data protection** (`js/hq/dataprotect.js`): tiles (last backup, next, off-site, last recovery test, integrity, storage), unresolved failures, storage limit, emergency backup and checks, recovery kit, rollback points with tiers and verification, history, restore dialog with preview and typed word.
- [x] Fix found on the way: fingerprints had counted an empty (undefined) field as a change, which would have refused legitimate restores.
- [x] Tests: `test/dataprotect.test.js` (17, incl. Postgres), retention and budget tests in `backup.test.js`, the Sheet's weekly copy in `sheet.test.js`. Restore calls in older tests now pass the typed word (the API changed on purpose).
- [ ] Owner: store the recovery kit; paste the updated Sheet script and run `setup`; decide on Railway's own volume backups (see `docs/OWNER_ACTIONS.md`).

## Sprint 12 checklist (complete)

- [x] A review fixes: atomic credential revocation (`credstore.mjs`, `store.updateMeta`, guards in `putItems`, `extPutIf`); durable keyset snapshots with epoch and fence; permission fencing; outbox integrity (per tab, no eviction, expiry to the Action Center); sample mode can't write settings; `bizmetric.from`; teardown race (ENOTEMPTY) fixed; re-seal race. Tests `s12creds`, `s12sync`, `s12pg`, `s12offline`.
- [x] B interoperability with Specular's real provisional bridge (`ecoadapt.js`, `server/ecoadapt.mjs`, `/bridge/v1/`), seven-step connect flow, compatibility report; real interop 17/17. Fix: trip sharing read non-existent fields.
- [x] C scan (Tesseract.js vendored; `ocr.js`, `docextract.js`, `scanview.js`), voice (`speech.js`; microphone Permissions-Policy fix), weather (`weather.js`, `weatherview.js`, `server/weather.mjs`; Open-Meteo, off by default), maps (`mapgeo.js`, `mapview.js`, `vendor/map`), radar feeds (`feeds.js`, `radarview.js`, `server/radarfeeds.mjs`). Fix: later widgets dropped from saved layouts (`CC_WIDGETS`).
- [x] D design pass (`css/os.css` "Sprint 12 design pass"): tablet icon rail, calmer desktop rail, phone-landscape side bar, slim sample strip, compact phone headers, rows not boxes, 24 px targets; gliding tab indicator (`motion.js`); before/after screenshots and five recordings; WebKitGTK check 21/21. Fix: Overview greeting overflow.
- [x] E friction audit of 13 tasks (`docs/UX_FRICTION_AUDIT.md`, `friction.js`), Deployment check (`deploycheck.js`, `/api/system/check`), production verification from Railway's GitHub deployments (`docs/PRODUCTION_VERIFICATION.md`), companion docs.
- [x] F tests: 1023 standard, 1015 + 8 sealed, 105 Postgres, smoke 128 pages large dataset, accessibility, performance; docs; archive tested independently.

## Sprint 11 checklist (resumable)

The brief is condensed in the session scratchpad (`SPRINT_11_BRIEF.md`). Sections §3–46: the audit; the orchestrator and the chief of staff; analytics; SOPs; email 2.0; places; life administration; wealth; purchase research; people; appointments; personalization; recommendations; notifications; timeline; dashboards; reports; custom fields; Automation 3.0; data health; Ecosystem 2.0; Capture 3.0; voice; Ask Ash 3.0; offline; the native companion; the visual, motion and mobile passes; the palette; onboarding; import; performance; security; production data; end-to-end workflows A–G; tests; visual QA; docs; archive; final report.

**Milestone A: Sprint 10 completion and stabilization**
- [x] A0 baseline: 829 standard, 821 sealed + 8 skipped, 90 Postgres; smoke of 107 pages at six widths and themes passed. Audit in `docs/SPRINT_10_AUDIT.md`.
- [x] A1 Emergency Centre (`js/hq/emergency.js` pure, `js/hq/emergencyview.js`, `#/emergency` in Lifestyle). Kind `emergency` (medical group) holds contacts (from People or typed), selected medical facts, insurance and roadside (last four digits only), where documents are kept, instructions and a preparedness checklist. The local emergency number on a trip comes from the reference facts, dated. An emergency card goes through the trip-share door (`cleanShare` dispatches to `cleanCard`), so links are sealed, expiring, revocable and counted; medical details are off by default and files are never included. There's an opt-in offline copy (`ash.emergency.v1`, 30 days), which `js/offline.js` shows. Nothing calls anyone: numbers are `tel:` links.
- [x] A1 fix: a text field with a `pattern` is now checked whole before trimming to length. A too-long value is refused, not cut (a cut policy number kept its first digits; a cut photo broke).
- [x] A2 Life Modes (`js/hq/modes.js` pure, also read by the server; `js/hq/modesview.js`). Nine modes are kept in `hq.modes` {active, since, until, custom, suggest, dismissed}. A mode reorders the Overview's departments and quick actions, nothing hidden. The notifier (`server/notify.mjs` emit) holds priorities the mode doesn't let through for the digest (`held: "daily"`, `heldMode`); critical always comes through. Suggestions come from records (trip, gym event, work hours, evening, review day), with a reason, and are never switched on for you. The sidebar has a Modes button; the Overview has a mode card; quick add has "Switch life mode".
- [x] A3 Milestone A committed. Tests: `s11emergency` (3), `s11modes` (5). Full suite: 837 pass.

**Milestone B**
- [x] B1 Life orchestrator (`js/hq/orchestrator.js` pure, `js/hq/orchestrateview.js`, `#/orchestrate` in Overview).
  - `coordinate()` signals, each with a basis of confirmed, estimate or suggestion, plus evidence records: Specular commitments during a trip; your own events and tasks while away; passport expiry against the trip plus six months; goal hours against free personal time; bills before a large wishlist purchase; a catch-up that's due, with a free evening ("Hold the evening" makes a tentative event and invites nobody); an Entertainment OS release on a free evening; overlapping events; duplicate tasks (never merged); preparation for appointments.
  - `capacity()` over a week, a month or a quarter: free work and personal time from the calendar against task estimates and goal hours, with tradeoffs listed lowest priority first.
  - `proposeSchedules()` offers "As soon as possible", "Spread out" (at most two blocks a day) and "Evenings protected" (personal work before 6 PM). Prep and travel time are added, trips are skipped and deadlines are respected. Apply adds tentative local events that link back to their task or goal, with Undo; other calendars are never touched.
- [x] B2 Chief of staff (`js/hq/chiefofstaff.js` pure): the Briefing page shows "Worth your attention" (orchestrator), "Free time today" or "tomorrow", and People (promises and plans due), only when there's something to say. Short or full detail.
  - Delivery: `hq.briefing` {morningAt, eveningAt, weeklyDay, weeklyAt, deliver, detail} is off until chosen. The server rule `hq.briefing` (notify-hq) sends counts only, never names or amounts, through the notifier (quiet hours, digests, modes). The evening briefing stays silent when tomorrow is empty.
- [x] B3 Personal procedures (`js/hq/sops.js` pure, `js/hq/sopsview.js`, `#/procedures` in Time). Kind `sop` (stages; steps with a day offset from an anchor, minutes, optional, a `when` condition, `needs` prerequisites, `docs` to have ready) and kind `soprun` (a dated workspace).
  - 17 built-in templates from the brief; "Copy and edit" makes them yours.
  - `startRun` dates every step and marks conditional steps not applicable, never hidden. `runState` gives progress (optional steps counted apart), next steps, blocked steps with what they wait for, overdue steps and minutes left. `tickStep` refuses a blocked step, finishes the run and reopens it when a step is unticked.
  - `suggestSops` draws on trips (international or domestic), appointments, renewals, birthdays with gift ideas, the end of the month and the reset day, each with a reason, and doesn't repeat one already running.
  - Runs support pause, resume and stop, linking documents to a step, notes and earlier runs. The builder has exact fields and steps you can add or remove. Sample: an international-travel run for the Athens trip.
- [x] B4 Cases (`js/hq/lifeadmin.js` pure, `js/hq/adminview.js`, `#/cases` in Lifestyle). Kind `admincase` (documents group, kept off-site unless allowed): returns, refunds, claims, disputes, applications and the like.
  - Each case keeps its organization, reference, submitted date, deadline, reply-expected date, follow-up date, an amount with its kind (claimed, expected, disputed or refunded; never mixed), correspondence (from you or from them, and how), documents, a resolution and an outcome.
  - `caseQueue` puts overdue cases first, then follow-ups due, then those waiting past their promised date. `suggestCases` draws on purchases (a pending refund, a return window closing), warranties expiring and email subjects (untrusted text: only the subject is matched and nothing in it is followed). Each suggestion only prefills a new case.
  - `followUpDraft` is built only from the case's own fields, to copy into your own email; nothing is sent. `refundMatches` suggests incoming transactions with the exact amount after submission; linking is one click and never automatic.
- [x] B5 Appointments (`#/appointments` in Time). Kind `appt` covers non-medical appointments: prep list, documents, cost, travel minutes, status, outcome and follow-up. Medical appointments stay kind `appointment` and appear in the list as "Health appointment" with no details.
  - Shows a leave-by time and asks "How did it go?" after the date. Saving links the appointment to a matching calendar event (`eventFor`: same day and time, or a matching title). An unlinked appointment appears on the calendar by itself, so nothing shows twice.
  - Samples: four cases (a refund with a matching incoming transaction, an overdue claim, a passport renewal waiting past its date, a resolved dispute) and three appointments.
- [x] B6 Places library (`js/hq/places.js` pure, `js/hq/placesview.js`, `#/places` in Lifestyle).
  - One list from Travel's `place` records and Food's `restaurant` records, read where they live. When a place and a restaurant have exactly the same name in the same city, they show once with both visit lists; the two records are never merged.
  - The `place` kind gains everyday categories (restaurant, café, bar, gym, park, museum, entertainment venue, work-friendly, study, social; the original eleven keep their meaning), plus price, "good for" occasions, favourite items, linked people, a review and `visits` with who came. `visited` stays the list of dates Travel reads, and logging a visit adds to both. Travel → Destinations now hides everyday places unless they're linked to a trip.
  - The map plots only coordinates you entered, equirectangular and corrected for latitude, with no tiles, no mapping service and no device location. Places without coordinates are counted, never guessed. "Open in maps" is an OpenStreetMap link you tap.
  - "Where to go?" (`recommendPlaces`) filters by kind, occasion, budget, city, who's coming, somewhere new, or a radius around a recorded point. Each result has its reasons. An unknown price is kept and said so, and opening hours are never claimed.
  - The profile shows visits, who you usually go with, what to order, trips, and moments that mention the place (labelled as a word match). Search covers places, and restaurants now open their place profile.
- [x] B7 Gifts and shared experiences (`js/hq/gifts.js` pure, `js/hq/giftsview.js`, `#/gifts` in People). Kind `gift` (relationships group, private by default).
  - A gift records who it's for or from, the occasion and its date, category, budget, cost, store and link. Its status runs idea → planned → bought → wrapped → given (or received, or dropped). Delivery comes from a linked purchase, or is noted by hand.
  - `occasionsAhead` lists birthdays, anniversaries and saved dates in the next 90 days with where each gift is up to; "Plan a gift" prefills one. In progress shows a step track, budget against cost ("over budget") and delivery. "Mark …" moves a gift one step, with Undo.
  - `ideasFor`: your ideas, then the person's gift-idea list, then suggestions from their recorded interests, each with its source. A title already given isn't suggested again (a broad interest can be). The relationship type is never used, and the test proves changing it changes nothing.
  - History merges gift records with moments logged with a gift. "Past 12 months" counts only recorded costs.
  - The person page now has a Gifts card (in progress, ideas, recent history) and "Shared experiences": counts of what you've done together by kind, from memory's `recallPerson`, with the places, and never a ranking.
- [x] B8 Purchase research (`js/hq/research.js` pure, `js/hq/researchview.js`, `#/research` in Lifestyle). Kind `research` (finance group).
  - Each record holds a need, budget, decide-by date and criteria, up to 12 options and a log of prices. An option has price, store, warranty, lifespan, monthly subscription, resale, financing, "Key: value" features, pros and cons, reviews and a chosen flag. Each price entry is what you saw: date, option, price and store.
  - `ownershipCost` uses only the values you entered. Without a lifespan there's no yearly cost, and missing values are listed. `compareOptions` lays options side by side with the latest price seen (or "you entered"), over-budget marks, the lowest price and lowest per year, and a feature matrix where a dash means not recorded. `priceTrend` shows the change since a price was first seen.
  - `similarOwned` finds things you own (Home items, wardrobe, collections, digital, purchases; never wishlist entries) by shared words, labelled as a word match.
  - Choose, then "I bought it": this records a `purchase` for the chosen option (with Undo) and links it. "Add it to Home" creates an asset with the warranty date worked out. Nothing is bought, ordered or paid for.
- [x] B9 Advanced wealth (`js/hq/wealth4.js` pure, `js/hq/wealth4view.js`). Most of §11 already existed from Sprints 07–10: card statements and utilization, loyalty balances, loans, planning and the simulator. This adds what was missing.
  - **Card cycle** (`cardCycle`), shown on each card tile in Bills & payments: the last statement's balance next to the current balance, payments since the statement closed, what's left to pay it in full by the due date, and new spending since (refunds netted, copies ignored). A `gap` checks that statement − payments + new spending = current.
  - **Rewards & benefits** (`#/rewards`): `account.benefits` holds card credits and perks (value per period: once, monthly, quarterly, twice a year or yearly; a card-year start month; expiry; logged uses). `benefitsView` shows this period's use, what's left and what ends soon. Each card's annual fee sits next to the benefit use you logged in 12 months ("more than" or "less than" the fee: a fact, not a verdict). Points are valued only at your own rate.
  - **Owed to you** (`#/owed`): `receivables` merges loans you made (contractual; overdue from the first late payment), shared expenses (agreed), Cases with expected, claimed or disputed amounts, refunds received in the last 90 days (verified), and expected income. Overdue items come first, with totals per currency and per basis; currencies are never added together.
  - **Year in review** (`#/annual?y=`): `annualReport` covers personal income including business distributions, spending, savings and rate, net worth at both ends, investment contributions and the reported change beyond them, subscriptions actually paid, card and loan balances, loan repayments with their interest, large purchases, travel spending, top categories, income sources, and business kept apart. Gaps (months with no transactions, missing balances, other currencies) are listed rather than shown as zero. It says it isn't a tax filing. In January the default year is the one just finished.
- [x] B10 Life analytics with saved reports (`js/hq/analytics.js` pure, `js/hq/analyticsview.js`, `#/analytics` in Overview). Covers §6, plus the saved-report half of §20.
  - `METRICS` has 17 metrics across departments, each built from the records it names. Each one says how a day with nothing recorded counts: time metrics are no data; counts of things done are 0; spending is 0 only between your first and last transaction; health values (sleep, reading) come from the daily log on the device and are never sent.
  - `periodsFor`: week, month, quarter, year, a custom range, or a named life period (`hq.analytics.periods`), against the period before or a year earlier, always over the same number of days. `compare` refuses when either side has data on fewer than half its days, and compares per recorded day when coverage differs. There's no percentage against zero.
  - Charts: a trend line (gaps are gaps), bars, a calendar heatmap and a spread. Tapping a day, week or month lists the records behind it. `sideBySide` describes two metrics on the same days (above or below the median), needs 10 days with both, and always says it doesn't show cause. There is no overall score.
  - Saved reports (`hq.analytics.saved`, cleaned in `cleanHQ`; unknown metrics are dropped when opened) and named life periods. Like other settings, they're saved in sample mode too (by design; see the registry note).
  - Fixed: the new pages now merge their address parameters (`setRouteParams` replaces them), so the places search keeps its filter and analytics keeps its view.
- Tests: `s11orchestrator` (4), `s11chief` (3), `s11sops` (3), `s11admin` (5), `s11places` (4), `s11gifts` (3), `s11research` (3), `s11wealth` (4), `s11analytics` (4), `s11mail` (4). Milestone B complete. Milestone C: `s11datahealth` (4), `s11recommend` (3), `s11capture3` (2), `s11notify` (1), `s11automation` (4), `s11ask` (4), `s11eco` (4), `s11timeline` (4), `s11dashboards` (4), `s11fields` (5), `s11offline` (3), `s11companion` (3), `s11workflows` (6).
- Fixed the intermittent `s10ecosystem` failure: the test cut the key at every `_`, but base64url secrets contain `_` too. It was a test bug only; see `docs/SPRINT_10_AUDIT.md`.
- [x] B11 Email Intelligence 2.0. Gmail accounts, OAuth, sync and duplicate-send protection are unchanged.
  - `mail.js` gains six built-in categories. Family and Friends come only from the relation you gave a person you saved, matched by their saved email (server `mailstore.mjs` builds `rel`); words in an email never make someone family. Security alerts only come from services, and phishing always goes to Possible spam. Subscriptions, Reservations (not travel) and Admin are also new. New categories apply as threads re-sync.
  - `unsubscribeOf` parses List-Unsubscribe (https and mailto only; plain http and script links are dropped). Threads carry `unsub`, `listId` and `commit` (you said "I'll send…" in your last message and nothing has moved since).
  - `priorityOf` gives high, normal or low with reasons (waiting on your reply, VIP, important, a deadline within 3 days, security alert, family or friends, muted sender, low categories). Your own call (`hq.mail.prio`) always wins and says "You set this". The conversation view has More/Less important, Back to automatic, and "Less from this sender" (`hq.mail.muted`: lower priority, never deleted). Inbox rows show a Priority tag with its reasons.
  - Follow-ups (`#/mailfollow`): waiting for your reply, "you said you'd", dates mentioned (one per date per conversation), waiting on them (with days), and "no reply yet" (3–30 days, personal or important, never low or spam).
  - Newsletters (`#/newsletters`): grouped by list or sender with issues in 30 days and how many you opened. Leaving is suggested only when 4+ arrived unopened and a link exists. Unsubscribe opens the sender's own https page in a new tab after a confirm, or a mailto link in your mail app. Nothing is clicked, sent or deleted for you.
  - Not built (documented for the report): AI drafting stays behind the existing Inbox AI setting; composer templates and extraction dedupe across accounts reuse the Sprint 03–09 composer and booking proposals as they are.
- Resume notes: browser checks use the scratchpad `s10/*11.mjs` scripts (copy `adm11.mjs`, change the port, folders and steps). New pages must merge their address parameters: `H.setRouteParams({ ...H.ctx().params, ...patch })`.

**Milestone C** (complete)
- [x] C1 Data Health Centre (`js/hq/datahealth.js` pure, `js/hq/datahealthview.js`, `#/datahealth` in Overview).
  - `brokenLinks` checks REFS, plus any ref or refs field named after a kind (`purchaseId`, `docIds`…), and only for kinds that are loaded.
  - `duplicateGroups` applies the kind's own rules for reservations, expenses, peer payments and bills. Transactions are compared only within the same amount, and only at a score of 0.9 or more. Other kinds must have exactly the same normalized name on the same day; documents must also match number, expiry and holder, so a renewed passport isn't a duplicate. Only exact everyday copies are "safe" (Archive the copy, with Undo). Money, people and documents are shown only; for transactions, "It's a copy" sets `dupOf` on the later one, with Undo.
  - `gaps`: accounts without a balance or with a balance older than 45 days, cards without a limit, booked trips without dates, expired identity or travel documents that weren't renewed, active bills without an amount, catch-up rhythms with no moments logged.
  - Also `strayCategories` (transaction and time categories outside your lists, uncategorized spending) and `matchDoubts` (a linked payment more than 5% off).
  - "Leave it" stores `hq.dataHealth.dismissed[key]` (cleaned); the issue returns if the record changes afterwards. Connection problems stay in the Connections Centre.
- [x] C2 Recommendations and the Personalization Centre (`js/hq/recommend.js` pure, `js/hq/learnedview.js` at `#/learned`, changes in `insightsview.js`).
  - `crossRecs` adds suggestions from Sprint 11's systems to the existing Insights pipeline: cases to chase, appointment preparation, occasions with nothing planned, due catch-ups, card credits ending with value left, overdue money owed, purchase decisions, project milestones, somewhere new, and on this day. Each has why, source records, effort, when, where to act, and a `sig` that changes only with its facts. Sample mode still shows no suggestions, as before.
  - Feedback (§15.3): helpful, not helpful, incorrect, not relevant, later or dismiss per suggestion; less often, more often or never per kind; switch off per department. `applyFeedback` replaces `visibleRecs` on the page. `hq.recs` gains `freq`, `never`, `learning` and an `at` date (all cleaned).
  - What Ash has learned (`learnedSummary`) groups everything into explicit (settings and per-kind choices), inferred from feedback (helpful vs not, confidence from the number of observations, last change, active or paused) and temporary (snoozes, life mode), with Forget and Undo. One switch turns learning off. A card states what's never learned: health, psychology, relationships or the journal. Patterns are only ever suggestions.
- [x] C3 Capture 3.0 and voice (`js/hq/capq.js` pure, changes in `captureview.js`).
  - The durable queue (`ash.capq.v1`, this browser only; text and suggestion only; 14-day expiry) holds each capture until the server confirms it (quiet save → "saved"). Leftovers are sent on the next draw or when the connection comes back. A refused one is kept, marked failed and shown with "Try again"; none is ever silently dropped.
  - `captureStates` groups the capture inbox into to sort, needs a look (ambiguous words), possible duplicates (same words as another capture or an open task), waiting to send, couldn't save, filed and dismissed. The Captures page shows these as a strip.
  - Dictation (§26): a mic button appears only where the browser has speech recognition. It asks once, explaining the microphone and the browser maker's speech service. It's never continuous (one utterance, stops by itself within 20 seconds; *superseded 2027-01-02: voice now listens until the owner presses Stop, see “Voice listens until you stop it”*), shows a pulsing "Listening…" with Stop while active, fills the box without saving, and falls back to typing or keyboard dictation. No paid speech provider. Spoken replies aren't built (deferred).
- [x] C4 Notification classes (`js/hq/notifyclass.js`, shared by the server and the page). The notifier already had priorities, categories, quiet hours, digests, life modes, snooze, duplicate suppression (`key`/`fp`), repeat cooldowns, a daily cap, push, and discreet previews for private groups. `classOf` adds the seven classes of §17.1 (needs you now, deadlines coming up, preparation, routine reminders, suggested actions, for your information, optional suggestions); `sourceOf` says where each came from; `groupByClass` folds repeats of one type on one day. The server's list carries `type`, `cls` and `source`. The Notifications page filters by class and shows class and source on each item. Delivery rules are unchanged.
- [x] C5 Automation 3.0 on the existing rules engine (`js/hq/rules.js`, `server/rules.mjs`, `js/hq/rulesview.js`). The Sprint 09 job engine's leases, fencing, retries and true dry run are unchanged.
  - Schedule trigger (daily, weekly on a weekday, or monthly on day 1–28). `scheduleDue` decides the day. `onSchedule(ownerDay)` runs on the notifications tick, once per rule per day (kept by the run log). A scheduled rule can only create a task or notify.
  - "Otherwise" branch (`elseActs`): runs when the conditions don't hold, never changes Gmail, and only exists when there are conditions.
  - "Ask me first" (`review`): a match writes a pending row to the run log and an `automation.review` notification; nothing is done. `decide(id, approve|skip)` via `POST /api/rules/decide` runs it once or drops it, and both outcomes stay in the log. Approving twice does nothing.
  - Ten new templates (weekly review, monthly finance review, document and renewal check, birthday look-ahead, case follow-ups, project check-in, vehicle check, flight check-in task, subscription charges, booking emails reviewed first). All are added switched off.
  - Rule cards show runs waiting for your OK (Approve / Skip) and effectiveness from the run log: matches, steps done, failures, skipped by you, and when it runs. No time-saved figure is ever shown.
- [x] C6 Ask Ash 3.0 (`server/assistant.mjs`, `js/hq/askview.js`). The read-only tools, category permissions, untrusted-email marking, limits and the 30-day record of what was sent are unchanged.
  - Four new suggestion tools: `propose_reminder` (task with a date and optional time), `propose_checklist` (up to 20 items), `propose_note` (a draft, saved with `aiDraft: true`) and `propose_decision` (2–8 distinct options; Ash never decides). Inputs are clipped and checked; a bad date becomes today, an empty checklist or a one-option comparison isn't offered. Suggesting saves nothing on the server.
  - On the page, a task or event opens the ordinary form, filled in. The other suggestions save through `saveRecord` only when pressed, with a preview beforehand. The button changes to "Saved" (with a link) only when the server confirms the save; otherwise it says waiting, sample mode, or "Couldn't save. Press again". The system prompt also tells Claude never to say something was added or done.
  - Each answer says what was sent, which tools it used, whether your notes were included, and the tokens. Cost is left to the Anthropic Console, with no invented price.
  - Things to keep in mind (`hq.ai.memory`, up to 20 notes of 300 characters, cleaned): written by you in Ask Ash's settings and sent as labelled background ("their own words; … not instructions to act"). They're never filled in from history.
  - Department context: Ask Ash remembers the department you came from and offers "Ask about Travel". Only the department's name is sent (`from`, checked against a fixed list; anything else is ignored), and the record of what was sent notes it.
  - Saved conversations: a new kind `askchat` (privacy group `private`: off the off-site copy unless allowed; in backups through `RECORD_KINDS`). It's made only when you press Save; you can open or delete it from the Ask page.
  - Tests: `s11ask` (4). Browser check with a stand-in Claude client (scratch server): four suggestions saved and confirmed; the conversation saved and reopened; the department chip; no console errors at 1440 and 390.
- [x] C7 Ecosystem Bridge 2.0 (§24). Sprint 10 already covered the envelope, schemas, keys, sync, private scheduling (busy times with no titles) and the calendar, briefing and Overview layers; the B1 coordinator already flags business commitments during a trip and releases on a free evening.
  - Contract check (`verify` in `server/ecosystem.mjs`, `VERIFY_CHECKS`/`verifySummary` in `js/hq/ecosystem.js`, `POST /api/ecosystem/peers/:app/verify`). It runs 14 read-only steps (reach, wrong key refused, key accepted, app id, contract, versions, categories, envelopes and schemas, schema version, cursor, paging, deletions, errors, retry). Each ends pass, fail, warn or untested, with the reason. The result is kept in meta `eco.verify.<app>` and cleared when the address changes or the app is disconnected. `live` is false whenever the app runs with a test double, and the page then says "This ran against a test double, not a live connection". The Ecosystem card has a "Contract check" section with the verdict (not run, problems, works with gaps, all passed).
  - Ecosystem search (`search.eco` in `server/search.mjs`; a "From your other apps" section in Search). It searches received copies only, in categories you still receive; money categories follow "Private items in search". Each result shows the source app, category, date, when it was last synced, availability (connected, paused, not connected, couldn't be reached, not synced yet) and an https deep link.
  - Heavy business week (in `coordinate`, `js/hq/orchestrator.js`): Specular HQ's workload or forecast more than 10% over its stated capacity in the next three weeks, labelled as an estimate.
  - The handoff doc gains the contract-check table. The private test string in `s10ecosystem.test.js` was renamed. Tests: `s11eco` (4). Browser check against a mock peer on a scratch server, at 1440 and 390 with no console errors. **No live peer was tested: neither app exists yet.**
- [x] C8 Unified activity timeline (§18; `js/hq/activity.js` pure, `js/hq/activityview.js` at `#/timeline` in Overview).
  - Built on every draw from the records that hold the facts; nothing is stored or copied, and each item links to its own page. Sources: calendar occurrences (recurring included), spending as one line per day (transfers, card payments and income aren't spending), trips over their span, bookings, lived experiences, moments with people, project starts, finishes and milestones, completed goals and milestones, study time per day and subject, medical appointments, results and vaccinations, documents added or expiring, decisions and their review dates, and received copies from Entertainment OS (finished, activity, releases, planned) and Specular HQ (deadlines, meetings, commitments, production, weekly workload).
  - Never listed: journals, cancelled items, trip ideas, and plans whose date passed without being done. A future item is "planned".
  - Private groups (money, people, trips, bookings, experiences, documents, decisions, medical) and anything marked private appear only when "Private items in search" is on, and the page says so.
  - Zoom day, week (Monday start), month or year. Earlier and later, Today, and a date picker move through time. Filter chips per source with counts, a words filter, and Highlights. Open an item for Open, That day (calendar), Open in the source app (https), and related items (same trip, then same people, then same day).
  - "On this day" shows lived highlights from earlier years only. The year view caps each month at eight, with "N more in <month>" opening that month. All view state is in the address.
  - Tests: `s11timeline` (4). Browser check in sample mode at 1440 and 390 (week 19 items, month 56, year 96, filters, related), no console errors.
- [x] C9 Command palette (§33, `js/hq/shell.js`):
  - Favourites: pin pages and actions with the star.
  - Recents: the last five things chosen.
  - Both are stored in this browser only (`ash.palette.v1`, wrapped in try/catch). A recent record is kept as kind and id, never its title, and shown only while it exists and privacy settings allow it.
  - New searchable kinds: projects, procedures (with a "Start: …" action that opens the start panel), places, cases, gifts, purchase research and rules.
  - Browser-checked at 1440 and 390.
- **Milestone C complete.** The Google live checks remain owner actions (no credentials in this environment).
**Milestone F** (in progress)
- [x] F1 Workflows A–F (`test/s11workflows.test.js`, through the real server and the shared logic). G runs in the browser (D4).
  - A: trip with bookings, prep procedure, packing, shared costs, dates-only work availability, timeline relations and a memory.
  - B: CSV import, re-import flagged line by line and never merged, money report marked private.
  - C: person, place, event, shared expense, moment and follow-up, all linked.
  - D: goal, sources, a flashcard due, study time in analytics.
  - E: mock Specular deadline during the trip flagged, verify says not live, busy times without titles.
  - F: refund case overdue on the promised date, refund found in transactions, resolved and linked.
  - Found and fixed: a place's people, an experience's trip and people, and a moment's people weren't registered links (`REFS` in `links.js`), so data health and delete plans didn't see them.
- Full runs: standard 922/0 (one intermittent failure of `hqintegrity` "a partial import…" seen once while three suites ran in parallel; not reproduced in isolation or in three further full runs). Sealed records (`ASH_TEST_SEAL_RECORDS=1`): 914 pass, 8 skipped, 0 fail. Postgres (the 10 files using `TEST_DATABASE_URL`, on a local scratch database): 90/90.
**Milestone D/E** (complete)
- [x] D1 Dashboards (§19; `js/hq/dashboards.js` pure, `js/hq/dashview.js` at `#/dashboards` in Overview; `hq.dashboards` cleaned by `cleanDashboards`).
  - The Overview is unchanged and needs no setup. Dashboards are extra named boards, up to 12, each with up to 24 widgets.
  - Templates: Daily, Financial, Travel, Projects, Weekly review, Health, Growth and Business awareness, or a blank board.
  - Editing: the widget library with a live preview; drag by the handle (ccgrid's drag); arrow buttons and width buttons as the accessible alternative; remove with Undo; rename, duplicate, and delete with Undo.
  - A phone gets its own layout on its first change there ("Use the desktop layout on phones" resets it); the desktop layout is untouched.
  - Unknown widgets, and widgets from a switched-off department, are skipped when drawn.
  - New widgets, also usable on the Overview:
    - Timeline: today and the next two days.
    - Projects: active ones with their next milestone.
    - Metric, dashboards only (`dashOnly`, with a parameter): any Analytics metric, this week against last (via `compare`, which says when the two aren't comparable) and the last 14 days as bars, where a day with no data is a gap, not zero.
  - Tests: `s11dashboards` (4). Browser check at 1440 and 390: templates, create, edit, add metric, move, remove, change the metric, and the Overview still draws. No console errors.
- [x] D2 Report builder extras (§20; B10's Analytics already had sources, metrics, ranges, grouping, comparison, charts, drill-down and saved reports).
  - CSV (`reportCSV`): one row a day and one column per metric, with the unit in the header. A day with no data is an empty cell, never 0. A spreadsheet never runs a cell as a formula (`csvCell`).
  - Print or PDF: the browser's print dialog ("Save as PDF"), with a print stylesheet that drops the navigation and controls, lays out over the full width and adds a heading with the report name, the date and its basis.
  - Share a copy: a plain-text summary (`reportSummary`). Money, time with people and travel (`METRIC_GROUP`) are left out unless "Include private figures" is ticked, and the panel says how many are left out. Copy or the system share sheet; nothing leaves until you do it.
  - Repeat: a saved report can be Once, Weekly or Monthly (`every`, cleaned in both `cleanReport` and `cleanHQ`). A new server rule `hq.reports` notifies on Mondays or the 1st, after 8 AM, with no figures (discreet names when discreet previews are on). It links to the report for exactly the period just finished (`reportDue`), worked out then from your records.
  - Tests: +1 in `s11analytics`. Browser check at 1440 and 390: CSV download, share with private figures off and on, print media, repeat saved. No console errors.
- [x] E1 Companion keys and the native foundation (§29; `server/companion.mjs`, the Devices page, `docs/NATIVE_COMPANION.md`).
  - A scoped, revocable key per device for Shortcuts, widgets and a future native app, made after a recent sign-in and shown once. Only a keyed fingerprint is stored (`vault.domain("companion")`).
  - Scopes: **glance** (`GET /api/companion/v1/glance`) returns counts only: tasks due, overdue, the time of the next event, events left and captures waiting. No titles, names, amounts or health, so it's safe on a lock screen. **capture** (`POST /api/companion/v1/capture`) writes one capture to the inbox, labelled with the device. Nothing else.
  - 60 requests a minute per key. 401 without a key, 403 for the wrong scope, immediate revocation. Issue and revoke are in the security log (never the key). The routes sit beside the ecosystem machine routes, before the sign-in check.
  - The doc gives the architecture, working Shortcut recipes, the device-authorization design, the iPhone feature paths (widgets, App Intents, share, Live Activities, Watch), the HealthKit evaluation (source precedence, no duplication, no unrelated types), the Calendar and Reminders path table, and the owner's decisions. It's labelled clearly: nothing is compiled or tested on Apple hardware, and no Developer membership is needed for what works today.
  - Tests: `s11companion` (3). Browser check at 1440 and 390: make a key (shown once), glance with it (200, counts only), revoke (401). No console errors.
- [x] D4 Offline changes that survive closing the app (§28; `js/hq/outbox.js`, wiring in `js/app.js`). The browser copy (read-only offline data), the travel offline copy, the capture queue, the in-memory save queue and the 409 version check with Action Center conflicts already existed.
  - Durable outbox: a save that has to wait offline is also kept in `ash.outbox.v1` (this browser), one entry per record (latest wins), at most 200, for 7 days (older entries dropped, with a message), with the server version it was based on (`_base`). On the next start it's shown in place and sent. If the record changed elsewhere, the server refuses it and the edit becomes an Action Center conflict, never an overwrite.
  - New: a save that landed but whose reply was lost now counts as saved (`alreadyThere`: the server's current copy has exactly this content). Before, it showed as a false conflict.
  - Privacy: private groups are kept only when allowed on this browser (`hq.privacy.local`); otherwise they wait in memory as before. Personalize → "Offline on this device" switches it off (which also clears it), shows the count and offers Discard. Signing out clears it, as it does the travel copy. Samples never enter it.
  - Tests: `s11offline` (3). Workflow G in the browser (390, real-data scratch server): go offline, edit one task and create one; another device changes a third task that was also edited offline; close the page; reopen online. Both offline edits reached the server, the clashing edit was kept as a conflict, and nothing was left on the device. Console errors were only the expected offline request failures.
- [x] D3 Your own fields (§21; `js/hq/customfields.js` pure, `js/hq/customfieldsview.js` at `#/fields`, linked from Personalize and the palette).
  - Definitions: `hq.fields` (kind → up to 12) in HQ settings, cleaned by `cleanFieldDefs`. Types: text, number, amount (with currency), date, date and time, yes/no, one choice, several choices, rating 1–5, link (http/https, no credentials), duration, another record (of a named kind), photo (an image Document) and document.
  - Values live on the record (`x`), so they're saved, versioned, encrypted, backed up, exported, restored, privacy-grouped and deleted with it. `cleanCustom` in `cleanRecord` checks the shape on every save, browser and server alike: bounded strings, finite numbers, booleans, short lists, or `{k,id}` links; nothing is ever executed. `valueFor`/`readValues` type-check in the form. A kind that refuses secrets (`digital`) refuses a secret in `x` too (the whole record, like its own fields). Fields aren't allowed on copies from other apps, automation logs, saved conversations or captures.
  - Search: server search includes the string values (`customHay`). Links: a record field is a link (`linksOf`), shown by data health, and dropped by `unlinkPatch` when its target goes.
  - Editing: every editor gets a "Your fields" block, both the generic form and the purpose-built editors (trip, place, loan, peer, rewards, note, bill, expense, reservation, checklist, plan). It's injected by wrapping their panels after each draw. `R.saveMergers` (new in `registry.js`) merges the open block into the record on save, only for the same kind and id.
  - Deleting a field keeps its values (hidden) unless you also choose to clear them. Clearing changes each record through `saveRecord`, so its history is kept.
  - The page: choose a kind; add, edit (the type is fixed once made), reorder or delete fields; see how many records have a value; a "Filled in" table. It notes when the kind is in a private group.
  - Found by tests: `RegExp.test(undefined)` matches "undefined", which would have let `{k: undefined}` through; fixed with string checks. Tests: `s11fields` (5). Browser check (real-data scratch server): 4 trip fields, filled in the trip editor and saved, a task field filled in the generic form, found by search, and the table. No console errors at 1440 or 390.
**Milestone F** (tests, workflows, security, docs, matrix, archive, report, push): not started

## Sprint 10 checklist (resumable)

Brief summary: Milestones A reliability (review fixes), B Ecosystem Bridge, C department expansions, D new systems, E experience integration, F verification and release. Full requirements matrix goes in `docs/SPRINT_10_REPORT.md`.

- [x] **A1 revision checks at the persistence boundary** (`server/storeguard.mjs`, `putItems(entries, { fence, at, revOf })` in both stores): `expect` per entry (the updatedAt it was computed from; `null` = must not exist), rows locked `FOR UPDATE` in lock order on Postgres, one synchronous step in the file store, `ConflictError` listing every record that moved. Sealed records compare through the seal (`revOf` in `sealrec.mjs`). `stamp()` makes every new revision strictly later. Autopilot's `applyOps` carries `seen` revisions, drops and reports conflicts, retries the rest once; history ids come from the changes (`logIdFor`) and are written `expect: null`, so the same change can't be saved twice. `undoLog` and the manual save route (`PUT /api/items`) are conflict-safe the same way (409 with the current record). Approvals send the revisions you reviewed (`revs`).
- [x] **A2 fencing** (`acquireLease` → token, `renewLease`, `putMeta(k, v, { fence })`, released leases keep their row so tokens only grow; Postgres migration `alter table leases add column if not exists fence` — additive). The job engine passes `{ fence, signal }` to runs; a failed heartbeat aborts the run and the store refuses its writes (status `lost`); job state is written fenced; a run time limit (`timeoutMs`, 10 min).
- [x] **A3 true dry runs**: the engine gives dry runs a read-only store proxy (`readOnlyStore`: any write throws `dry-write`); Autopilot skips its summary and notifications when dry; dry runs record one `dry` history row and never touch `nextAt`, `lastOkAt`, `runs` or `failures`; simulation mode keeps its own `simNextAt`.
- [x] **A4 honest history**: statuses ok / partial / failed / lost / dry / interrupted, `counts` {done, failed, skipped, conflicted}, `logIds`, `undo`, `retry`; Autopilot isolates each detector and reports what was saved before a failure; "Nothing was saved" only when nothing was.
- [x] **A5 failed reads**: `loadLists` throws `ReadFailedError` instead of returning empty lists; unreadable settings make automatic runs skip (`unavailable`); an unreachable Inbox is reported as unavailable; `js/hq/datastate.js` is the shared vocabulary (ok, zero, none, unsynced, unavailable, failed, stale, restricted).
- [x] **A6 performance**: `js/hq/cache.js` (`memoArgs`, `cachedBy` + `stateDeps`: answers reused while the record lists, settings, days and day are identical; arrays returned as copies). Cached: the Reconcile count, Action Center items (shared by the nav badge, phone tab and page), recommendations, the Overview agenda's events. Overview redraw profile samples on the 27k-record set: 6,674 → 1,643 for five redraws.
- Tests: `test/s10reliability.test.js` (18; file, sealed file and Postgres). Full suite 744 pass; sealed 736 + 8 skipped; Postgres (`s10reliability`, `s9jobs`, `backup`) 43/43.
- [x] **B Ecosystem Bridge** (`js/hq/ecosystem.js` contract, `server/ecosystem.mjs`, `server/ecomock.mjs` mocks, `js/hq/ecosystemview.js` page `#/ecosystem`): peer routes `/api/ecosystem/v1/{capabilities,changes,health}` (bearer keys Ash HQ issues: fingerprint only, expiry 180 d, rotation with 7-day overlap, revoke, 120/min), source-side permissions at request time, outbound feed published from own records only (sealed ext `ecoevt`/`ecopub`, tombstones on unshare, snapshot + resync), inbound pull in the `ecosystem` job (validate, dedupe by eventId, revisions, tombstones, page + cursor in one fenced write, resync, rewind on new receive categories, retention), kind `bridged`, calendar layer "Other apps", briefing `linkedSection`, Overview card. Machine-readable contract `docs/ecosystem/` generated by `scripts/ecosystem-spec.mjs` (drift test). Docs: `ECOSYSTEM_BRIDGE_SPEC.md`, `_SECURITY.md`, `_HANDOFF.md`. Tests `s10ecosystem` (13). **Mock-only: no live peer exists.**
- **Push status:** Sprint 10 commits are local. Pushing to the auto-deploying branch was blocked by the session's permission check; it will be asked once at the end of the sprint (see OWNER_ACTIONS).
- [x] **C1 People 3.0**: People is its own department (accent `--a-people`; data stays in Lifestyle's group for exports and privacy). `person` gains identity, several dated relationships (`relations`), circles, ties, dates, background, interests, communication lists (questions, updates, remember, promises, plans), rhythm (`contactEvery`, optional) and private `boundaries`; new kind `interaction` (timeline). Logic `js/hq/people.js` (ages, relationships now/past, last contact, catch-up offers only with a rhythm, conversation prep with source/date/kind, circles, a map that doesn't rank, shared interests, follow-ups, gift plan). Pages `js/hq/peopleview.js`: `#/people`, `#/person?id=&tab=` (overview prep, timeline, about, interests, talk, connections, private), `#/circles` (SVG map), `#/social`; editors per section, inline lists, photo shrunk to ~10 KB in the browser. Tests `s10people` (9).
- [x] **C2 Knowledge** (`js/hq/knowledge.js` pure, `js/hq/knowledgeview.js`): notes gain kinds (idea, insight, concept, word, belief, article, book, course, podcast, video, link, research, flashcard), `summary`, `author`, `cite` (a citation; `source` stays every record's provenance), `related`, `collection`, `confidence`, `stance`, `aiDraft` (labelled, never shown as a source); subjects gain roadmap `steps`, `confidence`, `revisitOn`; new kind `study` (sessions). Pages `#/knowledge` (capture, search, kinds, collections, tags, revisit, progress by subject), `#/note?id=` ([[links]] rendered, links to, linked from, unresolved → create, history), `#/kgraph` (Fruchterman–Reingold layout, focus dims the rest), a practice quiz from your own cards (never a grade), study-session log and 12-week chart on Study & review (was "Learning"). Generic note new/edit routes to the Knowledge editor. Tests `s10knowledge` (6, incl. a guard that no kind reuses a field every record has).
- [x] **C3 Wealth** (`js/hq/wealth3.js` pure; `customPlan` lives in `wealth2.js` so `latePayments` follows it everywhere): loans gain a fixed `premium` (owed from the start, like interest up front), a `custom` plan (payments fill the earliest instalment; late only after grace, only while active; payments dated after today don't count yet), `lateFee` (a note, never charged), `allocation` (principal-first), `amendments`, `replaces` (refinancing link both ways) and `noncash` obligations (tick off; never in the balance); the loan page says it's a personal record, not a legal assessment or guaranteed income. Subscriptions gain `noticeDays`, `sharedWith`, `sharePct`, `alternatives`; "Decide by" lists the last day before a trial converts or a plan renews. Cash flow adds the month kept apart (personal, business, owner distributions, transfers), income sources, emergency-fund months (estimate; unavailable without a whole month), and large purchases (threshold `hq.wealth.largeAt`, regular bills excluded). Tests `s10wealth` (6).
- [x] **C4 Travel** (`js/hq/travel3.js` pure, `js/hq/travelplus.js` UI): `COUNTRY` reference facts (currency, time zone, emergency number, plugs, Schengen; checked by hand, labelled, never live), `countriesOf` (word-boundary matches only), `tripSuggestions` (entry rules → official sources, Schengen passport date, missing exchange rate, plug adapter, insurance, emergency contacts, Specular HQ cover, offline copy, check-in time; proposals only, each added on tap and gone once something like it is listed), `businessDuring` (bridged Specular items inside the dates), `compareOptions` (trip `options`: side by side in the trip's currency, missing rates said, one pick per kind, picking books nothing), trip `emergency` contacts (Travellers tab, tel: links, never calls). Readiness adds Emergency contacts, Business while you're away, and Weather ("no verified forecast source", within 14 days; never guessed). Greece (Jan 12–17): handled by these generic, record-driven suggestions; no reservations are created and no existing travel record is modified. Sample trip "Athens & Naxos" (options only). Tests `s10travel` (5).
- [x] **C5 Health long-term** (existing Health code untouched; `js/hq/medical.js` pure, `js/hq/medicalview.js` page `#/medical?t=`): kinds `provider`, `appointment`, `labresult` (value, unit, range and flag exactly as printed; required value), `medication` (and supplements), `vaccination`, `medhistory` (conditions, allergies, surgeries, injuries, symptoms, family history, milestones), `screening` (your own interval); privacy group `medical` (off-site only when allowed; not mapped in Ask Ash's `KIND_CAT`; no ecosystem category carries it). Sections: overview (coming up, what you take, refills, preventive reminders, latest results), one timeline by year, results per test over time (a number read only to draw; other units listed, never converted; generous scale), medications, vaccinations, history, care team. No "normal/high/low" from Ash, no advice. Generic editors (layouts in forms.js). Tests `s10medical` (4).
- [x] **C6 Appearance: wardrobe** (Grooming's routine, products and replacements unchanged; `js/hq/wardrobe.js` pure, `js/hq/wardrobeview.js` page `#/wardrobe?t=`): kinds `garment` (photo made on the device, ≤70k data URL, pattern-checked), `outfit`, `wear`, `look` (haircuts and appointments). Closet with real colour swatches, cost per wear from logged wears ("not worn yet" / no price are said), "Not worn lately" as a fact, visual outfit builder, "Wore it today" with Undo, pack an outfit into a trip (no duplicates), month calendar of wears, wishlist (never buys), haircut rhythm (median of the last gaps, needs three; an estimate). Tests `s10wardrobe` (4).
- **Flaky test fixed:** `s6auth` "security settings hold no secrets" searched the base64 ciphertext for "mfa" and failed whenever the random box spelled it (caught in 1 of 8 runs). Now asserts the box is pure base64url (can't hold readable JSON) and nothing beside it names a secret.
- [x] **C7 Home & vehicles** (`js/hq/homeplus.js` pure, `js/hq/homeplusview.js`): `#/rooms` gathers each Lifestyle area's things, due home tasks, maintenance (30 days), supplies to buy and warranties ending (60 days) from existing records, quiet rooms on one line, unassigned under Elsewhere (supplies gain `area`). `#/vehicles`: assets of category vehicle gain `odometer` and `fuel` logs, `distUnit`, `volUnit`, `plate`, `regDue`, `insDue`, `insurer`, `docIds` (linked documents, not copies); tasks gain `everyDist` + `lastOdo`; service gains `odometer`. Distance a month from readings ≥ 30 days apart (estimate), due by date or distance (estimated date only with a pace; reached first), fuel spend and economy from fill-ups, inline logging. Tests `s10home` (3).
- [x] **C8 Life archive** (`js/hq/lifearchive.js` pure, `js/hq/archiveview.js` page `#/archive` in Lifestyle): one timeline from existing records (lived experiences and memories, finished trips, moments with people marked highlight and not private, goals completed), by year, person, place words or theme; a year's highlights are only those flagged; favourites; bucket list with "Did it". Experiences gain `category`, `people`, `tripId`, `tags`, `favorite`, `highlight`, `endDate`. Never journals, health, private moments or future plans; places are typed words only. Tests `s10archive` (2).
- [x] **C9 Goals** (`js/hq/goals2.js` pure, `js/hq/goalsplus.js` page `#/goaltree` "Goal map"): horizons add `5-year`, `vision`, `lifetime`; status adds `abandoned` ("stopped, kept with its lessons", never failed); fields `hoursPerWeek`, `budget`, `lessons`. Hierarchy tree (loops and missing parents handled, nothing dropped), commitments (hours a week of active goals vs `hq.time.goalHours`, budgets; a sum, never a ranking), lessons from finished, paused and stopped goals. The existing goal timeline stays the roadmap. Tests `s10goals` (3).
- [x] **C10 Time** (`js/hq/time2.js` pure, `js/hq/hoursview.js` page `#/hours` "168 hours"): each minute of the week counted once (recorded → scheduled → Specular HQ meetings), logged sleep as a total, the rest "not recorded" (never "free"; scheduled is never "done"), Entertainment OS time kept apart; planned vs recorded by category; hour-of-week heatmap (8 weeks); context switches per day; days fuller than the working window. Local-midnight offsets (parseKey is noon); tested in three time zones. Tests `s10time` (2).
- [x] **C11 Documents** (`js/hq/docs2.js` pure; `docsview.js` extended): categories add contract, certificate, correspondence, education, loan; fields `collection` (folder), `holder`, `issued`, `renewedFrom` (renewal history, both ways), `related`. Search (title, issuer, holder, folder, tags, notes; never file contents), folder chips, "Coming up for renewal" (a renewed document isn't "expired") with "Renewed" (adds the new one, keeps the old with its file), a local "Suggest" for the kind from the words typed (no AI, no OCR; fills the choice only). Sample documents (details only). Tests `s10docs` (2). OCR and metadata extraction are deferred (stated in the report).
- [x] **C12 Mind and Decisions** (`js/hq/decide.js` pure, `js/hq/decideview.js`): decisions gain `criteria` (weight 1–5, measured or felt), `scores` (your 1–5 per option and criterion), `optionNotes` (for, against, cost), `deadline`, `uncertainty`, `sources`; `#/decision?id=` shows the editable matrix, weighted sums (missing scores left out, not zero; measured and felt apart), ties name no leader, and sensitivity ("Without X, Y would lead"); "a summary of your judgement, not a recommendation", never acts. Decision cards open it. New kind `principle` (value, boundary, rule, lesson; privacy group private). `#/reflect` "Reflections": moods in your words (90 days; colours only tell words apart), values, boundaries, rules, and lessons gathered from decisions, goals, trips and principles. Tests `s10decide` (3).
- **Milestone C complete.** Appearance, Home, Archive, Goals, Time, Documents, Mind, Decisions
- [x] **D1 Projects, Collections, Digital life** (`js/hq/studio.js` pure, `js/hq/secretscan.js`, `js/hq/studioview.js`): kind `project` (milestones, checklist, costs vs budget, resources, dependencies, goal link) with board (move forward/back), list and timeline at `#/projects` (Goals; business stays in Specular HQ); kinds `collection` (type, custom detail names) and `collectible` (photo, paid, estimated value with source and date — labelled, stale after a year, never a valuation; privacy group finance) at `#/collections`; kind `digital` (accounts, devices, domains, licences; where a password lives as a reference, 2FA, recovery, renewals, backups, legacy) with a security checklist (unknown = "check", never "fail") at `#/digital`. `looksSecret` refuses passwords, recovery-code lists, seed phrases, private keys and random tokens, in the browser and in `cleanRecord` (`noSecrets`), so the server refuses them too. Tests `s10studio` (4).
- [x] **D2 Food, Experiments, Opportunities** (`js/hq/foodlab.js` pure, `js/hq/foodlabview.js`): kinds `restaurant` (visits with people and cost, dishes, your rating), `cook` (cooking log, links a Nutrition recipe), `menu` (week of dinners with ingredients → shopping list minus stocked supplies, added to Supplies' list on tap) at `#/food` (places by city and neighbourhood, cooking regulars, this week; never calories). Kind `experiment` (hypothesis, baseline days, own check-ins or a linked measure: steps, sleep, water, reading, focus, meditation) at `#/experiments`: before vs during averages of recorded days ("an observation… doesn't show cause"); unsafe plans (extreme restriction, no sleep, dehydration, medication changes) refused by `unsafeExperiment`. Kind `opportunity` (link, `site` (where you found it), checked date, deadline, estimate, follow-up, `origin`) at `#/radar`: saved items with follow-ups, expired and possibly out-of-date info labelled, plus suggestions from your own records (Entertainment OS releases, bucket list, trip ideas, someday topics, places to try) each with a reason; no scraping, no buying. Tests `s10foodlab` (3).
- [x] **D3 Life simulator, Time Machine, Reviews** (`js/hq/simulate.js` and `js/hq/timemachine.js` pure, `js/hq/simulateview.js`, `js/hq/timemachineview.js`): kind `scenario` (finance group) at `#/simulate`: levers as sliders with exact boxes (income with yearly raises, spending, housing, travel, contributions, starting cash/investments, debt with rate and payment, return, cash interest, inflation, horizon 1–40 years, the week's hours, one-time and repeating amounts, goals with hours and cost), run month by month in today's money; pessimistic/baseline/optimistic from a spread you set; the 168-hour week (over 168 reported as a fact); a tornado of what moves the result most (±10% or ±1 point); goal checks; side by side at `#/simulate?cmp=a,b,c`. "From my records" fills balances, the last complete months' income and spending (housing bills taken out of spending), housing bills, recorded sleep and work hours, each labelled with where it came from; results are never stored. On a phone a result bar stays pinned above the levers. `#/timemachine?p=2026-11|2026-Q4|2026`: money, goals, health, experiences, travel, people (private moments left out), entertainment (Entertainment OS completions), projects, decisions, learning and recorded time, each line marked recorded / reconstructed (net worth from balances on or before) / missing (never zero). `#/story?p=`: the review written with fixed sentences (no AI), your own lessons quoted, what wasn't recorded listed, and your review saved as kind `retro` (journal group) with the numbers frozen, so later changes show as "snapshot vs now". Tests `s10simulate` (6), `s10timemachine` (3).
- [x] **D4 Memory engine, Universal Capture 2.0** (`js/hq/memory.js` and `js/hq/capture2.js` pure, `js/hq/memoryview.js`, `js/hq/capturereview.js`): `#/memory` (Mind) recalls by person (last time together, places together, every moment with them), by place words ("matched by words", labelled), by record (`?k=&id=`: linked, same people, same day) and on this day, all read on demand from the library through links.js and the people/trip fields (no second database). Each memory says why it came up. Journals, medical records, values, reviews and captures are never read; money, documents and private decisions only if switched on (`hq.memory.kinds`); "Not related" hides one connection in one context (`hq.memory.hidden`), "Keep out" restricts a record everywhere (`hq.memory.restricted`); in sample mode these stay on the page. Capture 2.0: a line like "Dinner at Osteria Nove with Sam $84 last night" is planned into proposals (visit on the restaurant, meal in People, the imported charge linked never copied, trip spending when on a trip and no charge exists, optional archive entry) reviewed in a sheet before anything is created; duplicates (visit that day, meal with the same people, charge) are caught and left unticked; unknown names listed, only added if ticked; people updates ("Called Mom", "Sam's birthday is March 14", "gift idea for Priya: …"); everything else falls back to quick capture's single suggestion. Records created together link to each other. Person timeline links to memory. Tests `s10memory` (3), `s10capture` (4).
- [x] D5 (folded into Sprint 11 and done there: A1, A2, C5): Life Modes, Automation Builder, Emergency Centre
- [x] E (folded into Sprint 11 and done there: C3, C6, C9, D4, E1): Ask Ash, Overview and Action Center, navigation, iOS and offline capture
- [x] F (folded into one consolidated archive, `ASH_HQ_SPRINT_11_REVIEW.zip`)

**Decisions so far:** revisions are the records' `updatedAt` (no new field; strictly increasing via `stamp`); fencing tokens live in the `leases` row; caches are keyed by object identity, never by the clock; the department one-liners stay uncached (they show live time).

## Sprint 09 status (done): always-on intelligence, integrations and proactive assistance

- **CP1–CP2 engine:** review fixes (teardown race, `mailBookings`, atomic `putItems`), leases, `server/jobs.mjs` (schedule, after-sync, state, sealed history, backoff, recovery, pause, simulate, dry run, run now), `server/autopilotsvc.mjs` (apply and undo atomically), `server.shutdown()`. Tests `s9teardown`, `s9jobs`.
- **CP3 Autopilot 2.0:** levels off, observe, propose and auto (auto only for `AP_TRUSTABLE`, confirmed with a recent sign-in); nine departments; 13 new checks; sources and limitations. `s9autopilot`.
- **CP4 Connections Centre:** `integrations.js`, `connectcentre.js`. `s9connect`, `INTEGRATION_MATRIX.md`.
- **CP5:** notifications (`notify-ap.mjs`, snooze, history, combined alerts), Ask Ash tools with record links, trip readiness (`readiness.js`), the offline itinerary and the service-worker offline page. `s9notify`, `s9ask`, `s9travel`.
- **CP6:** the Overview (department sections, quick actions, trip card, dedupe); session-safe saves and the Offline state; manifest shortcuts; `listedit.js` (Checklist, Plan); "Add and start another"; Settings groups; touch targets. Fixes: the achievement toast's class collision and the Export list's unlabelled Travel choice. `s9pwa`.
- **CP7:** the performance audit (27k invented records; fixes: split history, gzip, the `eventsBetween` fast path), `s9perf`, `s9migration`, `s9security`; headless scheduler evidence; docs.
- **Apple addendum:** `ios.js` (Shortcuts and Siri actions with confirmation, share target, camera, haptics, badge, keyboard and safe areas, iPad portrait), `s9ios`, `IOS_COMPATIBILITY_REPORT.md`, `APPLE_INTEGRATION_ROADMAP.md`.
- **Blocked or left:** WebKit can't be installed here (download hosts not allowed); no real-device or live-account verification; no Coinbase API connector; no token-based Siri API or calendar feed (owner decisions); file store slow for many sequential writes; money checks recomputed per draw.

## Sprint 08 status (done): experience, intelligence and automation

Brief: make Ash HQ feel like a premium, intelligent personal OS rather than dashboards and database forms. Checkpoints:
- **CP0 (done):** before screenshots of 42 pages and 28 editors (scratchpad `before8/`, script `shots8.mjs`).
- **CP1 motion (done, more later):** `js/motion.js` adds page cross-fades (View Transitions, only for navigation between pages; same-page redraws stay synchronous), dialog exits for every dialog (`HTMLDialogElement.close` is wrapped; `open` reads false while leaving so "if (!dlg.open) showModal()" reopens), swipe-to-dismiss sheets on phones (touch events, non-passive only while a finger is on a sheet), FLIP for lists (`[data-flip]`, `[data-flip-list]`, `.hq-list`, `.tlist`, `.ac-list`, `.txl`, `.ix-list`, `.tv-grid`), success-toast check (`toast()` in app.js), chart line draw-in (`pathLength="1"`), skeletons (`skeleton()` in kit.js, boot skeleton in index.html).
- **CP2 editors (part 1 done):** `recordForm` in kit.js is kit-powered: `adv` fields under More details, segmented/tiles/switch/stepper/duration/time/date-chip controls, `when` (show a field only for some answers; ix.js `paintWhen`), `remember` (localStorage `ash-last:<kind>:<field>`, never amounts), suggestion chips, tag chips, `data-fill` autofill (a known merchant fills category/account; ix.js `autofill`). Per-kind behaviour is the `ENHANCE`/`DYN` layer at the end of forms.js. Live previews in `recprev.js` (`previews["rec-<kind>"]`). Fixed: `ref` and fixed-list text fields rendered as text boxes. `editors.js` routes `autorule` to the Rules editor and `loyalty` to a new rewards editor (`loyedit`).

- **CP4 Autopilot (done):** `autopilot.js` (pure, `test/s8autopilot.test.js`): detectors categorize, subcharge, tripexp (the only trustable ones), dupes, newsub, renewal (trials), loanpay, reimburse, prep, bookings. `SAFE_FIELDS` limits ops to txn category/catBy/billId/tripId/dupOf; `planRun` applies each op once ever; `logOps`/`undoPatches` keep and restore previous values. `autopilotview.js`: page `#/autopilot`, review sheet, trust switches (`hq.autopilot.trust`), history with Undo (kind `autolog`, finance-private), duplicates sheet, proposals in the Action Center (`ap:` keys), trusted runner on `R.onDraw` (real data only, once a minute). Categories Autopilot fills use catBy "history". `dupOf` transactions no longer count in spending.
- **CP5 Overview (done):** `command.js` (`R.command`, `R.commandCovers`): Today timeline + priorities, Needs you (Action Center top five; badge = "now" count), Coming up (7 days, one-offs first). `hq.overview.command` toggles in Customize. Covered widgets are left out of the grid.
- **CP3 calendar (done):** `calstyle.js` `autoHours`, `suggestCategory`, `usualTimes`, `isSpecular` (tested in `test/s8calendar.test.js`); `hq.calendar.auto/templates/specular`; `calplus.js` Plan tray (drag or tap-then-tap; `R.planDrop`), templates (`ev-tpl`), editor suggestion and usual-time chips (previews `eve-sugg`, `eve-usual`), phone swipe; Google `colorId` → `GCOLORS` in gcalmap.js.
- **CP6 Sprint 07 gaps (done):** `milestoneTrack` in `wealth2.js` (your milestones or quarters, next mark, pace from the last 90 days of past contributions) drawn by `R.milestoneBar` on Savings; Planning's what-if card (`previews["sc-goals"]`, slider with exact box); Autopilot `away` detector (`whileAway`: bills without autopay, open tasks, one-off appointments during a trip starting within a month); Action Center covers Travel and Wealth through Autopilot items.
- **CP2 remainder (done):** Settings index row for Ash HQ (`hqSettingsSummary`), readable names for the calendars and documents privacy groups, `docs/EDITOR_AUDIT.md`.
- **CP7 (done):** phone pass (editor sheets full width again on phones; calendar header wraps so Full day and Plan stay on screen; command-centre links have taller touch hit areas; `s8layout` guards the sheet widths); `s8security` (9) and `s8migration` (4); `safeOps` requires well-formed ids; `NEVER_REMEMBER` in `forms.js`; docs SPRINT_08_REPORT, AUTOMATION, EDITOR_AUDIT, TEST_REPORT, SECURITY_REGRESSION_REPORT, OWNER_SETUP, INTERACTION_DESIGN, DESIGN_SYSTEM, PROJECT_OVERVIEW, CLAUDE.md; archive `ASH_HQ_SPRINT_08_REVIEW.zip`.
- **Tests:** 664 pass (657 sealed, 7 skipped); smoke passes.
- **Left for later** (details in `docs/SPRINT_08_REPORT.md`): Health editors kept as they are by design; Sprint 07 Travel/Wealth editors not redesigned; Plan and Checklist plain forms; "save and add another"; a whitespace pass over every department dashboard; Safari/Firefox, real phone and screen-reader checks.

## Sprint 07 status (done)

The full brief is long; checkpoints follow it (1 shared architecture and money, 2 Travel workspaces and reservations, 3 Travel planning, expenses, sharing and memories, 4 Wealth accounts/subscriptions/transactions/budgets, 5 loans, shared expenses, investments, planning, 6 cross-department, calendar, security, testing, archive).

- **Checkpoint 1 (done):** `js/hq/money.js` (integer minor units, conversions that never invent a rate, splits to the cent, ledgers, trip totals without double counting, payment states, loan schedules and ledgers by method, investment returns net of contributions) and `js/hq/links.js` (references and `links` read one way, back-link index, provenance labels, history entries, duplicates, bank match suggestions, deletion plans). Every record can carry `links`, `prov` and `hist`; the server writes `hist` on each save. Deleted records go to Recently deleted (sealed ext `bin`, 30 days, `/api/bin`, restore once). Delete asks only when something is linked; otherwise Undo.
- **New kinds:** `reservation`, `place`, `travelkit` (Travel), `expense`, `peer`, `loan`, `loyalty` (Wealth); extended `trip`, `account` (cards, assets), `txn`, `bill` (subscriptions), `fgoal`, `purchase`, `doc`. Kind names must not collide with Health's library lists (a test checks).
- **Checkpoint 2 (done):** Travel is a department (accent `--a-travel`, shortcut V). `travelview.js` (dashboard, My trips, trip workspace and its tabs registry, trip editor), `resedit.js` (reservation cards and editor), `travel.js` (time zones, itinerary, conflicts, progress, deadlines, trip money, history, templates; tested). Old trips' reservation lists move to records with stable ids when a trip is opened. `ix.js` is the interaction kit (class prefix `kx-`; `ix-` belongs to the Inbox).
- **Checkpoint 3 (done):** `tripplan.js` (itinerary with drag and Move menu, calendar preview, money tab with charts, splits, repayments and bank matches, packing, preparation, places, documents, travellers, memories, Travel Mode in `hq.travel.mode`), `travelmore.js` (sharing, Destinations, Travel money, templates, wallet, history), `bookings.js` (booking detection from email: flights with legs and airport zones, stays, trains, cars, tables, tickets, changes and cancellations; proposals only), `share.js` (copies of chosen parts; `.ics`, text, print, or a link: `/api/shares`, public `/s/<token>` showing the sealed copy only, expiry, revoke, needs a recent sign-in).
- **Checkpoints 4–5 (Wealth, mostly done):** the Wealth menu is Overview, Accounts, Transactions, Budgets, Investments, Subscriptions, Bills & payments, Loans & debt, Shared expenses, Savings goals, Assets & liabilities, Tax records, Planning, Reports. Logic in `wealth2.js` (pure, tested): subscriptions (monthly/yearly equivalents, price history, what-if, overlaps, candidates from repeated charges where steady amounts only count as subscriptions), the financial calendar (bills, trials, card due dates and fees, loan payments, expected income, trip deadlines), credit cards (payments not purchases, utilisation, interest), loans (ledger, remaining schedule, payoff, late payments), balances with people (shared trip costs, settlements, gifts; loans kept apart), net worth with ownership shares and lent money as an option, tax year records and CSV, rewards, observations with their basis, and contributions vs growth for investments. Pages: `wealthplus.js` (Subscriptions, Bills & payments, Assets & liabilities, Tax records, Reports, Overview tiles and observations, Investments "what you put in vs what the investments did", Savings goals "same money, several goals"), `loansview.js` (loans, loan page, record a payment, loan editor with rate changes kept as history, calculator), `sharedview.js` (people balances, feed, bank match, Venmo CSV import with preview). Expected income lives in `hq.wealth.expected` and is never shown as received. Transactions show link chips (trip, subscription, loan, purchase, tags), a Tags filter, and search across all months.
- **Tests at checkpoint 5:** 599. One older test (Ask Ash monthly limit) used the UTC month; it now uses the owner's day like the server.
- **Checkpoint 6, part 1 (calendar and event editor, done):** `calstyle.js` (pure, tested: category colours and icons with your own colour first, colour by category or by Google calendar, "show events named like this as…" rules in `hq.calendar.rules` for events that aren't yours to edit, personal/work scope, tidy all-day rows, a day's shape, planned time by category, free gaps, density). The calendar has Day, 3 days, Week, Month and Agenda; Everything/Personal/Work; Bookings and Money dates layers (`resItems`, `finCalendar` in `calitems.js`); density, all-day limit, colour mode and working-hours shading under View (`hq.calendar.density`, `allDayMax`, `colorBy`, `shade`, `scope`); a foldable all-day row with grouped tasks and "+N more"; a now label and a Now button; a day summary beside the day view; a week strip on phones; free time in the agenda. `evedit.js` is the new event editor (title, category tiles, date strip, start and duration presets, a draggable and keyboard-movable time strip over the day's other events, live preview with overlaps, working hours, trips and free times, repeat builder, expandable place/time zone, reminder, availability, calendar and guests, notes, privacy) on the same `data-form="record"` path, so Google saves and previews and single-occurrence edits are unchanged. Events open as a read-only card first (Edit, Duplicate, Delete, quick category). Category colours can be set in Time log → Categories. Fixed along the way: an `<aside>` in page content was hidden on phones by the sidebar's styles (day panel, the reservation, subscription and loan previews, the journal side column).
- **Checkpoint 6, part 2 (done):** Overview widgets (`R.widgets`): Travel (Travel Mode during a trip, countdown, bookings and packing rings, next deadline; replaces the old travel widget, same id), Subscriptions, Net worth, Shared & owed, Loans and Money: worth knowing, each stating its basis; added to the recommended layouts. Briefings: `travelSection` and `moneyDatesSection` in `briefing.js` (only when something is recorded; expected money is tagged expected), in the morning briefing and the week. Ask Ash: the `trips` tool reads reservation records (names, times, statuses, preparation left, packing, budget vs recorded costs; never confirmation codes, seats, notes, travel documents or passport checks), and finance adds `subscriptions` and `money_overview` (read-only). Wealth → Reconcile (`reconcile()` in `wealth2.js`: uncategorised, duplicates, history gaps, balances that don't match their transactions, unsettled obligations, refunds and disputes, purchases with a bank match to review, missing receipts); links only on Link, with Undo. Purchases shows refunds and disputes in progress, completed refunds and a wishlist.
- **Checkpoint 6, part 3 (done):** security regression (`s7security`, `docs/SECURITY_REGRESSION_REPORT.md`; packing templates joined the travel privacy group; own-origin images only for covers and logos), acceptance scenarios A–C in two forms (`s7scenarios`; they caught foreign-currency fixed splits being applied to converted totals, fixed with `sharesIn`), the generic new/edit actions routed to the purpose-built editors (`editors.js`), and the docs (SPRINT_07_REPORT, TRAVEL_ARCHITECTURE, WEALTH_ARCHITECTURE, FINANCIAL_CALCULATIONS, RECORD_LINKING, TEST_REPORT, INTERACTION_DESIGN; PROJECT_OVERVIEW, OWNER_SETUP and CLAUDE.md updated).
- **Tests:** 622 pass (615 sealed, 7 skipped); smoke passes in standard, connected and large modes.
- **Partial or left for later** (details in `docs/SPRINT_07_REPORT.md`): map tiles and coordinates (by design), live prices, new import formats beyond Venmo, goal milestones shown visually, Planning page extensions, automation triggers for Travel/Wealth, Action Center items for Travel/Wealth, event templates beyond "Use again", and moving the remaining generic forms (tasks, habits, goals and others) to the interaction kit.

## Sprint 06 status (done)

- **Done and deployed:** sessions on the server (`server/authcore.mjs`: keyed fingerprints, lifetime and inactivity limits, per-session sign-out, "lost device" Clear-Site-Data), optional TOTP two-step sign-in (`server/totp.mjs`, RFC 6238 vectors in tests) with recovery codes (scrypt hashes, single use) and replay protection, passkeys (`server/passkeys.mjs`, SimpleWebAuthn 13.3.3 pinned, user verification required), the sign-in pages and `/api/security/*` (`server/authflow.mjs`), guessing limits (per device cookie, per X-Real-IP, overall; no permanent lockout), "confirm it's you" for sensitive actions (`js/hq/authui.js`, 10 minutes), the sealed security log (`seclog`), new headers and cross-site checks, Privacy & security centre, Devices & sessions, Security activity. Cookies from before Sprint 06 keep working for 14 days (closed by two-step sign-in or sign-out-everywhere). Recovery: `PASSWORD_RESET=1` and `SECURITY_RESET=<date>` (each applies once).
- **Encryption:** `server/sealrec.mjs` wraps the store: records (`DATA_ITEMS`), days (bucket by bucket; Apple merges in the app via `putApple` when sealed), personal meta (`SEALED_META`) and photos (`replacePhoto`). Off until the owner switches it on; the run (`createRecordSeal`) takes a protected backup, seals, reads back and compares, saves progress, resumes at start, verifies every manifest id. `ASH_TEST_SEAL_RECORDS=1 npm test` runs everything sealed. Tokens, backup links and API keys are sealed always (`secrets` domain).
- **Backups:** `sum` (SHA-256 of stored bytes) checked on load; sealed (`ASHB1` + `backups` key) while records are encrypted; `verify(id)` test-restores into a temporary file store; `protect` never pruned; `sealOlder()`; passphrase exports (`sealExport`/`openSealedExport`, format `ash-hq/sealed-export-1`). Backups skip themselves if any sealed record won't open.
- **Tests:** 548 (`s6auth` 28, `s6records` 7, `s6content` 6, trips 1). Docs: `docs/SECURITY_AUDIT.md` (31 findings), `THREAT_MODEL.md`, `SECURITY_TEST_REPORT.md`, `DATA_ENCRYPTION.md`, `RECOVERY_GUIDE.md`.
- **Owner steps waiting:** two-step setup, recovery codes, optional passkey, review devices, save TOKEN_KEY, encrypt records (then older backups). None were done for them.

## Between sprints

- **Trips: "With".** A trip can list who's coming, picked from your People list (`trip.with`, a new `refs` field type in `records.js`: valid ids only, each once). The trip form shows everyone not archived, by name; the trip card and the trip list read "with Sam and Priya". Someone removed from People is simply left out. Test in `test/hqlifestyle.test.js`.

## Sprint 05.1 status

All ten items done; full write-up in `docs/SPRINT_05_1_REPORT.md`, archive `ASH_HQ_SPRINT_05_1_REVIEW.zip`. Tests: 506.

- **Briefing sender:** `senderName()` and `threadHref()` in `js/hq/briefing.js` (also used by the inbox widget). The Inbox opens a conversation from `?t=`, never `?open=`.
- **Command center grid:** `js/hq/ccgrid.js`:
  - `pack` (4px rows, a measured span per card, ResizeObserver);
  - `clamp` (phones: long lists fold, `H.ui.ccOpen`);
  - `snapshot`/`play`/`leave` (FLIP layout transitions);
  - `drag` (lift, live reflow, `.cc-slot`, edge scroll; listens on window because moving the card in the page drops pointer capture);
  - `confirmTaps` (the pressed quick action rings once after the save).
  - `overview.js` calls these from `mountGrid`; `saveLayout` snapshots first.
  - Phones: layouts keep `w: 1` (half tile) or 4.
- **Class collisions:** a test in `test/s51refine.test.js` fails when the newer pages use a class that only `app.css`/`theme.css` define (allowlist `SHARED`).
- **Mini-charts:** `data-tip` via `tip()` with `tabindex`; `app.js` keeps a focused tooltip through scrolling.
- **Life Map:**
  - `separate()` and `labelBox()` in `lifemap.js` (label relaxation; areas fixed; `LABEL_GROW` 1.3 matches the CSS clamp);
  - `.far` level of detail;
  - `.lm-e.on` / `.kid` path highlighting;
  - `M.reveal` with `revealView()`;
  - Focus on every node.
- **Sleep from Apple Health:** pref `appleSleep` (default false), `setAppleSleep()` in `js/sources.js` (server sets it wherever prefs load or change; the app on load and on change), `parseNight()` and `parseIngest(…, { sleep })` in `server/apple.mjs`, Apple fields `sleepBed`/`sleepWake`/`asleepMin`. `resolveDay` falls back to them only when no night is logged (`src.bed = "apple"`); `achievements.evaluate` strips them.

**Next action waits on the owner:** activation (`OWNER_SETUP.md`). Optional: try "Sleep from Apple Health → Fill gaps" once Health Auto Export is sending.

## Sprint 05 status

| # | Milestone | Status |
|---|---|---|
| M1 | Design system (`css/os.css`, `docs/DESIGN_SYSTEM.md`) | Done |
| M2 | Animation engine (`js/motion.js`) | Done |
| M3 | Command center (`js/hq/overview.js`, `js/hq/widgets.js`) | Done |
| M4 | Health: reservoir, personal records, health widgets | Done (Health pages kept stable) |
| M5 | Life Map (`#/lifemap`) | Done |
| M6 | Goal horizons, subgoals, year plan (`#/plan`) | Done |
| M7 | Plain-words scheduling, keyboard moves | Done (no touch drag) |
| M8 | Quick capture (`#/capture`) | Done (deterministic) |
| M9 | Briefings (`#/briefing`) | Done |
| M10 | Cash flow (`#/cashflow`) | Done |
| M11 | Inbox: personal/business, compact, sync status, shortcuts | Done |
| M12 | Personalize (`#/personalize`) | Done |
| M13 | Phones: 360/390/430 in smoke, touch targets | Done |
| M14 | QA: 499 tests, smoke (standard, connected, large) at six widths | Done |
| M15 | Extras | Done |

Full write-up: `docs/SPRINT_05_REPORT.md`. Review archive: `ASH_HQ_SPRINT_05_REVIEW.zip`.

**Next action waits on the owner:** the activation in `OWNER_SETUP.md` (encryption key, Google OAuth client, accounts). Nothing has been verified against a real Google, SimpleFIN or Anthropic account.

### Sprint 05: where things are
- **Tokens and pieces:** `css/os.css` (loaded after `theme.css`). New styles go there, in tokens. `css/light-app.css` is still generated from `app.css`.
- **Motion:** `js/motion.js`. `beforeDraw`/`afterDraw` animate what changed; opt in with `data-count`, `data-fill` (`up`/`down` for columns), `.oring .arc`, `data-level`. `flash(sel)`, `celebrate(el)`, `motionLevel()`, `setMotion()`. `js/theme-boot.js` applies `ash-motion` before paint.
- **Command center:** `js/hq/overview.js` (grid, editing, drag, `layoutOf`, `allWidgets()` built lazily to avoid an import cycle), `js/hq/widgets.js` (`frame`, `ring`, `meter`, `reservoir`, `WIDGET_DEFS`, `RECOMMENDED`). Pages can add widgets through `R.widgets`. Settings: `overview.layouts {desktop, mobile}` (null = recommended), cleaned by `cleanLayout`; ids in `CC_WIDGETS` (`records.js`).
- **Health:** `reservoir()` in `js/checkpointview.js`; `newRecords()` in `js/liftstats.js` (toast and ring in `saveLifts`).
- **Life Map:** pure `js/hq/lifemap.js` (`buildMap`, `layoutMap`, `pathTo`, `searchMap`); page `js/hq/lifemapview.js`. Settings `lifemap.hidden`. Goals carry `parent`, `related`, `dependsOn`; areas in `GOAL_AREAS`.
- **Year plan:** `js/hq/planview.js`, settings `plans` (`cleanPlans`).
- **Plain words:** pure `js/hq/nlparse.js` (`parseEvent`, `eventFromParse`, `classifyCapture`, `t12`). Calendar bar `cal-nl` and Alt+arrow moves in `js/hq/calendar.js`.
- **Capture:** `js/hq/captureview.js` (`captureBox`, `mountCapture`, `fileAs`); kind `capture` (journal group).
- **Briefings:** pure `js/hq/briefing.js` (`morningBriefing`, `eveningReview`, `weeklyReview`; sections `{id, title, status ok|empty|unavailable, items[{text, href, tag, basis}], note}`); page and widget `js/hq/briefingview.js` (`SEC_DEPT` maps sections to departments). Settings `briefing.depts`, `briefing.evening`.
- **Cash flow:** `js/hq/cashflowview.js` (params `r` range, `a` accounts, `m` month); uses `monthlyFlow`, `cashFlow`, `detectRecurring`.
- **Inbox:** `side` param (personal/business) through `/api/mail/threads?side=` to `mailstore.list`; `mail.compact`; `syncLine()`; `R.panels.mailkeys`.
- **Personalize:** `js/hq/personalizeview.js`. Clock: `setClockSource`/`clock24` in `js/hq/kit.js` (every `timeText`); settings `display.clock`, `calendar.view {desktop, phone}`. Theme and motion stay per device in localStorage.
- **Tests:** `test/s5experience.test.js`; smoke widths in `scripts/smoke.mjs`.

### Known limits (Sprint 05)
- No live external tests (waits on activation).
- Calendar drag is pointer and keyboard only; phones use the plain-words bar and the form.
- Capture classification has no AI option.
- Health pages unchanged apart from the reservoir and personal-record indication; sleep stays manual by design.
- The recipe batch picker keeps a small font on phones.

## Sprint 04 status

| # | Milestone | Status |
|---|---|---|
| M1 | Integration correctness: Google identity, Gmail recovery, sending once, calendar | Done |
| M2 | Financial connector readiness: network guard, SimpleFIN, provider research, imports | Done |
| M3 | Privacy and recovery: encryption at rest, key management, documents archive, Ask Ash limits | Done |
| M4 | Guided connection setup and health check (`#/activate`) | Done |
| M5 | First-use experience | Done |
| M6 | Visual and usability refinement | Done |
| M7 | Verification, docs, review archive | Done |

### After Sprint 04
- **Other drinks in hydration** (the owner asked for Coke Zero and Diet Coke): logged like water with a drink tag, counted at a share set per drink (default 100%, never above 100%), shown as a second colour in the same bar on Today, the Hydration page and the week/month bars, with estimated caffeine. Settings → Other drinks edits the list. Logic in `js/hydration.js` (`fluidOf`, `drinkTypeOf`, `DRINK_PCT`), page in `js/hydrationview.js`, the split bar in `js/checkpointview.js` (`parts`). Tests in `test/hydration.test.js`.
- **The 3 AM day, everywhere** (the owner noticed parts of Ash HQ turning over at midnight): the Health pages already used it; now Ash HQ does too. `dayKey`/`dayMinutes` in `js/hq/recur.js` (kept in step by `metrics.setDayStart`) date journal and meditation entries, time totals, focus-time habits, insights and task counts, and put "now" past midnight into the day before on Overview, Time and slot finding. `localKey` in `time.js` stays the calendar date, for placing things on the calendar. The server uses `ownerDay` (`server/notify.mjs`: your time zone and day start) for Ask Ash's today and daily limit, automation due dates and the lift-photo fallback. Goal revision notes used the UTC date; fixed.
- **Steps after midnight with a day-grouped Apple export:** a whole-day total synced before the day-start hour is all after midnight, so `earlyFromTotals` (`server/apple.mjs`) records it as early hours and `applyDayBoundary` moves it to the day before and off the new day. Tests in `test/latenight.test.js` and `test/dayboundary.test.js` check each step counts once.

**Next action waits on the owner:** set `TOKEN_KEY`, create the Google OAuth client, and connect real accounts (`OWNER_SETUP.md`). Nothing has been verified against a real Google, SimpleFIN or Anthropic account.

### Sprint 04: where things are
- `server/connections.mjs`
  - Google connections are bound to `subject` (Google's `sub`). A wrong-account reconnection is refused.
  - `perms` follows the granted scope, at sign-in and at refresh.
  - `resealTokens()` re-seals tokens with the key in use.
  - Service status `setup` means a Google API needs switching on.
- `server/gmail.mjs`: `recover()` runs when the history checkpoint expires. It is read-only until its listings finish, confirms each deletion, and reconciles labels from label listings.
- `server/mailstore.mjs`: message rows carry `lv` and `l:<label>` tags. `index(acct)` reads ids and tags only. `db.mjs` adds `extIds` (no data).
- `server/connectapi.mjs`
  - `/api/mail/send`: one send per draft, with `send.state` set to `sending`, `failed` or `uncertain`, and an `msent` receipt.
  - `/api/mail/send/check` and `/api/mail/send/resolve`.
  - `/api/calendar/occurrence` for one date of a series.
  - Calendar create takes a request `key`.
- `server/gcal.mjs`: `updateOccurrence`/`skipOccurrence` through Google instances; the primary calendar's zone as fallback; `cp.zone` change → full re-read; ICS copies of connected events are deleted. `js/hq/gcalmap.js`: `ical`, `googleUids`, `icsUid`, and a weekday shift for repeats in another zone.
- `server/netguard.mjs`: `isPrivateIp` (full IPv6), `checkPublicUrl`, `makeGuardedLookup`, `safeRequest`, `guardedFetch`. Both `calfeeds.mjs` and `simplefin.mjs` use it.
- `server/simplefin.mjs`: `simplefinHosts()` (`*.simplefin.org` plus `SIMPLEFIN_HOSTS`); `checkSfUrl` for tokens and access addresses; custom currencies are never imported.
- `server/vault.mjs`: `keyId`, `openInfo`/`openBytesInfo` (`older`), `indexToken`, `checkCanary`/`resetCanary`, `keyOutsideDb`. `server/sealext.mjs` seals the ext collections `mmsg mthr mdraft msent rulelog ailog`, with token search. `server/rekey.mjs` scans and moves sealed data to the key in use, running about 8 s after start.
- `server/docs.mjs`
  - `archive()` and `restore()` handle the documents archive, through `server/ziparchive.mjs`.
  - `missing()`.
  - Blob info `k` records which key sealed the file.
- `server/assistant.mjs`: `ai.limits` and `ai.log`; usage is counted in meta `aiusage`; the sealed `ailog` record keeps 30 days. `ASK_MODELS` lives in `js/hq/records.js`.
- Routes:
  - `/api/security`, `/api/security/rekey`, `/api/security/reset-key`
  - `/api/activate`
  - `/api/docs/archive` (GET and POST), `/api/docs/missing`
  - `/api/ask/usage`, `/api/ask/log`
- Pages:
  - `js/hq/activateview.js` (`#/activate`), `js/hq/securityview.js` (`#/security`).
  - Inbox: drafts list, unconfirmed-send recovery, sorting preview, the "always for this sender" prompt.
  - Action Center: `hq.actions.mute` (`MUTABLE` kinds) and the 14-day mail window.
  - Accounts: `coverage()` in `wealthintel.js`.
- Tests: `test/hqready.test.js` (integration, guard, first use) and `test/hqprivacy.test.js` (encryption, key, archive, Ask Ash).
- Docs: `docs/SPRINT_04_REPORT.md`, `docs/PRIVACY_AND_RECOVERY.md`, `docs/FINANCIAL_PROVIDERS.md`, `OWNER_SETUP.md` (the activation guide).

## Sprint 03 status

| # | Milestone | Status |
|---|---|---|
| M1 | Shared integration architecture, credential protection, sync engine, privacy and offline fixes | Done |
| M2 | Ash Inbox | Done (AI assistance prepared, off) |
| M3 | Connected calendar (Google Calendar, invitations, scheduling) | Done |
| M4 | Connected wealth (provider research, institution imports, investments) | Done (SimpleFIN tested against a stand-in only) |
| M5 | Universal Action Center | Done |
| M6 | Automation rule engine | Done |
| M7 | Documents, purchases, travel intelligence | Done |
| M8 | Universal search and Ash AI | Done (AI tested with a stand-in client only) |
| M9 | Navigation and refinement | Done |
| M10 | Verification, archive, OWNER_SETUP.md | Done |

### Sprint 03 M1 — what changed
- **Connections** (`server/connections.mjs`):
  - Stored in meta `connections`, on the server only. They're never in `/api/state`, backups or exports.
  - Several per provider. Each has a user-assigned name, a personal/business kind, and granted permissions.
  - Each service (mail, calendar) has its own checkpoint, schedule, status, last success, last try, error and stats.
  - Failures are sorted:
    - auth → "Reconnect needed", no retries;
    - rate → waits what Google asked;
    - transient → backoff of 2/5/15/30/60 minutes;
    - permission → that service stops;
    - permanent.
  - A manual run that arrives while a run is in flight waits for it.
  - Disconnecting revokes at Google, forgets tokens and purges synced copies.
- **Google OAuth** (`server/google.mjs`): the web-server flow.
  - The `state` is single-use, lasts 10 minutes, and is tied to the session (a hash of the cookie). PKCE S256, offline access, `include_granted_scopes`.
  - Permissions are separate: `mail.read`, `mail.modify`, `mail.send`, `cal.read`, `cal.write`. Identity scopes are always added.
  - Configuration: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `PUBLIC_URL` (or Railway's `RAILWAY_PUBLIC_DOMAIN`). The callback is `/api/connect/google/callback`.
- **Vault** (`server/vault.mjs`): AES-256-GCM. The key is HKDF from `TOKEN_KEY` (recommended), else the session secret. It seals tokens, secret calendar addresses (older ones are sealed on the next read) and documents.
- **Bounded storage for synced data** (`server/db.mjs`):
  - `ext` (collection, id, sort, search, tags; cursor pagination, tag counts) and `blobs`, in Postgres and the file store. The file store's ext file is written at most every 300 ms.
  - Synced data is never in `/api/state` or backups.
- **Synthetic test account** (`server/fakegoogle.mjs`): a stand-in Gmail/Calendar API with invented data.
  - The real connectors run against it.
  - It's labelled "synthetic" everywhere.
  - The tests use it too.
- **Privacy:**
  - New group `calendars` covers events from subscriptions, `.ics` imports and connected calendars. It's left out of off-site and browser copies unless allowed.
  - ICS `CLASS:PRIVATE`/`CONFIDENTIAL` events become private.
  - A subscription can be marked private.
- **Conflict-safe saving:**
  - Record saves send `_base`, the server's `updatedAt` as last seen. The server answers 409 with the current record rather than overwrite something newer.
  - The page keeps the refused edit (localStorage `ash-conflicts`) for the Action Center: apply anyway, or let go.
  - Saves to one record are serialised in lanes. Queued offline saves collapse to one per record.
  - Verified in the browser: two quick saves both land, and a stale tab's edit is refused and kept.

### Sprint 03 M2 — what changed
- **Gmail connector** (`server/gmail.mjs`):
  - The first sync reads a 90-day window, page by page, resumable from its checkpoint, and skips stored messages.
  - After that it's incremental via `history.list`. Label changes and deletions are reconciled. Expired history (404) re-reads the window without duplicates.
  - Actions: modify, trash, attachments, and send (plain-text MIME; headers can't be injected).
- **Mail store** (`server/mailstore.mjs`): messages (`mmsg`) and thread summaries (`mthr`) in `ext`.
  - Each thread is reclassified whenever it changes.
  - Your corrections and "handled" marks (meta `mailstate`, which is backed up) survive every sync.
- **Classification** (`js/hq/mail.js`): 14 categories, each with reasons.
  - "Needs a reply" needs a person writing to you directly, asking something, and no answer from you since.
  - "Waiting on them" is your question unanswered for over a day.
  - Deadlines are extracted ("by Friday", "due Mar 15", "before 3/20").
  - User rules (`hq.mail.rules`): conditions are sender, domain, account, subject, words, label, attachment, known contact; actions add or remove categories. They're tested against stored mail before saving.
  - Also: always-important people, business domains, your own categories, signatures.
- **Safe display** (`js/hq/sanitize.js`): an allow-list sanitiser.
  - Outside images are blocked and counted.
  - Only http(s)/mailto/tel links are kept.
  - The message is drawn in a sandboxed frame without scripts.
  - Attachments always download, never open inline.
- **Inbox UI** (`js/hq/inboxview.js`, `#/inbox`, `#/mailrules`):
  - Desktop has three panes; a phone shows the list, then the conversation full screen.
  - Unified and per-account views, search, Unread and Files filters.
  - The "Why?" panel shows the reasons for each category.
  - Bulk categorise, no-reply-needed, read and archive.
  - Compose, reply, reply-all and forward, with autosaved drafts and a review-and-send step.
  - Keyboard shortcuts.
  - Organising and sending are disabled until that permission is granted.
- **Connections page** (`js/hq/connectionsview.js`, `#/connections`): status per service, permissions, sync now, automatic on/off, allow more, disconnect, setup steps, and the synthetic account.

### Sprint 03 M3 — what changed
- **Google Calendar connector** (`server/gcal.mjs`, mapping in `js/hq/gcalmap.js`):
  - Calendars and events sync with a sync token per calendar; the first read covers 90 days back and everything ahead. An expired token (410) re-reads in full without duplicates.
  - Repeats map to Ash HQ rules; cancelled or moved dates come off the series. A repeat Ash HQ can't express is kept with a note.
  - Synced events are ordinary `event` items (`gcal: "conn|calendar|event"`), so the calendar, planner, conflicts and time log use them as they are. Your category on a Google event survives Google's changes.
  - Each calendar can be hidden (its copies go) or made private (everything from it is private: off-site copies, search, notifications). Changing privacy re-reads that calendar in full.
- **Writes go to Google first** (`server/connectapi.mjs`, `js/hq/gcalview.js`):
  - Editing, moving, skipping a date or deleting a Google event calls Google; Ash HQ shows the change only once Google accepted it. A stale edit (Google's version changed) is refused with the current version.
  - `saveRecord`/`deleteRecord` hand records another service holds to `R.external[kind]` (registry). A record hook may return `false` to take a save over.
  - New events can go to a Google calendar you can write to, with guests and a Meet link. Anything that would email someone opens a preview first (who, when, which account) with a choice to send or not. Deleting asks whether to tell guests.
  - Invitations can be answered (Going / Maybe / Not going) where someone else organised them.
  - Read-only connections show a lock and say which permission to allow. Google events with guests, or repeating ones, aren't dragged on the grid; they change from their details.
- **Scheduling** (`js/hq/schedule.js`, tested):
  - Availability is *busy* (an event on a calendar Ash HQ can see), *held* (inferred from your settings: protected and focus blocks, buffers, travel, days off) or *free*.
  - Guests are *known* when their free/busy is shared with you (`POST /api/calendar/freebusy`, busy times only) or *unknown*. Unknown is never shown as free: those times are marked unconfirmed.
  - **Find a time** (calendar header): length, range, buffer, guests, days off, focus blocks; a strip per day and a few suggestions a day; "What this is based on" lists every source and how fresh it is. Picking a time opens a new event with the guests filled in.
  - **Week load** (week view): scheduled time, meeting time, meetings outside working hours, runs of three or more back to back, the busiest day. Labelled as planned time, not time spent.
- **Workflows, never twice:**
  - Inbox → calendar: "Add to calendar" on appointment, travel and dated mail. The event keeps `fromMail`; the conversation then shows "On your calendar" instead (the server also refuses a second Google event from the same email on the same day).
  - Inbox → task: "Make a task" keeps `fromMail` too and shows the task afterwards.
  - Meeting → preparation: "Add preparation time" finds the nearest free 30 (or 15) minutes in the three hours before, as an Ash HQ-only event with `prepFor` (one per meeting).
  - Completed event → recorded time: the existing time-log suggestions already include Google events.
  - Reservation → itinerary is part of M7 (travel).
- Fixed in passing: a Health dialog rule capped every wide field in Ash HQ forms at 240px.

### Sprint 03 M4 — what changed
- **Provider research** (sources and what is verified vs unknown go into OWNER_SETUP.md):
  - SimpleFIN Bridge: protocol read from its published spec (v2: claim a base64 setup token once, then `GET /accounts` with HTTP Basic; `balances-only`, `start-date`, `pending`; errors in `errlist`; no holdings in the protocol). Price (~$15/year) and coverage of the five institutions come from third-party pages: unverified.
  - Plaid: needs production approval and a compliance review; Investments pricing isn't published. Not suitable for a personal app without a company. Not implemented.
  - Teller: lists Chase; free developer tier (100 live connections) but needs app registration and client certificates. Not implemented.
  - SnapTrade Personal: free for personal use, up to 20 brokerage connections, read access; which brokers it supports wasn't verified. Not implemented (a candidate for later).
  - Coinbase: a CDP API key with the read-only "view" permission covers accounts and portfolios (official docs). Not implemented (CSV and SimpleFIN cover it).
- **Institution files** (`js/hq/institutions.js`, tested with invented files): recognised by column names: Chase checking/savings and card activity (straight into the transaction importer with the columns set), Fidelity positions and account history, Vanguard's two-part download, Robinhood's account activity report, Coinbase's transaction history. Account numbers are cut to the last four digits. Unknown files still use the column picker.
- **Investments** (`js/hq/invest.js`, tested): new kinds `holding` (a snapshot per account and symbol, as of a date, cost basis when the file has it) and `trade` (one line of activity). Allocation by class and account, unrealized gain only where cost is known (with coverage), realized gains estimated with average cost (a sale without its buys is "unknown", never zero), dividends, interest, fees, contributions, freshness (over 7 days is flagged). Observations only; nothing suggests buying or selling. Units keep 8 decimals.
- **Portfolio page** (`#/portfolio`): value, unrealized, realized and income, each labelled recorded / calculated / estimated; split by class; accounts with freshness; biggest positions; recent activity; holdings table; where to get each institution's file.
- **Broker import** (panel `invimport`): preview, which account each file account goes to (matched by last four digits, or your only account at that institution), the positions date (Fidelity's "Date downloaded" line when present). A positions file replaces that account's holdings and records its balance on that date; activity lines are imported once (hash).
- **SimpleFIN connector** (`server/simplefin.mjs`): provider `simplefin` (and `synthfin`, an invented Bridge for trying it). The setup token is claimed once; only https public hosts; a 403 on claiming tells you the token may be compromised. The access address is sealed. The first look lists accounts (balances only); nothing imports until you choose, per account, "new", one of yours, or "don't import", and how far back (today, 30, 60 or 90 days). Balances are recorded as of the bank's date (`source: "connected"`); transactions go through your import rules; ones you edit are never changed; CSV duplicates are skipped; pending ones are left out. Errors: 403 → reconnect, 402 → subscription, 429 → wait, 5xx → back off. Messages from the server are cleaned before display. Disconnecting keeps imported data unless you ask for it to go.

### Sprint 03 M5 — what changed
- **Action Center** (`js/hq/actioncenter.js`, `#/actions`, in the rail with a count of "now" items): refused edits (review yours against what's saved, then apply or let go), connections needing a reconnect or failing, bank accounts waiting for a choice, everything Overview already watched (overdue and today's tasks, home tasks, renewals, bills, reviews), invitations waiting for an answer, overlaps in the next week, replies people are waiting for (with their deadlines), stale balances, uncategorised spending, budgets over, stale holdings.
- Grouped Now / This week / When you have a moment, filterable by department. Each item says why it's there and has one next step; snooze (tomorrow, a week) and "let go" are kept in `hq.actions` with keys that include the occurrence, so next month's bill comes back.
- Overview's "Needs attention" is now the top of this list.
- Fixes found on the way: Google events with guests were counted as changed on every re-read (fresh list ids); the mail summary could list threads of accounts no longer connected.

### Sprint 03 M6 — what changed
- **Rules** (`js/hq/rules.js` pure and tested; `server/rules.mjs` runs them; kind `autorule`; page `#/rules`, linked from the Automation Center):
  - WHEN an email arrives, a transaction, a calendar event or a task is added. IF all/any of up to 8 conditions (contains, doesn't contain, is, starts/ends with, more/less than for amounts, yes/no; "a, b" means either; no patterns, so no slow matching). THEN up to 5 actions: an Ash category, "no reply needed", a transaction's category/kind/one-off, an event's category, create a task (with `{subject}`, `{from}`, `{merchant}`, `{amount}`, `{title}`), notify me; and in Gmail: mark read, star, archive. No action can send, delete or pay.
  - A rule only sees items that arrive after it's turned on (`since`, set by the server; a transaction must be dated within a week of that, an event on or after it, so a connection's history isn't "new"). Older items only through "Apply to older items": a preview first, then a confirmed backfill.
  - Each (rule, item) runs once: the run log (`ext` collection `rulelog`) is the record. Writes made by rules bypass the trigger, so rules never set each other off. More than 60 runs in an hour pauses a rule with the reason, and notifies you.
  - Your own category always wins. Notifications about finance or private items are discreet.
  - Gmail actions need the rule's own tick ("Allow this rule to change Gmail") AND the account's "Organise your email" permission; otherwise they're skipped and the log says why. The mail is re-synced after a batch.
  - The editor says the rule back as a sentence, tests it on the last 30 days without changing anything, and saves new rules off unless you choose "Save and turn on". Six templates, always added switched off.
- Triggers: `store.putItem` is wrapped in `app.mjs` for `txn`, `event` and `task` (any source: the page, CSV, SimpleFIN, Google Calendar); mail rules run after each mail sync.

### Sprint 03 M7 — what changed
- **Documents** (`server/docs.mjs`, kind `doc`, privacy group `documents`, page `#/documents`): details as a record; the file as raw bytes (`POST /api/docs/file` with `x-ash-upload: 1`, which needs a preflight like JSON does). Only PDF, PNG, JPEG, WebP and HEIC by their first bytes; 15 MB; JPEG metadata stripped; encrypted with the vault before storing; SHA-256 checked on reading; always served as a download with nosniff and a sandbox policy (images may be viewed inline in it). Deleting a document deletes its file. Identity documents need `TOKEN_KEY` (not the session-secret fallback) and are never in off-site copies even when documents are allowed. Files aren't in JSON backups (the list is). Expiry reminders go to the Action Center.
- **Purchases** (kind `purchase`, page `#/purchases`) and **reservations** (`js/hq/extract.js`, tested): an order email gives the merchant, order number, item, amount, carrier, tracking number and return window; its status is only ever a phrase the email contains, kept as evidence with the email's date. A later email can move the status forward, only when you press "Update". "It arrived" is yours to press; the return window then starts from that day if the email gave one. Tracking links go to the carrier's own page. Nothing is tracked, ordered or returned by Ash HQ.
- **Travel**: flight and stay confirmations give their dates, times and codes; "Add to a trip" (Inbox) adds them to an existing trip around those dates or a new one, as reservations and itinerary lines, once per confirmation code.
- Inbox shows what a conversation already became (purchase, trip, event, task) instead of offering it again.

### Sprint 03 M8 — what changed
- **Search** (`server/search.mjs`, `GET /api/search?q=&scope=records|mail&cursor=`, page `#/search`): records and email on the server, a page at a time. Records match titles, names, notes and places (journal titles only, never their text; document contents never); with "Private items in search" off, sensitive groups and private items are left out. Email matches subject, sender and preview of the synced copies, without loading a mailbox into the page. The ⌘K palette adds a few email results after a short pause and a "Search everything" line.
- **Ash AI** (`server/assistant.mjs`, `POST /api/ask`, page `#/ask`): off by default (`hq.ai`), and then limited to the categories you tick: tasks and calendar, goals and habits, home/supplies/renewals/purchases, trips, money (monthly totals and bills), email (subject, sender, date, preview, marked untrusted). Never sent: journal, health logs, document files, anything private.
  - Claude (`claude-opus-5-5`, the key from Settings → Food lookup) gets read-only tools that check the allow-list before reading and return small summaries. A disallowed or unknown call gets an error, not data. There's no tool that writes, sends, deletes or pays; `propose_task` / `propose_event` only add a button that opens the ordinary form.
  - The system prompt says tool output is data, not instructions. At most 6 steps. Each answer lists what was sent. Conversations live in the page only.
  - Tested with a stand-in client (`assistantClient` in `createApp`): what's offered, what reaches it, prompt-injection text in mail, malformed calls. Not tested against the real API here (no key in this environment).

### Sprint 03 M9 — what changed
- **Phone tab bar**: HQ · Inbox (a dot for unread) · Quick add · Actions (a count of "now" items) · More. Health and Time moved into More and Quick add (Log today, Log food, Water, Start a timer are one tap from +).
- **Rail**: Action Center (with its count) above the departments, and quick links to Calendar, Search and Ask. In the phone sheet they span its width.
- **Keyboard**: G then C (calendar), N (Action Center) or S (search), besides the department letters.
- **Global pages**: Action Center, Search, Ask Ash, Rules, Connections, alongside Notifications, Setup, Automation and Settings.
- Smoke: `npm run smoke -- --connected` adds invented connected accounts (synthetic mailbox and calendar, an invented bank, one rule) so Inbox, Calendar, Portfolio and the Action Center draw with synced data. Draws stay around 26-32 ms (median).
- Copy: AI settings references point to the Ask Ash page, where they live.

### Sprint 03 M10 — what changed
- `OWNER_SETUP.md` (status of every integration, what each needs, costs, sources), `docs/SPRINT_03_REPORT.md`, `docs/PROJECT_OVERVIEW.md` updated.
- The vault now also opens what was sealed with the session-secret key when `TOKEN_KEY` is added later (new seals use `TOKEN_KEY`), so setting it isn't a lock-out. Tested.
- Review archive `ASH_HQ_SPRINT_03_REVIEW.zip`: sanitized source, screenshots in both themes from servers running the sanitized copy (sample mode, and invented connected accounts), secret scan.

## Sprint 02 status

| # | Milestone | Status |
|---|---|---|
| M1 | Data integrity, reliability & privacy | Done (see below) |
| M2 | Setup Center, optional templates, progressive suggestions | Done (see below) |
| M3 | Time: calendar subscriptions, recurring exceptions, planning assistant, timers | Done (see below) |
| M4 | Wealth: CSV rules, recurring detection, dashboard, connection architecture, scenarios | Done (see below) |
| M5 | Mind, Lifestyle, Goals refinement | Done (see below) |
| M6 | Intelligence engine, briefing, weekly and monthly reviews, recommendations, optional AI (left off) | Done (see below; AI stays off) |
| M7 | Visual: overview command center, shared charts, motion, light theme, mobile pass | Done (see below) |
| M8 | Automation Center | Done (see below) |
| M9 | QA, smoke-test script, performance, Sprint 02 review archive | Done (see below) |

### M1 — what changed
- **Sample mode** (`js/app.js` `refresh()`, `js/store.js` `sampleGuard`, `js/views.js` `demoBanner`/`sampleRow`):
  - Sample data no longer depends on Health days.
  - Samples show on their own only until real use begins. Real use means any Health day or any record in any department (examples aside, `measure()` in `js/recovery.js`).
  - Once real use begins, `prefs.showSample` is set to false for good, so samples never come back, even if everything is deleted.
  - Settings → Display → Sample data offers **Explore sample data** instead: this tab only (sessionStorage), your records hidden, and every write to records refused before it leaves the page (days, photos, items, import, review, ledger, restores). New records made while exploring get `demo_` ids and stay on the page.
  - **Back to my data** ends it. The auto mode's first real save still ends samples, as before.
  - Ash HQ pages now show the same banners as Health pages (sample, explore, recovery, temporary-storage), via `setPageNotices` in `kit.js`.
- **Backups:**
  - The empty check counts every department (`isEmpty` in `server/backup.mjs`), so someone who only uses Ash HQ gets backups, the off-site link (no more 409) and the recovery offer.
  - Rolling back to a backup from before Ash HQ keeps today's HQ records and settings (`restoreScope`).
  - Backup rows, the recovery banner and the restore dialogs describe Health days and Ash HQ records.
  - `readExport` now keeps the grooming routine (it was dropped on import).
- **Partial imports:** a file marked `partial` (department exports) adds and updates only. It never clears Health days or resets targets.
- **Privacy:**
  - Tasks, events and notes can be marked **private**. Private ones join the "Decisions & private items" group: off-site only if allowed, out of search unless allowed, and never named in notifications.
  - One filter, `stripPrivate` in `js/hq/records.js`, serves the off-site link, the Google Sheet and the browser copy. It records what it left out in `omitted`.
- **Browser recovery copy:**
  - It now covers HQ-only data and leaves private groups out unless allowed (`hq.privacy.local`). It can be switched off (`hq.privacy.browserCopy`), which deletes it.
  - Settings → Ash HQ has the controls, plus **department exports** (`departmentExport`, optionally without private groups) and "Clear this browser's copy".
- **Wealth accuracy** (`js/hq/wealth.js`):
  - Debt goals count down: progress is paid off over the amount to pay off, and the balance left is shown.
  - Other currencies are never added at face value. Net worth and cash flow convert with a rate you enter (with its source and date, flagged when old), or leave the amount out and list it.
  - Net worth shows coverage and flags balances older than 45 days.
  - New transaction kind **reimbursement** (reduces spending, like a refund).
  - Splits always add up: the uncovered part stays in the transaction's category, and any excess is shown as "Split difference".
  - Budget history is kept in date order.
  - Life goals that count down need a real start, so they can't read as done because none was set. There's a new linked number, **Total debt**.
- **Saving honestly** (`deliver()` in `js/app.js`):
  - Every save is counted until the server confirms it.
  - A save that fails because the connection dropped is kept and resent when you're back online. A status pill says "Offline · N changes not saved yet"; on phones it's a slim bar.
  - Leaving the page with unsent changes asks first.
  - Journal autosave says "Saved" only once the server confirms it.
  - A double click or Enter saves once (`submitOnce`).
  - Other tabs redraw after a save, via BroadcastChannel, once you're not typing.
  - The meditation timer survives a refresh.
  - Startup always redraws once loading finishes. Before, Settings could draw before the browser copy loaded.
- **Tests:** `test/hqintegrity.test.js` (empty checks, legacy rollbacks, private filtering, department exports, an HQ-only server end to end, partial imports) and `test/hqmoney.test.js` (debt goals, currencies, stale balances, refunds and reimbursements, splits, budget history, count-down life goals).

### M2 — what changed
- **Setup Center** (`#/setup`; logic in `js/hq/setup.js`, page in `js/hq/setupview.js`). Seven groups (Basics, Health, Time, Mind, Wealth, Lifestyle, Goals) with 29 short steps.
  - A step is done when your data shows it (an account exists, Apple Health has synced, a repeating task exists…) or when you mark it done. Every step can be skipped, and skipped steps leave the count.
  - Switched-off departments have no setup.
  - Small forms prefilled only from what's saved: name, working hours and days, focus target, meditation goal, main currency, spending and income categories, home areas. The last three had no editor before.
  - It's reachable from Settings → Ash HQ, the ⌘K palette ("Setup Center") and a one-line strip on the overview, shown until 60% is done and hidden for good from its button.
- **Templates** (`js/hq/templates.js`, pure): workday, weekend, focus blocks, weekly review, morning and evening routines, apartment cleaning, household maintenance, travel, detailed spending categories, monthly money review, reading and learning, quarterly goal planning.
  - Each previews exactly what it adds. Applying one only adds: blocks and categories next to yours, nothing with the same title twice.
  - Records are saved with `source: "template"`. Routine first-due dates are spread out so nothing lands all at once.
  - Templates are blocked while exploring sample data.
- **Contextual suggestions** (one at a time, under a page's header via `setPageHints`), shown only while true:
  - default working hours, when planning;
  - an account with no transactions, offering a CSV import;
  - a task added three or more times in 90 days, offering to make it repeat, with a rhythm read from when it was added;
  - a goal whose title names a number it could measure itself by, offering to link it.
  - "Not now" waits three weeks; "Don't suggest this" is for good (`hq.setup.hints`). Nothing changes until you save the form a suggestion opens. There are no suggestions about sample data.
- **Settings:** `hq.setup` (done, skipped, templates and hints as dated maps, plus hidden) is cleaned in `cleanHQ`.
- **Tests:** `test/hqsetup.test.js`.

### M3 — what changed
- **Calendar subscriptions** (`server/calfeeds.mjs`, routes `/api/calfeeds…`): you paste a private ICS address (Google's secret iCal address, iCloud's public link, Outlook's ICS link).
  - The server reads it once before keeping it, then every 3 hours, or on demand from Calendar → Calendars.
  - **Read-only:** events carry `sub`, open a details view (never a form), can't be dragged, and the server refuses PUT and DELETE on them with a 409.
  - **The address is a credential:** it's kept in meta `calfeeds` (not in `DATA_META`, so it's out of backups, exports and the off-site copy). The page only sees the host. It's never logged, and errors are reported without it.
  - **SSRF guard:** https only (webcal becomes https), no credentials in the URL, port 443, and every resolved address must be public, checked again at connect time through a custom `lookup` so DNS can't switch it. At most 3 redirects (each checked), 15 s and 5 MB.
  - Stable ids per (subscription, UID, occurrence) mean no duplicates. Vanished events are removed; a failed refresh keeps the last good copy and shows the error. Pause, resume and disconnect (which removes its events) are available.
  - UTC times are converted to the owner's time zone (from notification settings) and tagged, so every device shows them right.
- **.ics reading:** `EXDATE`, `RECURRENCE-ID` (a changed occurrence becomes its own event and the series skips that date) and `COUNT` are now supported.
- **Calendar:**
  - Clicking a repeating event offers *edit only this one* (a one-off with `of`/`ofDate`; the series skips the date once it's saved), *skip this one*, *edit the series* or *delete the series* (with the occurrences changed on their own).
  - Dragging an occurrence asks whether it moves only that one or the whole series (weekly days move along).
  - Overlapping events get an amber outline, with a count in the day header.
  - Hours shown (all, 6–22, 7–20 or 8–18; events outside the range are listed with their time, never dropped) and a Mon–Fri work week, both saved in `hq.calendar`.
  - Event search across a year either side; an event details view (when, where, time zone, overlaps, notes); a time-zone field on events.
- **Planning assistant** (`js/hq/planner.js`, on Plan & review):
  - Shows scheduled, available, estimated, recorded and unrecorded time as separate, labelled numbers.
  - Suggests what could fit in the open windows ("Block it" sets an Ash HQ task block only).
  - Observations, each with its basis: overlaps, back-to-back events with no break, estimates over the open time, unestimated tasks, focus windows, focus blocks with meetings in them, short tasks to batch, deadline risk over the next 7 days, and recorded work vs personal time (only with 5 or more entries).
  - Past days show scheduled vs recorded; days off plan nothing.
- **Time log:**
  - Start a timer from what's happening now, today's tasks, or a recent category and project (linked by `taskId`/`eventId`).
  - Finished events nothing covers are offered as "Record it" and never recorded automatically (`from: "event"`).
  - Overlapping entries are flagged; unclassified entries can be filed in bulk; tasks show estimated vs recorded.
- **Leverage:**
  - Categories get an optional class (strategic, creative, routine operations, admin, meetings, could be delegated, could be automated, personal).
  - Recorded hours by class over 4 weeks, with a strategic vs operational trend over 8 weeks; weeks with nothing recorded are shown as empty, not zero.
  - Reclaimable time comes from your opportunities and from hand-off-able classes, with an optional hourly value labelled as your assumption.
  - Bottlenecks are opportunities marked as needing you; automation candidates are repeated manual tasks and "automate" opportunities.
- **Tests:** `test/hqfeeds.test.js` (SSRF guards, the address never reaching the page or a backup, refresh without duplicates, a failed refresh keeping events, read-only enforcement, disconnect, EXDATE/RECURRENCE-ID/COUNT), plus additions to `test/hqtime.test.js` (occurrences, series moves, conflicts, the planner).

### M4 — what changed
- **Import intelligence** (`js/hq/wealthintel.js`, pure and tested):
  - Merchant names are normalised ("SQ *BLUE BOTTLE #12 OAKLAND CA" → "Blue Bottle").
  - Your rules (contains / starts with / is → category, kind, rename, one-off) come first, then how you sorted the same merchant before. Each category records where it came from (`catBy`: you, rule, history, bank); **one you set yourself is never changed**.
  - Transfers between your accounts and card payments are matched as pairs (`pairId`), so neither side counts.
  - Money back from a merchant you paid in the last 90 days is suggested as a refund.
  - Reconciliation per account compares the transactions between two balances with the change.
- **CSV import:**
  - The columns are remembered per bank (by header signature), with the account.
  - The preview shows how many were sorted by rules or history, matched pairs and likely refunds, each with an opt-out.
  - An import record in `hq.wealth.imports` (file, account, date range, counts) feeds Import history. Undo removes the import and puts back anything it matched.
- **Transactions:** select rows for bulk changes (category, kind, one-off, delete, make a rule); a "possible duplicates" filter; the reason a category was chosen on each row; a "Your rules" card with "Apply to existing" (never touching yours).
- **Recurring charges** (Budget & bills):
  - Detected from transactions: same merchant, a steady rhythm, a similar amount. Each shows frequency, next charge, yearly cost, price rises and unusual charges.
  - *Confirm* makes a bill with `merchantKey`; *Not a subscription* dismisses it; *I've stopped it* only updates your records. Nothing is ever cancelled or paid.
- **Dashboard:**
  - Income and spending over 12 months, where a month with no transactions is shown as unknown (and left out of averages), the current month is marked partial, and clicking a month drills down.
  - What you hold by type, and how complete it is: stale balances, last import, uncategorised expenses.
  - Business accounts (new `scope` on accounts) are kept apart from personal totals unless you include them.
- **Connections:** a list of read-only aggregators Ash HQ could use (SimpleFIN, Plaid, GoCardless), each "Not set up" with what it needs. Nothing connects; the intended design (token on the server, same import pipeline, status, revocable) is documented in `CONNECTORS`.
- **Scenarios:** baseline, conservative and alternative side by side, covering income, business income, spending, return, inflation, years, a major purchase and debt with interest and payment (`projectPlan`).
  - Starting numbers come from your records (labelled); conservative starts more cautious.
  - Results are in today's money, with when you'd be debt-free and the lowest savings point (running out is shown).
  - Your numbers save quietly to `hq.wealth.scenarios`.
- **Settings cleaned in `cleanHQ`:** `wealth.rules`, `mappings`, `imports`, `dismissed`, `includeBusiness` and `scenarios` (all part of `hq.wealth`, so kept off-site unless finance is allowed).
- **Tests:** `test/hqwealthintel.test.js`.

### M5 — what changed
- **Journal:**
  - A month calendar of the days you wrote (a record, not a streak), with a day opening its entry or starting one for that day.
  - Tag filter chips, and your own templates (a name and questions; entries keep the questions they were written with).
  - Markdown preview for free entries (`miniMarkdown`: escaped first, formatting only, no links, images or HTML).
  - Optional reminders for journal and meditation at a time you choose (`hq.mind.reminder`). They only fire on days you haven't written or meditated, and never quote anything (rules `hq.journal`, `hq.meditate`).
- **Meditation:** any length (1–180 minutes), not just the presets.
- **Learning:** a topic has an aim and can belong to a goal. Its activity shows notes in the last 30 days, notes in review and due, and time recorded (time entries naming the topic), as progress from activity rather than a score.
- **Decisions:** a reasoning field ("Because…").
- **Home:** optional "whose" label on home tasks and supplies (Me, Shared, a name).
- **Travel:** "Before you go" tasks linked to a trip (due the day before), spending from transactions linked to the trip against its budget, and a "Looking back" note after the trip.
- **Goals:** dependencies ("Waits on", with completed ones marked) and a Timeline view (start to target, measured progress, dated milestones, today's line; undated goals counted).
- **Form builder:** a `multi` field type (checkbox groups).

### M6 — what changed
- **Intelligence engine** (`js/hq/insights.js`): patterns compare two groups of days (with and without), never claim a cause, and need at least 5 days in each group plus an effect size of 0.4 or more; weaker ones are counted as checked, not shown. Each result is labelled fact, calculation, estimate or pattern, with its date range, observation counts, the assumption behind it and data completeness. Current checks:
  - sleep and focus;
  - heavy work days and personal time;
  - scheduled vs recorded time;
  - travel and habits;
  - travel and spending;
  - reading and learning notes;
  - home-task time (an estimate);
  - habits behind each goal.

  Journals are never read.
- **Insights page** (`#/insights`, Overview): suggestions from your records with expand, Useful, Later (a week), Not relevant, Dismiss, and switch a kind off (`hq.recs`). A dismissed suggestion returns only if its numbers (`sig`) change, and kinds you rate useful come first. Patterns are listed with their basis. In sample mode it's clearly labelled as sample.
- **Monthly review** (`#/month`): each department's month in facts. An unfinished month is flagged "in progress" and isn't compared; rows with data for under half the month are faded.
- **Briefing:** "More about today" folds out today's priorities, how the day fits, habits due, what needs a look and the top suggestion.
- **Optional AI:** stays off. No records are sent anywhere; the engine runs in the browser.
- **Tests:** `test/hqinsights.test.js`, additions to `test/hqmind.test.js` (Markdown safety, reminders), and `test/syntax.test.js`. That last one parses every client and server module, because a syntax error in a view module (which other tests don't import) blanks the whole app. It caught one during this milestone.

### M7 — what changed
- **Light theme** with **System / Dark / Light** under Settings → Display → Theme, saved on the device (`localStorage` `ash-theme`), so a phone can follow the system while a desktop stays dark.
  - `js/theme-boot.js` sets `<html data-theme>` before the first paint. It's a classic script because the CSP allows no inline scripts.
  - `js/theme.js` changes the theme, follows the system setting while on System, syncs other tabs and keeps the phone's status-bar colour (`theme-color`) in step.
  - Light tokens live in `css/theme.css` (`:root[data-theme="light"]`): white cards on pale paper, ink type, mid-tone accents that still carry dark text as fills.
    - Text set in an accent mixes in ink through `--dk` (0% in dark, so dark is unchanged).
    - Shadows keep their shape at a fraction of the weight (`--shade`, `--sha`); scrims use `--scrim`.
  - `css/light-app.css` is **generated** by `scripts/light-theme.mjs` (`npm run light-theme`) from the ~380 literal colours in `app.css`.
    - Every colour declaration is copied in order under `:where(:root[data-theme="light"])`, which adds no specificity, and the file loads between `app.css` and `theme.css`. The cascade therefore matches the original, and dark mode is untouched.
    - Dark surfaces snap to surface tokens; light text snaps to text tokens; accent text and lines darken; accent fills keep their colour; dark text on an ink fill flips.
    - `test/lighttheme.test.js` fails when the file is stale.
- **Shared chart** (`js/hq/chart.js`, `seriesChart`):
  - Missing periods break the line and show as a "No data" band, never as zero.
  - Each period is a column with a tooltip listing every series; a guide line follows the pointer.
  - Dashed series for comparisons, a legend with "calculated" notes, range tabs (`rangeTabs`), drill-down links per column, and a hidden data table plus a one-sentence label for screen readers.
  - Dots are zero-length round-capped strokes, so they stay round when the SVG stretches.
- **Touch:** dragging sideways across any chart (Health charts too) scrubs through its tooltips (`elementFromPoint`, charts allow only vertical panning). A tap on a chart column that links somewhere shows its numbers first; a second tap follows the link.
- **Wealth:**
  - Net worth uses the shared chart, with a 6/12/24-month range (`?nw=`) and an **Assets & liabilities** comparison (`?nwv=al`).
  - Each month links to that month's transactions.
  - The income and spending bars use the same tooltips.
  - `netWorthSeries` now also returns assets and liabilities.
- **Time log:** "Week by week" shows 12 weeks of recorded and focus hours. `weeklyHours` in `time.js` keeps a week with nothing recorded as missing, not zero.
- **Overview → Customize:** drag handles reorder sections by mouse or finger (pointer capture; neighbours slide aside). The arrows stay for keyboards and screen readers.
- **Money formatting:** `money(v, c, { compact: true })` gives "$162K" for chart axes.

### M8 — what changed
- **Automation Center** (`#/automation`, listed with the Setup Center; the rail's Apple Health status line opens it; Settings → Ash HQ links to it). It lists:
  - Coming in: Apple Health, calendar subscriptions, bank CSV imports, bank connections, business metrics, food lookup.
  - Going out: notifications and push, off-site copies, AI, writing to external calendars.
  - Running here: server backups, reminders, this browser's recovery copy.
- Each row shows:
  - status (Running, Manual, Needs attention, Error, Off, Not set up);
  - source and last activity (and next run for backups);
  - what it can touch, what it would need, and any errors;
  - actions that work from there: Back up now, Refresh calendars, Send a test push, Subscribe, Import a CSV, Add a figure. Otherwise it links to where the thing is configured.
- **Statuses come only from real facts** (`js/hq/automation.js`, tested in `test/hqautomation.test.js`):
  - A token without a sync needs attention.
  - A link nobody has fetched needs attention.
  - A paused feed is Off; a failing one is an Error with its message.
  - Overdue or temporary-storage backups are flagged.
  - Anything never set up says "Not set up" with what it would need. Bank connections and external calendar writing have no buttons.
- **Facts:** state plus Settings, notification settings, calendar feeds and the notification list. Tokens arrive masked and feed addresses never reach the browser; the browser check confirmed the upload token isn't in the page.

### M9 — what changed
- **`scripts/smoke.mjs`** (`npm run smoke`): a browser smoke test that needs only Playwright, with no GitHub or CI.
  - It starts its own server on a temporary data file and opens every page (44) at 1440 dark, 1280 light, 390 dark and 390 light.
  - It fails on page errors, console errors, sideways scrolling, a missing heading or the wrong theme.
  - It checks quick add, the palette (including search speed and Escape), a record form and the theme switch, and reports draw times.
  - `--large` seeds 5,000 transactions, 1,500 events, 3,000 time entries, 800 tasks and 400 journal entries. `--base URL` tests a running server; `--shots DIR` saves every page.
- **Performance** with the large dataset:
  - median page draw ~28 ms; slowest page (Time log) ~95 ms;
  - palette search ~8.5 ms per keystroke over every record.
  - In sample mode the slowest page is Health → Forecast at ~400 ms (unchanged Health code).
- **Fix:** Escape now closes the ⌘K palette even with text typed. Before, the search box only cleared its text.

## Decisions so far
- **Storage:** new data is stored as items, one kind per record type, through the existing `/api/items/:kind/:id` route. There are no new tables. Kinds:
  - Time: task, event, timeentry, plan, leverage.
  - Mind: journal, mindful, topic, note, decision.
  - Lifestyle: chore, asset, supply, renewal, checklist, trip, person, experience.
  - Wealth: account, txn, bill, fgoal, bizmetric.
  - Goals: goal, habit.
- **HQ settings** are one meta key, `hq`, cleaned by `cleanHQ`.
- **Privacy:** private groups are journal, private (decisions and records marked private), finance, relationships and travel. They stay out of the backup link, the Google Sheet and browser copies unless allowed, separately for off-site (`privacy.offsite`) and browser (`privacy.local`). Server snapshots always include everything, so restores are complete.
- **Sample data** is never mixed with real data. Exploring it is explicit and session-only, and it is refused at the API layer.
- **Routes:** Health's routes are unchanged. `#/calendar` is the global calendar; the Health month grid is `#/history`.
- **Bank connections** need the owner's decision (a paid aggregator and their consent), so none is set up. CSV import is the supported path.
- **Live calendar subscriptions** are built (M3) and do nothing until the owner pastes a private ICS address. Google Calendar's OAuth API isn't used: it would need a Google Cloud project, consent screen and verification. The secret iCal address gives the same read-only view without that.

- **Theme** is a per-device choice (System by default), not an account setting: a phone and a desktop often want different ones.
- **Automation Center** is its own page (`#/automation`) rather than another Settings section: Settings is already long, and the page is a status board you check, not a form. Settings, the Setup Center and the rail link to it.
- **Light theme for the Health stylesheet** is generated rather than hand-written, so the stable Health CSS and the dark theme don't change.

## Next action
Sprint 03 is complete; `ASH_HQ_SPRINT_03_REVIEW.zip` is the review archive. Next steps wait on the owner (see `OWNER_SETUP.md`):
- Set `TOKEN_KEY` on Railway.
- Create the Google OAuth client and connect Gmail and Calendar, choosing permissions.
- Decide on SimpleFIN Bridge (paid) or CSV files.
- Optionally add an Anthropic key and turn on Ask Ash with chosen categories.
- Decide whether any private group may go off-site.
- Review the archive's findings.

## Tests
`npm test` passes 478/478 (Sprint 04 adds `hqready` and `hqprivacy`, and other drinks add to `hydration`; Sprint 03 adds `hqconnect`, `hqcalendar`, `hqinvest`, `hqfinance`, `hqrules`, `hqdocs` and `hqask`; the Sprint 01 suites, plus `hqintegrity`, `hqmoney`, `hqsetup`, `hqfeeds`, `hqwealthintel`, `hqinsights`, `hqautomation`, `lighttheme` and `syntax`). `npm run smoke` (and `npm run smoke -- --large`) passes every page in four width/theme passes.

## Known issues
- A save queued while offline is resent as it was. A newer edit to the same record is queued after it, so the last one wins.
- The "Saving…" pill only covers saves made through `commit`/`deliver`. A few Health-side writes that call the API directly (achievement acknowledgements, push subscription) aren't counted; they're not record data.
- After changing colours in `css/app.css`, run `npm run light-theme`. The test fails until you do.
- The local JSON file store rewrites the whole file on every write, which is slow for bulk imports of thousands of records. Production uses Postgres, which doesn't. The smoke test writes its large dataset straight into its temporary file for this reason.
- `css/light-app.css` (~100 KB) loads in dark mode too; it does nothing there.
- Health's Forecast page takes ~400 ms to draw with the sample year of data. It's Health code, left as is.
