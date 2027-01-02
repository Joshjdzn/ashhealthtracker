# Ash HQ: project overview

Ash HQ is a private, single-owner personal operating system: one installable web app for Health, Appearance, Time, Mind, Wealth, Travel, Lifestyle and Goals, with an Overview and an Action Center that tie them together, and (since Sprint 03) connections to the owner's own Gmail, Google Calendar, bank and broker data. It tracks, explains and suggests; it never makes major decisions for its owner. It grew out of Ash Health Tracker, whose Health pages carry on unchanged inside it.

## Principles
- Simplify life: automatic where possible, manual entry as the fallback, nothing entered twice (habits and goals read data other departments already keep; an email becomes an event, a task, a purchase or a trip's reservation once).
- Configurable, not hardcoded: categories, routines, schedules, budgets, rules and prompts live in settings.
- Honest numbers: missing is not zero, future is not done, rest is not failure; calculated, estimated and recorded values are labelled. A parcel's status is only what an email said.
- Private by default: journals, decisions, money, people, trips, documents and outside calendars stay on the server unless the owner lets a group out.
- Desktop and phone equally: a rail on desktop, a tab bar and sheets on phones; it installs as a PWA. Dark, light or follow the system.
- Honest automation and connections: nothing pretends to sync. Every outside account shows its permissions, status and last sync, and can be disconnected. Anything that leaves Ash HQ (an invitation, a Gmail change) is previewed or explicitly allowed first; nothing sends mail, deletes, books, buys or moves money on its own.

## Stack
- **Server:** Node 20+, the built-in `http` module, plain ES modules, no framework and no build step (`server.mjs`, `server/`).
- **Storage:** Postgres JSONB on Railway (tables `days`, `meta`, `items`, `snapshots`, `photos`, and since Sprint 03 `ext` for synced copies and `blobs` for encrypted document files) or JSON files locally.
- **Client:** `index.html`, `js/*.js` (Health), `js/hq/*.js` (Ash HQ), `css/app.css` (layout), `css/light-app.css` (its light-theme colours, generated) and `css/theme.css` (the design system, both themes). Pages are HTML strings rendered into `#view`; events are delegated through `data-act` and `data-form`.
- **Dependencies:** `pg`, and `@anthropic-ai/sdk` for the optional AI features (food estimates, Ask Ash).

## Folder map
```
server.mjs                 entry: reads env, opens storage, starts the app
server/app.mjs             routes, auth, static files, items API (with version checks), HQ settings, backup link filter
server/backup.mjs          snapshots, fingerprints, tiered retention, keep-newer restores, export format, DATA_META / DATA_ITEMS lists
server/protect.mjs         data protection: verification, integrity, rehearsals, encrypted off-site archive, recovery key, deployment gate
scripts/predeploy.mjs      Railway's pre-deploy step: no verified backup, no deployment
scripts/recover.mjs        disaster recovery from an encrypted archive (check, decrypt, restore into an empty store)
server/notify*.mjs         notifier, Health rules, Ash HQ rules (notify-hq.mjs), Autopilot alerts (notify-ap.mjs)
server/jobs.mjs            Sprint 09 background engine: schedule, after-sync, leases, state, sealed history, retries
server/autopilotsvc.mjs    Sprint 09 Autopilot on the server: checks, atomic apply and undo, email bookings
server/calfeeds.mjs        read-only calendar subscriptions (sealed secret iCal addresses, SSRF-guarded)
server/netguard.mjs        the guard for every request to a supplied address (public https only, no redirects)
server/vault.mjs           AES-256-GCM sealing, key fingerprint, canary, keyed search tokens, per-purpose keys (domain())
server/authcore.mjs        Sprint 06: server-side sessions, two-step sign-in, recovery codes, trusted devices, guessing limits, security log
server/authflow.mjs        sign-in pages, cookies, cross-site checks, "confirm it's you", /api/security/* routes
server/totp.mjs            TOTP (RFC 6238) and recovery codes; server/passkeys.mjs: WebAuthn via SimpleWebAuthn
server/sealrec.mjs         encryption at rest for records, days, personal settings and photos (owner-activated, verified migration)
server/sealext.mjs         encryption at rest for email, drafts, receipts and logs, with token search
server/rekey.mjs           moves sealed data to the key in use (after TOKEN_KEY is added)
server/ziparchive.mjs      the .zip writer and reader behind the documents archive
server/connections.mjs     outside accounts: OAuth, sealed tokens, per-service sync runner with backoff
server/google.mjs          Google OAuth (PKCE, single-use state) and the API client
server/gmail.mjs, mailstore.mjs   Gmail sync (windowed, then incremental), classification, actions
server/gcal.mjs            Google Calendar sync (sync tokens) and Google-first writes
server/simplefin.mjs       SimpleFIN Bridge: claim once, read-only balances and transactions
server/fake*.mjs, synthetic stand-ins for Google and SimpleFIN (labelled test accounts)
server/connectapi.mjs      /api/connections, /api/mail, /api/calendar routes
server/rules.mjs           the automation rule engine (WHEN → IF → THEN)
server/docs.mjs            document files: type check, metadata strip, encryption, safe serving
server/search.mjs          server-side search over records and synced email
server/assistant.mjs       Ask Ash: Claude with read-only, permission-checked tools
js/app.js                  client: state, render loop, actions, dialogs, offline queue, conflicts
js/views.js, js/*view.js   Health pages
js/hq/records.js           schemas for every Ash HQ record kind, HQ settings, privacy groups
js/hq/recur.js             dates and recurrence
js/hq/registry.js          how departments plug in; save/delete/patch helpers (and records other services hold)
js/hq/shell.js             rail, palette, quick add, shortcuts
js/hq/*.js                 department logic (pure) and pages (…view.js)
js/hq/mail.js, sanitize.js mail classification and the email HTML sanitiser
js/hq/gcalmap.js, schedule.js   Google ⇄ Ash HQ event mapping; availability, Find a time, week load
js/hq/institutions.js, invest.js   bank and broker files; holdings, allocation, gains
js/hq/rules.js, extract.js automation rules; orders and reservations read from email
js/hq/actioncenter.js      everything waiting on you, from every department
js/hq/activateview.js      Get connected: the ten setup steps with real states, and connection health
js/hq/securityview.js      Privacy & security: the key, what protects what, document backup and restore
js/hq/chart.js             the shared chart (gaps for missing data, scrub, compare, drill-down)
js/hq/automation*.js       the Automation Center: statuses from real facts, and its page
js/hq/overview.js, widgets.js   the command center: widgets on real records, layouts per device
js/hq/ccgrid.js            the command center grid in the browser: packing, phone folding, layout transitions, drag
js/hq/lifemap*.js          the Life Map: goals, habits and milestones around you (pure layout + page)
js/hq/planview.js          the optional year plan
js/hq/nlparse.js           plain-words scheduling and capture classification (deterministic)
js/hq/captureview.js       quick capture and the Captures page
js/hq/briefing*.js         morning briefing, evening review, the week (pure + page and widget)
js/hq/cashflowview.js      cash flow: months, accounts, categories against your usual month
js/hq/personalizeview.js   Personalize: look, motion, clock, day, layouts, departments, calendar
js/hq/money.js             Sprint 07: money in integer minor units, conversions that never invent a rate, splits, ledgers, loan schedules, returns
js/hq/links.js             Sprint 07: record links, back-link index, provenance, change history, duplicates, bank matches, delete plans
js/hq/ix.js                Sprint 07: the interaction kit (steppers, sliders with exact boxes, tiles, chips, people, time and date pickers, splits, previews)
js/hq/travel.js            Sprint 07: time zones, itinerary, connections, progress, deadlines, trip money, templates (pure)
js/hq/travelview.js, resedit.js, tripplan.js, travelmore.js   the Travel department: dashboard, trip workspace and tabs, reservations, sharing, wallet, history
js/hq/bookings.js, share.js   bookings read from email (proposals only); shareable trip copies (.ics, text, print, link)
js/hq/wealth2.js           Sprint 07: subscriptions, financial calendar, cards, loans, people balances, net worth, tax year, reconcile (pure)
js/hq/wealthplus.js, loansview.js, sharedview.js   Wealth 2.0 pages: subscriptions, bills, net worth, tax, reports, reconcile, loans, shared expenses
js/hq/calstyle.js          Sprint 07: calendar colours and icons, scope, all-day grouping, day summary (pure)
js/hq/evedit.js            Sprint 07: the event editor and read-only event card
js/hq/autopilot.js         Sprint 08: the automation engine: detectors, safe ops, run plans, history and undo (pure)
js/hq/autopilotview.js     Sprint 08: the Autopilot page, review sheet, trust switches, history, trusted runner
js/hq/command.js           Sprint 08: the daily command centre at the top of the Overview (Today, Needs you, Coming up)
js/hq/calplus.js           Sprint 08: calendar Plan tray, templates, suggestions and usual times in the editor, phone swipe
js/hq/recprev.js           Sprint 08: live previews for the generic record editors
js/motion.js               the motion engine: animate only what changed, intensity per device
js/theme.js, theme-boot.js System / Dark / Light, applied before first paint
css/theme.css              identity: colour (dark and light), type, the shell, departments
css/os.css                 the system: spacing, elevation and motion tokens, and the newer pieces
scripts/light-theme.mjs    regenerates css/light-app.css (npm run light-theme)
scripts/smoke.mjs          browser smoke test of every page at 1440, 1280, 390, 360 and 430 wide (npm run smoke [-- --large | --connected])
test/*.test.js             node:test suites (622 tests; s6*.test.js are Sprint 06's, s7*.test.js Sprint 07's)
```

## Data model
- **Health days:** one record per date with separate buckets for manual entries, Apple Health and legacy data (`js/sources.js` decides what each metric may read).
- **Ash HQ records:** stored as items, one kind per record type, through `PUT/DELETE /api/items/:kind/:id`, checked by `cleanRecord` against the schema in `js/hq/records.js`. A save carries the version it was based on (`_base`); a stale one is refused (409) and kept for the owner to apply or let go.
  - Time: task, event (including Google events, `gcal`), timeentry, plan, leverage
  - Mind: journal, mindful, topic, note, decision
  - Lifestyle: chore, asset, supply, renewal, checklist, person, experience, doc, purchase
  - Travel (Sprint 07): trip, reservation, place, travelkit
  - Wealth: account, txn, bill (bills and subscriptions), fgoal, bizmetric, holding, trade, and (Sprint 07) expense, peer, loan, loyalty
  - Every record can carry `links`, `prov` (where it came from) and `hist` (changes, written by the server). Deleted records wait 30 days in Recently deleted (sealed).
  - Goals: goal, habit
  - Automation: autorule
- **Synced copies (not records):** email messages and threads, drafts and the rule run log live in the `ext` store, searched and paged on the server, never part of `/api/state` or backups (they come back from Google).
- **HQ settings:** meta key `hq` (`PUT /api/hq`, cleaned by `cleanHQ`): profile, departments, overview layout, time categories and templates, journal prompts, home areas, money categories and budgets, calendar sources, mail rules, Action Center snoozes, Ash AI permissions, privacy.
- **Connections:** meta key `connections`, server-only, tokens sealed.

## Privacy and backups
- Server snapshots and the owner's exports contain every record. Connection tokens and synced mail aren't in them (tokens are re-made by reconnecting; mail comes back from Google).
- Data protection (`docs/BACKUP_AND_RECOVERY.md`): every deployment is backed up and verified first or stopped; backups are fingerprinted, verified by isolated restore and kept in daily, weekly and monthly tiers; restores keep newer work by default; a weekly archive of everything, document files and photos included, is encrypted to a recovery kit the owner keeps and stored by the Google Sheet outside Railway.
- The read-only backup link (and the Google Sheet that reads it) leaves out private groups (journal, private items, finance, relationships, travel, outside calendars, documents) unless allowed per group; identity documents never leave.
- No bank passwords are requested; outside access is by OAuth (Google) or a one-time setup token (SimpleFIN), sealed on the server, never sent to the page.
- Email is untrusted: rendered in a sandbox without scripts or outside images; attachments always download.
- AI is off unless the owner turns it on and ticks categories; journals, health logs, document files and private items are never sent.
- Notifications about private groups and money are discreet by default.

## Running it
```sh
npm install
npm start      # http://localhost:5173, no password, data in data/local.json (sample data until you add something)
npm test       # unit and integration tests (node:test)
npm run smoke  # every page in a real browser; needs Playwright (npm i -D playwright)
```
On Railway: set `APP_PASSWORD`, `SESSION_SECRET`, `DATABASE_URL` and (strongly recommended) `TOKEN_KEY`; Google and other connections are in `OWNER_SETUP.md`. The branch `claude/trusting-bardeen-kysq1o` deploys on push.

## Status

- **Sprint 01** built every department.
- **Sprint 02** added integrity, the Setup Center, calendar subscriptions, wealth intelligence, insights, the light theme and the Automation Center.
- **Sprint 03** connected it to the outside, safely:
  - Connections and the sync engine;
  - Ash Inbox (Gmail);
  - Google Calendar with invitations and Find a time;
  - broker and bank files, a Portfolio and a SimpleFIN connector;
  - the Action Center and automation rules;
  - documents, purchases and travel from email;
  - server-side search and Ask Ash.
- **Sprint 04** (production readiness) is done:
  - integration correctness: Google identity, Gmail recovery, sending once, one date of a calendar series;
  - a network guard for supplied addresses and a hardened SimpleFIN client;
  - encryption at rest for email, drafts and logs, with keyed search;
  - encryption key management and migration;
  - a documents archive;
  - Ask Ash limits and a record of what was sent;
  - the guided **Get connected** page with connection health;
  - first-use and phone refinements.
- **Sprint 05** (experience transformation) is done:
  - a design system and a motion engine that animates only what changed (Full, Subtle or Off per device);
  - the Overview as a command center of widgets that act on real records, with desktop and phone layouts;
  - the Life Map, goal horizons and subgoals, and an optional year plan;
  - plain-words scheduling, keyboard moves on the calendar, and quick capture;
  - morning, evening and weekly briefings built only from what's recorded;
  - the Cash flow page;
  - inbox personal/business switch, compact list, sync status and shortcuts;
  - Personalize, and a phone pass at 360, 390 and 430 wide.
- **Sprint 06** (security): server-side sessions and Devices & sessions, optional authenticator two-step sign-in with recovery codes, passkeys, guessing limits without permanent lockout, "confirm it's you" for sensitive actions, a sealed security log, a Privacy & security centre with guided setup, sealed tokens and API keys, owner-activated encryption of records and photos at rest, backup checksums, verify-by-test-restore and passphrase-encrypted exports. Docs: SECURITY_AUDIT, THREAT_MODEL, SECURITY_TEST_REPORT, DATA_ENCRYPTION, RECOVERY_GUIDE.
- **Sprint 07** (Travel and Wealth): Travel became its own department (trip workspaces with itinerary, reservations, money and splits, packing, preparation, places, documents, travellers, memories; booking detection from email; selective sharing; Travel Mode). Wealth became a full money system (subscriptions, bills and a financial calendar, credit cards, loans with a calculator, shared expenses and Venmo CSV import, net worth with ownership, tax records, reports, reconcile, investment contributions vs growth). Shared pieces: a money engine, record linking with history and Recently deleted, and an interaction kit. The addendum redesigned the calendar (category colours and icons, scope, layers, density, all-day grouping) and replaced the event form with an interactive editor and a read-only card. Docs: SPRINT_07_REPORT, TRAVEL_ARCHITECTURE, WEALTH_ARCHITECTURE, FINANCIAL_CALCULATIONS, RECORD_LINKING, SECURITY_REGRESSION_REPORT, TEST_REPORT, INTERACTION_DESIGN.
- **Sprint 08** (experience, intelligence and automation, this archive): motion across the app (page cross-fades, dialog exits, swipe-away sheets, gliding lists, a drawn check on saves, skeletons); every generic form rebuilt as a guided editor with previews; Autopilot, an automation engine that proposes across departments and organises your own records only where you allow it, with history and Undo; a daily command centre at the top of the Overview; a calendar that fits its hours, with a Plan tray, templates, category suggestions, usual times and Specular marks; savings milestones and a Planning what-if. Docs: SPRINT_08_REPORT, AUTOMATION, EDITOR_AUDIT, TEST_REPORT, SECURITY_REGRESSION_REPORT.
- **Sprint 05.1** (refinement) fixed the briefing's email sender, made the command center denser on desktop and phones with smoother rearranging, refined chart interactions and feedback, made the Life Map's labels collision-free, and added an optional, off-by-default sleep sync from Apple Health.
- **Verification:** 664 tests pass (and 657 with every write encrypted, 7 skipped as not applicable), and the smoke test passes in standard, connected (synthetic accounts) and large modes. Everything was tested against stand-ins; no real Google, SimpleFIN or Anthropic account has been connected.
- **More detail:** `docs/SPRINT_08_REPORT.md` (this sprint), `docs/SPRINT_07_REPORT.md`, `docs/SPRINT_05_1_REPORT.md`, `docs/SPRINT_05_REPORT.md` (Sprint 05), `docs/DESIGN_SYSTEM.md` (look and motion), `docs/SPRINT_04_REPORT.md` (production readiness), `docs/PRIVACY_AND_RECOVERY.md` (what's protected how), `docs/FINANCIAL_PROVIDERS.md` (what's verified), and `OWNER_SETUP.md` (what's left for the owner, in order).
- **Sprint 09** (always-on intelligence, integrations and proactive assistance, with an Apple addendum) is done. See `SPRINT_09_REPORT.md`:
  - automation runs on the server (`server/jobs.mjs`, `server/autopilotsvc.mjs`): scheduled and after syncs, leases, atomic history, Undo, pause, simulate and dry run;
  - Autopilot covers nine areas at four levels (Auto only for three reversible checks, confirmed by you);
  - the Connections Centre (`#/connect`) shows every provider's real status;
  - notifications are combined and snoozable, with a delivery history;
  - Ask Ash answers cross-department questions with record links;
  - trips show readiness and can be kept offline (non-sensitive fields);
  - a shorter Overview with department summaries;
  - saves survive lost connections and expired sessions;
  - Checklist and Plan editors, and Settings in groups;
  - gzip and a faster calendar lookup;
  - iPhone and iPad: Shortcuts and Siri actions, share target, camera, haptics and the badge (`IOS_COMPATIBILITY_REPORT.md`, `APPLE_INTEGRATION_ROADMAP.md`).
