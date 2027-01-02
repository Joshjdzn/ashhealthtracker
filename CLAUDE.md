# Ash HQ: working notes for Claude Code

Ash HQ (formerly Ash Health Tracker) is a **single-user personal operating system** with departments: Overview, Health, Appearance, Time, Mind, Wealth, Travel, Lifestyle and Goals. It belongs to one owner, for private use, and has no multi-user, billing or public sign-up.

Sprint progress lives in `DEVELOPMENT_PROGRESS.md`. Read it first when resuming. The owner's queued briefs are saved in full in `docs/queue/` and are worked through in the order its README gives.

## The owner's standing preferences
- **Simplify their life.** Automatic wherever possible, manual entry as the fallback, no redundant input. It should not become another system to maintain.
- **Track, analyse, explain and recommend,** but never make major decisions for them.
- **Desktop and mobile matter equally.** The site is an installable PWA.
- **Configurable, not hardcoded:** schedules, routines, finances, goals, habits and categories all live in settings.
- **Keep Specular HQ (the business platform) separate.** Only selected business metrics come in (`bizmetric` records), entered manually or imported.
- **Make routine decisions independently and keep going.** Ask only about things that need personal information or permission: bank connections, credentials, real balances, external calendar write access, sending journals to AI, paid services, destructive operations.

## Architecture (keep it)
- **Server:** Node `http` with no framework (`server/app.mjs`), plain ES modules and no build step.
- **Storage:** Postgres JSONB on Railway (`days`, `meta`, `items`, `snapshots`, `photos`), or one JSON file locally.
- **Frontend:** `index.html` + `js/*.js` + `css/*.css`. Each page's HTML is a string from `PAGES[page].render(ctx)`, written into `#view` by `render()` in `js/app.js`.
- **Events:** delegated through `data-act` (the `ACTS` map) and `data-form` (the `FORMS` map). Dialogs are `#paneldlg` (via `openPanel`), `#log`, `#fooddlg`, `#palette` and `#quickdlg`.
- **Ash HQ code lives in `js/hq/`:**
  - `records.js`: the schema for every new record kind, `cleanRecord`, HQ settings (`cleanHQ`) and privacy groups.
  - `recur.js`: dates, recurrence rules, routine due-state.
  - `registry.js`: where departments register pages, acts, forms, panels, save hooks, form drafts, nav counts and quick actions; also `saveRecord` (with `quiet` for autosave), `deleteRecord`, `patchRecord` and `saveHQ`. `saveHQ` is the only way settings are written: while exploring sample data it keeps the change in the tab and sends nothing, and otherwise it strips `demo_` references (`withoutSamples`) first. Never call `api.putHQ` directly (`test/samplehq.test.js` fails if you do). Other writes are kept from the server while exploring by `sampleBlocked` in `js/store.js`; a new write route that changes the owner's data or settings belongs in it, and `EXPLORE_SAVES` in `views.js` must still describe what's saved. Generic record acts are `hq-new`, `hq-edit`, `hq-del`, `hq-set`, `hq-archive` (not `rec-*`: those belong to recipes).
  - `depts.js`: departments and their pages. `icons.js`, `kit.js` (UI pieces, the form builder, `soonPage`) and `forms.js` (form layouts per kind).
  - `shell.js`: rail, quick add, the ⌘K palette, keyboard shortcuts. `settings.js`: Settings → Ash HQ.
  - Logic (pure, tested, Node-importable): `time.js`, `calitems.js` (everything the calendar shows), `ics.js`, `mind.js`, `lifestyle.js`, `wealth.js`, `csv.js`, `goals.js`, `bridge.js` (reads Health data for habits and goals), `demo.js` (sample records).
  - Pages: `overview.js` (the command center; widgets in `widgets.js`, others add theirs to `R.widgets`; the grid's packing, phone folding, layout transitions and drag in `ccgrid.js`), `calendar.js`, `tasksview.js`, `timeview.js`, `mindview.js`, `lifestyleview.js`, `wealthview.js`, `cashflowview.js`, `goalsview.js` (goals, habits, weekly review), `lifemapview.js`, `planview.js`, `captureview.js`, `briefingview.js`, `personalizeview.js`.
  - More pure logic: `lifemap.js`, `nlparse.js` (plain words → events, capture types; no AI), `briefing.js` (sections with a status and a basis; unavailable is never zero).
  - Sprint 07 (Travel, Wealth, calendar): `money.js` (all money maths in integer minor units; `convert` never invents a rate; `sharesIn` splits in the cost's own currency, then converts), `links.js` (REFS, back-links, provenance, delete plans), `travel.js`, `wealth2.js` (incl. `reconcile`) and `calstyle.js` are pure and tested (`test/s7*.test.js`). Pages: `travelview.js`/`resedit.js`/`tripplan.js`/`travelmore.js` (Travel), `wealthplus.js`/`loansview.js`/`sharedview.js` (Wealth 2.0), `evedit.js` (event editor and card), `editors.js` (routes generic new/edit to purpose-built editors; imported last). `bookings.js` reads bookings from email as proposals only; `share.js` builds share copies.
  - The interaction kit is `ix.js` (class prefix `kx-`; `ix-` belongs to the Inbox). New editors use it: exact entry always available, real form controls, a live `preview()`, collapsible `more()` sections. See `docs/INTERACTION_DESIGN.md`.
  - Sprint 08:
    - **Generic form.** The generic record form (`recordForm` in `kit.js`) is built from kit controls. Each kind's behaviour lives in `ENHANCE`/`DYN` at the end of `forms.js`: `adv`, `quick`, `icons`, `seg`, `stepper`, `presets`, `when`, `remember` and `fill`. `NEVER_REMEMBER` refuses amounts. Previews are in `recprev.js`. `docs/EDITOR_AUDIT.md` lists every editor.
    - **Autopilot.** `autopilot.js` is pure and tested; `autopilotview.js` is the page. Ops may only patch `SAFE_FIELDS` (transaction `category`/`catBy`/`billId`/`tripId`/`dupOf`). Only `categorize`, `subcharge` and `tripexp` can be trusted (`hq.autopilot.trust`). Every change is an `autolog` record with Undo. Autopilot never sends, pays, books, cancels or invites. See `docs/AUTOMATION.md`.
    - **Command centre.** `command.js` is the Overview's command centre (`R.command`, `R.commandCovers`, `hq.overview.command`).
    - **Calendar.** `calplus.js` adds the Plan tray (`R.planDrop`), templates (`hq.calendar.templates`), editor suggestion chips and phone swipe. `calstyle.js` gains `autoHours`, `suggestCategory`, `usualTimes` and `isSpecular` (`hq.calendar.specular`). Google `colorId` is read only.
    - **Motion.** `js/motion.js` adds `pageTransition` (only when the page changes), dialog exits (`close` is wrapped; `open` reads false while leaving), swipe-to-dismiss sheets and FLIP lists (`[data-flip]`, `[data-flip-list]`).
    - **`R.onDraw`.** An array of functions run after every draw (the trusted Autopilot runner uses it).
    - **No inline handlers.** The content policy blocks inline event handlers (`onsubmit=` and the like). Register a form or act instead.
  - Sprint 09 (docs: `BACKGROUND_AUTOMATION.md`, `ARCHITECTURE.md`, `SPRINT_09_REPORT.md`):
    - **Server automation.** `server/jobs.mjs` is the engine: leases `jobs:scheduler` and `job:<id>`, state in meta `job.<id>`, history in the sealed ext collection `jobrun`, `ASH_JOBS` and `ASH_JOB_TICK_MS`. `server/autopilotsvc.mjs` has `serverProposals({ keep })`, `applyOps` (splits history at `LOG_OPS` = 300 so Undo stays whole) and `undoLog`. Write records together with their history through `store.putItems` (atomic). A test that starts a server ends with `await server.shutdown()`.
    - **Autopilot levels.** `hq.autopilot.levels`: off, observe, propose or auto. Auto is possible only for `AP_TRUSTABLE`. Turning Auto on counts in `exposureWidened` (recent sign-in). Never enable a level on the owner's behalf.
    - **Connections Centre:** `integrations.js` (`CATALOG`) and `connectcentre.js` (`#/connect`). Never show a provider as connected without proof.
    - **Notifications:** `server/notify-ap.mjs`. The travel, money and automation categories inherit the `hq` mode.
    - **Ask Ash:** tools return `links` (internal `#/` only). `KIND_CAT` filters Autopilot's inputs by allowed category. Health is never sent. Paused while exploring sample data (it answers from real records).
    - **Travel:** `readiness.js` (pure). The offline copy is in `travelready.js` (localStorage `ash.offline.v1`: non-sensitive fields only, expires). `sw.js` shows `js/offline.js` when navigation fails and caches nothing else. Never cache API responses.
    - **Overview:** department sections (`hq.overview.arrange`, `quick`), `R.ovContext` cards that cover widgets, and `R.shownNeeds` (what Needs you showed, so widgets don't repeat it). `packAll` handles several grids.
    - **Saving:** a 401 on a write goes to `setAuthLostHandler` in app.js, which keeps the change and shows "Sign in again". Reads with nothing unsaved still go to `/login`.
    - **Editors:** `listedit.js` (Checklist, Plan; one plan per day or week). `rec-next` is "Add and start another", carrying the start preset only.
    - **Settings** show one group at a time (`SETTINGS_GROUPS` in views.js). Section ids are `sec-<id>`; `#/settings?s=<id>` opens the right group.
    - **Apple:** `ios.js` has the `#/do?a=…` actions (always a one-tap confirm; nothing destructive), `haptic()`, the app badge, `share_target` intake, `cameraButton(name)` and the `is-ios`, `is-standalone` and `kb-open` classes. Native-only ideas go in `docs/APPLE_INTEGRATION_ROADMAP.md`.
    - **Compression:** `jsonGz` is only for `/api/state` and static files. Don't compress answers that echo request input.
    - **Postgres tests:** run with `--test-concurrency=1` when several files share one scratch database.
  - Sprint 11 (docs: `SPRINT_11_REPORT.md`, `NATIVE_COMPANION.md`; step-by-step in `DEVELOPMENT_PROGRESS.md`):
    - **Pure modules** (Node-importable, tested in `test/s11*.test.js`): `orchestrator.js`, `chiefofstaff.js`, `sops.js`, `lifeadmin.js`, `places.js`, `gifts.js`, `research.js`, `wealth4.js`, `analytics.js` (also reports: `reportCSV`, `reportSummary`, `reportDue`, `METRIC_GROUP`), `datahealth.js`, `recommend.js`, `capq.js`, `notifyclass.js`, `activity.js` (the timeline), `dashboards.js`, `customfields.js`, `outbox.js`, `emergency.js`, `modes.js`.
    - **Pages:** `#/orchestrate`, `#/procedures`, `#/cases`, `#/appointments`, `#/places`, `#/gifts`, `#/research`, `#/rewards`, `#/owed`, `#/annual`, `#/analytics`, `#/mailfollow`, `#/newsletters`, `#/datahealth`, `#/learned`, `#/timeline`, `#/dashboards`, `#/fields`, `#/emergency`.
    - **Your own fields.** Definitions are in `hq.fields`; values are on the record as `x`, shape-checked by `cleanCustom` in `cleanRecord`. Every editor gets the "Your fields" block, because `customfieldsview.js` wraps the panels after each draw, and `R.saveMergers` (registry) merges it on save.
    - **Dashboards** live in `hq.dashboards`. A widget may take a parameter `p`, and `dashOnly` widgets (the metric widget) stay out of the Overview tray.
    - **Offline outbox:** `ash.outbox.v1`, wired in app.js (`persistUnsent`, `replayUnsent`). A lost-reply save whose server copy already matches counts as saved (`alreadyThere`).
    - **Companion keys** (`server/companion.mjs`, `/api/companion/v1/glance|capture`) are bearer-only, scoped and revocable, stored as fingerprints, and their routes sit before the sign-in check like the ecosystem routes.
    - **Ecosystem:** `verify(app)` runs the contract check; `live` is false on a test double. Received copies are searchable (`search.eco`).
    - **Ask Ash:** the `propose_*` tools only propose, and the page saves on press and confirms before it says so. Notes to keep in mind are `hq.ai.memory`; saved conversations are the `askchat` kind (private).
    - **Forms don't redraw by themselves.** Change in-page state before calling `saveHQ`/`saveRecord` in a `R.forms` handler.
  - Sprint 12 (docs: `SPRINT_12_REPORT.md`, `UX_FRICTION_AUDIT.md`, `PRODUCTION_VERIFICATION.md`):
    - **Atomic meta writes.** `store.updateMeta(key, fn)` is the only safe read-modify-write for a meta key (Postgres row lock; `fn` is synchronous and returns `undefined` to write nothing). `putItems` accepts guard entries `{ guardMeta, path, equals }`; `extPutIf` is a conditional ext write. Credentials (companion and ecosystem keys) go through `server/credstore.mjs`.
    - **Ecosystem:** each peer has `rev` (the fence), `epoch`, `inKeyFor`, `protocol`. Specular's provisional push is `js/hq/ecoadapt.js` + `server/ecoadapt.mjs` (`/bridge/v1/`, HMAC, nonces).
    - **Outside services** (all through netguard, all off until the owner switches them on): weather and place search (`server/weather.mjs`, Open-Meteo), radar feeds (`server/radarfeeds.mjs`). Tests inject `outsideFetch` / `feedRequest` into `createApp`.
    - **On the device:** OCR (`vendor/ocr`, CSP `'wasm-unsafe-eval'` only on index.html and vendor files), spoken replies (`speech.js`, settings in localStorage `ash.speech.v1`). The map outline is `vendor/map/world-110m.json`.
    - **Overview widgets** must be listed in `CC_WIDGETS` (records.js) or a saved layout drops them; a test checks every registered widget.
    - **Layout bands:** phones ≤860 px (bottom bar), tablets 861–1199 px (88 px icon rail), desktop ≥1200 px; phones held sideways get a side bar. Extension hooks: `R.todayChip`, `R.psCards`, `R.radarFeeds`, `R.mapPick`.
    - **Deployment check:** `/api/system/check` returns counts, states and dates only; keep it free of record content and secrets (`test/s12deploy.test.js`).
  - Data protection (docs: `BACKUP_AND_RECOVERY.md`):
    - **Engine.** `server/backup.mjs`: every backup carries `inv` (per-kind counts and record fingerprints via `canonJ`, never contents), `dataFormat`, optional `pinUntil`/`tag`. `retentionPlan` (pure) keeps backups from before `backupPolicy.since` forever, the newest `MAX_PREMIGRATION` pre-migration copies, pinned, recent, manual, then daily, weekly and monthly tiers, and the newest verified one; the budget (`budgetMB`) thins monthly → weekly → daily and never the only copy. Bump `DATA_FORMAT` when a change needs a migration: the next deploy then keeps a pre-migration copy.
    - **Restores** take `{ mode: "keep-newer"|"replace", confirm: "RESTORE"|"REPLACE" }`; without the word the server answers 400. `mergeKeepNewer` is pure. The UI is `js/hq/dataprotect.js` (the `dp-restore` panel with a preview).
    - **Protect.** `server/protect.mjs`: runs history (meta `backupRuns`; counts, states, dates only), the recovery key (meta `dpKey`, never in `DATA_META`), the off-site archive (`/api/offsite.ashx`, `/api/offsite/ack`, link-authenticated like `/api/backup.json`), integrity, rehearsals, jobs `protect-daily` and `protect-weekly`, `health()` (booleans only, for the Ecosystem Bridge).
    - **Deployment gate.** `railway.json` runs `scripts/predeploy.mjs` (exit 1 blocks the deploy). `ASH_PREDEPLOY_GATE=off` is the documented override. Keep it free of anything that could write before the backup.
    - **New meta keys** the backup system owns: `backupRuns`, `backupChecks`, `protectState`, `backupPolicy`, `dataFormat`, `dpKey`. They're bookkeeping, not data, and stay out of `DATA_META`.
    - Recovery without a server: `scripts/recover.mjs check|decrypt|restore --into-empty` (refuses a non-empty store).
  - A page can export `mount(view, ctx)`, called after each draw (live clocks, drag, autosave). In-page state such as a calendar view or a task list lives in the address (`H.setRouteParams`), which redraws without a scroll jump.
- **Your day ends at 3 AM** (prefs `dayStart`). Anything tracked uses that day: `todayKey`/`ctx.today` on the client, `dayKey(instant)` and `dayMinutes()` in `js/hq/recur.js`, and `ownerDay(store)` on the server (its clock is UTC). `localKey` in `time.js` is the calendar date, only for placing things on the calendar. Don't derive a tracking date from `toISOString()` or the bare clock.
- **Server-side HQ:** `server/notify-hq.mjs` holds the HQ notification rules (discreet for private groups); `server/app.mjs` filters the off-site backup link with `offsiteHidden`.
- **Voice listens until the owner stops it (site-wide rule).** Every voice feature uses `listen()` from `js/hq/listen.js`; nothing else starts `SpeechRecognition` (`test/listen.test.js` checks). It never stops on its own: no time limit, no stopping after a pause. When the browser ends a session it starts the next one and keeps the words; it backs off on network trouble, pauses while the page is hidden and resumes on return. Only Stop (the feature's button or the Listening bar) or starting the microphone elsewhere ends it; a refusal before anything was heard ends it with a message, and a later refusal shows "Tap to keep listening". The one Listening bar (`#lsn`, a manual popover moved into any open modal) shows on every page while the microphone is on. Consent is `ash.mic.ok.v2`.
- **Email text for recognisers.** Most shop and booking mail is HTML-only. `mail.thread()` (server/mailstore.mjs) fills a message's `text` from its HTML with `htmlToText` (js/hq/sanitize.js: one pass, never for display), so order, booking and reply code reads the whole message and not Gmail's 300-character preview. The raw HTML still never leaves the server.
- **Outside requests to supplied addresses** (ICS links, SimpleFIN) go through `server/netguard.mjs`: https on 443, public names only, every resolved address checked on the connection, and no redirects unless allowed. Don't fetch a user-supplied URL any other way.
- **Sign-in (Sprint 06):** sessions live on the server (`server/authcore.mjs`; the cookie is `s2.<id>.<secret>`, only a keyed fingerprint is stored). Two-step sign-in (`server/totp.mjs`), passkeys (`server/passkeys.mjs`, SimpleWebAuthn pinned) and the pages and `/api/security/*` routes (`server/authflow.mjs`). A sensitive route calls `recent(req, res)` (in `server/app.mjs`) and returns if it answered 403 `{ reauth }`; the page's API client asks and retries (`js/hq/authui.js`), and download links to `/api/` check first. Log security events with `secLog(type, detail, req)`, never with secrets. Every write with a cookie is refused if it's cross-site (`crossSite`). New routes go after the sign-in check; `test/s6content.test.js` fails if one answers without a session.
- **Encryption at rest:** the vault (`server/vault.mjs`) seals credentials and document files. `server/sealext.mjs` seals the ext collections listed in `SEALED_COLLS` (email, drafts, receipts, the automation log, the Ask Ash record), with keyed-token search. A new ext collection holding outside or personal text belongs in that list. `server/rekey.mjs` moves sealed data to the key in use. Records, days, personal settings and photos are encrypted only when the owner switches it on (`server/sealrec.mjs`, Privacy & security); the store wrapper seals on write when on and always opens on read, so code above it never changes. Per-purpose keys come from `vault.domain(name)`; bind sealed values to their row (associated data). Upload tokens, backup links and API keys are always sealed. Say exactly what's encrypted; don't claim more (kinds, ids, dates and counts stay readable). `ASH_TEST_SEAL_RECORDS=1 npm test` runs the suite with every write sealed.
- **New record kinds** are stored as items (`PUT /api/items/:kind/:id`). Kind names must be lowercase letters only. Adding one means a schema in `records.js` only; the server, backups, export and import pick it up from `KIND_IDS`.
- **HQ settings** are meta key `hq`, written with `PUT /api/hq` and cleaned by `cleanHQ`.
- **Sleep is manual-only by default.** Apple Health's nights reach a day only when the owner switches on `prefs.appleSleep` (Settings → Apple Health); they're stored in the Apple bucket, fill only days with no logged sleep (`src.bed = "apple"`), and never count for achievements.
- **Grooming (version 2, `docs/GROOMING.md`).** Daily care is the headline score; overnight care and scheduled maintenance are scored on their own. A step moved between sections keeps `was` so past days don't rescore. The routine carries `v`: `PUT /api/grooming` refuses an older one (409), and `server/groomupgrade.mjs` (migration `grooming-v2`, also after import and restore) brings old data up to date without deleting anything. Bump `ROUTINE_V` and add an upgrade step for a future change to the default routine.
- **Health code is stable.** Don't rewrite it for tidiness. Keep its routes (`#/today`, `#/weight`, `#/grooming`, `#/reading`, …), the auth cookie, `/api/ingest` and the backup formats unchanged.

## Data integrity rules (non-negotiable)
- Missing is not zero, and missing is not failure.
- Future items aren't done. Cancelled, paused, optional or not-yet-due items never count as missed.
- Store facts (completions, entries, balances on a date) and calculate the rest, so changing a goal never rewrites history.
- Calculated, estimated and recorded values are labelled as such. Demo/sample records (id prefix `demo_`, only in sample mode) are never saved and never mixed with real data.
- Health safeguards stay: nothing encourages under-eating, excessive exercise or unsafe hydration. No medical, psychological or relationship judgements. Journals are never scored.

## Privacy and backups
- Backups use explicit lists: `DATA_META` and `DATA_ITEMS` in `server/backup.mjs` (`DATA_ITEMS` includes every HQ kind). When adding persistent data, confirm it's in backups, export, import and restore. The weekly encrypted off-site archive (`server/protect.mjs`) also carries document files, photos, the bin and integration settings (through `scrubSecrets`); a new store of files or settings belongs there too.
- Sensitive groups (journal, private decisions, finance, relationships, travel) are **left out of the off-site backup link and the Google Sheet** unless the owner allows them under Settings → Ash HQ → Off-site copies (`hq.privacy.offsite`). A restore from that copy only adds or updates records and keeps money settings it lacks, so nothing private is removed.
- Never expose credentials in responses, client code, logs or archives. External integrations must be read-only, show their connection status and be revocable. Never fake a connection.

## Workflow
1. Read the code involved.
2. Implement.
3. Run `npm test` (node:test, about 6 seconds).
4. Check in a browser with Playwright at desktop (1440) and phone (390) widths, using a scratch `DATA_FILE` in sample mode.
5. Update the docs.
6. Commit.
7. Release with `npm run release` (never a bare `git push`): it runs every check, pushes to `claude/trusting-bardeen-kysq1o`, waits for Railway and confirms production serves the new commit. Railway auto-deploys that branch to production.

There are no pull requests or review gates: the release checks, CI and the deploy gate are the gates.

## Release policy (permanent; docs/DEPLOYMENT.md)
- **Standing authorization.** The owner has authorized automatic deployment of updates they request when every mandatory check passes. Don't ask for routine deploys. Stop and ask only for: personal authentication, spending money, an irreversible operation, a significant security risk, data preservation that can't be verified, or a consequential personal or financial decision. It never authorizes financial transactions, external communications or other consequential actions inside the app.
- **Gates.** `scripts/release.mjs`: syntax, secret scan, tests, sealed tests, smoke, dependency audit, push, Railway status, live commit (`/healthz/version`). CI (`.github/workflows/ci.yml`) runs the same checks plus the Postgres tests. Railway's deploy gate (`scripts/predeploy.mjs`): key canary, integrity, a verified pinned backup, readability, and the migration rehearsal on an isolated copy. After start-up: "After an update" checks every record, day and setting name survived (`postMigrationCheck`). A check that couldn't run is "not run", never "passed".
- **Migrations** are steps in `MIGRATIONS` (`server/migrations.mjs`): idempotent, tested, never deleting stored data, and with `DATA_FORMAT` raised whenever records are rewritten (the gate refuses otherwise).
- **Never:** skip, weaken or delete a test to get through; push around a failed gate; use `ASH_PREDEPLOY_GATE=off` except for a fault in the gate itself; restore or overwrite production automatically; point a test, copy or dev server at production; commit data, backups, `.env`, keys or real names (`.release-private` lists words the scan refuses).
- **Copies of real data run isolated:** `ASH_ISOLATED=1` (`server/isolation.mjs`) refuses every outside request and turns off every schedule. A new outbound path must use `fetch` or netguard so isolation covers it.

## Design principles
- Bespoke and premium, not a dashboard template.
- Each department has an accent (`--a-<dept>` tokens in `css/theme.css`).
- Motion is purposeful and interruptible, and respects reduced motion. It goes through `js/motion.js` (animate only what changed; opt in with `data-count`, `data-fill`, `.oring .arc`, `data-level`) and the tokens in `css/os.css`; Personalize sets Full, Subtle or Off per device. See `docs/DESIGN_SYSTEM.md`.
- Don't put an `<aside>` in page or panel content: the global `aside` style is the app's sidebar and hides it on phones. Use a `div` with `role="complementary"`.
- The page's policy blocks outside images (`img-src 'self' data: blob:`). Use `ownImage()` (travelview.js) for user-supplied image links; it keeps only Ash HQ's own images and encodes them for CSS.
- New styles go in `css/os.css`, written in tokens so both themes follow. Don't hand-edit `css/light-app.css` (it's generated). Before naming a class, grep `css/app.css` and `css/theme.css` for it: short names like `.cf`, `.gw` and `.rf` were already taken by Health styles and broke new widgets.
- Times go through `timeText` in `kit.js`, which follows the 12/24-hour clock in Personalize.
- **Layout rules (from the spacing pass).**
  - `small` is plain in Ash HQ (no indent, not forced bold). Health's unit style (`165<small>lb</small>`) applies only inside a number element (`b`, `.n`, `.big`, `td`, `h2`…), so a `small` line of its own aligns with the line above it.
  - Health's class names are taken. Before reusing a short name, check `css/app.css`: `.sr`, `.jt`, `.new`, `.gtime`, `.chk i` (a colour swatch), `.ins`, `.rf`, `.dot` and `.box` already mean something there. Hidden labels use `.sr-only`. `test/layoutguard.test.js` pins the known cases.
  - Page sections in `#view` keep at least 14px between them (a low-priority rule in os.css); headings stay close to what they introduce.
  - Art that rises into a header (the hydration glass) reserves room in that header for the controls.
  - `node scripts/layout-audit.mjs` checks every page at 1440, 1024 and 390 for covered controls, overlapping boxes, touching boxes and indented `small` lines. Run it before a release that changes layout.
- Phone layouts are designed for phones: bottom tab bar, sheets, 16px inputs, safe areas.

## Mandatory review archive
At the end of every sprint or major review checkpoint, produce **`ASH_HQ_SPRINT_<NN>_REVIEW.zip`**. Increment `NN` each sprint and add `_r2` and so on for revisions within one. Its structure:

```
ASH_HQ_SPRINT_NN_REVIEW/
  PROJECT_OVERVIEW.md
  SPRINT_REPORT.md
  DEVELOPMENT_PROGRESS.md
  project/
  screenshots/{desktop,mobile,interactions}/
  screenshots/INDEX.md
  recordings/   (optional)
```

- `project/` is the sanitized source, from `git archive HEAD` with personal values removed.
- Screenshots use sample data only.
- Exclude secrets, `.env`, real data, backups, git history and `node_modules`.
- Scan the archive for secrets before delivering it.

The owner hands this archive to ChatGPT for independent review, so it must be complete and current.
